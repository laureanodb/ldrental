import { val, uid, iso, today, esc, money } from '../utils.js';
import { conExplicacion } from '../explicacion.js';
import { S } from '../state.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save, remove } from '../data.js';
import { desgloseDepositoChofer, saldoSemanaAdelantada, gruposDuplicadosLedger } from '../calc.js';
import { textoSaldoDeposito } from '../../supabase/functions/_shared/depositos.js';
import { driverForm } from './driver.js';
import { de } from '../memo.js';
import { aplicacionDe, borrarAplicacion } from '../deposito-aplicado.js';
import { datosAsignacionParaDeposito, tramosAlquilerVigentes, movimientosDeSalida } from '../depositos-contrato.js';

export function depositoForm(driverId) {
  const d = de('drivers', 'id', driverId)[0];
  if (!d) { toast('Chofer no encontrado'); return; }
  const h = '<h3>Depósito de garantía — ' + esc(d.nombre) + '</h3>' +
  '<div class="small muted" style="margin-bottom:12px">Objetivo: ' + money(d.depositoObjetivo || 0) + ' · Saldo actual: ' + textoSaldoDeposito(desgloseDepositoChofer(d.id), money) + '</div>' +
  '<label class="f"><span>Movimiento</span><select id="dp_mov"><option value="pago">Pago (el chofer aporta)</option><option value="devolucion">Devolución parcial (le devolvemos)</option></select></label>' +
  '<label class="f"><span>Monto</span><input id="dp_monto" inputmode="decimal"></label>' +
  '<div class="two"><label class="f"><span>Fecha</span><input id="dp_fecha" type="date" value="' + iso(today()) + '"></label>' +
  '<label class="f"><span>Medio</span><select id="dp_medio"><option value="efectivo">Efectivo</option><option value="cuenta">En cuenta bancaria</option></select></label></div>' +
  '<label class="f"><span>Nota</span><input id="dp_nota"></label>' +
  '<div class="row"><button class="btn grow" onclick="saveDeposito(\'' + d.id + '\')">Guardar</button><button class="btn sec" onclick="driverForm(\'' + d.id + '\')">Cancelar</button></div>';
  openModal(h);
}
export async function saveDeposito(driverId) {
  const montoAbs = +val('dp_monto');
  if (!montoAbs || montoAbs <= 0) { toast('Poné el monto'); return; }
  const fecha = val('dp_fecha') || iso(today());
  const vigentes = tramosAlquilerVigentes(driverId, fecha);
  const car = vigentes.length === 1 ? de('cars', 'id', vigentes[0].carId)[0] : S.cars.find(c => c.choferId === driverId && c.tipo === 'alquiler' && !c.vendido);
  const datos = car ? datosAsignacionParaDeposito(car, fecha) : {};
  const base = { fecha, medio: val('dp_medio'), nota: val('dp_nota') };
  // La devolución sale del contrato que tiene la plata, aunque ya esté cerrado.
  const movs = val('dp_mov') === 'devolucion'
    ? movimientosDeSalida(driverId, montoAbs, base, { grupo: uid(), resto: datos, meta: { usuario: (S.user && S.user.email) || '' } })
    : [Object.assign({ driverId, monto: montoAbs, tipo: 'garantia' }, base, datos)];
  for (const m of movs) if (!(await save('depositos', Object.assign({ id: uid() }, m)))) return;
  closeModal(); toast('Registrado'); driverForm(driverId);
}
// Si el movimiento pagó una deuda, se borra junto con su cobro. true si era de esos (se haya podido o no).
async function borrarConSuCobro(dep) {
  const aplicacion = aplicacionDe('depositos', dep);
  if (aplicacion && await borrarAplicacion(aplicacion)) driverForm(dep.driverId);
  return Boolean(aplicacion);
}
export async function delDeposito(id) {
  const dep = de('depositos', 'id', id)[0];
  if (await borrarConSuCobro(dep)) return;
  if (await remove('depositos', id)) { toast('Pago borrado'); if (dep) driverForm(dep.driverId); }
}
export function semanaAdelantadaForm(driverId) {
  const d = de('drivers', 'id', driverId)[0];
  if (!d) { toast('Chofer no encontrado'); return; }
  const h = '<h3>Semana adelantada — ' + esc(d.nombre) + '</h3>' +
  '<div style="margin-bottom:12px">' + conExplicacion('<span class="small muted">Saldo actual: ' + money(saldoSemanaAdelantada(d.id)) + '</span>', 'En el alquiler es una garantía: no baja la deuda de cada semana y se usa al devolver el auto (en el saldo final). En la financiación se descuenta de las cuotas.') + '</div>' +
  '<div class="two"><label class="f"><span>Monto</span><input id="sa_monto" inputmode="decimal"></label>' +
  '<label class="f"><span>Fecha</span><input id="sa_fecha" type="date" value="' + iso(today()) + '"></label></div>' +
  '<label class="f"><span>Medio</span><select id="sa_medio"><option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option></select></label>' +
  '<label class="f"><span>Nota</span><input id="sa_nota" placeholder="ej: adelantó 2 semanas"></label>' +
  '<div class="row"><button class="btn grow" onclick="guardarSemanaAdelantada(\'' + d.id + '\')">Guardar</button><button class="btn sec" onclick="driverForm(\'' + d.id + '\')">Cancelar</button></div>';
  openModal(h);
}
export async function guardarSemanaAdelantada(driverId) {
  const monto = +val('sa_monto');
  if (!monto) { toast('Poné el monto'); return; }
  const o = { id: uid(), driverId, fecha: val('sa_fecha') || iso(today()), monto, tipo: 'semana_adelantada', medio: val('sa_medio'), nota: val('sa_nota') };
  if (await save('depositos', o)) { closeModal(); toast('Registrado'); driverForm(driverId); }
}
export function confirmarBorrarSemanaAdelantada(id) {
  const dep = de('depositos', 'id', id)[0];
  if (!dep) return;
  const h = '<h3>Borrar movimiento de semana adelantada</h3>' +
  '<div class="small muted" style="margin-bottom:14px">Esto va a borrar el movimiento de ' + money(Math.abs(dep.monto)) + ' del ' + esc(dep.fecha) + '. No se puede deshacer.</div>' +
  '<div class="row"><button class="btn danger grow" onclick="delSemanaAdelantada(\'' + id + '\')">Sí, borrar</button><button class="btn sec" onclick="driverForm(\'' + dep.driverId + '\')">Cancelar</button></div>';
  openModal(h);
}
export async function delSemanaAdelantada(id) {
  const dep = de('depositos', 'id', id)[0];
  if (await borrarConSuCobro(dep)) return;
  if (await remove('depositos', id)) { toast('Borrado'); if (dep) driverForm(dep.driverId); }
}
export async function fusionarDuplicadosLedger(driverId, tipo) {
  const grupos = gruposDuplicadosLedger(driverId, tipo);
  if (!grupos.length) { toast('No hay duplicados para fusionar'); return; }
  let n = 0;
  for (const g of grupos) {
    for (const x of g.slice(1)) { if (await remove('depositos', x.id)) n++; }
  }
  toast(n + ' movimiento' + (n === 1 ? '' : 's') + ' duplicado' + (n === 1 ? '' : 's') + ' fusionado' + (n === 1 ? '' : 's'));
  driverForm(driverId);
}
