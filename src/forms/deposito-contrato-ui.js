// Pantallas del depósito por contrato:
// - línea "Depósito: acordado · pagado · falta" de cada tramo (ficha del auto y del chofer) y editar el acordado;
// - "Imputar parte al depósito" sobre un cobro de alquiler ya cargado (con vista previa y deshacer);
// - "Revisar depósitos" (solo administrador): atar los movimientos viejos a su contrato, con confirmación,
//   auditoría y deshacer. Nada se borra y nada se asigna solo.
import { S } from '../state.js';
import { esc, fdate, money, uid, val } from '../utils.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save, remove, auditarImportacion } from '../data.js';
import { de } from '../memo.js';
import { driverName } from '../calc.js';
import { isAdmin, canVerFinanzas, puedeEditarCobro } from '../roles.js';
import { modoConsultaActivo } from '../consulta.js';
import { asignacionesDeAuto, asignacionDePago } from '../asignaciones.js';
import {
  estadoDepositoTramo, textoDepositoTramo, tramosDeChofer, autoConDepositoAcordado, planImputarDeposito, planDeshacerImputacion,
  depositosSinAsignar, depositosAConfirmar, tramosConDeposito, asignarDepositoATramo, dejarDepositoSinAsignar, deshacerRevisionDeposito, esMovDeposito,
} from '../depositos-contrato.js';

const num = v => +String(v == null ? '' : v).replace(/\./g, '').replace(',', '.') || 0;
const meta = () => ({ usuario: (S.user && S.user.email) || '' });
const carDe = id => de('cars', 'id', id)[0];
const rango = a => (a.desde ? fdate(a.desde) : '¿?') + ' – ' + (a.hasta ? fdate(a.hasta) : 'actual');
const TIPO_MOV = { garantia: 'aporte', cuota: 'aporte', descuento_multa: 'descuento por multa', descuento_siniestro: 'descuento por siniestro' };
const etiquetaMov = x => (x.monto < 0 && (!x.tipo || x.tipo === 'garantia') ? 'devolución' : TIPO_MOV[x.tipo] || 'aporte');
const puedeEditar = () => canVerFinanzas() && !modoConsultaActivo();

/* ---------- Línea de depósito de un tramo ---------- */
export function depositoTramoHtml(a, opts = {}) {
  const e = estadoDepositoTramo(a);
  if (!e) return '';
  const color = e.acordado && e.falta > 0 ? 'var(--warn)' : e.deMas > 0 ? 'var(--info, inherit)' : e.acordado ? 'var(--ok)' : 'inherit';
  let h = '<div class="row between small" style="padding:2px 0;gap:6px"><span class="muted">Depósito</span><b style="color:' + color + ';text-align:right">' + esc(textoDepositoTramo(e, money)) + '</b></div>';
  if (opts.compacto) return h;
  if (e.movimientos.length) {
    h += '<details class="small" style="margin:2px 0 4px"><summary class="muted" style="cursor:pointer">' + e.movimientos.length + (e.movimientos.length === 1 ? ' movimiento' : ' movimientos') + ' de depósito</summary>' +
      e.movimientos.map(x => '<div class="row between" style="padding:1px 0"><span class="muted">' + fdate(x.fecha) + ' · ' + etiquetaMov(x) + (x.nota ? ' · ' + esc(x.nota) : '') + '</span><span>' + (x.monto >= 0 ? '+' : '−') + money(Math.abs(+x.monto || 0)) + '</span></div>').join('') + '</details>';
  }
  if (e.sinAsignar.length) h += '<div class="small" style="color:var(--warn)">' + driverName(a.choferId) + ' tiene ' + e.sinAsignar.length + (e.sinAsignar.length === 1 ? ' movimiento de depósito sin asignar' : ' movimientos de depósito sin asignar') + (isAdmin() ? ' (Más → Revisar depósitos)' : '') + '.</div>';
  if (puedeEditar() && opts.editar !== false) h += '<button class="btn sec sm" style="margin:4px 0" onclick="depositoAcordadoForm(\'' + esc(a.carId) + '\',\'' + esc(a.id) + '\')">Editar depósito acordado</button>';
  return h;
}

// Ficha del chofer → "Depósito de garantía": el depósito de cada contrato, debajo del saldo total.
export function depositoPorContratoHtml(driverId) {
  const L = tramosDeChofer(driverId).slice().reverse();
  if (!L.length) return '';
  return '<div class="small muted" style="margin:6px 0 2px">Por contrato</div><div class="card" style="margin-bottom:8px">' + L.map(a => {
    const e = estadoDepositoTramo(a);
    return e ? '<div style="padding:3px 0"><div class="small"><b>' + esc(a.patente || 'Auto') + '</b> <span class="muted">' + rango(a) + '</span></div>' + depositoTramoHtml(a, { compacto: true }) + '</div>' : '';
  }).join('') + '</div>';
}

/* ---------- Editar el monto acordado ---------- */
export function depositoAcordadoForm(carId, tramoId) {
  if (!puedeEditar()) { toast('Tu usuario no puede cambiar el depósito', 'error'); return; }
  const c = carDe(carId); if (!c) return;
  const a = asignacionesDeAuto(c).find(t => t.id === tramoId);
  if (!a || !estadoDepositoTramo(a)) { toast('No se encontró el contrato', 'error'); return; }
  const e = estadoDepositoTramo(a);
  openModal('<h3>Depósito acordado</h3><div class="small muted" style="margin-bottom:8px"><span class="plate">' + esc(c.patente) + '</span> · ' + esc(driverName(a.choferId)) + ' · ' + rango(a) + '</div>' +
    '<div class="card small" style="margin-bottom:8px">' + esc(textoDepositoTramo(e, money)) + '</div>' +
    '<label class="f"><span>Monto acordado del depósito</span><input id="dpa_monto" inputmode="decimal" value="' + esc(e.acordado || '') + '"></label>' +
    '<div class="small muted" style="margin-bottom:10px">Es lo que se pactó para este contrato. No es un cobro: lo pagado se carga como cobro de tipo Depósito.</div>' +
    '<button class="btn block" onclick="guardarDepositoAcordado(\'' + esc(carId) + '\',\'' + esc(tramoId) + '\')">Guardar</button>' +
    '<button class="btn sec block" style="margin-top:8px" onclick="carForm(\'' + esc(carId) + '\')">Cancelar</button>');
}
export async function guardarDepositoAcordado(carId, tramoId) {
  if (!puedeEditar()) { toast('Tu usuario no puede cambiar el depósito', 'error'); return; }
  const c = carDe(carId); if (!c) return;
  let o;
  try { o = autoConDepositoAcordado(c, tramoId, num(val('dpa_monto')), uid()); } catch (e) { toast(e.message, 'error'); return; }
  if (!(await save('cars', o))) return;
  toast('Depósito acordado guardado', 'ok');
  if (window.carForm) window.carForm(carId);
}

/* ---------- Imputar parte de un cobro de alquiler al depósito ---------- */
function faltaDelCobro(p) { const e = estadoDepositoTramo(asignacionDePago(p)); return e ? e.falta : 0; }
export function imputarDepositoForm(pagoId) {
  if (!puedeEditar()) { toast('Tu usuario no puede cambiar cobros', 'error'); return; }
  const p = de('payments', 'id', pagoId)[0];
  if (!p) { toast('No se encontró el cobro', 'error'); return; }
  if (!puedeEditarCobro(p)) { toast('Cobro antiguo: solo un administrador puede cambiarlo', 'error'); return; }
  if (p.tipo !== 'alquiler' || (carDe(p.carId) || {}).tipo !== 'alquiler') { toast('Solo se puede imputar al depósito un cobro de alquiler', 'error'); return; }
  if (p.imputadoDeposito) { deshacerImputacionForm(pagoId); return; }
  const falta = faltaDelCobro(p);
  const sugerido = Math.min(falta, +p.monto || 0) || '';
  openModal('<h3>Imputar parte al depósito</h3>' +
    '<div class="small muted" style="margin-bottom:8px">Cobro de alquiler del ' + fdate(p.fecha) + ' por ' + money(p.monto) + ' · ' + esc(driverName(p.choferId)) + ' · ' + esc((carDe(p.carId) || {}).patente || '') + '</div>' +
    (falta ? '<div class="small" style="margin-bottom:8px">Del depósito del contrato falta ' + money(falta) + '.</div>' : '') +
    '<label class="f"><span>Monto que va al depósito</span><input id="imp_monto" inputmode="decimal" value="' + esc(sugerido) + '" oninput="vistaImputarDeposito(\'' + esc(p.id) + '\')"></label>' +
    '<div id="imp_prev" class="card small" style="margin-bottom:8px"></div>' +
    '<div class="small muted" style="margin-bottom:10px">El cobro de alquiler baja en ese monto (la deuda de alquiler se recalcula sola) y se crea el movimiento de depósito con el mismo grupo de cobro. Se puede deshacer.</div>' +
    '<button class="btn block" onclick="confirmarImputarDeposito(\'' + esc(p.id) + '\')">Confirmar</button>' +
    '<button class="btn sec block" style="margin-top:8px" onclick="closeModal()">Cancelar</button>');
  vistaImputarDeposito(p.id);
}
export function vistaImputarDeposito(pagoId) {
  const el = document.getElementById('imp_prev'); if (!el) return;
  const p = de('payments', 'id', pagoId)[0]; if (!p) return;
  const m = num(val('imp_monto'));
  el.innerHTML = m > 0 && m <= (+p.monto || 0) ? '<b>Alquiler ' + money((+p.monto || 0) - m) + ' · Depósito ' + money(m) + '</b>' : '<span style="color:var(--bad)">Poné un monto entre 1 y ' + money(p.monto) + '.</span>';
}
export async function confirmarImputarDeposito(pagoId) {
  if (!puedeEditar()) { toast('Tu usuario no puede cambiar cobros', 'error'); return; }
  const p = de('payments', 'id', pagoId)[0];
  if (!p || !puedeEditarCobro(p)) { toast('No se puede cambiar este cobro', 'error'); return; }
  let plan;
  try { plan = planImputarDeposito(p, num(val('imp_monto')), { uid, meta: meta() }); } catch (e) { toast(e.message, 'error'); return; }
  if (!(await save('payments', plan.pago))) return;
  if (!(await save('depositos', plan.deposito))) {
    await save('payments', p);
    toast('No se pudo guardar el depósito: el cobro quedó como estaba', 'error'); return;
  }
  auditarImportacion('cobro ' + p.id + ' del ' + p.fecha + ': Alquiler ' + plan.pago.monto + ' · Depósito ' + plan.deposito.monto, 'imputar_deposito');
  closeModal();
  toast('Listo: Alquiler ' + money(plan.pago.monto) + ' · Depósito ' + money(plan.deposito.monto), 'ok');
}
export function deshacerImputacionForm(pagoId) {
  const p = de('payments', 'id', pagoId)[0]; if (!p || !p.imputadoDeposito) return;
  openModal('<h3>Deshacer la parte al depósito</h3><div class="card small">El cobro del ' + fdate(p.fecha) + ' vuelve a ' + money(p.imputadoDeposito.montoAntes) + ' de alquiler y se saca el movimiento de depósito de ' + money(p.imputadoDeposito.monto) + ' (queda en la papelera).</div>' +
    '<button class="btn block" style="margin-top:8px" onclick="deshacerImputacionDeposito(\'' + esc(p.id) + '\')">Deshacer</button>' +
    '<button class="btn sec block" style="margin-top:8px" onclick="closeModal()">Cancelar</button>');
}
export async function deshacerImputacionDeposito(pagoId) {
  if (!puedeEditar()) { toast('Tu usuario no puede cambiar cobros', 'error'); return; }
  const p = de('payments', 'id', pagoId)[0];
  if (!p || !puedeEditarCobro(p)) { toast('No se puede cambiar este cobro', 'error'); return; }
  let plan;
  try { plan = planDeshacerImputacion(p); } catch (e) { toast(e.message, 'error'); return; }
  const dep = de('depositos', 'id', plan.depositoId)[0];
  if (dep && !(await remove('depositos', dep.id))) return;
  if (!(await save('payments', plan.pago))) { if (dep) await save('depositos', dep); toast('No se pudo deshacer', 'error'); return; }
  auditarImportacion('cobro ' + p.id + ' del ' + p.fecha + ': se deshizo la parte al depósito (' + p.imputadoDeposito.monto + ')', 'imputar_deposito');
  closeModal();
  toast('Deshecho: el cobro volvió a ' + money(plan.pago.monto), 'ok');
}

/* ---------- Revisar depósitos (solo administrador) ---------- */
const soloAdmin = () => { if (isAdmin()) return true; toast('Solo un administrador puede hacer esto', 'error'); return false; };
let pendiente = null;
const movDe = id => (S.depositos || []).find(x => x.id === id);
const tramoPorId = (driverId, id) => tramosDeChofer(driverId).find(a => a.id === id) || null;
const txtMov = x => esc(driverName(x.driverId) || 'Chofer') + ' · ' + fdate(x.fecha) + ' · ' + (x.monto >= 0 ? '+' : '−') + money(Math.abs(+x.monto || 0)) + ' (' + etiquetaMov(x) + ')';
const txtTramo = a => (a ? esc(a.patente || 'Auto') + ' · ' + esc(driverName(a.choferId)) + ' · ' + rango(a) : 'ninguno');
function selectTramos(x, propuesto) {
  const L = tramosDeChofer(x.driverId);
  return '<select id="rd_sel_' + esc(x.id) + '" style="max-width:100%">' + L.map(a => '<option value="' + esc(a.id) + '"' + (propuesto && a.id === propuesto.id ? ' selected' : '') + (a.idPropio ? '' : ' disabled') + '>' + esc(a.patente || 'Auto') + ' · ' + rango(a) + (a.idPropio ? '' : ' (sin id: cargá su depósito acordado o corré "Preparar asignaciones")') + '</option>').join('') + '</select>';
}
export function revisarDepositosView() {
  if (!soloAdmin()) return;
  const sin = depositosSinAsignar(), conf = depositosAConfirmar();
  let h = '<h3>Revisar depósitos</h3><div class="small muted" style="margin-bottom:8px">Ata cada movimiento de depósito a su contrato (chofer + auto + fechas). Nada se asigna solo: las propuestas se confirman acá. No se borra nada y cada cambio se puede deshacer.</div>';
  h += '<div class="sec-t">Sin asignar o ambiguos (' + sin.length + ')</div>';
  if (!sin.length) h += '<div class="card small" style="color:var(--ok)">✓ No hay movimientos sin asignar.</div>';
  sin.forEach(r => {
    const x = r.mov;
    h += '<div class="card small" style="margin-bottom:6px"><div>' + txtMov(x) + '</div><div style="color:var(--warn)">' + esc(r.motivo) + '</div>' +
      (r.propuesto ? '<div class="muted">Propuesto: ' + txtTramo(r.propuesto) + '</div>' : '') +
      '<div style="margin:4px 0">' + selectTramos(x, r.propuesto) + '</div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sec sm" onclick="confirmarRevisionDeposito(\'asignar\',\'' + esc(x.id) + '\')">Asignar al contrato elegido</button><button class="btn sec sm" onclick="confirmarRevisionDeposito(\'sin\',\'' + esc(x.id) + '\')">Dejar sin asignar</button></div></div>';
  });
  h += '<div class="sec-t">Propuestas para confirmar (' + conf.length + ')</div><div class="small muted" style="margin-bottom:6px">Ya cuentan en ese contrato por auto y fecha, pero no tienen el contrato guardado. Al confirmar se guarda.</div>';
  if (conf.length) {
    const conId = conf.filter(r => r.propuesto.idPropio).length;
    if (conId > 1) h += '<button class="btn sec block" style="margin-bottom:6px" onclick="confirmarRevisionDeposito(\'todas\',\'\')">Confirmar todas las propuestas (' + conId + ')</button>';
  }
  conf.forEach(r => {
    const x = r.mov;
    h += '<div class="card small" style="margin-bottom:6px"><div>' + txtMov(x) + '</div><div class="muted">' + esc(r.motivo) + ': ' + txtTramo(r.propuesto) + '</div>' +
      '<div style="margin:4px 0">' + selectTramos(x, r.propuesto) + '</div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sec sm" onclick="confirmarRevisionDeposito(\'asignar\',\'' + esc(x.id) + '\')">Confirmar / cambiar de contrato</button><button class="btn sec sm" onclick="confirmarRevisionDeposito(\'sin\',\'' + esc(x.id) + '\')">Dejar sin asignar</button></div></div>';
  });
  const T = tramosConDeposito();
  h += '<div class="sec-t">Contratos con depósito (' + T.length + ')</div>';
  h += T.length ? '<div class="card small">' + T.map(({ tramo: a, estado: e }) => '<div class="row between" style="padding:3px 0;gap:6px"><span><span class="plate">' + esc(a.patente) + '</span> ' + esc(driverName(a.choferId)) + ' <span class="muted">' + rango(a) + '</span></span><span style="text-align:right">' + esc(textoDepositoTramo(e, money)) + '</span></div>').join('') + '</div>' : '<div class="card small muted">Ningún contrato tiene depósito acordado ni movimientos.</div>';
  const hechos = (S.depositos || []).filter(x => esMovDeposito(x) && x.revisionDeposito);
  if (hechos.length) {
    h += '<div class="sec-t">Cambios hechos (se pueden deshacer)</div><div class="card small">' + hechos.map(x => {
      const a = x.asignacionId ? tramoPorId(x.driverId, x.asignacionId) : null;
      return '<div class="row between" style="padding:3px 0;gap:6px"><span>' + txtMov(x) + ' → ' + (x.sinTramo ? 'sin asignar' : txtTramo(a)) + '</span><button class="btn sec sm" onclick="confirmarRevisionDeposito(\'deshacer\',\'' + esc(x.id) + '\')">Deshacer</button></div>';
    }).join('') + '</div>';
  }
  h += '<button class="btn sec block" style="margin-top:10px" onclick="historialImportarView()">Volver</button>';
  openModal(h);
}

// Confirmación y guardado de cada cambio de la revisión (dos pasos: ver y confirmar).
export async function confirmarRevisionDeposito(accion, movId, tramoId) {
  if (!soloAdmin()) return;
  if (accion === 'todas') return confirmarTodasLasPropuestas();
  const x = movDe(movId); if (!x) { toast('No se encontró el movimiento', 'error'); return; }
  const elegido = tramoId || (document.getElementById('rd_sel_' + movId) || {}).value || '';
  let obj, texto;
  try {
    if (accion === 'asignar') { const a = tramoPorId(x.driverId, elegido); obj = asignarDepositoATramo(x, a, meta()); texto = txtMov(x) + ' → ' + txtTramo(a); }
    else if (accion === 'sin') { obj = dejarDepositoSinAsignar(x, meta()); texto = txtMov(x) + ' → queda sin asignar (no suma en ningún contrato)'; }
    else if (accion === 'deshacer') { obj = deshacerRevisionDeposito(x); texto = txtMov(x) + ': se deshace la revisión'; }
    else return;
  } catch (e) { toast(e.message, 'error'); return; }
  const clave = [accion, movId, elegido].join('|');
  if (pendiente !== clave) {
    pendiente = clave;
    openModal('<h3>Confirmar</h3><div class="card small">' + texto + '</div><div class="small muted" style="margin:8px 0">No se borra nada y se puede deshacer.</div>' +
      '<button class="btn block" onclick="confirmarRevisionDeposito(\'' + accion + '\',\'' + esc(movId) + '\',\'' + esc(elegido) + '\')">Confirmar</button>' +
      '<button class="btn sec block" style="margin-top:8px" onclick="revisarDepositosView()">Cancelar</button>');
    return;
  }
  pendiente = null;
  const plano = texto.replace(/<[^>]+>/g, '');
  if (await save('depositos', obj)) { auditarImportacion(plano, 'revision_depositos'); toast('Listo', 'ok'); }
  revisarDepositosView();
}
async function confirmarTodasLasPropuestas() {
  const L = depositosAConfirmar().filter(r => r.propuesto.idPropio);
  if (!L.length) { revisarDepositosView(); return; }
  if (pendiente !== 'todas') {
    pendiente = 'todas';
    openModal('<h3>Confirmar ' + L.length + ' propuestas</h3><div class="card small" style="max-height:260px;overflow:auto">' + L.map(r => '<div style="padding:2px 0">' + txtMov(r.mov) + ' → ' + txtTramo(r.propuesto) + '</div>').join('') + '</div>' +
      '<div class="small muted" style="margin:8px 0">Se guarda el contrato en cada movimiento. No se borra nada y cada uno se puede deshacer.</div>' +
      '<button class="btn block" onclick="confirmarRevisionDeposito(\'todas\',\'\')">Confirmar</button>' +
      '<button class="btn sec block" style="margin-top:8px" onclick="revisarDepositosView()">Cancelar</button>');
    return;
  }
  pendiente = null;
  let n = 0;
  for (const r of L) {
    let obj; try { obj = asignarDepositoATramo(r.mov, r.propuesto, meta()); } catch (e) { continue; }
    if (await save('depositos', obj)) n++;
  }
  auditarImportacion(n + ' movimientos de depósito atados a su contrato (propuestas confirmadas)', 'revision_depositos');
  toast(n + ' de ' + L.length + ' guardados', n === L.length ? 'ok' : 'error');
  revisarDepositosView();
}
