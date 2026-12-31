// El valor de mercado de cada auto con el dólar del día en que se cargó, y cuánto pierde por año desde la compra.
// Cada carga queda en c.valorMercadoHist: { fecha, valor } y, si se supo, { dolar, dolarNombre }. `dolarManual`: lo
// escribió la persona porque la app no lo tenía. Las entradas viejas no tienen dólar y no se completan: solo se leen.
import { esc, iso, today, fdate, money } from './utils.js';
import { cotizacionParaGuardar } from './dolar.js';
import { CONFIRMA_MONEDA, compraDelAuto } from './moneda-ui.js';
import { dosMonedasHtml } from './rentabilidad-ui.js';

const ultima = c => (c.valorMercadoHist || []).slice(-1)[0] || null;
const deHoy = c => { const u = ultima(c); return u && u.fecha === iso(today()) ? u : null; };
const deLaApp = e => Boolean(e && +e.dolar > 0 && !e.dolarManual);

/* ---------- Guardar ---------- */
/* Lo que cambia en el auto al cargar hoy el valor `valor`, o null si no cambia nada. `escrito` es el dólar que puso la
   persona (0 si no puso). Si ya había una entrada de hoy la corrige, sin perder el dólar que tenía. */
export function conValorDeHoy(c, valor, escrito) {
  const fecha = iso(today()), H = c.valorMercadoHist || [], previa = deHoy(c);
  const manual = +escrito > 0 && !deLaApp(previa) ? +escrito : 0;
  if (previa && valor === +c.valorMercado && valor === +previa.valor && (!manual || manual === +previa.dolar)) return null;
  const nueva = { fecha, valor };
  if (manual) Object.assign(nueva, { dolar: manual, dolarNombre: 'Dólar cargado a mano: ' + money(manual), dolarManual: true });
  else {
    const app = previa && previa.dolarManual ? null : cotizacionParaGuardar(fecha);
    if (app) Object.assign(nueva, { dolar: app.valor, dolarNombre: app.nombre });
    else if (previa && +previa.dolar > 0) Object.assign(nueva, { dolar: previa.dolar, dolarNombre: previa.dolarNombre || '' }, previa.dolarManual ? { dolarManual: true } : {});
  }
  return { valorMercado: valor, valorMercadoHist: (previa ? H.slice(0, -1) : H).concat([nueva]) };
}
const input = (id, v, nota) => '<label class="f"><span>Dólar de hoy <small>opcional, en pesos</small></span><input id="' + id + '" inputmode="decimal" value="' + esc(String(v).replace('.', ',')) + '"></label>' +
  '<div class="small muted" style="margin:-6px 0 10px">' + nota + '</div>';
// El campo para escribir el dólar: solo si la app no lo tiene, o para corregir el que se escribió hoy.
export function campoDolar(id, c) {
  const e = deHoy(c || {});
  if (deLaApp(e)) return '';
  if (e && e.dolarManual) return input(id, e.dolar, 'Es el que escribiste hoy. Queda guardado con el valor de mercado.');
  return cotizacionParaGuardar(iso(today())) ? '' : input(id, '', 'La app no tiene el dólar de hoy. Si lo ponés, queda guardado con el valor de mercado; si no, el valor se guarda sin dólar.');
}

/* ---------- Mostrar ---------- */
// El dólar de una carga: el guardado o, si no tiene, el de esa fecha cuando es seguro. 0 si no se sabe.
export const dolarDeCarga = e => (+e.dolar > 0 ? +e.dolar : (cotizacionParaGuardar(e.fecha) || {}).valor || 0);
export function cargaHtml(e) {
  const d = dolarDeCarga(e);
  return d ? dosMonedasHtml(+e.valor / d, +e.valor) : money(e.valor) + ' <span class="small muted">falta el dólar de ese día</span>';
}

/* ---------- Cuánto pierde por año ---------- */
// Años entre dos fechas: los cumplidos más la parte del que está corriendo.
function aniosEntre(desde, hasta) {
  const [a, m, d] = desde.split('-').map(Number), [y, mm, dd] = hasta.split('-').map(Number);
  const cumple = n => Date.UTC(a + n, m - 1, d), t = Date.UTC(y, mm - 1, dd);
  let n = y - a; if (cumple(n) > t) n--;
  return n + (t - cumple(n)) / (cumple(n + 1) - cumple(n));
}
/* Compara en dólares lo que costó (al dólar de la compra, como la rentabilidad) con el último valor cargado (al dólar de
   ese día). Devuelve { falta: [...] } y, si no falta nada, { desde, hasta, anios, perdida, porAnio, dolar, confirmar }.
   `porAnio` es null si entre las dos fechas no llega a haber un año. Una pérdida negativa es que subió. */
export function perdidaAnual(c) {
  const k = compraDelAuto(c), u = ultima(c), falta = [], valor = +c.valorMercado || 0;
  const fechado = Boolean(u && u.fecha && +u.valor === valor), dolar = valor && fechado ? dolarDeCarga(u) : 0;
  if (!k.hay) falta.push('el costo de compra');
  if (!c.fechaCompra) falta.push('la fecha de compra');
  else if (k.hay && k.compra.usd == null) falta.push('el dólar del día de la compra');
  if (!valor) falta.push('el valor de mercado');
  else if (!fechado) falta.push('de qué día es el valor de mercado (volvé a guardarlo)');
  else {
    if (!dolar) falta.push('el dólar del día en que se cargó el valor');
    if (c.fechaCompra && u.fecha <= c.fechaCompra) falta.push('un valor de mercado posterior a la compra');
  }
  if (falta.length) return { falta };
  const anios = aniosEntre(c.fechaCompra, u.fecha), perdida = k.compra.usd - valor / dolar;
  return { falta, desde: c.fechaCompra, hasta: u.fecha, anios, perdida, porAnio: anios >= 1 ? perdida / anios : null, dolar,
    confirmar: !(+c.costoCompraUSD > 0) && k.sinMoneda.includes('costo de compra') };
}
export function textoPerdidaAnual(c) {
  if (c.vendido) return '';
  const p = perdidaAnual(c), linea = t => '<div class="small muted perdida-anual" style="margin-top:4px">' + t + '</div>';
  if (p.falta.length) return linea('Para saber cuánto pierde por año en dólares falta: ' + esc(p.falta.join(', ')) + '.');
  const plata = n => '<b>' + dosMonedasHtml(Math.abs(n), Math.abs(n) * p.dolar) + '</b>', sube = p.perdida < 0;
  const fechas = 'entre la compra (' + fdate(p.desde) + ') y el ' + fdate(p.hasta);
  return linea((p.porAnio != null ? (sube ? 'Sube ~' : 'Pierde ~') + plata(p.porAnio) + ' por año · medido ' + fechas
    : (sube ? 'Subió ' : 'Perdió ') + plata(p.perdida) + ' en total ' + fechas + ' (menos de un año: todavía no es una pérdida anual)') +
    ' · la cuenta es en dólares; los pesos van al dólar del último valor (' + money(p.dolar) + ')' +
    (p.confirmar ? ' · <span style="color:var(--warn)">el costo se toma en pesos: ' + CONFIRMA_MONEDA + '</span>' : ''));
}
