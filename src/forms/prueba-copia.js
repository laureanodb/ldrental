// Prueba mensual de la copia de seguridad: baja la última copia automática (la que guarda
// la función backup-semanal), revisa que se pueda leer y que traiga todo, y avisa si algo
// falta. Corre sola una vez por mes en el celular del administrador. No cambia nada.
import { S, sb } from '../state.js';
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import { COLS } from '../constants.js';
import { esc, iso, today, fdate, days, parse } from '../utils.js';
import { toast } from '../modal.js';
import { openModal } from '../modal.js';
import { isAdmin } from '../roles.js';
import { enPractica } from '../practica.js';

// Las copias automáticas van al espacio privado "backups", carpeta backups/ (ver backup-semanal).
export const BUCKET_COPIAS = 'backups';
// Fecha y hora de una copia, sacada del nombre del archivo (copia-AAAA-MM-DD-<milisegundos>.json).
export function fechaDeCopia(nombre) {
  const ms = +((/-(\d{13})\.json$/.exec(nombre || '') || [])[1] || 0);
  if (ms) return new Date(ms);
  const f = (/copia-(\d{4}-\d{2}-\d{2})/.exec(nombre || '') || [])[1];
  return f ? new Date(f + 'T12:00:00') : null;
}
async function listarCopias() {
  const L = await sb.storage.from(BUCKET_COPIAS).list('backups', { limit: 100, sortBy: { column: 'name', order: 'desc' } }).catch(e => ({ error: e }));
  if (!L || L.error) return { error: (L && L.error && L.error.message) || 'sin acceso' };
  return { archivos: (L.data || []).filter(x => /\.json$/.test(x.name)).sort((a, b) => String(b.name).localeCompare(String(a.name))) };
}
// Última copia automática: { nombre, fecha (Date) } o null. Devuelve { error } si no se puede ver.
export async function ultimaCopiaAutomatica() {
  const L = await listarCopias();
  if (L.error) return { error: L.error };
  const f = L.archivos[0];
  return f ? { nombre: f.name, fecha: fechaDeCopia(f.name) } : null;
}

// ---------- Estado de las copias: UNA sola fuente para Ajustes, Vencimientos y Revisar instalación ----------
// Se revisa en vivo (lista del espacio "backups") al abrir la app y cuando se pide. La prueba de
// restauración solo LEE la copia y la compara con lo que hay en la app: no escribe nada en la base.
// Su resultado queda en este celular (no en los ajustes compartidos).
const KEY_PRUEBA = 'ld-prueba-copia';
let estado = null; // { revisado, error, ultima: {nombre, fecha}, prueba }
let enCurso = null;
const leerPrueba = () => { try { return JSON.parse(localStorage.getItem(KEY_PRUEBA) || 'null'); } catch (e) { return null; } };
const guardarPrueba = r => { try { localStorage.setItem(KEY_PRUEBA, JSON.stringify(r)); } catch (e) {} };
export const estadoCopias = () => estado;
// Hay que volver a probar si: nunca se probó esa copia y la última prueba buena tiene más de 30 días,
// o si la última prueba falló (se reintenta con la copia más nueva).
function tocaProbar(prueba, ultima) {
  if (!ultima) return false;
  if (!prueba) return true;
  if (prueba.archivo === ultima.nombre) return false;
  if (!prueba.ok) return true;
  return days(parse(prueba.fecha), today()) >= 30;
}
export function revisarCopias(forzarPrueba) {
  if (!isAdmin() || enPractica()) return Promise.resolve(null);
  if (enCurso) return enCurso;
  enCurso = (async () => {
    const L = await listarCopias();
    const ultima = !L.error && L.archivos[0] ? { nombre: L.archivos[0].name, fecha: fechaDeCopia(L.archivos[0].name) } : null;
    let prueba = leerPrueba();
    if (ultima && (forzarPrueba || tocaProbar(prueba, ultima))) { prueba = await probarCopia(ultima.nombre); guardarPrueba(prueba); }
    estado = { revisado: Date.now(), error: L.error || '', ultima, prueba };
    return estado;
  })().finally(() => { enCurso = null; });
  return enCurso;
}
const cuando = d => d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
export const textoFechaCopia = cuando;
const horasDesde = d => d ? (Date.now() - d) / 3600e3 : null;
// Texto de la prueba, con el motivo concreto si falló.
export function textoPrueba(p) {
  if (!p) return 'todavía no se probó';
  return p.ok ? 'bien (' + fdate(p.fecha) + ', copia del ' + cuando(fechaDeCopia(p.archivo)) + ')' : 'falló el ' + fdate(p.fecha) + ': ' + (p.problemas || []).join(' ');
}
// Línea "Última copia automática: …" para Ajustes y Copia de seguridad. Se completa sola después de dibujar.
let nLinea = 0;
export function lineaUltimaCopia() {
  if (!isAdmin()) return '';
  const id = 'uc_' + (++nLinea);
  setTimeout(async () => {
    const el = document.getElementById(id); if (!el) return;
    if (enPractica()) { el.textContent = 'Modo práctica: sin copias automáticas.'; return; }
    let e = estado;
    try { if (!e) e = await revisarCopias(); } catch (err) { e = null; }
    if (!document.getElementById(id)) return;
    // Nunca queda "Buscando…": si no se pudo revisar, lo dice.
    if (!e) { el.innerHTML = '<span style="color:var(--warn)">No se pudieron revisar las copias automáticas (sin conexión o sin permiso).</span>'; return; }
    const u = e.ultima, horas = u ? horasDesde(u.fecha) : null;
    el.innerHTML = e.error ? '<span style="color:var(--warn)">No se pueden ver las copias automáticas: falta correr sql/fase_backup_diario.sql.</span>'
      : !u ? '<span style="color:var(--warn)">Todavía no hay copias automáticas.</span>'
      : 'Última copia automática: <b>' + esc(cuando(u.fecha)) + '</b>' + (horas > 36 ? ' <span style="color:var(--bad)">(hace más de un día: revisá la tarea programada)</span>' : '') +
        (e.prueba && !e.prueba.ok && e.prueba.archivo === u.nombre ? '<div style="color:var(--bad)">Prueba de restauración: ' + esc(textoPrueba(e.prueba)) + '</div>' : '');
  }, 0);
  return '<div class="small muted" id="' + id + '" style="margin:6px 0">Buscando la última copia automática…</div>';
}
// Copia de seguridad en el momento (la función acepta forzar si la pide un administrador).
// Devuelve { ok, registros } o { ok: false, error }. En modo práctica no hace falta.
export async function copiaDeSeguridadAhora() {
  if (enPractica()) return { ok: true, practica: true };
  try {
    const g = await sb.auth.getSession(); const token = g.data && g.data.session && g.data.session.access_token;
    const r = await fetch(SUPABASE_URL + '/functions/v1/backup-semanal', { method: 'POST', headers: { Authorization: 'Bearer ' + token, apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: '{}' });
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) return { ok: false, error: r.status === 404 ? 'falta publicar la función backup-semanal' : (j && j.error) || 'error' };
    return { ok: true, registros: j.registros || 0 };
  } catch (e) { return { ok: false, error: 'sin conexión' }; }
}
// "Última prueba: …" para Copia de seguridad, del mismo estado que Ajustes y Vencimientos (no del ajuste viejo).
export function lineaUltimaPrueba() {
  if (!isAdmin()) return '';
  const id = 'up_' + (++nLinea);
  setTimeout(async () => {
    const el = document.getElementById(id); if (!el) return;
    if (enPractica()) { el.textContent = ''; return; }
    let e = estado;
    try { if (!e) e = await revisarCopias(); } catch (err) { e = null; }
    if (!document.getElementById(id)) return;
    el.textContent = e ? 'Última prueba de restauración: ' + textoPrueba(e.prueba) : '';
  }, 0);
  return '<div class="small muted" id="' + id + '" style="margin-top:4px"></div>';
}
// "Hacer una copia ahora" (administrador).
export async function hacerCopiaAhora(btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Haciendo la copia…'; }
  const r = await copiaDeSeguridadAhora();
  if (!r.ok) toast('No se pudo hacer la copia: ' + r.error, 'error');
  else toast('Copia hecha: ' + (r.registros || 0) + ' registros');
  if (btn) { btn.disabled = false; btn.textContent = 'Hacer una copia ahora'; }
  estado = null;
  window.render();
}

export async function probarCopia(nombre) {
  const r = { fecha: iso(today()), archivo: nombre, ok: false, copiaFecha: '', problemas: [], conteos: {} };
  const d = await sb.storage.from(BUCKET_COPIAS).download('backups/' + nombre).catch(e => ({ error: e }));
  if (!d || d.error || !d.data) { r.problemas.push('No se pudo bajar la copia ' + nombre + (d && d.error && d.error.message ? ' (' + d.error.message + ')' : '') + '.'); return r; }
  let j; try { j = JSON.parse(await d.data.text()); } catch (e) { r.problemas.push('La copia ' + nombre + ' está dañada: no se puede leer como JSON.'); return r; }
  r.copiaFecha = String(j.fecha || '').slice(0, 10);
  if (j.app !== 'mi-flota') r.problemas.push('El archivo no tiene el formato de copia de la app (falta "app": "mi-flota").');
  COLS.forEach(c => {
    const enCopia = Array.isArray(j[c]) ? j[c].length : null, ahora = (S[c] || []).length;
    r.conteos[c] = [enCopia, ahora];
    if (enCopia === null) { if (ahora) r.problemas.push('Falta la tabla ' + c + ' en la copia (hoy hay ' + ahora + ').'); return; }
    // Una copia de unos días atrás puede tener algo menos, pero no mucho menos.
    if (ahora >= 10 && enCopia < ahora * 0.8) r.problemas.push(c + ': la copia trae ' + enCopia + ' y hoy hay ' + ahora + '.');
    const sinId = j[c].filter(x => !x || !x.id).length;
    if (sinId) r.problemas.push(c + ': ' + sinId + ' registro(s) sin código.');
  });
  r.ok = !r.problemas.length;
  return r;
}
export async function probarUltimaCopia() {
  const L = await listarCopias();
  if (L.error) return { fecha: iso(today()), archivo: '', ok: false, copiaFecha: '', problemas: ['No se pudo ver la carpeta de copias automáticas (' + L.error + ').'], conteos: {} };
  if (!L.archivos.length) return { fecha: iso(today()), archivo: '', ok: false, copiaFecha: '', problemas: ['No hay copias automáticas guardadas.'], conteos: {} };
  return probarCopia(L.archivos[0].name);
}

// Al abrir la app (administrador): revisa las copias y, si toca, prueba la última. Devuelve true si cambió algo para mostrar.
export async function pruebaMensualCopia() {
  if (!isAdmin() || enPractica() || !navigator.onLine) return false;
  const antes = JSON.stringify(estado);
  await revisarCopias();
  return JSON.stringify(estado) !== antes;
}
export async function probarCopiaAhora() {
  openModal('<h3>Prueba de la copia de seguridad</h3><div id="pc_res" class="small muted">Bajando la última copia automática…</div>');
  const e = await revisarCopias(true);
  const r = (e && e.prueba) || await probarUltimaCopia();
  if (window.render) window.render();
  const el = document.getElementById('pc_res'); if (!el) return;
  el.innerHTML = '<div class="card"><b>' + (r.ok ? '✓ ' : '✗ ') + esc(r.ok ? 'La copia se puede recuperar completa' : 'Hay problemas con la copia') + '</b>' +
    (r.archivo ? '<div class="muted">Copia del ' + esc(cuando(fechaDeCopia(r.archivo))) + '</div>' : '') +
    (r.problemas.length ? '<ul style="margin:6px 0 0 18px;padding:0">' + r.problemas.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + '</div>' +
    (Object.keys(r.conteos).length ? '<table class="small" style="width:100%;margin-top:8px"><tr class="muted"><td>Tabla</td><td style="text-align:right">En la copia</td><td style="text-align:right">Hoy</td></tr>' +
      Object.entries(r.conteos).filter(([, v]) => v[0] || v[1]).map(([c, v]) => '<tr><td>' + esc(c) + '</td><td style="text-align:right">' + (v[0] == null ? '—' : v[0]) + '</td><td style="text-align:right">' + v[1] + '</td></tr>').join('') + '</table>' : '') +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>';
}
// Aviso en Vencimientos: sale del mismo estado que muestran Ajustes y Revisar instalación.
export function alertaPruebaCopia() {
  if (!isAdmin() || !estado) return [];
  const base = { who: 'Copia de seguridad', kind: 'sistema', id: '', d: 0, cls: 'bad', accion: 'probarCopiaAhora()' };
  const u = estado.ultima;
  if (estado.error) return [{ ...base, sub: 'Copias automáticas', key: 'sistema:copia:acceso', t: 'No se pueden ver las copias automáticas: falta correr sql/fase_backup_diario.sql' }];
  if (!u) return [{ ...base, sub: 'Copias automáticas', key: 'sistema:copia:ninguna', t: 'No hay copias automáticas guardadas' }];
  const h = horasDesde(u.fecha);
  if (h > 36) return [{ ...base, sub: 'Copias automáticas', key: 'sistema:copia:vieja:' + u.nombre, t: 'La última copia es del ' + cuando(u.fecha) + ': la copia diaria no se está haciendo' }];
  const p = estado.prueba;
  if (p && !p.ok && p.archivo === u.nombre) return [{ ...base, sub: 'Prueba de restauración', key: 'sistema:pruebacopia:' + u.nombre, t: String(textoPrueba(p)).slice(0, 160) }];
  return [];
}
