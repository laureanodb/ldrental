// La moneda de lo que costó un auto: el selector pesos / dólares de los formularios y cómo se compara con el valor de hoy.
// La cuenta con el dólar de la fecha de compra está en supabase/functions/_shared/dolar.js.
import { esc, money, val } from './utils.js';
import { cotizacion, cotizar, enPesos, textoCotizacion } from './dolar.js';
import { compraDe } from '../supabase/functions/_shared/dolar.js';

export const CONFIRMA_MONEDA = 'confirmá la moneda';
const OPCIONES = [['ARS', 'Pesos'], ['USD', 'Dólares']];

/* ---------- El selector ---------- */
// Sin moneda guardada no se elige ninguna por la persona: en un auto viejo con importe dice "Confirmá la moneda".
export function selectorMoneda(id, etiqueta, monto, moneda) {
  const sin = !OPCIONES.some(o => o[0] === moneda), vacia = +monto > 0 ? 'Confirmá la moneda' : '¿Pesos o dólares?';
  return '<label class="f"><span>' + etiqueta + '</span><select id="' + id + '"' + (sin && +monto > 0 ? ' style="border-color:var(--warn)"' : '') + '><option value="">' + vacia + '</option>' +
    OPCIONES.map(o => '<option value="' + o[0] + '"' + (o[0] === moneda ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>';
}
// Un importe nuevo (o cambiado) necesita su moneda. Uno viejo que no se tocó se puede guardar sin confirmar.
export const faltaMoneda = (id, monto, antes) => Boolean(document.getElementById(id)) && +monto > 0 && !val(id) && +monto !== (+antes || 0);
// El campo para guardar. A un auto viejo sin confirmar no le agrega nada.
export function datoMoneda(id, campo, monto, ex) {
  if (!document.getElementById(id)) return {};
  const v = +monto > 0 ? val(id) : '';
  return v || (ex && campo in ex) ? { [campo]: v } : {};
}

/* ---------- Lo que costó, comparado con hoy ---------- */
export const compraDelAuto = c => compraDe(c, cotizar);
// Lo que costó, en pesos de hoy: lo pagado en dólares va al dólar de hoy (hay que aclararlo); lo pagado en pesos, como está.
export function costoHoy(c) {
  const usd = +c.costoCompraUSD || (c.costoCompraMoneda === 'USD' ? +c.costoCompra || 0 : 0), ars = c.costoCompraMoneda === 'USD' ? 0 : +c.costoCompra || 0;
  const alDolar = usd > 0 ? enPesos(usd) : null;
  return { hay: usd > 0 || ars > 0, pesos: alDolar ?? (ars || null), alDolar: alDolar != null, confirmar: ars > 0 && alDolar == null && c.costoCompraMoneda !== 'ARS' };
}
// El valor de mercado se carga en pesos y es de hoy: va al dólar de hoy. null si no hay cotización.
export function mercadoEnUSD(c) {
  const d = cotizacion();
  return +c.valorMercado > 0 && d ? Math.round(+c.valorMercado / d.valor) : null;
}
// Precio en dólares para proponer (simulador): { usd, nota }. Nunca pasa pesos como si fueran dólares.
export function precioSugeridoUSD(c) {
  const mercado = mercadoEnUSD(c);
  if (mercado != null) return { usd: mercado, nota: 'Valor de mercado: ' + money(c.valorMercado) + ' al dólar de hoy (' + textoCotizacion() + ').' };
  const k = compraDelAuto(c);
  if (k.hay && k.compra.usd != null) return { usd: Math.round(k.compra.usd), nota: 'Es lo que costó' + (+c.costoCompraUSD || c.costoCompraMoneda === 'USD' ? '.' : ', al dólar de la fecha de compra' + (c.costoCompraMoneda === 'ARS' ? '.' : ': ' + CONFIRMA_MONEDA + ' en la ficha.')) };
  return { usd: null, nota: k.hay || +c.valorMercado > 0 ? 'El valor de este auto está en pesos y no hay cotización para pasarlo: poné el precio en dólares.' : '' };
}
// "Valor de mercado vs. invertido" de la ficha. En dólares si se puede; si no, solo si las dos partes son pesos.
export function mercadoVsInvertido(c) {
  const k = compraDelAuto(c), mercado = mercadoEnUSD(c);
  if (!k.hay || !(+c.valorMercado > 0)) return null;
  const aviso = k.confirmar ? CONFIRMA_MONEDA : '';
  const ars = c.costoCompraMoneda !== 'USD' && +c.costoCompra > 0 ? +c.valorMercado - +c.costoCompra : null;
  if (mercado != null && k.compra.usd != null) return { usd: Math.round(mercado - k.compra.usd), ars, nota: ['valor de mercado al dólar de hoy', aviso].filter(Boolean).join(' · ') };
  return ars == null ? null : { usd: null, ars, nota: ['en pesos: falta la cotización', aviso].filter(Boolean).join(' · ') };
}
export const notaHtml = t => (t ? '<div class="small muted">' + esc(t) + '</div>' : '');
