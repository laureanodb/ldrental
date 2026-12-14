-- LD Rental — Usuarios y roles (todo junto)
-- Correr en Supabase → SQL Editor → New query → pegar → Run. Es seguro volver a correrlo y no
-- borra datos. Reemplaza tener que correr fase4_usuarios_roles, fase_rol_supervisor y
-- fase_permisos_extra por separado (si ya los corriste, no pasa nada).
--
-- Roles:
--   admin       Administrador: todo, incluso usuarios, auditoría y ajustes.
--   supervisor  Supervisor: carga, edita y borra; ve las finanzas. No maneja usuarios.
--   empleado    Operador: carga y edita cobros, multas, vencimientos, autos y choferes.
--               No borra y no ve las finanzas del negocio.
--   lectura     Solo lectura: ve todo lo que su rol permite, pero no puede cargar ni cambiar nada.
--
-- IMPORTANTE: el usuario más antiguo del proyecto queda como Administrador (si todavía no tenía
-- perfil). Todos los demás que ya existían quedan como Operador: después les cambiás el rol
-- desde la app (Más → Usuarios).

-- 1) Perfiles ------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  rol text not null default 'empleado',
  activo boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists ultimo_ingreso timestamptz;
alter table public.profiles add column if not exists inactivo_hasta date;
alter table public.profiles drop constraint if exists profiles_rol_check;
alter table public.profiles add constraint profiles_rol_check check (rol in ('admin','supervisor','empleado','lectura'));
alter table public.profiles enable row level security;

insert into public.profiles (id, email, rol, activo)
select u.id, u.email,
  case when u.id = (select id from auth.users order by created_at asc limit 1) then 'admin' else 'empleado' end,
  true
from auth.users u
on conflict (id) do nothing;

-- 2) Funciones de permisos (las usan todas las políticas) ----------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and rol = 'admin' and activo = true);
$$;
create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and activo = true);
$$;
-- Puede cargar y cambiar datos: cualquier activo que no sea de solo lectura.
create or replace function public.can_write() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and activo = true and rol in ('admin','supervisor','empleado'));
$$;
-- Puede borrar: administrador o supervisor.
create or replace function public.can_delete() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and activo = true and rol in ('admin','supervisor'));
$$;

-- Perfil automático para los usuarios nuevos (el primero de todos, administrador).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, rol, activo)
  values (new.id, new.email, case when (select count(*) from public.profiles) = 0 then 'admin' else 'empleado' end, true)
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Último ingreso y desactivación temporal (los usa la pantalla de Usuarios).
create or replace function public.marcar_ultimo_ingreso() returns void
language sql security definer set search_path = public as $$
  update public.profiles set ultimo_ingreso = now() where id = auth.uid();
$$;
grant execute on function public.marcar_ultimo_ingreso() to authenticated;
create or replace function public.revisar_reactivacion() returns void
language sql security definer set search_path = public as $$
  update public.profiles set activo = true, inactivo_hasta = null
    where id = auth.uid() and activo = false and inactivo_hasta is not null and inactivo_hasta <= current_date;
$$;
grant execute on function public.revisar_reactivacion() to authenticated;

do $$
begin
  execute coalesce((select string_agg(format('drop policy if exists %I on public.profiles;', policyname), ' ')
    from pg_policies where schemaname = 'public' and tablename = 'profiles'), 'select 1;');
  create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid() or is_admin());
  create policy profiles_update_admin on public.profiles for update to authenticated using (is_admin()) with check (is_admin());
end $$;

-- 3) Permisos en las tablas de datos ---------------------------------------
--    Ver: usuario activo. Cargar y cambiar: can_write (no "solo lectura"). Borrar: can_delete.
do $$
declare t text;
begin
  foreach t in array array['cars','drivers','payments','gastos','proveedores','sanciones','prospectos','inspecciones',
    'mantenimientos','multas','depositos','siniestros','gastosrecurrentes','recordatorios','encuestas','repuestos','cajachica'] loop
    if to_regclass('public.' || t) is null then continue; end if;   -- tabla que todavía no se creó: se saltea
    execute coalesce((select string_agg(format('drop policy if exists %I on public.%I;', policyname, t), ' ')
      from pg_policies where schemaname = 'public' and tablename = t), 'select 1;');
    execute format('alter table public.%I enable row level security;', t);
    execute format('create policy %I on public.%I for select to authenticated using (is_active_user());', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (can_write());', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (can_write()) with check (can_write());', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (can_delete());', t || '_delete', t);
  end loop;
end $$;

-- Ajustes compartidos: los ve cualquier activo; los cambia quien puede cargar datos.
do $$
begin
  if to_regclass('public.app_settings') is not null then
    execute coalesce((select string_agg(format('drop policy if exists %I on public.app_settings;', policyname), ' ')
      from pg_policies where schemaname = 'public' and tablename = 'app_settings'), 'select 1;');
    create policy app_settings_select on public.app_settings for select to authenticated using (is_active_user());
    create policy app_settings_insert on public.app_settings for insert to authenticated with check (can_write());
    create policy app_settings_update on public.app_settings for update to authenticated using (can_write()) with check (can_write());
  end if;
end $$;

-- 4) Auditoría --------------------------------------------------------------
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  user_email text,
  accion text not null,
  tabla text not null,
  registro_id text,
  created_at timestamptz not null default now()
);
alter table public.audit_log enable row level security;
do $$
begin
  execute coalesce((select string_agg(format('drop policy if exists %I on public.audit_log;', policyname), ' ')
    from pg_policies where schemaname = 'public' and tablename = 'audit_log'), 'select 1;');
  -- El administrador ve todo; el resto ve solo los avisos de cambios sensibles (los usa la app para avisar).
  create policy audit_log_select on public.audit_log for select to authenticated using (is_admin() or (is_active_user() and accion like 'sensible:%'));
  create policy audit_log_insert on public.audit_log for insert to authenticated with check (is_active_user());
end $$;

-- 5) Tiempo real para perfiles y auditoría ------------------------------------
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles') then
    alter publication supabase_realtime add table public.profiles;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'audit_log') then
    alter publication supabase_realtime add table public.audit_log;
  end if;
end $$;

-- Para ver cómo quedó:  select email, rol, activo from public.profiles order by created_at;
