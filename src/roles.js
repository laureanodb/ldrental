import { S, sb } from './state.js';
import { toast } from './modal.js';
import { settings } from './settings.js';
import { isAdmin, modoConsultaActivo } from './consulta.js';
import { days, parse, today } from './utils.js';

export async function loadOwnProfile() {
  if (!S.user) { S.profile = null; return; }
  // Las consultas de Supabase no tienen .catch(): los errores de estas dos llamadas
  // (por ejemplo si falta la función) no tienen que impedir leer el perfil.
  try { await sb.rpc('revisar_reactivacion'); } catch (e) { /* opcional */ }
  try {
    const r = await sb.from('profiles').select('*').eq('id', S.user.id).maybeSingle();
    if (r.error) { S.profilesEnabled = false; S.profile = null; return; }
    S.profilesEnabled = true;
    S.profile = r.data || null;
    if (S.profile && !S.profile.activo) {
      toast('Tu acceso fue revocado. Consultá con el administrador.');
      await sb.auth.signOut();
      return;
    }
    sb.rpc('marcar_ultimo_ingreso').then(() => {}, () => {});
  } catch (e) { S.profilesEnabled = false; S.profile = null; }
}
export { isAdmin };
// Nombres de los roles (en la base: admin, supervisor, empleado, lectura).
export const ROLES = [['admin', 'Administrador'], ['supervisor', 'Supervisor'], ['empleado', 'Operador'], ['lectura', 'Solo lectura']];
export const nombreRol = r => (ROLES.find(x => x[0] === r) || [0, r || 'Operador'])[1];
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
