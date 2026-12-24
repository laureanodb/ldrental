// Dólar del día (dolarapi.com) para mostrar en pesos lo de los financiados
// y convertir a dólares una cuota que se paga en pesos. Se elige la
// cotización (blue, oficial, MEP...) y si se usa compra o venta en Ajustes;
// también se puede fijar un valor a mano. La última cotización queda guardada
// para usarla sin conexión.
//
// Para los movimientos ya cargados se usa otra cosa: la serie histórica de argentinadatos.com, con el dólar de cada día
// (ver supabase/functions/_shared/dolar.js). El dólar de hoy nunca se usa para un movimiento viejo.
import { settings } from './settings.js';
import { iso, today } from './utils.js';
import { CASAS_DOLAR, cotizador, leerSerie, nombreCotizacion, urlSerieDolar } from '../supabase/functions/_shared/dolar.js';

export { CASAS_DOLAR };
const KEY = 'flota-dolar';
const URL_DOLAR = 'https://dolarapi.com/v1/dolares';
let lista = (() => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } })();

export async function cargarDolar(forzar) {
  if (!forzar && lista && Date.now() - lista.t < 30 * 60e3) return lista;
  try {
    const r = await fetch(URL_DOLAR);
    if (!r.ok) return lista;
    const datos = await r.json();
    if (!Array.isArray(datos) || !datos.length) return lista;
    lista = { t: Date.now(), datos };
    try { localStorage.setItem(KEY, JSON.stringify(lista)); } catch (e) {}
  } catch (e) { /* sin conexión: queda la última guardada */ }
  return lista;
}
// Cotización en uso: { valor, nombre, fecha, manual } o null si todavía no hay ninguna.
export function cotizacion() {
  const manual = +settings.dolarManual || 0;
  if (manual > 0) return { valor: manual, nombre: 'fijado a mano', fecha: '', manual: true };
  if (!lista) return null;
  const casa = settings.tipoDolar || 'blue';
  const x = lista.datos.find(d => d.casa === casa);
  if (!x) return null;
  const valor = +(settings.dolarPrecio === 'compra' ? x.compra : x.venta) || 0;
  if (!valor) return null;
  return { valor, nombre: (CASAS_DOLAR.find(c => c[0] === casa) || [0, x.nombre])[1] + ' ' + (settings.dolarPrecio === 'compra' ? 'compra' : 'venta'), fecha: x.fechaActualizacion || '', manual: false };
}
export function enPesos(usd) {
  const c = cotizacion();
  return c ? Math.round((+usd || 0) * c.valor) : null;
}
export function textoCotizacion() {
  const c = cotizacion();
  if (!c) return '';
  return 'Dólar ' + c.nombre + ': ' + enPlata(c.valor);
}
const enPlata = v => '$ ' + Math.round(v).toLocaleString('es-AR');

/* ---------- La serie histórica ---------- */
// Queda guardada en este celular, una por tipo de dólar: { dia: último día que se pidió, datos: [[fecha, compra, venta]] }.
const KEY_SERIE = 'flota-dolar-hist-';
const ESPERA_MS = 15000;
const series = new Map();
let vueltas = 0;
const casaEnUso = () => settings.tipoDolar || 'blue';
const precioEnUso = () => (settings.dolarPrecio === 'compra' ? 'compra' : 'venta');
function serieDe(casa) {
  if (!series.has(casa)) {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY_SERIE + casa) || 'null'); } catch (e) { /* copia ilegible: se vuelve a pedir */ }
    series.set(casa, s && Array.isArray(s.datos) ? s : { dia: '', datos: [] });
  }
  return series.get(casa);
}
function guardarSerie(casa, s) {
  series.set(casa, s);
  try { localStorage.setItem(KEY_SERIE + casa, JSON.stringify(s)); } catch (e) { /* sin lugar: queda en memoria */ }
}
/* Pide la serie como mucho una vez por día (aunque falle) y no traba nada: se llama sin esperarla. Devuelve true si
   trajo datos nuevos y conviene redibujar. Sin internet no pide ni cuenta como pedida: se usa lo guardado. */
export async function cargarSerieDolar() {
  const casa = casaEnUso(), hoy = iso(today()), s = serieDe(casa);
  if (s.dia === hoy || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false;
  guardarSerie(casa, { dia: hoy, datos: s.datos });
  const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), ESPERA_MS);
  try {
    const r = await fetch(urlSerieDolar(casa), { signal: corte.signal });
    if (!r.ok) return false;
    const datos = leerSerie(await r.json());
    if (!datos.length) return false;
    guardarSerie(casa, { dia: hoy, datos }); vueltas++;
    return true;
  } catch (e) { return false; } finally { clearTimeout(reloj); }
}
// Olvida lo que hay en memoria y vuelve a leer lo guardado en el celular.
export function releerSerieDolar() { series.clear(); vueltas++; }
// Cambia cuando cambia la serie en uso: las cuentas memorizadas dependen de esto.
export const claveSerieDolar = () => [casaEnUso(), precioEnUso(), serieDe(casaEnUso()).datos.length, vueltas].join('|');
// La cotización de un día: { valor, fecha, firme } o null. Es la única que se usa para leer movimientos.
export const cotizar = fecha => cotizador(serieDe(casaEnUso()).datos, precioEnUso())(fecha);

/* ---------- La cotización que se guarda en un registro nuevo ---------- */
// La de hoy solo sirve para un registro de hoy, y si se trajo hoy. Para otra fecha, la de la serie si es segura.
export function cotizacionParaGuardar(fecha) {
  if (fecha === iso(today())) {
    const c = cotizacion();
    if (c && (c.manual || iso(new Date(lista.t)) === fecha)) return { valor: c.valor, nombre: textoCotizacion() };
  }
  const c = cotizar(fecha);
  if (!c || !c.firme) return null;
  return { valor: c.valor, nombre: nombreCotizacion(casaEnUso(), precioEnUso(), c) };
}
/* Para data.js, al guardar cobros, gastos y mantenimientos. `base` es el registro como estaba. A uno nuevo le agrega la
   cotización de su día. A uno viejo que no la tenía no lo completa. Si la tenía y le cambian la fecha, se recalcula. */
export function conCotizacion(obj, base) {
  const poner = c => {
    const o = Object.assign({}, obj); delete o.cotizacionDia; delete o.cotizacionDiaNombre;
    return c ? Object.assign(o, { cotizacionDia: c.valor, cotizacionDiaNombre: c.nombre }) : o;
  };
  if (!base) return obj.cotizacionDia ? obj : poner(cotizacionParaGuardar(obj.fecha));
  if (!base.cotizacionDia) return obj;
  if (base.fecha !== obj.fecha) return obj.cotizacionDia && obj.cotizacionDia !== base.cotizacionDia ? obj : poner(cotizacionParaGuardar(obj.fecha));
  return obj.cotizacionDia ? obj : Object.assign({}, obj, { cotizacionDia: base.cotizacionDia }, base.cotizacionDiaNombre ? { cotizacionDiaNombre: base.cotizacionDiaNombre } : {});
}
