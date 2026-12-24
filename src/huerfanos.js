import { S, sb } from './state.js';
import { BUCKET } from './config.js';
import { COLS } from './constants.js';
import { isAdmin } from './roles.js';
import { modoConsultaActivo } from './consulta.js';
import { getQueue } from './offline.js';
import { TABLA_HISTORIAL } from './historial-cambios.js';
import { toast, openModal, closeModal } from './modal.js';
import { settings } from './settings.js';
import { esc } from './utils.js';
import { fechaDMA } from './fechas.js';
import { horaArgentina } from './forms/historial-cambios-ui.js';

/* Dónde puede haber referencias a archivos. En vez de enumerar campo por campo (files, fotos, foto, pdfId,
   firmaPath, comprobantesPortal…) se recorre el registro entero: si mañana un dato nuevo guarda la ruta de un
   archivo en otro campo, también queda protegido. Una tabla nueva hay que sumarla acá (lo controla un test). */
export const TABLAS_CON_ARCHIVOS = COLS.concat(['cajachica', 'app_settings', TABLA_HISTORIAL]);
const COLUMNAS = { [TABLA_HISTORIAL]: 'id,valor_anterior,valor_nuevo' };
// Lo recién subido puede no tener registro todavía (un formulario sin guardar, el bot a mitad de camino).
const HORAS_RECIENTE = 24;
const MAX_EN_LISTA = 200;

// Todas las rutas de Storage ("2026/archivo.jpg") que aparecen en un valor, a cualquier profundidad.
// También las que están adentro de un texto más largo, como un link firmado.
export function rutasEn(valor, rutas = new Set()) {
  if (typeof valor === 'string') {
    if (!valor.includes('/') || valor.startsWith('data:')) return rutas;
    rutas.add(valor);
    (valor.match(/\d{4}\/[\w-]+\.\w+/g) || []).forEach(r => rutas.add(r));
  } else if (valor && typeof valor === 'object') Object.values(valor).forEach(v => rutasEn(v, rutas));
  return rutas;
}

// Lee la tabla del servidor, de a páginas. No usa fetchAll: esa función anota la versión de cada registro, y
// sin actualizar la pantalla se podrían pisar cambios de otra persona al guardar.
async function leerTabla(tabla) {
  const filas = [];
  for (;;) {
    const { data, error } = await sb.from(tabla).select(COLUMNAS[tabla] || 'id,data').order('id').range(filas.length, filas.length + 999);
    if (error) {
      // Una tabla opcional que no se creó no tiene nada. Cualquier otro error frena la búsqueda.
      if ((error.code === 'PGRST205' || error.code === '42P01') && !(S[tabla] || []).length) return [];
      throw new Error('no se pudo leer ' + tabla + ' (' + (error.message || 'error') + ')');
    }
    if (!data) throw new Error('no se pudo leer ' + tabla);
    if (!data.length) return filas;
    filas.push(...data);
  }
}
// Las rutas en uso: lo que hay en el servidor más lo que este celular todavía no sincronizó.
// Si algo no se puede leer tira error: con datos a medias se borrarían archivos en uso.
async function rutasEnUso() {
  const rutas = new Set();
  (await Promise.all(TABLAS_CON_ARCHIVOS.map(leerTabla))).forEach(filas => rutasEn(filas, rutas));
  COLS.forEach(c => rutasEn(S[c], rutas));
  [S.pendientes, settings, getQueue()].forEach(x => rutasEn(x, rutas));
  return rutas;
}

function fmtBytes(b) {
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB';
  return (b / (1024 * 1024)).toFixed(1) + ' MB';
}

let huerfanosActuales = [];

export async function buscarArchivosHuerfanos() {
  if (!isAdmin()) { toast('Solo un administrador puede hacer esto'); return; }
  openModal('<h3>Archivos huérfanos</h3><div class="small muted" id="hf_status">Buscando…</div>');
  const archivos = [], huerfanos = [];
  let totalBytes = 0, totalArchivos = 0, recientes = 0;
  try {
    const { data: carpetas, error } = await sb.storage.from(BUCKET).list('', { limit: 1000 });
    if (error) throw error;
    for (const carpeta of (carpetas || [])) {
      if (carpeta.id) continue;
      const { data: items } = await sb.storage.from(BUCKET).list(carpeta.name, { limit: 1000 });
      (items || []).forEach(it => {
        if (!it.id) return;
        const path = carpeta.name + '/' + it.name;
        const size = it.metadata && it.metadata.size;
        totalBytes += size || 0; totalArchivos++;
        archivos.push({ path, size, creado: Date.parse(it.created_at), subido: it.created_at });
      });
    }
    // Después de listar: lo que se guarde mientras tanto ya cuenta como usado.
    const enUso = await rutasEnUso();
    const desde = Date.now() - HORAS_RECIENTE * 3600e3;
    archivos.filter(x => !enUso.has(x.path)).forEach(x => { if (x.creado > desde) recientes++; else huerfanos.push(x); });
  } catch (e) {
    const el = document.getElementById('hf_status');
    if (el) { el.textContent = 'No se pudo buscar: ' + ((e && e.message) || 'error'); }
    return;
  }
  mostrarHuerfanos(huerfanos, totalBytes, totalArchivos, recientes);
}
// Cuáles son: nombre, carpeta, tamaño y fecha de subida, por carpeta y nombre. Lo que el listado no trae va con "—".
function listaHuerfanos(lista) {
  const filas = lista.map(x => { const i = x.path.lastIndexOf('/'); return { ...x, carpeta: x.path.slice(0, i), nombre: x.path.slice(i + 1) }; })
    .sort((a, b) => a.carpeta.localeCompare(b.carpeta, 'es') || a.nombre.localeCompare(b.nombre, 'es'));
  const quedan = filas.length - MAX_EN_LISTA;
  return '<div class="card small" id="hf_lista" style="margin-bottom:10px;max-height:300px;overflow:auto">' + filas.slice(0, MAX_EN_LISTA).map(x =>
    '<div class="hf-fila" style="padding:4px 0"><div style="overflow-wrap:anywhere"><b>' + esc(x.nombre) + '</b></div>' +
    '<div class="muted">Carpeta ' + (esc(x.carpeta) || '—') + ' · ' + (Number.isFinite(x.size) ? fmtBytes(x.size) : '—') + ' · ' +
    (fechaDMA(x.subido) || horaArgentina(x.subido || '') || '—') + '</div></div>').join('') + '</div>' +
    (quedan > 0 ? '<div class="small muted" style="margin-bottom:10px">Se muestran los primeros ' + MAX_EN_LISTA + '. ' +
      (quedan === 1 ? 'Queda 1 más sin mostrar: "Eliminar todos" también lo incluye.' : 'Quedan ' + quedan + ' más sin mostrar: "Eliminar todos" también los incluye.') + '</div>' : '');
}
function mostrarHuerfanos(lista, totalBytes, totalArchivos, recientes) {
  huerfanosActuales = lista;
  const total = lista.reduce((a, x) => a + (x.size || 0), 0);
  const limiteBytes = (settings.almacenamientoAvisoMB || 0) * 1024 * 1024;
  const pct = limiteBytes ? Math.round(totalBytes / limiteBytes * 100) : 0;
  const h = '<h3>Archivos huérfanos</h3>' +
  '<div class="card" style="margin-bottom:10px"><div class="row between small"><span class="muted">Almacenamiento total</span><b' + (pct >= 80 ? ' style="color:var(--warn)"' : '') + '>' + fmtBytes(totalBytes) + '</b></div>' +
  '<div class="small muted">' + totalArchivos + ' archivo' + (totalArchivos === 1 ? '' : 's') + (limiteBytes ? ' · ' + pct + '% del aviso configurado (' + settings.almacenamientoAvisoMB + ' MB)' : '') + '</div>' +
  (limiteBytes && pct >= 80 ? '<div class="small" style="color:var(--warn);margin-top:4px">Te estás acercando al límite. Considerá borrar archivos huérfanos o comprimir fotos viejas.</div>' : '') + '</div>' +
  (lista.length ? '<div class="small muted" style="margin-bottom:10px">' + lista.length + ' archivo' + (lista.length === 1 ? '' : 's') + ' sin ningún registro que lo use · ' + fmtBytes(total) + '</div>' + listaHuerfanos(lista) +
  '<button class="btn danger block" onclick="confirmDel(this,()=>confirmarBorrarHuerfanos())">Eliminar todos</button>'
  : '<div class="card muted">No se encontraron archivos huérfanos.</div>') +
  (recientes ? '<div class="small muted" style="margin-top:8px">Subidos en las últimas ' + HORAS_RECIENTE + ' horas y todavía sin registro: ' + recientes + '. No se tocan, por si se están cargando.</div>' : '') +
  '<button class="btn sec block" style="margin-top:8px" onclick="closeModal()">Cerrar</button>';
  openModal(h);
}
export async function confirmarBorrarHuerfanos() {
  if (!isAdmin()) { toast('Solo un administrador puede hacer esto'); return; }
  if (modoConsultaActivo()) { toast('No se puede eliminar: modo solo consulta activado', 'error'); return; }
  if (!huerfanosActuales.length) return;
  // Se vuelve a revisar justo antes de borrar: alguien pudo haber usado un archivo con la lista abierta.
  let lista;
  try { const enUso = await rutasEnUso(); lista = huerfanosActuales.filter(x => !enUso.has(x.path)); }
  catch (e) { toast('No se borró nada: ' + ((e && e.message) || 'error'), 'error'); return; }
  let ok = 0;
  for (const x of lista) {
    try { const r = await sb.storage.from(BUCKET).remove([x.path]); if (!r.error) ok++; } catch (e) {}
  }
  huerfanosActuales = [];
  toast(ok + ' archivo' + (ok === 1 ? '' : 's') + ' eliminado' + (ok === 1 ? '' : 's'));
  closeModal();
}
