// Debajo de cada <input type="date"> se escribe su fecha en DD/MM/AAAA.
// El navegador dibuja esos campos según el idioma del dispositivo (en inglés de EE. UU., mes/día/año) y
// una página no lo puede cambiar. El campo queda igual: mismo id, mismo calendario y su valor sigue
// siendo AAAA-MM-DD. Se instala una sola vez (main.js) y alcanza a todas las pantallas, también al portal.
import { fechaDMA } from './fechas.js';

const CAMPO = 'input[type="date"]';
const textos = new WeakMap(); // campo → renglón con la fecha

function actualizar(inp) {
  const el = textos.get(inp); if (!el) return;
  const f = fechaDMA(inp.value);
  el.textContent = f ? f + ' (día/mes/año)' : '';
}
function preparar(inp) {
  if (textos.has(inp)) return;
  const el = document.createElement('small');
  el.className = 'fecha-dma';
  textos.set(inp, el);
  inp.insertAdjacentElement('afterend', el);
  // Cuando el código cambia la fecha (campo.value = …) el navegador no avisa: se engancha acá.
  let proto = Object.getPrototypeOf(inp), d;
  while (proto && !(d = Object.getOwnPropertyDescriptor(proto, 'value'))) proto = Object.getPrototypeOf(proto);
  if (d && d.get && d.set) Object.defineProperty(inp, 'value', { configurable: true, enumerable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); actualizar(this); } });
  actualizar(inp);
}
const revisar = nodo => {
  if (nodo.nodeType !== 1) return;
  if (nodo.matches(CAMPO)) preparar(nodo);
  nodo.querySelectorAll(CAMPO).forEach(preparar);
};

let instalado = false;
export function instalarCamposFecha() {
  if (instalado) return;
  instalado = true;
  const alCambiar = e => { if (e.target && textos.has(e.target)) actualizar(e.target); };
  document.addEventListener('input', alCambiar, true);
  document.addEventListener('change', alCambiar, true);
  new MutationObserver(L => L.forEach(m => m.addedNodes.forEach(revisar))).observe(document.documentElement, { childList: true, subtree: true });
  revisar(document.documentElement);
}
