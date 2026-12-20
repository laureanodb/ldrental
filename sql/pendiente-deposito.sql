-- ============================================================================
-- PENDIENTE: NO APLICADO. Depósito por contrato.
-- ============================================================================
-- No hace falta una tabla nueva: los movimientos siguen en public.depositos
-- ({ id, data jsonb }) y el monto acordado vive en cada auto, dentro de
-- public.cars.data->'historialChoferes' ({ depositoAcordado, deposito, ... }).
--
-- Conviene usar la app:
--   * ficha del auto / chofer: acordado, pagado y falta por contrato
--   * Registrar cobro → tipo Depósito, o "Imputar parte al depósito"
--   * Más → "Revisar depósitos" (solo administrador): vista previa, confirmar,
--     auditoría y Deshacer. Los depósitos existentes no se tocan solos.
--
-- Este archivo queda como referencia. NO se ejecutó contra Supabase.
-- No borra filas. Los pasos 1 y 2 son de solo lectura. El paso 3 está en una
-- transacción que termina en ROLLBACK: para aplicarlo de verdad habría que
-- cambiar ROLLBACK por COMMIT, y solo después de revisar la vista previa.
-- ============================================================================

-- 1) VISTA PREVIA: tramos de alquiler con depósito (acordado o el campo viejo).
select c.id as car_id, c.data->>'patente' as patente,
       h.t->>'id' as tramo_id, h.t->>'choferId' as chofer_id,
       h.t->>'desde' as desde, h.t->>'hasta' as hasta,
       h.t->>'depositoAcordado' as deposito_acordado,
       h.t->>'deposito' as deposito_viejo
from public.cars c
cross join lateral jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) as h(t)
where coalesce(c.data->>'tipo', '') = 'alquiler'
  and (coalesce(h.t->>'depositoAcordado', '') <> '' or coalesce(h.t->>'deposito', '') <> '');

-- 2) VISTA PREVIA: movimientos de garantía sin auto o sin tramo.
select d.id, d.data->>'driverId' as driver_id, d.data->>'fecha' as fecha,
       d.data->>'monto' as monto, d.data->>'tipo' as tipo,
       d.data->>'carId' as car_id, d.data->>'asignacionId' as asignacion_id
from public.depositos d
where coalesce(d.data->>'tipo', 'garantia') in ('garantia', 'cuota', 'descuento_multa', 'descuento_siniestro', '')
  and (coalesce(d.data->>'asignacionId', '') = '' or coalesce(d.data->>'carId', '') = '');

-- 3) COPIA OPCIONAL deposito → depositoAcordado (NO APLICAR sin revisar).
-- begin;
-- update public.cars c
-- set data = jsonb_set(c.data, '{historialChoferes}', (
--   select coalesce(jsonb_agg(
--     case
--       when coalesce(h.t->>'depositoAcordado', '') = '' and coalesce(h.t->>'deposito', '') <> ''
--         then h.t || jsonb_build_object('depositoAcordado', (h.t->>'deposito')::numeric)
--       else h.t
--     end
--   ), '[]'::jsonb)
--   from jsonb_array_elements(coalesce(c.data->'historialChoferes', '[]'::jsonb)) as h(t)
-- ))
-- where coalesce(c.data->>'tipo', '') = 'alquiler';
-- rollback;
