# Instrucciones para el agente: base de datos de LD Rental (Supabase)

Sos un agente que tiene que dejar lista la base de datos de **LD Rental**, una app web de gestión de flota de autos (app.ldrental.com.ar). El backend es **Supabase** (Postgres + Auth + Storage + Edge Functions). Seguí estas instrucciones **en orden**, sin saltear pasos. Todo el SQL está acá completo.

---

## 1. Reglas obligatorias

1. **No borres datos.** Ningún paso borra filas de las tablas de datos. Si algo te pide `drop table`, `delete` o `truncate` sobre datos, **no lo hagas** y avisá.
2. **Trabajá solo en el proyecto de Supabase `hnwibidwnqzmxixaivkw`** (URL `https://hnwibidwnqzmxixaivkw.supabase.co`). Si tenés acceso a otros proyectos (por ejemplo uno llamado "Kuotta"), no los toques.
3. **No pidas ni escribas claves secretas en el chat** (service_role key, tokens, contraseñas). Ningún paso las necesita.
4. **Todos los scripts se pueden volver a correr** sin problema. Si uno falla a la mitad, corregí la causa y volvé a correrlo entero.
5. **Si un paso da error, pará**, no sigas con el siguiente y reportá el mensaje de error exacto.
6. **Corré los pasos 3, 4 y 5 seguidos**, sin dejar la base a medias entre uno y otro.

## 2. Cómo se ejecuta el SQL

- **Con acceso a SQL directo** (conexión Postgres, herramienta de Supabase o API de administración): ejecutá cada bloque tal cual.
- **Sin acceso directo:** pedile a la persona que entre a **supabase.com → proyecto → SQL Editor → New query**, que pegue el bloque y toque **Run**, y que te copie el resultado.

## 3. Cómo está modelada la base (contexto)

- **Tablas de datos:** cada colección de la app es una tabla con 3 columnas: `id text primary key`, `data jsonb` (todos los campos del registro) y `updated_at timestamptz`. Son estas 16: `cars`, `drivers`, `payments`, `gastos`, `proveedores`, `sanciones`, `prospectos`, `inspecciones`, `mantenimientos`, `multas`, `depositos`, `siniestros`, `gastosrecurrentes`, `recordatorios`, `encuestas`, `repuestos`.
- **Tablas de sistema:**
  - `app_settings`: ajustes compartidos; misma forma, una fila `id = 'main'`.
  - `profiles`: un perfil por usuario de Auth, con su rol.
  - `audit_log`: registro de cambios.
  - `cajachica`: caja chica.
  - `app_errores`: errores de la app.
  - `arca_config`: datos de facturación electrónica; solo la usa una Edge Function.
  - `push_subscriptions`: avisos al celular. Opcional, no la toques.
- **Archivos (Storage):**
  - Bucket `documentos`: fotos y PDF de la app. Ya existe, **no lo toques**.
  - Bucket `backups`: copias de seguridad automáticas. Lo crea el paso 6.
- **Permisos (RLS):** todo pasa por funciones SQL: `is_active_user()`, `is_admin()`, `can_write()` y `can_delete()`.
- **Roles** (columna `profiles.rol`):

| Valor | Nombre en la app | Qué puede hacer |
|---|---|---|
| `admin` | Administrador | Todo. |
| `supervisor` | Supervisor | Carga, borra y ve finanzas. |
| `empleado` | Operador | Carga y edita; no borra. |
| `lectura` | Solo lectura | Solo mira. |

---

## Paso 1. Diagnóstico inicial (solo lectura)

Ejecutá esto y **guardá el resultado** para el informe final:

```sql
-- 1a) Tablas que existen y si tienen RLS
select tablename, rowsecurity as rls_activado
from pg_tables where schemaname = 'public' order by tablename;

-- 1b) Funciones de permisos que ya existen
select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and proname in ('is_admin','is_active_user','can_write','can_delete','handle_new_user')
order by proname;

-- 1c) Perfiles (si la tabla existe; si da error "relation does not exist", es normal)
select email, rol, activo from public.profiles order by created_at;

-- 1d) Usuarios de Auth (para saber quién queda como administrador)
select email, created_at from auth.users order by created_at;

-- 1e) Tareas programadas
select jobname, schedule from cron.job;   -- si da error porque no existe "cron", es normal

-- 1f) Buckets de archivos
select id, public from storage.buckets;
```

**Importante sobre 1d:** el paso 5 deja como **Administrador al usuario más antiguo** de `auth.users`. Mostrale la lista a la persona y confirmá que el primero sea el dueño de la empresa. Si no lo es, igual seguí: en el paso 7 hay cómo corregirlo.

---

## Paso 2. Crear las tablas de datos que falten

Crea solo las tablas que no existan; las que ya existen no se tocan. A las nuevas les activa RLS (los permisos los pone el paso 5) y las suma al tiempo real.

```sql
do $$
declare t text;
begin
  foreach t in array array['cars', 'drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'gastosrecurrentes', 'recordatorios', 'encuestas', 'repuestos', 'app_settings'] loop
    if to_regclass('public.' || t) is null then
      execute format('create table public.%I (id text primary key, data jsonb not null default ''{}''::jsonb, updated_at timestamptz not null default now());', t);
      execute format('alter table public.%I enable row level security;', t);
      raise notice 'Tabla creada: %', t;
    end if;
    if t <> 'app_settings' and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I;', t);
    end if;
  end loop;
end $$;
```

Resultado esperado: `Success`. Los avisos "Tabla creada: …" indican qué faltaba; anotalos.

---

## Paso 3. Tablas nuevas: caja chica, errores y facturación electrónica

```sql
-- LD Rental — Tablas para la profesionalización (noviembre 2026)
-- Correr una sola vez en el SQL Editor de Supabase (Project → SQL Editor → New query → pegar → Run).
-- Es seguro volver a correrlo. Funciona aunque todavía no hayas corrido el script de usuarios
-- y roles: en ese caso cualquier usuario con sesión puede usar estas tablas (como el resto de
-- la app hoy). Cuando corras el de roles, volvé a correr este y quedan con los permisos por rol.
--
-- Qué crea:
--   1. cajachica: los movimientos de la caja chica (antes estaban dentro de los ajustes).
--      La app los pasa sola a esta tabla la primera vez que la encuentra.
--   2. app_errores: los errores que tiene la app en los celulares, para poder arreglarlos.
--      Cualquier usuario activo puede anotar un error; solo el administrador los ve.
--   3. arca_config: la clave, el certificado y el ticket de acceso de la facturación
--      electrónica. No la puede leer nadie desde la app: solo la función facturar-arca.

-- 0) Ayudantes: si faltan las funciones de roles, se usan versiones que dejan pasar a cualquier
--    usuario con sesión. Si ya existen (script de roles corrido), no se tocan.
do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'is_active_user') then
    create function public.is_active_user() returns boolean language sql stable as 'select auth.uid() is not null';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'is_admin') then
    create function public.is_admin() returns boolean language sql stable as 'select auth.uid() is not null';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'can_write') then
    create function public.can_write() returns boolean language sql stable as 'select public.is_active_user()';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'can_delete') then
    create function public.can_delete() returns boolean language sql stable as 'select public.is_admin()';
  end if;
end $$;

-- 1) Caja chica ---------------------------------------------------------
create table if not exists public.cajachica (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.cajachica enable row level security;

do $$
begin
  execute coalesce((
    select string_agg(format('drop policy if exists %I on public.cajachica;', policyname), ' ')
    from pg_policies where schemaname = 'public' and tablename = 'cajachica'
  ), 'select 1;');
  create policy cajachica_select on public.cajachica for select to authenticated using (is_active_user());
  create policy cajachica_insert on public.cajachica for insert to authenticated with check (can_write());
  create policy cajachica_update on public.cajachica for update to authenticated using (can_write()) with check (can_write());
  create policy cajachica_delete on public.cajachica for delete to authenticated using (can_delete());
end $$;

-- 2) Errores de la app --------------------------------------------------
create table if not exists public.app_errores (
  id bigint generated always as identity primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.app_errores enable row level security;

do $$
begin
  execute coalesce((
    select string_agg(format('drop policy if exists %I on public.app_errores;', policyname), ' ')
    from pg_policies where schemaname = 'public' and tablename = 'app_errores'
  ), 'select 1;');
  create policy app_errores_insert on public.app_errores for insert to authenticated with check (is_active_user());
  create policy app_errores_select on public.app_errores for select to authenticated using (is_admin());
  create policy app_errores_delete on public.app_errores for delete to authenticated using (is_admin());
end $$;

-- Para que la tabla de errores no crezca sin fin: se borran solos los de más de 90 días
-- cada vez que entra uno nuevo.
create or replace function public.limpiar_app_errores() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.app_errores where created_at < now() - interval '90 days';
  return new;
end $$;
drop trigger if exists app_errores_limpiar on public.app_errores;
create trigger app_errores_limpiar after insert on public.app_errores
  for each statement execute function public.limpiar_app_errores();

-- 3) Facturación electrónica (ARCA) -------------------------------------
-- Con RLS activado y sin políticas: desde la app no se puede leer ni escribir.
create table if not exists public.arca_config (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.arca_config enable row level security;
```

Resultado esperado: `Success. No rows returned`.

---

## Paso 4. Roles de usuario y permisos de todas las tablas

```sql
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
```

Resultado esperado: `Success`.

Este paso:
- Crea o actualiza `profiles` con los 4 roles.
- Deja como `admin` al usuario más antiguo y como `empleado` (Operador) a los demás que no tenían perfil.
- Reemplaza los permisos de todas las tablas de datos:
  - **Ver:** usuario activo.
  - **Cargar y cambiar:** `can_write()`.
  - **Borrar:** `can_delete()`.

---

## Paso 5. Volver a correr el paso 3

Corré **de nuevo el bloque completo del paso 3**. Así la caja chica toma los permisos por rol que acaban de crearse en el paso 4. Resultado esperado: `Success`.

---

## Paso 6. Copia de seguridad diaria

```sql
-- LD Rental — Copia de seguridad automática todos los días
-- Correr en Supabase → SQL Editor → New query → pegar → Run. Es seguro volver a correrlo.
-- No hay que reemplazar nada: ya tiene la dirección de tu proyecto y no usa claves.
--
-- Qué hace:
--   1. Crea (si falta) el espacio privado "backups" donde se guardan las copias.
--   2. Deja que solo los administradores de la app vean y bajen esas copias (para la fecha de la
--      última copia en Ajustes y la prueba mensual de restauración).
--   3. Programa la copia todos los días a las 3:00 de Argentina (6:00 UTC) y saca la semanal vieja.
--      Si ya hay una copia de hoy (fecha de Argentina), la función no hace otra.

-- 1) Espacio privado para las copias
insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;

-- 2) Solo administradores pueden ver y bajar las copias (nadie puede subirlas ni borrarlas desde la app)
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'backups_lectura_admin') then
    drop policy backups_lectura_admin on storage.objects;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'is_admin') then
    create policy backups_lectura_admin on storage.objects for select to authenticated using (bucket_id = 'backups' and public.is_admin());
  else
    -- Sin el script de roles todavía: cualquier usuario con sesión (hoy todos son administradores).
    create policy backups_lectura_admin on storage.objects for select to authenticated using (bucket_id = 'backups');
  end if;
end $$;

-- 3) Tarea programada diaria
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'backup-semanal-mi-flota') then
    perform cron.unschedule('backup-semanal-mi-flota');
  end if;
  if exists (select 1 from cron.job where jobname = 'backup-diario-ldrental') then
    perform cron.unschedule('backup-diario-ldrental');
  end if;
end $$;

select cron.schedule(
  'backup-diario-ldrental',
  '0 6 * * *',
  $$
  select net.http_post(
    url := 'https://hnwibidwnqzmxixaivkw.supabase.co/functions/v1/backup-semanal',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := '{}'::jsonb,
    -- La copia tarda más de 5 segundos (el valor por defecto): con 60 queda registrada la respuesta en net._http_response.
    timeout_milliseconds := 60000
  );
  $$
);

-- Para ver que quedó programada:   select jobname, schedule from cron.job;
-- Para ver si la tarea corrió (solo dice si se mandó el pedido, no si la copia salió bien):
--   select d.status, d.return_message, d.start_time from cron.job_run_details d join cron.job j on j.jobid = d.jobid
--   where j.jobname = 'backup-diario-ldrental' order by d.start_time desc limit 10;
-- Para ver qué contestó la función (ok, salteada o error):
--   select created, status_code, left(content::text, 200) from net._http_response order by created desc limit 10;
```

Resultado esperado: una fila con un número (el id de la tarea programada).

Este paso:
- Crea el bucket privado `backups`.
- Deja que solo los administradores vean las copias.
- Programa la copia todos los días a las 6:00 UTC (3:00 de Argentina).
- Saca la tarea semanal vieja, si existía.

**Aviso:** la tarea llama a la Edge Function `backup-semanal`. Hasta que esa función esté publicada en su versión nueva (ver sección 9), la tarea diaria va a fallar con error 401. Eso **no** es un problema de la base: se arregla solo cuando se publica la función.

---

## Paso 7. Verificación

Ejecutá todo y compará con lo esperado:

```sql
-- 7a) Tienen que estar todas estas tablas
select t as tabla_faltante from unnest(array['cars', 'drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'gastosrecurrentes', 'recordatorios', 'encuestas', 'repuestos', 'app_settings','profiles','audit_log','cajachica','app_errores','arca_config']) t
where to_regclass('public.' || t) is null;
-- Esperado: VACÍO

-- 7b) Ninguna tabla sin RLS
select tablename as tabla_sin_rls from pg_tables where schemaname = 'public' and rowsecurity = false;
-- Esperado: VACÍO

-- 7c) Funciones de permisos
select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and proname in ('is_admin','is_active_user','can_write','can_delete') order by proname;
-- Esperado: 4 filas (can_delete, can_write, is_active_user, is_admin)

-- 7d) Roles
select email, rol, activo from public.profiles order by created_at;
-- Esperado: el dueño con rol 'admin'; el resto 'empleado' (o el rol que ya tenían)

-- 7e) Cada tabla de datos con sus 4 permisos
select tablename, count(*) as politicas from pg_policies
where schemaname = 'public' and tablename = any(array['cars', 'drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'gastosrecurrentes', 'recordatorios', 'encuestas', 'repuestos', 'cajachica'])
group by tablename order by tablename;
-- Esperado: 4 en cada tabla

-- 7f) Permisos demasiado abiertos (dejan entrar sin usuario)
select tablename, policyname, roles from pg_policies
where schemaname = 'public' and ('anon' = any(roles) or 'public' = any(roles)) and (qual = 'true' or with_check = 'true');
-- Esperado: VACÍO

-- 7g) Tarea de copia diaria
select jobname, schedule from cron.job where jobname like 'backup%';
-- Esperado: una sola fila: backup-diario-ldrental | 0 6 * * *

-- 7h) Bucket de copias
select id, public from storage.buckets where id = 'backups';
-- Esperado: backups | false
```

### Correcciones si algo no coincide

- **El dueño no quedó como administrador.** Reemplazá `EMAIL_DEL_DUEÑO` por el email que te diga la persona:
  ```sql
  update public.profiles set rol = 'admin', activo = true where email = 'EMAIL_DEL_DUEÑO';
  ```
- **7b muestra alguna tabla.** Pasá el nombre a la persona; no actives RLS sin políticas porque la app dejaría de ver esa tabla.
- **7f muestra filas.** Reportalas; no las borres sin confirmación.

---

## Paso 8. Informe final

Devolvele a la persona:
1. Qué tablas faltaban al principio (paso 1a) y cuáles se crearon (avisos del paso 2).
2. El resultado de cada paso (Success o el error exacto).
3. Los resultados de la verificación 7a a 7h, marcando cualquier diferencia con lo esperado.
4. La lista de usuarios con su rol (7d), para que la persona revise los roles en la app (Más → Usuarios y permisos).

---

## 9. Lo que NO es de la base de datos (lo hace la persona, no el agente)

No intentes hacer esto vos: necesita claves secretas o accesos que no tenés que pedir por chat.

1. **Publicar las Edge Functions.** En GitHub (`github.com/laureanodb/ldrental` → Settings → Secrets and variables → Actions) hay que crear el secreto `SUPABASE_ACCESS_TOKEN`. Se genera en supabase.com → Account preferences → Access Tokens. Después, en la pestaña Actions, correr **"Funciones de Supabase" → Run workflow**. Eso publica las funciones: portal-chofer, postulacion, leer-documento, usuarios-admin, facturar-arca, kuotta-autos, importar-multas, gps-webhook, push-diario, push-semanal y backup-semanal.
2. **Opcional:** el secreto `MULTAS_API_TOKEN` en Supabase → Edge Functions → Secrets, solo si se va a usar la API de multas.
3. **Probar en la app:**
   - Más → Administración → **Revisar instalación**: todo tiene que dar en verde.
   - Más → Administración → Copia de seguridad → **Hacer una copia ahora**.
