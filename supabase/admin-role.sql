-- ============================================
-- GaiaUGC — Rol "admin" para cuentas exclusivas del superadmin
-- Ejecutar DESPUÉS de admin.sql
-- ============================================
--
-- Una cuenta con role = 'admin' no es creador ni marca: solo usa /admin.
-- El permiso real sigue viniendo de la tabla public.admins; el rol solo
-- define qué menú ve y que no pueda publicar ni postularse.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('creator', 'brand', 'admin'));

-- El registro público solo puede crear creadores o marcas: aunque alguien
-- mande role = 'admin' en la metadata del signup, queda como creador.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_role text := new.raw_user_meta_data->>'role';
begin
  if v_role is null or v_role not in ('creator', 'brand') then
    v_role := 'creator';
  end if;

  insert into public.profiles (id, role, full_name, industry, website)
  values (
    new.id,
    v_role,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    case when v_role = 'brand' then new.raw_user_meta_data->>'industry' end,
    case when v_role = 'brand' then new.raw_user_meta_data->>'website' end
  );
  return new;
end;
$$;

-- ============================================
-- CREAR LA CUENTA DE ADMIN
-- 1) Supabase → Authentication → Users → "Add user" → "Create new user"
--    (mail + contraseña, tildá "Auto Confirm User").
-- 2) Corré esto con ese mail:
--
--   update public.profiles set role = 'admin', full_name = 'Admin Gaia'
--   where id = (select id from auth.users where email = 'MAIL_DEL_ADMIN');
--
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'MAIL_DEL_ADMIN'
--   on conflict do nothing;
-- ============================================
