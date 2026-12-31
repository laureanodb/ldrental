// Acta de entrega y de devolución del auto: km, combustible, elementos, limpieza, daños,
// fotos y la firma de los dos en el celular. Sale un PDF con membrete que queda en los
// archivos del auto. En la devolución se compara con el acta de entrega (km y daños nuevos).
// El chofer también puede firmarla después, desde su portal: ver "Firma desde el portal", más abajo.
import { S, as } from '../state.js';
import { explicacion } from '../explicacion.js';
import { esc, uid, iso, today, fdate } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { driverName } from '../calc.js';
import { ELEMENTOS_SEGURIDAD } from '../constants.js';
import { subirArchivoSuelto, patchDoc, renderFiles } from '../files.js';
import { bajarArchivo, hydrateThumbs } from '../storage.js';
import { membrete, pies, proximoNumero } from '../membrete.js';
import { modoConsultaActivo } from '../consulta.js';
import { telWa } from '../telefono.js';
import { blobADataUrl } from '../contrato.js';
import { urlPortal, linkVencido } from './portal-ajustes.js';
import { TIPOS_DANO } from './danos.js';
import { LADOS, nombreLado, nombreTipoActa, estadoActa, firmaDeActa, ultimaEntrega } from '../../supabase/functions/_shared/actas.js';

const COMBUSTIBLE = ['Reserva', '1/4', '1/2', '3/4', 'Lleno'];
const EXTRAS = [['llaves', 'Llaves (todas las copias)'], ['cedula', 'Cédula del auto'], ['seguro', 'Credencial del seguro'], ['auxilio', 'Rueda de auxilio y criquet']];
const MAX_FOTOS = 4; // las que van sin lado
const EXISTENTES_POR_VEZ = 30;
const tipoDano = t => (TIPOS_DANO.find(x => x[0] === t) || [0, 'Daño'])[1];
const carDe = id => de('cars', 'id', id)[0];
const el = id => document.getElementById(id);
const firmas = {};

/* ---------- En la ficha del auto ---------- */
const filaActa = (c, a) => '<div class="small muted" style="padding:2px 0">' + fdate(a.fecha) + ' · ' + (a.tipo === 'entrega' ? 'Entrega' : 'Devolución') + ' · ' + esc(driverName(a.choferId) || 'sin chofer') + ' · ' + Number(a.km || 0).toLocaleString('es-AR') + ' km · N° ' + esc(a.numero) +
  ({ firmada: ' · firmada desde el portal', cancelada: ' · pedido de firma cancelado' }[estadoActa(c, a)] || '') + '</div>';
function tarjetaActaRemota(c, a) {
  const ids = '\'' + c.id + '\',\'' + a.id + '\'', f = firmaDeActa(c, a);
  return '<div class="card" data-acta="' + esc(a.id) + '" style="margin:8px 0"><div class="row between" style="gap:8px"><b>Acta de ' + nombreTipoActa(a.tipo) + (f ? ' firmada' : ' esperando la firma del chofer') + '</b><span class="badge ' + (f ? 'b-ok">Firmada' : 'b-warn">Pendiente') + '</span></div>' +
    filaActa(c, a) +
    (f ? '<div class="small muted">Firmó ' + esc(f.nombreFirmante || '') + (f.dniFirmante ? ' · DNI ' + esc(f.dniFirmante) : '') + '. Falta generar el PDF con las dos firmas.</div>' +
        '<div class="row" style="margin-top:8px"><button class="btn sm grow" onclick="generarActaFirmada(' + ids + ',this)">Generar y descargar el acta</button></div>'
      : '<div class="row" style="margin-top:8px;gap:8px"><button class="btn sec sm grow" onclick="avisoFirmaActa(' + ids + ')">Link para el chofer</button>' +
        '<button class="btn sec sm" onclick="confirmDel(this,()=>cancelarFirmaActa(' + ids + '))">Cancelar pedido</button></div>') + '</div>';
}
function actasHtml(c) {
  const todas = (c.actas || []).slice().sort((a, b) => String(b.fecha).localeCompare(a.fecha));
  // Las que esperan algo se ven siempre, aunque haya otras más nuevas.
  const abierta = a => { const e = estadoActa(c, a); return e === 'pendiente' || (e === 'firmada' && !a.archivo); };
  const A = todas.filter(a => !abierta(a)).slice(0, 3);
  return '<div class="card" style="margin-bottom:10px"><div class="row between" style="gap:8px"><b>Actas de entrega y devolución</b></div>' +
    todas.filter(abierta).map(a => tarjetaActaRemota(c, a)).join('') +
    (todas.length ? A.map(a => filaActa(c, a)).join('') : '<div class="small muted">Todavía no hay actas.</div>') +
    '<div class="row" style="margin-top:8px;gap:8px"><button class="btn sec sm grow" onclick="actaForm(\'' + c.id + '\',\'entrega\')">Acta de entrega</button><button class="btn sec sm grow" onclick="actaForm(\'' + c.id + '\',\'devolucion\')">Acta de devolución</button></div></div>';
}
export const seccionActas = c => '<div id="seccionActas">' + actasHtml(c) + '</div>';
// Redibuja solo las actas: lo que se esté editando en el resto de la ficha no se toca.
function redibujarActas(carId) {
  const x = el('seccionActas'), c = carDe(carId);
  if (x && c) x.innerHTML = actasHtml(c);
}

/* ---------- Formulario ---------- */
const fotosDelAuto = c => (c.files || []).map((f, i) => ({ f, i })).filter(({ f }) => f.cat === 'fotos' && !f.link && String(f.type || '').startsWith('image/'))
  .sort((a, b) => String(b.f.fecha || '').localeCompare(String(a.f.fecha || '')) || b.i - a.i).map(x => x.f);

export function actaForm(carId, tipo) {
  const c = carDe(carId); if (!c) return;
  const choferId = c.choferId || ((c.historialChoferes || []).slice(-1)[0] || {}).choferId || '';
  const abiertos = (c.danos || []).filter(d => !d.reparado);
  const entrega = ultimaEntrega(c), existentes = fotosDelAuto(c).length;
  const chk = (id, l, on) => '<label class="chk"><input type="checkbox" class="ac_el" data-k="' + id + '"' + (on ? ' checked' : '') + '><span>' + l + '</span></label>';
  openModal('<h3>Acta de ' + nombreTipoActa(tipo) + ' · ' + esc(c.patente) + '</h3>' +
    explicacion('Completala con el chofer al lado. Al final firman los dos en la pantalla y queda el PDF en los archivos del auto. Si el chofer no está con vos, firmá vos y mandásela para que la firme desde su portal.') +
    '<label class="f"><span>Chofer</span><select id="ac_chofer"><option value="">Sin chofer</option>' + S.drivers.filter(d => !d.prospecto).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre))).map(d => '<option value="' + d.id + '"' + (d.id === choferId ? ' selected' : '') + '>' + esc(d.nombre) + '</option>').join('') + '</select></label>' +
    '<div class="two"><label class="f"><span>Kilometraje</span><input id="ac_km" inputmode="numeric" value="' + esc(c.km || '') + '"></label>' +
    '<label class="f"><span>Combustible</span><select id="ac_comb">' + COMBUSTIBLE.map(x => '<option>' + x + '</option>').join('') + '</select></label></div>' +
    (tipo === 'devolucion' && entrega ? '<div class="small muted" style="margin:-4px 0 10px">En la entrega del ' + fdate(entrega.fecha) + ' tenía ' + Number(entrega.km || 0).toLocaleString('es-AR') + ' km y combustible ' + esc(entrega.combustible || '—') + '.</div>' : '') +
    '<div class="sec-t">Elementos</div>' + ELEMENTOS_SEGURIDAD.concat(EXTRAS).map(([k, l]) => chk(k, l, true)).join('') +
    '<label class="f" style="margin-top:8px"><span>Limpieza</span><select id="ac_limpio"><option>Limpio</option><option>Aceptable</option><option>Sucio</option></select></label>' +
    '<div class="sec-t">Daños</div>' + (abiertos.length ? abiertos.map((d, i) => '<div class="small">' + (i + 1) + '. ' + esc(tipoDano(d.tipo)) + (d.descripcion ? ': ' + esc(d.descripcion) : '') + ' <span class="muted">(' + fdate(d.fecha) + ')</span></div>').join('') : '<div class="small muted">Sin daños marcados.</div>') +
    '<button class="btn sec sm" style="margin:6px 0 10px" onclick="danosView(\'' + c.id + '\')">Marcar un daño en el mapa</button>' +
    '<label class="f"><span>Observaciones</span><textarea id="ac_obs" rows="3" placeholder="ej: rayón chico en paragolpes trasero, ya estaba"></textarea></label>' +
    '<div class="sec-t">Fotos por lado</div><div class="two" style="margin-bottom:10px">' +
      LADOS.map(([k, l]) => '<div><label class="btn sec block filebtn">' + l + '<input id="ac_lado_' + k + '" type="file" accept="image/*" aria-label="Foto: ' + l + '" onchange="actaFotoLado(\'' + k + '\')"></label><div id="ac_ladoTxt_' + k + '" class="small muted">Sin foto</div></div>').join('') + '</div>' +
    '<label class="btn sec block filebtn" style="margin-bottom:6px">Fotos del auto (hasta 4)<input id="ac_fotos" type="file" accept="image/*" multiple onchange="document.getElementById(\'ac_fotosTxt\').textContent=this.files.length?this.files.length+\' foto(s) lista(s)\':\'\'"></label><div id="ac_fotosTxt" class="small muted" style="margin-bottom:8px"></div>' +
    (existentes ? '<div id="ac_existentes"></div><button type="button" class="btn sec block" id="ac_verEx" style="margin-bottom:8px" onclick="actaVerExistentes(\'' + c.id + '\')">Usar fotos que ya están en los archivos (' + existentes + ')</button>' : '') +
    '<div class="sec-t">Firmas</div>' +
    '<label class="chk"><input type="checkbox" id="ac_remota" onchange="actaFirmaRemota()"><span>El chofer la firma después, desde su portal</span></label>' +
    '<div id="ac_f1Box"><div class="small muted">Firma del chofer</div><canvas id="ac_f1" width="600" height="180" style="width:100%;height:110px;border:1px solid var(--line);border-radius:8px;background:#fff;touch-action:none"></canvas><button class="btn sec sm" onclick="limpiarFirmaActa(\'ac_f1\')">Borrar</button></div>' +
    '<div class="small muted" style="margin-top:8px">Firma de la empresa</div><canvas id="ac_f2" width="600" height="180" style="width:100%;height:110px;border:1px solid var(--line);border-radius:8px;background:#fff;touch-action:none"></canvas><button class="btn sec sm" onclick="limpiarFirmaActa(\'ac_f2\')">Borrar</button>' +
    '<div class="row" style="margin-top:12px"><button class="btn grow" id="ac_btn" onclick="guardarActa(\'' + c.id + '\',\'' + tipo + '\')">Generar acta</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>');
  ['ac_f1', 'ac_f2'].forEach(pad);
}
export function actaFirmaRemota() {
  const si = el('ac_remota').checked;
  el('ac_f1Box').style.display = si ? 'none' : '';
  el('ac_btn').textContent = si ? 'Mandar a firmar' : 'Generar acta';
}
function pad(id) {
  const cv = el(id); if (!cv) return;
  const ctx = cv.getContext('2d'); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#111';
  firmas[id] = false;
  let ult = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.addEventListener('pointerdown', e => { ult = pos(e); cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { if (!ult) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(ult[0], ult[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); ult = p; firmas[id] = true; });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => cv.addEventListener(ev, () => { ult = null; }));
}
export function limpiarFirmaActa(id) {
  const cv = el(id); if (!cv) return;
  cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); firmas[id] = false;
}

/* ---------- Fotos ---------- */
// Cada lado lleva una sola foto: vale la última elegida, sea nueva o de los archivos.
const existentesElegidas = () => [...document.querySelectorAll('.ac_ex')].filter(s => s.value);
function mostrarLados() {
  LADOS.forEach(([k]) => {
    el('ac_ladoTxt_' + k).textContent = el('ac_lado_' + k).files.length ? '✓ Foto nueva' : existentesElegidas().some(s => s.value === k) ? '✓ De los archivos' : 'Sin foto';
  });
}
export function actaFotoLado(k) {
  if (el('ac_lado_' + k).files.length) existentesElegidas().filter(s => s.value === k).forEach(s => { s.value = ''; });
  mostrarLados();
}
export function actaFotoExistente(sel) {
  if (nombreLado(sel.value)) {
    existentesElegidas().filter(s => s !== sel && s.value === sel.value).forEach(s => { s.value = ''; });
    el('ac_lado_' + sel.value).value = '';
  }
  mostrarLados();
}
// Las fotos del auto que ya están guardadas (las de WhatsApp, las del portal y las demás), de a tandas.
export function actaVerExistentes(carId) {
  const caja = el('ac_existentes'), btn = el('ac_verEx'), L = fotosDelAuto(carDe(carId) || {});
  const desde = caja.querySelectorAll('.ac_ex').length, tanda = document.createElement('div');
  tanda.innerHTML = L.slice(desde, desde + EXISTENTES_POR_VEZ).map(f => '<div class="card row" style="gap:8px"><img class="fthumb" alt="" data-path="' + esc(f.id) + '"><div class="grow small muted" style="min-width:0;overflow-wrap:anywhere">' + fdate(f.fecha) + (f.subidoPorChofer ? ' · chofer' : '') + '<br>' + esc(f.name || '') + '</div>' +
    '<select class="ac_ex" data-id="' + esc(f.id) + '" aria-label="Usar esta foto como" style="width:auto;max-width:45%" onchange="actaFotoExistente(this)"><option value="">No usar</option>' + LADOS.map(([k, l]) => '<option value="' + k + '">' + l + '</option>').join('') + '<option value="auto">Otra foto</option></select></div>').join('');
  caja.appendChild(tanda); hydrateThumbs(tanda);
  const faltan = L.length - desde - EXISTENTES_POR_VEZ;
  if (faltan > 0) btn.textContent = 'Ver más (' + faltan + ')'; else btn.style.display = 'none';
}
// Lo elegido en el formulario: { lado, file } las nuevas y { lado, id } las que ya estaban. Primero las de cada lado.
function fotosElegidas() {
  const ex = existentesElegidas().map(s => ({ lado: nombreLado(s.value) ? s.value : '', id: s.dataset.id }));
  const porLado = LADOS.map(([k]) => { const f = el('ac_lado_' + k).files[0]; return f ? { lado: k, file: f } : ex.find(x => x.lado === k); }).filter(Boolean);
  const sueltas = [...(el('ac_fotos').files || [])].slice(0, MAX_FOTOS).map(file => ({ lado: '', file })).concat(ex.filter(x => !x.lado));
  return { porLado, sueltas };
}
// Foto achicada en JPEG para meter en el PDF.
async function fotoParaPdf(f) {
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return { url: cv.toDataURL('image/jpeg', 0.7), w: cv.width, h: cv.height };
}
const cualFoto = f => (f.lado ? 'la foto de ' + nombreLado(f.lado) : 'una de las fotos');
async function prepararFotos(L) {
  const out = [];
  for (const f of L) {
    let blob = f.file;
    if (!blob) {
      try { blob = await bajarArchivo(f.id); } catch (e) {
        // Si la borraron de los archivos, el acta sale igual y lo dice. Si fue un corte de internet, no sale incompleta.
        if (!e.borrado) throw new Error('no se pudo bajar ' + cualFoto(f) + '. Probá de nuevo');
        out.push({ lado: f.lado, falta: true }); continue;
      }
    }
    try { out.push(Object.assign({ lado: f.lado }, await fotoParaPdf(blob))); } catch (e) {
      if (f.lado || f.id) throw new Error('no se pudo leer ' + cualFoto(f) + '. Elegí otra');
      /* foto suelta ilegible: se saltea */
    }
  }
  return out;
}

/* ---------- El acta: texto y PDF ---------- */
// El texto como lista de [título, [[dato, valor], …]]: el mismo para el PDF y para lo que lee el chofer en su portal.
function contenidoActa(c, x, entrega, abiertos, nuevos) {
  const etiqueta = k => (ELEMENTOS_SEGURIDAD.concat(EXTRAS).find(e => e[0] === k) || [0, k])[1];
  const dev = x.tipo === 'devolucion' && entrega;
  const out = [['Vehículo', [
    ['Auto', [c.marca, c.modelo, c.anio].filter(Boolean).join(' ') + ' · Patente ' + (c.patente || '')],
    ['Chofer', driverName(x.choferId) || '—'],
    ['Fecha', fdate(x.fecha)],
    ['Kilometraje', x.km.toLocaleString('es-AR') + ' km' + (dev ? ' (' + (x.km - (+entrega.km || 0)).toLocaleString('es-AR') + ' km desde la entrega del ' + fdate(entrega.fecha) + ')' : '')],
    ['Combustible', x.combustible + (dev && entrega.combustible ? ' (en la entrega: ' + entrega.combustible + ')' : '')],
    ['Limpieza', x.limpieza]]],
  ['Elementos', x.elementos.map(e => [etiqueta(e.k), e.ok ? 'Sí' : 'NO'])],
  ['Daños', abiertos.length ? abiertos.map((d, i) => [(i + 1) + '. ' + tipoDano(d.tipo), (d.descripcion || '—') + ' (' + fdate(d.fecha) + ')' + (nuevos.includes(d) ? ' — NUEVO' : '')]) : [['Estado', 'Sin daños marcados']]]];
  if (x.observaciones) out.push(['Observaciones', [['', x.observaciones]]]);
  return out;
}
// `pie`: líneas extra debajo de las firmas (los datos de la firma desde el portal).
async function pdfActa(a, contenido, fotos, f1, f2, pie = []) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = membrete(doc, { titulo: 'Acta de ' + nombreTipoActa(a.tipo), numero: a.numero, fecha: a.fecha });
  const mg = 15, W = 180;
  const linea = (l, t) => { if (y > 270) { doc.addPage(); y = 20; } doc.setTextColor(110); doc.text(l, mg, y); doc.setTextColor(0); doc.text(doc.splitTextToSize(String(t), W - 50), mg + 50, y); y += 6 * Math.max(1, doc.splitTextToSize(String(t), W - 50).length); };
  const titulo = t => { y += 3; if (y > 265) { doc.addPage(); y = 20; } doc.setFont(undefined, 'bold'); doc.text(t, mg, y); doc.setFont(undefined, 'normal'); y += 7; };
  contenido.forEach(([t, filas]) => { titulo(t); filas.forEach(([l, v]) => linea(l, v)); });
  const porLado = fotos.filter(f => f.lado && !f.falta), sueltas = fotos.filter(f => !f.lado && !f.falta), faltan = fotos.filter(f => f.falta);
  if (porLado.length) {
    titulo('Fotos por lado');
    porLado.forEach((f, i) => {
      if (i % 2 === 0 && y + 68 > 280) { doc.addPage(); y = 20; }
      const k = Math.min(86 / f.w, 60 / f.h), x = mg + (i % 2) * 94;
      doc.addImage(f.url, 'JPEG', x, y, f.w * k, f.h * k);
      doc.text(nombreLado(f.lado), x, y + 65);
      if (i % 2 === 1 || i === porLado.length - 1) y += 72;
    });
  }
  if (sueltas.length) {
    titulo('Fotos');
    let x = mg;
    sueltas.forEach(f => { const w = 86, h = Math.min(65, w * f.h / f.w); if (x + w > mg + W + 1) { x = mg; y += 68; } if (y + h > 280) { doc.addPage(); y = 20; x = mg; } doc.addImage(f.url, 'JPEG', x, y, w, h); x += w + 8; });
    y += 70;
  }
  if (faltan.length) linea('Fotos borradas', faltan.map(f => nombreLado(f.lado) || 'Otra foto').join(', ') + ' (ya no están en los archivos del auto)');
  if (y > 235) { doc.addPage(); y = 20; }
  y += 6;
  doc.addImage(f1, 'PNG', mg, y, 70, 21); doc.addImage(f2, 'PNG', mg + 95, y, 70, 21);
  y += 24; doc.setFontSize(8);
  doc.text('Firma del chofer: ' + (driverName(a.choferId) || ''), mg, y); doc.text('Firma de la empresa', mg + 95, y);
  y += 6;
  pie.forEach(t => doc.splitTextToSize(t, W).forEach(l => { doc.text(l, mg, y); y += 4; }));
  pies(doc, a.numero);
  return doc;
}
const nombrePdf = (c, a) => 'acta-' + a.tipo + '-' + String(c.patente || 'auto').replace(/\s/g, '') + '-' + a.fecha + '.pdf';
const archivoPdf = (up, name) => ({ id: up.id, name, cat: 'acta', type: 'application/pdf', size: up.size, fecha: iso(today()) });
async function subirPdf(doc, nombre) { return subirArchivoSuelto(new File([doc.output('blob')], nombre, { type: 'application/pdf' })); }

export async function guardarActa(carId, tipo) {
  const c = carDe(carId); if (!c) return;
  const remota = Boolean(el('ac_remota') && el('ac_remota').checked);
  const v = id => ((el(id) || {}).value || '').trim();
  const choferId = v('ac_chofer');
  if (remota) {
    const no = modoConsultaActivo() ? 'No se puede guardar: modo solo consulta activado' : sinPortal(choferId);
    if (no) { toast(no, 'error'); return; }
    if (!firmas.ac_f2) { toast('Falta la firma de la empresa'); return; }
  } else if (!firmas.ac_f1 || !firmas.ac_f2) { toast('Faltan las firmas del chofer y de la empresa'); return; }
  const { porLado, sueltas } = fotosElegidas();
  if (sueltas.length > MAX_FOTOS) { toast('Son hasta ' + MAX_FOTOS + ' fotos sin lado y elegiste ' + sueltas.length + ': sacá alguna o asignala a un lado'); return; }
  const elegidas = porLado.concat(sueltas);
  const btn = el('ac_btn'); if (btn) btn.disabled = true;
  try {
    const acta = { id: uid(), tipo, fecha: iso(today()), choferId, km: Math.round(+v('ac_km') || 0), combustible: v('ac_comb'), limpieza: v('ac_limpio'), elementos: [...document.querySelectorAll('.ac_el')].map(x => ({ k: x.dataset.k, ok: x.checked })), observaciones: v('ac_obs') };
    const f1 = remota ? '' : el('ac_f1').toDataURL('image/png'), f2 = el('ac_f2').toDataURL('image/png');
    const entrega = ultimaEntrega(c);
    const abiertos = (c.danos || []).filter(d => !d.reparado);
    const nuevos = tipo === 'devolucion' && entrega ? abiertos.filter(d => d.fecha >= entrega.fecha) : [];
    acta.danosNuevos = nuevos.map(d => d.id);
    const contenido = contenidoActa(c, acta, entrega, abiertos, nuevos);
    if (remota) { await mandarActaAFirmar(c, acta, contenido, elegidas, f2); return; }

    const fotos = await prepararFotos(elegidas);
    acta.numero = proximoNumero('acta');
    const doc = await pdfActa(acta, contenido, fotos, f1, f2);
    const nombre = nombrePdf(c, acta);
    const up = await subirPdf(doc, nombre);
    doc.save(nombre);
    acta.archivo = up ? up.id : '';
    // Qué lado es cada foto y, si ya estaba en los archivos del auto, cuál es. Las demás quedan solo en el PDF.
    const refs = elegidas.filter(f => f.lado || f.id).map(f => Object.assign({ lado: f.lado }, f.id ? { id: f.id } : {}));
    if (refs.length) acta.fotos = refs;
    const patch = conActa(carDe(carId) || c, acta);
    if (up) patch.files = (patch.files || []).concat([archivoPdf(up, nombre)]);
    if (await save('cars', patch)) { toast('Acta generada' + (up ? ' y guardada en los archivos del auto' : '')); window.carForm(carId); }
  } catch (e) {
    toast('No se pudo ' + (remota ? 'mandar a firmar' : 'generar') + ' el acta: ' + ((e && e.message) || 'error'));
  } finally { if (btn) btn.disabled = false; }
}
// El auto con el acta nueva, y con el km si el del acta es mayor.
function conActa(c, acta) {
  const o = Object.assign({}, c, { actas: (c.actas || []).concat([acta]) });
  if (acta.km > (+c.km || 0)) { o.km = acta.km; o.kmHistorial = (c.kmHistorial || []).concat([{ fecha: iso(today()), km: acta.km, origen: 'acta' }]); }
  return o;
}

/* ---------- Firma desde el portal ---------- */
// Queda guardada el acta con el texto exacto, las fotos y la firma de la empresa, esperando la del chofer. Él la lee y la
// firma en su portal (función portal-chofer, que deja la firma en c.firmasActas) y desde la ficha del auto se genera el
// PDF con las dos firmas. La app no le manda nada: el link se copia o se manda a mano.
function sinPortal(choferId) {
  const d = choferId && de('drivers', 'id', choferId)[0];
  if (!d) return 'Elegí el chofer que la va a firmar';
  if (!d.portalToken) return 'Primero generá el link del portal en la ficha del chofer (solapa Datos)';
  return d.inactivo || d.portalDesactivado || linkVencido(d) ? 'El link del portal de ' + d.nombre + ' no está activo: revisalo en su ficha (solapa Datos)' : '';
}
async function borrarSubidos(ids) { for (const id of ids) { try { await as.delete(id); } catch (e) { /* queda para "Buscar archivos huérfanos" */ } } }
async function mandarActaAFirmar(c, acta, contenido, elegidas, f2) {
  if (!as || !navigator.onLine) throw new Error('hace falta internet para mandarla a firmar');
  const subidos = [];
  let guardada = false;
  try {
    const firma = await as.upload(dataUrlABlob(f2)); subidos.push(firma.id);
    const fotos = [];
    for (const f of elegidas) {
      if (f.id) { fotos.push({ lado: f.lado, id: f.id }); continue; }
      const up = await subirArchivoSuelto(f.file);
      if (!up) throw new Error('no se pudo subir ' + cualFoto(f));
      subidos.push(up.id); fotos.push({ lado: f.lado, id: up.id });
    }
    Object.assign(acta, { numero: proximoNumero('acta'), archivo: '', pedidoFirma: new Date().toISOString(), contenido, fotos, firmaEmpresa: firma.id });
    // Si otra persona cambió las actas a la vez y se eligió dejar lo suyo, esta no quedó.
    guardada = await save('cars', conActa(carDe(c.id) || c, acta)) && (carDe(c.id).actas || []).some(a => a.id === acta.id);
  } finally { if (!guardada) await borrarSubidos(subidos); }
  if (guardada) avisoFirmaActa(c.id, acta.id);
}
function dataUrlABlob(u) {
  return new Blob([Uint8Array.from(atob(u.split(',')[1]), x => x.charCodeAt(0))], { type: 'image/png' });
}
const buscarActa = (carId, actaId) => { const c = carDe(carId), a = c && (c.actas || []).find(x => x.id === actaId); return a ? { c, a, d: de('drivers', 'id', a.choferId)[0] } : null; };
export function avisoFirmaActa(carId, actaId) {
  const x = buscarActa(carId, actaId); if (!x || !x.d) { toast('No se encontró el acta o el chofer'); return; }
  const { c, a, d } = x, url = urlPortal(d);
  if (!url) { toast('El chofer no tiene link del portal: generalo en su ficha (solapa Datos)'); return; }
  const msg = 'Hola ' + (d.nombre || '').split(' ')[0] + ', ya está el acta de ' + nombreTipoActa(a.tipo) + ' del auto ' + (c.patente || '') + ' para que la leas y la firmes desde tu portal: ' + url;
  openModal('<h3>Acta esperando la firma</h3>' +
    '<div class="small muted" style="margin-bottom:12px">Quedó esperando la firma de ' + esc(d.nombre) + ', que la ve en su portal. La app no le manda nada: pasale el link vos. Cuando firme, el equipo recibe un aviso y generás el PDF con las dos firmas desde la ficha del auto.</div>' +
    (d.tel ? '<a class="btn block" style="margin-bottom:8px" target="_blank" rel="noopener" href="https://wa.me/' + esc(telWa(d.tel)) + '?text=' + encodeURIComponent(msg) + '">Abrir WhatsApp con el link</a>' : '') +
    '<button class="btn sec block" style="margin-bottom:8px" onclick="copiarLinkActa(\'' + c.id + '\',\'' + a.id + '\')">Copiar link del portal</button>' +
    '<button class="btn sec block" onclick="carForm(\'' + c.id + '\')">Volver al auto</button>');
}
export async function copiarLinkActa(carId, actaId) {
  const x = buscarActa(carId, actaId); if (!x || !x.d) return;
  try { await navigator.clipboard.writeText(urlPortal(x.d)); toast('Link copiado'); } catch (e) { toast('No se pudo copiar: ' + urlPortal(x.d)); }
}
const conCambio = (c, actaId, cambio) => c.actas.map(a => (a.id === actaId ? Object.assign({}, a, cambio) : a));
// El acta no se borra: queda en la lista como cancelada, y el chofer deja de verla.
export async function cancelarFirmaActa(carId, actaId) {
  const x = buscarActa(carId, actaId); if (!x || estadoActa(x.c, x.a) !== 'pendiente') { redibujarActas(carId); return; }
  if (!(await patchDoc('cars', carId, { actas: conCambio(x.c, actaId, { cancelada: new Date().toISOString() }) }))) return;
  const y = buscarActa(carId, actaId), e = y && estadoActa(y.c, y.a);
  if (e === 'cancelada') toast('Pedido de firma cancelado');
  else if (e === 'firmada') toast('El chofer la firmó justo antes: el acta quedó firmada');
  redibujarActas(carId);
}
export async function generarActaFirmada(carId, actaId, btn) {
  const x = buscarActa(carId, actaId); if (!x) return;
  const { c, a } = x, f = firmaDeActa(c, a);
  if (estadoActa(c, a) !== 'firmada') { toast('El acta todavía no está firmada'); return; }
  if (btn) btn.disabled = true;
  try {
    const f1 = await blobADataUrl(await bajarArchivo(f.firmaPath)), f2 = await blobADataUrl(await bajarArchivo(a.firmaEmpresa));
    const fotos = await prepararFotos(a.fotos || []);
    const hora = new Date(f.firmadoEn).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const pie = ['Firmada por el chofer desde su portal el ' + hora + ' (hora de Argentina) por ' + (f.nombreFirmante || '') + (f.dniFirmante ? ', DNI ' + f.dniFirmante : '') + ', quien declaró haberla leído y estar de acuerdo.' + (f.ip ? ' IP: ' + f.ip + '.' : ''), 'Código de verificación: ' + a.id];
    const doc = await pdfActa(a, a.contenido || [], fotos, f1, f2, pie);
    const nombre = nombrePdf(c, a);
    doc.save(nombre);
    if (modoConsultaActivo()) { toast('Acta descargada'); return; }
    const up = await subirPdf(doc, nombre);
    if (!up) return; // subirArchivoSuelto ya avisó; el botón sigue estando para probar de nuevo
    const ahora = buscarActa(carId, actaId);
    if (!ahora || !(await patchDoc('cars', carId, { actas: conCambio(ahora.c, actaId, { archivo: up.id }), files: (ahora.c.files || []).concat([archivoPdf(up, nombre)]) }))) { await borrarSubidos([up.id]); toast('El acta se descargó, pero no se pudo guardar en los archivos del auto. Probá de nuevo.', 'error'); return; }
    toast('Acta descargada y guardada en los archivos del auto');
    redibujarActas(carId);
    renderFiles('cars', carId);
  } catch (e) {
    toast('No se pudo generar el acta: ' + ((e && e.message) || 'error'));
  } finally { if (btn) btn.disabled = false; }
}
