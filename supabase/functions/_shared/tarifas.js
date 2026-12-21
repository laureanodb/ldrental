// Tarifa semanal por tramos: un mismo chofer puede tener la tarifa actualizada a mitad del
// contrato (ej. 350.000 → 380.000 desde el 18/11). Cada semana se cobra con la tarifa que
// estaba vigente el día que empezó esa semana, así un aumento no se aplica para atrás.
//
// Se guarda en el auto: c.tarifas = [{ desde: 'AAAA-MM-DD', monto }] y c.tarifasInicio = c.inicio
// (la lista vale solo para ese contrato; si cambia el inicio, vuelve a valer c.monto).
// Sin lista (todo lo que ya existía), la tarifa es c.monto para todas las semanas: igual que antes.
//
// Mismo archivo para la app y para las funciones de Supabase (portal, avisos, WhatsApp).

const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const desdeIso = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };

// Lista de tarifas del contrato actual, ordenada por fecha. Siempre tiene al menos una.
export function tarifasContrato(c) {
  const propias = c && c.tarifasInicio && c.tarifasInicio === c.inicio && Array.isArray(c.tarifas)
    ? c.tarifas.filter(t => t && t.desde && +t.monto > 0).map(t => ({ desde: String(t.desde).slice(0, 10), monto: +t.monto }))
    : [];
  if (!propias.length) return c && +c.monto > 0 ? [{ desde: c.inicio || '', monto: +c.monto }] : [];
  return propias.sort((a, b) => a.desde.localeCompare(b.desde));
}
export const tieneTramos = c => tarifasContrato(c).length > 1;

// Tarifa vigente un día: la última que empezó antes o ese día. Antes de la primera, vale la primera.
export function tarifaEnFecha(c, fecha) {
  const L = tarifasContrato(c);
  if (!L.length) return 0;
  const f = String(fecha).slice(0, 10);
  let t = L[0].monto;
  for (const x of L) { if (x.desde <= f) t = x.monto; else break; }
  return t;
}

// Lo que se esperaba cobrar en las primeras `semanas` del contrato, semana por semana.
export function esperadoPorTramos(c, semanas) {
  const n = Math.max(0, Math.floor(+semanas || 0));
  if (!n || !c || !c.inicio) return 0;
  const L = tarifasContrato(c);
  if (L.length <= 1) return n * (L.length ? L[0].monto : (+c.monto || 0));
  const d = desdeIso(c.inicio);
  let total = 0;
  for (let i = 0; i < n; i++) {
    total += tarifaEnFecha(c, iso(d));
    d.setDate(d.getDate() + 7);
  }
  return total;
}

// Agrega o corrige una tarifa sin pisar las demás. Si ya había una con la misma fecha "desde",
// esa se reemplaza (es una corrección del mismo día). Devuelve { tarifas, tarifasInicio, monto },
// con monto = la tarifa vigente hoy (lo que usan el portal, los avisos y WhatsApp).
export function agregarTarifa(c, monto, desde, hoyIso) {
  const base = tarifasContrato(c);
  const f = String(desde || hoyIso).slice(0, 10);
  const lista = base.filter(t => t.desde !== f).concat([{ desde: f, monto: +monto }]).sort((a, b) => a.desde.localeCompare(b.desde));
  const nuevo = Object.assign({}, c, { tarifas: lista, tarifasInicio: c.inicio });
  return { tarifas: lista, tarifasInicio: c.inicio, monto: tarifaEnFecha(nuevo, hoyIso || f) };
}

// Cuando se edita el monto desde el formulario del auto, en el mismo contrato:
// - si el contrato tiene una sola tarifa, el monto nuevo la reemplaza (como siempre: corrige todas las semanas);
// - si ya tiene cambios de tarifa, el monto nuevo rige desde hoy y no se pisan los anteriores.
// Devuelve los campos a cambiar en el auto (o {} si no hay nada que hacer).
export function camposPorMontoEditado(ex, nuevo, hoyIso) {
  if (!ex || ex.tipo !== 'alquiler' || nuevo.tipo !== 'alquiler' || ex.choferId !== nuevo.choferId || ex.inicio !== nuevo.inicio) return {};
  const propias = ex.tarifasInicio === ex.inicio && Array.isArray(ex.tarifas) && ex.tarifas.length;
  if (!propias || +nuevo.monto === +ex.monto || !(+nuevo.monto > 0)) return {};
  const L = tarifasContrato(ex);
  if (L.length <= 1) return { tarifas: [{ desde: ex.inicio, monto: +nuevo.monto }], tarifasInicio: ex.inicio };
  return agregarTarifa(ex, +nuevo.monto, hoyIso, hoyIso);
}

/* ---------- Cobro de los miércoles, por semana vencida ----------
   Los choferes de alquiler pagan los miércoles la semana que pasó. Cada miércoles posterior al
   inicio del contrato vence una semana, con la tarifa vigente ese miércoles. La primera se cobra
   proporcional a los días desde el inicio (ej. arranca el jueves: 7 días; arranca un miércoles: 8).
   La semana adelantada no entra acá: es una garantía que se usa recién al devolver el auto. */
export const DIA_COBRO = 3; // 0 = domingo … 3 = miércoles
const UN_DIA = 86400000;
export function vencimientosAlquiler(c, hoyIso) {
  if (!c || !c.inicio || !hoyIso) return [];
  const ini = desdeIso(c.inicio), hoy = desdeIso(hoyIso);
  const f = new Date(ini); f.setDate(f.getDate() + 1);
  while (f.getDay() !== DIA_COBRO) f.setDate(f.getDate() + 1);
  const out = [];
  while (f <= hoy) {
    const fi = iso(f), t = tarifaEnFecha(c, fi);
    const dias = out.length ? 7 : Math.round((f - ini) / UN_DIA) + 1;
    out.push({ fecha: fi, dias, monto: dias === 7 ? t : Math.round(t * dias / 7) });
    f.setDate(f.getDate() + 7);
  }
  return out;
}
export const esperadoAlquiler = (c, hoyIso) => vencimientosAlquiler(c, hoyIso).reduce((a, v) => a + v.monto, 0);
// Próximo miércoles de cobro (hoy, si hoy es miércoles).
export function proximoCobro(hoyIso) {
  const f = desdeIso(hoyIso);
  while (f.getDay() !== DIA_COBRO) f.setDate(f.getDate() + 1);
  return iso(f);
}
