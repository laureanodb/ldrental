// Pantallas de depósito por contrato: editar el monto acordado, imputar parte de un cobro
// y "Revisar depósitos" (solo administrador, con confirmación y deshacer).
import { S } from '../state.js';
import { val, uid, esc, money, fdate } from '../utils.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save, remove, auditarImportacion } from '../data.js';
import { isAdmin, canVerFinanzas } from '../roles.js';
import { de } from '../memo.js';
import { driverName } from '../calc.js';
import { asignacionesDeAuto } from '../asignaciones.js';
import {
  estadoDepositoTramo, autoConDepositoAcordado, revisarDepositos, asignarDepositoATramo,
  dejarDepositoSinAsignar, deshacerAsignacionDeposito, planImputarParteAlDeposito,
  pagoTrasImputar, pagoTrasDeshacerImputacion, datosAsignacionParaDeposito, textoEstadoDeposito,
} from '../depositos-contrato.js';

const num = id => +String(val(id) || '').replace(/\./g, '').replace(',', '.') || 0;
const meta = () => ({ usuario: (S.user && S.user.email) || '' });
const soloAdmin = () => { if (isAdmin()) return true; toast('Solo un administrador puede hacer esto', 'error'); return false; };
let pendiente = null;

export function htmlDepositoTramo(c, a, opts) {
  if (!c || c.tipo === 'financiado' || !a) return '';
  const e = estadoDepositoTramo(a);
  const faltaTxt = e.pagadoDeMas > 0 ? 'pagado de más ' + money(e.pagadoDeMas) : 'falta ' + money(e.falta);
  const puedeEditar = canVerFinanzas() && !(opts && opts.soloLectura);
  let h = '<div class="small" style="margin-top:6px"><b>Depósito:</b> acordado ' + money(e.acordado) + ' · pagado ' + money(e.pagado) + ' · ' + faltaTxt + '</div>';
  if (e.movimientos.length) {
    h += e.movimientos.map(m => '<div class="small muted" style="padding:1px 0">' + (m.monto >= 0 ? '+' : '−') + money(Math.abs(m.monto)) + ' · ' + fdate(m.fecha) + (m.nota ? ' · ' + esc(m.nota) : '') + '</div>').join('');
  }
  if (e.sinAsignar.length) h += '<div class="small" style="color:var(--warn)">Hay depósitos de este chofer sin asignar a un contrato.</div>';
  if (puedeEditar) h += '<button class="btn sec sm" style="margin-top:4px" onclick="editarDepositoAcordadoForm(\'' + c.id + '\',\'' + esc(a.id) + '\')">Editar monto acordado</button>';
  return h;
}

export function depositosPorContratoHtml(driverId) {
  const L = [];
  S.cars.forEach(c => {
    if (c.tipo !== 'alquiler') return;
    asignacionesDeAuto(c).forEach(a => { if (a.choferId === driverId) L.push({ c, a, e: estadoDepositoTramo(a) }); });
  });
  if (!L.length) return '';
  return '<div class="sec-t">Depósito por contrato</div>' + L.map(x =>
    '<div class="card small" style="margin-bottom:6px"><div class="row between"><b>' + esc(x.c.patente || 'Auto') + '</b><span class="muted">' + (x.a.desde ? fdate(x.a.desde) : '¿?') + ' – ' + (x.a.hasta ? fdate(x.a.hasta) : 'actual') + '</span></div>' +
    '<div>acordado ' + money(x.e.acordado) + ' · pagado ' + money(x.e.pagado) + ' · ' + (x.e.pagadoDeMas > 0 ? 'pagado de más ' + money(x.e.pagadoDeMas) : 'falta ' + money(x.e.falta)) + '</div></div>'
  ).join('');
}

export function editarDepositoAcordadoForm(carId, tramoId) {
  if (!canVerFinanzas()) { toast('Tu usuario no puede cambiar el depósito', 'error'); return; }
  const c = de('cars', 'id', carId)[0]; if (!c || c.tipo === 'financiado') return;
  const a = asignacionesDeAuto(c).find(x => x.id === tramoId); if (!a) { toast('No se encontró el tramo'); return; }
  const e = estadoDepositoTramo(a);
  openModal('<h3>Depósito acordado — ' + esc(c.patente) + '</h3>' +
    '<div class="small muted" style="margin-bottom:8px">' + esc(driverName(a.choferId)) + ' · ahora: ' + textoEstadoDeposito(e).replace(/\$/g, '') + '</div>' +
    '<label class="f"><span>Depósito (monto acordado)</span><input id="da_monto" inputmode="decimal" value="' + esc(e.acordado || '') + '"></label>' +
    '<div class="small muted" style="margin-bottom:10px">Es lo pactado para este contrato. No registra un cobro: lo pagado sale de los movimientos de depósito.</div>' +
    '<div class="row"><button class="btn grow" onclick="guardarDepositoAcordado(\'' + c.id + '\',\'' + esc(tramoId) + '\')">Guardar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}

export async function guardarDepositoAcordado(carId, tramoId) {
  if (!canVerFinanzas()) { toast('Tu usuario no puede cambiar el depósito', 'error'); return; }
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  try {
    const o = autoConDepositoAcordado(c, tramoId, num('da_monto'), uid());
    if (await save('cars', o)) { toast('Depósito acordado guardado', 'ok'); window.carForm(carId); if (window.setTabAuto) window.setTabAuto('hist'); }
  } catch (e) { toast(e.message, 'error'); }
}

export function imputarDepositoForm(pagoId) {
  if (!canVerFinanzas()) { toast('Tu usuario no puede registrar cobros', 'error'); return; }
  const p = de('payments', 'id', pagoId)[0];
  if (!p) { toast('Cobro no encontrado'); return; }
  if (p.tipo !== 'alquiler') { toast('Solo se puede imputar un cobro de alquiler', 'error'); return; }
  if (p.imputacionDeposito) { toast('Este cobro ya tiene una parte imputada al depósito. Podés deshacerla.', 'error'); return; }
  const c = de('cars', 'id', p.carId)[0];
  if (c && c.tipo === 'financiado') { toast('Los financiados no llevan depósito de alquiler', 'error'); return; }
  openModal('<h3>Imputar parte al depósito</h3>' +
    '<div class="small muted" style="margin-bottom:8px">Cobro de alquiler del ' + fdate(p.fecha) + ' por ' + money(p.monto) + (c ? ' · ' + esc(c.patente) : '') + '.</div>' +
    '<label class="f"><span>Monto que pasa al depósito</span><input id="imp_monto" inputmode="decimal" oninput="previewImputarDeposito(\'' + p.id + '\')"></label>' +
    '<div id="imp_prev" class="card small" style="margin-bottom:10px">Elegí el monto. El alquiler baja y el depósito sube; la deuda de alquiler se recalcula sola.</div>' +
    '<div class="row"><button class="btn grow" onclick="confirmarImputarDeposito(\'' + p.id + '\')">Guardar</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>');
}

export function previewImputarDeposito(pagoId) {
  const p = de('payments', 'id', pagoId)[0];
  const el = document.getElementById('imp_prev'); if (!el || !p) return;
  const plan = planImputarParteAlDeposito(p, num('imp_monto'));
  el.textContent = plan.error ? plan.error : 'Alquiler ' + money(plan.alquiler) + ' · Depósito ' + money(plan.deposito);
}

export async function confirmarImputarDeposito(pagoId) {
  if (!canVerFinanzas()) { toast('Tu usuario no puede registrar cobros', 'error'); return; }
  const p = de('payments', 'id', pagoId)[0]; if (!p) return;
  const plan = planImputarParteAlDeposito(p, num('imp_monto'));
  if (plan.error) { toast(plan.error, 'error'); return; }
  const c = de('cars', 'id', p.carId)[0];
  const grupo = p.grupoCobro || uid();
  const depId = uid();
  const asig = datosAsignacionParaDeposito(c, p.fecha);
  const dep = Object.assign({
    id: depId, driverId: p.choferId, fecha: p.fecha, monto: plan.deposito, tipo: 'garantia',
    metodo: p.metodo, nota: 'Imputado desde cobro de alquiler', grupoCobro: grupo,
  }, asig, p.asignacionId ? { asignacionId: p.asignacionId } : {});
  if (!(await save('depositos', dep))) return;
  if (!(await save('payments', pagoTrasImputar(p, plan, depId, grupo)))) return;
  closeModal();
  toast('Alquiler ' + money(plan.alquiler) + ' · Depósito ' + money(plan.deposito), 'ok');
  if (window.render) window.render();
}

export async function deshacerImputarDeposito(pagoId) {
  if (!canVerFinanzas()) { toast('Tu usuario no puede cambiar cobros', 'error'); return; }
  const p = de('payments', 'id', pagoId)[0];
  if (!p || !p.imputacionDeposito) { toast('No hay imputación para deshacer'); return; }
  const depId = p.imputacionDeposito.depositoId;
  try {
    if (!(await save('payments', pagoTrasDeshacerImputacion(p)))) return;
    if (depId) await remove('depositos', depId);
    toast('Se deshizo la imputación al depósito', 'ok');
    if (window.render) window.render();
  } catch (e) { toast(e.message, 'error'); }
}

export function revisarDepositosView() {
  if (!soloAdmin()) return;
  const R = revisarDepositos({ cars: S.cars, depositos: S.depositos, drivers: S.drivers });
  let h = '<h3>Revisar depósitos</h3>' +
    '<div class="small muted" style="margin-bottom:8px">Movimientos de depósito sin asignar o ambiguos, y el estado de cada contrato. Nada se borra; cada arreglo se confirma, queda en la auditoría y se puede deshacer. Los depósitos existentes no se tocan solos.</div>';
  if (!R.movimientos.length) h += '<div class="card small" style="color:var(--ok)">✓ No hay depósitos sin asignar.</div>';
  R.movimientos.forEach(x => {
    const m = x.movimiento;
    const prop = x.tramoPropuesto;
    h += '<div class="card small" style="margin-bottom:8px"><b>' + esc(x.nombre) + '</b> · ' + fdate(m.fecha) + ' · ' + money(m.monto) +
      '<div class="muted">' + esc(x.motivo) + (m.carId ? '' : ' · sin auto') + '</div>' +
      (prop ? '<div>Propuesta: ' + esc(prop.patente || '') + ' · ' + esc(driverName(prop.choferId)) + ' · ' + fdate(prop.desde) + ' – ' + (prop.hasta ? fdate(prop.hasta) : 'actual') + '</div>' +
        '<button class="btn sec sm" style="margin-top:4px" onclick="confirmarRevisionDeposito(\'asignar\',\'' + esc(m.id) + '\',\'' + esc(prop.id) + '\')">Asignar a ese tramo</button>' : '') +
      (x.candidatos && x.candidatos.length > 1 ? '<div class="muted" style="margin-top:4px">Elegí el tramo:</div>' + x.candidatos.map(t =>
        '<button class="btn sec sm" style="margin:4px 4px 0 0" onclick="confirmarRevisionDeposito(\'asignar\',\'' + esc(m.id) + '\',\'' + esc(t.id) + '\')">' + esc(t.patente) + ' ' + fdate(t.desde) + '</button>').join('') : '') +
      '<button class="btn sec sm" style="margin-top:4px" onclick="confirmarRevisionDeposito(\'sin\',\'' + esc(m.id) + '\',\'\')">Dejar sin asignar</button></div>';
  });
  if (R.tramos.length) {
    h += '<div class="sec-t">Contratos con depósito</div>' + R.tramos.map(x =>
      '<div class="card small" style="margin-bottom:6px"><span class="plate">' + esc(x.patente) + '</span> ' + esc(x.nombre) +
      '<div>acordado ' + money(x.estado.acordado) + ' · pagado ' + money(x.estado.pagado) + ' · ' + (x.estado.pagadoDeMas > 0 ? 'pagado de más ' + money(x.estado.pagadoDeMas) : 'falta ' + money(x.estado.falta)) + '</div></div>'
    ).join('');
  }
  if (R.corregidos.length) {
    h += '<div class="sec-t">Arreglos hechos (se pueden deshacer)</div><div class="card small">' + R.corregidos.map(x =>
      '<div class="row between" style="padding:3px 0"><span>' + esc(x.nombre) + ' · ' + fdate(x.movimiento.fecha) + ' · ' + money(x.movimiento.monto) + '</span>' +
      '<button class="btn sec sm" onclick="confirmarRevisionDeposito(\'deshacer\',\'' + esc(x.movimiento.id) + '\',\'\')">Deshacer</button></div>').join('') + '</div>';
  }
  h += '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>';
  openModal(h);
}

export async function confirmarRevisionDeposito(accion, depId, tramoId) {
  if (!soloAdmin()) return;
  const m = de('depositos', 'id', depId)[0]; if (!m) return;
  const clave = [accion, depId, tramoId || ''].join('|');
  let obj, texto;
  try {
    if (accion === 'asignar') {
      const tramo = S.cars.flatMap(c => asignacionesDeAuto(c)).find(a => a.id === tramoId);
      obj = asignarDepositoATramo(m, tramo, meta());
      texto = 'depósito de ' + money(m.monto) + ' del ' + fdate(m.fecha) + ' asignado a ' + ((tramo && tramo.patente) || 'un tramo');
    } else if (accion === 'sin') {
      obj = dejarDepositoSinAsignar(m, meta());
      texto = 'depósito de ' + money(m.monto) + ' del ' + fdate(m.fecha) + ' queda sin asignar';
    } else if (accion === 'deshacer') {
      obj = deshacerAsignacionDeposito(m);
      texto = 'se deshizo la asignación del depósito del ' + fdate(m.fecha);
    } else return;
  } catch (e) { toast(e.message, 'error'); return; }
  if (pendiente !== clave) {
    pendiente = clave;
    openModal('<h3>Confirmar</h3><div class="card small">' + esc(texto) + '</div><div class="small muted" style="margin:8px 0">No se borra nada y se puede deshacer.</div>' +
      '<button class="btn block" onclick="confirmarRevisionDeposito(\'' + accion + '\',\'' + esc(depId) + '\',\'' + esc(tramoId || '') + '\')">Confirmar</button>' +
      '<button class="btn sec block" style="margin-top:8px" onclick="revisarDepositosView()">Cancelar</button>');
    return;
  }
  pendiente = null;
  if (await save('depositos', obj)) { auditarImportacion(texto, 'revision_depositos'); toast('Listo: ' + texto, 'ok'); }
  revisarDepositosView();
}
