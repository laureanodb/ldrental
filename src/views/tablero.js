import { ui } from '../state.js';
import { esc, money, moneyUSD } from '../utils.js';
import { peorNetoPrimero } from '../../supabase/functions/_shared/rentabilidad.js';
import { textoMonedas } from '../../supabase/functions/_shared/dolar.js';
import { netoHtml, totalTocable } from '../rentabilidad-ui.js';
import { tableroSemanal, totalesTablero, driverName, plate, badge, registraPagosEnApp } from '../calc.js';

// Los pesos y los dólares no se comparan entre sí: primero los que se siguen en pesos y después los financiados.
const enCuotas = x => (x.c.tipo === 'financiado' ? 1 : 0);
export function tableroFiltrado() {
  const orden = ui.tableroOrden || 'neto';
  return tableroSemanal().sort((a, b) => {
    if (orden === 'deuda') return enCuotas(a) - enCuotas(b) || b.deuda - a.deuda;
    if (orden === 'cobrado') return enCuotas(a) - enCuotas(b) || b.cobrado - a.cobrado;
    return peorNetoPrimero(a, b);
  });
}
export function viewTablero() {
  const L = tableroSemanal();
  if (!L.length) return '<h1>Tablero semanal</h1><p class="sub">Cobrado, gastos y ganancia de los últimos 7 días, por auto</p><div class="card empty">No hay autos con chofer asignado todavía.</div>';
  const { neto: T, aparte, cuotas, gastosAparte } = totalesTablero(L), sin = aparte.length;
  let h = '<h1>Tablero semanal</h1><p class="sub">Cobrado, gastos y ganancia de los últimos 7 días, por auto</p>';
  h += '<div class="card" style="margin-bottom:12px"><div class="row between"><span class="muted">Ganancia neta (últimos 7 días)</span>' + totalTocable(netoHtml(T), 'tablero', 'neto', T.sumados.some(x => x.periodo.movimientos.length)) + '</div>' +
    (sin ? '<div class="row between small muted" style="margin-top:4px"><span>Financiados (' + sin + '), aparte</span><span>' + (cuotas ? totalTocable('Cuotas ' + moneyUSD(cuotas), 'tablero', 'cuotas') + ' · ' : '') + totalTocable('Gastos ' + money(gastosAparte), 'tablero', 'gastos', gastosAparte) + '</span></div>' : '') + '</div>';
  h += '<label class="f" style="margin-bottom:10px"><span>Ordenar por</span><select onchange="ui.tableroOrden=this.value;renderList()">' +
  '<option value="neto"' + ((!ui.tableroOrden || ui.tableroOrden === 'neto') ? ' selected' : '') + '>Ganancia (peor primero)</option>' +
  '<option value="cobrado"' + (ui.tableroOrden === 'cobrado' ? ' selected' : '') + '>Cobrado (mayor primero)</option>' +
  '<option value="deuda"' + (ui.tableroOrden === 'deuda' ? ' selected' : '') + '>Deuda (mayor primero)</option></select></label>';
  h += '<div id="list"></div>';
  return h;
}
export function listTablero() {
  const L = tableroFiltrado();
  return L.map(x => {
    const mon = x.c.tipo === 'financiado' ? moneyUSD : money;
    const cobrado = x.cobradoARS || x.cobradoUSD ? textoMonedas({ ars: x.cobradoARS, usd: x.cobradoUSD }, money, moneyUSD) : mon(0);
    return '<div class="card tap" onclick="carForm(\'' + x.c.id + '\')"><div class="row between"><div>' + plate(x.c.patente) + '<div class="small muted">' + esc(driverName(x.c.choferId)) + '</div></div>' +
    (x.c.tipo === 'financiado' && !registraPagosEnApp(x.c) ? badge('mute', 'Financiado') : x.deuda > 0 ? badge('bad', 'Debe ' + mon(x.deuda)) : badge('ok', 'Al día')) + '</div>' +
    '<div class="row between" style="margin-top:8px;flex-wrap:wrap;gap:6px 14px">' +
    '<div class="small"><span class="muted">Cobrado 7d</span><br>' + totalTocable(cobrado, 'tablero-cobrado', x.c.id, x.cobradoARS || x.cobradoUSD) + '</div>' +
    '<div class="small"><span class="muted">Gasto 7d</span><br>' + totalTocable(money(x.gasto), 'tablero-gastos', x.c.id, x.gasto) + '</div>' +
    '<div class="small"><span class="muted">Neto 7d</span><br>' + totalTocable(netoHtml(x), 'tablero-neto', x.c.id, x.neto != null && x.periodo.movimientos.length) + '</div></div>' +
    (x.deuda > 0 && (x.c.tipo !== 'financiado' || registraPagosEnApp(x.c)) ? '<button class="btn sec sm block" style="margin-top:8px" onclick="event.stopPropagation();payForm(\'' + x.c.id + '\')">Cobrar</button>' : '') +
    '</div>';
  }).join('');
}
