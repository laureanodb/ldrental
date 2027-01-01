// Tareas y recordatorios. Una tarea se le puede asignar a alguien del equipo (por su
// email de usuario) y a un auto; cada uno ve las suyas en el celular y las marca como hechas.
// Sin asignar, es un recordatorio de quien lo cargó.
// Todo va en el JSON de la tarea:
// - aviso { id, para, por, fecha }: se crea al asignársela (o pasársela) a otra persona. avisoVisto guarda el id del
//   aviso ya visto, en un campo aparte para no pisar otros cambios; si se la reasignan, el aviso nuevo tiene otro id.
// - cierres [{ id, fecha, por, comentario, foto }]: uno por cada cierre con comentario o foto. Reabrir no los toca.
import { S, sb, as } from '../state.js';
import { explicacion } from '../explicacion.js';
import { val, uid, esc, iso, today, fdate, parse, days } from '../utils.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save, remove } from '../data.js';
import { subirArchivoSuelto } from '../files.js';
import { hydrateThumbs } from '../storage.js';
import { modoConsultaActivo } from '../consulta.js';
import { canDelete, isAdmin, isSupervisor } from '../roles.js';
import { de } from '../memo.js';

const yo = () => ((S.user && S.user.email) || '').toLowerCase();
// Cómo se nombra a alguien del equipo: su nombre, si hay una ficha de chofer o comprador con ese mismo email; si no, la
// parte del email antes de la @ (como hasta ahora). Los usuarios no tienen un nombre guardado aparte.
export const nombreUsuario = email => {
  const e = String(email || '').trim().toLowerCase();
  const d = e && (S.drivers || []).find(x => x && x.nombre && String(x.email || '').trim().toLowerCase() === e);
  return d ? d.nombre : String(email || '').split('@')[0];
};
export const esMia = r => (r.asignadoA ? r.asignadoA.toLowerCase() === yo() : !r.creadoPor || r.creadoPor.toLowerCase() === yo());
const veTodo = () => isAdmin() || isSupervisor();
// Cierra (y comenta) una tarea quien la puede ver: el que la tiene, o administrador y supervisor. Solo lectura, no.
export const puedeCerrarTarea = r => Boolean(r) && !modoConsultaActivo() && (esMia(r) || veTodo());
// De quién es la tarea: a quién se le asignó o, si no, quién la cargó.
const responsable = r => String((r && (r.asignadoA || r.creadoPor)) || '').toLowerCase();
const autoDe = r => (r.carId ? de('cars', 'id', r.carId)[0] : null);

/* ---------- Aviso a quien recibe una tarea (solo adentro de la app) ---------- */
const avisoPendiente = r => Boolean(r && r.aviso && !r.hecho && yo() && r.aviso.para === yo() && responsable(r) === yo() && r.avisoVisto !== r.aviso.id);
export const avisosDeTareas = () => S.recordatorios.filter(avisoPendiente).sort((a, b) => String(b.aviso.fecha).localeCompare(String(a.aviso.fecha)));
export function tarjetaAvisosTareas() {
  const L = avisosDeTareas(); if (!L.length) return '';
  return '<div class="card" id="avisos_tareas" style="border-color:var(--accent)"><b>' + (L.length === 1 ? 'Te asignaron una tarea' : 'Te asignaron ' + L.length + ' tareas') + '</b>' +
    L.map(r => {
      const abrir = 'onclick="tareaView(\'' + esc(r.id) + '\')"';
      return '<div class="row between" style="padding:6px 0;gap:8px"><div class="grow tap" style="min-width:0;overflow-wrap:anywhere" ' + abrir + '><div>' + esc(r.texto) + '</div>' +
        '<div class="small muted">' + [r.aviso.por ? 'de ' + nombreUsuario(r.aviso.por) : '', r.fecha ? 'para el ' + fdate(r.fecha) : 'sin fecha', (autoDe(r) || {}).patente].filter(Boolean).map(esc).join(' · ') + '</div></div>' +
        '<button class="btn sec sm" ' + abrir + '>Abrir</button>' +
        (modoConsultaActivo() ? '' : '<button class="btn sec sm" onclick="marcarTareaVista(\'' + esc(r.id) + '\')">Visto</button>') + '</div>';
    }).join('') + '</div>';
}
// Devuelve true si quedó marcado. Guarda solo ese campo (ver soloCambios en data.js).
export async function marcarTareaVista(id, volver) {
  const r = de('recordatorios', 'id', id)[0];
  if (!avisoPendiente(r)) return false;
  if (!(await save('recordatorios', Object.assign({}, r, { avisoVisto: r.aviso.id }), { soloCambios: true }))) return false;
  if (volver === 'tarea') tareaView(id, volverA);
  return true;
}

/* ---------- Una tarea: verla y cerrarla con comentario o foto ---------- */
// Los comentarios y fotos con los que se cerró, también si después se reabrió.
const cierresHtml = r => (r.cierres || []).map(x => '<div class="small" style="margin-top:4px;overflow-wrap:anywhere">' +
  '<span class="muted">Al cerrarla' + (x.por ? ', ' + esc(nombreUsuario(x.por)) : '') + (x.fecha ? ' el ' + fdate(x.fecha) : '') + ':</span>' +
  (x.comentario ? '<div style="white-space:pre-wrap">' + esc(x.comentario) + '</div>' : '') +
  (x.foto && x.foto.id ? '<div><img class="fthumb tap" alt="Foto de la tarea" data-path="' + esc(x.foto.id) + '" onclick="event.stopPropagation();viewFile(\'' + esc(x.foto.id) + '\',\'tarea.jpg\')"></div>' : '') + '</div>').join('');
export const linkCerrarTarea = (id, volver) => '<a class="enlace small" onclick="event.stopPropagation();tareaView(\'' + esc(id) + '\',\'' + (volver || '') + '\')">Cerrar con foto o comentario</a>';
// Desde dónde se abrió la tarea, para volver ahí: 'agenda', 'lista' o '' (Inicio o Vencimientos, que quedan atrás).
let volverA = '';
export function volverDeTarea() {
  if (volverA === 'agenda') window.agendaView(); else if (volverA === 'lista') recordatoriosView(); else closeModal();
}
export function tareaView(id, volver) {
  volverA = volver || '';
  const r = de('recordatorios', 'id', id)[0]; if (!r) { toast('Esa tarea ya no existe'); return; }
  const c = autoDe(r), q = "'" + esc(r.id) + "'", cierra = puedeCerrarTarea(r);
  const datos = [r.fecha ? 'Para el ' + fdate(r.fecha) : 'Sin fecha', c ? c.patente : '', r.asignadoA ? 'para ' + (esMia(r) ? 'vos' : nombreUsuario(r.asignadoA)) : '', r.creadoPor ? 'la cargó ' + nombreUsuario(r.creadoPor) : '',
    r.hecho ? 'hecha' + (r.hechoPor ? ' por ' + nombreUsuario(r.hechoPor) : '') + (r.hechoEl ? ' el ' + fdate(r.hechoEl) : '') : ''];
  openModal('<h3>Tarea</h3><div class="card"><div style="overflow-wrap:anywhere"><b>' + esc(r.texto) + '</b></div>' +
    '<div class="small muted">' + datos.filter(Boolean).map(esc).join(' · ') + '</div>' + cierresHtml(r) + '</div>' +
    (avisoPendiente(r) && !modoConsultaActivo() ? '<button class="btn sec block" style="margin-bottom:10px" onclick="marcarTareaVista(' + q + ',\'tarea\')">Marcar el aviso como visto</button>' : '') +
    (cierra && !r.hecho ? '<label class="f"><span>Comentario <small>opcional</small></span><textarea id="tc_comentario" placeholder="ej: quedó listo, falta retirar la oblea"></textarea></label>' +
      '<label class="btn sec block filebtn" style="margin-bottom:6px">Agregar foto (opcional)<input id="tc_foto" type="file" accept="image/*" onchange="fotoTareaElegida()"></label>' +
      '<div class="row small" id="tc_fotoFila" style="display:none;margin-bottom:8px"><span class="muted grow">✓ Foto lista</span><button class="btn sec sm" onclick="quitarFotoTarea()">Quitar foto</button></div>' +
      '<div class="small" id="tc_error" role="alert" style="color:var(--bad);margin-bottom:8px"></div>' +
      '<button class="btn block" id="tc_btn" style="margin-bottom:8px" onclick="cerrarTarea(' + q + ')">Marcar como hecha</button>' : '') +
    (cierra && r.hecho ? '<button class="btn sec block" style="margin-bottom:8px" onclick="toggleHechoRecordatorio(' + q + ',\'tarea\')">Reabrir</button>' : '') +
    '<div class="row">' + (cierra ? '<button class="btn sec grow" onclick="recordatoriosView(' + q + ')">Editar</button>' : '') +
    '<button class="btn sec grow" onclick="volverDeTarea()">' + (volverA ? 'Volver' : 'Cerrar') + '</button></div>');
  hydrateThumbs(document.getElementById('modal'));
}
const fotoElegida = () => { const i = document.getElementById('tc_foto'); return (i && i.files && i.files[0]) || null; };
const errorTarea = t => { const e = document.getElementById('tc_error'); if (e) e.textContent = t; };
export function fotoTareaElegida() { const f = document.getElementById('tc_fotoFila'); if (f) f.style.display = fotoElegida() ? '' : 'none'; }
export function quitarFotoTarea() {
  const i = document.getElementById('tc_foto'); if (i) i.value = '';
  errorTarea(''); fotoTareaElegida();
}
// Los campos que cambian al cerrar. Si la cierra quien la recibió, el aviso ya cumplió.
const camposDeCierre = r => Object.assign({ hecho: true, hechoPor: yo(), hechoEl: iso(today()) }, avisoPendiente(r) ? { avisoVisto: r.aviso.id } : {});
export async function cerrarTarea(id) {
  if (!puedeCerrarTarea(de('recordatorios', 'id', id)[0])) { toast('No podés cerrar esta tarea', 'error'); return; }
  const comentario = val('tc_comentario'), f = fotoElegida();
  const btn = document.getElementById('tc_btn'); if (btn) btn.disabled = true;
  errorTarea('');
  let foto = null, quedo = false;
  try {
    if (f) {
      if (!navigator.onLine) { errorTarea('Para subir la foto hace falta internet. Quitala y cerrá la tarea igual, o probá más tarde.'); return; }
      const s = await subirArchivoSuelto(f);
      if (!s) { errorTarea('No se pudo subir la foto y la tarea sigue abierta. Probá de nuevo, o quitá la foto y cerrala igual.'); return; }
      foto = { id: s.id, name: f.name || 'tarea.jpg', type: s.type, size: s.size, fecha: iso(today()) };
    }
    const r = de('recordatorios', 'id', id)[0]; // de nuevo: pudo cambiar mientras subía la foto
    if (!r) { errorTarea('Esa tarea ya no existe.'); return; }
    const cierre = comentario || foto ? { id: uid(), fecha: iso(today()), por: yo(), comentario, foto } : null;
    const ok = await save('recordatorios', Object.assign({}, r, camposDeCierre(r), cierre ? { cierres: (r.cierres || []).concat([cierre]) } : {}));
    // Si otra persona la cambió a la vez y se eligió dejar lo suyo, esto no se guardó.
    const g = de('recordatorios', 'id', id)[0];
    quedo = Boolean(ok && g && (cierre ? (g.cierres || []).some(x => x.id === cierre.id) : g.hecho));
    if (!quedo) errorTarea('La tarea no se cerró. Probá de nuevo.');
  } finally {
    if (foto && !quedo && as) { try { await as.delete(foto.id); } catch (e) { /* queda como archivo huérfano */ } }
    if (btn) btn.disabled = false;
  }
  if (quedo) { toast('Hecha'); volverDeTarea(); }
}

// Usuarios del equipo para asignar. Si no se pueden leer (permisos), quedan los que ya aparecen en tareas.
let usuarios = null;
export async function cargarUsuarios() {
  if (usuarios) return usuarios;
  const set = new Set([yo()].concat(S.recordatorios.flatMap(r => [r.asignadoA, r.creadoPor])).filter(Boolean).map(x => x.toLowerCase()));
  try {
    const r = sb ? await sb.from('profiles').select('email,activo') : null;
    if (r && !r.error) (r.data || []).filter(p => p.activo !== false && p.email).forEach(p => set.add(p.email.toLowerCase()));
  } catch (e) { /* sin acceso a la lista: quedan los conocidos */ }
  usuarios = [...set].sort();
  return usuarios;
}

let filtro = 'mias';
export async function recordatoriosView(editId, f) {
  if (f) filtro = f;
  if (!veTodo() && filtro === 'todas') filtro = 'mias';
  const hoy = iso(today());
  const R = S.recordatorios.filter(r => (filtro === 'hechas' ? r.hecho : !r.hecho) && (filtro === 'todas' || filtro === 'hechas' ? (veTodo() || esMia(r)) : esMia(r)))
    .sort((a, b) => String(a.fecha || '9').localeCompare(b.fecha || '9'));
  const ed = editId ? de('recordatorios', 'id', editId)[0] : null;
  const U = await cargarUsuarios();
  // Al editar, queda elegido quien la tiene; así guardar otro cambio no se la pasa a nadie.
  const deQuien = ed ? responsable(ed) : '';
  const equipo = U.concat(deQuien && !U.includes(deQuien) ? [deQuien] : []).filter(e => e !== yo());
  const tab = (k, t) => '<button class="btn ' + (filtro === k ? '' : 'sec ') + 'sm grow" onclick="recordatoriosView(null,\'' + k + '\')">' + t + '</button>';
  let h = '<h3>Tareas y recordatorios</h3>' + explicacion('Cargá una tarea con fecha y, si querés, asignásela a alguien del equipo y a un auto. Cada uno ve las suyas en el Panel y en la Agenda. A quien se la asignás le aparece un aviso en su Inicio. Al cerrarla podés dejar una foto o un comentario.') +
    (ed ? '' : tarjetaAvisosTareas()) +
    '<div class="row" style="margin-bottom:10px">' + tab('mias', 'Mías') + (veTodo() ? tab('todas', 'Todo el equipo') : '') + tab('hechas', 'Hechas') + '</div>';
  h += R.length ? R.map(r => {
    const c = autoDe(r);
    const vencida = !r.hecho && r.fecha && r.fecha < hoy;
    return '<div class="card row" style="gap:8px"><div class="grow tap" style="min-width:0" onclick="recordatoriosView(\'' + r.id + '\')"><div style="' + (r.hecho ? 'text-decoration:line-through;color:var(--muted)' : '') + '">' + esc(r.texto) + '</div>' +
      '<div class="small" style="color:' + (vencida ? 'var(--bad)' : 'var(--muted)') + '">' + [r.fecha ? (r.fecha === hoy ? 'Hoy' : (vencida ? 'Venció el ' : '') + fdate(r.fecha)) : 'Sin fecha', c ? c.patente : '', r.asignadoA && !esMia(r) ? 'para ' + nombreUsuario(r.asignadoA) : r.asignadoA ? 'asignada a vos' + (r.creadoPor && r.creadoPor !== r.asignadoA ? ' por ' + nombreUsuario(r.creadoPor) : '') : '', r.hecho && r.hechoPor ? 'hecha por ' + nombreUsuario(r.hechoPor) + (r.hechoEl ? ' el ' + fdate(r.hechoEl) : '') : ''].filter(Boolean).map(esc).join(' · ') + '</div>' +
      cierresHtml(r) + (r.hecho || !puedeCerrarTarea(r) ? '' : linkCerrarTarea(r.id, 'lista')) + '</div>' +
      '<button class="btn sec sm" onclick="event.stopPropagation();toggleHechoRecordatorio(\'' + r.id + '\')">' + (r.hecho ? 'Reabrir' : 'Hecha') + '</button></div>';
  }).join('') : '<div class="small muted" style="margin-bottom:8px">' + (filtro === 'hechas' ? 'Todavía no hay tareas hechas.' : filtro === 'todas' ? 'El equipo no tiene tareas pendientes.' : 'No tenés tareas pendientes.') + '</div>';
  const autos = S.cars.filter(c => !c.vendido).sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  h += '<div class="sec-t">' + (ed ? 'Editar tarea' : 'Nueva tarea') + '</div>' +
    '<label class="f"><span>Qué hay que hacer</span><input id="rc_texto" value="' + esc(ed ? ed.texto : '') + '" placeholder="ej: llevar el auto a la VTV"></label>' +
    '<div class="two"><label class="f"><span>Para cuándo</span><input id="rc_fecha" type="date" value="' + esc(ed ? ed.fecha || '' : iso(today())) + '"></label>' +
    '<label class="f"><span>Para quién</span><select id="rc_para"><option value="">Para mí</option>' + equipo.map(e => '<option value="' + esc(e) + '"' + (deQuien === e ? ' selected' : '') + '>' + esc(nombreUsuario(e)) + '</option>').join('') + '</select></label></div>' +
    '<label class="f"><span>Auto <small>opcional</small></span><select id="rc_auto"><option value="">Ninguno</option>' + autos.map(c => '<option value="' + c.id + '"' + (ed && ed.carId === c.id ? ' selected' : '') + '>' + esc(c.patente) + '</option>').join('') + '</select></label>' +
    '<div class="row"><button class="btn grow" onclick="saveRecordatorio(' + (ed ? "'" + ed.id + "'" : 'null') + ')">Guardar</button>' + (ed ? '<button class="btn sec" onclick="recordatoriosView()">Cancelar</button>' : '<button class="btn sec" onclick="closeModal()">Cerrar</button>') + '</div>' +
    (U.length < 2 && veTodo() ? '<div class="small muted" style="margin-top:6px">Para asignarle tareas a alguien, primero tiene que tener usuario (Más → Usuarios y permisos).</div>' : '') +
    (ed && canDelete() ? '<div style="margin-top:8px"><button class="btn danger block" onclick="confirmDel(this,()=>delRecordatorio(\'' + ed.id + '\'))">Eliminar tarea</button></div>' : '');
  openModal(h); hydrateThumbs(document.getElementById('modal'));
}
export async function saveRecordatorio(editId) {
  const texto = val('rc_texto');
  if (!texto) { toast('Escribí qué hay que hacer'); return; }
  const ex = editId ? de('recordatorios', 'id', editId)[0] : null;
  const creadoPor = (ex && ex.creadoPor) || yo();
  const elegido = val('rc_para').toLowerCase(), antes = responsable(ex);
  // Si sigue siendo del mismo, no se toca la asignación. "Para mí" en una tarea que cargó otro queda asignada a mí.
  const igual = ex && (elegido || (antes && yo())) === antes;
  const para = igual ? ex.asignadoA || '' : elegido || (creadoPor.toLowerCase() === yo() ? '' : yo());
  const o = Object.assign({}, ex || {}, { id: editId || uid(), texto, fecha: val('rc_fecha'), asignadoA: para, carId: val('rc_auto'), hecho: (ex || {}).hecho || false, creadoPor });
  // El aviso, solo si cambió de manos y es para otra persona.
  if (!igual && elegido && elegido !== yo()) o.aviso = { id: uid(), para: elegido, por: yo(), fecha: iso(today()) };
  else if (!igual && o.aviso) o.aviso = null;
  if (await save('recordatorios', o)) { toast(para && para.toLowerCase() !== yo() ? 'Tarea asignada a ' + nombreUsuario(para) : 'Tarea guardada'); recordatoriosView(); }
}
export async function toggleHechoRecordatorio(id, volver) {
  const r = de('recordatorios', 'id', id)[0]; if (!r) return;
  if (!modoConsultaActivo() && !puedeCerrarTarea(r)) { toast('No podés cambiar esta tarea', 'error'); return; }
  const hecho = !r.hecho;
  if (await save('recordatorios', Object.assign({}, r, hecho ? camposDeCierre(r) : { hecho, hechoPor: '', hechoEl: '' }))) {
    if (volver === 'agenda') window.agendaView(); else if (volver === 'panel') toast(hecho ? 'Hecha' : 'Reabierta'); else if (volver === 'tarea') tareaView(id, volverA); else recordatoriosView();
  }
}
export async function delRecordatorio(id) { if (await remove('recordatorios', id)) { toast('Tarea borrada'); recordatoriosView(); } }

// Para el Panel: mis tareas de hoy o atrasadas.
export function misTareasPendientes() {
  const hoy = iso(today());
  return S.recordatorios.filter(r => !r.hecho && esMia(r) && r.fecha && r.fecha <= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha));
}
export function tarjetaMisTareas() {
  const L = misTareasPendientes(); if (!L.length) return '';
  const hoy = iso(today());
  return '<div class="card"><div class="row between"><b>Mis tareas</b><button class="btn sec sm" onclick="recordatoriosView()">Ver todas</button></div>' +
    L.slice(0, 5).map(r => { const c = autoDe(r); const d = days(parse(r.fecha), today());
      return '<div class="row between small" style="padding:4px 0;gap:8px"><span style="min-width:0">' + esc(r.texto) + (c ? ' <span class="muted">· ' + esc(c.patente) + '</span>' : '') + (r.fecha < hoy ? ' <span style="color:var(--bad)">· hace ' + (-d) + (d === -1 ? ' día' : ' días') + '</span>' : '') + (puedeCerrarTarea(r) ? '<br>' + linkCerrarTarea(r.id) : '') + '</span>' +
        '<button class="btn sec sm" onclick="toggleHechoRecordatorio(\'' + r.id + '\',\'panel\')">Hecha</button></div>'; }).join('') +
    (L.length > 5 ? '<div class="small muted">y ' + (L.length - 5) + ' más</div>' : '') + '</div>';
}
