// Cómo se muestra el resultado de un auto (la cuenta está en supabase/functions/_shared/rentabilidad.js).
// El dato principal va en dólares, con los pesos al lado. Si falta alguna cotización van los pesos y el motivo.
import { esc, money, moneyUSD } from './utils.js';
import { canVerFinanzas } from './roles.js';
import { FALTA_COSTO } from '../supabase/functions/_shared/rentabilidad.js';
import { verEnDolares } from './moneda-vista.js';

const color = n => 'color:' + (n >= 0 ? 'var(--ok)' : 'var(--bad)');
const enDolares = r => (r.enUSD && r.enUSD.neto != null ? r.enUSD.neto : null);
const faltaDolar = r => (r.enUSD && r.enUSD.incompleto) || '';
// "US$ 120 ($ 150.000)", o solo pesos si no se pudo convertir.
// Pesos primero y los dólares entre paréntesis; al revés solo si se eligió ver en dólares.
export const dosMonedas = (usd, ars) => (usd == null ? (ars == null ? '—' : money(ars)) : ars == null ? moneyUSD(usd)
  : verEnDolares() ? moneyUSD(usd) + ' (' + money(ars) + ')' : money(ars) + ' (' + moneyUSD(usd) + ')');
// Lo mismo para HTML: la moneda elegida para ver (pesos de entrada) va grande y la otra chica al lado.
const chica = t => ' <span class="small muted" style="font-weight:400;white-space:nowrap">' + t + '</span>';
export const dosMonedasHtml = (usd, ars) => (usd == null || ars == null ? dosMonedas(usd, ars) : verEnDolares() ? moneyUSD(usd) + chica(money(ars)) : money(ars) + chica(moneyUSD(usd)));

// Un total que se toca y abre la lista de lo que lo forma (src/forms/detalle-total.js). Sin permiso para ver finanzas, o sin
// nada que listar, queda como texto. stopPropagation: algunos están en una tarjeta que también se toca.
export const totalTocable = (html, que, id, hay = true) => (!hay || !canVerFinanzas() ? html :
  '<button type="button" class="ver-total" title="Ver de dónde sale" aria-haspopup="dialog" onclick="event.stopPropagation();verDetalleTotal(\'' + que + '\',\'' + id + '\')">' + html + '</button>');

// El neto en plata o, si no se puede calcular, por qué. Sin etiquetas: sirve para el PDF y las planillas.
export const textoNeto = r => (r.neto == null ? r.incompleto : dosMonedas(enDolares(r), r.neto) + (enDolares(r) == null && faltaDolar(r) ? ' (' + faltaDolar(r) + ')' : ''));
// `sinMotivo`: el que lo muestra avisa aparte que falta la cotización.
export function netoHtml(r, sinMotivo) {
  if (r.neto == null) return '<span class="small muted" style="text-align:right">' + esc(r.incompleto) + '</span>';
  const usd = enDolares(r);
  if (usd != null) return verEnDolares()
    ? '<span style="text-align:right"><b style="' + color(usd) + '">' + moneyUSD(usd) + '</b> <span class="small muted" style="white-space:nowrap">' + money(r.neto) + '</span></span>'
    : '<span style="text-align:right"><b style="' + color(r.neto) + '">' + money(r.neto) + '</b> <span class="small muted" style="white-space:nowrap">' + moneyUSD(usd) + '</span></span>';
  return '<span style="text-align:right"><b style="' + color(r.neto) + '">' + money(r.neto) + '</b>' + (faltaDolar(r) && !sinMotivo ? '<div class="small muted">' + esc(faltaDolar(r)) + '</div>' : '') + '</span>';
}
// El resultado de un auto vendido (neto + precio de venta − lo invertido) o por qué no se puede calcular.
export function resultadoVentaHtml(r) {
  const U = r.enUSD;
  if (r.resultadoVenta == null && U.resultadoVenta != null) return '<b style="' + color(U.resultadoVenta) + '">' + moneyUSD(U.resultadoVenta) + '</b>';
  return netoHtml({ neto: r.resultadoVenta, incompleto: r.incompleto || (U.invertido && r.invertido == null ? 'falta la cotización del día de la compra' : FALTA_COSTO), enUSD: { neto: U.resultadoVenta, incompleto: U.incompleto || 'sin dato en dólares: falta la cotización del día de la compra o de la venta' } });
}
// El retorno en dólares o, si no se puede, por qué. El de pesos va siempre aclarado: con inflación no dice lo mismo.
export function textoRoi(r) {
  if (r.enUSD.roi != null) return r.enUSD.roi + '% en dólares' + (r.roi != null ? ' (' + r.roi + '% en pesos)' : '');
  if (r.roi == null) return '—';
  return r.roi + '% en pesos (' + (faltaDolar(r) || 'sin dato en dólares') + ')';
}
export { textoPago } from '../supabase/functions/_shared/rentabilidad.js';
// Los datos que faltan o que no cierran: siempre al lado del resultado.
export function revisarHtml(r) {
  if (!r.revisar.length) return '';
  return '<details style="margin-top:4px"><summary class="small" style="cursor:pointer;color:var(--warn)">Datos para revisar (' + r.revisar.length + ')</summary>' +
    r.revisar.map(x => '<div class="small muted" style="padding:2px 0">• ' + esc(x.texto) + '</div>').join('') + '</details>';
}
