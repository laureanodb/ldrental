-- ============================================================================
-- PENDIENTE: NO APLICADO. Tramos del historial viejo y cobros atribuidos a otro chofer.
-- ============================================================================
-- Conviene usar la app: Más → "Revisar tramos del historial" (solo administrador)
-- muestra lo mismo con vista previa, pide confirmación en cada arreglo, lo anota
-- en la auditoría y deja deshacer. Este archivo queda como alternativa y
-- referencia, para correr a mano en el SQL Editor de Supabase, con cuidado.
--
-- Los tramos viven dentro de cada auto: public.cars.data->'historialChoferes'
-- (lista de { id?, choferId, desde, hasta, ... }). Los cobros están en
-- public.payments.data (carId, choferId, fecha, asignacionId).
--
-- Qué hace la corrección (paso 5):
--   * NO borra tramos ni cobros.
--   * Cierra los tramos abiertos de un chofer que NO es el actual, con
--     hasta = día anterior al inicio del contrato actual, solo si eso no deja el
--     tramo al revés. Les agrega origen = 'historial-viejo' y guarda las fechas
--     anteriores en "correccion.antes" (así se puede deshacer, también desde la app).
--     Los que quedarían al revés solo se marcan revisar = true.
--   * Ata al tramo de su propio chofer los cobros que hoy están atados a un tramo
--     de otro chofer (guarda el asignacionId anterior en "reasignado.antes").
--
-- Los pasos 1 a 4 son de solo lectura. El paso 5 está dentro de una
-- transacción que termina en ROLLBACK: para aplicarlo de verdad hay que
-- cambiar ROLLBACK por COMMIT, y solo después de revisar la vista previa.
-- ============================================================================


-- 1) VISTA PREVIA: tramos abiertos de choferes que no son el actual del auto.
select c.id as car_id, c.data->>'patente' as patente,
       c.data->>'choferId' as chofer_actual, c.data->>'inicio' as inicio_contrato,
       h.ord - 1 as indice, h.t->>'id' as tramo_id, h.t->>'choferId' as chofer_tramo,
       h.t->>'desde' as desde, h.t->>'hasta' as hasta,
       ((c.data->>'inicio')::date - 1) as cierre_propuesto,
       case when coalesce(h.t->>'desde', '') <> '' and (h.t->>'desde')::date > (c.data->>'inicio')::date - 1
            then 'queda para revisar (empieza después del inicio actual)' else 'se cierra' end as que_pasa
from public.cars c
cross join lateral jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) with ordinality as h(t, ord)
where coalesce(h.t->>'hasta', '') = ''
  and coalesce(h.t->>'choferId', '') <> ''
  and h.t->>'choferId' is distinct from c.data->>'choferId'
order by patente;


-- 2) VISTA PREVIA: tramos de choferes distintos que se superponen en el mismo auto
--    (ej. PIB899: Rodman 30/10/2026–19/12/2026 con Alvis desde 21/10/2026;
--         AD059EO: Daniel Castillo 30/10/2026–19/12/2026 con Rodman desde 27/11/2026).
--    Para el tramo actual se usa el inicio del contrato si es anterior (como la app).
with tramos as (
  select c.id as car_id, c.data->>'patente' as patente, h.ord - 1 as indice,
         h.t->>'id' as tramo_id, h.t->>'choferId' as chofer,
         case when coalesce(h.t->>'hasta', '') = '' and h.t->>'choferId' = c.data->>'choferId'
                   and c.data->>'tipo' = 'alquiler' and coalesce(c.data->>'inicio', '') <> ''
                   and (c.data->>'inicio') < coalesce(h.t->>'desde', '9999')
              then (c.data->>'inicio')::date else nullif(h.t->>'desde', '')::date end as desde,
         coalesce(nullif(h.t->>'hasta', '')::date, date '9999-12-31') as hasta,
         (h.t ? 'id') as tiene_id
  from public.cars c
  cross join lateral jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) with ordinality as h(t, ord)
  where coalesce(h.t->>'choferId', '') <> ''
)
select a.patente, a.chofer as chofer_a, a.desde as desde_a, nullif(a.hasta, date '9999-12-31') as hasta_a, a.tiene_id as a_tiene_id,
       b.chofer as chofer_b, b.desde as desde_b, nullif(b.hasta, date '9999-12-31') as hasta_b
from tramos a
join tramos b on b.car_id = a.car_id and b.indice > a.indice and b.chofer <> a.chofer
where a.desde <= b.hasta and b.desde <= a.hasta
order by a.patente;


-- 3) VISTA PREVIA: cobros atados (asignacionId) a un tramo de OTRO chofer, y cobros
--    que caen (por fechas guardadas) en el tramo de otro chofer y en ninguno propio
--    (ej. el cobro de $360.000 del 09/12/2026 de Alvis en PIB899).
with tramos as (
  select c.id as car_id, c.data->>'patente' as patente, h.t->>'id' as tramo_id, h.t->>'choferId' as chofer,
         nullif(h.t->>'desde', '')::date as desde, coalesce(nullif(h.t->>'hasta', '')::date, date '9999-12-31') as hasta
  from public.cars c
  cross join lateral jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) h(t)
  where coalesce(h.t->>'choferId', '') <> ''
), pagos as (
  select p.id, p.data->>'carId' as car_id, p.data->>'choferId' as chofer, (p.data->>'fecha')::date as fecha,
         (p.data->>'monto')::numeric as monto, p.data->>'asignacionId' as asignacion_id
  from public.payments p
  where coalesce(p.data->>'choferId', '') <> '' and coalesce(p.data->>'fecha', '') <> ''
)
select t.patente, p.id as pago_id, p.chofer as chofer_del_cobro, p.fecha, p.monto,
       'atado al tramo de ' || t.chofer as problema
from pagos p join tramos t on t.car_id = p.car_id and t.tramo_id = p.asignacion_id
where t.chofer <> p.chofer
union all
select t.patente, p.id, p.chofer, p.fecha, p.monto,
       'cae en el tramo de ' || t.chofer || ' (' || coalesce(to_char(t.desde, 'YYYY-MM-DD'), '?') || ' a ' || coalesce(to_char(nullif(t.hasta, date '9999-12-31'), 'YYYY-MM-DD'), 'hoy') || ')'
from pagos p join tramos t on t.car_id = p.car_id and t.chofer <> p.chofer and p.fecha between t.desde and t.hasta
where p.asignacion_id is null
  and not exists (select 1 from tramos o where o.car_id = p.car_id and o.chofer = p.chofer and p.fecha between o.desde and o.hasta)
order by 1, 4;


-- 4) VISTA PREVIA: tramo actual guardado con el día del cambio y no con el inicio del contrato.
select c.data->>'patente' as patente, h.t->>'choferId' as chofer, h.t->>'desde' as desde_guardado, c.data->>'inicio' as inicio_contrato
from public.cars c
cross join lateral jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) h(t)
where c.data->>'tipo' = 'alquiler' and coalesce(h.t->>'hasta', '') = ''
  and h.t->>'choferId' = c.data->>'choferId'
  and coalesce(c.data->>'inicio', '') <> '' and h.t->>'desde' is distinct from c.data->>'inicio';


-- 5) CORRECCIÓN EQUIVALENTE (NO APLICADA). Revisar 1 a 3 antes. Termina en ROLLBACK.
begin;

-- 5a) Cerrar (o marcar para revisar) los tramos abiertos de choferes que no son el actual.
update public.cars c
set data = jsonb_set(c.data, '{historialChoferes}', (
      select jsonb_agg(
        case
          when coalesce(t->>'hasta', '') = '' and coalesce(t->>'choferId', '') <> ''
               and t->>'choferId' is distinct from c.data->>'choferId'
               and coalesce((t->>'revisado') is not null, false) = false then
            case
              when coalesce(c.data->>'inicio', '') <> ''
                   and (coalesce(t->>'desde', '') = '' or (t->>'desde')::date <= (c.data->>'inicio')::date - 1) then
                t || jsonb_build_object(
                  'hasta', to_char((c.data->>'inicio')::date - 1, 'YYYY-MM-DD'),
                  'estado', 'cerrada', 'cerradoAuto', true,
                  'origen', coalesce(t->>'origen', 'historial-viejo'),
                  'correccion', jsonb_build_object('fecha', to_char(now(), 'YYYY-MM-DD'), 'usuario', 'sql',
                    'antes', jsonb_build_object('desde', coalesce(t->>'desde', ''), 'hasta', null, 'estado', coalesce(t->>'estado', ''), 'revisar', false, 'id', t->'id')))
              else
                t || jsonb_build_object('revisar', true, 'origen', coalesce(t->>'origen', 'historial-viejo'))
            end
          else t
        end order by ord)
      from jsonb_array_elements(c.data->'historialChoferes') with ordinality as x(t, ord)
    )),
    updated_at = now()
where exists (
  select 1 from jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) t
  where coalesce(t->>'hasta', '') = '' and coalesce(t->>'choferId', '') <> ''
    and t->>'choferId' is distinct from c.data->>'choferId'
    and (t->>'revisado') is null and coalesce((t->>'revisar')::boolean, false) = false
);

-- 5b) Atar al tramo (con id) de su propio chofer los cobros atados a un tramo de otro chofer.
--     Se elige el tramo propio vigente en la fecha; si no hay, el actual.
with tramos as (
  select c.id as car_id, h.t->>'id' as tramo_id, h.t->>'choferId' as chofer,
         nullif(h.t->>'desde', '')::date as desde, coalesce(nullif(h.t->>'hasta', '')::date, date '9999-12-31') as hasta,
         coalesce(h.t->>'hasta', '') = '' as abierto
  from public.cars c
  cross join lateral jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) h(t)
  where coalesce(h.t->>'choferId', '') <> ''
), a_cambiar as (
  select p.id, p.data->>'asignacionId' as antes,
         (select o.tramo_id from tramos o
           where o.car_id = p.data->>'carId' and o.chofer = p.data->>'choferId' and o.tramo_id is not null
           order by ((p.data->>'fecha')::date between o.desde and o.hasta) desc, o.abierto desc limit 1) as nuevo
  from public.payments p
  join tramos t on t.car_id = p.data->>'carId' and t.tramo_id = p.data->>'asignacionId'
  where t.chofer <> p.data->>'choferId'
)
update public.payments p
set data = p.data || jsonb_build_object('asignacionId', a.nuevo,
           'reasignado', jsonb_build_object('fecha', to_char(now(), 'YYYY-MM-DD'), 'usuario', 'sql', 'antes', a.antes)),
    updated_at = now()
from a_cambiar a
where p.id = a.id and a.nuevo is not null;

-- Ver cómo quedó (dentro de la transacción) y después decidir:
--   select ... (repetir las consultas 1 a 3)

rollback;   -- ← cambiar por COMMIT solo si la vista previa está bien.

-- Cómo deshacer (si se aplicó con COMMIT):
--   * Tramos: devolver "correccion.antes" (desde/hasta/estado) y quitar correccion, cerradoAuto y revisar.
--     Lo más simple es desde la app: Revisar tramos del historial → "Arreglos hechos" → Deshacer.
--   * Cobros: update public.payments set data = (data - 'reasignado') || jsonb_build_object('asignacionId', data->'reasignado'->'antes')
--             where data ? 'reasignado' and data->'reasignado'->>'usuario' = 'sql';
