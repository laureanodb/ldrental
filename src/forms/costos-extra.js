// "Otros costos de la compra": renglones con el nombre que quieras (GNC, gestoría, flete…) y su monto en pesos o dólares.
// Se guardan en el auto como `costosExtra: [{ id, nombre, monto, moneda }]` y suman a lo invertido
// (compraDe en supabase/functions/_shared/dolar.js, con el dólar de la fecha de compra).
import { esc, uid } from '../utils.js';

const MONEDAS = [['ARS', '$', 'Pesos'], ['USD', 'US$', 'Dólares']];

// "1.500.000", "1500000", "1.500,50" o "1500.5": el número que quiso poner.
export function leerMonto(txt) {
  let s = String(txt == null ? '' : txt).replace(/[\s$]|US/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : NaN;
}

function fila(x) {
  const moneda = x.moneda === 'USD' ? 'USD' : 'ARS';
  return '<div class="costo-extra" data-id="' + esc(x.id || uid()) + '">' +
    '<label class="f ce-nombre"><span>Concepto</span><input class="ce-n" placeholder="Ej.: GNC, gestoría, flete" maxlength="60" value="' + esc(x.nombre || '') + '"></label>' +
    '<div class="ce-fila">' +
    '<label class="f"><span>Monto</span><input class="ce-m" inputmode="decimal" value="' + esc(x.monto || '') + '"></label>' +
    '<label class="f"><span>Moneda</span><select class="ce-mon" aria-label="Moneda: $ pesos, US$ dólares">' + MONEDAS.map(([k, s, t]) => '<option value="' + k + '"' + (k === moneda ? ' selected' : '') + ' title="' + t + '">' + s + '</option>').join('') + '</select></label>' +
    '<button type="button" class="btn sec ce-quitar" aria-label="Quitar este costo" title="Quitar este costo" onclick="quitarCostoExtra(this)">Quitar</button>' +
    '</div></div>';
}

export function camposCostosExtra(c) {
  const L = Array.isArray(c.costosExtra) ? c.costosExtra : [];
  return '<div class="sec-t">Otros costos de la compra</div>' +
    '<div class="small muted" style="margin:-4px 0 8px">Lo que quieras sumar a lo que costó el auto, con el nombre que elijas: GNC, gestoría, flete… Cada uno en pesos o en dólares.</div>' +
    '<div id="costosExtraBox">' + L.map(fila).join('') + '</div>' +
    '<button type="button" class="btn sec sm" id="c_agregarCostoExtra" style="margin:2px 0 12px" onclick="agregarCostoExtra()">+ Agregar otro costo</button>';
}

export function agregarCostoExtra() {
  const box = document.getElementById('costosExtraBox');
  if (!box) return;
  box.insertAdjacentHTML('beforeend', fila({}));
  const n = box.lastElementChild.querySelector('.ce-n');
  if (n) n.focus();
}
export function quitarCostoExtra(btn) {
  const f = btn && btn.closest('.costo-extra');
  if (f) f.remove();
}

// Lo que hay en el formulario. `error`: el primer renglón que no se puede guardar. A un auto sin estos renglones no le agrega el campo.
export function datosCostosExtra(ex) {
  const box = document.getElementById('costosExtraBox');
  if (!box) return { datos: {} };
  const L = [];
  for (const f of box.querySelectorAll('.costo-extra')) {
    const nombre = f.querySelector('.ce-n').value.trim().replace(/\s+/g, ' '), txt = f.querySelector('.ce-m').value.trim();
    if (!nombre && !txt) continue;
    const monto = leerMonto(txt);
    if (!(monto > 0)) return { error: 'Poné el monto de "' + (nombre || 'el costo nuevo') + '" (solo números)', campo: f.querySelector('.ce-m') };
    L.push({ id: f.dataset.id || uid(), nombre: nombre || 'Otro costo', monto, moneda: f.querySelector('.ce-mon').value === 'USD' ? 'USD' : 'ARS' });
  }
  return { datos: L.length || (ex && 'costosExtra' in ex) ? { costosExtra: L } : {} };
}
