// Un campo de monto que se ve "$ 300.000": el texto con el signo y los puntos va dibujado encima y se esconde al tocarlo
// para escribir. El campo es el de siempre y su valor no cambia nunca (sigue siendo "300000"): esto solo lo muestra.
import { engancharValor } from './campos-fecha.js';

// "300000" → "$ 300.000"; "1250.5" → "US$ 1.250,5". Con cualquier otra cosa escrita devuelve '' y se ve el campo tal cual.
export function montoEscrito(valor, simbolo) {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(valor == null ? '' : valor).trim());
  return m ? simbolo + '\u00a0' + m[1].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (m[2] ? ',' + m[2] : '') : '';
}
// `inp` va adentro de .campo-vista, seguido por su .campo-ver. `simbolo`: función que dice en qué moneda está ahora.
// Devuelve la función que lo vuelve a dibujar (para cuando cambia la moneda y no el número).
export function verMonto(inp, simbolo) {
  const ver = inp.nextElementSibling;
  const pintar = () => { const t = montoEscrito(inp.value, simbolo()); ver.textContent = t; ver.classList.toggle('largo', t.length > 12); };
  engancharValor(inp, pintar);
  inp.addEventListener('input', pintar);
  inp.addEventListener('change', pintar);
  pintar();
  return pintar;
}
