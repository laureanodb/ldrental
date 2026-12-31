// Cómo se ven los números de Inicio: los seis de siempre (de entrada) o cinco en una línea. Es una preferencia de cada usuario
// en este dispositivo: no cambia ningún dato ni se guarda en la base.
import { ui } from './state.js';
import { usuarioActual } from './cierre.js';

export const VISTAS_INICIO = [['seis', 'Seis números', 'Ver los seis números de siempre'], ['cinco', 'En una línea', 'Ver cinco números clave en una línea']];
const clave = () => 'ld-inicio-vista:' + usuarioActual().toLowerCase();
export function vistaInicio() {
  try { return localStorage.getItem(clave()) === 'cinco' ? 'cinco' : 'seis'; } catch (e) { return 'seis'; }
}
export function elegirVistaInicio(v) {
  try { localStorage.setItem(clave(), v === 'cinco' ? 'cinco' : 'seis'); } catch (e) { /* sin almacenamiento: queda la de siempre */ }
  ui.showDesgloseCobrado = false; // se abre desde Cobrado, que en la línea no está
  if (typeof window !== 'undefined' && window.render) window.render();
}
// Los dos botones para elegir, con la misma forma que el de pesos y dólares.
export const selectorVistaInicio = () => '<div class="vista-inicio"><div class="moneda-vista" role="group" aria-label="Cómo ver los números de Inicio">' +
  VISTAS_INICIO.map(([k, l, t]) => '<button type="button" class="' + (vistaInicio() === k ? 'on' : '') + '" aria-pressed="' + (vistaInicio() === k) + '" title="' + t + '" onclick="elegirVistaInicio(\'' + k + '\')">' + l + '</button>').join('') + '</div></div>';
