// Ajustes: un solo botón "Guardar cambios" para toda la pantalla, que aparece cuando tocás algo,
// y aviso si te vas sin guardar. Si la pantalla se redibuja (llegan datos nuevos), lo que
// escribiste no se pierde.
import { ui } from './state.js';

const sucios = new Map(); // clave del campo -> valor escrito
// Campos que actúan solos al tocarlos (no esperan al botón de guardar).
const IGNORAR = new Set(['a_consultaHoras', 'logoIn']);
const clave = el => el.id || (el.classList.contains('a_kpi') ? 'kpi:' + el.value : el.classList.contains('a_feat') ? 'feat:' + el.value : '');
const valorDe = el => el.type === 'checkbox' ? el.checked : el.value;
export const enAjustes = () => ui.tab === 'mas' && ui.masView === 'ajustes';
export const hayCambiosAjustes = () => sucios.size > 0;
export const camposCambiados = () => [...sucios.keys()];

export function marcarAjustesCambiados(ev) {
  const el = ev && ev.target; if (!el || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.type === 'file') return;
  const k = clave(el); if (!k || IGNORAR.has(k) || el.dataset.inmediato) return;
  sucios.set(k, valorDe(el));
  mostrarBarra();
}
export function olvidarCambiosAjustes() { sucios.clear(); mostrarBarra(); }
function mostrarBarra() {
  const b = document.getElementById('aj_bar'); if (!b) return;
  b.style.display = sucios.size ? '' : 'none';
  const n = document.getElementById('aj_n'); if (n) n.textContent = sucios.size === 1 ? '1 cambio sin guardar' : sucios.size + ' cambios sin guardar';
}
export function barraAjustes() {
  return '<div id="aj_bar" class="ajbar" style="display:none"><span id="aj_n" class="grow">Cambios sin guardar</span>' +
    '<button class="btn sec sm" onclick="descartarCambiosAjustes()">Descartar</button><button class="btn sm" onclick="guardarTodoAjustes()">Guardar cambios</button></div>';
}
// Antes y después de redibujar la pantalla: se guarda lo escrito y se vuelve a poner.
export function capturarAjustes() { return enAjustes() && sucios.size ? new Map(sucios) : null; }
export function restaurarAjustes(m) {
  if (!m) return;
  m.forEach((v, k) => {
    let el = document.getElementById(k);
    if (!el && k.includes(':')) { const [tipo, val] = k.split(':'); el = [...document.querySelectorAll('.a_' + tipo)].find(x => x.value === val); }
    if (!el) return;
    if (el.type === 'checkbox') el.checked = v; else el.value = v;
  });
  mostrarBarra();
}
// Antes de salir de Ajustes con cambios sin guardar.
export function salirDeAjustes() {
  if (!enAjustes() || !sucios.size) return true;
  if (!window.confirm('Tenés cambios sin guardar en Ajustes. ¿Salir sin guardarlos?')) return false;
  sucios.clear();
  return true;
}
window.addEventListener('beforeunload', e => { if (enAjustes() && sucios.size) { e.preventDefault(); e.returnValue = ''; } });
