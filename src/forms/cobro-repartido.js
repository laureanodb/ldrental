// Cobro repartido: una sola transferencia (o pago en efectivo) que se reparte en partes:
// semana de alquiler, depósito, semana adelantada, cuotas / otras deudas, multas y devolución de adelanto.
// Cada parte se guarda donde corresponde (cobros o depósitos), todas con el mismo grupoCobro, el medio
// de pago y las observaciones. Lo que va a "otras deudas" o multas no baja el alquiler, ni al revés.
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { val, uid, iso, today, esc, money } from '../utils.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { calc, driverName, deudaPorTipo, isContract } from '../calc.js';
import { planAplicacion, registrarCobroAplicado } from '../cobro-aplicar.js';
import { idAsignacionActiva, asignacionActiva } from '../asignaciones.js';
import { METODOS_PAGO } from '../constants.js';
import { canVerFinanzas } from '../roles.js';
import { pintarAnterior, anteriorElegido, confirmarAvisos, choferDelPago } from './cobro-anterior.js';
import { pintarDuplicado, confirmarDuplicado } from './cobro-duplicado.js';
import { estadoDepositoTramo, datosAsignacionParaDeposito } from '../depositos-contrato.js';
import { RECARGO_CONCEPTO, cargoRecargo } from '../recargo.js';

export const PARTES_COBRO = [
  ['alquiler', 'Semana de alquiler'], ['recargo', 'Recargo por pago tardío <small class="muted">(solo si lo cobrás)</small>'], ['deposito', 'Depósito'], ['semana', 'Semana adelantada'],
  ['otras', 'Cuotas / otras deudas'], ['multas', 'Multas'], ['adelanto', 'Devolución de adelanto'],
];
const num = v => +String(v || '').replace(/\./g, '').replace(',', '.') || 0;

export function cobroRepartidoForm(carId) {
  if (!canVerFinanzas()) { toast('Tu usuario no puede registrar cobros', 'error'); return; }
  const cars = S.cars.filter(c => c.choferId && !c.vendido && isContract(c)).sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  if (carId && !(de('cars', 'id', carId)[0] || { choferId: 'x' }).choferId) { toast('Ese auto no tiene chofer hoy: el pago del chofer anterior se carga desde "Registrar cobro"', 'error'); return; }
  const c = cars.find(x => x.id === carId) || cars[0];
  if (!c) { toast('No hay autos con chofer para cobrar', 'error'); return; }
  // Al venir de Registrar cobro, o al cambiar de auto, se conserva la nota: ahí está el número de operación.
  const nota = (document.getElementById('cr_nota') || document.getElementById('p_nota') || {}).value || '';
  const t = deudaPorTipo(c.choferId);
  const debe = { alquiler: c.tipo === 'alquiler' ? calc(c).debt : 0, otras: t.otras, multas: t.multas, adelanto: t.adelantos };
  openModal('<h3>Cobro repartido</h3>' +
    explicacion('Una sola transferencia repartida en partes. Cada parte se guarda en su lugar: el depósito, las otras deudas y las multas no bajan el alquiler.') +
    '<label class="f"><span>Auto</span><select id="cr_car" onchange="cobroRepartidoForm(this.value)">' + cars.map(x => '<option value="' + x.id + '"' + (x.id === c.id ? ' selected' : '') + '>' + esc(x.patente) + ' · ' + esc(driverName(x.choferId)) + '</option>').join('') + '</select></label>' +
    '<div class="two"><label class="f"><span>Fecha</span><input id="cr_fecha" type="date" value="' + iso(today()) + '" onchange="sumarCobroRepartido()"></label>' +
    '<label class="f"><span>Medio de pago</span><select id="cr_metodo">' + METODOS_PAGO.map(x => '<option value="' + x[0] + '"' + (x[0] === 'transferencia' ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div>' +
    PARTES_COBRO.filter(([k]) => (!['alquiler', 'deposito', 'recargo'].includes(k) || c.tipo === 'alquiler')).map(([k, l]) => {
      const faltaDep = k === 'deposito' && c.tipo === 'alquiler' ? estadoDepositoTramo(asignacionActiva(c)).falta : 0;
      return '<div class="row between" style="gap:8px;margin-bottom:6px"><label for="cr_' + k + '" style="flex:1">' + l + (debe[k] > 0 ? ' <span class="small muted">(debe ' + money(debe[k]) + ')</span>' : '') + (faltaDep > 0 ? ' <span class="small muted">(falta ' + money(faltaDep) + ')</span>' : '') + '</label>' +
      '<input id="cr_' + k + '" class="cr_parte" inputmode="decimal" placeholder="0" style="max-width:140px" oninput="sumarCobroRepartido()"></div>';
    }).join('') +
    '<div id="cr_anterior" class="card small" style="margin:8px 0;display:none"></div>' +
    '<div class="row between" style="margin:8px 0;padding-top:8px;border-top:1px solid var(--line)"><b>Total de la transferencia</b><b id="cr_total">' + money(0) + '</b></div>' +
    '<label class="f"><span>Observaciones <small>opcional</small></span><input id="cr_nota" value="' + esc(nota) + '" oninput="sumarCobroRepartido()" placeholder="ej: Op. 123456789, incluye 2 cuotas"></label>' +
    '<div id="cr_duplicado" class="small" style="margin:-4px 0 10px;color:var(--warn);display:none"></div>' +
    '<div class="row"><button class="btn grow" onclick="guardarCobroRepartido(\'' + c.id + '\')">Guardar cobro</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>');
  if (nota) sumarCobroRepartido();
}
// La parte de alquiler puede ser de un chofer anterior del auto (contrato ya cerrado).
const datosAnterior = P => ({ fecha: val('cr_fecha'), monto: P.alquiler, activa: P.alquiler > 0 });
export function sumarCobroRepartido() {
  const tot = [...document.querySelectorAll('.cr_parte')].reduce((a, i) => a + num(i.value), 0);
  const el = document.getElementById('cr_total'); if (el) el.textContent = money(tot);
  const c = de('cars', 'id', val('cr_car'))[0];
  if (!c) return;
  const datos = datosAnterior(partesDelFormulario());
  pintarAnterior('cr', c, datos);
  pintarDuplicado('cr', { monto: tot, fecha: val('cr_fecha'), choferId: choferDelPago('cr', c, datos), nota: val('cr_nota') });
}
// Lee las partes del formulario: { alquiler, deposito, semana, otras, multas, adelanto }.
export function partesDelFormulario() {
  return Object.fromEntries(PARTES_COBRO.map(([k]) => [k, num((document.getElementById('cr_' + k) || {}).value)]));
}
let guardando = false; // un doble toque en "Guardar" no carga el cobro dos veces
export async function guardarCobroRepartido(carId) {
  if (guardando) { toast('Ya se está guardando el cobro…', 'ok'); return; }
  try { await guardarPartes(carId); } finally { guardando = false; }
}
// Último paso antes de guardar: si la transferencia ya está cargada, pregunta.
async function puedeGuardar(x) {
  if (!(await confirmarDuplicado(x)) || guardando || !document.getElementById('cr_car')) return false;
  return (guardando = true);
}
async function guardarPartes(carId) {
  const c = de('cars', 'id', carId)[0]; if (!c || !c.choferId) return;
  const P = partesDelFormulario();
  const total = Object.values(P).reduce((a, x) => a + x, 0);
  if (!total) { toast('Poné el monto de al menos una parte', 'error'); return; }
  const fecha = val('cr_fecha') || iso(today()), metodo = val('cr_metodo'), nota = val('cr_nota').trim();
  const ant = anteriorElegido('cr', c, Object.assign(datosAnterior(P), { fecha }));
  if (ant && ant.falta) { toast('Elegí de quién es la parte de alquiler: ese día el auto no lo tenía solo el chofer actual', 'error'); return; }
  if (ant) {
    if (total !== P.alquiler) { toast('Lo del chofer anterior va solo: cargá en este cobro la parte de alquiler y las demás en otro.', 'error'); return; }
    const aviso = confirmarAvisos(ant.avisos, ['cr', c.id, ant.choferId, fecha, P.alquiler].join('|'));
    if (aviso) { toast(aviso, 'error'); return; }
    if (!(await puedeGuardar({ monto: total, fecha, choferId: ant.choferId, nota }))) return;
    if (!(await save('payments', Object.assign({ id: uid(), carId: c.id, fecha, monto: P.alquiler, metodo, nota, depositado: false, grupoCobro: uid() }, ant.campos)))) return;
    closeModal();
    toast('Cobro de ' + money(P.alquiler) + ' guardado a nombre de ' + driverName(ant.choferId) + (ant.plan.texto ? ': ' + ant.plan.texto : ''), 'ok');
    if (window.render) window.render();
    return;
  }
  // Las multas se pagan enteras: si el monto no cierra justo con multas pendientes, se avisa antes de guardar.
  if (P.multas) {
    const pl = planAplicacion(c, P.multas, 'multa');
    if (pl.sobra > 0) { toast('Con ' + money(P.multas) + ' no se pagan multas enteras: sobran ' + money(pl.sobra) + '. Ajustá el monto de Multas.', 'error'); return; }
  }
  if (!(await puedeGuardar({ monto: total, fecha, choferId: c.choferId, nota }))) return;
  const grupoCobro = uid(), asignacionId = idAsignacionActiva(c);
  const base = { id: '', carId: c.id, choferId: c.choferId, fecha, metodo, nota, depositado: false, grupoCobro };
  if (asignacionId) base.asignacionId = asignacionId;
  let ok = true;
  const cobro = async (tipo, monto) => { if (ok && monto > 0) ok = Boolean(await save('payments', Object.assign({}, base, { id: uid(), tipo, monto }))); };
  const asigDep = datosAsignacionParaDeposito(c, fecha);
  const deposito = async (tipo, monto) => { if (ok && monto > 0) ok = Boolean(await save('depositos', Object.assign({ id: uid(), driverId: c.choferId, fecha, monto, tipo, nota: nota || 'Cobro repartido', metodo, grupoCobro }, asigDep, asignacionId ? { asignacionId } : {}))); };
  await cobro(c.tipo === 'alquiler' ? 'alquiler' : 'cuota', P.alquiler);
  await cobro('cargo', P.otras);
  // Recargo por pago tardío (a criterio, no automático): se anota como otra deuda del chofer y se cobra en el mismo momento.
  if (ok && P.recargo > 0) {
    const d = de('drivers', 'id', c.choferId)[0];
    ok = Boolean(d) && Boolean(await save('drivers', Object.assign({}, d, { cargosOtros: (d.cargosOtros || []).concat([cargoRecargo(fecha, P.recargo, nota)]) })));
    if (ok) ok = Boolean(await save('payments', Object.assign({}, base, { id: uid(), tipo: 'cargo', monto: P.recargo, nota: RECARGO_CONCEPTO + (nota ? ' · ' + nota : '') })));
  }
  await deposito('garantia', P.deposito);
  await deposito('semana_adelantada', P.semana);
  if (ok && P.multas) ok = (await registrarCobroAplicado(c, P.multas, 'multa', { fecha, metodo, nota, grupoCobro })).length > 0;
  if (ok && P.adelanto) ok = (await registrarCobroAplicado(c, P.adelanto, 'adelanto', { fecha, metodo, nota, grupoCobro })).length > 0;
  if (!ok) { toast('Se guardó una parte del cobro y otra no. Revisá los cobros de ' + driverName(c.choferId) + ' antes de volver a cargarlo.', 'error'); return; }
  closeModal();
  toast('Cobro de ' + money(total) + ' repartido y guardado', 'ok');
  if (window.render) window.render();
}
