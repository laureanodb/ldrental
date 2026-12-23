-- ============================================================================
-- PENDIENTE: NO APLICADO. Tramos cerrados con otro inicio y pagos posteriores al cierre.
-- ============================================================================
-- Conviene usar la app: Más → Historial de choferes → "Revisar tramos del historial"
-- (solo administrador). Muestra lo mismo que 1) y 3), pide confirmación, lo anota en la
-- auditoría y se puede deshacer. Este archivo es una alternativa para mirar los datos a
-- mano en el SQL Editor de Supabase. NO borra nada.
--
-- Los pasos 1 a 4 son de solo lectura. El paso 5 termina en ROLLBACK.
-- La imputación de pagos (3) NO tiene versión SQL: hay que calcular lo que falta de cada
-- saldo y respetar el tope, y eso lo hace la app.
-- ============================================================================


-- 1) Tramos cerrados guardados con otro inicio que el de su contrato (ej. AA199WE, Ronny:
--    19/12/2026 en vez de 28/07/2026). La app ya los MUESTRA bien sin corregir nada, salvo los
--    corregidos a mano, los importados y los que vienen de un traspaso (ahí el guardado es el bueno).
select c.id as car_id, c.data->>'patente' as patente, d.data->>'nombre' as chofer, h.t->>'id' as tramo_id,
       h.t->>'desde' as desde_guardado, h.t->>'inicioContrato' as inicio_contrato, h.t->>'hasta' as hasta,
       (h.t ? 'correccion') as corregido_a_mano, coalesce(h.t->>'importada', '') = 'true' as importado
from public.cars c
cross join lateral jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) as h(t)
left join public.drivers d on d.id::text = h.t->>'choferId'
where coalesce(h.t->>'hasta', '') <> '' and coalesce(h.t->>'inicioContrato', '') <> ''
  and h.t->>'desde' is distinct from h.t->>'inicioContrato'
order by patente;


-- 2) Tramos cerrados que pueden haber perdido cambios de tarifa: tienen una sola tarifa, pero el
--    historial de montos del auto muestra más de un monto durante ese contrato. Es solo una pista:
--    confirmar con los contratos y cargar las que falten con la planilla "Cambios de tarifa".
select c.data->>'patente' as patente, d.data->>'nombre' as chofer,
       coalesce(h.t->>'inicioContrato', h.t->>'desde') as desde, h.t->>'hasta' as hasta,
       h.t->'tarifas' as tarifas_guardadas, m.montos as montos_del_auto_en_ese_periodo
from public.cars c
cross join lateral jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) as h(t)
cross join lateral (
  select jsonb_agg(x order by x->>'fecha') as montos, count(distinct x->>'monto') as n
  from jsonb_array_elements(coalesce(c.data->'montoHistorial', '[]'::jsonb)) x
  where x->>'fecha' between coalesce(h.t->>'inicioContrato', h.t->>'desde') and h.t->>'hasta'
) m
left join public.drivers d on d.id::text = h.t->>'choferId'
where coalesce(h.t->>'hasta', '') <> '' and m.n > 1 and jsonb_array_length(coalesce(h.t->'tarifas', '[]'::jsonb)) <= 1
order by patente;


-- 3) Pagos de alquiler de un contrato cerrado que pasó su saldo a otras deudas y que no lo bajaron.
--    Caso conocido: Ronny Velasquez, AA199WE, 16/12/2026, $380.000 (saldo $604.000 → ~$224.000).
--    "cuando": solo los importados después del cierre son seguros; el resto puede estar ya descontado.
select c.data->>'patente' as patente, d.data->>'nombre' as chofer, p.id as pago_id, p.data->>'fecha' as fecha, p.data->>'monto' as monto,
       h.t->'saldoFinal'->>'fecha' as cierre, h.t->'saldoFinal'->>'alquiler' as saldo_pasado, p.data->>'loteImportacion' as lote,
       case when substring(p.data->>'loteImportacion' from '^imp-(\d{8})') > replace(h.t->'saldoFinal'->>'fecha', '-', '') then 'importado después del cierre: imputar'
            when substring(p.data->>'loteImportacion' from '^imp-(\d{8})') = replace(h.t->'saldoFinal'->>'fecha', '-', '') then 'importado el día del cierre: verificar'
            else 'cargado antes o a mano: seguramente ya descontado' end as cuando
from public.cars c
cross join lateral jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) as h(t)
join public.payments p on p.data->>'carId' = c.id::text and p.data->>'choferId' = h.t->>'choferId' and p.data->>'tipo' = 'alquiler'
  and p.data->>'fecha' between least(h.t->>'desde', coalesce(nullif(h.t->>'inicioContrato', ''), h.t->>'desde')) and h.t->>'hasta'
left join public.drivers d on d.id::text = h.t->>'choferId'
where h.t->'saldoFinal'->>'alquilerPasadoAOtras' = 'true'
order by patente, fecha;


-- 4) Cobros de alquiler a nombre del chofer ACTUAL con fecha anterior al inicio de su contrato: pueden
--    ser de un chofer anterior, cargados a mano (la versión vieja no dejaba elegir). Si es así: borrar
--    ese cobro (queda 30 días en la papelera) y volver a cargarlo eligiendo al chofer anterior.
select c.data->>'patente' as patente, d.data->>'nombre' as a_nombre_de, p.id as pago_id, p.data->>'fecha' as fecha,
       p.data->>'monto' as monto, c.data->>'inicio' as inicio_contrato_actual
from public.payments p
join public.cars c on c.id::text = p.data->>'carId' and c.data->>'choferId' = p.data->>'choferId'
left join public.drivers d on d.id::text = p.data->>'choferId'
where p.data->>'tipo' = 'alquiler' and c.data->>'tipo' = 'alquiler' and p.data->>'fecha' < c.data->>'inicio'
order by patente, fecha;


-- 5) CORRECCIÓN OPCIONAL (NO APLICADA) de 1): deja guardado el inicio real en UN tramo. Guarda el valor
--    anterior en "correccion.antes", así se puede deshacer desde la app. Completar los dos datos marcados.
begin;
update public.cars c
set data = jsonb_set(c.data, '{historialChoferes}', (
      select jsonb_agg(case when t->>'id' = 'ID_DEL_TRAMO' and coalesce(t->>'hasta', '') <> '' and coalesce(t->>'inicioContrato', '') <> ''
        then t || jsonb_build_object('desde', t->>'inicioContrato', 'desdeCorregido', true,
          'correccion', jsonb_build_object('fecha', to_char(now(), 'YYYY-MM-DD'), 'usuario', 'sql',
            'antes', jsonb_build_object('desde', t->>'desde', 'hasta', t->>'hasta', 'estado', coalesce(t->>'estado', ''), 'revisar', false, 'id', t->'id')))
        else t end order by ord)
      from jsonb_array_elements(c.data->'historialChoferes') with ordinality as x(t, ord))),
    updated_at = now()
where c.data->>'patente' = 'PATENTE';
rollback;   -- ← cambiar por COMMIT solo si la vista previa está bien.
