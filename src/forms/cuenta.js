// Cuenta corriente del chofer: todos los cargos y pagos en una sola lista
// (alquiler o cuota semanal, ajustes, seguro, multas, adelantos), con saldo
// por moneda, y plan de pagos para ponerse al día con la deuda en pesos o
// en dólares. Los saldos salen de las mismas cuentas que usa el resto de la
// app (calc, seguroPendiente, multas, adelantos), así siempre coinciden.
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { esc, val, uid, money, moneyUSD, fdate, iso, today, parse } from '../utils.js';
import { isContract, calc, pagosDelContrato, badge, saldosCuenta, estadoPlan, desgloseDepositoChofer } from '../calc.js';
import { textoSaldoDeposito } from '../../supabase/functions/_shared/depositos.js';
import { nombreMetodo } from '../constants.js';
import { medioCobro, separarNota } from '../nota-cobro.js';
import { openModal, toast } from '../modal.js';
import { save } from '../data.js';
import { fichaActual } from '../rutas.js';
import { canVerFinanzas, puedeModificarCobro } from '../roles.js';
import { settings } from '../settings.js';
import { esImputado, pagaSaldoAlquiler, abonoOtras } from '../imputacion-cierre.js';
import { cotizacion, enPesos, textoCotizacion } from '../dolar.js';
import { de } from '../memo.js';
import { mesesDelGasto, segurosACargoDe, textoMeses } from '../gastos-vigentes.js';
import { membrete, pies, proximoNumero } from '../membrete.js';
import { vencimientosAlquiler } from '../../supabase/functions/_shared/tarifas.js';

const metodoLabel = nombreMetodo;
const mon = (m, n) => (m === 'USD' ? moneyUSD(n) : money(n));

export function movimientosCuenta(driverId) {
  const M = [];
  // `detalle` es lo que va en el PDF, que se le manda al chofer: sin la nota. En la pantalla, el medio y la nota salen
  // del cobro (ver detalleEnPantalla) y de acá se usa `resto`: el detalle sin el medio.
  const delCobro = (p, resto) => ({ detalle: [metodoLabel(p.metodo), resto].filter(Boolean).join(' · '), resto: resto || '', pagoId: p.id });
  const autos = de('cars', 'choferId', driverId).filter(c => c.choferId === driverId && isContract(c));
  autos.forEach(c => {
    if (c.tipo === 'financiado' && !c.registrarPagosEnApp) return;
    const moneda = c.tipo === 'financiado' ? 'USD' : 'ARS';
    const kind = c.tipo === 'alquiler' ? 'alquiler' : 'cuota';
    const i = calc(c);
    if (+c.deudaInicial > 0) M.push({ fecha: c.inicio, concepto: 'Deuda inicial', detalle: [c.deudaInicialNota, c.patente].filter(Boolean).join(' · '), cargo: +c.deudaInicial, abono: 0, moneda });
    if (kind === 'alquiler') {
      // Alquiler: cada miércoles vence la semana que pasó, con su tarifa (la primera, proporcional a los días).
      vencimientosAlquiler(c, iso(today())).forEach((v, k) => M.push({ fecha: v.fecha, concepto: 'Alquiler semana ' + (k + 1) + (v.dias !== 7 ? ' (' + v.dias + ' días)' : ''), detalle: c.patente || '', cargo: v.monto, abono: 0, moneda }));
    } else for (let k = 0; k < i.weeks; k++) {
      const f = parse(c.inicio); f.setDate(f.getDate() + 7 * k);
      M.push({ fecha: iso(f), concepto: 'Cuota ' + (k + 1) + (c.cuotas ? ' de ' + c.cuotas : ''), detalle: c.patente || '', cargo: +c.monto || 0, abono: 0, moneda });
    }
    (c.ajustesDeuda || []).forEach(a => {
      const m = +a.monto || 0; if (!m) return;
      M.push({ fecha: a.fecha || c.inicio, concepto: m > 0 ? 'Ajuste / descuento' : 'Ajuste', detalle: a.motivo || '', cargo: m < 0 ? -m : 0, abono: m > 0 ? m : 0, moneda });
    });
    pagosDelContrato(c).forEach(p => {
      M.push({ fecha: p.fecha, concepto: 'Pago', cargo: 0, abono: +p.monto || 0, moneda, ...delCobro(p, c.patente) });
    });
    if (i.adelantoAplicado) M.push({ fecha: iso(today()), concepto: 'Cubierto con semana adelantada', detalle: c.patente || '', cargo: 0, abono: i.adelantoAplicado, moneda });
  });
  segurosACargoDe(driverId).forEach(g => {
    const c = de('cars', 'id', g.carId)[0];
    M.push({ fecha: g.fecha, concepto: 'Seguro', detalle: [c ? c.patente : '', textoMeses(g.mesesDeLaParte || mesesDelGasto(g)), g.generadoAuto ? 'estimado' : 'según recibo'].filter(Boolean).join(' · '), cargo: +g.costo || 0, abono: 0, moneda: 'ARS' });
  });
  de('payments', 'choferId', driverId).filter(p => p.choferId === driverId && p.tipo === 'seguro').forEach(p => {
    M.push({ fecha: p.fecha, concepto: 'Pago de seguro', cargo: 0, abono: +p.monto || 0, moneda: 'ARS', ...delCobro(p) });
  });
  de('multas', 'choferId', driverId).filter(m => m.choferId === driverId && (m.estado === 'pendiente' || m.estado === 'vencida') && !m.descontada && !m.descontadaDeposito).forEach(m => {
    const c = de('cars', 'id', m.carId)[0];
    M.push({ fecha: m.fecha, concepto: 'Multa', detalle: [m.numeroActa ? 'Acta ' + m.numeroActa : '', c ? c.patente : ''].filter(Boolean).join(' · '), cargo: +m.monto || 0, abono: 0, moneda: 'ARS' });
  });
  const d = de('drivers', 'id', driverId)[0];
  // Otras deudas cargadas a mano y lo cobrado como "Otras deudas".
  ((d && d.cargosOtros) || []).forEach(x => M.push({ fecha: x.fecha, concepto: x.concepto || 'Otra deuda', detalle: x.nota || '', cargo: +x.monto || 0, abono: 0, moneda: 'ARS' }));
  de('payments', 'choferId', driverId).filter(p => p.choferId === driverId && p.tipo === 'cargo').forEach(p => M.push({ fecha: p.fecha, concepto: pagaSaldoAlquiler(p) ? 'Pago de alquiler (saldo del contrato cerrado)' : 'Pago de otras deudas', cargo: 0, abono: abonoOtras((d && d.cargosOtros) || [], p), moneda: 'ARS',
    ...delCobro(p, esImputado(p) && p.imputadoACargo.excedente ? 'pagó ' + money(p.monto) + ', ' + money(p.imputadoACargo.excedente) + ' sin imputar' : '') }));
  ((d && d.adelantos) || []).forEach(a => {
    const m = +a.monto || 0; if (!m) return;
    M.push({ fecha: a.fecha, concepto: m > 0 ? 'Adelanto' : 'Devolución de adelanto', detalle: a.motivo || '', cargo: m > 0 ? m : 0, abono: m < 0 ? -m : 0, moneda: 'ARS', pagoId: a.paymentId });
  });
  M.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || (b.cargo - a.cargo));
  const corrido = { ARS: 0, USD: 0 };
  M.forEach(x => { corrido[x.moneda] += x.cargo - x.abono; x.saldo = corrido[x.moneda]; });
  return M;
}

function tarjetaPlan(d) {
  const e = estadoPlan(d); if (!e) return '';
  const p = e.p, m = n => mon(p.moneda, n);
  const pct = p.deudaInicial ? Math.min(100, Math.round(e.pagadoDelPlan / p.deudaInicial * 100)) : 0;
  return '<div class="card"><div class="row between"><b>Plan de pagos</b>' +
    (e.cumplido ? badge('ok', 'Cumplido') : e.alDia ? badge('ok', 'Al día') : badge('bad', 'Atrasado')) + '</div>' +
    '<div class="small muted">' + p.cuotas + ' cuotas semanales de ' + m(p.montoCuota) + ' desde el ' + fdate(p.inicio) + ' (además del ' + (p.moneda === 'USD' ? 'pago de la cuota' : 'alquiler') + '). Termina el ' + fdate(e.fin) + '.</div>' +
    '<div style="background:var(--accent-track);border-radius:3px;height:6px;overflow:hidden;margin:8px 0"><div style="width:' + pct + '%;height:100%;background:var(--ok)"></div></div>' +
    '<div class="row between small"><span class="muted">Deuda al empezar</span><span>' + m(p.deudaInicial) + '</span></div>' +
    '<div class="row between small"><span class="muted">Ya devolvió</span><span>' + m(e.pagadoDelPlan) + ' (' + pct + '%)</span></div>' +
    '<div class="row between small"><span class="muted">Hoy debería deber como máximo</span><span>' + m(e.deberiaQuedar) + '</span></div>' +
    '<div class="row between"><span class="muted">Debe hoy</span><b style="color:' + (e.alDia ? 'var(--ok)' : 'var(--bad)') + '">' + m(e.deudaHoy) + '</b></div>' +
    (!e.alDia ? '<div class="small" style="color:var(--bad)">Está ' + m(e.atraso) + ' atrasado con el plan.</div>' : '') +
    (p.nota ? '<div class="small muted" style="margin-top:4px">' + esc(p.nota) + '</div>' : '') +
    (canVerFinanzas() ? '<div class="row" style="margin-top:8px">' + (e.cumplido ? '<button class="btn sm grow" onclick="cerrarPlanPagos(\'' + d.id + '\')">Cerrar plan cumplido</button>' : '') + '<button class="btn sec sm" onclick="cerrarPlanPagos(\'' + d.id + '\')">' + (e.cumplido ? 'Quitar' : 'Cancelar el plan') + '</button></div>' : '') +
    '</div>';
}

/* ---------- Pantalla ---------- */
const LIMITE = 40;
const linkEditar = (x, driverId) => (driverId && x.pagoId && puedeModificarCobro(de('payments', 'id', x.pagoId)[0])
  ? ' · <a class="tap" style="text-decoration:underline" onclick="editarCobroForm(\'' + esc(x.pagoId) + '\',\'' + esc(driverId) + '\')">Editar</a>' : '');
// Los pagos muestran el medio y la nota por separado, igual que el historial de Cobros.
function detalleEnPantalla(x) {
  const p = x.resto === undefined ? null : de('payments', 'id', x.pagoId)[0];
  if (!p) return x.detalle ? ' · ' + esc(x.detalle) : '';
  const { nota } = separarNota(p.nota);
  return (x.resto ? ' · ' + esc(x.resto) : '') + ' · Medio: ' + esc(medioCobro(p)) + (nota ? ' · Nota: ' + esc(nota) : '');
}
// Una fila de la cuenta corriente. Sin driverId no lleva "Editar" (la ficha del chofer es solo para mirar).
export const filaMovimiento = (x, driverId) =>
  '<div class="row between" style="border-bottom:1px solid var(--line);padding:6px 0;gap:8px"><div class="grow" style="min-width:0"><div class="small">' + esc(x.concepto) + '</div><div class="small muted" style="overflow-wrap:anywhere">' + fdate(x.fecha) + detalleEnPantalla(x) + linkEditar(x, driverId) + '</div></div>' +
  '<div style="text-align:right;white-space:nowrap"><div class="small" style="color:' + (x.cargo ? 'var(--bad)' : 'var(--ok)') + '">' + (x.cargo ? '+' + mon(x.moneda, x.cargo) : '−' + mon(x.moneda, x.abono)) + '</div><div class="small muted">' + (x.saldo < 0 ? 'a favor ' + mon(x.moneda, -x.saldo) : 'saldo ' + mon(x.moneda, x.saldo)) + '</div></div></div>';
// Lo que debe hoy, por concepto, y lo que tiene a favor. La usan la cuenta corriente y la ficha del chofer.
export function tarjetaSaldos(driverId) {
  const s = saldosCuenta(driverId);
  const linea = (l, n, m, color) => n ? '<div class="row between small"><span class="muted">' + l + '</span><span' + (color ? ' style="color:' + color + '"' : '') + '>' + mon(m || 'ARS', n) + '</span></div>' : '';
  return '<div class="card"><div class="row between"><span class="muted">Debe en pesos</span><b style="font-size:18px;color:' + (s.ars > 0 ? 'var(--bad)' : 'var(--ok)') + '">' + money(s.ars) + '</b></div>' +
    linea('Alquiler', s.alquiler) + linea('Seguro', s.seguro) + linea('Multas', s.multas) + linea(s.adelantos >= 0 ? 'Adelantos' : 'Adelantos (a favor)', Math.abs(s.adelantos)) + linea('Otras deudas', s.otras) +
    (s.usd || de('cars', 'choferId', driverId).some(c => c.choferId === driverId && c.tipo === 'financiado' && c.registrarPagosEnApp) ? '<div class="row between" style="margin-top:6px"><span class="muted">Debe en dólares (cuotas)</span><b style="font-size:18px;color:' + (s.usd > 0 ? 'var(--bad)' : 'var(--ok)') + '">' + moneyUSD(s.usd) + '</b></div>' +
      (s.usd > 0 && cotizacion() ? '<div class="row between small muted"><span>En pesos hoy (' + esc(textoCotizacion()) + ')</span><span>' + money(enPesos(s.usd)) + '</span></div>' : '') : '') +
    (s.deposito || s.semanaAdelantada ? '<div style="border-top:1px solid var(--line);margin-top:8px;padding-top:6px">' + (s.deposito < 0 ? '<div class="small" style="color:var(--warn)">Depósito de garantía: ' + textoSaldoDeposito(desgloseDepositoChofer(driverId), money) + '</div>' : linea('Depósito de garantía (a favor)', s.deposito, 'ARS', 'var(--ok)')) + linea('Semana adelantada sin usar (a favor)', s.semanaAdelantada, 'ARS', 'var(--ok)') + '</div>' : '') +
    '</div>';
}
export function cuentaCorrienteView(driverId, todo) {
  const d = de('drivers', 'id', driverId)[0]; if (!d) return;
  const s = saldosCuenta(driverId);
  const M = movimientosCuenta(driverId);
  // Si se estaba editando la ficha, vuelve a la edición; si no, a la vista para mirar.
  const f = fichaActual(), editando = f && f.tipo === 'chofer' && f.id === d.id && f.edicion;
  const volver = editando ? "driverForm('" + d.id + "');setTabChofer('financiacion')" : "fichaChoferView('" + d.id + "')";
  let h = '<h3>Cuenta corriente · ' + esc(d.nombre) + '</h3>' + tarjetaSaldos(driverId);
  h += tarjetaPlan(d);
  if (canVerFinanzas()) h += '<button class="btn sec block" style="margin-bottom:10px" onclick="cargarDeudaForm(\'' + d.id + '\')">+ Cargar deuda (adelanto u otra)</button>';
  if (canVerFinanzas() && !estadoPlan(d) && (s.ars > 0 || s.usd > 0)) h += '<button class="btn sec block" style="margin-bottom:10px" onclick="planPagosForm(\'' + d.id + '\')">+ Armar un plan de pagos</button>';
  h += '<div class="row" style="margin-bottom:10px">' + (canVerFinanzas() ? '<button class="btn sec sm grow" onclick="cuentaCorrientePDF(\'' + d.id + '\')">Descargar PDF</button>' : '') +
    '<button class="btn sec sm grow" onclick="' + volver + '">‹ Volver a la ficha</button></div>';
  const vis = todo ? M.slice().reverse() : M.slice(-LIMITE).reverse();
  h += '<div class="sec-t">Movimientos (del más nuevo al más viejo)</div>' + (vis.length ? vis.map(x => filaMovimiento(x, d.id)).join('')
    : '<div class="card empty">Sin movimientos todavía.</div>');
  if (!todo && M.length > LIMITE) h += '<button class="btn sec block" style="margin-top:10px" onclick="cuentaCorrienteView(\'' + d.id + '\',true)">Ver los ' + M.length + ' movimientos</button>';
  h += '<div class="small muted" style="margin-top:10px">+ es lo que se le cobra, − lo que pagó. El saldo corre por separado en pesos y en dólares.</div>';
  openModal(h);
}

let planDriverId = '';
export function planPagosForm(driverId) {
  const d = de('drivers', 'id', driverId)[0]; if (!d) return;
  planDriverId = driverId;
  const s = saldosCuenta(driverId);
  const moneda = s.ars > 0 || !s.usd ? 'ARS' : 'USD';
  const h = '<h3>Plan de pagos · ' + esc(d.nombre) + '</h3>' +
    explicacion('Repartí la deuda en cuotas semanales que paga además de lo de siempre. La app sigue si va al día con el plan.') +
    '<label class="f"><span>Deuda a refinanciar</span><select id="pp_moneda" onchange="planPagosRecalcular()"><option value="ARS"' + (moneda === 'ARS' ? ' selected' : '') + '>En pesos: ' + money(s.ars) + '</option>' + (s.usd ? '<option value="USD"' + (moneda === 'USD' ? ' selected' : '') + '>Cuotas en dólares: ' + moneyUSD(s.usd) + '</option>' : '') + '</select></label>' +
    '<div class="two"><label class="f"><span>Monto total</span><input id="pp_total" inputmode="decimal" value="' + (moneda === 'USD' ? s.usd : s.ars) + '" oninput="planPagosRecalcular(true)"></label>' +
    '<label class="f"><span>Cantidad de semanas</span><input id="pp_cuotas" inputmode="numeric" value="4" oninput="planPagosRecalcular(true)"></label></div>' +
    '<div class="two"><label class="f"><span>Cuota semanal</span><input id="pp_cuota" inputmode="decimal"></label>' +
    '<label class="f"><span>Empieza</span><input id="pp_inicio" type="date" value="' + iso(today()) + '"></label></div>' +
    '<label class="f"><span>Nota <small>opcional</small></span><input id="pp_nota" placeholder="ej: acordado por WhatsApp"></label>' +
    '<div class="row"><button class="btn grow" onclick="guardarPlanPagos(\'' + d.id + '\')">Guardar plan</button><button class="btn sec" onclick="cuentaCorrienteView(\'' + d.id + '\')">Cancelar</button></div>';
  openModal(h);
  planPagosRecalcular();
}
export function planPagosRecalcular(soloCuota) {
  const s = saldosCuenta(planDriverId);
  const moneda = val('pp_moneda');
  if (!soloCuota) document.getElementById('pp_total').value = moneda === 'USD' ? s.usd : s.ars;
  const total = +val('pp_total') || 0, n = Math.max(1, Math.round(+val('pp_cuotas') || 1));
  document.getElementById('pp_cuota').value = Math.ceil(total / n * 100) / 100;
}
export async function guardarPlanPagos(driverId) {
  const d = de('drivers', 'id', driverId)[0]; if (!d) return;
  const total = +val('pp_total'), cuotas = Math.round(+val('pp_cuotas')), montoCuota = +val('pp_cuota');
  if (!total || total <= 0) { toast('Poné el monto total'); return; }
  if (!cuotas || cuotas < 1) { toast('Poné la cantidad de semanas'); return; }
  if (!montoCuota || montoCuota <= 0) { toast('Poné la cuota semanal'); return; }
  if (montoCuota * cuotas < total - 0.5) { toast('Con esa cuota no llega a cubrir el total'); return; }
  const planPagos = { id: uid(), activo: true, moneda: val('pp_moneda'), deudaInicial: total, cuotas, montoCuota, inicio: val('pp_inicio') || iso(today()), nota: val('pp_nota').trim(), creado: iso(today()) };
  const historialPlanes = (d.historialPlanes || []).concat(d.planPagos ? [d.planPagos] : []);
  if (!(await save('drivers', Object.assign({}, d, { planPagos, historialPlanes })))) return;
  toast('Plan de pagos guardado');
  cuentaCorrienteView(driverId);
}
export async function cerrarPlanPagos(driverId) {
  const d = de('drivers', 'id', driverId)[0]; if (!d || !d.planPagos) return;
  const e = estadoPlan(d);
  const cerrado = Object.assign({}, d.planPagos, { activo: false, cerrado: iso(today()), resultado: e && e.cumplido ? 'cumplido' : 'cancelado' });
  if (!(await save('drivers', Object.assign({}, d, { planPagos: null, historialPlanes: (d.historialPlanes || []).concat([cerrado]) })))) return;
  toast(cerrado.resultado === 'cumplido' ? 'Plan cerrado como cumplido' : 'Plan cancelado');
  cuentaCorrienteView(driverId);
}

export async function cuentaCorrientePDF(driverId) {
  try {
    const d = de('drivers', 'id', driverId)[0]; if (!d) return;
    const s = saldosCuenta(driverId);
    const M = movimientosCuenta(driverId);
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const mg = 15, w = 180;
    const numero = proximoNumero('cuenta');
    let y = membrete(doc, { titulo: 'Cuenta corriente', numero });
    const salto = () => { if (y > 275) { doc.addPage(); y = 20; } };
    doc.setFontSize(12); doc.text('Cuenta corriente — ' + d.nombre, mg, y); y += 6;
    doc.setFontSize(9); doc.setTextColor(120); doc.text('Al ' + fdate(iso(today())), mg, y); doc.setTextColor(0); y += 9;
    doc.setFontSize(11);
    doc.text('Debe en pesos: ' + money(s.ars), mg, y); y += 6;
    doc.setFontSize(9);
    [['Alquiler', s.alquiler], ['Seguro', s.seguro], ['Multas', s.multas], ['Adelantos', s.adelantos]].forEach(([l, n]) => { if (n) { doc.text('   ' + l + ': ' + money(n), mg, y); y += 5; } });
    doc.setFontSize(11);
    if (s.usd) { doc.text('Debe en dólares (cuotas): ' + moneyUSD(s.usd), mg, y); y += 6; }
    doc.setFontSize(9);
    if (s.deposito > 0) { doc.text('Depósito de garantía a favor: ' + money(s.deposito), mg, y); y += 5; }
    const e = estadoPlan(d);
    if (e) { y += 2; doc.text('Plan de pagos: ' + e.p.cuotas + ' cuotas semanales de ' + mon(e.p.moneda, e.p.montoCuota) + ' desde el ' + fdate(e.p.inicio) + ' — ' + (e.cumplido ? 'cumplido' : e.alDia ? 'al día' : 'atrasado ' + mon(e.p.moneda, e.atraso)), mg, y); y += 6; }
    y += 4;
    doc.text('Fecha', mg, y); doc.text('Concepto', mg + 22, y); doc.text('Cargo', mg + 115, y); doc.text('Pago', mg + 140, y); doc.text('Saldo', mg + 162, y); y += 3;
    doc.setDrawColor(200); doc.line(mg, y, mg + w, y); y += 5;
    M.forEach(x => {
      salto();
      doc.text(fdate(x.fecha), mg, y);
      doc.text(doc.splitTextToSize(x.concepto + (x.detalle ? ' · ' + x.detalle : ''), 90)[0], mg + 22, y);
      if (x.cargo) doc.text(mon(x.moneda, x.cargo), mg + 115, y);
      if (x.abono) doc.text(mon(x.moneda, x.abono), mg + 140, y);
      doc.text(mon(x.moneda, x.saldo), mg + 162, y);
      y += 5;
    });
    y += 4; salto();
    doc.setFontSize(8); doc.setTextColor(140); doc.text('Generado por ' + (settings.companyName || 'LD Rental'), mg, y);
    pies(doc, numero);
    doc.save('cuenta-corriente-' + d.nombre.replace(/\s+/g, '-').toLowerCase() + '-' + iso(today()) + '.pdf');
  } catch (e) {
    toast('No se pudo generar el PDF: ' + ((e && e.message) || 'error'));
  }
}
