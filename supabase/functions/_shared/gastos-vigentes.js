// Qué gastos cuentan. El seguro y la patente de cada auto se cargan solos con un estimado mensual (generadoAuto) y
// el recibo real lo reemplaza: el estimado queda guardado tal cual, pero deja de sumar. Todo se resuelve al leer,
// nada se corrige en la base. JavaScript puro, sin dependencias: lo usan la app, el portal y el bot.
import { desdeReal } from './tramos.js';

const FIJAS = ['seguro', 'patente'];
export const MAX_MESES = 12;

/* ---------- Meses ---------- */
const esMes = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
export function sumarMes(mes, n) {
  const [y, m] = mes.split('-').map(Number), t = y * 12 + m - 1 + n;
  return Math.floor(t / 12) + '-' + String((t % 12) + 1).padStart(2, '0');
}
// Meses (AAAA-MM) a los que corresponde un gasto. Sin los campos nuevos (registros viejos): el mes de su fecha.
export function mesesDelGasto(g) {
  const ini = esMes(g.mesCorresponde) ? g.mesCorresponde : String(g.fecha || '').slice(0, 7);
  if (!esMes(ini)) return [];
  const n = g.generadoAuto ? 1 : Math.min(MAX_MESES, Math.max(1, Math.floor(+g.mesesCubre) || 1));
  return Array.from({ length: n }, (_, i) => sumarMes(ini, i));
}
const NOMBRES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = m => NOMBRES[+m.slice(5) - 1] + ' de ' + m.slice(0, 4);
export function textoMeses(L) {
  if (!L.length) return '';
  return L.length === 1 ? nombreMes(L[0]) : nombreMes(L[0]) + ' a ' + nombreMes(L[L.length - 1]) + ' (' + L.length + ' meses)';
}

/* ---------- Estimados y recibos ---------- */
export const esCategoriaFija = categoria => FIJAS.includes(categoria);
const esFijo = g => Boolean(g.carId) && esCategoriaFija(g.categoria);
export const esEstimado = g => esFijo(g) && Boolean(g.generadoAuto);
// Uno pendiente de aprobación todavía no cuenta, así que tampoco reemplaza nada.
export const esRecibo = g => esFijo(g) && !g.generadoAuto && !g.pendienteAprobacion && +g.costo > 0;
export const esSeguroRecuperable = g => g.categoria === 'seguro' && Boolean(g.recuperaDe);

// Id fijo de los automáticos: dos celulares que lo crean a la vez escriben el mismo registro.
export const idEstimado = (carId, categoria, mes) => 'auto-' + carId + '-' + categoria + '-' + mes;
export const idRecurrente = (recurrenteId, mes) => 'recurrente-' + recurrenteId + '-' + mes;
// Ese auto ya tiene un estimado (también si espera aprobación) o un recibo de esa categoría para ese mes.
export const hayGastoDelMes = (gastos, carId, categoria, mes) => gastos.some(g => g.carId === carId && g.categoria === categoria &&
  (esEstimado(g) || esRecibo(g)) && mesesDelGasto(g).includes(mes));

// Campos que guarda un recibo de seguro o patente de un auto ({} para cualquier otro gasto).
export function camposPeriodo(g, mes, meses) {
  if (!esFijo(g)) return {};
  const L = mesesDelGasto({ fecha: g.fecha, mesCorresponde: mes, mesesCubre: meses });
  return L.length ? { mesCorresponde: L[0], mesesCubre: L.length } : {};
}
/* Seguro que la empresa le cobra al chofer: a cargo de quién queda un recibo nuevo ('' si es costo de la empresa).
   El de un mes que ya pasó es de quien tenía el auto entonces, no del chofer actual. */
export function choferDelSeguro(c, g, hoy) {
  if (!c || g.categoria !== 'seguro' || c.seguroPaga !== 'recupera') return '';
  const ultimo = mesesDelGasto(g).pop() || '';
  const H = (c.historialChoferes || []).filter(h => h && h.choferId && desdeReal(c, h));
  if (ultimo >= hoy.slice(0, 7) || !H.length) return c.choferId || '';
  const suyos = H.filter(h => desdeReal(c, h).slice(0, 7) <= ultimo && (!h.hasta || h.hasta.slice(0, 7) >= ultimo));
  return suyos.length ? suyos.sort((a, b) => desdeReal(c, a).localeCompare(desdeReal(c, b))).pop().choferId : '';
}

/* ---------- Qué cuenta ---------- */
const clave = (g, mes) => g.carId + '|' + g.categoria + '|' + mes;
// Si quedaron dos estimados del mismo mes (los creaban dos celulares a la vez), cuenta uno solo. Se prefiere el que
// tiene chofer a cargo y después el corregido a mano; el id desempata, para que todos los celulares elijan el mismo.
const preferido = (a, b) => (b.recuperaDe ? 1 : 0) - (a.recuperaDe ? 1 : 0) || (b.corregido ? 1 : 0) - (a.corregido ? 1 : 0) || String(a.id).localeCompare(String(b.id));

/* Devuelve:
   - vigentes: los registros que cuentan, uno por gasto y sin tocar (totales, listas y exportaciones);
   - reemplazos: Map estimado → { por, duplicado }: por qué no cuenta ese estimado y qué gasto cuenta en su lugar;
   - porCargo: lo mismo que vigentes, pero cada recibo de seguro va a cargo de quien tenía a cargo el estimado que
     reemplaza. Si cubre meses de distintos choferes se parte en partes iguales por mes, así que la suma es la misma. */
export function analizarGastos(gastos) {
  const recibos = new Map(), estimados = new Map(), reemplazos = new Map();
  const cuentan = gastos.filter(g => !g.pendienteAprobacion);
  cuentan.forEach(g => {
    const m = esEstimado(g) ? estimados : esRecibo(g) ? recibos : null;
    if (m) mesesDelGasto(g).forEach(mes => { const k = clave(g, mes); if (m.has(k)) m.get(k).push(g); else m.set(k, [g]); });
  });
  estimados.forEach((L, k) => {
    L.sort(preferido);
    const recibo = (recibos.get(k) || [])[0];
    L.slice(recibo ? 0 : 1).forEach(g => reemplazos.set(g, { por: recibo || L[0], duplicado: !recibo }));
  });
  const vigentes = cuentan.filter(g => !reemplazos.has(g));
  const porCargo = vigentes.flatMap(g => (g.categoria === 'seguro' && esRecibo(g) ? repartir(g, estimados) : [g]));
  return { vigentes, reemplazos, porCargo };
}
function repartir(g, estimados) {
  const meses = mesesDelGasto(g), propio = g.recuperaDe || '';
  if (!meses.length) return [g];
  // Los estimados ya están ordenados: si alguno tiene chofer a cargo, es el primero.
  const previos = meses.map(m => (estimados.get(clave(g, m)) || [])[0]);
  const heredado = propio || (previos.find(e => e && e.recuperaDe) || {}).recuperaDe || '';
  const cargos = previos.map(e => (e ? e.recuperaDe || propio : heredado));
  const distintos = [...new Set(cargos)];
  if (distintos.length === 1) return [distintos[0] === propio ? g : Object.assign({}, g, { recuperaDe: distintos[0] })];
  let resto = Math.round(+g.costo * 100);
  const porMes = Math.round(resto / meses.length);
  return distintos.map((ch, i) => {
    const suyos = meses.filter((_, k) => cargos[k] === ch);
    const parte = i === distintos.length - 1 ? resto : porMes * suyos.length;
    resto -= parte;
    return Object.assign({}, g, { recuperaDe: ch, costo: parte / 100, mesesDeLaParte: suyos });
  });
}
export const gastosVigentes = gastos => analizarGastos(gastos).vigentes;
// Lo que se le cobra de seguro a un chofer.
export const cargosDeSeguro = (porCargo, driverId) => porCargo.filter(g => esSeguroRecuperable(g) && g.recuperaDe === driverId);
