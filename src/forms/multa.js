import { $, val, uid, iso, today, esc, parse } from '../utils.js';
import { S } from '../state.js';
import { TIPOS_INFRACCION, MULTA_ESTADOS, PUNTOS_INFRACCION_DEFAULT, RESULTADO_DESCARGO } from '../constants.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save, remove } from '../data.js';
import { carById, driverName, choferEnFecha, isContract } from '../calc.js';
import { settings } from '../settings.js';
import { carForm } from './car.js';
import { renderFiles } from '../files.js';
import { de } from '../memo.js';
import { linkActaValido } from '../../supabase/functions/_shared/multas-csv.js';
import { PAGO_MULTA } from '../../supabase/functions/_shared/rentabilidad.js';
import { botonHistorialCambios } from './historial-cambios-ui.js';

export function multaForm(carId, editId) {
  const ex = editId ? de('multas', 'id', editId)[0] : null;
  const cars = S.cars.filter(c => !c.vendido).slice().sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  if (!cars.length) { toast('Primero cargá un auto'); return; }
  const c = carById(carId) || cars[0];
  const fecha = ex ? ex.fecha : iso(today());
  const sugerido = choferEnFecha(c, fecha);
  const limiteDefault = ex ? ex.fechaLimitePago : (() => { const d = parse(fecha); d.setDate(d.getDate() + settings.multaPlazoDias); return iso(d); })();
  const h = '<h3>' + (ex ? 'Multa — ' + esc(c.patente) : 'Nueva multa — ' + esc(c.patente)) + '</h3>' +
  '<input type="hidden" id="mu_carid" value="' + esc(c.id) + '">' +
  (ex ? '' : '<label class="f"><span>Auto</span><select id="mu_car" onchange="onMultaCar()">' + cars.map(x => '<option value="' + x.id + '"' + (x.id === c.id ? ' selected' : '') + '>' + esc(x.patente) + '</option>').join('') + '</select></label>') +
  '<div class="two"><label class="f"><span>N° de acta</span><input id="mu_acta" value="' + esc(ex ? ex.numeroActa : '') + '"></label>' +
  '<label class="f"><span>Fecha de la infracción</span><input id="mu_fecha" type="date" value="' + esc(fecha) + '" onchange="onMultaFecha()"></label></div>' +
  '<label class="f"><span>Link al acta <small>opcional: el PDF o la página del acta original</small></span><input id="mu_linkActa" type="url" inputmode="url" placeholder="https://…" value="' + esc(ex ? ex.linkActa || '' : '') + '"></label>' +
  '<div class="two"><label class="f"><span>Tipo de infracción</span><select id="mu_tipo" onchange="onMultaTipo()">' + TIPOS_INFRACCION.map(x => '<option value="' + x[0] + '"' + (ex && ex.tipoInfraccion === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<label class="f"><span>Organismo / jurisdicción</span><input id="mu_organismo" value="' + esc(ex ? ex.organismo : '') + '"></label></div>' +
  '<div class="two"><label class="f"><span>Monto</span><input id="mu_monto" inputmode="decimal" value="' + esc(ex ? ex.monto : '') + '"></label>' +
  '<label class="f"><span>Fecha límite de pago</span><input id="mu_limite" type="date" value="' + esc(limiteDefault) + '"></label></div>' +
  '<label class="f"><span>Estado</span><select id="mu_estado">' + MULTA_ESTADOS.map(x => '<option value="' + x[0] + '"' + ((ex ? ex.estado : 'pendiente') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<div class="two"><label class="f"><span>Puntos de licencia</span><input id="mu_puntos" inputmode="numeric" value="' + esc(ex ? (ex.puntos != null ? ex.puntos : (PUNTOS_INFRACCION_DEFAULT[ex.tipoInfraccion] || 0)) : (PUNTOS_INFRACCION_DEFAULT[TIPOS_INFRACCION[0][0]] || 0)) + '" oninput="this.dataset.touched=1"></label>' +
  '<label class="f"><span>Fecha de pago <small>si ya se pagó</small></span><input id="mu_fechaPago" type="date" value="' + esc(ex ? ex.fechaPago : '') + '"></label></div>' +
  '<label class="f"><span>La pagó <small>opcional, si ya está pagada: dice si es un gasto tuyo</small></span><select id="mu_pagadaPor">' + PAGO_MULTA.map(x => '<option value="' + x[0] + '"' + (((ex && ex.pagadaPor) || '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<label class="f"><span>Resultado del descargo <small>si aplica</small></span><select id="mu_resultado">' + RESULTADO_DESCARGO.map(x => '<option value="' + x[0] + '"' + ((ex ? ex.resultadoDescargo : '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<label class="f"><span>Chofer responsable</span><select id="mu_chofer" onchange="this.dataset.touched=1">' +
    '<option value="">Sin asignar (a cargo de la empresa)</option>' +
    S.drivers.slice().sort((a, b) => String(a.nombre).localeCompare(String(b.nombre))).map(d => '<option value="' + d.id + '"' + ((ex ? ex.choferId : sugerido) === d.id ? ' selected' : '') + '>' + esc(d.nombre) + '</option>').join('') +
  '</select></label>' +
  '<div id="mu_hint" class="small muted" style="margin:-4px 0 12px">' + (sugerido && !ex ? 'Sugerido según el historial: ' + esc(driverName(sugerido)) : '') + '</div>' +
  '<label class="chk"><input type="checkbox" id="mu_descontarDeposito"' + (ex && ex.descontadaDeposito ? ' checked disabled' : '') + '><span>' + (ex && ex.descontadaDeposito ? 'Ya descontada del depósito de garantía' : 'Descontar del depósito de garantía al guardar') + '</span></label>' +
  (isContract(c) ? '<label class="chk"><input type="checkbox" id="mu_descontar"' + (ex && ex.descontada ? ' checked disabled' : '') + '><span>' + (ex && ex.descontada ? 'Ya sumada a la deuda del chofer' : 'Sumar el monto a la deuda del chofer responsable al guardar') + '</span></label>' : '') +
  '<label class="f"><span>Notas</span><textarea id="mu_notas">' + esc(ex ? ex.notas : '') + '</textarea></label>' +
  '<div class="sec-t">Archivos</div><div id="files"></div><div id="fstatus" class="small" style="margin:-4px 0 12px;overflow-wrap:anywhere"></div>' +
  (ex ? botonHistorialCambios('multas', ex.id, 'Multa' + (ex.numeroActa ? ' ' + ex.numeroActa : '')) : '') +
  '<div class="row"><button class="btn grow" onclick="saveMulta(' + (ex ? "'" + ex.id + "'" : 'null') + ')">Guardar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>';
  openModal(h);
  renderFiles('multas', ex ? ex.id : null);
}
export function onMultaCar() {
  const hid = $('#mu_carid'); const sel = $('#mu_car');
  if (hid && sel) hid.value = sel.value;
  refrescarSugerido();
}
export function onMultaFecha() { refrescarSugerido(); }
export function onMultaTipo() {
  const pts = $('#mu_puntos'); if (!pts || pts.dataset.touched) return;
  pts.value = PUNTOS_INFRACCION_DEFAULT[val('mu_tipo')] || 0;
}
function refrescarSugerido() {
  const c = carById(val('mu_carid'));
  const fecha = val('mu_fecha'); if (!c || !fecha) return;
  const sug = choferEnFecha(c, fecha);
  const hint = $('#mu_hint'); if (hint) hint.textContent = sug ? 'Sugerido según el historial: ' + driverName(sug) : '';
  const sel = $('#mu_chofer'); if (sel && !sel.dataset.touched && sug) sel.value = sug;
}
export async function saveMulta(editId) {
  const monto = +val('mu_monto');
  if (!monto || monto <= 0) { toast('Poné el monto de la multa'); return; }
  const carId = val('mu_carid');
  const c = carById(carId);
  if (!c) { toast('Elegí el auto'); return; }
  const linkActa = String(val('mu_linkActa') || '').trim();
  if (linkActa && !linkActaValido(linkActa)) { toast('El link al acta tiene que empezar con http:// o https://', 'error'); return; }
  const fechaPago = val('mu_fechaPago'), fechaLimite = val('mu_limite'), estado = val('mu_estado');
  const recargo = (estado === 'pagada' && fechaPago && fechaLimite && fechaPago > fechaLimite) ? Math.round(monto * settings.multaRecargoPct / 100) : 0;
  // Lo que no está en el formulario (con qué cobro se pagó, a qué deuda pasó, si vino de una importación) se conserva.
  const o = Object.assign({}, (editId && de('multas', 'id', editId)[0]) || {}, {
    id: editId || uid(), carId, numeroActa: val('mu_acta'), linkActa, fecha: val('mu_fecha') || iso(today()),
    tipoInfraccion: val('mu_tipo'), organismo: val('mu_organismo'), monto,
    fechaLimitePago: fechaLimite, estado, choferId: val('mu_chofer'),
    puntos: +val('mu_puntos') || 0, fechaPago, pagadaPor: val('mu_pagadaPor'), resultadoDescargo: val('mu_resultado'), recargo,
    notas: val('mu_notas'), descontada: (editId && (de('multas', 'id', editId)[0] || {}).descontada) || false,
    descontadaDeposito: (editId && (de('multas', 'id', editId)[0] || {}).descontadaDeposito) || false,
    files: (editId && (de('multas', 'id', editId)[0] || {}).files) || [],
  });
  if (!(await save('multas', o))) return;
  const chk = document.getElementById('mu_descontar');
  if (chk && chk.checked && !chk.disabled) await descontarMultaDeDeuda(o.id);
  const chkDep = document.getElementById('mu_descontarDeposito');
  if (chkDep && chkDep.checked && !chkDep.disabled) await descontarMultaDeDeposito(o.id);
  if (!editId) { toast('Multa registrada. Podés adjuntar el acta o el comprobante.'); multaForm(carId, o.id); }
  else { closeModal(); toast('Multa guardada'); }
}
export async function descontarMultaDeDeuda(multaId) {
  const m = de('multas', 'id', multaId)[0];
  if (!m || !m.choferId) { toast('Asigná primero un chofer responsable'); return; }
  const c = carById(m.carId);
  if (!c || !isContract(c)) { toast('El auto no tiene un contrato de alquiler o financiación activo'); return; }
  if (m.descontada) return;
  const ajuste = { id: uid(), fecha: iso(today()), monto: -(Math.abs(m.monto) + (+m.recargo || 0)), motivo: 'Multa' + (m.numeroActa ? ' Nº ' + m.numeroActa : '') + (m.tipoInfraccion ? ' (' + (TIPOS_INFRACCION.find(x => x[0] === m.tipoInfraccion) || [0, m.tipoInfraccion])[1] + ')' : ''), multaId: m.id };
  const ajustesDeuda = (c.ajustesDeuda || []).concat([ajuste]);
  if (!(await save('cars', Object.assign({}, c, { ajustesDeuda })))) return;
  await save('multas', Object.assign({}, m, { descontada: true }));
  toast('Multa sumada a la deuda del chofer');
}
export async function descontarMultaDeDeposito(multaId) {
  const m = de('multas', 'id', multaId)[0];
  if (!m || !m.choferId) { toast('Asigná primero un chofer responsable'); return; }
  if (m.descontadaDeposito) return;
  const fecha = iso(today());
  const car = carById(m.carId);
  const o = Object.assign({ id: uid(), driverId: m.choferId, fecha, monto: -(Math.abs(m.monto) + (+m.recargo || 0)), tipo: 'descuento_multa', multaId: m.id, nota: 'Multa' + (m.numeroActa ? ' Nº ' + m.numeroActa : '') }, car && car.tipo === 'alquiler' ? { carId: car.id } : {});
  if (!(await save('depositos', o))) return;
  await save('multas', Object.assign({}, m, { descontadaDeposito: true }));
  toast('Multa descontada del depósito de garantía');
}
export async function delMulta(id) {
  const m = de('multas', 'id', id)[0];
  if (await remove('multas', id)) { toast('Multa borrada'); if (m) carForm(m.carId); }
}

// Borra las multas de autos que ya no existen (quedan 30 días en la papelera).
export async function borrarMultasHuerfanas() {
  const { multasHuerfanas } = await import('../views/multas.js');
  let n = 0;
  for (const m of multasHuerfanas()) if (await remove('multas', m.id)) n++;
  toast(n ? n + (n === 1 ? ' multa borrada' : ' multas borradas') + ' (quedan 30 días en la papelera)' : 'No se pudo borrar', n ? undefined : 'error');
}
