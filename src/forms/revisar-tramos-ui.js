// Más → Historial de choferes → "Revisar tramos del historial" (solo administrador).
// Lista por auto los tramos superpuestos, abiertos de otro chofer, sin id o del historial viejo, el tramo
// actual guardado con otra fecha que el contrato, y los cobros que quedan del lado de otro chofer.
// También los contratos que se cerraron sin anotar la deuda, con la cuenta hecha, para anotarla.
// Cada arreglo se confirma, no borra nada, queda en la auditoría y se puede deshacer.
import { S } from '../state.js';
import { conExplicacion, explicacion } from '../explicacion.js';
import { esc, fdate, money, iso, today } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { save, auditarImportacion } from '../data.js';
import { isAdmin } from '../roles.js';
import { revisarTramos, textosDeMotivos,corregirTramo, marcarTramoRevisado, deshacerTramo, corregirInicioActivo, corregirInicioCerrado, imputarCobro, deshacerImputacionCobro, hayPendientes, reasignarCobro, deshacerCobro, anotarDeuda, deshacerDeudaAnotada } from '../revisar-tramos.js';
import { diaAnterior } from '../asignaciones.js';

const soloAdmin = () => { if (isAdmin()) return true; toast('Solo un administrador puede hacer esto', 'error'); return false; };
const meta = () => ({ usuario: (S.user && S.user.email) || '' });
const rango = (d, h) => fdate(d) + ' – ' + (h ? fdate(h) : 'hoy');
const carDe = id => S.cars.find(c => c.id === id);
// Cada botón guarda una sola cosa y vuelve a dibujar la lista; las fechas se piden en la pantalla de confirmar.
let pendiente = null;

// Contratos cerrados sin anotar la deuda: la cuenta a la vista. Se anota solo si el administrador lo confirma.
const cuentaDeuda = x => x.cuenta.semanas + (x.cuenta.semanas === 1 ? ' semana vencida ' : ' semanas vencidas ') + money(x.cuenta.debia) + ' − cobros ' + money(x.cuenta.cobrado) + (x.cuenta.ajustes ? ' − descuentos ' + money(x.cuenta.ajustes) : '') + ' = ' + money(x.cuenta.deuda);
function sinDeudaHtml(L) {
  const filas = L.flatMap(r => r.sinDeuda.map(x => ({ c: r.car, x })));
  if (!filas.length) return '';
  return conExplicacion('<div class="sec-t">Contratos cerrados sin anotar deuda</div>', 'Se cerraron sin dejar anotado lo que debía el chofer. La cuenta sale de las tarifas y los cobros de cada contrato, con las semanas vencidas hasta el día en que terminó. No se anota nada solo. Los que dan cero no aparecen.') + '<div class="card small">' +
    filas.map(({ c, x }) => '<div style="padding:6px 0;border-top:1px solid var(--line)"><span class="plate">' + esc(c.patente) + '</span> <b>' + esc(x.nombre) + '</b> ' + (x.desde ? fdate(x.desde) : '¿?') + ' – ' + fdate(x.hasta) +
      (x.cuenta.motivo ? '<div style="color:var(--warn)">No se puede calcular: ' + esc(x.cuenta.motivo) + '.</div>'
        : '<div>Debe ' + money(x.cuenta.deuda) + ' <span class="muted">(' + cuentaDeuda(x) + ')</span></div>' + x.cuenta.avisos.map(a => '<div style="color:var(--warn)">' + esc(a) + '</div>').join('') +
          '<div class="row" style="gap:6px;margin-top:4px"><button class="btn sec sm" onclick="confirmarRevisionTramo(\'anotar-deuda\',\'' + c.id + '\',\'' + esc(x.ref) + '\')">Anotar esta deuda</button></div>') + '</div>').join('') + '</div>';
}

export function revisarTramosView() {
  if (!soloAdmin()) return;
  const L = revisarTramos({ cars: S.cars, payments: S.payments, drivers: S.drivers, hoy: iso(today()) });
  const pend = L.filter(hayPendientes);
  let h = '<h3>Revisar tramos del historial</h3>' +
    explicacion('Tramos que vienen del historial viejo (cambios de chofer cargados desde la ficha, con la fecha en que se cargó el cambio), superpuestos o abiertos, y cobros que quedan del lado de otro chofer. Nada se borra; cada arreglo se puede deshacer.');
  if (!pend.length) h += '<div class="card small" style="color:var(--ok)">✓ No hay tramos ni cobros para revisar.</div>';
  pend.forEach(r => {
    const c = r.car;
    h += '<div class="card" style="margin-bottom:8px"><div class="row between"><b><span class="plate">' + esc(c.patente) + '</span></b><span class="small muted">' + esc(((S.drivers.find(d => d.id === c.choferId) || {}).nombre) || 'sin chofer') + (c.inicio ? ' desde ' + fdate(c.inicio) : '') + '</span></div>';
    r.tramos.forEach(t => {
      h += '<div class="small" style="padding:6px 0;border-top:1px solid var(--line)"><b>' + esc(t.nombre) + '</b> ' + rango(t.desde, t.hasta) + '<div style="color:var(--warn)">' + esc(textosDeMotivos(t.motivos).join('. ')) + '</div>' +
        t.superponeCon.map(o => '<div class="muted">También figura con ' + esc(o.nombre) + ' ' + rango(o.desde, o.hasta) + '</div>').join('') +
        '<div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap"><button class="btn sec sm" onclick="corregirTramoForm(\'' + c.id + '\',\'' + esc(t.ref) + '\')">Corregir fechas</button><button class="btn sec sm" onclick="confirmarRevisionTramo(\'revisado\',\'' + c.id + '\',\'' + esc(t.ref) + '\')">Marcar revisado</button></div></div>';
    });
    if (r.inicioDistinto) {
      const x = r.inicioDistinto;
      h += '<div class="small" style="padding:6px 0;border-top:1px solid var(--line)"><b>' + esc(x.nombre) + '</b>: el tramo actual está guardado desde ' + fdate(x.guardado) + ' (día del cambio) y el contrato empieza el ' + fdate(x.contrato) + '.' +
        '<div class="row" style="gap:6px;margin-top:4px"><button class="btn sec sm" onclick="confirmarRevisionTramo(\'inicio\',\'' + c.id + '\',\'' + esc(x.ref) + '\')">Usar el inicio del contrato</button></div></div>';
    }
    r.iniciosCerrados.forEach(x => {
      h += '<div class="small" style="padding:6px 0;border-top:1px solid var(--line)"><b>' + esc(x.nombre) + '</b>: el tramo cerrado está guardado ' + rango(x.guardado, x.hasta) + ' y su contrato empezó el ' + fdate(x.contrato) + '.' +
        '<div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap"><button class="btn sec sm" onclick="confirmarRevisionTramo(\'inicio-cerrado\',\'' + c.id + '\',\'' + esc(x.ref) + '\')">Usar el inicio del contrato</button><button class="btn sec sm" onclick="confirmarRevisionTramo(\'revisado\',\'' + c.id + '\',\'' + esc(x.ref) + '\')">Marcar revisado</button></div></div>';
    });
    r.sinImputar.forEach(x => {
      h += '<div class="small" style="padding:6px 0;border-top:1px solid var(--line)">Cobro de <b>' + esc(x.nombre) + '</b> del ' + fdate(x.pago.fecha) + ' por ' + money(x.pago.monto) + ': es de su contrato ya cerrado y no bajó el saldo de alquiler pasado a otras deudas (' + money(x.plan.pendiente) + ').' +
        (x.duda ? '<div style="color:var(--warn)">Se cargó el mismo día del cierre: antes de imputarlo fijate que no estuviera ya descontado en ese saldo.</div>' : '') +
        '<div class="row" style="gap:6px;margin-top:4px"><button class="btn sec sm" onclick="confirmarRevisionTramo(\'imputar\',\'' + c.id + '\',\'' + esc(x.tramo.ref) + '\',\'' + esc(x.pago.id) + '\')">Imputarlo a ese saldo</button></div></div>';
    });
    r.cobros.forEach(x => {
      const p = x.pago;
      h += '<div class="small" style="padding:6px 0;border-top:1px solid var(--line)">Cobro de <b>' + esc(((S.drivers.find(d => d.id === p.choferId) || {}).nombre) || 'chofer') + '</b> del ' + fdate(p.fecha) + ' por ' + money(p.monto) + ': ' + esc(x.motivo) + '.' +
        (x.tramoPropuesto ? '<div class="row" style="gap:6px;margin-top:4px"><button class="btn sec sm" onclick="confirmarRevisionTramo(\'cobro\',\'' + c.id + '\',\'' + esc(x.tramoPropuesto.id) + '\',\'' + esc(p.id) + '\')">Atarlo al tramo de su chofer (' + rango(x.tramoPropuesto.desde, x.tramoPropuesto.hasta) + ')</button></div>' : '<div class="muted">Su chofer no tiene un tramo con id en este auto: corré "Preparar asignaciones" primero.</div>') + '</div>';
    });
    h += '</div>';
  });
  h += sinDeudaHtml(L);
  const hechos = L.filter(r => r.corregidos.length);
  if (hechos.length) {
    h += '<div class="sec-t">Arreglos hechos (se pueden deshacer)</div><div class="card small">' + hechos.map(r => r.corregidos.map(x => x.tipo === 'tramo'
      ? '<div class="row between" style="padding:3px 0"><span><span class="plate">' + esc(r.car.patente) + '</span> ' + esc(x.nombre) + ' ' + rango(x.desde, x.hasta) + (x.revisado ? ' (revisado)' : x.antes ? ' (antes ' + rango(x.antes.desde, x.antes.hasta) + ')' : '') + '</span><button class="btn sec sm" onclick="confirmarRevisionTramo(\'deshacer\',\'' + r.car.id + '\',\'' + esc(x.ref) + '\')">Deshacer</button></div>'
      : x.tipo === 'deuda' ? '<div class="row between" style="padding:3px 0"><span><span class="plate">' + esc(r.car.patente) + '</span> deuda de ' + esc(x.nombre) + ' anotada: ' + money(x.cargo.monto) + '</span><button class="btn sec sm" onclick="confirmarRevisionTramo(\'deshacer-deuda\',\'' + r.car.id + '\',\'' + esc(x.cargo.id) + '\')">Deshacer</button></div>'
      : x.tipo === 'imputado' ? '<div class="row between" style="padding:3px 0"><span><span class="plate">' + esc(r.car.patente) + '</span> cobro del ' + fdate(x.pago.fecha) + ' ' + money(x.pago.monto) + ' imputado al saldo de alquiler</span><button class="btn sec sm" onclick="confirmarRevisionTramo(\'deshacer-imputar\',\'' + r.car.id + '\',\'\',\'' + esc(x.pago.id) + '\')">Deshacer</button></div>'
      : '<div class="row between" style="padding:3px 0"><span><span class="plate">' + esc(r.car.patente) + '</span> cobro del ' + fdate(x.pago.fecha) + ' ' + money(x.pago.monto) + ' reasignado</span><button class="btn sec sm" onclick="confirmarRevisionTramo(\'deshacer-cobro\',\'' + r.car.id + '\',\'\',\'' + esc(x.pago.id) + '\')">Deshacer</button></div>').join('')).join('') + '</div>';
  }
  h += '<button class="btn sec block" style="margin-top:10px" onclick="historialImportarView()">Volver</button>';
  openModal(h);
}

export function corregirTramoForm(carId, ref) {
  if (!soloAdmin()) return;
  const c = carDe(carId); if (!c) return;
  const r = revisarTramos({ cars: [c], payments: S.payments, drivers: S.drivers })[0];
  const t = r && r.tramos.find(x => x.ref === ref); if (!t) { revisarTramosView(); return; }
  // Propuesta: que termine el día antes de que empiece el chofer con quien se superpone.
  const otro = t.superponeCon.map(o => o.desde).filter(d => d && d > (t.desde || '')).sort()[0] || (c.inicio && c.choferId !== t.choferId ? c.inicio : '');
  const finPropuesto = otro ? diaAnterior(otro) : t.hasta;
  openModal('<h3>Corregir fechas del tramo</h3><div class="small muted" style="margin-bottom:8px"><span class="plate">' + esc(c.patente) + '</span> · ' + esc(t.nombre) + ' · hoy figura ' + rango(t.desde, t.hasta) + '</div>' +
    '<div class="two"><label class="f"><span>Desde</span><input id="rt_desde" type="date" value="' + esc(t.desde) + '"></label><label class="f"><span>Hasta</span><input id="rt_hasta" type="date" value="' + esc(finPropuesto || '') + '"></label></div>' +
    '<div class="small muted" style="margin-bottom:8px">No se borra nada: se guardan las fechas anteriores para poder deshacer.</div>' +
    '<button class="btn block" onclick="confirmarRevisionTramo(\'fechas\',\'' + c.id + '\',\'' + esc(ref) + '\')">Guardar fechas</button>' +
    '<button class="btn sec block" style="margin-top:8px" onclick="revisarTramosView()">Cancelar</button>');
}

// Pantalla de confirmación y guardado de cada arreglo.
export async function confirmarRevisionTramo(accion, carId, ref, pagoId) {
  if (!soloAdmin()) return;
  const c = carDe(carId); if (!c) return;
  const datos = { payments: S.payments, drivers: S.drivers };
  let col, obj, texto, detalle = [];
  try {
    if (accion === 'fechas') {
      const desde = (document.getElementById('rt_desde') || {}).value || '', hasta = (document.getElementById('rt_hasta') || {}).value || '';
      col = 'cars'; obj = corregirTramo(c, ref, { desde, hasta }, meta()); texto = c.patente + ': tramo corregido a ' + rango(desde, hasta);
      pendiente = null; // se guarda directo: la pantalla anterior ya era la confirmación
    } else if (accion === 'revisado') { col = 'cars'; obj = marcarTramoRevisado(c, ref, meta()); texto = c.patente + ': tramo marcado como revisado'; }
    else if (accion === 'inicio') { col = 'cars'; obj = corregirInicioActivo(c, meta()); texto = c.patente + ': el tramo actual empieza el ' + fdate(c.inicio); }
    else if (accion === 'inicio-cerrado') { col = 'cars'; obj = corregirInicioCerrado(c, ref, meta()); const h = obj.historialChoferes.find(x => x.id === ref); texto = c.patente + ': el tramo cerrado queda ' + rango(h.desde, h.hasta); }
    else if (accion === 'imputar') {
      const p = S.payments.find(x => x.id === pagoId), r = imputarCobro(c, p, { payments: S.payments, drivers: S.drivers, hoy: iso(today()) }, meta());
      col = 'payments'; obj = r.obj; texto = c.patente + ': el cobro del ' + fdate(p.fecha) + ' de ' + money(p.monto) + ' ' + r.plan.texto + '; quedan ' + money(r.plan.pendiente - r.plan.aplica) + (r.plan.aviso ? '. Ojo: ' + r.plan.aviso : '');
    } else if (accion === 'deshacer-imputar') { const p = S.payments.find(x => x.id === pagoId); col = 'payments'; obj = deshacerImputacionCobro(p); texto = c.patente + ': se deshizo la imputación del cobro del ' + fdate(p.fecha); }
    else if (accion === 'deshacer') { col = 'cars'; obj = deshacerTramo(c, ref); texto = c.patente + ': se deshizo la corrección del tramo'; }
    else if (accion === 'cobro') { const p = S.payments.find(x => x.id === pagoId); col = 'payments'; obj = reasignarCobro(p, ref, meta()); texto = c.patente + ': cobro del ' + fdate(p.fecha) + ' de ' + money(p.monto) + ' atado al tramo de su chofer'; }
    else if (accion === 'deshacer-cobro') { const p = S.payments.find(x => x.id === pagoId); col = 'payments'; obj = deshacerCobro(p); texto = c.patente + ': se deshizo la reasignación del cobro del ' + fdate(p.fecha); }
    else if (accion === 'anotar-deuda') {
      const r = anotarDeuda(c, ref, datos, meta());
      col = 'drivers'; obj = r.driver; texto = c.patente + ': deuda de ' + money(r.cargo.monto) + ' anotada a ' + r.x.nombre + ' por el contrato ' + rango(r.x.desde, r.x.hasta);
      detalle = [cuentaDeuda(r.x), 'Queda en sus "Cuotas / otras deudas" como saldo de alquiler. Los pagos de ese contrato que entren después la bajan.'].concat(r.x.cuenta.avisos.map(a => '⚠ ' + a));
    } else if (accion === 'deshacer-deuda') { const r = deshacerDeudaAnotada(c, ref, datos); col = 'drivers'; obj = r.driver; texto = c.patente + ': se saca la deuda de ' + money(r.cargo.monto) + ' anotada a ' + (r.driver.nombre || 'su chofer'); }
    else return;
  } catch (e) { toast(e.message, 'error'); return; }
  // El texto va en la clave: si los números cambiaron desde la vista previa, se vuelve a mostrar.
  const clave = [accion, carId, ref, pagoId || '', texto].join('|');
  if (accion !== 'fechas' && pendiente !== clave) {
    pendiente = clave;
    openModal('<h3>Confirmar</h3><div class="card small">' + esc(texto) + detalle.map(x => '<div style="margin-top:6px">' + esc(x) + '</div>').join('') + '</div><div class="small muted" style="margin:8px 0">No se borra nada y se puede deshacer.</div>' +
      '<button class="btn block" onclick="confirmarRevisionTramo(\'' + accion + '\',\'' + carId + '\',\'' + esc(ref) + '\',\'' + esc(pagoId || '') + '\')">Confirmar</button>' +
      '<button class="btn sec block" style="margin-top:8px" onclick="revisarTramosView()">Cancelar</button>');
    return;
  }
  pendiente = null;
  if (await save(col, obj)) { auditarImportacion(texto, 'revision_tramos'); toast('Listo: ' + texto, 'ok'); }
  revisarTramosView();
}
