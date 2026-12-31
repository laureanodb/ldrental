// Carpeta legal del auto: título, cédula, formulario 08, prenda e informe de dominio juntos, con sus archivos y
// dónde está guardado el original en papel. Los archivos son los mismos de la sección "Archivos" (c.files).
import { esc, fdate, val } from '../utils.js';
import { toast } from '../modal.js';
import { de } from '../memo.js';
import { badge, driverName } from '../calc.js';
import { carpetaLegal, conOriginal } from '../calc-auto.js';
import { attach, patchDoc } from '../files.js';
import { modoConsultaActivo } from '../consulta.js';

const carDe = id => de('cars', 'id', id)[0];
const soloMirar = () => { if (!modoConsultaActivo()) return false; toast('No se puede guardar: modo solo consulta activado', 'error'); return true; };

// El nombre va en data-*: así un archivo con comillas en el nombre también se abre.
const verArchivo = (f, titulo) => (f.link
  ? '<a class="btn sec sm" target="_blank" rel="noopener" href="' + esc(f.link) + '">Abrir link</a>'
  : '<button type="button" class="btn sec sm" data-id="' + esc(f.id) + '" data-nombre="' + esc(f.name || titulo) + '" onclick="viewFile(this.dataset.id,this.dataset.nombre)">Ver</button>');
const filaArchivo = (f, titulo, detalle) => '<div class="row between small cl-archivo" style="padding:4px 0;gap:8px"><span style="min-width:0;overflow-wrap:anywhere">' + esc(titulo) + (detalle ? ' <span class="muted">· ' + esc(detalle) + '</span>' : '') + '</span>' + verArchivo(f, titulo) + '</div>';

function documentoHtml(c, d, editable) {
  return '<div class="card" data-legal="' + d.k + '"><div class="row between" style="gap:8px"><b>' + esc(d.label) + '</b>' +
    (d.k === 'form08' ? (d.firmado ? badge('ok', '08 firmado') : badge('mute', 'Sin marcar como firmado')) : '') + '</div>' +
    (d.archivos.length ? d.archivos.map(f => filaArchivo(f, f.name || d.label, f.fecha ? fdate(f.fecha) : '')).join('') : '<div class="small muted" style="padding:4px 0">Sin archivo</div>') +
    d.autorizados.map(x => filaArchivo(x.foto, 'Cédula de autorizado', x.choferId ? driverName(x.choferId) : x.nombre)).join('') +
    '<div class="small" style="margin-top:4px;overflow-wrap:anywhere"><span class="muted">Dónde está el original:</span> ' + (d.original ? esc(d.original) : '<span class="muted">sin anotar</span>') + '</div>' +
    (editable ? '<div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap"><label class="btn sec sm filebtn grow">Subir foto o PDF<input id="clIn_' + d.k + '" type="file" accept="image/*,application/pdf" aria-label="Subir ' + esc(d.label) + '" onchange="subirDocLegal(\'' + c.id + '\',\'' + d.k + '\')"></label>' +
      '<button type="button" class="btn sec sm grow" onclick="originalLegalForm(\'' + c.id + '\',\'' + d.k + '\')">' + (d.original ? 'Cambiar dónde está' : 'Anotar dónde está') + '</button></div>' : '') + '</div>';
}
function documentosHtml(c) {
  const editable = !modoConsultaActivo();
  return carpetaLegal(c).map(d => documentoHtml(c, d, editable)).join('');
}
export function seccionCarpetaLegal(c) {
  return '<div id="carpetaLegal">' + documentosHtml(c) + '</div><div id="clStatus" class="small" role="status" style="overflow-wrap:anywhere"></div>' +
    '<div class="small muted" style="margin-top:6px">Son los mismos archivos que ves en "Archivos". Para quitar uno, hacelo desde ahí.</div>';
}
// Redibuja solo la carpeta: lo que se esté editando en el resto de la ficha no se toca.
export function renderCarpetaLegal(carId) {
  const el = document.getElementById('carpetaLegal'), c = carDe(carId);
  if (el && c) el.innerHTML = documentosHtml(c);
}
export async function subirDocLegal(carId, k) {
  if (soloMirar()) return;
  await attach('cars', carId, 'clIn_' + k, null, k);
}

/* ---------- Dónde está el original ---------- */
export function cerrarOriginalLegal() { const m = document.getElementById('modal2'); if (m) { m.classList.remove('open'); m.innerHTML = ''; } }
export function originalLegalForm(carId, k) {
  if (soloMirar()) return;
  const c = carDe(carId), d = c && carpetaLegal(c).find(x => x.k === k); if (!d) return;
  const m = document.getElementById('modal2');
  m.innerHTML = '<div class="scrim" onclick="cerrarOriginalLegal()"></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="cl_tit">' +
    '<h3 id="cl_tit" style="margin-bottom:2px">' + esc(d.label) + '</h3><div class="small muted" style="margin-bottom:12px">' + esc(c.patente || 'Auto sin patente') + '</div>' +
    '<label class="f"><span>Dónde está el original</span><input id="cl_original" value="' + esc(d.original) + '" placeholder="ej: caja fuerte de la oficina, en la gestoría" autocomplete="off"></label>' +
    '<div class="row"><button class="btn grow" id="cl_btn" onclick="guardarOriginalLegal(\'' + c.id + '\',\'' + d.k + '\')">Guardar</button><button class="btn sec" onclick="cerrarOriginalLegal()">Cancelar</button></div></div>';
  m.classList.add('open');
}
export async function guardarOriginalLegal(carId, k) {
  const btn = document.getElementById('cl_btn'); if (btn && btn.disabled) return;
  const original = val('cl_original').trim(), c = carDe(carId); // el auto como está ahora, no como estaba al abrir la ficha
  if (!c) { toast('No se encontró el auto.', 'error'); return; }
  const actual = x => carpetaLegal(x).find(d => d.k === k).original;
  if (actual(c) === original) { cerrarOriginalLegal(); return; }
  if (btn) btn.disabled = true;
  try {
    if (!(await patchDoc('cars', carId, { carpetaLegal: conOriginal(c, k, original) }))) return;
    cerrarOriginalLegal(); renderCarpetaLegal(carId);
    // Si otra persona lo cambió a la vez y se eligió dejar lo suyo, save() ya lo avisó.
    if (actual(carDe(carId)) === original) toast(original ? 'Guardado dónde está el original' : 'Se borró dónde está el original');
  } finally { if (btn) btn.disabled = false; }
}
