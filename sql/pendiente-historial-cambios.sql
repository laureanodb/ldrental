-- ============================================================================
-- PENDIENTE — NO EJECUTAR SIN EL OK DE LAUREANO
-- ============================================================================
-- Historial de cambios por registro (autos, choferes, cobros y multas):
-- quién, cuándo, qué campo, valor anterior y valor nuevo.
--
-- Este archivo NO se corre desde la app ni desde el CI. La tabla no existe hasta
-- que Laureano dé el OK aparte y se ejecute a mano en el SQL Editor de Supabase.
-- Mientras no exista, la app funciona igual: no registra nada y en la ficha dice
-- "El historial de cambios todavía no está habilitado".
--
-- Cómo se completa: lo escribe la app (src/historial-cambios.js, llamado desde
-- src/data.js) después de cada guardado o borrado que salió bien, incluidos los
-- hechos sin conexión (al sincronizarse) y las importaciones. No hay trigger en la
-- base: los cambios hechos por fuera de la app (SQL a mano, funciones con la clave
-- de servicio) no quedan registrados.
--
-- Requiere la tabla public.profiles (sql/fase_roles.sql, ya instalada).
--
-- Cómo volver atrás (borra el historial guardado):
--   drop table if exists public.historial_cambios;
-- ============================================================================

create table if not exists public.historial_cambios (
  id             bigint generated always as identity primary key,
  tabla          text        not null check (tabla in ('cars', 'drivers', 'payments', 'multas')),
  registro_id    text        not null,
  accion         text        not null check (accion in ('creado', 'modificado', 'eliminado')),
  campo          text,                         -- null en "creado" y "eliminado" (va el registro entero)
  valor_anterior jsonb,
  valor_nuevo    jsonb,
  origen         text        not null default 'manual'
                 check (origen in ('manual', 'importacion', 'sin_conexion', 'restauracion')),
  user_id        uuid        default auth.uid(),
  user_email     text,
  created_at     timestamptz not null default now()
);

create index if not exists historial_cambios_registro on public.historial_cambios (tabla, registro_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Permisos (RLS)
-- ---------------------------------------------------------------------------
-- Leer: solo administrador y operador (rol 'empleado') activos.
--   No lo leen el supervisor, el usuario de solo lectura, ni nadie sin perfil.
--   Los choferes y compradores (rol Comprador, #13) no tienen usuario en la app:
--   el portal del chofer usa la función portal-chofer, que no consulta esta tabla,
--   y los pedidos sin sesión (anon) no tienen ninguna política.
-- Agregar: cualquier usuario del equipo que puede cargar datos (admin, supervisor,
--   empleado), y solo a su nombre (user_id = el usuario que guarda).
-- Editar o borrar: nadie desde la app (no hay políticas de update ni delete).
alter table public.historial_cambios enable row level security;

create or replace function public.puede_ver_historial() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and activo = true and rol in ('admin', 'empleado'));
$$;
create or replace function public.puede_anotar_historial() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and activo = true and rol in ('admin', 'supervisor', 'empleado'));
$$;

drop policy if exists historial_cambios_select on public.historial_cambios;
drop policy if exists historial_cambios_insert on public.historial_cambios;
create policy historial_cambios_select on public.historial_cambios
  for select to authenticated using (public.puede_ver_historial());
create policy historial_cambios_insert on public.historial_cambios
  for insert to authenticated with check (public.puede_anotar_historial() and user_id = auth.uid());

-- Nada de permisos para usuarios sin sesión.
revoke all on public.historial_cambios from anon;
-- Los usuarios del equipo pueden leer y agregar (las políticas de arriba deciden quién); nunca editar ni borrar.
revoke update, delete, truncate on public.historial_cambios from authenticated;
grant select, insert on public.historial_cambios to authenticated;
