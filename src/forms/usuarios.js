import { $, esc } from '../utils.js';
import { explicacion } from '../explicacion.js';
import { S, sb } from '../state.js';
import { openModal, toast } from '../modal.js';
import { isAdmin, ROLES } from '../roles.js';
import { leerTabla } from '../../supabase/functions/_shared/leer-tabla.js';

function formatoIngreso(iso) {
  if (!iso) return 'nunca';
  return new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function renderUsuarios(list) {
  return '<div id="us_list">' + list.map(p => '<div class="card"><div class="row between"><b>' + esc(p.email) + '</b>' + (p.activo ? '' : '<span class="badge b-mute">Inactivo' + (p.inactivo_hasta ? ' hasta ' + esc(p.inactivo_hasta) : '') + '</span>') + '</div>' +
  '<div class="small muted">Último ingreso: ' + formatoIngreso(p.ultimo_ingreso) + '</div>' +
  '<div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">' +
  '<select onchange="cambiarRol(\'' + p.id + '\',this.value)"' + (p.id === S.user.id ? ' disabled' : '') + '>' + ROLES.map(([k, l]) => '<option value="' + k + '"' + ((p.rol || 'empleado') === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
  (p.activo ? '<input type="date" id="us_hasta_' + p.id + '" style="width:auto" title="Hasta (dejar vacío = indefinido)">' : '') +
  '<button class="btn sec sm" onclick="' + (p.id === S.user.id ? 'cambiarMiContrasenaForm()' : 'contrasenaUsuarioForm(\'' + p.id + '\',\'' + esc(p.email).replace(/'/g, '') + '\')') + '">Cambiar contraseña</button>' +
  (p.id === S.user.id ? '' : '<button class="btn sec sm" onclick="this.disabled=true;cerrarSesionDe(\'' + esc(p.email).replace(/'/g, '') + '\')">Cerrar su sesión en todos lados</button>') +
  '<button class="btn sec sm"' + (p.id === S.user.id ? ' disabled' : '') + ' onclick="toggleActivo(\'' + p.id + '\',' + !p.activo + ')">' + (p.activo ? 'Revocar acceso' : 'Restaurar acceso') + '</button>' +
  '</div></div>').join('') + '</div>';
}
export async function usuariosView() {
  if (!isAdmin()) { toast('Solo un administrador puede ver esto'); return; }
  openModal('<h3>Usuarios</h3>' + explicacion('Para dar de alta a alguien nuevo, cargalo primero en Supabase → Authentication → Add user. Después va a aparecer acá para asignarle rol.') + '<div class="small muted" style="margin-bottom:12px"><b>Administrador</b>: todo. <b>Supervisor</b>: carga, borra y ve las finanzas; no maneja usuarios. <b>Operador</b>: carga cobros, multas, vencimientos, autos y choferes; no borra ni ve las finanzas. <b>Solo lectura</b>: mira, no cambia nada.</div><button class="btn sec block" style="margin-bottom:10px" onclick="permisosSeccionesForm()">Qué ve cada rol (secciones)</button><div id="us_list" class="small muted">Cargando…</div><div class="sec-t">Actividad reciente <small class="muted">últimos 30 días</small></div><div id="us_actividad" class="small muted">Cargando…</div>');
  const r = await sb.from('profiles').select('*').order('created_at');
  const el = $('#us_list'); if (!el) return;
  if (r.error) { el.textContent = 'No se pudo cargar: ' + r.error.message; return; }
  el.outerHTML = renderUsuarios(r.data || []);
  const desde = new Date(Date.now() - 30 * 864e5).toISOString();
  let acciones = [], error = null;
  try { acciones = await leerTabla(sb, 'audit_log', { columnas: 'id,user_email', filtrar: q => q.gte('created_at', desde) }); } catch (e) { error = e; }
  const elA = $('#us_actividad'); if (!elA) return;
  if (error) { elA.textContent = 'No se pudo cargar: ' + error.message; return; }
  const conteo = {};
  acciones.forEach(x => { const e = x.user_email || 'Desconocido'; conteo[e] = (conteo[e] || 0) + 1; });
  const entries = Object.entries(conteo).sort((a, b) => b[1] - a[1]);
  elA.outerHTML = '<div id="us_actividad">' + (entries.length ? entries.map(([email, n]) => '<div class="row between small" style="padding:2px 0"><span>' + esc(email) + '</span><b>' + n + ' acción' + (n === 1 ? '' : 'es') + '</b></div>').join('') : '<div class="small muted">Sin actividad registrada.</div>') + '</div>';
}
export async function cambiarRol(id, rol) {
  const r = await sb.from('profiles').update({ rol }).eq('id', id);
  if (r.error) { toast(/check constraint|violates/i.test(r.error.message) ? 'Para usar este rol, corré sql/fase_roles.sql en Supabase (está en la guía)' : 'No se pudo cambiar: ' + r.error.message, 'error'); return; }
  toast('Rol actualizado'); usuariosView();
}
export async function toggleActivo(id, activo) {
  const hastaEl = document.getElementById('us_hasta_' + id);
  const hasta = (!activo && hastaEl && hastaEl.value) ? hastaEl.value : null;
  const r = await sb.from('profiles').update({ activo, inactivo_hasta: hasta }).eq('id', id);
  if (r.error) { toast('No se pudo cambiar: ' + r.error.message); return; }
  toast(activo ? 'Acceso restaurado' : ('Acceso revocado' + (hasta ? ' hasta ' + hasta : ''))); usuariosView();
}
