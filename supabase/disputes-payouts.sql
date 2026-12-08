-- ============================================
-- GaiaUGC — Retiros automáticos + disputas con respuesta y más salidas
-- Ejecutar DESPUÉS de admin.sql y accept-amount.sql
-- ============================================

-- ==================== RETIROS AUTOMÁTICOS ====================
-- El retiro se acredita en el momento, sin pasar por un admin.
-- La transferencia bancaria es SIMULADA: en producción, acá se llamaría
-- al proveedor de pagos y el estado dependería de su respuesta.

create or replace function public.request_withdrawal(
  p_amount numeric,
  p_method text,
  p_destination text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_amount numeric(12, 2) := round(coalesce(p_amount, 0), 2);
  v_method text := lower(btrim(coalesce(p_method, '')));
  v_destination text := btrim(coalesce(p_destination, ''));
  v_balance numeric(12, 2);
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Necesitás iniciar sesión';
  end if;

  if v_amount < 5 then
    raise exception 'El retiro mínimo es USD 5';
  end if;

  if v_method not in ('cbu', 'alias') then
    raise exception 'Elegí CBU/CVU o alias como destino';
  end if;

  if v_method = 'cbu' then
    if v_destination !~ '^[0-9]{22}$' then
      raise exception 'El CBU/CVU tiene que tener exactamente 22 dígitos';
    end if;
  else
    if v_destination !~ '^[a-zA-Z0-9.\-]{6,20}$' then
      raise exception 'El alias tiene que tener entre 6 y 20 caracteres: letras, números, punto o guión';
    end if;
  end if;

  insert into public.wallets (user_id, balance)
  values (v_user, 0)
  on conflict (user_id) do nothing;

  select balance into v_balance
  from public.wallets
  where user_id = v_user
  for update;

  if v_balance < v_amount then
    raise exception 'Saldo insuficiente: tenés USD % disponibles', v_balance;
  end if;

  update public.wallets
  set balance = balance - v_amount, updated_at = now()
  where user_id = v_user;

  insert into public.withdrawals (user_id, amount, method, destination, status, settled_at)
  values (v_user, v_amount, v_method, v_destination, 'paid', now())
  returning id into v_id;

  insert into public.wallet_transactions (user_id, kind, amount)
  values (v_user, 'withdrawal', -v_amount);

  return v_id;
end;
$$;

-- Un solo aviso: "¡Cobraste!".
create or replace function public.notify_withdrawal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_was_paid boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_was_paid := old.status = 'paid';
  end if;

  if new.status = 'paid' and not v_was_paid then
    perform public.notify(
      new.user_id,
      'withdrawal_paid',
      '¡Cobraste USD ' || to_char(new.amount, 'FM999G999G990D00') || '!',
      'El retiro a tu cuenta terminada en ' || right(new.destination, 4) || ' figura como acreditado.',
      '/wallet'
    );
  end if;

  return new;
end;
$$;

-- Los retiros que esperaban a un admin quedan acreditados.
update public.withdrawals
set status = 'paid', settled_at = now()
where status = 'pending';

-- ==================== DISPUTAS ====================
-- Resoluciones posibles:
--   release   todo el pago al creador (menos la comisión)
--   refund    todo el pago vuelve a la campaña
--   split     una parte al creador, el resto vuelve a la campaña
--   continue  no se mueve plata: la colaboración sigue donde estaba
alter table public.disputes
  add column if not exists response text,
  add column if not exists responded_by uuid references public.profiles(id) on delete set null,
  add column if not exists responded_at timestamptz,
  add column if not exists original_amount numeric(12, 2),
  add column if not exists creator_gross numeric(12, 2);

alter table public.disputes drop constraint if exists disputes_resolution_check;
alter table public.disputes
  add constraint disputes_resolution_check
  check (resolution in ('release', 'refund', 'split', 'continue'));

-- ---------- La otra parte cuenta su versión (una sola vez) ----------
create or replace function public.respond_dispute(
  p_dispute_id uuid,
  p_response text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dispute public.disputes%rowtype;
  v_collab public.collaborations%rowtype;
  v_title text;
begin
  select * into v_dispute
  from public.disputes
  where id = p_dispute_id
  for update;

  if v_dispute.id is null then
    raise exception 'La disputa no existe';
  end if;

  select * into v_collab
  from public.collaborations
  where id = v_dispute.collaboration_id;

  if auth.uid() is null or auth.uid() not in (v_collab.brand_id, v_collab.creator_id) then
    raise exception 'La disputa no existe';
  end if;

  if auth.uid() = v_dispute.opened_by then
    raise exception 'Tu versión es el motivo con el que abriste la disputa';
  end if;

  if v_dispute.status <> 'open' then
    raise exception 'La disputa ya fue resuelta';
  end if;

  if v_dispute.response is not null then
    raise exception 'Ya respondiste esta disputa';
  end if;

  if char_length(btrim(coalesce(p_response, ''))) < 10 then
    raise exception 'Contanos tu versión con un poco más de detalle (mínimo 10 caracteres)';
  end if;

  update public.disputes
  set response = left(btrim(p_response), 4000),
      responded_by = auth.uid(),
      responded_at = now()
  where id = p_dispute_id;

  select title into v_title from public.campaigns where id = v_collab.campaign_id;

  perform public.notify(
    v_dispute.opened_by,
    'dispute_opened',
    'Respondieron tu disputa en "' || coalesce(v_title, 'tu colaboración') || '"',
    left(btrim(p_response), 180),
    '/collaborations/' || v_collab.id::text
  );

  perform public.notify_admins(
    'dispute_opened',
    'Disputa lista para resolver: ' || coalesce(v_title, 'colaboración'),
    'Ya están las dos versiones.',
    '/admin/disputes'
  );
end;
$$;

revoke all on function public.respond_dispute(uuid, text) from public, anon;
grant execute on function public.respond_dispute(uuid, text) to authenticated;

-- ---------- El admin resuelve ----------
drop function if exists public.admin_resolve_dispute(uuid, text, text, uuid);

create or replace function public.admin_resolve_dispute(
  p_dispute_id uuid,
  p_resolution text,
  p_note text,
  p_admin_id uuid,
  p_creator_gross numeric default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dispute public.disputes%rowtype;
  v_collab public.collaborations%rowtype;
  v_title text;
  v_gross numeric(12, 2);
  v_rest numeric(12, 2);
  v_commission numeric(12, 2);
  v_outcome text;
begin
  if not public.is_admin(p_admin_id) then
    raise exception 'Solo un admin puede resolver disputas';
  end if;

  select * into v_dispute
  from public.disputes
  where id = p_dispute_id
  for update;

  if v_dispute.id is null or v_dispute.status <> 'open' then
    raise exception 'La disputa no existe o ya fue resuelta';
  end if;

  if char_length(btrim(coalesce(p_note, ''))) < 5 then
    raise exception 'Dejá una nota explicando la resolución';
  end if;

  select * into v_collab
  from public.collaborations
  where id = v_dispute.collaboration_id
  for update;

  if v_collab.payment_status <> 'held' then
    raise exception 'El pago de esta colaboración ya no está retenido';
  end if;

  if p_resolution = 'release' then
    v_gross := v_collab.amount;
    v_outcome := 'Se libera el pago completo al creador.';
    perform public.release_collaboration_payment(
      v_collab.id, 'Pago liberado por resolución de disputa'
    );

  elsif p_resolution = 'refund' then
    v_gross := 0;
    v_outcome := 'El pago completo vuelve a la cuenta de la campaña.';
    perform public.refund_collaboration_payment(
      v_collab.id, 'Devolución por resolución de disputa'
    );

  elsif p_resolution = 'split' then
    v_gross := round(p_creator_gross, 2);
    if v_gross is null or v_gross < 1 or v_gross >= v_collab.amount then
      raise exception 'La parte del creador tiene que ser de al menos USD 1 y menor a USD %', v_collab.amount;
    end if;

    v_rest := v_collab.amount - v_gross;
    v_commission := round(v_gross * v_collab.commission_rate, 2);

    perform public.campaign_entry(
      v_collab.campaign_id, 'refund', v_rest, v_rest, -v_rest,
      'Devolución parcial por resolución de disputa', v_collab.id, null
    );

    -- La colaboración queda por lo que se pagó de verdad (comisión incluida);
    -- el monto acordado se guarda en disputes.original_amount.
    update public.collaborations
    set amount = v_gross,
        commission_amount = v_commission,
        creator_amount = v_gross - v_commission
    where id = v_collab.id;

    perform public.release_collaboration_payment(
      v_collab.id, 'Pago parcial liberado por resolución de disputa'
    );
    v_outcome := 'Pago dividido: USD ' || to_char(v_gross, 'FM999G999G990D00') ||
      ' para el creador (menos comisión) y USD ' || to_char(v_rest, 'FM999G999G990D00') ||
      ' vuelven a la campaña.';

  elsif p_resolution = 'continue' then
    v_gross := null;
    v_outcome := 'La colaboración sigue en curso y el pago continúa retenido.';

  else
    raise exception 'Resolución inválida';
  end if;

  update public.disputes
  set status = 'resolved',
      resolution = p_resolution,
      original_amount = v_collab.amount,
      creator_gross = v_gross,
      admin_note = btrim(p_note),
      resolved_by = p_admin_id,
      resolved_at = now()
  where id = p_dispute_id;

  select title into v_title from public.campaigns where id = v_collab.campaign_id;

  perform public.notify(
    v_collab.brand_id, 'dispute_resolved',
    'Disputa resuelta: ' || coalesce(v_title, 'colaboración'),
    v_outcome || ' Nota del equipo: ' || left(btrim(p_note), 200),
    '/collaborations/' || v_collab.id::text
  );
  perform public.notify(
    v_collab.creator_id, 'dispute_resolved',
    'Disputa resuelta: ' || coalesce(v_title, 'colaboración'),
    v_outcome || ' Nota del equipo: ' || left(btrim(p_note), 200),
    '/collaborations/' || v_collab.id::text
  );
end;
$$;

revoke all on function public.admin_resolve_dispute(uuid, text, text, uuid, numeric) from public, anon, authenticated;
grant execute on function public.admin_resolve_dispute(uuid, text, text, uuid, numeric) to service_role;

-- Que la API tome la función nueva al instante.
notify pgrst, 'reload schema';
