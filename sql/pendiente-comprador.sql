-- ============================================================================
-- PENDIENTE — NO APLICADO. Marcar como "comprador" a quien financia un auto.
-- ============================================================================
-- Es lo mismo que hace la app en Más → "Marcar compradores de autos financiados"
-- (solo administrador). Conviene usar la app: muestra la vista previa, deja
-- elegir a quién marcar y guarda el cambio en el historial de auditoría.
-- Este archivo queda como alternativa y referencia. Hay que correrlo a mano,
-- con cuidado, en el SQL Editor de Supabase.
--
-- Qué hace:
--   * Solo AGREGA el campo data.tipoPersona = 'comprador' a esas fichas de
--     `drivers`. No cambia ids, nombres, tokens del portal ni ningún otro dato,
--     y no toca ninguna otra tabla (cobros, multas, depósitos… siguen igual).
--   * Incluye a quien tiene al menos un auto Financiado activo (no vendido).
--   * NO incluye a quien además tiene un auto de alquiler activo: eso se decide
--     a mano (consulta 2).
--   * No toca a quien ya figura como comprador.
--
-- Cómo deshacerlo (si hiciera falta):
--   update public.drivers set data = data - 'tipoPersona'
--   where id in ( ...ids que se marcaron... );
-- ============================================================================


-- 1) VISTA PREVIA: quiénes se marcarían como comprador (no cambia nada).
with activos as (
  select data->>'choferId' as persona, data->>'tipo' as tipo, data->>'patente' as patente
  from public.cars
  where coalesce((data->>'vendido')::boolean, false) = false
    and coalesce(data->>'choferId', '') <> ''
)
select d.id,
       d.data->>'nombre' as nombre,
       string_agg(a.patente, ', ') filter (where a.tipo = 'financiado') as financia
from public.drivers d
join activos a on a.persona = d.id
where coalesce(d.data->>'tipoPersona', 'chofer') <> 'comprador'
group by d.id, d.data->>'nombre'
having count(*) filter (where a.tipo = 'financiado') > 0
   and count(*) filter (where a.tipo = 'alquiler') = 0
order by nombre;


-- 2) PARA DECIDIR A MANO: financian Y alquilan a la vez (este archivo no los toca).
with activos as (
  select data->>'choferId' as persona, data->>'tipo' as tipo, data->>'patente' as patente
  from public.cars
  where coalesce((data->>'vendido')::boolean, false) = false
    and coalesce(data->>'choferId', '') <> ''
)
select d.id,
       d.data->>'nombre' as nombre,
       string_agg(a.patente, ', ') filter (where a.tipo = 'financiado') as financia,
       string_agg(a.patente, ', ') filter (where a.tipo = 'alquiler') as alquila
from public.drivers d
join activos a on a.persona = d.id
where coalesce(d.data->>'tipoPersona', 'chofer') <> 'comprador'
group by d.id, d.data->>'nombre'
having count(*) filter (where a.tipo = 'financiado') > 0
   and count(*) filter (where a.tipo = 'alquiler') > 0
order by nombre;


-- 3) CAMBIO (correr SOLO después de revisar la vista previa 1).
--    Agrega tipoPersona = 'comprador' y nada más. Marca updated_at para que
--    la app tome el cambio. Va dentro de una transacción: si el número de filas
--    no coincide con la vista previa, ejecutá ROLLBACK en vez de COMMIT.
begin;

with activos as (
  select data->>'choferId' as persona, data->>'tipo' as tipo
  from public.cars
  where coalesce((data->>'vendido')::boolean, false) = false
    and coalesce(data->>'choferId', '') <> ''
),
elegidos as (
  select a.persona as id
  from activos a
  group by a.persona
  having count(*) filter (where a.tipo = 'financiado') > 0
     and count(*) filter (where a.tipo = 'alquiler') = 0
)
update public.drivers d
set data = d.data || jsonb_build_object('tipoPersona', 'comprador'),
    updated_at = now()
from elegidos e
where d.id = e.id
  and coalesce(d.data->>'tipoPersona', 'chofer') <> 'comprador'
returning d.id, d.data->>'nombre' as nombre;

-- commit;    -- descomentá y corré si las filas coinciden con la vista previa
-- rollback;  -- o esto para descartar
