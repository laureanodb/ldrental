import { S, sb } from './state.js';
import { toast } from './modal.js';
import { settings } from './settings.js';
import { isAdmin, modoConsultaActivo } from './consulta.js';
import { days, parse, today } from './utils.js';

// ¿El error dice que la tabla profiles no existe? Solo los códigos exactos: esTablaFaltante (tablas.js) también acepta
// cualquier 404 o "schema cache" (que puede ser una falla pasajera), y acá equivocarse da permisos de administrador.
export const faltaTablaPerfiles = err => Boolean(err) && (err.code === 'PGRST205' || (err.code === '42P01' && /profiles/.test(String(err.message || ''))));
function anotarPerfil(estado, perfil = null) {
  S.perfilEstado = estado; S.profilesEnabled = estado === 'ok'; S.profile = perfil;
}
export async function loadOwnProfile() {
  if (!S.user) { anotarPerfil('cargando'); return; }
  const uid = S.user.id, sigue = () => Boolean(S.user && S.user.id === uid); // si cambió el usuario, esta respuesta ya no vale
  // Las consultas de Supabase no tienen .catch(): los errores de estas dos llamadas
  // (por ejemplo si falta la función) no tienen que impedir leer el perfil.
  try { await sb.rpc('revisar_reactivacion'); } catch (e) { /* opcional */ }
  try {
    const r = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (!sigue()) return;
    if (r.error) { anotarPerfil(faltaTablaPerfiles(r.error) ? 'sin-tabla' : 'error'); return; }
    // Sin fila para este usuario queda 'ok' sin perfil: sin rol no hay permisos (la base tampoco le da ninguno).
    anotarPerfil('ok', r.data || null);
    if (S.profile && !S.profile.activo) {
      toast('Tu acceso fue revocado. Consultá con el administrador.');
      await sb.auth.signOut();
      return;
    }
  } catch (e) { if (sigue()) anotarPerfil('error'); return; }
  try { sb.rpc('marcar_ultimo_ingreso').then(() => {}, () => {}); } catch (e) { /* opcional */ }
}
export { isAdmin };
// Nombres de los roles (en la base: admin, supervisor, empleado, lectura).
export const ROLES = [['admin', 'Administrador'], ['supervisor', 'Supervisor'], ['empleado', 'Operador'], ['lectura', 'Solo lectura']];
export const nombreRol = r => (ROLES.find(x => x[0] === r) || [0, r || 'Operador'])[1];
// El rol de quien entró, para mostrar: nunca dice "Administrador" si no se pudo confirmar.
export function etiquetaRol() {
  if (isAdmin()) return nombreRol('admin');
  if (S.profile) return nombreRol(S.profile.rol);
  return { cargando: 'Verificando tu rol…', ok: 'Sin rol asignado' }[S.perfilEstado] || 'Rol sin verificar';
}
export const esSoloLectura = () => Boolean(S.profilesEnabled && S.profile && S.profile.rol === 'lectura');
export const isSupervisor = () => Boolean(S.profile && S.profile.rol === 'supervisor' && S.profile.activo);
export const canDelete = () => isAdmin() || isSupervisor();
export const canVerFinanzas = () => isAdmin() || isSupervisor();
// "Revisar datos" es para quien corrige las fichas: administrador y operador.
export const puedeRevisarDatos = () => isAdmin() || Boolean(S.profile && S.profile.rol === 'empleado' && S.profile.activo);
export function puedeEditarCobro(p) {
  if (isAdmin()) return true;
  if (!canDelete()) return false;
  if (!p.fecha) return true;
  return days(parse(p.fecha), today()) <= settings.cobroEdicionDias;
}
// "Editar" un cobro, en el botón y al guardar: los mismos permisos que Borrar, y nunca en modo consulta.
export const puedeModificarCobro = p => Boolean(p) && !modoConsultaActivo() && canDelete() && puedeEditarCobro(p);

// Qué secciones ve cada rol (lo elige el administrador en Usuarios → Qué ve cada rol).
// Es para ordenar el trabajo de cada uno: oculta pantallas, no reemplaza los permisos de la base.
export const SECCIONES = [
  ['cobros', 'Cobros'], ['reportes', 'Reportes y análisis'], ['mantenimiento', 'Mantenimiento, taller y órdenes'],
  ['multas', 'Multas y deuda de patente'], ['siniestros', 'Siniestros'], ['stock', 'Pañol'],
  ['gastos', 'Gastos generales y proveedores'], ['cajachica', 'Caja chica'], ['comunicacion', 'Comunicación con choferes'],
  ['herramientas', 'Herramientas y calculadoras'], ['compras', 'Compra de autos y valores de mercado'],
];
export const rolActual = () => (isAdmin() ? 'admin' : (S.profile && S.profile.rol) || 'empleado');
export function puedeVer(seccion) {
  if (isAdmin()) return true;
  const P = (settings.permisosSecciones || {})[rolActual()] || {};
  return P[seccion] !== false;
}
