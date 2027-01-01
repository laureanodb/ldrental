// Meta de cobranza semanal: lo que vence esta semana (lunes a domingo) contra lo cobrado,
// día por día. Los alquileres van en pesos y las cuotas de financiados en dólares, por separado.
import { S } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { esc, iso, parse, today, money, moneyUSD } from '../utils.js';
import { openModal } from '../modal.js';
import { isContract, calc, otrasDeudasChofer, pagosDelContrato } from '../calc.js';
import { esMensual, montoMensual, registraPagosEnApp } from '../financiados.js';
import { cobroEnFecha } from './agenda.js';
import { vencimientosAlquiler } from '../../supabase/functions/_shared/tarifas.js';
import { textoMonedas } from '../../supabase/functions/_shared/dolar.js';

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
export function diasDeLaSemana(base = today()) {
  const d = new Date(base); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow);
  return Array.from({ length: 7 }, (_, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return iso(x); });
}
export function metaSemanal(base) {
  const dias = diasDeLaSemana(base), hoy = iso(today());
  const autos = S.cars.filter(c => !c.vendido && isContract(c));
  const filas = dias.map((f, i) => {
    let esperado = 0, esperadoUSD = 0, enKuottaUSD = 0; // enKuottaUSD: la parte de esperadoUSD que se cobra en Kuotta
    autos.forEach(c => {
      if (!cobroEnFecha(c, f)) return;
      if (c.tipo !== 'financiado') { esperado += +c.monto || 0; return; }
      const cuota = esMensual(c) ? montoMensual(c) : +c.monto || 0;
      esperadoUSD += cuota;
      if (!registraPagosEnApp(c)) enKuottaUSD += cuota;
    });
    const P = S.payments.filter(p => p.fecha === f), alquileres = P.filter(p => p.tipo === 'alquiler'), cuotas = P.filter(p => p.tipo === 'cuota');
    return { f, dia: DIAS[i], esperado, esperadoUSD, enKuottaUSD, alquileres, cuotas, cobrado: alquileres.reduce((s, p) => s + (+p.monto || 0), 0), cobradoUSD: cuotas.reduce((s, p) => s + (+p.monto || 0), 0), pasado: f <= hoy };
  });
  const sum = k => filas.reduce((s, x) => s + x[k], 0);
  // Lo que ya se debía antes de esta semana (sin contar lo que vence en la semana).
  const atrasado = autos.filter(c => c.tipo !== 'financiado').reduce((s, c) => s + (calc(c).debt || 0), 0);
  return { filas, esperado: sum('esperado'), cobrado: sum('cobrado'), esperadoUSD: sum('esperadoUSD'), cobradoUSD: sum('cobradoUSD'), enKuottaUSD: sum('enKuottaUSD'), deudaHoy: atrasado, desde: dias[0], hasta: dias[6] };
}
/* Las cuotas de la semana, para mostrar: { filas: [[rótulo, valor]], nota }. Los pagos de un financiado que no tiene "Registrar
   pagos en esta app" se cargan en Kuotta: "US$ 0 de US$ 60" parecería que nadie pagó, así que se dice cuánto vence y dónde se cobra. */
export function cuotasDeLaSemana(m) {
  if (!m.enKuottaUSD) return { filas: m.esperadoUSD ? [['Cuotas', moneyUSD(m.cobradoUSD) + ' de ' + moneyUSD(m.esperadoUSD)]] : [], nota: '' };
  const todas = m.enKuottaUSD >= m.esperadoUSD;
  return {
    filas: [['Cuotas que vencen', moneyUSD(m.esperadoUSD)]].concat(!todas || m.cobradoUSD ? [['Cuotas cobradas en LD', moneyUSD(m.cobradoUSD)]] : []),
    nota: (todas ? 'Las cuotas' : 'De esas cuotas, ' + moneyUSD(m.enKuottaUSD)) + ' se cobran en Kuotta: esos pagos no se suman acá.',
  };
}
// Si la semana empezó el mes anterior, lo dice: esos cobros suman en la semana y no en el mes en curso. Si no, ''.
export function notaSemanaCruzada(m) {
  const hoy = today(), mes = iso(hoy).slice(0, 7);
  if (m.desde.slice(0, 7) >= mes) return '';
  const nombre = d => d.toLocaleDateString('es-AR', { month: 'long' }), lunes = parse(m.desde), antes = m.filas.filter(x => x.f.slice(0, 7) < mes);
  const sum = k => antes.reduce((s, x) => s + x[k], 0), ars = sum('cobrado'), usd = sum('cobradoUSD');
  return 'La semana empezó el lunes ' + lunes.getDate() + ' de ' + nombre(lunes) + ': ' + (ars || usd
    ? 'incluye ' + textoMonedas({ ars, usd }, money, moneyUSD) + ' de ' + nombre(lunes) + ', que no suman en lo cobrado de ' + nombre(hoy) + '.'
    : 'lo que se cobró en ' + nombre(lunes) + ' suma acá y no en lo cobrado de ' + nombre(hoy) + '.');
}
/* Cómo está la semana de un auto, sin confundirla con la deuda: `pagada`, si lo cobrado cubre lo que vence en la semana; `deAntes`,
   la deuda de siempre (calc) menos lo que venció esta semana y falta pagar; `otras`, lo que el chofer debe aparte (multas, etc.). */
export function estadoSemana(c, dias = diasDeLaSemana()) {
  const hoy = iso(today()), i = calc(c), corte = i.corte ? i.corte.fecha : '', cuota = esMensual(c) ? montoMensual(c) : +c.monto || 0;
  const fechas = dias.filter(f => cobroEnFecha(c, f)), tipo = c.tipo === 'financiado' ? 'cuota' : 'alquiler';
  const pagado = pagosDelContrato(c).filter(p => p.tipo === tipo && p.fecha >= dias[0] && p.fecha <= dias[6] && p.fecha >= corte).reduce((s, p) => s + (+p.monto || 0), 0);
  // El alquiler entra en la deuda los miércoles (vencimientosAlquiler), no el día de la semana en que empezó el contrato.
  const vencido = c.tipo === 'alquiler' ? vencimientosAlquiler(c, hoy).filter(v => v.fecha >= dias[0] && v.fecha > corte).reduce((s, v) => s + v.monto, 0)
    : fechas.filter(f => f <= hoy && f > corte).length * cuota;
  return { pagada: fechas.length > 0 && pagado >= fechas.length * cuota, deAntes: Math.max(0, i.debt - Math.max(0, vencido - pagado)), otras: c.choferId ? otrasDeudasChofer(c.choferId).total : 0 };
}
const pct = (a, b) => (b > 0 ? Math.min(100, Math.round(a / b * 100)) : (a > 0 ? 100 : 0));
const barra = (p, color) => '<div style="background:var(--accent-track);border-radius:3px;height:6px;overflow:hidden"><div style="width:' + p + '%;height:100%;background:' + color + '"></div></div>';

// Tarjeta chica para el Panel.
export function tarjetaMetaSemanal() {
  const m = metaSemanal();
  if (!m.esperado && !m.cobrado && !m.esperadoUSD) return '';
  const p = pct(m.cobrado, m.esperado), Q = cuotasDeLaSemana(m);
  return '<div class="card tap" style="margin-bottom:12px" onclick="metaSemanalView()"><div class="row between"><b>Cobranza de la semana</b><span class="small muted">' + p + '%</span></div>' +
    '<div class="small muted" style="margin:2px 0 6px">Cobrado ' + money(m.cobrado) + ' de ' + money(m.esperado) + Q.filas.map(([a, b]) => ' · ' + a[0].toLowerCase() + a.slice(1) + ' ' + b).join('') + (Q.nota ? '. ' + Q.nota : '') + '</div>' +
    barra(p, p >= 90 ? 'var(--ok)' : p >= 50 ? 'var(--warn)' : 'var(--bad)') + '</div>';
}

export function metaSemanalView() {
  const m = metaSemanal();
  const p = pct(m.cobrado, m.esperado), Q = cuotasDeLaSemana(m);
  let acumE = 0, acumC = 0;
  let h = '<h3>Cobranza de la semana</h3><div style="margin-bottom:10px">' + conExplicacion('<span class="small muted">Del lunes ' + m.desde.slice(8, 10) + '/' + m.desde.slice(5, 7) + ' al domingo ' + m.hasta.slice(8, 10) + '/' + m.hasta.slice(5, 7) + '</span>', 'La meta es lo que vence esta semana; lo cobrado incluye pagos atrasados que entren.') + (notaSemanaCruzada(m) ? '<div class="small muted">' + notaSemanaCruzada(m) + '</div>' : '') + '</div>' +
    '<div class="grid" style="margin-bottom:10px"><div class="kpi ' + (p >= 90 ? 'ok' : p >= 50 ? 'warn' : 'bad') + '"><div class="n">' + money(m.cobrado) + '</div><div class="l">Cobrado de ' + money(m.esperado) + ' (' + p + '%)</div></div>' +
    '<div class="kpi"><div class="n">' + money(Math.max(0, m.esperado - m.cobrado)) + '</div><div class="l">Falta para la meta</div></div></div>' +
    (Q.filas.length ? '<div class="card small" style="margin-bottom:10px">' + Q.filas.map(([a, b]) => '<div>' + a + ': ' + b + '</div>').join('') + (Q.nota ? '<div class="muted">' + Q.nota + '</div>' : '') + '</div>' : '') +
    '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums" class="small"><thead><tr><th style="text-align:left;padding:4px">Día</th><th style="text-align:right;padding:4px">Vence</th><th style="text-align:right;padding:4px">Cobrado</th><th style="text-align:right;padding:4px">Acumulado</th></tr></thead><tbody>' +
    m.filas.map(x => { acumE += x.esperado; acumC += x.cobrado;
      return '<tr style="border-top:1px solid var(--line)' + (x.f === iso(today()) ? ';font-weight:600' : '') + '"><td style="padding:4px">' + x.dia + ' ' + x.f.slice(8, 10) + '</td><td style="text-align:right;padding:4px">' + (x.esperado ? money(x.esperado) : '—') + '</td><td style="text-align:right;padding:4px">' + (x.cobrado ? money(x.cobrado) : (x.pasado ? '$ 0' : '')) + '</td>' +
        '<td style="text-align:right;padding:4px;color:' + (!x.pasado ? 'var(--muted)' : acumC >= acumE ? 'var(--ok)' : 'var(--bad)') + '">' + (x.pasado ? money(acumC) + ' / ' + money(acumE) : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
    '<div class="small muted" style="margin-top:8px">Hoy los choferes deben en total ' + money(m.deudaHoy) + ' de alquileres (incluye lo que ya venció esta semana).</div>' +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>';
  openModal(h);
}
