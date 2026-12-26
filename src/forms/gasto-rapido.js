// Gasto rápido (el "+" de la barra, el botón "Gasto" de Inicio y el atajo del ícono): arriba se elige de qué auto es
// o si es un gasto general de la flota. Con un auto se abre el formulario de gasto de ese auto (con km, reclamo al
// seguro, etc.); sin auto, el de gasto general. Lo que ya se escribió pasa de uno al otro.
import { esc } from '../utils.js';
import { S } from '../state.js';
import { driverName } from '../calc.js';

export function selectorAutoGasto(carId) {
  const autos = S.cars.filter(c => !c.vendido).sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  return '<label class="f"><span class="elegir-auto">¿De qué auto es?</span><select id="ga_auto" onchange="cambiarAutoGasto(this.value)">' +
    '<option value="">General de la flota (no es de un auto)</option>' +
    autos.map(c => '<option value="' + c.id + '"' + (c.id === carId ? ' selected' : '') + '>' + esc(c.patente) + (c.choferId ? ' · ' + esc(driverName(c.choferId)) : '') + '</option>').join('') +
    '</select></label>';
}
// Los campos que tienen los dos formularios (g_ = gasto de un auto, gg_ = gasto general).
const CAMPOS = ['cat', 'fecha', 'costo', 'desc', 'proveedorSel', 'proveedorOtro'];
function leer() {
  const p = document.getElementById('g_cat') ? 'g_' : 'gg_';
  const v = {};
  CAMPOS.forEach(k => { const el = document.getElementById(p + k); if (el) v[k] = el.value; });
  const sf = document.getElementById(p + 'sinFactura'); if (sf) v.sinFactura = sf.checked;
  return v;
}
function poner(v) {
  const p = document.getElementById('g_cat') ? 'g_' : 'gg_';
  CAMPOS.forEach(k => {
    const el = document.getElementById(p + k);
    if (!el || v[k] == null || v[k] === '') return;
    if (el.tagName === 'SELECT' && ![...el.options].some(o => o.value === v[k])) return;
    el.value = v[k];
    if (k === 'costo') el.dataset.touched = 1;
  });
  const otro = document.getElementById(p + 'proveedorOtroBox');
  if (otro && v.proveedorSel === '__otro__') otro.style.display = '';
  const sf = document.getElementById(p + 'sinFactura'); if (sf && v.sinFactura) sf.checked = true;
}
export async function cambiarAutoGasto(carId) {
  const v = leer();
  await (carId ? window.gastoForm(carId, true) : window.gastoGeneralForm(null, true));
  poner(v);
}
export const gastoRapidoForm = () => window.gastoGeneralForm(null, true);
