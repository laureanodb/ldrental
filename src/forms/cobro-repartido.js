// Cobro repartido: una sola transferencia (o pago en efectivo) que se reparte en partes:
// semana de alquiler, depósito, semana adelantada, cuotas / otras deudas, multas y devolución de adelanto.
// Cada parte se guarda donde corresponde (cobros o depósitos), todas con el mismo grupoCobro, el medio
// de pago y las observaciones. Lo que va a "otras deudas" o multas no baja el alquiler, ni al revés.
import { S } from '../state.js';
import { val, uid, iso, today, esc, money } from '../utils.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { calc, driverName, deudaPorTipo, isContract } from '../calc.js';
import { planAplicacion, registrarCobroAplicado } from '../cobro-aplicar.js';
import { idAsignacionActiva, asignacionActiva } from '../asignaciones.js';
import { estadoDepositoTramo } from '../depositos-contrato.js';
import { METODOS_PAGO } from '../constants.js';
import { canVerFinanzas } from '../roles.js';

export const PARTES_COBRO = [
  ['alquiler', 'Semana de alquiler'], ['deposito', 'Depósito'], ['semana', 'Semana adelantada'],
  ['otras', 'Cuotas / otras deudas'], ['multas', 'Multas'], ['adelanto', 'Devolución de adelanto'],
];
const num = v => +String(v || '').replace(/\./g, '').replace(',', '.') || 0;

export function cobroRepartidoForm(carId) {
  if (!canVerFinanzas()) { toast('Tu usuario no puede registrar cobros', 'error'); return; }
  const cars = S.cars.filter(c => c.choferId && !c.vendido && isContract(c)).sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  const c = cars.find(x => x.id === carId) || cars[0];
  if (!c) { toast('No hay autos con chofer para cobrar', 'error'); return; }
  const t = deudaPorTipo(c.choferId);
  const debe = { alquiler: c.tipo === 'alquiler' ? calc(c).debt : 0, otras: t.otras, multas: t.multas, adelanto: t.adelantos };
  // Depósito del contrato (solo alquiler): cuánto falta, aparte de la deuda.
  const dep = c.tipo === 'alquiler' ? estadoDepositoTramo(asignacionActiva(c)) : null;
  const nota = { deposito: dep && dep.acordado ? (dep.falta > 0 ? 'falta ' + money(dep.falta) + ' de ' + money(dep.acordado) : 'completo') : '' };
  openModal('<h3>Cobro repartido</h3>' +
    '<div class="small muted" style="margin-bottom:10px">Una sola transferencia repartida en partes. Cada parte se guarda en su lugar: lo que va a otras deudas o multas no baja el alquiler.</div>' +
    '<label class="f"><span>Auto</span><select id="cr_car" onchange="cobroRepartidoForm(this.value)">' + cars.map(x => '<option value="' + x.id + '"' + (x.id === c.id ? ' selected' : '') + '>' + esc(x.patente) + ' · ' + esc(driverName(x.choferId)) + '</option>').join('') + '</select></label>' +
    '<div class="two"><label class="f"><span>Fecha</span><input id="cr_fecha" type="date" value="' + iso(today()) + '"></label>' +
    '<label class="f"><span>Medio de pago</span><select id="cr_metodo">' + METODOS_PAGO.map(x => '<option value="' + x[0] + '"' + (x[0] === 'transferencia' ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div>' +
    PARTES_COBRO.filter(([k]) => k !== 'alquiler' || c.tipo === 'alquiler').map(([k, l]) => '<div class="row between" style="gap:8px;margin-bottom:6px"><label for="cr_' + k + '" style="flex:1">' + l + (debe[k] > 0 ? ' <span class="small muted">(debe ' + money(debe[k]) + ')</span>' : nota[k] ? ' <span class="small muted" id="cr_falta_' + k + '">(' + nota[k] + ')</span>' : '') + '</label>' +
      '<input id="cr_' + k + '" class="cr_parte" inputmode="decimal" placeholder="0" style="max-width:140px" oninput="sumarCobroRepartido()"></div>').join('') +
    '<div class="row between" style="margin:8px 0;padding-top:8px;border-top:1px solid var(--line)"><b>Total de la transferencia</b><b id="cr_total">' + money(0) + '</b></div>' +
    '<label class="f"><span>Observaciones <small>opcional</small></span><input id="cr_nota" placeholder="ej: transferencia del viernes, incluye 2 cuotas"></label>' +
    '<div class="row"><button class="btn grow" onclick="guardarCobroRepartido(\'' + c.id + '\')">Guardar cobro</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>');
}
export function sumarCobroRepartido() {
  const tot = [...document.querySelectorAll('.cr_parte')].reduce((a, i) => a + num(i.value), 0);
  const el = document.getElementById('cr_total'); if (el) el.textContent = money(tot);
}
// Lee las partes del formulario: { alquiler, deposito, semana, otras, multas, adelanto }.
export function partesDelFormulario() {
  return Object.fromEntries(PARTES_COBRO.map(([k]) => [k, num((document.getElementById('cr_' + k) || {}).value)]));
}
export async function guardarCobroRepartido(carId) {
  const c = de('cars', 'id', carId)[0]; if (!c || !c.choferId) return;
  const P = partesDelFormulario();
  const total = Object.values(P).reduce((a, x) => a + x, 0);
  if (!total) { toast('Poné el monto de al menos una parte', 'error'); return; }
  const fecha = val('cr_fecha') || iso(today()), metodo = val('cr_metodo'), nota = val('cr_nota').trim();
  // Las multas se pagan enteras: si el monto no cierra justo con multas pendientes, se avisa antes de guardar.
  if (P.multas) {
    const pl = planAplicacion(c, P.multas, 'multa');
    if (pl.sobra > 0) { toast('Con ' + money(P.multas) + ' no se pagan multas enteras: sobran ' + money(pl.sobra) + '. Ajustá el monto de Multas.', 'error'); return; }
  }
  const grupoCobro = uid(), asignacionId = idAsignacionActiva(c);
  const base = { id: '', carId: c.id, choferId: c.choferId, fecha, metodo, nota, depositado: false, grupoCobro };
  if (asignacionId) base.asignacionId = asignacionId;
  let ok = true;
  const cobro = async (tipo, monto) => { if (ok && monto > 0) ok = Boolean(await save('payments', Object.assign({}, base, { id: uid(), tipo, monto }))); };
  // La parte depósito queda atada al contrato (auto + tramo); la semana adelantada sigue siendo del chofer.
  const delContrato = c.tipo === 'alquiler' ? Object.assign({ carId: c.id }, asignacionId ? { asignacionId } : {}) : {};
  const deposito = async (tipo, monto) => { if (ok && monto > 0) ok = Boolean(await save('depositos', Object.assign({ id: uid(), driverId: c.choferId, fecha, monto, tipo, nota: nota || 'Cobro repartido', metodo, grupoCobro }, tipo === 'garantia' ? delContrato : {}))); };
  await cobro(c.tipo === 'alquiler' ? 'alquiler' : 'cuota', P.alquiler);
  await cobro('cargo', P.otras);
  await deposito('garantia', P.deposito);
  await deposito('semana_adelantada', P.semana);
  if (ok && P.multas) ok = (await registrarCobroAplicado(c, P.multas, 'multa', { fecha, metodo, nota, grupoCobro })).length > 0;
  if (ok && P.adelanto) ok = (await registrarCobroAplicado(c, P.adelanto, 'adelanto', { fecha, metodo, nota, grupoCobro })).length > 0;
  if (!ok) { toast('Se guardó una parte del cobro y otra no. Revisá los cobros de ' + driverName(c.choferId) + ' antes de volver a cargarlo.', 'error'); return; }
  closeModal();
  toast('Cobro de ' + money(total) + ' repartido y guardado', 'ok');
  if (window.render) window.render();
}
