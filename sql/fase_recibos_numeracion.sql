-- LD Rental — Recibos con número correlativo único, asignado por la base
-- Correr en Supabase → SQL Editor → New query → pegar → Run. Es seguro volver a correrlo.
-- Solo agrega cosas (una secuencia, dos índices, una función y un trigger) y completa el número
-- que falta. No borra datos ni filas, y no cambia permisos (RLS) de ninguna tabla.
--
-- ANTES DE CORRERLO: publicar la versión de la app y las funciones portal-chofer y
-- whatsapp-webhook que vienen con este cambio. Con el bot anterior, "deshacer" creería que alguien
-- cambió el cobro (por el número que agrega la base) y no lo desharía.
-- Conviene correrlo en un momento tranquilo: mientras corre, los guardados de cobros esperan.
--
-- Qué hace:
--   Cada cobro (tabla payments) recibe su número al guardarse, en data.reciboNumero, con el formato
--   de siempre (REC-00000001). Vale para la app, el bot de WhatsApp y las importaciones.
--
-- Qué se decidió:
--   a) El cobro que ya tiene número lo conserva tal cual, también si está repetido de antes.
--   b) A los que no tienen se les pone uno, por orden de fecha, última modificación e id, siguiendo
--      después del más alto ya usado (en los cobros o en el contador viejo de los ajustes,
--      docNumeros.recibo). No se toca updated_at.
--   c) Un cobro repartido (mismo grupoCobro) sale en un solo recibo: todas sus filas llevan el mismo
--      número. Si alguna ya tenía, las que no tienen toman ese (si había varios, el más bajo).
--   d) Una vez puesto, el número no cambia: si un celular guarda el cobro sin número o con otro,
--      queda el que ya estaba en la base.
--   e) Si un cobro NUEVO llega con número (recibo hecho sin conexión con el contador viejo, o cobro
--      recuperado de la papelera o de una copia), se respeta si está libre. Si ya lo usa otro cobro,
--      la base le pone uno nuevo.
--   f) No hay índice único: los repetidos viejos y los cobros repartidos lo harían fallar. Que no se
--      repita lo garantizan la secuencia y un candado: los números se asignan de a uno.
--   g) No hace falta ninguna función para pedir el número desde la app: lo lee del mismo cobro, con
--      los permisos de siempre. La función del trigger no se puede llamar desde afuera.
--   Puede quedar algún número salteado si un guardado falla a mitad de camino o se borra un cobro.
--   Un número salteado no se vuelve a usar.
--
-- Cómo volver atrás (los números ya puestos quedan):
--   drop trigger if exists payments_numero_recibo on public.payments;

begin;

-- Nadie guarda cobros mientras se calcula desde qué número seguir.
lock table public.payments in share row exclusive mode;

-- 1) Secuencia e índices para buscar rápido ------------------------------------
create sequence if not exists public.recibo_numero_seq as bigint;
create index if not exists payments_recibo_numero on public.payments ((data->>'reciboNumero'));
create index if not exists payments_grupo_cobro on public.payments ((data->>'grupoCobro'));

-- 2) La secuencia sigue después del número más alto usado (nunca va para atrás) --
do $$
declare
  v_max bigint;
  v_contador bigint := 0;
begin
  select coalesce(max(substring(data->>'reciboNumero' from '^REC-([0-9]{8})$')::bigint), 0) into v_max from public.payments;
  if to_regclass('public.app_settings') is not null then
    execute $q$ select coalesce(max(substring(data->'docNumeros'->>'recibo' from '^([0-9]{1,8})$')::bigint), 0)
      from public.app_settings where id = 'main' $q$ into v_contador;
  end if;
  select greatest(v_max, v_contador, case when is_called then last_value else 0 end) into v_max from public.recibo_numero_seq;
  if v_max > 0 then perform setval('public.recibo_numero_seq', v_max, true); end if;
end $$;

-- 3) Quién pone el número --------------------------------------------------------
create or replace function public.asignar_numero_recibo() returns trigger
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_num text;
  v_grupo text;
  v_n bigint;
begin
  if jsonb_typeof(new.data) is distinct from 'object' then return new; end if;

  -- Ya tenía número: queda ese, mande lo que mande el celular.
  if tg_op = 'UPDATE' then
    if jsonb_typeof(old.data) = 'object' then v_num := nullif(old.data->>'reciboNumero', ''); end if;
    if v_num is not null then
      new.data := new.data || jsonb_build_object('reciboNumero', v_num);
      return new;
    end if;
  end if;

  -- De a uno: el que llega segundo espera y ve lo que asignó el primero. Se suelta solo al terminar el guardado.
  perform pg_advisory_xact_lock(hashtext('public.recibo_numero_seq'));

  -- Alta de un cobro que ya existía (la app guarda con upsert): el mismo número, sin gastar otro.
  if tg_op = 'INSERT' then
    select nullif(p.data->>'reciboNumero', '') into v_num from public.payments p where p.id = new.id;
  end if;

  -- Cobro repartido: el número que ya tenga otra parte.
  v_grupo := nullif(new.data->>'grupoCobro', '');
  if v_num is null and v_grupo is not null then
    select min(p.data->>'reciboNumero') into v_num from public.payments p
      where p.data->>'grupoCobro' = v_grupo and p.id <> new.id and p.data->>'reciboNumero' <> '';
  end if;

  -- El que trae el cobro, si no lo usa otro.
  if v_num is null and nullif(new.data->>'reciboNumero', '') is not null
    and not exists (select 1 from public.payments p where p.data->>'reciboNumero' = new.data->>'reciboNumero' and p.id <> new.id) then
    v_num := new.data->>'reciboNumero';
    v_n := substring(v_num from '^REC-([0-9]{8})$')::bigint;
    if v_n > (select case when is_called then last_value else 0 end from public.recibo_numero_seq) then
      perform setval('public.recibo_numero_seq', v_n, true);
    end if;
  end if;

  -- Uno nuevo.
  while v_num is null loop
    v_n := nextval('public.recibo_numero_seq');
    v_num := 'REC-' || lpad(v_n::text, greatest(8, length(v_n::text)), '0');
    if exists (select 1 from public.payments p where p.data->>'reciboNumero' = v_num) then v_num := null; end if;
  end loop;

  new.data := new.data || jsonb_build_object('reciboNumero', v_num);
  return new;
end;
$$;

create or replace trigger payments_numero_recibo before insert or update on public.payments
  for each row execute function public.asignar_numero_recibo();

-- La función y la secuencia son nuevas y solo las usa el trigger: nadie las puede usar desde afuera.
revoke all on function public.asignar_numero_recibo() from public;
revoke all on sequence public.recibo_numero_seq from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.asignar_numero_recibo() from %I', r);
      execute format('revoke all on sequence public.recibo_numero_seq from %I', r);
    end if;
  end loop;
end $$;

-- 4) Completar los cobros que no tienen número -------------------------------------
--    Se vuelve a guardar cada uno igual que estaba, en orden, y el número lo pone el trigger.
do $$
declare r record;
begin
  for r in
    select id from public.payments
    where jsonb_typeof(data) = 'object' and coalesce(data->>'reciboNumero', '') = ''
    order by nullif(data->>'fecha', '') nulls last, updated_at, id
  loop
    update public.payments set data = data where id = r.id;
  end loop;
end $$;

commit;

-- Cómo quedó: "sin_numero" tiene que dar 0.
select count(*) as cobros,
  count(*) filter (where coalesce(data->>'reciboNumero', '') = '') as sin_numero,
  max(data->>'reciboNumero') as ultimo_numero
from public.payments;
