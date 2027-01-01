// Totales de Kuotta de un auto financiado: los campos de la ficha y cómo se muestran. La regla está en
// supabase/functions/_shared/kuotta.js. Son datos cargados a mano: no son cobros de LD. Solo Patrimonio usa lo que falta cobrar.
// Arriba va lo que Kuotta informa en vivo (kuotta-vivo.js); lo cargado a mano queda siempre, como respaldo.
import { cotizar } from './dolar.js';
import { conExplicacion } from './explicacion.js';
import { lineaKuottaVivo, tarjetaKuottaVivo } from './kuotta-vivo.js';
import { selectorMoneda } from './moneda-ui.js';
import { normalizarNumero } from './numeros.js';
import { dosMonedas, dosMonedasHtml } from './rentabilidad-ui.js';
import { esc, fdate, iso, today, val } from './utils.js';
import { ACLARACION_KUOTTA, resultadoConKuotta, textoKuotta, totalesKuotta } from '../supabase/functions/_shared/kuotta.js';

export { kuottaAlTraspasar } from '../supabase/functions/_shared/kuotta.js';
const fila = (l, v) => '<div class="row between small" style="padding:2px 0;gap:10px"><span class="muted">' + l + '</span><span style="text-align:right">' + v + '</span></div>';

/* ---------- Los campos ---------- */
const CAMPOS = ['cobrado', 'falta', 'moneda', 'fecha'];
export function camposKuotta(c) {
  const k = totalesKuotta(c) ? c.kuotta : {}, v = n => esc(n == null ? '' : n);
  // `data-orig`: lo que había al abrir la ficha, para saber si se tocó algo aunque el auto cambie mientras tanto.
  return conExplicacion('<div class="sec-t">Totales de Kuotta</div>', 'Copialos a mano desde Kuotta. No se suman a los cobros, la deuda ni los reportes. Lo que falta cobrar se usa en Patrimonio si los pagos no se registran en esta app y Kuotta en vivo no tiene el saldo. No cargues acá cuota por cuota.') +
    '<div class="two"><label class="f"><span>Cobrado en Kuotta <small>hasta la fecha del dato</small></span><input id="c_kuottaCobrado" inputmode="decimal" value="' + v(k.cobrado) + '" data-orig="' + esc(JSON.stringify(CAMPOS.map(x => k[x] ?? ''))) + '"></label>' +
    '<label class="f"><span>Falta cobrar en Kuotta <small>a la fecha del dato</small></span><input id="c_kuottaFalta" inputmode="decimal" value="' + v(k.falta) + '"></label></div>' +
    '<div class="two">' + selectorMoneda('c_kuottaMoneda', 'Moneda de los dos importes', 0, k.moneda) +
    '<label class="f"><span>Fecha del dato <small>qué día lo miraste en Kuotta</small></span><input id="c_kuottaFecha" type="date" max="' + iso(today()) + '" value="' + v(k.fecha) + '"></label></div>';
}
/* Lo que hay que guardar: { error } o { datos }. Si no se tocó nada, `datos` va vacío: un auto sin estos totales no gana el
   campo, y al cambiar de comprador los del anterior quedan a nombre del anterior. */
export function datosKuotta(choferId) {
  const el = document.getElementById('c_kuottaCobrado');
  if (!el) return { datos: {} };
  const numero = id => { const s = normalizarNumero(val(id)).trim(); return s === '' ? null : Number(s); };
  const n = { cobrado: numero('c_kuottaCobrado'), falta: numero('c_kuottaFalta'), moneda: val('c_kuottaMoneda'), fecha: val('c_kuottaFecha') };
  const antes = JSON.parse(el.dataset.orig);
  if (CAMPOS.every((k, i) => (n[k] ?? '') === antes[i])) return { datos: {} };
  if (n.cobrado == null && n.falta == null) {
    if (antes.some(x => x !== '')) return { datos: { kuotta: null } }; // se vaciaron los dos importes: se sacan los totales
    return { error: 'Totales de Kuotta: poné cuánto se cobró o cuánto falta cobrar' };
  }
  if ([n.cobrado, n.falta].some(x => x != null && !(x >= 0 && Number.isFinite(x)))) return { error: 'Totales de Kuotta: revisá los importes' };
  if (!n.moneda) return { error: 'Totales de Kuotta: elegí si están en pesos o en dólares' };
  if (!n.fecha) return { error: 'Totales de Kuotta: poné la fecha del dato' };
  if (n.fecha > iso(today())) return { error: 'Totales de Kuotta: la fecha del dato no puede ser futura' };
  return { datos: { kuotta: Object.assign(n, { choferId: choferId || '' }) } };
}

/* ---------- Cómo se ven ---------- */
const dos = x => dosMonedasHtml(x.usd, x.ars);
const filas = t => (t.cobrado ? fila('Cobrado en Kuotta (hasta el ' + fdate(t.fecha) + ')', '<b>' + dos(t.cobrado) + '</b>') : '') +
  (t.falta ? fila('Falta cobrar en Kuotta (al ' + fdate(t.fecha) + ')', '<b>' + dos(t.falta) + '</b>') : '');
const tarjeta = (t, extra) => '<div class="card" data-kuotta><div class="sec-t" style="margin-top:0">Totales de Kuotta</div>' + filas(t) +
  '<div class="small muted" style="margin-top:4px">Dato del ' + fdate(t.fecha) + ', ' + ACLARACION_KUOTTA + '. No está sumado en los cobros ni en los reportes.</div>' + extra + '</div>';

// Para la ficha (Contrato). Sin totales cargados a mano muestra solo lo de Kuotta en vivo.
export function tarjetaKuotta(c) {
  const t = totalesKuotta(c, cotizar);
  return tarjetaKuottaVivo(c) + (t ? tarjeta(t, '') : '');
}
function resultadoHtml(R) {
  if (!R) return '';
  if (R.motivo) return '<div class="small muted" style="margin-top:8px">No se puede calcular el resultado con Kuotta: ' + esc(R.motivo) + '.</div>';
  const color = (R.neto.usd ?? R.neto.ars) >= 0 ? 'var(--ok)' : 'var(--bad)';
  const sinSumar = R.sinSumar === 1 ? ' No se sumó 1 cobro de cuota o anticipo cargado en LD, porque ya puede estar en Kuotta.'
    : R.sinSumar ? ' No se sumaron ' + R.sinSumar + ' cobros de cuotas o anticipos cargados en LD, porque ya pueden estar en Kuotta.' : '';
  return '<div class="sec-t">Resultado contando Kuotta</div>' + fila('Cobrado en Kuotta', dos(R.cobrado)) +
    (R.ingresos.ars ? fila('Otros ingresos cargados en LD', dos(R.ingresos)) : '') + (R.recuperos.ars ? fila('Recuperado del chofer', dos(R.recuperos)) : '') + fila('Gastos', dos(R.gastos)) +
    '<div class="row between" style="margin-top:6px;gap:10px"><b>Resultado hasta el ' + fdate(R.fecha) + '</b><b style="text-align:right;color:' + color + '">' + dos(R.neto) + '</b></div>' +
    '<div class="small muted">Va aparte: no cambia el resultado de arriba ni el de los reportes. No incluye lo que pagaste por el auto.' + sinSumar + '</div>';
}
// Para la pestaña Plata: además, el resultado del auto contando lo cobrado en Kuotta, aparte del de arriba.
export function tarjetaKuottaPlata(c, r) {
  const t = totalesKuotta(c, cotizar);
  return tarjetaKuottaVivo(c) + (t ? tarjeta(t, resultadoHtml(resultadoConKuotta(c, r, cotizar))) : '');
}
// Para las listas: un renglón de cada uno, o nada.
export function lineaKuotta(c) {
  const t = totalesKuotta(c, cotizar);
  return lineaKuottaVivo(c) + (t ? '<div class="small muted" data-kuotta style="margin-top:4px">' + esc(textoKuotta(t, dosMonedas)) + '</div>' : '');
}
