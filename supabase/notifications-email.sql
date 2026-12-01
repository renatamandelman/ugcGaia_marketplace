-- ============================================
-- GaiaUGC — Notificaciones por etapa + cola de mails
-- Ejecutar ANTES de campaign-accounts.sql y admin.sql
-- ============================================
--
-- Cada notificación in-app es también un mail pendiente (outbox):
--   notifications.email_status = 'pending' → el servidor de Next lo toma con
--   claim_pending_emails(), lo manda por Resend y lo marca 'sent'/'failed'.
--
-- Así los mails salen de la misma fuente de verdad que las notificaciones
-- (los triggers de la base), sin que ninguna acción tenga que acordarse de
-- mandar un mail a mano.

-- ---------- 1. TIPOS DE NOTIFICACIÓN ----------
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check check (
    type in (
      -- Brief
      'new_brief_match',
      'brief_available',
      -- Postulación
      'application_received',
      'application_accepted',
      'application_rejected',
      -- Entrega y aprobación
      'deliverable_submitted',
      'changes_requested',
      'deliverable_approved',
      'collaboration_cancelled',
      -- Cobro y pagos
      'payment_released',
      'campaign_funded',
      'card_refund',
      'withdrawal_requested',
      'withdrawal_paid',
      -- Premium
      'premium_activated',
      'premium_renewed',
      'premium_payment_failed',
      'premium_cancelled',
      -- Moderación y conflictos
      'dispute_opened',
      'dispute_resolved',
      'account_suspended',
      'account_restored',
      'campaign_moderated',
      -- Chat
      'message_received'
    )
  );

-- ---------- 2. COLA DE MAILS ----------
alter table public.notifications
  add column if not exists email_status text not null default 'pending',
  add column if not exists email_attempts int not null default 0,
  add column if not exists email_error text,
  add column if not exists emailed_at timestamptz,
  add column if not exists email_claimed_at timestamptz;

alter table public.notifications
  drop constraint if exists notifications_email_status_check;

alter table public.notifications
  add constraint notifications_email_status_check
  check (email_status in ('pending', 'sending', 'sent', 'skipped', 'failed'));

-- Las notificaciones viejas no se mandan por mail (evita una avalancha
-- de mails atrasados al configurar Resend por primera vez).
update public.notifications
set email_status = 'skipped', email_error = 'Anterior a la cola de mails'
where email_status = 'pending'
  and created_at < now() - interval '1 hour';

create index if not exists notifications_email_pending_idx
  on public.notifications (created_at)
  where email_status in ('pending', 'sending');

-- Preferencia del usuario: recibir o no los avisos por mail.
alter table public.profiles
  add column if not exists email_notifications boolean not null default true;

-- ---------- 3. TOMAR MAILS PENDIENTES (sin duplicar envíos) ----------
-- FOR UPDATE SKIP LOCKED: si dos procesos corren a la vez, cada uno toma
-- filas distintas. Un 'sending' de más de 10 minutos se considera colgado
-- y se vuelve a tomar.
create or replace function public.claim_pending_emails(p_limit int default 20)
returns setof public.notifications
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Lo que quedó viejo sin mandarse no se manda más.
  update public.notifications
  set email_status = 'skipped', email_error = 'Expirado (más de 48 h en cola)'
  where email_status in ('pending', 'sending')
    and created_at < now() - interval '48 hours';

  return query
  with claimed as (
    update public.notifications n
    set email_status = 'sending',
        email_claimed_at = now(),
        email_attempts = n.email_attempts + 1
    where n.id in (
      select q.id from public.notifications q
      where q.email_status = 'pending'
         or (q.email_status = 'sending' and q.email_claimed_at < now() - interval '10 minutes')
      order by q.created_at
      limit greatest(1, least(p_limit, 50))
      for update skip locked
    )
    returning n.*
  )
  select * from claimed;
end;
$$;

revoke all on function public.claim_pending_emails(int) from public, anon, authenticated;
grant execute on function public.claim_pending_emails(int) to service_role;

-- ---------- 4. HELPER PARA NOTIFICAR ----------
create or replace function public.notify(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_link text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null then
    return;
  end if;

  insert into public.notifications (user_id, type, title, body, link)
  values (p_user_id, p_type, p_title, p_body, p_link);
end;
$$;

revoke all on function public.notify(uuid, text, text, text, text) from public, anon, authenticated;

-- ---------- 5. ETAPA BRIEF: aviso a creadores con tags en común ----------
create or replace function public.notify_new_brief_match()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand text;
  r record;
begin
  if new.status <> 'open' or coalesce(array_length(new.tags, 1), 0) = 0 then
    return new;
  end if;

  select full_name into v_brand from public.profiles where id = new.brand_id;

  for r in
    select p.id
    from public.profiles p
    where p.role = 'creator'
      and p.tags && new.tags
    order by cardinality(array(select unnest(p.tags) intersect select unnest(new.tags))) desc
    limit 50
  loop
    perform public.notify(
      r.id,
      'new_brief_match',
      'Nuevo brief para vos: ' || new.title,
      coalesce(v_brand, 'Una marca') || ' publicó un brief que coincide con tus tags.',
      '/campaigns/' || new.id::text
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists campaigns_notify_brief_match on public.campaigns;
create trigger campaigns_notify_brief_match
  after insert on public.campaigns
  for each row execute function public.notify_new_brief_match();

-- ---------- 6. ETAPA COBRO: retiros del creador ----------
create or replace function public.notify_withdrawal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amount text := 'USD ' || to_char(new.amount, 'FM999G999G990D00');
begin
  if tg_op = 'INSERT' then
    perform public.notify(
      new.user_id,
      'withdrawal_requested',
      'Pediste un retiro de ' || v_amount,
      'Lo transferimos a tu cuenta terminada en ' || right(new.destination, 4) || '. Te avisamos cuando se acredite.',
      '/wallet'
    );
  elsif new.status = 'paid' and old.status <> 'paid' then
    perform public.notify(
      new.user_id,
      'withdrawal_paid',
      '¡Cobraste ' || v_amount || '!',
      'Transferimos el retiro a tu cuenta terminada en ' || right(new.destination, 4) || '.',
      '/wallet'
    );
  end if;

  return new;
end;
$$;

drop trigger if exists withdrawals_notify on public.withdrawals;
create trigger withdrawals_notify
  after insert or update of status on public.withdrawals
  for each row execute function public.notify_withdrawal();
