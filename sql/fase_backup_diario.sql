-- LD Rental — Copia de seguridad automática todos los días
-- Correr en Supabase → SQL Editor → New query → pegar → Run. Es seguro volver a correrlo.
-- No hay que reemplazar nada: ya tiene la dirección de tu proyecto y no usa claves.
--
-- Qué hace:
--   1. Crea (si falta) el espacio privado "backups" donde se guardan las copias.
--   2. Deja que solo los administradores de la app vean y bajen esas copias (para la fecha de la
--      última copia en Ajustes y la prueba mensual de restauración).
--   3. Programa la copia todos los días a las 3:00 de Argentina (6:00 UTC) y saca la semanal vieja.
--      Si ya hay una copia de las últimas 20 horas, la función no hace otra.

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
    body := '{}'::jsonb
  );
  $$
);

-- Para ver que quedó programada:   select jobname, schedule from cron.job;
-- Para ver cómo salieron las últimas: select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
