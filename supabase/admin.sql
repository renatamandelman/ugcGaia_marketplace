-- ============================================
-- GaiaUGC — Superadmin: moderación, control de campañas y disputas
-- Ejecutar DESPUÉS de notifications-email.sql y campaign-accounts.sql
-- ============================================
--
-- Quién es admin: la tabla public.admins. NO es una columna de profiles a
-- propósito: profiles la puede editar su dueño desde el navegador.
--
-- Para darte permisos de admin, corré (con tu mail):
--
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'TU_MAIL@ejemplo.com'
--   on conflict do nothing;

-- ---------- 1. ADMINS ----------
create table if not exists public.admins (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
grant all on public.admins to service_role;

create or replace function public.is_admin(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null
    and exists (select 1 from public.admins where user_id = p_user_id);
$$;

-- anon también: la policy de campaigns la evalúa para visitantes sin sesión.
revoke all on function public.is_admin(uuid) from public;
grant execute on function public.is_admin(uuid) to anon, authenticated, service_role;

-- ---------- 2. COLUMNAS DE MODERACIÓN ----------
alter table public.profiles
  add column if not exists suspended_at timestamptz,
  add column if not exists suspension_reason text;

alter table public.campaigns
  add column if not exists hidden_at timestamptz,
  add column if not exists moderation_note text;

create index if not exists profiles_suspended_idx
  on public.profiles (suspended_at) where suspended_at is not null;

create or replace function public.is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = p_user_id and suspended_at is not null
  );
$$;

revoke all on function public.is_suspended(uuid) from public;
grant execute on function public.is_suspended(uuid) to anon, authenticated, service_role;

-- Estado de la cuenta del usuario logueado (lo usa el layout).
create or replace function public.my_account_status()
returns table (is_admin boolean, suspended_at timestamptz, suspension_reason text)
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin(auth.uid()), p.suspended_at, p.suspension_reason
  from public.profiles p
  where p.id = auth.uid();
$$;

revoke all on function public.my_account_status() from public, anon;
grant execute on function public.my_account_status() to authenticated;

-- ---------- 3. COLUMNAS PROTEGIDAS ----------
-- La policy "Users can update their own profile" deja editar CUALQUIER
-- columna del propio perfil. Sin esto, cualquiera podía ponerse
-- plan = 'premium' o sacarse una suspensión desde la consola del navegador.
-- Las RPCs (security definer, corren como postgres) y el service role sí
-- pueden cambiarlas.
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.plan := 'free';
    new.premium_until := null;
    new.premium_subscription_id := null;
    new.premium_cancel_at := null;
    new.suspended_at := null;
    new.suspension_reason := null;
    return new;
  end if;

  new.role := old.role;
  new.plan := old.plan;
  new.premium_until := old.premium_until;
  new.premium_subscription_id := old.premium_subscription_id;
  new.premium_cancel_at := old.premium_cancel_at;
  new.suspended_at := old.suspended_at;
  new.suspension_reason := old.suspension_reason;
  return new;
end;
$$;

drop trigger if exists profiles_protect_columns on public.profiles;
create trigger profiles_protect_columns
  before insert or update on public.profiles
  for each row execute function public.protect_profile_columns();

create or replace function public.protect_campaign_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.hidden_at := null;
    new.moderation_note := null;
  else
    new.hidden_at := old.hidden_at;
    new.moderation_note := old.moderation_note;
    new.brand_id := old.brand_id;
  end if;
  return new;
end;
$$;

drop trigger if exists campaigns_protect_columns on public.campaigns;
create trigger campaigns_protect_columns
  before insert or update on public.campaigns
  for each row execute function public.protect_campaign_columns();

-- ---------- 4. CAMPAÑAS OCULTAS / MARCAS SUSPENDIDAS ----------
-- Helper security definer: evita la recursión de RLS entre campaigns y
-- applications (la policy de applications ya consulta campaigns).
create or replace function public.has_applied(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.applications
    where campaign_id = p_campaign_id and creator_id = auth.uid()
  );
$$;

revoke all on function public.has_applied(uuid) from public;
grant execute on function public.has_applied(uuid) to anon, authenticated;

drop policy if exists "Campaigns are viewable by everyone" on public.campaigns;
drop policy if exists "Campaigns are viewable unless moderated" on public.campaigns;
create policy "Campaigns are viewable unless moderated"
  on public.campaigns for select using (
    (hidden_at is null and not public.is_suspended(brand_id))
    or brand_id = auth.uid()
    or public.has_applied(id)
    or public.is_admin(auth.uid())
  );

-- ---------- 5. UNA CUENTA SUSPENDIDA NO PUEDE OPERAR ----------
create or replace function public.block_suspended_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.is_suspended(auth.uid()) then
    raise exception 'Tu cuenta está suspendida. Escribinos para revisar el caso.';
  end if;

  -- Dos if anidados a propósito: PL/pgSQL no garantiza cortocircuito en
  -- "a and b", y las otras tablas no tienen creator_id.
  if tg_table_name = 'collaborations' then
    if public.is_suspended(new.creator_id) then
      raise exception 'La cuenta de este creador está suspendida';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists campaigns_block_suspended on public.campaigns;
create trigger campaigns_block_suspended
  before insert or update on public.campaigns
  for each row execute function public.block_suspended_actor();

drop trigger if exists applications_block_suspended on public.applications;
create trigger applications_block_suspended
  before insert on public.applications
  for each row execute function public.block_suspended_actor();

drop trigger if exists messages_block_suspended on public.messages;
create trigger messages_block_suspended
  before insert on public.messages
  for each row execute function public.block_suspended_actor();

drop trigger if exists collaborations_block_suspended on public.collaborations;
create trigger collaborations_block_suspended
  before insert on public.collaborations
  for each row execute function public.block_suspended_actor();

drop trigger if exists deliverables_block_suspended on public.deliverables;
create trigger deliverables_block_suspended
  before insert on public.deliverables
  for each row execute function public.block_suspended_actor();

drop trigger if exists withdrawals_block_suspended on public.withdrawals;
create trigger withdrawals_block_suspended
  before insert on public.withdrawals
  for each row execute function public.block_suspended_actor();

-- ---------- 6. DISPUTAS: abrir (marca o creador) ----------
create or replace function public.notify_admins(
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
declare
  r record;
begin
  for r in select user_id from public.admins loop
    perform public.notify(r.user_id, p_type, p_title, p_body, p_link);
  end loop;
end;
$$;

revoke all on function public.notify_admins(text, text, text, text) from public, anon, authenticated;
grant execute on function public.notify_admins(text, text, text, text) to service_role;

create or replace function public.open_dispute(
  p_collaboration_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_collab public.collaborations%rowtype;
  v_title text;
  v_other uuid;
  v_dispute uuid;
begin
  select * into v_collab
  from public.collaborations
  where id = p_collaboration_id;

  if v_collab.id is null then
    raise exception 'La colaboración no existe';
  end if;

  if auth.uid() not in (v_collab.brand_id, v_collab.creator_id) then
    raise exception 'Solo la marca o el creador de la colaboración pueden abrir una disputa';
  end if;

  if v_collab.status in ('approved', 'cancelled') or v_collab.payment_status <> 'held' then
    raise exception 'La colaboración ya está cerrada: no hay pago retenido en discusión';
  end if;

  if char_length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception 'Contanos el problema con un poco más de detalle (mínimo 10 caracteres)';
  end if;

  if public.has_open_dispute(p_collaboration_id) then
    raise exception 'Ya hay una disputa abierta para esta colaboración';
  end if;

  insert into public.disputes (collaboration_id, opened_by, reason)
  values (p_collaboration_id, auth.uid(), btrim(p_reason))
  returning id into v_dispute;

  select title into v_title from public.campaigns where id = v_collab.campaign_id;
  v_other := case when auth.uid() = v_collab.brand_id then v_collab.creator_id else v_collab.brand_id end;

  perform public.notify(
    v_other,
    'dispute_opened',
    'Se abrió una disputa en "' || coalesce(v_title, 'tu colaboración') || '"',
    'El pago queda congelado hasta que el equipo de Gaia lo resuelva. Motivo: ' || left(btrim(p_reason), 140),
    '/collaborations/' || p_collaboration_id::text
  );

  perform public.notify_admins(
    'dispute_opened',
    'Nueva disputa: ' || coalesce(v_title, 'colaboración'),
    left(btrim(p_reason), 180),
    '/admin/disputes'
  );

  return v_dispute;
end;
$$;

revoke all on function public.open_dispute(uuid, text) from public, anon;
grant execute on function public.open_dispute(uuid, text) to authenticated;

-- ---------- 7. DISPUTAS: resolver (solo admin, vía service role) ----------
create or replace function public.admin_resolve_dispute(
  p_dispute_id uuid,
  p_resolution text,
  p_note text,
  p_admin_id uuid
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
  v_body text;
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

  if p_resolution = 'release' then
    perform public.release_collaboration_payment(
      v_dispute.collaboration_id,
      'Pago liberado por resolución de disputa'
    );
  elsif p_resolution = 'refund' then
    perform public.refund_collaboration_payment(
      v_dispute.collaboration_id,
      'Devolución por resolución de disputa'
    );
  else
    raise exception 'Resolución inválida: usá release o refund';
  end if;

  update public.disputes
  set status = 'resolved',
      resolution = p_resolution,
      admin_note = btrim(p_note),
      resolved_by = p_admin_id,
      resolved_at = now()
  where id = p_dispute_id;

  select * into v_collab from public.collaborations where id = v_dispute.collaboration_id;
  select title into v_title from public.campaigns where id = v_collab.campaign_id;

  v_body := case p_resolution
    when 'release' then 'Resolvimos liberar el pago al creador. '
    else 'Resolvimos devolver el pago a la cuenta de la campaña. '
  end || 'Nota del equipo: ' || left(btrim(p_note), 200);

  perform public.notify(
    v_collab.brand_id, 'dispute_resolved',
    'Disputa resuelta: ' || coalesce(v_title, 'colaboración'), v_body,
    '/collaborations/' || v_collab.id::text
  );
  perform public.notify(
    v_collab.creator_id, 'dispute_resolved',
    'Disputa resuelta: ' || coalesce(v_title, 'colaboración'), v_body,
    '/collaborations/' || v_collab.id::text
  );
end;
$$;

revoke all on function public.admin_resolve_dispute(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_resolve_dispute(uuid, text, text, uuid) to service_role;
