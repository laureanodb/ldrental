// En qué moneda se ven los montos en las pantallas: pesos (de entrada) o dólares. Es una preferencia de este celular:
// no cambia ningún dato ni las cuentas, solo cuál de las dos monedas va grande y cuál chica al lado.
const CLAVE = 'ld-moneda-vista';
export const MONEDAS_VISTA = [['ARS', '$', 'Ver en pesos'], ['USD', 'US$', 'Ver en dólares']];
export function monedaVista() {
  try { return localStorage.getItem(CLAVE) === 'USD' ? 'USD' : 'ARS'; } catch (e) { return 'ARS'; }
}
export const verEnDolares = () => monedaVista() === 'USD';
export function elegirMonedaVista(m) {
  try { localStorage.setItem(CLAVE, m === 'USD' ? 'USD' : 'ARS'); } catch (e) { /* sin almacenamiento: queda en pesos */ }
  if (typeof window !== 'undefined' && window.render) window.render();
}
// Los dos botones para elegir. Se muestra arriba en Inicio, Reportes y Resultado por mes, y en Más.
export const selectorMonedaVista = () => '<div class="moneda-vista" role="group" aria-label="Ver los montos en">' +
  MONEDAS_VISTA.map(([k, l, t]) => '<button type="button" class="' + (monedaVista() === k ? 'on' : '') + '" aria-pressed="' + (monedaVista() === k) + '" title="' + t + '" aria-label="' + t + '" onclick="elegirMonedaVista(\'' + k + '\')">' + l + '</button>').join('') + '</div>';
