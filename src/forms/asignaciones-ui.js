// Pantallas de asignaciones: historial de choferes por auto (cada tramo con fechas, tarifas, cobros y
// saldo final), "Cerrar y asignar otro" y los autos que tuvo cada chofer.
import { S } from '../state.js';
import { val, uid, iso, today, esc, fdate, money } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { driverName, badge } from '../calc.js';
import { asignacionesDeAuto, asignacionesDeChofer, pagosDeAsignacion, saldoFinalSalida, autoConCambioDeChofer, asignacionActiva } from '../asignaciones.js';
import { CONCEPTO_SALDO } from '../imputacion-cierre.js';
import { OPCION_NUEVO_CHOFER } from './chofer-rapido.js';
import { avisoAlquilerBajo } from './corregir-montos.js';
import { htmlDepositoTramo } from './depositos-contrato-ui.js';
import { estadoDepositoTramo, textoEstadoDeposito } from '../depositos-contrato.js';

const filaSaldo = (l, v, cls) => '<div class="row between small" style="padding:2px 0"><span class="muted">' + l + '</span><b' + (cls ? ' style="color:var(--' + cls + ')"' : '') + '>' + v + '</b></div>';
const txtTarifas = L => (L || []).map(t => money(t.monto) + (L.length > 1 ? ' desde ' + fdate(t.desde) : '')).join(' → ');

export function saldoFinalHtml(s) {
  if (!s) return '';
  return (s.alquiler ? filaSaldo('Alquiler adeudado (por tramos)', money(s.alquiler), 'bad') : '') +
    (s.multas ? filaSaldo('Multas pendientes', money(s.multas), 'bad') : '') +
    (s.adelantos ? filaSaldo('Adelantos sin devolver', money(s.adelantos), 'bad') : '') +
    (s.seguro ? filaSaldo('Seguro pendiente', money(s.seguro), 'bad') : '') +
    (s.otras ? filaSaldo('Cuotas / otras deudas', money(s.otras), 'bad') : '') +
    (s.deposito ? filaSaldo('Depósito a favor', money(s.deposito), 'ok') : '') +
    (s.avisoDeposito ? '<div class="small" style="color:var(--warn);padding:2px 0">' + s.avisoDeposito + '</div>' : '') +
    (s.semanaAdelantada ? filaSaldo('Semana adelantada sin usar', money(s.semanaAdelantada), 'ok') : '') +
    '<div class="row between" style="padding-top:6px;margin-top:4px;border-top:1px solid var(--line)"><b>' + (s.neto > 0 ? 'Saldo a cobrar' : s.neto < 0 ? 'Saldo a devolver' : 'Saldo') + '</b><b style="color:var(--' + (s.neto > 0 ? 'bad' : 'ok') + ')">' + money(Math.abs(s.neto)) + '</b></div>';
}

// "Historial de choferes" en la ficha del auto.
export function historialChoferesHtml(c) {
  const L = asignacionesDeAuto(c).slice().reverse();
  if (!L.length) return '';
  return '<div class="sec-t">Historial de choferes</div>' + L.map(a => {
    const P = pagosDeAsignacion(a);
    const cobrado = P.reduce((x, p) => x + (+p.monto || 0), 0);
    return '<details class="card" style="margin-bottom:8px"' + (a.estado === 'activa' ? ' open' : '') + '><summary class="row between" style="cursor:pointer;gap:8px;flex-wrap:wrap"><span><b>' + esc(driverName(a.choferId) || 'Chofer eliminado') + '</b> ' + badge(a.estado === 'activa' ? 'ok' : 'mute', a.estado === 'activa' ? 'Activa' : 'Cerrada') + '</span><span class="small muted">' + (a.desde ? fdate(a.desde) : '¿?') + ' – ' + (a.hasta ? fdate(a.hasta) : 'actual') + '</span>' + (a.estado !== 'activa' && a.tarifas.length > 1 ? '<span class="small muted" style="flex-basis:100%">' + txtTarifas(a.tarifas) + '</span>' : '') + '</summary>' +
      '<div style="margin-top:8px">' +
      (a.tarifas.length && (a.estado === 'activa' || a.tarifas.length === 1) ? filaSaldo('Tarifa semanal', txtTarifas(a.tarifas)) : '') +
      (c.tipo !== 'financiado' ? htmlDepositoTramo(c, a) : '') +
      (a.semanaAdelantada ? filaSaldo('Semana adelantada al entrar', money(a.semanaAdelantada)) : '') +
      filaSaldo('Cobros', P.length ? P.length + ' · ' + money(cobrado) : 'ninguno') +
      (a.notas ? '<div class="small muted" style="margin-top:4px">' + esc(a.notas) + '</div>' : '') +
      (a.saldoFinal ? '<div class="small muted" style="margin:8px 0 2px">Saldo final al cerrar (' + fdate(a.saldoFinal.fecha) + ')</div>' + saldoFinalHtml(a.saldoFinal) : '') +
      '</div></details>';
  }).join('');
}

// "Autos que tuvo" en la ficha del chofer.
export function autosQueTuvoHtml(driverId) {
  const L = asignacionesDeChofer(driverId);
  if (!L.length) return '<div class="small muted" style="margin-bottom:20px">Sin autos asignados todavía.</div>';
  return L.map(a => {
    const c = S.cars.find(x => x.id === a.carId);
    const dep = c && c.tipo !== 'financiado' ? estadoDepositoTramo(a) : null;
    const depTxt = !dep ? '' : dep.cerrado ? (dep.movimientos.length ? ' · depósito: ' + textoEstadoDeposito(dep, money) : '') : dep.acordado || dep.pagado ? ' · depósito pagado ' + money(dep.pagado) + (dep.acordado ? ' de ' + money(dep.acordado) : '') : '';
    return '<div class="row between small tap" style="padding:4px 0" onclick="carForm(\'' + a.carId + '\')"><span>' + esc(a.patente || 'Auto eliminado') + ' ' + (a.estado === 'activa' ? badge('ok', 'Actual') : '') + (a.tarifas.length ? ' <span class="muted">' + txtTarifas(a.tarifas) + '</span>' : '') + (depTxt ? '<span class="muted">' + depTxt + '</span>' : '') + '</span><span class="muted">' + (a.desde ? fdate(a.desde) : '¿?') + ' – ' + (a.hasta ? fdate(a.hasta) : 'actual') + '</span></div>';
  }).join('');
}

/* ---------- Cerrar y asignar otro ---------- */
export function cerrarYAsignarForm(carId) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  if (c.tipo !== 'alquiler' || !c.choferId) { toast('Esta acción es para autos alquilados con chofer. Para asignar uno nuevo usá "Asignar chofer".', 'error'); return; }
  const s = saldoFinalSalida(c);
  const choferes = S.drivers.filter(d => d.id !== c.choferId && !d.inactivo && !d.prospecto).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  const hoy = iso(today());
  openModal('<h3>Cerrar y asignar otro — ' + esc(c.patente) + '</h3>' +
    '<div class="small muted" style="margin-bottom:10px">Se cierra la asignación de ' + esc(driverName(c.choferId)) + ' y se abre la del chofer nuevo. El historial no se pierde.</div>' +
    '<div class="sec-t" style="margin-top:0">Saldo final de ' + esc(driverName(c.choferId)) + '</div><div class="card" style="margin-bottom:10px">' + saldoFinalHtml(s) + '</div>' +
    (s.alquiler > 0 ? '<label class="chk"><input type="checkbox" id="cya_pasar" checked><span>Pasar el alquiler adeudado (' + money(s.alquiler) + ') a "Cuotas / otras deudas" del chofer, para que no se pierda al cerrar el contrato</span></label>' : '') +
    '<label class="f"><span>Fecha de fin de ' + esc(driverName(c.choferId)) + '</span><input id="cya_fin" type="date" value="' + hoy + '"></label>' +
    '<div class="sec-t">Chofer nuevo</div>' +
    '<label class="f"><span>Chofer</span><select id="cya_chofer" data-prev="" onchange="if(nuevoChoferDesde(this))return;this.dataset.prev=this.value"><option value="">Sin chofer (queda Disponible)</option>' + OPCION_NUEVO_CHOFER + choferes.map(d => '<option value="' + d.id + '">' + esc(d.nombre) + '</option>').join('') + '</select></label>' +
    '<div class="two"><label class="f"><span>Inicio</span><input id="cya_inicio" type="date" value="' + hoy + '"></label>' +
    '<label class="f"><span>Tarifa semanal ($)</span><input id="cya_tarifa" inputmode="decimal" value="' + esc(c.monto || c.valorSemanal || '') + '"></label></div>' +
    '<div class="two"><label class="f"><span>Depósito acordado <small>opcional</small></span><input id="cya_deposito_acordado" inputmode="decimal" placeholder="0"></label>' +
    '<label class="f"><span>Depósito ya cobrado <small>opcional</small></span><input id="cya_deposito" inputmode="decimal" placeholder="0"></label></div>' +
    '<label class="f"><span>Semana adelantada <small>opcional</small></span><input id="cya_semana" inputmode="decimal" placeholder="0"></label>' +
    '<div class="small muted" style="margin:-4px 0 12px">El depósito acordado queda en el contrato. Solo "ya cobrado" registra un movimiento de depósito. La semana adelantada, si la cargás, se registra como cobrada al chofer nuevo con la fecha de inicio.</div>' +
    '<label class="f"><span>Observaciones <small>opcional</small></span><input id="cya_notas"></label>' +
    '<div class="row"><button class="btn grow" onclick="confirmarCerrarYAsignar(\'' + c.id + '\')">Confirmar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
const num = id => +String(val(id) || '').replace(/\./g, '').replace(',', '.') || 0;
export async function confirmarCerrarYAsignar(carId) {
  const c = de('cars', 'id', carId)[0]; if (!c || !c.choferId) return;
  const nuevoId = val('cya_chofer') === '__nuevo' ? '' : val('cya_chofer');
  const fechaFin = val('cya_fin') || iso(today());
  const fechaInicio = val('cya_inicio') || fechaFin;
  const tarifa = num('cya_tarifa'), depositoAcordado = num('cya_deposito_acordado'), deposito = num('cya_deposito'), semana = num('cya_semana');
  if (fechaFin < (c.inicio || '')) { toast('La fecha de fin no puede ser anterior al inicio del contrato (' + fdate(c.inicio) + ')', 'error'); return; }
  if (nuevoId) {
    if (!tarifa) { toast('Poné la tarifa semanal del chofer nuevo', 'error'); return; }
    if (fechaInicio < fechaFin) { toast('El chofer nuevo no puede empezar antes de que termine el anterior', 'error'); return; }
    const bajo = avisoAlquilerBajo('alquiler', tarifa); if (bajo) { toast(bajo, 'error'); return; }
    const otro = S.cars.find(x => x.choferId === nuevoId && !x.vendido && x.id !== c.id);
    if (otro) { toast(driverName(nuevoId) + ' ya tiene asignado ' + (otro.patente || 'otro auto') + '. Cerrá esa asignación primero.', 'error'); return; }
  }
  const saliente = c.choferId;
  const saldo = saldoFinalSalida(c);
  // 1) El alquiler adeudado pasa a "otras deudas" del chofer que se va (si se eligió), así no se pierde.
  const pasar = document.getElementById('cya_pasar');
  if (pasar && pasar.checked && saldo.alquiler > 0) {
    const d = de('drivers', 'id', saliente)[0];
    // El cargo guarda de qué tramo es y qué cobros ya estaban descontados: así un pago que entre después se
    // puede imputar a este saldo, y uno de antes no se descuenta dos veces.
    const cargo = {
      id: uid(), fecha: fechaFin, monto: saldo.alquiler, concepto: CONCEPTO_SALDO, nota: 'Al cerrar ' + (c.patente || 'el auto') + ' (contrato desde ' + fdate(c.inicio) + ')',
      carId: c.id, asignacionId: (asignacionActiva(c) || {}).id || '',
      pagosIncluidos: de('payments', 'carId', c.id).filter(p => p.carId === c.id && p.choferId === saliente && p.tipo === 'alquiler').map(p => p.id),
    };
    if (d && !(await save('drivers', Object.assign({}, d, { cargosOtros: (d.cargosOtros || []).concat([cargo]) })))) return;
    saldo.alquilerPasadoAOtras = true; saldo.cargoId = cargo.id;
  }
  // 2) Se cierra el tramo y se abre el nuevo en el mismo auto.
  const idTramoNuevo = uid();
  const o = autoConCambioDeChofer(c, { nuevoId, fechaFin, fechaInicio, tarifa, depositoAcordado, semanaAdelantada: semana, notas: val('cya_notas'), saldo, idTramoNuevo });
  if (!(await save('cars', o))) return;
  // 3) Solo el depósito ya cobrado genera un movimiento, atado al auto y al tramo nuevo.
  if (nuevoId && deposito > 0) await save('depositos', { id: uid(), driverId: nuevoId, carId: c.id, asignacionId: idTramoNuevo, fecha: fechaInicio, monto: deposito, tipo: 'garantia', nota: 'Al asignar ' + (c.patente || '') });
  if (nuevoId && semana > 0) await save('depositos', { id: uid(), driverId: nuevoId, carId: c.id, asignacionId: idTramoNuevo, fecha: fechaInicio, monto: semana, tipo: 'semana_adelantada', nota: 'Al asignar ' + (c.patente || '') });
  toast('Asignación de ' + driverName(saliente) + ' cerrada' + (nuevoId ? ' y abierta la de ' + driverName(nuevoId) : '; el auto quedó Disponible'), 'ok');
  window.carForm(carId);
}
