// Círculo con la foto del chofer o, si no tiene, sus iniciales.
import { esc } from './utils.js';
export const iniciales = n => String(n || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('') || '?';
export function avatarChofer(d, chico) {
  if (!d) return '';
  const cls = 'avatar' + (chico ? ' chico' : '');
  return d.fotoPerfil ? '<img class="' + cls + '" src="' + esc(d.fotoPerfil) + '" alt="">' : '<span class="' + cls + '" aria-hidden="true">' + esc(iniciales(d.nombre)) + '</span>';
}
