// Prueba mensual de la copia de seguridad: baja la última copia automática (la que guarda
// la función backup-semanal), revisa que se pueda leer y que traiga todo, y avisa si algo
// falta. Corre sola una vez por mes en el celular del administrador. No cambia nada.
import { S, sb } from '../state.js';
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import { COLS } from '../constants.js';
import { settings, saveSettings } from '../settings.js';
import { esc, iso, today, fdate, days, parse } from '../utils.js';
import { toast } from '../modal.js';
import { openModal } from '../modal.js';
import { isAdmin } from '../roles.js';
import { enPractica } from '../practica.js';

// Las copias automáticas van al espacio privado "backups", carpeta backups/ (ver backup-semanal).
export const BUCKET_COPIAS = 'backups';
// Última copia automática: { nombre, fecha (Date) } o null. Devuelve { error } si no se puede ver.
export async function ultimaCopiaAutomatica() {
  const L = await sb.storage.from(BUCKET_COPIAS).list('backups', { limit: 100, sortBy: { column: 'name', order: 'desc' } }).catch(e => ({ error: e }));
  if (!L || L.error) return { error: (L && L.error && L.error.message) || 'sin acceso' };
  const f = (L.data || []).filter(x => /\.json$/.test(x.name)).sort((a, b) => String(b.name).localeCompare(String(a.name)))[0];
  if (!f) return null;
  const ms = +((/-(\d{13})\.json$/.exec(f.name) || [])[1] || 0);
  return { nombre: f.name, fecha: ms ? new Date(ms) : null };
}
const cuando = d => d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
// Línea "Última copia automática: …" para Ajustes y Copia de seguridad. Se completa sola después de dibujar.
let nLinea = 0;
export function lineaUltimaCopia() {
  if (!isAdmin()) return '';
  const id = 'uc_' + (++nLinea);
  setTimeout(async () => {
    const el = document.getElementById(id); if (!el) return;
    if (enPractica()) { el.textContent = 'Modo práctica: sin copias automáticas.'; return; }
    const u = await ultimaCopiaAutomatica();
    if (!document.getElementById(id)) return;
    const horas = u && u.fecha ? (Date.now() - u.fecha) / 3600e3 : null;
    el.innerHTML = u && u.error ? '<span style="color:var(--warn)">No se pueden ver las copias automáticas: falta correr sql/fase_backup_diario.sql.</span>'
      : !u ? '<span style="color:var(--warn)">Todavía no hay copias automáticas.</span>'
      : 'Última copia automática: <b>' + esc(cuando(u.fecha)) + '</b>' + (horas > 36 ? ' <span style="color:var(--bad)">(hace más de un día: revisá la tarea programada)</span>' : '');
  }, 0);
  return '<div class="small muted" id="' + id + '" style="margin:6px 0">Buscando la última copia automática…</div>';
}
// "Hacer una copia ahora" (administrador): llama a la función, que acepta forzar si sos admin.
export async function hacerCopiaAhora(btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Haciendo la copia…'; }
  try {
    const g = await sb.auth.getSession(); const token = g.data && g.data.session && g.data.session.access_token;
    const r = await fetch(SUPABASE_URL + '/functions/v1/backup-semanal', { method: 'POST', headers: { Authorization: 'Bearer ' + token, apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: '{}' });
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) toast(r.status === 404 ? 'Falta publicar la función backup-semanal en Supabase' : 'No se pudo hacer la copia: ' + ((j && j.error) || 'error'), 'error');
    else toast('Copia hecha: ' + (j.registros || 0) + ' registros');
  } catch (e) { toast('No se pudo hacer la copia (sin conexión)', 'error'); }
  if (btn) { btn.disabled = false; btn.textContent = 'Hacer una copia ahora'; }
  window.render();
}

export async function probarUltimaCopia() {
  const r = { fecha: iso(today()), ok: false, copiaFecha: '', problemas: [], conteos: {} };
  const L = await sb.storage.from(BUCKET_COPIAS).list('backups', { limit: 100, sortBy: { column: 'name', order: 'desc' } }).catch(e => ({ error: e }));
  if (!L || L.error) { r.problemas.push('No se pudo ver la carpeta de copias automáticas.'); return r; }
  const archivos = (L.data || []).filter(f => /\.json$/.test(f.name)).sort((a, b) => String(b.name).localeCompare(String(a.name)));
  if (!archivos.length) { r.problemas.push('No hay copias automáticas guardadas. Revisá que esté programada la función backup-semanal.'); return r; }
  const f = archivos[0];
  const d = await sb.storage.from(BUCKET_COPIAS).download('backups/' + f.name).catch(e => ({ error: e }));
  if (!d || d.error || !d.data) { r.problemas.push('No se pudo bajar la última copia (' + f.name + ').'); return r; }
  let j; try { j = JSON.parse(await d.data.text()); } catch (e) { r.problemas.push('La última copia está dañada: no se puede leer.'); return r; }
  r.copiaFecha = String(j.fecha || '').slice(0, 10);
  if (j.app !== 'mi-flota') r.problemas.push('El archivo no tiene el formato de copia de la app.');
  const antig = r.copiaFecha ? days(parse(r.copiaFecha), today()) : 999;
  if (antig > 10) r.problemas.push('La última copia automática tiene ' + antig + ' días: las copias semanales no se están haciendo.');
  COLS.forEach(c => {
    const enCopia = Array.isArray(j[c]) ? j[c].length : null, ahora = (S[c] || []).length;
    r.conteos[c] = [enCopia, ahora];
    if (enCopia === null) { if (ahora) r.problemas.push('La copia no trae ' + c + '.'); return; }
    // Una copia de hace una semana puede tener algo menos, pero no mucho menos.
    if (ahora >= 10 && enCopia < ahora * 0.8) r.problemas.push(c + ': la copia trae ' + enCopia + ' y hoy hay ' + ahora + '.');
    const sinId = j[c].filter(x => !x || !x.id).length;
    if (sinId) r.problemas.push(c + ': ' + sinId + ' registro(s) sin código.');
  });
  r.ok = !r.problemas.length;
  return r;
}
const resumen = r => (r.ok ? 'La copia del ' + fdate(r.copiaFecha) + ' está completa.' : r.problemas.join(' '));

// Corre sola si pasó más de un mes desde la última prueba.
export async function pruebaMensualCopia() {
  if (!isAdmin() || enPractica() || !navigator.onLine) return false;
  const u = settings.pruebaCopia;
  if (u && u.fecha && days(parse(u.fecha), today()) < 30) return false;
  const r = await probarUltimaCopia();
  saveSettings({ pruebaCopia: { fecha: r.fecha, ok: r.ok, copiaFecha: r.copiaFecha, resumen: resumen(r).slice(0, 600) } });
  return true;
}
export async function probarCopiaAhora() {
  openModal('<h3>Prueba de la copia de seguridad</h3><div id="pc_res" class="small muted">Bajando la última copia automática…</div>');
  const r = await probarUltimaCopia();
  saveSettings({ pruebaCopia: { fecha: r.fecha, ok: r.ok, copiaFecha: r.copiaFecha, resumen: resumen(r).slice(0, 600) } });
  const el = document.getElementById('pc_res'); if (!el) return;
  el.innerHTML = '<div class="card"><b>' + (r.ok ? '✓ ' : '✗ ') + esc(r.ok ? 'La copia se puede recuperar completa' : 'Hay problemas con la copia') + '</b>' +
    (r.copiaFecha ? '<div class="muted">Copia del ' + fdate(r.copiaFecha) + '</div>' : '') +
    (r.problemas.length ? '<ul style="margin:6px 0 0 18px;padding:0">' + r.problemas.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + '</div>' +
    (Object.keys(r.conteos).length ? '<table class="small" style="width:100%;margin-top:8px"><tr class="muted"><td>Tabla</td><td style="text-align:right">En la copia</td><td style="text-align:right">Hoy</td></tr>' +
      Object.entries(r.conteos).filter(([, v]) => v[0] || v[1]).map(([c, v]) => '<tr><td>' + esc(c) + '</td><td style="text-align:right">' + (v[0] == null ? '—' : v[0]) + '</td><td style="text-align:right">' + v[1] + '</td></tr>').join('') + '</table>' : '') +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>';
}
export function alertaPruebaCopia() {
  if (!isAdmin()) return [];
  const u = settings.pruebaCopia;
  if (!u || u.ok) return [];
  return [{ who: 'Copia de seguridad', sub: 'Prueba mensual', kind: 'sistema', id: '', key: 'sistema:pruebacopia:' + u.fecha, d: 0, cls: 'bad', t: String(u.resumen || 'La copia tiene problemas').slice(0, 140), accion: 'probarCopiaAhora()' }];
}
