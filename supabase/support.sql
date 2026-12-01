-- ============================================
-- GaiaUGC — Soporte: tickets entre usuarios y el admin
-- Ejecutar DESPUÉS de admin.sql y admin-role.sql
-- ============================================
--
-- Un creador o una marca abre un ticket (opcionalmente atado a una
-- colaboración o campaña). El admin responde desde /admin/support y queda
-- una conversación. Cada respuesta genera notificación + mail.
--
-- Las cuentas suspendidas SÍ pueden escribir a soporte (es la vía para
-- reclamar la suspensión).

-- ---------- 1. TIPOS DE NOTIFICACIÓN ----------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check check (
    type in (
      'new_brief_match', 'brief_available',
      'application_received', 'application_accepted', 'application_rejected',
      'deliverable_submitted', 'changes_requested', 'deliverable_approved',
      'collaboration_cancelled',
      'payment_released', 'campaign_funded', 'card_refund',
      'withdrawal_requested', 'withdrawal_paid',
      'premium_activated', 'premium_renewed', 'premium_payment_failed', 'premium_cancelled',
      'dispute_opened', 'dispute_resolved',
      'account_suspended', 'account_restored', 'campaign_moderated',
      'support_ticket', 'support_reply',
      'message_received'
    )
  );

-- ---------- 2. TABLAS ----------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null check (char_length(btrim(subject)) between 3 and 120),
  category text not null default 'general' check (
    category in ('general', 'payments', 'collaboration', 'campaign', 'account', 'bug')
  ),
  collaboration_id uuid references public.collaborations(id) on delete set null,
  campaign_id uuid references public.campaigns(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  user_unread boolean not null default false,
  admin_unread boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  from_admin boolean not null default false,
  body text not null check (btrim(body) <> '' and char_length(body) <= 4000),
  created_at timestamptz not null default now()
);

create index if not exists support_tickets_user_idx
  on public.support_tickets (user_id, last_message_at desc);
create index if not exists support_tickets_status_idx
  on public.support_tickets (status, last_message_at desc);
create index if not exists support_messages_ticket_idx
  on public.support_messages (ticket_id, created_at);

alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;

drop policy if exists "Users view their tickets" on public.support_tickets;
create policy "Users view their tickets"
  on public.support_tickets for select using (auth.uid() = user_id);

drop policy if exists "Users view their ticket messages" on public.support_messages;
create policy "Users view their ticket messages"
  on public.support_messages for select using (
    exists (
      select 1 from public.support_tickets t
      where t.id = support_messages.ticket_id and t.user_id = auth.uid()
    )
  );

-- Solo lectura desde el cliente: se escribe por RPC.
revoke all on public.support_tickets from anon, authenticated;
revoke all on public.support_messages from anon, authenticated;
grant select on public.support_tickets to authenticated;
grant select on public.support_messages to authenticated;
grant all on public.support_tickets to service_role;
grant all on public.support_messages to service_role;

-- ---------- 3. USUARIO: abrir ticket ----------
create or replace function public.open_support_ticket(
  p_subject text,
  p_category text,
  p_body text,
  p_collaboration_id uuid default null,
  p_campaign_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket uuid;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'Iniciá sesión para escribir a soporte';
  end if;

  if char_length(btrim(coalesce(p_subject, ''))) < 3 then
    raise exception 'Poné un asunto (mínimo 3 caracteres)';
  end if;

  if char_length(btrim(coalesce(p_body, ''))) < 10 then
    raise exception 'Contanos un poco más (mínimo 10 caracteres)';
  end if;

  -- El contexto tiene que ser del usuario: no se puede adjuntar una
  -- colaboración o campaña ajena.
  if p_collaboration_id is not null and not exists (
    select 1 from public.collaborations
    where id = p_collaboration_id and auth.uid() in (brand_id, creator_id)
  ) then
    raise exception 'Esa colaboración no es tuya';
  end if;

  if p_campaign_id is not null and not exists (
    select 1 from public.campaigns c
    where c.id = p_campaign_id
      and (c.brand_id = auth.uid() or public.has_applied(c.id))
  ) then
    raise exception 'Esa campaña no es tuya';
  end if;

  insert into public.support_tickets (
    user_id, subject, category, collaboration_id, campaign_id
  )
  values (
    auth.uid(),
    left(btrim(p_subject), 120),
    case when p_category in ('general', 'payments', 'collaboration', 'campaign', 'account', 'bug')
         then p_category else 'general' end,
    p_collaboration_id,
    p_campaign_id
  )
  returning id into v_ticket;

  insert into public.support_messages (ticket_id, sender_id, from_admin, body)
  values (v_ticket, auth.uid(), false, btrim(p_body));

  select full_name into v_name from public.profiles where id = auth.uid();

  perform public.notify_admins(
    'support_ticket',
    'Soporte: ' || left(btrim(p_subject), 80),
    coalesce(nullif(v_name, ''), 'Un usuario') || ' escribió: ' || left(btrim(p_body), 140),
    '/admin/support/' || v_ticket::text
  );

  return v_ticket;
end;
$$;

-- ---------- 4. USUARIO: responder ----------
create or replace function public.reply_support_ticket(
  p_ticket_id uuid,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
begin
  select * into v_ticket
  from public.support_tickets
  where id = p_ticket_id
  for update;

  if v_ticket.id is null or v_ticket.user_id <> auth.uid() then
    raise exception 'El pedido de soporte no existe';
  end if;

  if btrim(coalesce(p_body, '')) = '' then
    raise exception 'Escribí un mensaje';
  end if;

  insert into public.support_messages (ticket_id, sender_id, from_admin, body)
  values (p_ticket_id, auth.uid(), false, btrim(p_body));

  -- Responder un ticket cerrado lo reabre.
  update public.support_tickets
  set status = 'open',
      admin_unread = true,
      user_unread = false,
      updated_at = now(),
      last_message_at = now()
  where id = p_ticket_id;

  perform public.notify_admins(
    'support_ticket',
    'Respuesta en soporte: ' || left(v_ticket.subject, 80),
    left(btrim(p_body), 160),
    '/admin/support/' || p_ticket_id::text
  );
end;
$$;

create or replace function public.mark_support_ticket_read(p_ticket_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.support_tickets
  set user_unread = false
  where id = p_ticket_id and user_id = auth.uid();
$$;

-- ---------- 5. ADMIN: responder y cambiar estado (vía service role) ----------
create or replace function public.admin_reply_support(
  p_ticket_id uuid,
  p_body text,
  p_admin_id uuid,
  p_close boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
begin
  if not public.is_admin(p_admin_id) then
    raise exception 'Solo un admin puede responder';
  end if;

  select * into v_ticket
  from public.support_tickets
  where id = p_ticket_id
  for update;

  if v_ticket.id is null then
    raise exception 'El pedido de soporte no existe';
  end if;

  if btrim(coalesce(p_body, '')) = '' then
    raise exception 'Escribí una respuesta';
  end if;

  insert into public.support_messages (ticket_id, sender_id, from_admin, body)
  values (p_ticket_id, p_admin_id, true, btrim(p_body));

  update public.support_tickets
  set status = case when p_close then 'closed' else 'answered' end,
      user_unread = true,
      admin_unread = false,
      updated_at = now(),
      last_message_at = now()
  where id = p_ticket_id;

  perform public.notify(
    v_ticket.user_id,
    'support_reply',
    'Soporte respondió: ' || left(v_ticket.subject, 80),
    left(btrim(p_body), 180),
    '/support/' || p_ticket_id::text
  );
end;
$$;

create or replace function public.admin_set_support_status(
  p_ticket_id uuid,
  p_status text,
  p_admin_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(p_admin_id) then
    raise exception 'Solo un admin puede cambiar el estado';
  end if;

  if p_status not in ('open', 'answered', 'closed') then
    raise exception 'Estado inválido';
  end if;

  update public.support_tickets
  set status = p_status, admin_unread = false, updated_at = now()
  where id = p_ticket_id;
end;
$$;

create or replace function public.admin_mark_support_read(p_ticket_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.support_tickets set admin_unread = false where id = p_ticket_id;
$$;

-- ---------- 6. PERMISOS ----------
revoke all on function public.open_support_ticket(text, text, text, uuid, uuid) from public, anon;
revoke all on function public.reply_support_ticket(uuid, text) from public, anon;
revoke all on function public.mark_support_ticket_read(uuid) from public, anon;
grant execute on function public.open_support_ticket(text, text, text, uuid, uuid) to authenticated;
grant execute on function public.reply_support_ticket(uuid, text) to authenticated;
grant execute on function public.mark_support_ticket_read(uuid) to authenticated;

revoke all on function public.admin_reply_support(uuid, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.admin_set_support_status(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.admin_mark_support_read(uuid) from public, anon, authenticated;
grant execute on function public.admin_reply_support(uuid, text, uuid, boolean) to service_role;
grant execute on function public.admin_set_support_status(uuid, text, uuid) to service_role;
grant execute on function public.admin_mark_support_read(uuid) to service_role;
