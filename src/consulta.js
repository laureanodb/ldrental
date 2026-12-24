const KEY = 'flota-modoconsulta-hasta';

import { S } from './state.js';
// Usuario con rol "Solo lectura": la app se comporta como en modo solo consulta, siempre.
export const rolSoloLectura = () => Boolean(S.profilesEnabled && S.profile && S.profile.rol === 'lectura');
// Está acá, y no en roles.js (que la vuelve a exportar), para que los ajustes la usen sin depender de las pantallas.
export const isAdmin = () => !S.profilesEnabled || Boolean(S.profile && S.profile.rol === 'admin' && S.profile.activo);
export function modoConsultaActivo() {
  if (rolSoloLectura()) return true;
  try {
    const h = localStorage.getItem(KEY);
    return Boolean(h && h > new Date().toISOString());
  } catch (e) { return false; }
}
export function modoConsultaHasta() {
  try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; }
}
export function activarModoConsulta(horas) {
  const hasta = new Date(Date.now() + horas * 3600e3).toISOString();
  try { localStorage.setItem(KEY, hasta); } catch (e) {}
}
export function desactivarModoConsulta() {
  try { localStorage.removeItem(KEY); } catch (e) {}
}
