// Acciones sobre un auto fuera del formulario principal: valor semanal, favorito, venta,
// cronograma de cuotas, accesorios, QR, km, taller y ajuste por inflación.
import { telWa } from '../telefono.js';
import { conExplicacion, explicacion } from '../explicacion.js';
import { $, val, uid, iso, today, esc, fdate, money, moneyUSD, parse, days } from '../utils.js';
import { driverName, badge, cronogramaCuotas } from '../calc.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save, remove } from '../data.js';
import { purgeFiles } from '../files.js';
import { inflacionAcumulada } from '../inflacion.js';
import { settings } from '../settings.js';
import { avisoAlquilerBajo } from './corregir-montos.js';
import { de } from '../memo.js';
import { actualizarHistorialMonto, actualizarHistorialTaller, carForm, actualizarHistorialChoferes } from './car.js';
import { cerrarYGuardar, textoSaldoPasado, avisoSaldoAPasar, unaALaVez } from '../cierre.js';
import { esAlquilerVigente } from '../../supabase/functions/_shared/cierre-contrato.js';
import { esCobroConDeposito } from '../../supabase/functions/_shared/depositos.js';
import { motivoKmRaro, ultimaLecturaKm } from '../km.js';
import { tarifasContrato, tarifaEnFecha, agregarTarifa, tieneTramos } from '../../supabase/functions/_shared/tarifas.js';

export function valorSemanalRow(c, volver) {
  const fin = c.tipo === 'financiado', alq = c.tipo === 'alquiler';
  const v = (alq || fin) ? +c.monto || 0 : +c.valorSemanal || 0;
  const label = fin ? 'Cuota semanal' : alq ? 'Alquiler semanal' : 'Valor semanal de alquiler';
  // Historial de la tarifa: solo los cambios de monto (si dos tarifas seguidas tienen el mismo monto, va la primera).
  const cambios = alq && c.inicio && tieneTramos(c) ? tarifasContrato(c).filter((t, i, L) => !i || +t.monto !== +L[i - 1].monto) : [];
  const historial = cambios.length > 1 ? '<div class="tarifas-hist small muted">' + cambios.map((t, i) => '<div class="row between"><span>' + (i ? 'Desde ' : 'Al empezar, ') + fdate(t.desde) + '</span><span>' + money(t.monto) + '</span></div>').join('') + '</div>' : '';
  return '<div class="valor-semanal"><div class="row between" style="gap:10px"><div><div class="small muted">' + label + '</div>' +
    '<b class="valor-semanal-n">' + (v ? (fin ? moneyUSD(v) : money(v)) : '<span class="muted">Sin cargar</span>') + '</b></div>' +
    (fin ? '' : alq && c.inicio && c.choferId ? '<button class="btn sec sm" onclick="actualizarTarifaForm(\'' + c.id + '\')">Actualizar tarifa</button>' : '<button class="btn sec sm" onclick="valorSemanalForm(\'' + c.id + '\',\'' + volver + '\')">' + (v ? 'Editar' : 'Cargar') + '</button>') + '</div>' + historial + '</div>';
}
function semanasCorridas(c) {
  if (c.tipo !== 'alquiler' || !c.inicio || !c.monto) return 0;
  const d = days(parse(c.inicio), today());
  return d < 0 ? 0 : Math.floor(d / 7) + 1;
}
export function valorSemanalForm(carId, volver) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  const alq = c.tipo === 'alquiler';
  const semanas = semanasCorridas(c);
  openModal('<h3>Valor semanal — ' + esc(c.patente) + '</h3>' +
    '<label class="f"><span>Alquiler semanal ($)</span><input id="vs_monto" inputmode="decimal" value="' + esc((alq ? c.monto : c.valorSemanal) || '') + '"></label>' +
    '<div class="small muted" style="margin:-4px 0 12px">' + (alq
      ? 'Es lo que paga ' + esc(driverName(c.choferId)) + ' por semana.'
      : 'Es el precio de referencia del auto. Cuando se lo asignes a un chofer, se propone solo como monto del alquiler.') + '</div>' +
    (semanas ? '<label class="chk"><input type="checkbox" id="vs_desdeAhora" checked><span>Aplicar desde la semana que viene (las ' + semanas + ' semanas ya corridas quedan con el valor anterior)</span></label>' +
      '<div class="small muted" style="margin:-4px 0 12px">Destildalo solo si estás corrigiendo un monto mal cargado desde el principio.</div>' : '') +
    '<div class="row" style="margin-top:14px"><button class="btn grow" onclick="guardarValorSemanal(\'' + c.id + '\',\'' + volver + '\')">Guardar</button>' +
    '<button class="btn sec" onclick="volverDeValorSemanal(\'' + c.id + '\',\'' + volver + '\')">Cancelar</button></div>');
}
export function volverDeValorSemanal(carId, volver) {
  if (volver === 'auto') carForm(carId); else window.driverForm(volver);
}
export async function guardarValorSemanal(carId, volver) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  const nuevo = +val('vs_monto') || 0;
  if (!nuevo) { toast('Cargá el valor semanal'); return; }
  const bajoAlq = avisoAlquilerBajo('alquiler', nuevo); if (bajoAlq) { toast(bajoAlq); return; }
  let o;
  if (c.tipo === 'alquiler') {
    const semanas = semanasCorridas(c);
    const chk = document.getElementById('vs_desdeAhora');
    const hoy = iso(today());
    // Tarifa por tramos: el valor nuevo rige desde la semana que viene y las semanas ya corridas
    // quedan con la tarifa que tenían (sin ajustes de deuda para compensar).
    let campos;
    if (chk && chk.checked && semanas) {
      const prox = parse(c.inicio); prox.setDate(prox.getDate() + semanas * 7);
      campos = agregarTarifa(c, nuevo, iso(prox), hoy);
      campos.monto = nuevo; // es la tarifa que se va a cobrar: la ven el portal, los avisos y WhatsApp
    } else {
      // Corrección de un monto mal cargado: se corrige la tarifa vigente (si hay una sola, todas las semanas).
      const L = tarifasContrato(c);
      campos = agregarTarifa(c, nuevo, L.length ? L[L.length - 1].desde : c.inicio, hoy);
      if (L.length <= 1) campos.tarifas = [{ desde: c.inicio, monto: nuevo }];
    }
    o = Object.assign({}, c, campos, { valorSemanal: nuevo, montoHistorial: actualizarHistorialMonto(c, nuevo) });
  } else {
    o = Object.assign({}, c, { valorSemanal: nuevo });
  }
  if (!(await save('cars', o))) return;
  toast('Valor semanal guardado');
  volverDeValorSemanal(carId, volver);
}

/* ---------- Actualizar tarifa (alquiler) ----------
   Agrega una tarifa nueva con su fecha "desde" sin pisar las anteriores: cada semana del contrato
   se cobra con la tarifa que regía cuando empezó esa semana. */
export function actualizarTarifaForm(carId) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  if (c.tipo !== 'alquiler' || !c.inicio) { toast('Solo los autos alquilados con fecha de inicio tienen tarifa semanal', 'error'); return; }
  const L = tarifasContrato(c);
  const corte = c.corteDeuda && c.corteDeuda.inicio === c.inicio ? c.corteDeuda : null;
  openModal('<h3>Actualizar tarifa — ' + esc(c.patente) + '</h3>' +
    '<div style="margin-bottom:10px">' + conExplicacion('<span class="small muted">' + esc(driverName(c.choferId) || 'Sin chofer') + ' · contrato desde ' + fdate(c.inicio) + '</span>', 'La tarifa nueva rige desde la fecha que pongas; las semanas anteriores siguen con la que tenían.') + '</div>' +
    '<div class="card" style="margin-bottom:10px"><div class="small muted" style="margin-bottom:4px">Tarifas de este contrato</div>' +
    L.map((t, i) => '<div class="row between small" style="padding:3px 0"><span>Desde ' + fdate(t.desde) + (i === 0 ? ' (inicio)' : '') + '</span><span><b>' + money(t.monto) + '</b>' +
      (L.length > 1 && i > 0 ? ' <button class="btn danger sm" style="margin-left:6px" onclick="confirmDel(this,()=>quitarTarifa(\'' + c.id + '\',\'' + t.desde + '\'))">Quitar</button>' : '') + '</span></div>').join('') + '</div>' +
    conExplicacion('<div class="two"><label class="f"><span>Tarifa semanal nueva ($)</span><input id="tf_monto" inputmode="decimal"></label>' +
    '<label class="f"><span>Vigente desde</span><input id="tf_desde" type="date" value="' + iso(today()) + '"></label></div>', 'Si ponés la fecha de inicio del contrato, corregís la tarifa inicial. Si ya hay una tarifa con esa misma fecha, se reemplaza.', 'campo') +
    (corte ? '<div class="small" style="color:var(--warn);margin-bottom:10px">Ojo: la deuda se puso en cero el ' + fdate(corte.fecha) + '. Un cambio con fecha anterior a ese día no cambia lo que se perdonó.</div>' : '') +
    '<div id="tf_prev" class="small muted" style="margin-bottom:10px"></div>' +
    '<div class="row"><button class="btn grow" onclick="guardarTarifa(\'' + c.id + '\')">Guardar tarifa</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
export async function guardarTarifa(carId) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  const monto = +String(val('tf_monto')).replace(/\./g, '').replace(',', '.');
  const desde = val('tf_desde');
  if (!monto || monto <= 0) { toast('Poné la tarifa nueva', 'error'); return; }
  if (!desde) { toast('Poné desde cuándo rige', 'error'); return; }
  if (desde < c.inicio) { toast('La fecha no puede ser anterior al inicio del contrato (' + fdate(c.inicio) + ')', 'error'); return; }
  const bajo = avisoAlquilerBajo('alquiler', monto); if (bajo) { toast(bajo, 'error'); return; }
  const campos = agregarTarifa(c, monto, desde, iso(today()));
  const o = Object.assign({}, c, campos, { valorSemanal: campos.monto, montoHistorial: actualizarHistorialMonto(c, campos.monto) });
  if (!(await save('cars', o))) return;
  toast('Tarifa guardada: ' + money(monto) + ' desde el ' + fdate(desde), 'ok');
  carForm(carId);
}
export async function quitarTarifa(carId, desde) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  const L = tarifasContrato(c);
  if (L.length <= 1 || desde === L[0].desde) return;
  const tarifas = L.filter(t => t.desde !== desde);
  const nuevo = Object.assign({}, c, { tarifas, tarifasInicio: c.inicio });
  const monto = tarifaEnFecha(nuevo, iso(today()));
  if (await save('cars', Object.assign(nuevo, { monto, valorSemanal: monto }))) { toast('Tarifa quitada'); actualizarTarifaForm(carId); }
}
export async function toggleFavoritoAuto(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  await save('cars', Object.assign({}, c, { favorito: !c.favorito }));
}
export async function toggleVendido(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  const r = await guardarVenta(c, { vendido: !c.vendido });
  if (r) { closeModal(); toast((c.vendido ? 'Auto restaurado.' : 'Auto marcado como vendido.') + textoSaldoPasado(r), 'ok'); }
}
// Al vender un auto alquilado se cierra su contrato (el alquiler adeudado queda como deuda del chofer). El de un
// financiado conserva los datos del plan: solo queda sin comprador, con el tramo en el historial.
const guardarVenta = (c, campos) => unaALaVez('contrato' + c.id, async () => {
  if (campos.vendido && esAlquilerVigente(c)) return cerrarYGuardar(c, { armar: a => Object.assign({}, a, campos) });
  const cierre = campos.vendido && c.choferId ? { choferId: '', historialChoferes: actualizarHistorialChoferes(c, '') } : {};
  return (await save('cars', Object.assign({}, c, campos, cierre))) ? {} : null;
});
export function venderAutoForm(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  const h = '<h3>Marcar como vendido — ' + esc(c.patente) + '</h3>' +
  (avisoSaldoAPasar(c) ? '<div class="small" style="color:var(--warn);margin-bottom:10px">Se cierra su contrato. ' + esc(avisoSaldoAPasar(c)) + '</div>' : '') +
  '<label class="f"><span>Precio de venta</span><input id="cv_precio" inputmode="decimal"></label>' +
  '<div class="two"><label class="f"><span>Fecha de venta</span><input id="cv_fecha" type="date" value="' + iso(today()) + '"></label>' +
  '<label class="f"><span>Km al vender</span><input id="cv_km" inputmode="numeric" value="' + esc(c.km || '') + '"></label></div>' +
  '<div class="row"><button class="btn grow" onclick="confirmarVenta(\'' + c.id + '\')">Confirmar venta</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>';
  openModal(h);
}
export async function confirmarVenta(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  const precioVenta = +val('cv_precio') || 0;
  const fechaVenta = val('cv_fecha') || iso(today());
  const kmVenta = +val('cv_km') || 0;
  const kmHistorial = kmVenta && kmVenta !== (+c.km || 0) ? (c.kmHistorial || []).concat([{ fecha: fechaVenta, km: kmVenta }]) : c.kmHistorial;
  // Al venderlo se cierra el contrato: sin chofer (queda en el historial) y fuera de cobros.
  const r = await guardarVenta(c, { vendido: true, precioVenta, fechaVenta, km: kmVenta || c.km, kmHistorial });
  if (r) {
    await save('recordatorios', { id: uid(), texto: 'Dar de baja el seguro y la patente de ' + (c.patente || 'auto vendido'), fecha: iso(today()), hecho: false });
    closeModal(); toast('Auto marcado como vendido.' + textoSaldoPasado(r), 'ok');
  }
}
export function cronogramaCuotasForm(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  const cron = cronogramaCuotas(c);
  const cls = { pagada: 'ok', parcial: 'warn', atrasada: 'bad', pendiente: 'mute' };
  const etiqueta = { pagada: 'Paga', parcial: 'Parcial', atrasada: 'Atrasada', pendiente: 'Pendiente' };
  const h = '<h3>Cronograma de cuotas — ' + esc(c.patente) + '</h3>' +
  '<div class="small muted" style="margin-bottom:10px">' + (c.registrarPagosEnApp ? 'Estimado en base a lo cobrado hasta ahora. No refleja pagos parciales dentro de una misma cuota.' : 'Fechas y montos del plan. Los pagos se siguen en otra app, así que acá no se marca atraso.') + '</div>' +
  cron.map(x => '<div class="row between small" style="padding:4px 0"><span>Cuota ' + x.numero + ' · ' + fdate(x.fecha) + '</span>' + badge(cls[x.estado], etiqueta[x.estado]) + '</div>').join('') +
  '<div class="row" style="margin-top:14px"><button class="btn sec grow" onclick="carForm(\'' + c.id + '\')">Volver</button></div>';
  openModal(h);
}
// Confirmación fuerte antes de eliminar: hay que escribir la patente.
const normPat = x => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function textoBorrarAuto(id) {
  const nPagos = de('payments', 'carId', id).filter(p => p.carId === id).length;
  const nMultas = de('multas', 'carId', id).filter(m => m.carId === id).length;
  const nOtros = de('gastos', 'carId', id).filter(g => g.carId === id).length + de('mantenimientos', 'carId', id).filter(m => m.carId === id).length;
  if (!nPagos && !nMultas && !nOtros) return 'El auto no tiene cobros, multas ni gastos cargados.';
  return 'Este auto tiene ' + [nPagos ? nPagos + ' cobro' + (nPagos === 1 ? '' : 's') : '', nMultas ? nMultas + ' multa' + (nMultas === 1 ? '' : 's') : '', nOtros ? nOtros + ' registro' + (nOtros === 1 ? '' : 's') + ' de gastos/mantenimiento' : ''].filter(Boolean).join(', ') + '. ' +
    (nPagos || nMultas ? 'Se borran también ' + [nPagos ? 'los cobros' : '', nMultas ? 'las multas' : ''].filter(Boolean).join(' y ') + ' (quedan 30 días en la papelera). ' : '') +
    (nOtros ? 'Los gastos y mantenimientos quedan sin auto asociado.' : '');
}
// Borrar un auto borra sus cobros: con un contrato abierto o depósito aplicado se perderían deudas y depósitos.
export function noSePuedeBorrarAuto(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return '';
  if (c.choferId) return 'No se puede eliminar: lo tiene ' + (driverName(c.choferId) || 'un chofer') + '. Primero cerrá su contrato, así no se pierde lo que debe.';
  const n = de('payments', 'carId', id).filter(esCobroConDeposito).length;
  return n ? 'No se puede eliminar: tiene ' + n + (n === 1 ? ' cobro pagado' : ' cobros pagados') + ' con el depósito de un chofer. Si se borraran, el chofer volvería a deber y el depósito no cerraría. Usá "Marcar como vendido".' : '';
}
export function eliminarAutoForm(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  const no = noSePuedeBorrarAuto(id); if (no) { toast(no, 'error'); return; }
  const clave = normPat(c.patente) || 'ELIMINAR';
  openModal('<h3>Eliminar el auto ' + esc(c.patente || '') + '</h3>' +
    '<div class="card" style="border-color:var(--bad)"><div class="small">' + esc(textoBorrarAuto(id)) + '</div>' +
    (c.vendido ? '' : '<div class="small muted" style="margin-top:6px">Si lo vendiste, mejor usá "Marcar como vendido": así queda el historial y el resultado de la venta.</div>') + '</div>' +
    '<label class="f"><span>Para confirmar, escribí ' + (normPat(c.patente) ? 'la patente (' + esc(c.patente) + ')' : 'ELIMINAR') + '</span><input id="ea_clave" autocapitalize="characters" autocomplete="off" data-clave="' + esc(clave) + '" oninput="document.getElementById(\'ea_btn\').disabled=this.value.toUpperCase().replace(/[^A-Z0-9]/g,\'\')!==this.dataset.clave"></label>' +
    '<div class="row"><button id="ea_btn" class="btn danger grow" disabled onclick="delCar(\'' + c.id + '\')">Eliminar definitivamente</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
export async function delCar(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  const inp = document.getElementById('ea_clave');
  if (inp && normPat(inp.value) !== (normPat(c.patente) || 'ELIMINAR')) { toast('Escribí la patente para confirmar', 'error'); return; }
  const no = noSePuedeBorrarAuto(id); if (no) { toast(no, 'error'); return; }
  await purgeFiles(c);
  for (const p of de('payments', 'carId', id).filter(p => p.carId === id)) await remove('payments', p.id);
  // Las multas del auto también se borran (van a la papelera, como el auto, por si fue un error).
  const multas = de('multas', 'carId', id).filter(m => m.carId === id);
  let nMultas = 0;
  for (const m of multas) if (await remove('multas', m.id)) nMultas++;
  if (await remove('cars', id)) { closeModal(); toast('Auto eliminado' + (nMultas ? ' junto con ' + nMultas + (nMultas === 1 ? ' multa' : ' multas') : '')); }
}
export function accesorioForm(carId, idx) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  const a = idx != null ? (c.accesorios || [])[idx] : null;
  const h = '<h3>' + (a ? 'Editar accesorio' : 'Nuevo accesorio') + ' — ' + esc(c.patente) + '</h3>' +
  '<label class="f"><span>Nombre</span><input id="ac_nombre" placeholder="GPS, cámara, alarma..." value="' + esc(a ? a.nombre : '') + '"></label>' +
  '<div class="two"><label class="f"><span>Fecha de instalación</span><input id="ac_fecha" type="date" value="' + esc(a ? a.fecha : iso(today())) + '"></label>' +
  '<label class="f"><span>Garantía <small>meses</small></span><input id="ac_garantia" inputmode="numeric" value="' + esc(a ? a.garantiaMeses || '' : '') + '"></label></div>' +
  '<label class="f"><span>Notas</span><textarea id="ac_notas">' + esc(a ? a.notas : '') + '</textarea></label>' +
  '<div class="row"><button class="btn grow" onclick="saveAccesorio(\'' + c.id + '\',' + (idx != null ? idx : 'null') + ')">Guardar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>' +
  (a ? '<div style="margin-top:8px"><button class="btn danger block" onclick="delAccesorio(\'' + c.id + '\',' + idx + ')">Eliminar accesorio</button></div>' : '');
  openModal(h);
}
export async function saveAccesorio(carId, idx) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  const nombre = val('ac_nombre');
  if (!nombre) { toast('Poné un nombre'); return; }
  const o = { nombre, fecha: val('ac_fecha') || iso(today()), garantiaMeses: +val('ac_garantia') || 0, notas: val('ac_notas') };
  const accesorios = (c.accesorios || []).slice();
  if (idx != null) accesorios[idx] = o; else accesorios.push(o);
  if (await save('cars', Object.assign({}, c, { accesorios }))) { toast('Accesorio guardado'); carForm(carId); }
}
export async function delAccesorio(carId, idx) {
  const c = de('cars', 'id', carId)[0]; if (!c) return;
  const accesorios = (c.accesorios || []).slice(); accesorios.splice(idx, 1);
  if (await save('cars', Object.assign({}, c, { accesorios }))) { toast('Accesorio eliminado'); carForm(carId); }
}
export function qrAutoForm(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  const tel = telWa(settings.companyPhone);
  if (!tel) { toast('Cargá el teléfono de la empresa en Ajustes primero'); return; }
  const msg = 'Reporto un problema con el auto ' + (c.patente || '');
  const waUrl = 'https://wa.me/' + tel + '?text=' + encodeURIComponent(msg);
  const qrImg = 'https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=' + encodeURIComponent(waUrl);
  const h = '<h3>QR para reportar un problema — ' + esc(c.patente) + '</h3>' +
  explicacion('Imprimí este QR y pegalo en el auto. Al escanearlo, se abre WhatsApp con un mensaje pre-armado a tu número.') +
  '<div style="text-align:center"><img src="' + qrImg + '" alt="QR" style="width:220px;height:220px"></div>' +
  '<div class="row" style="margin-top:14px"><button class="btn sec grow" onclick="carForm(\'' + c.id + '\')">Volver</button></div>';
  openModal(h);
}
/* Actualización silenciosa de km desde otros formularios (cobro, inspección, mantenimiento).
   Nunca retrocede el km ni interrumpe el flujo del formulario que la llama. */
export async function actualizarKm(carId, km) {
  const k = +km || 0;
  const c = de('cars', 'id', carId)[0];
  if (!c || !k || k <= (+c.km || 0)) return;
  // Un salto imposible (casi siempre un número mal tipeado) no se toma en silencio.
  if (motivoKmRaro(ultimaLecturaKm(c), k, iso(today()))) { toast('No se actualizó el km de ' + (c.patente || 'el auto') + ': ' + motivoKmRaro(ultimaLecturaKm(c), k, iso(today())) + '. Si es correcto, cargalo en la ficha del auto.', 'error'); return; }
  const kmHistorial = (c.kmHistorial || []).concat([{ fecha: iso(today()), km: k }]);
  await save('cars', Object.assign({}, c, { km: k, kmHistorial }));
}
export async function marcarEnTaller(id) {
  const c = de('cars', 'id', id)[0];
  if (!c || c.tipo === 'taller') return;
  const historialTaller = actualizarHistorialTaller(c, 'taller');
  await save('cars', Object.assign({}, c, { tipo: 'taller', tipoPrevioTaller: c.tipo, historialTaller }));
}
export async function sacarDeTaller(id) {
  const c = de('cars', 'id', id)[0];
  if (!c || c.tipo !== 'taller') return;
  const nuevoTipo = c.tipoPrevioTaller || 'disponible';
  const historialTaller = actualizarHistorialTaller(c, nuevoTipo);
  if (c.reemplazoTemporalActivo) {
    const temp = de('cars', 'id', c.reemplazoTemporalCarId)[0];
    if (temp) await save('cars', Object.assign({}, temp, { tipo: 'disponible', choferId: '', esReemplazoTemporalDe: '' }));
  }
  if (await save('cars', Object.assign({}, c, { tipo: nuevoTipo, tipoPrevioTaller: '', historialTaller, reemplazoTemporalActivo: false, reemplazoTemporalCarId: '', reemplazoTemporalChoferId: '', reemplazoTemporalDesde: '' }))) { closeModal(); toast('Auto sacado de taller'); }
}
export function simularAumentoForm(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  const h = '<h3>Simular aumento — ' + esc(c.patente) + '</h3>' +
  '<div class="small muted" style="margin-bottom:10px">Monto actual: ' + money(c.monto || 0) + ' por semana.</div>' +
  '<div class="two"><label class="f"><span>Monto nuevo</span><input id="sa_nuevo" inputmode="decimal" value="' + (c.monto || 0) + '" oninput="calcularSimulacionAumento(\'' + c.id + '\')"></label>' +
  '<label class="f"><span>Semanas a proyectar</span><input id="sa_semanas" inputmode="numeric" value="12" oninput="calcularSimulacionAumento(\'' + c.id + '\')"></label></div>' +
  '<div id="sa_resultado" class="card"></div>' +
  '<div class="row" style="margin-top:14px"><button class="btn sec grow" onclick="carForm(\'' + c.id + '\')">Volver</button></div>';
  openModal(h);
  calcularSimulacionAumento(id);
}
export function calcularSimulacionAumento(id) {
  const c = de('cars', 'id', id)[0]; if (!c) return;
  const el = document.getElementById('sa_resultado'); if (!el) return;
  const actual = +c.monto || 0;
  const nuevo = +val('sa_nuevo') || 0;
  const semanas = +val('sa_semanas') || 0;
  const fmt = n => Math.round(n).toLocaleString('es-AR');
  const dif = nuevo - actual;
  const extra = dif * semanas;
  el.innerHTML = '<div class="row between small"><span class="muted">Diferencia semanal</span><b style="color:' + (dif >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + (dif >= 0 ? '+' : '') + fmt(dif) + '</b></div>' +
  '<div class="row between"><span class="muted">Extra proyectado en ' + semanas + ' semanas</span><b>' + fmt(extra) + '</b></div>' +
  (actual ? '<div class="small muted" style="margin-top:6px">Eso es un ' + (dif >= 0 ? '+' : '') + Math.round(dif / actual * 100) + '% respecto del monto actual.</div>' : '');
}
export async function sugerirAjusteInflacion(id) {
  const c = de('cars', 'id', id)[0];
  if (!c || !c.inicio || !c.monto) return;
  toast('Consultando índice de inflación…');
  try {
    const { factor, meses } = await inflacionAcumulada(c.inicio);
    if (!meses) { toast('Todavía no hay datos de inflación publicados desde el inicio del contrato'); return; }
    const sugerido = Math.round(c.monto * factor);
    const input = $('#c_monto');
    if (input) { input.value = sugerido; input.dataset.touched = 1; }
    toast('Inflación acumulada desde el inicio (' + meses + ' meses): ' + Math.round((factor - 1) * 100) + '%. Monto sugerido: ' + money(sugerido) + '. Revisá y guardá.');
  } catch (e) {
    toast('No se pudo calcular el ajuste: ' + e.message);
  }
}
