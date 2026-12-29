// Meta de cobranza semanal: lo que vence esta semana (lunes a domingo) contra lo cobrado,
// día por día. Los alquileres van en pesos y las cuotas de financiados en dólares, por separado.
import { S } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { esc, iso, today, money, moneyUSD } from '../utils.js';
import { openModal } from '../modal.js';
import { canVerFinanzas } from '../roles.js';
import { isContract, calc, driverName } from '../calc.js';
import { esMensual, montoMensual, registraPagosEnApp } from '../financiados.js';
import { cobroEnFecha } from './agenda.js';
import { vencimientosAlquiler } from '../../supabase/functions/_shared/tarifas.js';
import { deudaAlquiler } from '../../supabase/functions/_shared/cierre-contrato.js';
import { pagosDelContrato } from '../../supabase/functions/_shared/cobros-contrato.js';

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
export function diasDeLaSemana(base = today()) {
  const d = new Date(base); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow);
  return Array.from({ length: 7 }, (_, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return iso(x); });
}
// Alquiler: vence los miércoles con la tarifa de ese día (la primera semana, proporcional). Misma cuenta que la deuda.
const vencimientoAlquilerEn = (c, f) => { const v = vencimientosAlquiler(c, f); return v.length && v[v.length - 1].fecha === f ? v[v.length - 1].monto : 0; };
export function metaSemanal(base) {
  const dias = diasDeLaSemana(base), hoy = iso(today());
  const autos = S.cars.filter(c => !c.vendido && isContract(c));
  const filas = dias.map((f, i) => {
    let esperado = 0, esperadoUSD = 0;
    autos.forEach(c => {
      if (c.tipo === 'alquiler') { esperado += vencimientoAlquilerEn(c, f); return; }
      if (!cobroEnFecha(c, f)) return; if (c.tipo === 'financiado') esperadoUSD += esMensual(c) ? montoMensual(c) : +c.monto || 0; else esperado += +c.monto || 0;
    });
    const P = S.payments.filter(p => p.fecha === f), alquileres = P.filter(p => p.tipo === 'alquiler'), cuotas = P.filter(p => p.tipo === 'cuota');
    return { f, dia: DIAS[i], esperado, esperadoUSD, alquileres, cuotas, cobrado: alquileres.reduce((s, p) => s + (+p.monto || 0), 0), cobradoUSD: cuotas.reduce((s, p) => s + (+p.monto || 0), 0), pasado: f <= hoy };
  });
  const sum = k => filas.reduce((s, x) => s + x[k], 0);
  // Lo que ya se debía antes de esta semana (sin contar lo que vence en la semana).
  const atrasado = autos.filter(c => c.tipo !== 'financiado').reduce((s, c) => s + (calc(c).debt || 0), 0);
  return { filas, esperado: sum('esperado'), cobrado: sum('cobrado'), esperadoUSD: sum('esperadoUSD'), cobradoUSD: sum('cobradoUSD'), deudaHoy: atrasado, desde: dias[0], hasta: dias[6] };
}
const pct = (a, b) => (b > 0 ? Math.min(100, Math.round(a / b * 100)) : (a > 0 ? 100 : 0));

/* ---------- Lo que falta cobrar esta semana ----------
   Chofer por chofer: lo que le toca pagar esta semana (lunes a domingo) menos lo que pagó en la semana. Los alquileres
   vencen los miércoles con la tarifa de ese día, igual que en "Quién debe"; si venía adelantado, nunca falta más de lo
   que debería al domingo. Lo que pagó de más cuenta como "de deudas anteriores", no tapa lo que le falta a otro.
   Los alquileres en pesos y las cuotas en dólares van por separado. Las cuotas que se cobran fuera de la app no cuentan. */
export function porCobrarSemana(base) {
  const dias = diasDeLaSemana(base), hoy = iso(today());
  const filas = [];
  S.cars.filter(c => !c.vendido && isContract(c) && c.choferId).forEach(c => {
    const usd = c.tipo === 'financiado';
    if (usd && !registraPagosEnApp(c)) return;
    let vence, esperado;
    if (usd) { vence = dias.filter(f => cobroEnFecha(c, f)); esperado = (esMensual(c) ? montoMensual(c) : +c.monto || 0) * vence.length; }
    else { const v = vencimientosAlquiler(c, dias[6]).filter(x => x.fecha >= dias[0]); vence = v.map(x => x.fecha); esperado = v.reduce((s, x) => s + x.monto, 0); }
    if (!vence.length || !esperado) return;
    const pagos = pagosDelContrato(c, S.payments);
    const pagado = pagos.filter(p => p.fecha >= dias[0] && p.fecha <= dias[6]).reduce((s, p) => s + (+p.monto || 0), 0);
    let falta = Math.max(0, esperado - pagado);
    if (!usd) falta = Math.min(falta, deudaAlquiler(c, pagos, dias[6]).debt);
    const dia = vence[0];
    filas.push({ c, choferId: c.choferId, nombre: driverName(c.choferId) || 'Sin nombre', usd, dia, esperado, pagado, falta, extra: Math.max(0, pagado - esperado),
      estado: !falta ? 'pagado' : dia < hoy ? 'vencido' : dia === hoy ? 'hoy' : 'proximo' });
  });
  const total = usd => { const L = filas.filter(x => x.usd === usd); const s = k => L.reduce((a, x) => a + x[k], 0); return { esperado: s('esperado'), falta: s('falta'), extra: s('extra'), pagado: s('esperado') - s('falta'), n: L.length, faltan: L.filter(x => x.falta).length }; };
  const orden = { vencido: 0, hoy: 1, proximo: 2, pagado: 3 };
  filas.sort((a, b) => orden[a.estado] - orden[b.estado] || a.dia.localeCompare(b.dia) || b.falta - a.falta);
  return { filas, ars: total(false), usd: total(true), desde: dias[0], hasta: dias[6] };
}
const DIA_LARGO = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const diaDeCobro = f => { const hoy = iso(today()); if (f === hoy) return 'hoy'; const d = new Date(f + 'T12:00:00'); return (f < hoy ? 'venció el ' : 'le toca el ') + DIA_LARGO[d.getDay()]; };
// Un renglón de "faltan pagar": quién, qué auto, cuándo le toca y cuánto le falta. Tocarlo abre el cobro de ese auto.
export function filaPorCobrar(x) {
  const color = x.estado === 'vencido' ? 'var(--bad)' : x.estado === 'hoy' ? 'var(--warn)' : 'var(--muted)';
  return '<div class="por-cobrar tap" onclick="event.stopPropagation();payForm(\'' + x.c.id + '\')"><div class="pc-q"><b>' + esc(x.nombre) + '</b> <span class="small muted">' + esc(x.c.patente || '') + '</span>' +
    '<div class="small" style="color:' + color + '">' + diaDeCobro(x.dia) + (x.pagado ? ' · pagó ' + (x.usd ? moneyUSD(x.pagado) : money(x.pagado)) : '') + '</div></div>' +
    '<b class="pc-m">' + (x.usd ? moneyUSD(x.falta) : money(x.falta)) + '</b></div>';
}
const barra = (p, color) => '<div style="background:var(--accent-track);border-radius:3px;height:6px;overflow:hidden"><div style="width:' + p + '%;height:100%;background:' + color + '"></div></div>';

// Tarjeta chica para el Panel.
export function tarjetaMetaSemanal() {
  const m = metaSemanal();
  if (!m.esperado && !m.cobrado && !m.esperadoUSD) return '';
  const p = pct(m.cobrado, m.esperado);
  return '<div class="card tap" style="margin-bottom:12px" onclick="metaSemanalView()"><div class="row between"><b>Cobranza de la semana</b><span class="small muted">' + p + '%</span></div>' +
    '<div class="small muted" style="margin:2px 0 6px">Cobrado ' + money(m.cobrado) + ' de ' + money(m.esperado) + (m.esperadoUSD ? ' · cuotas ' + moneyUSD(m.cobradoUSD) + ' de ' + moneyUSD(m.esperadoUSD) : '') + '</div>' +
    barra(p, p >= 90 ? 'var(--ok)' : p >= 50 ? 'var(--warn)' : 'var(--bad)') + '</div>';
}

export function metaSemanalView() {
  const m = metaSemanal(), pc = porCobrarSemana();
  let acumE = 0, acumC = 0;
  const faltan = pc.filas.filter(x => x.falta), pagaron = pc.filas.filter(x => !x.falta);
  const pcArs = pct(pc.ars.pagado, pc.ars.esperado);
  let h = '<h3>Cobranza de la semana</h3>' +
    '<div class="card" style="margin-bottom:10px"><div class="row between" style="flex-wrap:wrap;gap:0 10px"><span class="small muted">Falta cobrar esta semana</span><span class="small muted">' + pcArs + '% cobrado</span></div>' +
    '<div style="font-size:28px;font-weight:600;margin:4px 0 8px;color:' + (pc.ars.falta ? 'var(--ink)' : 'var(--ok)') + '">' + (pc.ars.falta || !pc.ars.esperado ? money(pc.ars.falta) : '✓ Todo cobrado') + '</div>' +
    '<div class="progreso"><i style="width:' + pcArs + '%"></i></div>' +
    '<div class="small muted" style="margin-top:6px">Pagaron ' + money(pc.ars.pagado) + ' de ' + money(pc.ars.esperado) + (pc.ars.extra ? '. Además entraron ' + money(pc.ars.extra) + ' de deudas anteriores' : '') + '.</div>' +
    (pc.usd.esperado ? '<div class="small muted">Cuotas: falta ' + moneyUSD(pc.usd.falta) + ' de ' + moneyUSD(pc.usd.esperado) + '.</div>' : '') + '</div>' +
    (faltan.length ? '<div class="sec-t">Faltan pagar (' + faltan.length + ')</div><div class="card lista-por-cobrar">' + faltan.map(filaPorCobrar).join('') + '</div><div class="small muted" style="margin:-4px 0 10px">Tocá un chofer para registrar el cobro.</div>' : '') +
    (pagaron.length ? '<details class="card" style="margin-bottom:10px"><summary class="small" style="cursor:pointer">Ya pagaron (' + pagaron.length + ')</summary>' + pagaron.map(x => '<div class="row between small" style="padding:4px 0;gap:8px"><span>' + esc(x.nombre) + ' <span class="muted">' + esc(x.c.patente || '') + '</span></span><span style="color:var(--ok);white-space:nowrap">✓ ' + (x.pagado >= x.esperado ? (x.usd ? moneyUSD(x.pagado) : money(x.pagado)) : 'venía adelantado') + '</span></div>').join('') + '</details>' : '') +
    '<div class="sec-t">Día por día</div><div style="margin-bottom:10px">' + conExplicacion('<span class="small muted">Del lunes ' + m.desde.slice(8, 10) + '/' + m.desde.slice(5, 7) + ' al domingo ' + m.hasta.slice(8, 10) + '/' + m.hasta.slice(5, 7) + '</span>', 'Lo que vence cada día y lo cobrado en el día (incluye pagos atrasados que entren). Arriba, lo que falta se cuenta chofer por chofer: lo que le toca esta semana menos lo que pagó en la semana.') + '</div>' +
    '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums" class="small"><thead><tr><th style="text-align:left;padding:4px">Día</th><th style="text-align:right;padding:4px">Vence</th><th style="text-align:right;padding:4px">Cobrado</th><th style="text-align:right;padding:4px">Acumulado</th></tr></thead><tbody>' +
    m.filas.map(x => { acumE += x.esperado; acumC += x.cobrado;
      return '<tr style="border-top:1px solid var(--line)' + (x.f === iso(today()) ? ';font-weight:600' : '') + '"><td style="padding:4px">' + x.dia + ' ' + x.f.slice(8, 10) + '</td><td style="text-align:right;padding:4px">' + (x.esperado ? money(x.esperado) : '—') + '</td><td style="text-align:right;padding:4px">' + (x.cobrado ? money(x.cobrado) : (x.pasado ? '$ 0' : '')) + '</td>' +
        '<td style="text-align:right;padding:4px;color:' + (!x.pasado ? 'var(--muted)' : acumC >= acumE ? 'var(--ok)' : 'var(--bad)') + '">' + (x.pasado ? money(acumC) + ' / ' + money(acumE) : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
    '<div class="small muted" style="margin-top:8px">Hoy los choferes deben en total ' + money(m.deudaHoy) + ' de alquileres (incluye lo que ya venció esta semana).</div>' +
    (canVerFinanzas() && (m.cobrado || m.cobradoUSD) ? '<button class="btn sec block" style="margin-top:10px" onclick="verDetalleTotal(\'semana\',\'\')">Ver los cobros de la semana</button>' : '') +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>';
  openModal(h);
}
