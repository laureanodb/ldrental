// Las piezas que comparten las pantallas: sección con el título afuera, renglón de lista y desglose. Solo arman HTML
// (los datos ya tienen que venir pasados por esc). Las medidas están en styles.css, "Módulos".
import { conExplicacion } from './explicacion.js';
import { icono } from './iconos.js';

export const flecha = () => icono('der', 16, 'fle');
// `der`: un dato o un enlace a la derecha del título. `ayuda`: la explicación que se abre con el "?".
const cabecera = (titulo, der, ayuda) => (ayuda ? conExplicacion('<h2>' + titulo + '</h2>' + (der || ''), ayuda, 'sec-cab')
  : '<div class="sec-cab"><h2>' + titulo + '</h2>' + (der || '') + '</div>');
export const seccion = (titulo, cuerpo, { der, ayuda, clase } = {}) => '<section class="seccion' + (clase ? ' ' + clase : '') + '">' + cabecera(titulo, der, ayuda) + cuerpo + '</section>';
// Nombre a la izquierda, monto a la derecha. Sin renglones no dibuja nada.
export const desglose = (filas, clase) => (filas.length ? '<div class="kv' + (clase ? ' ' + clase : '') + '">' + filas.map(([a, b]) => '<div><span>' + a + '</span><span>' + b + '</span></div>').join('') + '</div>' : '');
// Renglón de una lista (adentro de .card.lista). `der`: lo que va antes de la flecha. Sin `accion` no se toca ni lleva flecha.
export const renglon = ({ ico, titulo, chico, der, accion, attrs, clase }) => '<div class="fila' + (accion ? ' tap' : '') + (clase ? ' ' + clase : '') + '"' + (attrs ? ' ' + attrs : '') + (accion ? ' onclick="' + accion + '"' : '') + '>' +
  (ico ? icono(ico) : '') + '<div class="t">' + titulo + (chico ? '<small>' + chico + '</small>' : '') + '</div>' + (der || '') + (accion ? flecha() : '') + '</div>';
/* El orden de un listado, a la derecha del título: se ve el texto elegido y lo que se toca es el select de siempre, que
   está encima sin verse. `opciones`: [valor, texto]. */
export function selectorOrden(opciones, actual, onchange) {
  const elegida = opciones.find(x => x[0] === actual) || opciones[0];
  return '<label class="orden"><span class="sr-only">Ordenar por</span><span class="orden-ver" aria-hidden="true"><span>' + elegida[1] + '</span>' + icono('abajo', 16) + '</span>' +
    '<select onchange="this.previousElementSibling.firstChild.textContent=this.options[this.selectedIndex].text;' + onchange + '">' +
    opciones.map(([k, l]) => '<option value="' + k + '"' + (k === elegida[0] ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>';
}
// Lo que va adentro de un aviso en recuadro (.alerta): el título en negrita y, abajo, qué hacer.
export const alerta = (titulo, texto) => icono('aviso') + '<div><b>' + titulo + '</b>' + (texto ? ' <span>' + texto + '</span>' : '') + '</div>';
