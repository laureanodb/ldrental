import { $ } from './utils.js';
import { ponerAyudaVentana } from './ayuda.js';
import { renderFiles } from './files.js';
import { cerrarFicha, fichaActual } from './rutas.js';
import { S, ui } from './state.js';

export function openModal(html) {
  renderFiles._tried = 0;
  // Abierto desde el menú Más (hace menos de 3 segundos): se muestra como página, con "‹ Más" arriba.
  // Boolean: con un valor sin definir, classList.toggle('pagina', undefined) alternaba la clase y la primera ventana salía como página.
  const pagina = Boolean($('#modal').classList.contains('pagina') || (ui.desdeMas && Date.now() - ui.desdeMas < 3000));
  ui.desdeMas = 0;
  $('#modal').innerHTML = '<div class="scrim" onclick="closeModal()"></div><div class="sheet" role="dialog" aria-modal="true">' + (pagina ? '<button class="btn sec sm volver-mas" onclick="closeModal()">‹ Más</button>' : '') + html + '</div>';
  $('#modal').classList.add('open'); $('#modal').classList.toggle('pagina', pagina); document.body.style.overflow = pagina ? '' : 'hidden';
  ponerAyudaVentana($('#modal'));
}
// sinHistoria: al ir a otra sección del menú se cierra sin volver atrás en el historial.
export function closeModal(sinHistoria) { $('#modal').classList.remove('open', 'pagina', 'lectura'); $('#modal').innerHTML = ''; document.body.style.overflow = ''; cerrarFicha(sinHistoria === true); }

// Cancelar o terminar un formulario que se abre desde varias pantallas: vuelve a donde estaba el usuario.
// Si partió de la ficha de un auto o un chofer (el formulario la reemplazó), la vuelve a abrir; si partió de
// una ventana de Más (ej. Revisar datos), vuelve a esa ventana; si no, cierra y queda la pantalla de atrás.
// solapa: qué solapa mostrar si se vuelve a la ficha de un auto.
export function volverDeForm(solapa) {
  const f = fichaActual();
  if (f && f.tipo === 'auto' && S.cars.some(c => c.id === f.id)) { window.carForm(f.id); if (solapa) window.setTabAuto(solapa); return; }
  if (f && f.tipo === 'chofer' && S.drivers.some(d => d.id === f.id)) { if (f.edicion) window.driverForm(f.id); else window.fichaChoferView(f.id); return; }
  const accion = f && f.tipo === 'mas' && window.PAGINAS_MAS && window.PAGINAS_MAS.get(f.id);
  if (accion && window.ejecutarAccionMas(accion)) return;
  closeModal();
}

export { toast } from './toast.js';

let armed = null;
export function confirmDel(btn, fn) {
  if (armed && armed.btn === btn) { clearTimeout(armed.t); armed = null; fn(); return; }
  if (armed) { clearTimeout(armed.t); armed.btn.textContent = armed.txt; armed.btn.classList.remove('armed'); }
  const txt = btn.textContent; btn.textContent = '¿Seguro? Tocá de nuevo'; btn.classList.add('armed');
  armed = { btn, txt, t: setTimeout(() => { btn.textContent = txt; btn.classList.remove('armed'); armed = null; }, 4000) };
}
