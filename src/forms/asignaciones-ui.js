// Pantallas de asignaciones: historial de choferes por auto (cada tramo con fechas, tarifas, cobros y
// saldo final), "Finalizar contrato y asignar otro" y los autos que tuvo cada chofer.
import { S } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { val, uid, iso, today, esc, fdate, money } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { driverName, badge } from '../calc.js';
import { asignacionesDeAuto, asignacionesDeChofer, pagosDeAsignacion, saldoFinalSalida, idAsignacionActiva } from '../asignaciones.js';
import { cerrarYGuardar, textoSaldoPasado, unaALaVez } from '../cierre.js';
import { abrirContratoAlquiler, errorInicioNuevo } from '../../supabase/functions/_shared/cierre-contrato.js';
import { OPCION_NUEVO_CHOFER } from './chofer-rapido.js';
import { avisoAlquilerBajo } from './corregir-montos.js';
import { cajaLicencia } from './aviso-licencia.js';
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
    (s.alquilerNoPasado ? '<div class="small" style="color:var(--warn);padding:2px 0">El alquiler adeudado no se pasó a las deudas del chofer: ' + esc(s.alquilerNoPasado.motivo) + ' (' + fdate(s.alquilerNoPasado.fecha) + (s.alquilerNoPasado.usuario ? ', ' + esc(s.alquilerNoPasado.usuario) : '') + ')</div>' : '') +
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

/* ---------- Finalizar contrato y asignar otro ---------- */
export function cerrarYAsignarForm(carId) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  if (c.tipo !== 'alquiler' || !c.choferId) { toast('Esta acción es para autos alquilados con chofer. Para asignar uno nuevo usá "Asignar chofer".', 'error'); return; }
  sinTerminar = null;
  const s = saldoFinalSalida(c);
  const choferes = S.drivers.filter(d => d.id !== c.choferId && !d.inactivo && !d.prospecto).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  const hoy = iso(today());
  openModal('<h3>Finalizar contrato y asignar otro — ' + esc(c.patente) + '</h3>' +
    '<div class="small muted" style="margin-bottom:10px">Se cierra la asignación de ' + esc(driverName(c.choferId)) + ' y se abre la del chofer nuevo. El historial no se pierde.</div>' +
    '<div class="sec-t" style="margin-top:0">Saldo final de ' + esc(driverName(c.choferId)) + '</div><div class="card" style="margin-bottom:10px">' + saldoFinalHtml(s) + '</div>' +
    (s.alquiler > 0 ? '<label class="chk"><input type="checkbox" id="cya_pasar" checked><span>Pasar el alquiler adeudado (' + money(s.alquiler) + ') a "Cuotas / otras deudas" del chofer, para que no se pierda al cerrar el contrato</span></label>' : '') +
    '<label class="f"><span>Fecha de fin de ' + esc(driverName(c.choferId)) + '</span><input id="cya_fin" type="date" value="' + hoy + '"></label>' +
    '<div class="sec-t">Chofer nuevo</div>' +
    '<label class="f"><span>Chofer</span><select id="cya_chofer" data-prev="" onchange="if(nuevoChoferDesde(this))return;this.dataset.prev=this.value;avisarLicencia(this)"><option value="">Sin chofer (queda Disponible)</option>' + OPCION_NUEVO_CHOFER + choferes.map(d => '<option value="' + d.id + '">' + esc(d.nombre) + '</option>').join('') + '</select></label>' +
    cajaLicencia('cya_chofer') +
    '<div class="two"><label class="f"><span>Inicio</span><input id="cya_inicio" type="date" value="' + hoy + '"></label>' +
    '<label class="f"><span>Tarifa semanal ($)</span><input id="cya_tarifa" inputmode="decimal" value="' + esc(c.monto || c.valorSemanal || '') + '"></label></div>' +
    '<div class="two"><label class="f"><span>Depósito acordado <small>opcional</small></span><input id="cya_deposito_acordado" inputmode="decimal" placeholder="0"></label>' +
    '<label class="f"><span>Depósito ya cobrado <small>opcional</small></span><input id="cya_deposito" inputmode="decimal" placeholder="0"></label></div>' +
    conExplicacion('<label class="f"><span>Semana adelantada <small>opcional</small></span><input id="cya_semana" inputmode="decimal" placeholder="0"></label>', 'El depósito acordado queda en el contrato. Solo "ya cobrado" registra un movimiento de depósito. La semana adelantada, si la cargás, se registra como cobrada al chofer nuevo con la fecha de inicio.', 'campo') +
    '<label class="f"><span>Observaciones <small>opcional</small></span><input id="cya_notas"></label>' +
    '<div class="row"><button class="btn grow" onclick="confirmarCerrarYAsignar(\'' + c.id + '\')">Confirmar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
const num = id => +String(val(id) || '').replace(/\./g, '').replace(',', '.') || 0;
// Si el auto ya se guardó pero falló el depósito o la semana del chofer nuevo, "Confirmar" retoma desde ahí.
let sinTerminar = null;
export const confirmarCerrarYAsignar = carId => unaALaVez('contrato' + carId, () => cerrarYAsignar(carId));
async function cerrarYAsignar(carId) {
  const c = de('cars', 'id', carId)[0]; if (!c || !c.choferId) return;
  if (sinTerminar && idAsignacionActiva(c) === sinTerminar.idTramo) { await guardarIngreso(c); return; }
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
    const mal = errorInicioNuevo(c, fechaInicio, iso(today())); if (mal) { toast(mal, 'error'); return; }
  }
  const saliente = c.choferId, pasar = document.getElementById('cya_pasar'), idTramo = uid(), notas = val('cya_notas');
  // 1) El alquiler adeudado pasa a "otras deudas" del chofer que se va; si se eligió que no, queda anotado quién lo eligió.
  // 2) Se cierra el tramo y se abre el nuevo en el mismo auto.
  const r = await cerrarYGuardar(c, {
    fin: fechaFin, pasar: !pasar || pasar.checked,
    armar: libre => (nuevoId ? abrirContratoAlquiler(libre, { nuevoId, inicio: fechaInicio, tarifa, depositoAcordado, semanaAdelantada: semana, notas, idTramo }) : Object.assign({}, libre, tarifa ? { valorSemanal: tarifa } : {})),
  });
  if (!r) return;
  // 3) Solo el depósito ya cobrado genera un movimiento, atado al auto y al tramo nuevo. El id sale del tramo: no se duplica.
  const base = { driverId: nuevoId, carId: c.id, asignacionId: idTramo, fecha: fechaInicio, nota: 'Al asignar ' + (c.patente || '') };
  sinTerminar = {
    idTramo, texto: 'Asignación de ' + driverName(saliente) + ' cerrada' + (nuevoId ? ' y abierta la de ' + driverName(nuevoId) : '; el auto quedó Disponible') + '.' + textoSaldoPasado(r),
    movimientos: nuevoId ? [Object.assign({ id: 'dep-' + idTramo, monto: deposito, tipo: 'garantia' }, base), Object.assign({ id: 'sem-' + idTramo, monto: semana, tipo: 'semana_adelantada' }, base)].filter(m => m.monto > 0) : [],
  };
  await guardarIngreso(c);
}
async function guardarIngreso(c) {
  const { movimientos, texto } = sinTerminar;
  for (const m of movimientos) {
    if (S.depositos.some(x => x.id === m.id) || (await save('depositos', m))) continue;
    toast(texto + ' Falta registrar ' + (m.tipo === 'garantia' ? 'el depósito' : 'la semana adelantada') + ' de ' + money(m.monto) + ': tocá Confirmar de nuevo (no se duplica nada).', 'error');
    return;
  }
  sinTerminar = null;
  toast(texto, 'ok');
  window.carForm(c.id);
}
