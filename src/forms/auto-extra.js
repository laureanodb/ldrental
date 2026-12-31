// Secciones extra de la ficha del auto: papeles, cédulas de autorizado, turno de VTV,
// batería, cubiertas (con estimación por foto), valor de mercado y códigos de falla.
import { textoDepreciacion, depreciacionFlota } from './compras.js';
import { conExplicacion, explicacion } from '../explicacion.js';
import { S, as } from '../state.js';
import { esc, val, uid, iso, today, fdate, money, num1 } from '../utils.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { settings, featureOculta } from '../settings.js';
import { leerDocumento, archivoADataUrl } from '../ia.js';
import { badge } from '../calc.js';
import { accionDePapel } from './completar-dato.js';
import { subirArchivoSuelto } from '../files.js';
import { esSoloLectura } from '../roles.js';
import { modoConsultaActivo } from '../consulta.js';
import { campoDolar, cargaHtml, conValorDeHoy, textoPerdidaAnual } from '../valor-mercado.js';
import { leerMonto } from './costos-extra.js';
import {
  papelesAuto, cedulaActiva, cedulasDeChofer, estadosCedula, cubiertas, estadoBateria, autoProblema, POS_CUBIERTA, MINIMO_LEGAL_MM,
  ultimaActualizacionValor, valorFlota, autosValorDesactualizado,
  RESULTADOS_VTV, estadoVtv, historialVtv, historialConTurno, cambioDeTurnoVtv, borradoDeTurnoVtv, anotarResultadoVtv,
} from '../calc-auto.js';
import { describirCodigo, codigoValido, leerCodigosOBD, obdDisponible } from '../obd.js';

const carDe = id => de('cars', 'id', id)[0];
const nombreChofer = id => ((de('drivers', 'id', id)[0] || {}).nombre || '');
async function guardarYVolver(c, patch, tab, msg) {
  if (!(await save('cars', Object.assign({}, c, patch)))) return false;
  if (msg) toast(msg);
  window.carForm(c.id);
  if (tab) window.setTabAuto(tab);
  return true;
}

/* ---------- Papeles ---------- */
const ICONO = { ok: '✓', warn: '!', bad: '✕' };
export function seccionPapeles(c) {
  const L = papelesAuto(c);
  const malos = L.filter(x => x.estado === 'bad').length, flojos = L.filter(x => x.estado === 'warn').length;
  return '<details class="card" style="margin-bottom:10px"' + (malos ? ' open' : '') + '><summary class="row between"><b>Papeles</b>' +
    badge(malos ? 'bad' : flojos ? 'warn' : 'ok', [malos ? malos + (malos === 1 ? ' con problema' : ' con problemas') : '', flojos ? flojos + ' por completar' : ''].filter(Boolean).join(' · ') || 'Todo en orden') + '</summary>' +
    L.map(x => '<div class="row between small papel-fila" style="padding:4px 0;gap:8px"><span class="papel-n"><span class="badge b-' + x.estado + '" style="min-width:22px;text-align:center">' + ICONO[x.estado] + '</span> ' + esc(x.label) + '</span><span class="muted papel-d" style="text-align:right">' + esc(x.detalle) + '</span>' + botonPapel(c, x) + '</div>').join('') +
    '<div class="small muted" style="margin-top:6px">Tocá el botón de cada papel para cargar la fecha o subir la copia ahí mismo.</div></details>';
}
function botonPapel(c, x) {
  const a = accionDePapel(c, x);
  return a ? '<button type="button" class="btn sec sm papel-b" onclick="' + esc(a.accion) + '">' + a.texto + '</button>' : '';
}

/* ---------- Cédulas de autorizado a conducir ---------- */
const verAdjunto = (c, foto, que, texto) => {
  if (!foto || !foto.id) return '';
  const nombre = que + '-' + String(c.patente || 'auto').replace(/\W/g, '') + '.' + (foto.id.split('.').pop() || 'jpg');
  return '<button type="button" class="btn sec sm" onclick="viewFile(\'' + esc(foto.id) + '\',\'' + esc(nombre) + '\')">' + texto + '</button>';
};
const verFotoCedula = (c, x) => verAdjunto(c, x.foto, 'cedula', 'Ver foto');
const etiquetasCedula = L => L.map(([cls, t]) => badge(cls, t)).join(' ');
const fechasCedula = x => (x.alta ? 'Alta ' + fdate(x.alta) : 'Sin fecha de alta') + (x.vence ? ' · vence ' + fdate(x.vence) : '') + (x.baja ? ' · baja ' + fdate(x.baja) : '');
export function seccionCedulas(c) {
  const L = (c.cedulasAutorizado || []).slice().sort((a, b) => (a.baja ? 1 : 0) - (b.baja ? 1 : 0) || (b.alta || '').localeCompare(a.alta || ''));
  return '<div class="sec-t">Cédulas de autorizado a conducir</div>' +
    (L.length ? L.map(x => '<div class="card"><div class="row between"><div><div>' + esc(nombreChofer(x.choferId) || x.nombre || 'Sin nombre') + (x.numero ? ' <span class="small muted">n° ' + esc(x.numero) + '</span>' : '') + '</div>' +
      '<div class="small muted">' + fechasCedula(x) + '</div></div><div class="right">' + etiquetasCedula(estadosCedula(c, x).filter(e => e[1] !== 'Activa')) + '</div></div>' +
      '<div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap">' + verFotoCedula(c, x) +
      (esSoloLectura() ? '' : '<button type="button" class="btn sec sm" onclick="editarCedulaForm(\'' + c.id + '\',\'' + x.id + '\')">' + (x.foto ? 'Editar' : 'Editar o agregar foto') + '</button>') +
      (x.baja ? '' : '<button class="btn sec sm" onclick="bajaCedula(\'' + c.id + '\',\'' + x.id + '\')">Dar de baja</button>') + '</div></div>').join('')
      : '<div class="small muted" style="margin-bottom:8px">No hay cédulas cargadas.</div>') +
    '<button class="btn sec block" style="margin:6px 0 14px" onclick="cedulaForm(\'' + c.id + '\')">+ Cargar cédula</button>';
}
// En la ficha del chofer: sus cédulas en todos los autos, solo para mirar (se cargan y se cambian en la ficha del auto).
export function cedulasDeChoferHtml(driverId) {
  const L = cedulasDeChofer(driverId);
  return '<div class="sec-t">Cédulas de autorizado a conducir</div>' + (L.length ? L.map(({ car, cedula: x }) =>
    '<div class="card row between cedula-chofer"><div class="grow tap" onclick="carForm(\'' + car.id + '\')"><div>' + esc(car.patente || 'Auto sin patente') + (x.numero ? ' <span class="small muted">n° ' + esc(x.numero) + '</span>' : '') + '</div>' +
    '<div class="small muted">' + fechasCedula(x) + '</div></div><div class="right">' + etiquetasCedula(estadosCedula(car, x)) + (x.foto ? '<div style="margin-top:4px">' + verFotoCedula(car, x) + '</div>' : '') + '</div></div>').join('')
    : '<div class="small muted" style="margin-bottom:8px">No tiene cédulas cargadas. Se cargan en la ficha del auto, en "Papeles y vencimientos".</div>');
}
const campoVence = x => '<label class="f"><span>Vencimiento <small>opcional</small></span><input id="ca_vence" type="date" value="' + esc((x && x.vence) || '') + '"></label>';
const campoAdjunto = (id, texto) => '<label class="btn sec block filebtn" style="margin-bottom:6px">' + texto +
  '<input id="' + id + '" type="file" accept="image/*,application/pdf" onchange="document.getElementById(\'' + id + 'Txt\').textContent=this.files.length?\'✓ Archivo listo: se sube al guardar\':\'\'"></label><div id="' + id + 'Txt" class="small muted" style="margin-bottom:8px"></div>';
const campoFoto = x => campoAdjunto('ca_foto', x && x.foto ? 'Cambiar la foto o PDF' : 'Foto o PDF de la cédula (opcional)');
export function cedulaForm(carId) {
  const c = carDe(carId); if (!c) return;
  const choferes = S.drivers.filter(d => !d.inactivo && !d.prospecto).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  openModal('<h3>Cédula de autorizado · ' + esc(c.patente) + '</h3>' +
    '<label class="f"><span>Chofer</span><select id="ca_chofer">' + choferes.map(d => '<option value="' + d.id + '"' + (d.id === c.choferId ? ' selected' : '') + '>' + esc(d.nombre) + '</option>').join('') + '</select></label>' +
    '<div class="two"><label class="f"><span>Fecha de alta</span><input id="ca_alta" type="date" value="' + iso(today()) + '"></label>' + campoVence() + '</div>' +
    '<label class="f"><span>Número <small>opcional</small></span><input id="ca_numero"></label>' + campoFoto() +
    '<div class="row"><button class="btn grow" id="ca_btn" onclick="guardarCedula(\'' + c.id + '\')">Guardar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
export function editarCedulaForm(carId, cid) {
  const c = carDe(carId), x = c && (c.cedulasAutorizado || []).find(y => y.id === cid); if (!x) return;
  openModal('<h3>Cédula de autorizado · ' + esc(c.patente) + '</h3>' +
    '<div class="card"><div>' + esc(nombreChofer(x.choferId) || x.nombre || 'Sin nombre') + '</div><div class="small muted">' + fechasCedula(x) + '</div>' + (x.foto ? '<div style="margin-top:6px">' + verFotoCedula(c, x) + '</div>' : '') + '</div>' +
    '<div class="two">' + campoVence(x) + '<label class="f"><span>Número <small>opcional</small></span><input id="ca_numero" value="' + esc(x.numero || '') + '"></label></div>' + campoFoto(x) +
    '<div class="row"><button class="btn grow" id="ca_btn" onclick="guardarEdicionCedula(\'' + c.id + '\',\'' + x.id + '\')">Guardar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
// Sube el archivo elegido en `pre`_foto (si hay) y guarda los cambios que arma `armar(auto, foto)`, siempre sobre el auto como está
// después de subir. Si el archivo no se sube, lo demás se guarda igual y se avisa con `sinFoto`. Si no se puede guardar, el recién subido se borra.
async function guardarConFoto(pre, carId, armar, msg, sinFoto) {
  const btn = document.getElementById(pre + '_btn'); if (btn && btn.disabled) return;
  if (btn) btn.disabled = true;
  try {
    const inp = document.getElementById(pre + '_foto'), f = inp && inp.files && inp.files[0];
    // En modo consulta no se sube nada: save() avisa y no guarda.
    const r = f && !modoConsultaActivo() ? await subirArchivoSuelto(f) : null;
    const c = carDe(carId), patch = c && armar(c, r ? { id: r.id, type: r.type, size: r.size, fecha: iso(today()) } : null);
    const ok = Boolean(patch) && await guardarYVolver(c, patch, null, f && !r ? '' : msg);
    if (!ok) { if (r && as) { try { await as.delete(r.id); } catch (e) {} } return; }
    if (f && !r) toast(msg + sinFoto, 'error');
  } finally { if (btn) btn.disabled = false; }
}
const guardarCedulas = (carId, armar, msg) => guardarConFoto('ca', carId, (auto, foto) => { const lista = armar(auto, foto); return lista && { cedulasAutorizado: lista }; }, msg,
  ', pero la foto no se pudo subir. Agregala después con "Editar" en la cédula.');
export async function guardarCedula(carId) {
  const c = carDe(carId); if (!c) return;
  const choferId = val('ca_chofer');
  if (!choferId) { toast('Elegí el chofer'); return; }
  const repetida = x => { const ya = cedulaActiva(x, choferId); if (ya) toast('Ese chofer ya tiene una cédula activa en este auto', 'error'); return ya; };
  if (repetida(c)) return;
  const nueva = { id: uid(), choferId, alta: val('ca_alta') || iso(today()), numero: val('ca_numero') };
  if (val('ca_vence')) nueva.vence = val('ca_vence');
  await guardarCedulas(carId, (auto, foto) => (repetida(auto) ? null : (auto.cedulasAutorizado || []).concat([foto ? Object.assign(nueva, { foto }) : nueva])), 'Cédula cargada');
}
export async function guardarEdicionCedula(carId, cid) {
  const vence = val('ca_vence'), numero = val('ca_numero');
  await guardarCedulas(carId, (auto, foto) => {
    const L = auto.cedulasAutorizado || [];
    if (!L.some(x => x.id === cid)) { toast('No se encontró la cédula', 'error'); return null; }
    return L.map(x => {
      if (x.id !== cid) return x;
      const o = Object.assign({}, x, { numero }, foto ? { foto } : {});
      if (vence) o.vence = vence; else delete o.vence;
      return o;
    });
  }, 'Cédula actualizada');
}
export async function bajaCedula(carId, cid) {
  const c = carDe(carId); if (!c) return;
  await guardarYVolver(c, { cedulasAutorizado: (c.cedulasAutorizado || []).map(x => (x.id === cid ? Object.assign({}, x, { baja: iso(today()) }) : x)) }, null, 'Cédula dada de baja');
}

/* ---------- Turno de VTV, resultado e historial ---------- */
const LINKS_VTV = [['Provincia de Bs. As.', 'https://www.google.com/search?q=sacar+turno+VTV+provincia+de+buenos+aires'], ['CABA', 'https://www.google.com/search?q=sacar+turno+VTV+CABA']];
export function seccionVtv(c) {
  const t = c.vtvTurno;
  const links = settings.vtvTurnoLink ? [['Sacar turno', settings.vtvTurnoLink]] : LINKS_VTV;
  return '<div class="card" style="margin-bottom:12px"><div class="row between"><b>Turno de VTV</b>' + (t && t.fecha ? badge(t.fecha >= iso(today()) ? 'info' : 'mute', fdate(t.fecha) + (t.hora ? ' ' + t.hora : '')) : '<span class="small muted">sin turno</span>') + '</div>' +
    (t && t.lugar ? '<div class="small muted">' + esc(t.lugar) + '</div>' : '') +
    '<div class="row" style="margin-top:8px;flex-wrap:wrap">' + links.map(([l, u]) => '<a class="btn sec sm" target="_blank" rel="noopener" href="' + esc(u) + '">' + esc(l) + '</a>').join('') +
    '<button class="btn sec sm" onclick="vtvTurnoForm(\'' + c.id + '\')">' + (t && t.fecha ? 'Cambiar turno' : 'Anotar turno') + '</button>' +
    (esSoloLectura() ? '' : '<button type="button" class="btn sec sm" onclick="vtvResultadoForm(\'' + c.id + '\')">Anotar resultado</button>') + '</div>' + historialVtvHtml(c) + '</div>';
}
function historialVtvHtml(c) {
  const L = historialVtv(c);
  return L.length ? '<div class="small" style="margin-top:10px"><b>Historial</b></div>' + L.map(x => '<div class="vtv-hist" style="padding:6px 0"><div class="row between"><span>' + fdate(x.fecha) + (x.hora ? ' ' + esc(x.hora) : '') + '</span>' + badge(...estadoVtv(x)) + '</div>' +
    [x.lugar, x.fechaResultado && x.fechaResultado !== x.fecha ? 'Resultado del ' + fdate(x.fechaResultado) : '', x.nota].filter(Boolean).map(y => '<div class="small muted" style="overflow-wrap:anywhere">' + esc(y) + '</div>').join('') +
    '<div class="row" style="margin-top:4px;gap:6px;flex-wrap:wrap">' + verAdjunto(c, x.comprobante, 'vtv', 'Ver comprobante') +
    (esSoloLectura() ? '' : '<button type="button" class="btn sec sm" onclick="vtvResultadoForm(\'' + c.id + '\',\'' + x.id + '\')">' + (!x.resultado ? 'Anotar resultado' : x.comprobante ? 'Editar' : 'Editar o agregar comprobante') + '</button>') + '</div></div>').join('') : '';
}
export function vtvTurnoForm(carId) {
  const c = carDe(carId); if (!c) return;
  const t = c.vtvTurno || {};
  openModal('<h3>Turno de VTV · ' + esc(c.patente) + '</h3>' +
    '<div class="small muted" style="margin-bottom:10px">' + (c.vtv ? 'La VTV vence el ' + fdate(c.vtv) + '.' : 'No hay vencimiento de VTV cargado.') + ' El día anterior te aparece el aviso.</div>' +
    '<div class="two"><label class="f"><span>Fecha</span><input id="vt_fecha" type="date" value="' + esc(t.fecha || '') + '"></label>' +
    '<label class="f"><span>Hora</span><input id="vt_hora" type="time" value="' + esc(t.hora || '') + '"></label></div>' +
    '<label class="f"><span>Planta / dirección</span><input id="vt_lugar" value="' + esc(t.lugar || '') + '"></label>' +
    '<div class="row"><button class="btn grow" onclick="guardarVtvTurno(\'' + c.id + '\')">Guardar</button>' + (t.fecha ? '<button class="btn sec" onclick="borrarVtvTurno(\'' + c.id + '\')">Borrar</button>' : '') + '<button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
export async function guardarVtvTurno(carId) {
  const c = carDe(carId); if (!c) return;
  const fecha = val('vt_fecha');
  if (!fecha) { toast('Poné la fecha del turno'); return; }
  const patch = cambioDeTurnoVtv(c, { fecha, hora: val('vt_hora'), lugar: val('vt_lugar') });
  await guardarYVolver(c, patch, null, patch.vtvHistorial ? 'Turno anotado. El anterior quedó en el historial' : 'Turno anotado');
}
export async function borrarVtvTurno(carId) { const c = carDe(carId); if (c) await guardarYVolver(c, borradoDeTurnoVtv(c), null, 'Turno borrado. Queda en el historial'); }
// Sin `hid`: el resultado del turno actual o de una revisión sin turno. Con `hid`: completar o corregir un renglón del historial.
export function vtvResultadoForm(carId, hid) {
  const c = carDe(carId); if (!c) return;
  const x = hid ? (c.vtvHistorial || []).find(y => y.id === hid) : {}; if (!x) return;
  const hoy = iso(today()), t = hid ? x : c.vtvTurno, pasado = t && t.fecha && t.fecha <= hoy;
  openModal('<h3>Resultado de la VTV · ' + esc(c.patente) + '</h3>' +
    '<div class="small muted" style="margin-bottom:10px">' + (pasado ? 'Turno del ' + fdate(t.fecha) + (t.hora ? ' ' + esc(t.hora) : '') + (t.lugar ? ' · ' + esc(t.lugar) : '') + '. ' : !hid && t && t.fecha ? 'El turno del ' + fdate(t.fecha) + ' todavía no pasó y queda como está: esto se anota como otra revisión. ' : '') + 'Queda en el historial de la ficha del auto.</div>' +
    '<div class="two"><label class="f"><span>Resultado</span><select id="vr_resultado" onchange="document.getElementById(\'vr_aprobada\').style.display=this.value===\'aprobada\'?\'\':\'none\'"><option value="">Elegí…</option>' +
    RESULTADOS_VTV.map(([k, l]) => '<option value="' + k + '"' + (x.resultado === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
    '<label class="f"><span>Fecha de la revisión</span><input id="vr_fecha" type="date" max="' + hoy + '" value="' + esc(x.fechaResultado || (pasado ? t.fecha : hoy)) + '"></label></div>' +
    '<div id="vr_aprobada"' + (x.resultado === 'aprobada' ? '' : ' style="display:none"') + '><label class="f"><span>Nuevo vencimiento de la VTV <small>opcional</small></span><input id="vr_vence" type="date"></label>' +
    '<div class="small muted" style="margin:-6px 0 10px">' + (c.vtv ? 'Hoy figura que vence el ' + fdate(c.vtv) + '.' : 'No hay vencimiento cargado.') + ' Si lo dejás vacío, no cambia.</div></div>' +
    '<label class="f"><span>Nota <small>opcional</small></span><input id="vr_nota" value="' + esc(x.nota || '') + '" placeholder="ej: hay que cambiar una óptica y volver"></label>' +
    (x.comprobante ? '<div style="margin-bottom:6px">' + verAdjunto(c, x.comprobante, 'vtv', 'Ver comprobante') + '</div>' : '') + campoAdjunto('vr_foto', x.comprobante ? 'Cambiar el comprobante' : 'Foto o PDF del comprobante u oblea (opcional)') +
    '<div class="row"><button class="btn grow" id="vr_btn" onclick="guardarVtvResultado(\'' + c.id + '\',\'' + esc(hid || '') + '\')">Guardar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
export async function guardarVtvResultado(carId, hid) {
  const resultado = val('vr_resultado'), fechaResultado = val('vr_fecha'), vence = resultado === 'aprobada' ? val('vr_vence') : '';
  if (!resultado) { toast('Elegí el resultado', 'error'); return; }
  if (!fechaResultado) { toast('Poné la fecha de la revisión', 'error'); return; }
  if (fechaResultado > iso(today())) { toast('La fecha de la revisión no puede ser futura', 'error'); return; }
  if (vence && vence <= fechaResultado) { toast('El nuevo vencimiento tiene que ser posterior a la revisión', 'error'); return; }
  const datos = { resultado, fechaResultado, nota: val('vr_nota') };
  await guardarConFoto('vr', carId, (auto, foto) => {
    const patch = anotarResultadoVtv(auto, hid, foto ? Object.assign({}, datos, { comprobante: foto }) : datos, vence);
    if (!patch) toast('No se encontró ese turno en el historial', 'error');
    return patch;
  }, vence ? 'Resultado anotado y vencimiento actualizado' : 'Resultado anotado', ', pero el comprobante no se pudo subir. Agregalo después desde el historial de la VTV.');
}

/* ---------- Batería ---------- */
export function seccionBateria(c) {
  const b = estadoBateria(c);
  const u = b.ultima;
  return '<div class="small" style="margin:-6px 0 10px">' + (b.meses != null ? 'Tiene ' + b.meses + ' mes' + (b.meses === 1 ? '' : 'es') + '. ' : '') +
    (u ? 'Última medición: ' + (u.voltaje ? num1(u.voltaje) + ' V ' : '') + (u.resultado ? '(' + esc(u.resultado) + ') ' : '') + 'el ' + fdate(u.fecha) + '. ' : 'Sin mediciones. ') +
    (b.cls !== 'ok' ? badge(b.cls, 'Revisar: ' + b.motivo) + ' ' : '') +
    '<button class="btn sec sm" onclick="medicionBateriaForm(\'' + c.id + '\')">Anotar medición</button></div>';
}
export function medicionBateriaForm(carId) {
  const c = carDe(carId); if (!c) return;
  openModal('<h3>Medición de batería · ' + esc(c.patente) + '</h3>' +
    explicacion('Con el motor apagado: 12,6 V o más está bien; 12,2 a 12,4 V está floja; menos de 12 V está para cambiar. Si la mide una casa de baterías, anotá lo que te dijeron.') +
    '<div class="two"><label class="f"><span>Fecha</span><input id="bm_fecha" type="date" value="' + iso(today()) + '"></label>' +
    '<label class="f"><span>Tensión <small>V, opcional</small></span><input id="bm_voltaje" inputmode="decimal" placeholder="12,6"></label></div>' +
    '<label class="f"><span>Resultado</span><select id="bm_resultado"><option value="buena">Buena</option><option value="regular">Regular / floja</option><option value="mala">Mala, para cambiar</option></select></label>' +
    '<label class="chk"><input type="checkbox" id="bm_cambio"><span>Se cambió la batería hoy (reinicia la fecha de cambio)</span></label>' +
    '<div class="row"><button class="btn grow" onclick="guardarMedicionBateria(\'' + c.id + '\')">Guardar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
export async function guardarMedicionBateria(carId) {
  const c = carDe(carId); if (!c) return;
  const fecha = val('bm_fecha') || iso(today());
  const voltaje = +String(val('bm_voltaje')).replace(',', '.') || 0;
  const m = { id: uid(), fecha, voltaje, resultado: val('bm_resultado') };
  const patch = { bateriaMediciones: (c.bateriaMediciones || []).concat([m]) };
  if (document.getElementById('bm_cambio').checked) { patch.bateria12vFecha = fecha; patch.bateriaMediciones = [Object.assign({}, m, { resultado: 'buena', nota: 'Batería nueva' })]; }
  await guardarYVolver(c, patch, null, 'Medición guardada');
}

/* ---------- Cubiertas ---------- */
export function seccionCubiertas(c) {
  const L = cubiertas(c).filter(x => x.mm);
  return (L.length ? '<div class="card small" style="margin-bottom:8px">' + L.map(x => '<div class="row between" style="padding:2px 0"><span>' + esc(x.label) + '</span><span>' + badge(x.cls, String(x.mm).replace('.', ',') + ' mm') + (x.kmRestantes ? ' <span class="muted">~' + x.kmRestantes.toLocaleString('es-AR') + ' km</span>' : '') + '</span></div>').join('') +
    '<div class="muted" style="margin-top:4px">Mínimo legal: ' + String(MINIMO_LEGAL_MM).replace('.', ',') + ' mm. Cuando cargás una medición nueva queda en el historial y se calcula cuántos km le quedan.</div></div>' : '') +
    '<div class="row" style="margin-bottom:12px;flex-wrap:wrap"><select id="nm_ia_pos" style="flex:1">' + POS_CUBIERTA.map(([p, l]) => '<option value="' + p + '">' + l + '</option>').join('') + '</select>' +
    '<label class="btn sec sm" style="cursor:pointer">Estimar con una foto (IA)<input type="file" id="nm_ia_file" accept="image/*" capture="environment" hidden onchange="estimarCubiertaIA()"></label></div>' +
    '<div id="nm_ia_status" class="small" style="margin:-6px 0 10px"></div>';
}
export async function estimarCubiertaIA() {
  const inp = document.getElementById('nm_ia_file'), st = document.getElementById('nm_ia_status');
  const f = inp && inp.files && inp.files[0]; if (!f) return;
  const pos = val('nm_ia_pos');
  st.style.color = 'var(--muted)'; st.textContent = 'Mirando la foto…';
  let archivo; try { archivo = await archivoADataUrl(f); } catch (e) { st.textContent = 'No se pudo abrir la foto'; return; }
  inp.value = '';
  const j = await leerDocumento('cubierta', { archivo });
  if (!j.ok) { st.style.color = 'var(--bad)'; st.textContent = 'No se pudo estimar: ' + j.error; return; }
  const d = j.datos;
  if (!d.esCubierta || !d.profundidadMm) { st.style.color = 'var(--warn)'; st.textContent = 'No se ve bien la banda de rodadura. Sacá la foto de frente al dibujo, con buena luz' + (d.observaciones ? ': ' + d.observaciones : '.'); return; }
  const campo = document.getElementById('nm_' + pos + '_prof'), fecha = document.getElementById('nm_' + pos + '_fecha');
  if (campo) campo.value = String(d.profundidadMm);
  if (fecha) fecha.value = iso(today());
  st.style.color = d.profundidadMm < MINIMO_LEGAL_MM ? 'var(--bad)' : d.profundidadMm < 3 ? 'var(--warn)' : 'var(--ok)';
  st.textContent = 'Estimado: ' + String(d.profundidadMm).replace('.', ',') + ' mm (' + d.estado + ')' + (d.desgasteIrregular ? ', con desgaste desparejo: revisá la alineación' : '') + '. Es una estimación: si podés, confirmalo con un medidor. Guardá el auto para registrarlo.';
}

/* ---------- Valor de mercado ---------- */
export function seccionValorMercado(c) {
  const H = (c.valorMercadoHist || []).slice(-6);
  if (!H.length) return textoPerdidaAnual(c);
  const ant = H.length > 1 ? H[H.length - 2] : null, ult = H[H.length - 1];
  const varPct = ant && ant.valor ? Math.round((ult.valor - ant.valor) / ant.valor * 100) : null;
  return '<div class="small muted" style="margin:-6px 0 10px">Actualizado el ' + fdate(ult.fecha) + (varPct != null ? ' · ' + (varPct >= 0 ? '+' : '') + varPct + '% contra ' + fdate(ant.fecha) : '') +
    ' · <a class="tap" style="text-decoration:underline" target="_blank" rel="noopener" href="' + linkMercadoLibre(c) + '">ver publicaciones parecidas</a>' + textoPerdidaAnual(c) +
    '<details style="margin-top:4px"><summary style="cursor:pointer">Últimos valores cargados (' + H.length + ')</summary>' +
    H.slice().reverse().map(e => '<div class="row between" style="padding:2px 0;gap:10px"><span>' + fdate(e.fecha) + (e.dolarNombre ? ' · ' + esc(e.dolarNombre) : '') + '</span><span style="text-align:right">' + cargaHtml(e) + '</span></div>').join('') + '</details></div>';
}
export function linkMercadoLibre(c) {
  const q = [c.marca, c.modelo, c.anio].filter(Boolean).join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return 'https://listado.mercadolibre.com.ar/' + (q || 'autos');
}
export function valoresMercadoView() {
  const L = S.cars.filter(c => !c.vendido).slice().sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  const desact = new Set(autosValorDesactualizado().map(c => c.id));
  let h = '<h3>Valores de mercado</h3>' + explicacion('Una vez por mes, mirá cuánto se publica cada modelo y anotá el valor. Queda el historial de cada auto y sirve para la rentabilidad, el simulador y la decisión de vender.') +
    '<div class="kpi" style="margin-bottom:10px"><div class="n">' + money(valorFlota()) + '</div><div class="l">Valor de la flota según lo cargado</div></div>' +
    (() => { const d = depreciacionFlota(); return d.promedio != null ? '<div class="card small" style="margin-bottom:10px">En promedio, cada auto pierde <b>' + money(d.promedio) + '</b> (' + num1(d.promedioPct) + '%) de valor cada 10.000 km (' + d.autos.length + (d.autos.length === 1 ? ' auto' : ' autos') + ' con dos valores cargados o más).</div>' : '<div class="small muted" style="margin-bottom:10px">Cuando un auto tenga dos valores cargados en distintos meses (y km), vas a ver cuánto pierde cada 10.000 km.</div>'; })();
  if (!modoConsultaActivo()) h += campoDolar('vm_dolar');
  h += L.map(c => {
    const f = ultimaActualizacionValor(c);
    return '<div class="card"><div class="row between"><div><b>' + esc(c.patente) + '</b> <span class="small muted">' + esc([c.marca, c.modelo, c.anio].filter(Boolean).join(' ')) + '</span></div>' + (desact.has(c.id) ? badge('warn', f ? 'Hace más de un mes' : 'Sin actualizar') : badge('ok', fdate(f))) + '</div>' +
      '<div class="row" style="margin-top:6px"><input class="vm-valor grow" data-id="' + c.id + '" inputmode="decimal" placeholder="Valor actual" value="' + esc(c.valorMercado || '') + '">' +
      '<a class="btn sec sm" target="_blank" rel="noopener" href="' + linkMercadoLibre(c) + '">Mercado Libre</a></div>' + textoDepreciacion(c) + textoPerdidaAnual(c) + '</div>';
  }).join('');
  h += conExplicacion('<span class="small muted">Actualización automática</span>', 'Para que se actualice solo hace falta contratar el acceso a una guía de precios (InfoAuto o similar). Si lo contratás, avisame y lo conecto.') +
    '<div class="row"><button class="btn grow" onclick="guardarValoresMercado()">Guardar valores</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>';
  openModal(h);
}
// El dólar escrito a mano en un formulario: 0 si no está el campo o quedó vacío, NaN si no es un número.
export const leerDolar = id => (document.getElementById(id) ? leerMonto(val(id)) : 0);
export const DOLAR_MAL = 'Revisá el dólar de hoy: poné solo el número, o dejalo vacío';
export async function guardarValoresMercado() {
  const dolar = leerDolar('vm_dolar');
  if (Number.isNaN(dolar)) { toast(DOLAR_MAL); return; }
  let n = 0, sinDolar = 0;
  for (const inp of document.querySelectorAll('.vm-valor')) {
    const c = carDe(inp.dataset.id); if (!c) continue;
    const v = +String(inp.value).replace(/\./g, '').replace(',', '.') || 0;
    if (!v) continue;
    const cambio = conValorDeHoy(c, v, dolar);
    if (!cambio || !(await save('cars', Object.assign({}, c, cambio)))) continue;
    n++; if (!cambio.valorMercadoHist.slice(-1)[0].dolar) sinDolar++;
  }
  closeModal(); toast(n ? n + ' valor' + (n === 1 ? '' : 'es') + ' actualizado' + (n === 1 ? '' : 's') + (sinDolar ? ', sin el dólar de hoy' : '') : 'No hubo cambios');
}

/* ---------- Póliza apta para apps ---------- */
export function campoSeguroApps(c) {
  const v = c.seguroApps || '';
  return '<label class="f"><span>¿La póliza cubre uso en aplicaciones (transporte de pasajeros)?</span><select id="c_seguroApps">' +
    [['', 'No lo sé / sin confirmar'], ['si', 'Sí, cubre uso en apps'], ['no', 'No, es uso particular']].map(([k, l]) => '<option value="' + k + '"' + (v === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
    (v === 'no' ? '<div class="small" style="color:var(--bad);margin:-6px 0 10px">Con uso particular, la aseguradora puede rechazar un siniestro mientras el chofer lleva pasajeros.</div>' : '');
}

/* ---------- Códigos de falla ---------- */
export function seccionCodigosFalla(c) {
  const L = (c.codigosFalla || []).slice().sort((a, b) => (a.resuelto ? 1 : 0) - (b.resuelto ? 1 : 0) || (b.fecha || '').localeCompare(a.fecha || ''));
  return '<div class="sec-t">Códigos de falla (luz de motor)</div>' +
    (L.length ? L.slice(0, 15).map(x => '<div class="card row between"><div style="min-width:0"><div><b>' + esc(x.codigo) + '</b> ' + (x.resuelto ? badge('ok', 'Resuelto') : badge('warn', x.pendiente ? 'Pendiente' : 'Activo')) + '</div>' +
      '<div class="small muted">' + esc(x.descripcion || describirCodigo(x.codigo) || 'Sin descripción') + '</div><div class="small muted">' + fdate(x.fecha) + (x.km ? ' · ' + Number(x.km).toLocaleString('es-AR') + ' km' : '') + (x.origen === 'escaner' ? ' · leído con escáner' : '') + (x.nota ? ' · ' + esc(x.nota) : '') + '</div></div>' +
      '<div class="row">' + (x.resuelto ? '' : '<button class="btn sec sm" onclick="resolverCodigoFalla(\'' + c.id + '\',\'' + x.id + '\')">Resuelto</button>') +
      '<a class="btn sec sm" target="_blank" rel="noopener" href="https://www.google.com/search?q=' + encodeURIComponent(x.codigo + ' ' + [c.marca, c.modelo].filter(Boolean).join(' ')) + '">Buscar</a></div></div>').join('')
      : '<div class="small muted" style="margin-bottom:8px">Sin códigos registrados.</div>') +
    '<div class="row" style="margin:6px 0 14px;flex-wrap:wrap"><button class="btn sec grow" onclick="codigoFallaForm(\'' + c.id + '\')">+ Cargar código</button>' +
    (featureOculta('obd') ? '' : '<button class="btn sec grow" onclick="leerOBD(\'' + c.id + '\')">Leer con escáner Bluetooth</button>') + '</div>';
}
export function codigoFallaForm(carId) {
  const c = carDe(carId); if (!c) return;
  openModal('<h3>Código de falla · ' + esc(c.patente) + '</h3>' +
    '<div class="two"><label class="f"><span>Código</span><input id="cf_codigo" placeholder="P0171" autocapitalize="characters" oninput="onCodigoFalla()"></label>' +
    '<label class="f"><span>Fecha</span><input id="cf_fecha" type="date" value="' + iso(today()) + '"></label></div>' +
    '<div id="cf_desc" class="small muted" style="margin:-6px 0 10px"></div>' +
    '<label class="f"><span>Km <small>opcional</small></span><input id="cf_km" inputmode="numeric" value="' + esc(c.km || '') + '"></label>' +
    '<label class="f"><span>Nota <small>opcional</small></span><input id="cf_nota" placeholder="ej: se prendió la luz en ruta"></label>' +
    '<div class="row"><button class="btn grow" onclick="guardarCodigoFalla(\'' + c.id + '\')">Guardar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
}
export function onCodigoFalla() {
  const c = val('cf_codigo').toUpperCase(), el = document.getElementById('cf_desc');
  if (el) el.textContent = codigoValido(c) ? (describirCodigo(c) || 'Código sin descripción en la lista') : c.length >= 5 ? 'El formato es una letra y 4 caracteres, ej: P0171' : '';
}
export async function guardarCodigoFalla(carId) {
  const c = carDe(carId); if (!c) return;
  const codigo = val('cf_codigo').toUpperCase();
  if (!codigoValido(codigo)) { toast('El código tiene que ser como P0171', 'error'); return; }
  const nuevo = { id: uid(), codigo, descripcion: describirCodigo(codigo), fecha: val('cf_fecha') || iso(today()), km: +val('cf_km') || 0, nota: val('cf_nota'), origen: 'manual' };
  await guardarYVolver(c, { codigosFalla: (c.codigosFalla || []).concat([nuevo]) }, 'mant', 'Código cargado');
}
export async function resolverCodigoFalla(carId, id) {
  const c = carDe(carId); if (!c) return;
  await guardarYVolver(c, { codigosFalla: (c.codigosFalla || []).map(x => (x.id === id ? Object.assign({}, x, { resuelto: iso(today()) }) : x)) }, 'mant', 'Marcado como resuelto');
}
export function leerOBD(carId) {
  const c = carDe(carId); if (!c) return;
  openModal('<h3>Leer con escáner Bluetooth</h3>' +
    '<div class="small muted" style="margin-bottom:10px">Necesitás un adaptador OBD-II <b>ELM327 Bluetooth LE (4.0)</b> enchufado debajo del volante, el auto en contacto y Chrome en un celular Android. Los adaptadores Bluetooth "clásicos" y los iPhone no funcionan desde la web.</div>' +
    (obdDisponible() ? '' : '<div class="card small" style="color:var(--warn)">Este navegador no permite Bluetooth desde la web. Probá desde Chrome en Android, o cargá el código a mano.</div>') +
    '<div id="obd_estado" class="small" style="margin:8px 0"></div>' +
    '<div class="row"><button class="btn grow" id="obd_btn" onclick="ejecutarLecturaOBD(\'' + c.id + '\')"' + (obdDisponible() ? '' : ' disabled') + '>Conectar y leer</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cerrar</button></div>');
}
export async function ejecutarLecturaOBD(carId) {
  const c = carDe(carId); if (!c) return;
  const st = document.getElementById('obd_estado'), btn = document.getElementById('obd_btn');
  const msg = (t, color) => { if (st) { st.textContent = t; st.style.color = color || 'var(--muted)'; } };
  if (btn) btn.disabled = true;
  try {
    const r = await leerCodigosOBD(t => msg(t));
    const hoy = iso(today());
    const yaActivos = new Set((c.codigosFalla || []).filter(x => !x.resuelto).map(x => x.codigo));
    const nuevos = r.guardados.map(cod => ({ cod, pendiente: false })).concat(r.pendientes.map(cod => ({ cod, pendiente: true })))
      .filter(x => !yaActivos.has(x.cod))
      .map(x => ({ id: uid(), codigo: x.cod, descripcion: describirCodigo(x.cod), fecha: hoy, km: +c.km || 0, origen: 'escaner', pendiente: x.pendiente }));
    if (!r.guardados.length && !r.pendientes.length) { msg('El auto no tiene códigos de falla guardados. 👍', 'var(--ok)'); if (btn) btn.disabled = false; return; }
    if (!nuevos.length) { msg('Los códigos que tiene ya estaban cargados: ' + r.guardados.concat(r.pendientes).join(', '), 'var(--muted)'); if (btn) btn.disabled = false; return; }
    await guardarYVolver(c, { codigosFalla: (c.codigosFalla || []).concat(nuevos) }, 'mant', nuevos.length + ' código' + (nuevos.length === 1 ? '' : 's') + ' leído' + (nuevos.length === 1 ? '' : 's') + ': ' + nuevos.map(x => x.codigo).join(', '));
  } catch (e) {
    const m = (e && e.message) || 'error';
    msg(/cancel|chosen/i.test(m) ? 'No elegiste ningún adaptador.' : 'No se pudo leer: ' + m, 'var(--bad)');
    if (btn) btn.disabled = false;
  }
}

/* ---------- Auto problema ---------- */
export function badgeAutoProblema(c) {
  const p = autoProblema(c);
  return p ? ' ' + badge('warn', 'Auto problema: ' + p.visitas + ' visitas al taller en 6 meses') : '';
}

/* ---------- Al guardar la ficha: historiales ---------- */
export function completarAuto(ex, o) {
  const hoy = iso(today());
  const sa = document.getElementById('c_seguroApps');
  if (sa) o.seguroApps = sa.value;
  // Historial de mediciones de cubiertas
  const hist = (ex && ex.neumaticosHist) || [];
  const nuevas = [];
  POS_CUBIERTA.forEach(([pos]) => {
    const antes = +(((ex && ex.neumaticos) || {})[pos] || {}).profundidad || 0;
    const ahora = +((o.neumaticos || {})[pos] || {}).profundidad || 0;
    if (ahora && ahora !== antes) nuevas.push({ fecha: (o.neumaticos[pos].fecha || hoy), pos, mm: ahora, km: +o.km || 0 });
  });
  if (nuevas.length || (ex && ex.neumaticosHist)) o.neumaticosHist = hist.concat(nuevas);
  // Historial del valor de mercado
  const vAntes = +((ex && ex.valorMercado) || 0), vAhora = +o.valorMercado || 0;
  const dolar = leerDolar('c_dolarMercado') || 0;
  // Escribir el dólar de hoy también confirma el valor de hoy. Si no cambió nada, conValorDeHoy devuelve null y no se toca.
  if (vAhora && (vAhora !== vAntes || dolar)) Object.assign(o, conValorDeHoy(ex || {}, vAhora, dolar));
  // Si se renovó la VTV, el turno ya pasó: queda en el historial
  if (ex && o.vtv && o.vtv !== ex.vtv && o.vtvTurno && o.vtvTurno.fecha && o.vtvTurno.fecha <= hoy) { o.vtvHistorial = historialConTurno(o); o.vtvTurno = null; }
  return o;
}
