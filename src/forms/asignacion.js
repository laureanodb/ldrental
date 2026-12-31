import { OPCION_NUEVO_CHOFER } from './chofer-rapido.js';
import { rolDeAuto, rolDeAutoMin, esComprador } from '../personas.js';
import { casillaComprador, mostrarCasillaComprador, aplicarCasillaComprador } from './personas-ui.js';
import { S } from '../state.js';
import { val, uid, iso, today, esc, money } from '../utils.js';
import { save } from '../data.js';
import { carById, driverName } from '../calc.js';
import { openModal, toast } from '../modal.js';
import { cerrarYGuardar, textoSaldoPasado, unaALaVez } from '../cierre.js';
import { abrirTramo, errorInicioNuevo, esAlquilerVigente, sinContratoAnterior } from '../../supabase/functions/_shared/cierre-contrato.js';
import { carForm, actualizarHistorialMonto } from './car.js';
import { driverForm } from './driver.js';
import { de } from '../memo.js';
import { avisoAlquilerBajo } from './corregir-montos.js';
import { bienvenidaForm } from './bienvenida.js';
import { cajaLicencia } from './aviso-licencia.js';

function campos(prefix, tipo, c) {
  return '<label class="f"><span>Tipo</span><select id="' + prefix + '_tipo" onchange="onAsignacionTipo(\'' + prefix + '\')"><option value="alquiler"' + (tipo === 'alquiler' ? ' selected' : '') + '>Alquiler</option><option value="financiado"' + (tipo === 'financiado' ? ' selected' : '') + '>Financiado</option></select></label>' +
  '<div id="' + prefix + '_finbox" class="two" style="display:' + (tipo === 'financiado' ? '' : 'none') + '"><label class="f"><span>Total a pagar (USD)</span><input id="' + prefix + '_total" inputmode="decimal" value="' + esc((c && c.total) || '') + '" oninput="calcularCuotaAsignacion(\'' + prefix + '\')"></label>' +
  '<label class="f"><span>Cantidad de cuotas</span><input id="' + prefix + '_cuotas" inputmode="numeric" value="' + esc((c && c.cuotas) || '') + '" oninput="calcularCuotaAsignacion(\'' + prefix + '\')"></label></div>' +
  '<label class="f"><span id="' + prefix + '_lblmonto">' + (tipo === 'financiado' ? 'Cuota semanal (USD)' : 'Alquiler semanal') + '</span><input id="' + prefix + '_monto" inputmode="decimal" value="' + esc((c && (c.monto || (tipo === 'alquiler' ? c.valorSemanal : ''))) || '') + '" oninput="this.dataset.touched=1"></label>' +
  '<label class="f"><span>Fecha de inicio <small>desde acá se cuenta la deuda</small></span><input id="' + prefix + '_inicio" type="date" value="' + esc((c && c.choferId && c.inicio) || iso(today())) + '"></label>' +
  casillaComprador(prefix, tipo);
}
export function onAsignacionTipo(prefix) {
  const t = val(prefix + '_tipo');
  mostrarCasillaComprador(prefix, t);
  const lbl = document.getElementById(prefix + '_lblpersona'); if (lbl) lbl.textContent = rolDeAuto(t);
  document.getElementById(prefix + '_finbox').style.display = t === 'financiado' ? '' : 'none';
  document.getElementById(prefix + '_lblmonto').textContent = t === 'financiado' ? 'Cuota semanal (USD)' : 'Alquiler semanal';
}
export function calcularCuotaAsignacion(prefix) {
  const m = document.getElementById(prefix + '_monto'); if (!m || m.dataset.touched) return;
  const t = +val(prefix + '_total'), n = +val(prefix + '_cuotas');
  if (t && n) m.value = Math.round(t / n);
}

/* Le da el auto `c` a `choferId` con un contrato nuevo (o corrige el que ya tiene). Antes cierra lo que haya que
   cerrar: el otro auto del chofer nuevo y el contrato de quien tenía este. Si algo falla no sigue y avisa qué quedó
   hecho; repetirlo es seguro. Devuelve el texto de lo que se cerró, o null si no se asignó. */
async function asignarContrato(c, choferId, { tipo, monto, inicio, total, cuotas }) {
  const hoy = iso(today());
  const cierra = c.choferId && (c.choferId !== choferId || (esAlquilerVigente(c) && tipo !== 'alquiler'));
  const mal = cierra && c.choferId !== choferId ? errorInicioNuevo(c, inicio, hoy) : '';
  if (mal) { toast(mal, 'error'); return null; }
  let hecho = '';
  for (const anterior of S.cars.filter(x => x.choferId === choferId && !x.vendido && x.id !== c.id)) {
    const r = await cerrarYGuardar(anterior);
    if (!r) return null;
    hecho += ' ' + (anterior.patente || 'Su otro auto') + ' quedó Disponible.' + textoSaldoPasado(r);
  }
  const nuevo = {
    choferId, tipo, monto, inicio, total, cuotas,
    montoHistorial: actualizarHistorialMonto(c, monto), valorSemanal: tipo === 'alquiler' ? monto : (+c.valorSemanal || 0),
  };
  const abrir = limpio => Object.assign({}, limpio, nuevo, { historialChoferes: abrirTramo(limpio, { id: uid(), choferId, desde: inicio }), disponibleDesde: '' });
  let ok;
  if (cierra) {
    const r = await cerrarYGuardar(c, { inicioNuevo: inicio, armar: abrir });
    ok = Boolean(r); hecho += textoSaldoPasado(r);
  } else {
    // Mismo chofer: se corrige su contrato. Auto libre: el contrato nuevo no hereda nada del último que tuvo.
    ok = await save('cars', c.choferId ? Object.assign({}, c, nuevo) : abrir(Object.assign({}, c, sinContratoAnterior())));
  }
  if (ok) return hecho;
  if (hecho) toast('No se asignó ' + (c.patente || 'el auto') + ' a ' + driverName(choferId) + '. Lo que sí quedó hecho:' + hecho + ' Probá de nuevo.', 'error');
  return null;
}

export function asignarChoferForm(carId) {
  const c = carById(carId);
  if (!c) { toast('Auto no encontrado'); return; }
  const drivers = S.drivers.filter(d => !d.inactivo && !d.prospecto).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  const tipo = c.tipo === 'financiado' ? 'financiado' : 'alquiler';
  const h = '<h3>Asignar ' + rolDeAutoMin(c) + ' — ' + esc(c.patente) + '</h3>' +
  '<label class="f"><span id="ac_lblpersona">' + rolDeAuto(tipo) + '</span><select id="ac_chofer" data-orig="' + esc(c.choferId || '') + '" data-prev="' + esc(c.choferId || '') + '" onchange="if(nuevoChoferDesde(this))return;this.dataset.prev=this.value;avisarLicencia(this);if(this.value!==this.dataset.orig)document.getElementById(\'ac_inicio\').value=\'' + iso(today()) + '\'"><option value="">Elegir persona</option>' + OPCION_NUEVO_CHOFER + drivers.map(d => '<option value="' + d.id + '"' + (c.choferId === d.id ? ' selected' : '') + '>' + esc(d.nombre) + (esComprador(d) ? ' (comprador)' : '') + '</option>').join('') + '</select></label>' +
  cajaLicencia('ac_chofer', c.choferId) +
  campos('ac', tipo, c) +
  '<div class="row" style="margin-top:14px"><button class="btn grow" onclick="guardarAsignacionChofer(\'' + c.id + '\')">Asignar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>';
  openModal(h);
}
export async function guardarAsignacionChofer(carId) {
  const c = carById(carId); if (!c) return;
  const choferId = val('ac_chofer');
  if (!choferId) { toast('Elegí ' + (val('ac_tipo') === 'financiado' ? 'un comprador' : 'un chofer')); return; }
  const bajoAc = avisoAlquilerBajo(val('ac_tipo'), +val('ac_monto') || 0); if (bajoAc) { toast(bajoAc); return; }
  const tipo = val('ac_tipo'), fin = tipo === 'financiado';
  await unaALaVez('contrato' + carId, async () => {
    const hecho = await asignarContrato(c, choferId, {
      tipo, monto: +val('ac_monto') || 0, inicio: val('ac_inicio') || iso(today()),
      total: fin ? (+val('ac_total') || 0) : (c.total || 0), cuotas: fin ? (+val('ac_cuotas') || 0) : (c.cuotas || 0),
    });
    if (hecho === null) return;
    await aplicarCasillaComprador('ac', choferId, tipo); toast(rolDeAuto(tipo) + ' asignado: ' + driverName(choferId) + '.' + hecho, 'ok'); bienvenidaForm(carId);
  });
}
export async function quitarChofer(carId) {
  const c = carById(carId); if (!c || !c.choferId) return;
  const r = await unaALaVez('contrato' + carId, () => cerrarYGuardar(c));
  if (r) { toast('Chofer desasignado.' + textoSaldoPasado(r), 'ok'); carForm(carId); }
}

export function asignarAutoForm(driverId) {
  const d = de('drivers', 'id', driverId)[0];
  if (!d) { toast('Chofer no encontrado'); return; }
  const disponibles = S.cars.filter(c => c.tipo === 'disponible' && !c.vendido).sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  if (!disponibles.length) { toast('No hay autos disponibles para asignar'); return; }
  const h = '<h3>Asignar auto — ' + esc(d.nombre) + '</h3>' +
  cajaLicencia('aa_chofer', d.id) +
  '<label class="f"><span>Auto</span><select id="aa_auto" onchange="onAsignarAutoElegido()"><option value="">Elegir auto</option>' + disponibles.map(c => '<option value="' + c.id + '">' + esc(c.patente) + (+c.valorSemanal ? ' · ' + money(c.valorSemanal) + '/semana' : '') + '</option>').join('') + '</select></label>' +
  campos('aa', 'alquiler', null) +
  '<div class="row" style="margin-top:14px"><button class="btn grow" onclick="guardarAsignacionAuto(\'' + d.id + '\')">Asignar</button><button class="btn sec" onclick="driverForm(\'' + d.id + '\')">Cancelar</button></div>';
  openModal(h);
}
export function onAsignarAutoElegido() {
  const c = S.cars.find(x => x.id === val('aa_auto'));
  const m = document.getElementById('aa_monto');
  if (!c || !m || m.dataset.touched || val('aa_tipo') !== 'alquiler') return;
  m.value = +c.valorSemanal || '';
}
export async function guardarAsignacionAuto(driverId) {
  const carId = val('aa_auto');
  if (!carId) { toast('Elegí un auto'); return; }
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  const bajoAa = avisoAlquilerBajo(val('aa_tipo'), +val('aa_monto') || 0); if (bajoAa) { toast(bajoAa); return; }
  const tipo = val('aa_tipo'), fin = tipo === 'financiado';
  await unaALaVez('contrato' + carId, async () => {
    const hecho = await asignarContrato(c, driverId, {
      tipo, monto: +val('aa_monto') || 0, inicio: val('aa_inicio') || iso(today()),
      total: fin ? (+val('aa_total') || 0) : 0, cuotas: fin ? (+val('aa_cuotas') || 0) : 0,
    });
    if (hecho === null) return;
    await aplicarCasillaComprador('aa', driverId, tipo); toast('Auto asignado: ' + (c.patente || '') + '.' + hecho, 'ok'); bienvenidaForm(c.id, 'chofer');
  });
}
export async function quitarAutoDeChofer(driverId, carId) {
  const c = de('cars', 'id', carId)[0]; if (!c || c.choferId !== driverId) return;
  const r = await unaALaVez('contrato' + carId, () => cerrarYGuardar(c));
  if (r) { toast('Auto desasignado.' + textoSaldoPasado(r), 'ok'); driverForm(driverId); }
}
