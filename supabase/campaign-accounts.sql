-- ============================================
-- GaiaUGC — Cuenta corriente por campaña + pagos Stripe por campaña
-- Ejecutar DESPUÉS de notifications-email.sql y ANTES de admin.sql
-- ============================================
--
-- Antes: la marca tenía UN saldo (wallets) y de ahí salía la plata de
-- todas sus campañas. No había forma de saber cuánto tenía cada campaña.
--
-- Ahora cada campaña tiene su propia cuenta corriente:
--
--   campaign_accounts      saldo actual de la campaña
--     available            plata cargada que todavía no se comprometió
--     held                 plata retenida en escrow para colaboraciones
--     deposited/released/refunded_out  acumulados para el estado de cuenta
--
--   campaign_transactions  libro de movimientos (append-only) con el saldo
--                          disponible resultante de cada movimiento
--
-- Flujo de la plata:
--   deposit      Stripe → campaña                  available +
--   hold         aceptar postulación               available −, held +
--   release      aprobar entrega                   held −  (94% creador, 6% Gaia)
--   refund       cancelar colaboración             held −, available +
--   transfer_*   mover saldo entre campañas        available ±
--   card_refund  devolver saldo a la tarjeta       available −
--
-- La wallet (wallets) queda SOLO para creadores (lo que cobran y retiran).
-- El saldo viejo de las marcas queda como "saldo a favor": se puede pasar a
-- una campaña, pero ya no entra plata nueva ahí.

-- ---------- 1. CUENTAS ----------
create table if not exists public.campaign_accounts (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  brand_id uuid not null references public.profiles(id) on delete cascade,
  available numeric(12, 2) not null default 0 check (available >= 0),
  held numeric(12, 2) not null default 0 check (held >= 0),
  deposited numeric(12, 2) not null default 0,
  released numeric(12, 2) not null default 0,
  refunded_out numeric(12, 2) not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.campaign_transactions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  brand_id uuid not null references public.profiles(id) on delete cascade,
  collaboration_id uuid references public.collaborations(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  kind text not null check (
    kind in (
      'deposit', 'hold', 'release', 'refund',
      'transfer_in', 'transfer_out', 'card_refund',
      'adjustment', 'migration'
    )
  ),
  amount numeric(12, 2) not null check (amount > 0),
  available_delta numeric(12, 2) not null default 0,
  held_delta numeric(12, 2) not null default 0,
  available_after numeric(12, 2) not null,
  held_after numeric(12, 2) not null,
  description text,
  external_ref text,
  created_at timestamptz not null default now()
);

create index if not exists campaign_accounts_brand_idx
  on public.campaign_accounts (brand_id);
create index if not exists campaign_transactions_campaign_idx
  on public.campaign_transactions (campaign_id, created_at desc);
create index if not exists campaign_transactions_collab_idx
  on public.campaign_transactions (collaboration_id);

alter table public.campaign_accounts enable row level security;
alter table public.campaign_transactions enable row level security;

drop policy if exists "Brands view their campaign accounts" on public.campaign_accounts;
create policy "Brands view their campaign accounts"
  on public.campaign_accounts for select using (auth.uid() = brand_id);

drop policy if exists "Brands view their campaign transactions" on public.campaign_transactions;
create policy "Brands view their campaign transactions"
  on public.campaign_transactions for select using (auth.uid() = brand_id);

-- Solo lectura desde el cliente: toda escritura pasa por RPCs.
revoke all on public.campaign_accounts from anon, authenticated;
revoke all on public.campaign_transactions from anon, authenticated;
grant select on public.campaign_accounts to authenticated;
grant select on public.campaign_transactions to authenticated;
grant all on public.campaign_accounts to service_role;
grant all on public.campaign_transactions to service_role;

-- ---------- 2. DISPUTAS (las resuelve el superadmin, ver admin.sql) ----------
-- Vive acá porque bloquea los movimientos de plata de la colaboración.
create table if not exists public.disputes (
  id uuid primary key default gen_random_uuid(),
  collaboration_id uuid not null references public.collaborations(id) on delete cascade,
  opened_by uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) >= 10),
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolution text check (resolution in ('release', 'refund')),
  admin_note text,
  resolved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create unique index if not exists disputes_one_open_per_collab
  on public.disputes (collaboration_id) where status = 'open';
create index if not exists disputes_status_idx
  on public.disputes (status, created_at desc);

alter table public.disputes enable row level security;

drop policy if exists "Participants view their disputes" on public.disputes;
create policy "Participants view their disputes"
  on public.disputes for select using (
    exists (
      select 1 from public.collaborations c
      where c.id = disputes.collaboration_id
        and (c.brand_id = auth.uid() or c.creator_id = auth.uid())
    )
  );

revoke all on public.disputes from anon, authenticated;
grant select on public.disputes to authenticated;
grant all on public.disputes to service_role;

create or replace function public.has_open_dispute(p_collaboration_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.disputes
    where collaboration_id = p_collaboration_id and status = 'open'
  );
$$;

-- ---------- 3. PAGOS: ahora pueden ser de una campaña ----------
alter table public.payments
  add column if not exists campaign_id uuid references public.campaigns(id) on delete set null,
  add column if not exists stripe_payment_intent text,
  add column if not exists stripe_invoice_id text,
  add column if not exists refunded_amount numeric(12, 2) not null default 0,
  add column if not exists description text;

create unique index if not exists payments_invoice_unique
  on public.payments (stripe_invoice_id) where stripe_invoice_id is not null;
create index if not exists payments_campaign_idx
  on public.payments (campaign_id);

alter table public.payments drop constraint if exists payments_kind_check;
alter table public.payments
  add constraint payments_kind_check
  check (kind in ('wallet_topup', 'premium', 'campaign_funding'));

-- La wallet de la marca (saldo a favor) puede pasar plata a una campaña.
alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_kind_check;
alter table public.wallet_transactions
  add constraint wallet_transactions_kind_check
  check (kind in ('hold', 'release', 'refund', 'deposit', 'premium', 'withdrawal', 'campaign_transfer'));

-- ---------- 4. NÚCLEO: asentar un movimiento ----------
-- Bloquea la cuenta (FOR UPDATE), aplica los deltas, valida que no quede
-- saldo negativo y deja el movimiento con el saldo resultante.
create or replace function public.campaign_entry(
  p_campaign_id uuid,
  p_kind text,
  p_amount numeric,
  p_available_delta numeric,
  p_held_delta numeric,
  p_description text default null,
  p_collaboration_id uuid default null,
  p_payment_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand uuid;
  v_title text;
  v_account public.campaign_accounts%rowtype;
  v_tx uuid;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Monto inválido';
  end if;

  select brand_id, title into v_brand, v_title
  from public.campaigns where id = p_campaign_id;

  if v_brand is null then
    raise exception 'La campaña no existe';
  end if;

  insert into public.campaign_accounts (campaign_id, brand_id)
  values (p_campaign_id, v_brand)
  on conflict (campaign_id) do nothing;

  select * into v_account
  from public.campaign_accounts
  where campaign_id = p_campaign_id
  for update;

  if v_account.available + p_available_delta < 0 then
    raise exception 'Saldo insuficiente en la campaña "%": disponible USD %, necesario USD %. Cargá saldo desde el estado de cuenta de la campaña.',
      v_title, v_account.available, abs(p_available_delta);
  end if;

  if v_account.held + p_held_delta < 0 then
    raise exception 'La campaña no tiene ese monto retenido';
  end if;

  update public.campaign_accounts
  set available = available + p_available_delta,
      held = held + p_held_delta,
      deposited = deposited + case when p_kind in ('deposit', 'transfer_in', 'migration') then p_amount else 0 end,
      released = released + case when p_kind = 'release' then p_amount else 0 end,
      refunded_out = refunded_out
        + case when p_kind = 'card_refund' then p_amount
               when p_kind = 'adjustment' and p_available_delta > 0 then -p_amount
               else 0 end,
      updated_at = now()
  where campaign_id = p_campaign_id
  returning * into v_account;

  insert into public.campaign_transactions (
    campaign_id, brand_id, collaboration_id, payment_id, kind, amount,
    available_delta, held_delta, available_after, held_after, description
  )
  values (
    p_campaign_id, v_brand, p_collaboration_id, p_payment_id, p_kind, p_amount,
    p_available_delta, p_held_delta, v_account.available, v_account.held, p_description
  )
  returning id into v_tx;

  return v_tx;
end;
$$;

revoke all on function public.campaign_entry(uuid, text, numeric, numeric, numeric, text, uuid, uuid)
  from public, anon, authenticated;

-- Cada campaña nueva nace con su cuenta en cero.
create or replace function public.create_campaign_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.campaign_accounts (campaign_id, brand_id)
  values (new.id, new.brand_id)
  on conflict (campaign_id) do nothing;
  return new;
end;
$$;

drop trigger if exists campaigns_create_account on public.campaigns;
create trigger campaigns_create_account
  after insert on public.campaigns
  for each row execute function public.create_campaign_account();

-- ---------- 5. MIGRACIÓN DE DATOS EXISTENTES ----------
insert into public.campaign_accounts (campaign_id, brand_id)
select id, brand_id from public.campaigns
on conflict (campaign_id) do nothing;

-- Las colaboraciones viejas se fondearon desde la wallet de la marca.
-- Se reflejan en la cuenta de su campaña para que el estado de cuenta
-- cierre: entra el monto ("migración"), se retiene, y si ya se aprobó,
-- se libera. Las ya reembolsadas no se migran (esa plata ya volvió a la
-- wallet de la marca).
do $$
declare
  r record;
begin
  for r in
    select c.id, c.campaign_id, c.amount, c.payment_status
    from public.collaborations c
    where c.payment_status in ('held', 'released')
      and not exists (
        select 1 from public.campaign_transactions t
        where t.collaboration_id = c.id
      )
    order by c.created_at
  loop
    perform public.campaign_entry(
      r.campaign_id, 'migration', r.amount, r.amount, 0,
      'Fondos migrados desde la wallet de la marca', r.id, null
    );
    perform public.campaign_entry(
      r.campaign_id, 'hold', r.amount, -r.amount, r.amount,
      'Retenido en escrow (colaboración existente)', r.id, null
    );
    if r.payment_status = 'released' then
      perform public.campaign_entry(
        r.campaign_id, 'release', r.amount, 0, -r.amount,
        'Pago liberado al creador (colaboración existente)', r.id, null
      );
    end if;
  end loop;
end $$;

-- ---------- 6. RETENER AL ACEPTAR (reemplaza la versión de collaborations.sql) ----------
create or replace function public.ensure_collaboration(
  p_application_id uuid,
  p_amount numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_creator uuid;
  v_creator_name text;
  v_campaign uuid;
  v_brand uuid;
  v_title text;
  v_description text;
  v_category text;
  v_deliverables text;
  v_deadline date;
  v_budget_min numeric;
  v_budget_max numeric;
  v_amount numeric;
  v_commission numeric;
  v_creator_amount numeric;
  v_collaboration uuid;
begin
  select a.creator_id, a.campaign_id, c.brand_id, c.title, c.description,
         c.category, c.deliverables, c.deadline, c.budget_min, c.budget_max,
         p.full_name
    into v_creator, v_campaign, v_brand, v_title, v_description,
         v_category, v_deliverables, v_deadline, v_budget_min, v_budget_max,
         v_creator_name
  from public.applications a
  join public.campaigns c on c.id = a.campaign_id
  join public.profiles p on p.id = a.creator_id
  where a.id = p_application_id;

  if v_brand is null then
    raise exception 'La postulación no existe';
  end if;

  select id into v_collaboration
  from public.collaborations
  where application_id = p_application_id;

  if v_collaboration is not null then
    return v_collaboration;
  end if;

  v_amount := round(coalesce(p_amount, v_budget_min), 2);

  if v_amount is null or v_amount <= 0 then
    raise exception 'El monto de la colaboración es inválido';
  end if;

  -- La marca elige cuánto pagar, pero dentro del rango que publicó.
  if v_amount < v_budget_min
     or v_amount > greatest(v_budget_min, coalesce(v_budget_max, v_budget_min)) then
    raise exception 'El monto tiene que estar entre USD % y USD % (el rango del brief)',
      v_budget_min, greatest(v_budget_min, coalesce(v_budget_max, v_budget_min));
  end if;

  v_commission := round(v_amount * 0.06, 2);
  v_creator_amount := v_amount - v_commission;

  insert into public.collaborations (
    campaign_id, application_id, brand_id, creator_id,
    amount, commission_amount, creator_amount, brief_snapshot, deadline
  )
  values (
    v_campaign, p_application_id, v_brand, v_creator,
    v_amount, v_commission, v_creator_amount,
    jsonb_build_object(
      'title', v_title,
      'description', v_description,
      'category', v_category,
      'deliverables', v_deliverables,
      'deadline', v_deadline,
      'budget_min', v_budget_min,
      'budget_max', v_budget_max
    ),
    v_deadline
  )
  returning id into v_collaboration;

  -- Si la campaña no tiene saldo, campaign_entry corta todo (rollback).
  perform public.campaign_entry(
    v_campaign, 'hold', v_amount, -v_amount, v_amount,
    'Retenido para ' || coalesce(v_creator_name, 'el creador'),
    v_collaboration, null
  );

  return v_collaboration;
end;
$$;

-- ---------- 7. LIBERAR / DEVOLVER (usadas por la marca y por el admin) ----------
create or replace function public.release_collaboration_payment(
  p_collaboration_id uuid,
  p_description text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_collab public.collaborations%rowtype;
  v_creator_name text;
begin
  select * into v_collab
  from public.collaborations
  where id = p_collaboration_id
  for update;

  if v_collab.id is null then
    raise exception 'La colaboración no existe';
  end if;

  if v_collab.payment_status <> 'held' then
    raise exception 'El pago de esta colaboración ya no está retenido';
  end if;

  update public.collaborations
  set status = 'approved', payment_status = 'released'
  where id = p_collaboration_id;

  insert into public.wallets (user_id, balance)
  values (v_collab.creator_id, 0)
  on conflict (user_id) do nothing;

  update public.wallets
  set balance = balance + v_collab.creator_amount, updated_at = now()
  where user_id = v_collab.creator_id;

  insert into public.wallet_transactions (user_id, collaboration_id, kind, amount)
  values (v_collab.creator_id, p_collaboration_id, 'release', v_collab.creator_amount);

  select full_name into v_creator_name
  from public.profiles where id = v_collab.creator_id;

  perform public.campaign_entry(
    v_collab.campaign_id, 'release', v_collab.amount, 0, -v_collab.amount,
    coalesce(
      p_description,
      'Pago liberado a ' || coalesce(v_creator_name, 'el creador') ||
        ' (USD ' || to_char(v_collab.creator_amount, 'FM999G999G990D00') ||
        ' + comisión Gaia USD ' || to_char(v_collab.commission_amount, 'FM999G999G990D00') || ')'
    ),
    p_collaboration_id, null
  );

  perform public.notify(
    v_collab.brand_id,
    'payment_released',
    'Pago liberado a ' || coalesce(v_creator_name, 'el creador'),
    'Se liberaron USD ' || to_char(v_collab.amount, 'FM999G999G990D00') ||
      ' de la cuenta de la campaña.',
    '/collaborations/' || p_collaboration_id::text
  );
end;
$$;

create or replace function public.refund_collaboration_payment(
  p_collaboration_id uuid,
  p_description text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_collab public.collaborations%rowtype;
begin
  select * into v_collab
  from public.collaborations
  where id = p_collaboration_id
  for update;

  if v_collab.id is null then
    raise exception 'La colaboración no existe';
  end if;

  if v_collab.status in ('approved', 'cancelled') then
    raise exception 'La colaboración ya está cerrada';
  end if;

  if v_collab.payment_status = 'held' then
    perform public.campaign_entry(
      v_collab.campaign_id, 'refund', v_collab.amount, v_collab.amount, -v_collab.amount,
      coalesce(p_description, 'Devolución por colaboración cancelada'),
      p_collaboration_id, null
    );

    update public.collaborations
    set status = 'cancelled', payment_status = 'refunded'
    where id = p_collaboration_id;
  else
    update public.collaborations
    set status = 'cancelled'
    where id = p_collaboration_id;
  end if;
end;
$$;

revoke all on function public.release_collaboration_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.refund_collaboration_payment(uuid, text) from public, anon, authenticated;

-- ---------- 8. REVISAR ENTREGA (reemplaza la versión de collaborations.sql) ----------
create or replace function public.review_deliverable(
  p_deliverable_id uuid,
  p_decision text,
  p_feedback text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_collaboration uuid;
  v_brand uuid;
  v_version int;
  v_deliverable_status text;
  v_has_newer boolean;
begin
  select d.collaboration_id, d.version, d.status, c.brand_id
    into v_collaboration, v_version, v_deliverable_status, v_brand
  from public.deliverables d
  join public.collaborations c on c.id = d.collaboration_id
  where d.id = p_deliverable_id;

  if v_collaboration is null then
    raise exception 'La entrega no existe';
  end if;

  if v_brand <> auth.uid() then
    raise exception 'Solo la marca dueña puede revisar la entrega';
  end if;

  if public.has_open_dispute(v_collaboration) then
    raise exception 'Hay una disputa abierta: la resuelve el equipo de Gaia';
  end if;

  if v_deliverable_status <> 'submitted' then
    raise exception 'Esta entrega ya fue revisada';
  end if;

  select exists (
    select 1 from public.deliverables
    where collaboration_id = v_collaboration
      and version > v_version
  ) into v_has_newer;

  if v_has_newer then
    raise exception 'Solo se puede revisar la última versión';
  end if;

  if p_decision = 'approved' then
    update public.deliverables
    set status = 'approved',
        feedback = nullif(btrim(coalesce(p_feedback, '')), ''),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_deliverable_id;

    perform public.release_collaboration_payment(v_collaboration, null);

  elsif p_decision = 'changes_requested' then
    if nullif(btrim(coalesce(p_feedback, '')), '') is null then
      raise exception 'Contale al creador qué cambios necesita';
    end if;

    if v_version >= 3 then
      raise exception 'Es la última versión: aprobala o cancelá la colaboración';
    end if;

    update public.deliverables
    set status = 'changes_requested',
        feedback = btrim(p_feedback),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_deliverable_id;

    update public.collaborations
    set status = 'in_progress'
    where id = v_collaboration;
  else
    raise exception 'Decisión inválida: usá approved o changes_requested';
  end if;
end;
$$;

-- ---------- 9. CANCELAR (reemplaza la versión de collaborations.sql) ----------
create or replace function public.cancel_collaboration(
  p_collaboration_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand uuid;
begin
  select brand_id into v_brand
  from public.collaborations
  where id = p_collaboration_id;

  if v_brand is null then
    raise exception 'La colaboración no existe';
  end if;

  if v_brand <> auth.uid() then
    raise exception 'Solo la marca dueña puede cancelar la colaboración';
  end if;

  if public.has_open_dispute(p_collaboration_id) then
    raise exception 'Hay una disputa abierta: la resuelve el equipo de Gaia';
  end if;

  perform public.refund_collaboration_payment(
    p_collaboration_id,
    'Devolución: la marca canceló la colaboración' ||
      coalesce(' (' || nullif(btrim(p_reason), '') || ')', '')
  );
end;
$$;

-- El aviso al creador ahora dice adónde volvió la plata.
create or replace function public.notify_collaboration_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campaign text;
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    select title into v_campaign
    from public.campaigns
    where id = new.campaign_id;

    perform public.notify(
      new.creator_id,
      'collaboration_cancelled',
      'Colaboración cancelada',
      'Se canceló "' || coalesce(v_campaign, 'la campaña') ||
        '". El pago retenido volvió a la cuenta de la campaña.',
      '/collaborations/' || new.id::text
    );
  end if;

  return new;
end;
$$;

-- ---------- 10. CARGAR SALDO EN UNA CAMPAÑA (webhook de Stripe) ----------
create or replace function public.process_campaign_funding(
  p_session_id text,
  p_user_id uuid,
  p_campaign_id uuid,
  p_amount numeric,
  p_payment_intent text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment uuid;
  v_brand uuid;
  v_title text;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Monto inválido';
  end if;

  select brand_id, title into v_brand, v_title
  from public.campaigns where id = p_campaign_id;

  if v_brand is null then
    raise exception 'La campaña no existe';
  end if;

  if v_brand <> p_user_id then
    raise exception 'La campaña no pertenece a quien pagó';
  end if;

  -- Idempotencia: la misma session de Stripe no acredita dos veces.
  insert into public.payments (
    user_id, stripe_session_id, stripe_payment_intent, campaign_id, kind,
    amount, currency, status, paid_at, description
  )
  values (
    p_user_id, p_session_id, p_payment_intent, p_campaign_id, 'campaign_funding',
    p_amount, 'usd', 'paid', now(), 'Carga de saldo: ' || v_title
  )
  on conflict (stripe_session_id) do nothing
  returning id into v_payment;

  if v_payment is null then
    return false;
  end if;

  perform public.campaign_entry(
    p_campaign_id, 'deposit', p_amount, p_amount, 0,
    'Carga con tarjeta (Stripe)', null, v_payment
  );

  perform public.notify(
    p_user_id,
    'campaign_funded',
    'Cargaste USD ' || to_char(p_amount, 'FM999G999G990D00') || ' en "' || v_title || '"',
    'El saldo ya está disponible para aceptar postulaciones.',
    '/campaigns/' || p_campaign_id::text || '/account'
  );

  return true;
end;
$$;

-- ---------- 11. MOVER SALDO ENTRE CAMPAÑAS (marca) ----------
create or replace function public.transfer_campaign_funds(
  p_from_campaign uuid,
  p_to_campaign uuid,
  p_amount numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from_title text;
  v_to_title text;
  v_amount numeric := round(p_amount, 2);
begin
  if v_amount is null or v_amount <= 0 then
    raise exception 'Ingresá un monto mayor a cero';
  end if;

  if p_from_campaign = p_to_campaign then
    raise exception 'Elegí una campaña distinta';
  end if;

  select title into v_from_title from public.campaigns
  where id = p_from_campaign and brand_id = auth.uid();
  select title into v_to_title from public.campaigns
  where id = p_to_campaign and brand_id = auth.uid();

  if v_from_title is null or v_to_title is null then
    raise exception 'Solo podés mover saldo entre tus propias campañas';
  end if;

  perform public.campaign_entry(
    p_from_campaign, 'transfer_out', v_amount, -v_amount, 0,
    'Transferido a "' || v_to_title || '"', null, null
  );
  perform public.campaign_entry(
    p_to_campaign, 'transfer_in', v_amount, v_amount, 0,
    'Transferido desde "' || v_from_title || '"', null, null
  );
end;
$$;

-- ---------- 12. USAR SALDO A FAVOR (wallet vieja de la marca) ----------
create or replace function public.use_brand_credit(
  p_campaign_id uuid,
  p_amount numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance numeric;
  v_title text;
  v_amount numeric := round(p_amount, 2);
begin
  if v_amount is null or v_amount <= 0 then
    raise exception 'Ingresá un monto mayor a cero';
  end if;

  select title into v_title from public.campaigns
  where id = p_campaign_id and brand_id = auth.uid();

  if v_title is null then
    raise exception 'Solo podés cargar saldo en tus propias campañas';
  end if;

  select balance into v_balance
  from public.wallets
  where user_id = auth.uid()
  for update;

  if coalesce(v_balance, 0) < v_amount then
    raise exception 'Tu saldo a favor es USD %', coalesce(v_balance, 0);
  end if;

  update public.wallets
  set balance = balance - v_amount, updated_at = now()
  where user_id = auth.uid();

  insert into public.wallet_transactions (user_id, kind, amount)
  values (auth.uid(), 'campaign_transfer', -v_amount);

  perform public.campaign_entry(
    p_campaign_id, 'transfer_in', v_amount, v_amount, 0,
    'Desde tu saldo a favor', null, null
  );
end;
$$;

-- ---------- 13. DEVOLVER SALDO A LA TARJETA (Stripe refunds) ----------
-- Dos pasos para no perder plata si Stripe falla:
--   1) reserve: descuenta el saldo y anota el reembolso (antes de llamar a Stripe)
--   2a) confirm: guarda el id del refund de Stripe
--   2b) revert: si Stripe rechazó, devuelve el saldo con un ajuste
create or replace function public.card_refund_reserve(
  p_user_id uuid,
  p_payment_id uuid,
  p_amount numeric
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments%rowtype;
  v_amount numeric := round(p_amount, 2);
begin
  select * into v_payment
  from public.payments
  where id = p_payment_id
  for update;

  if v_payment.id is null or v_payment.user_id <> p_user_id
     or v_payment.kind <> 'campaign_funding' or v_payment.status <> 'paid'
     or v_payment.campaign_id is null then
    raise exception 'Ese pago no se puede reembolsar';
  end if;

  if v_amount <= 0 or v_payment.amount - v_payment.refunded_amount < v_amount then
    raise exception 'El monto supera lo que queda por reembolsar de ese pago';
  end if;

  update public.payments
  set refunded_amount = refunded_amount + v_amount
  where id = p_payment_id;

  return public.campaign_entry(
    v_payment.campaign_id, 'card_refund', v_amount, -v_amount, 0,
    'Reembolso a la tarjeta (Stripe)', null, p_payment_id
  );
end;
$$;

create or replace function public.card_refund_confirm(
  p_transaction_id uuid,
  p_refund_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.campaign_transactions%rowtype;
  v_title text;
begin
  update public.campaign_transactions
  set external_ref = p_refund_id
  where id = p_transaction_id and kind = 'card_refund'
  returning * into v_tx;

  if v_tx.id is null then
    raise exception 'Movimiento de reembolso inexistente';
  end if;

  select title into v_title from public.campaigns where id = v_tx.campaign_id;

  perform public.notify(
    v_tx.brand_id,
    'card_refund',
    'Reembolsamos USD ' || to_char(v_tx.amount, 'FM999G999G990D00') || ' a tu tarjeta',
    'Salió del saldo de "' || coalesce(v_title, 'la campaña') ||
      '". Puede tardar de 5 a 10 días hábiles en verse en el resumen.',
    '/campaigns/' || v_tx.campaign_id::text || '/account'
  );
end;
$$;

create or replace function public.card_refund_revert(
  p_transaction_id uuid,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.campaign_transactions%rowtype;
begin
  select * into v_tx
  from public.campaign_transactions
  where id = p_transaction_id and kind = 'card_refund' and external_ref is null;

  if v_tx.id is null then
    raise exception 'No hay un reembolso pendiente para revertir';
  end if;

  update public.campaign_transactions
  set external_ref = 'revertido'
  where id = p_transaction_id;

  update public.payments
  set refunded_amount = refunded_amount - v_tx.amount
  where id = v_tx.payment_id;

  perform public.campaign_entry(
    v_tx.campaign_id, 'adjustment', v_tx.amount, v_tx.amount, 0,
    'Reverso: Stripe rechazó el reembolso' || coalesce(' (' || left(p_error, 120) || ')', ''),
    null, v_tx.payment_id
  );
end;
$$;

-- ---------- 14. PREMIUM: renovaciones y cancelación ----------
alter table public.profiles
  add column if not exists premium_subscription_id text,
  add column if not exists premium_cancel_at timestamptz;

create or replace function public.activate_premium(
  p_session_id text,
  p_user_id uuid,
  p_amount numeric,
  p_subscription_id text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted int;
begin
  insert into public.payments (
    user_id, stripe_session_id, stripe_subscription_id, kind, amount,
    currency, status, paid_at, description
  )
  values (
    p_user_id, p_session_id, p_subscription_id, 'premium', coalesce(p_amount, 0),
    'usd', 'paid', now(), 'Suscripción Premium (primer mes)'
  )
  on conflict (stripe_session_id) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return false;
  end if;

  update public.profiles
  set plan = 'premium',
      premium_until = now() + interval '31 days',
      premium_subscription_id = coalesce(p_subscription_id, premium_subscription_id),
      premium_cancel_at = null,
      updated_at = now()
  where id = p_user_id;

  perform public.notify(
    p_user_id, 'premium_activated', '¡Ya sos Premium!',
    'Tu badge y el destacado en el feed ya están activos.', '/premium'
  );

  return true;
end;
$$;

-- invoice.paid de Stripe: cada mes que se cobra, extiende el plan.
create or replace function public.renew_premium(
  p_invoice_id text,
  p_user_id uuid,
  p_amount numeric,
  p_subscription_id text,
  p_period_end timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment uuid;
begin
  insert into public.payments (
    user_id, stripe_invoice_id, stripe_subscription_id, kind, amount,
    currency, status, paid_at, description
  )
  values (
    p_user_id, p_invoice_id, p_subscription_id, 'premium', coalesce(p_amount, 0),
    'usd', 'paid', now(), 'Renovación mensual Premium'
  )
  on conflict (stripe_invoice_id) where stripe_invoice_id is not null do nothing
  returning id into v_payment;

  if v_payment is null then
    return false;
  end if;

  update public.profiles
  set plan = 'premium',
      premium_until = greatest(coalesce(premium_until, now()), p_period_end),
      premium_subscription_id = p_subscription_id,
      updated_at = now()
  where id = p_user_id;

  perform public.notify(
    p_user_id, 'premium_renewed', 'Renovamos tu Premium',
    'Cobramos USD ' || to_char(coalesce(p_amount, 0), 'FM999G999G990D00') ||
      '. Tu plan sigue activo hasta el ' || to_char(p_period_end, 'DD/MM/YY') || '.',
    '/premium'
  );

  return true;
end;
$$;

create or replace function public.set_premium_cancel_at(
  p_user_id uuid,
  p_cancel_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_previous timestamptz;
begin
  select premium_cancel_at into v_previous from public.profiles where id = p_user_id;

  update public.profiles
  set premium_cancel_at = p_cancel_at, updated_at = now()
  where id = p_user_id;

  if p_cancel_at is not null and v_previous is null then
    perform public.notify(
      p_user_id, 'premium_cancelled', 'Cancelaste tu Premium',
      'No se te va a cobrar más. Los beneficios siguen hasta el ' ||
        to_char(p_cancel_at, 'DD/MM/YY') || '.',
      '/premium'
    );
  end if;
end;
$$;

create or replace function public.deactivate_premium(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set plan = 'free',
      premium_until = null,
      premium_subscription_id = null,
      premium_cancel_at = null,
      updated_at = now()
  where id = p_user_id;
end;
$$;

-- ---------- 15. PERMISOS ----------
-- OJO: toda función nace con EXECUTE para PUBLIC; hay que revocarlo.
revoke all on function public.has_open_dispute(uuid) from public, anon;
grant execute on function public.has_open_dispute(uuid) to authenticated, service_role;

revoke all on function public.process_campaign_funding(text, uuid, uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.card_refund_reserve(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.card_refund_confirm(uuid, text) from public, anon, authenticated;
revoke all on function public.card_refund_revert(uuid, text) from public, anon, authenticated;
revoke all on function public.activate_premium(text, uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.renew_premium(text, uuid, numeric, text, timestamptz) from public, anon, authenticated;
revoke all on function public.set_premium_cancel_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.deactivate_premium(uuid) from public, anon, authenticated;

grant execute on function public.process_campaign_funding(text, uuid, uuid, numeric, text) to service_role;
grant execute on function public.card_refund_reserve(uuid, uuid, numeric) to service_role;
grant execute on function public.card_refund_confirm(uuid, text) to service_role;
grant execute on function public.card_refund_revert(uuid, text) to service_role;
grant execute on function public.activate_premium(text, uuid, numeric, text) to service_role;
grant execute on function public.renew_premium(text, uuid, numeric, text, timestamptz) to service_role;
grant execute on function public.set_premium_cancel_at(uuid, timestamptz) to service_role;
grant execute on function public.deactivate_premium(uuid) to service_role;
grant execute on function public.notify(uuid, text, text, text, text) to service_role;

revoke all on function public.transfer_campaign_funds(uuid, uuid, numeric) from public, anon;
revoke all on function public.use_brand_credit(uuid, numeric) from public, anon;
grant execute on function public.transfer_campaign_funds(uuid, uuid, numeric) to authenticated;
grant execute on function public.use_brand_credit(uuid, numeric) to authenticated;

-- review/cancel/accept mantienen los grants de collaborations.sql
-- (create or replace conserva los permisos existentes).
