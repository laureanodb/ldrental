// Filas que se deslizan en el celular para mostrar acciones (Cobrar, Llamar, WhatsApp) sin entrar
// a la ficha. Como alternativa accesible, el botón "⋯" de la fila abre y cierra las mismas acciones.
let inicio = null;
const ancho = el => { const a = el.querySelector('.desliza-acc'); return a ? a.offsetWidth : 0; };
function poner(el, abierta) {
  document.querySelectorAll('.desliza.abierta').forEach(x => { if (x !== el) { x.classList.remove('abierta'); x.querySelector('.desliza-fila').style.transform = ''; const b = x.querySelector('.desliza-mas'); if (b) b.setAttribute('aria-expanded', 'false'); } });
  el.classList.toggle('abierta', abierta);
  const f = el.querySelector('.desliza-fila'); if (f) f.style.transform = abierta ? 'translateX(-' + ancho(el) + 'px)' : '';
  const b = el.querySelector('.desliza-mas'); if (b) b.setAttribute('aria-expanded', abierta ? 'true' : 'false');
}
export function toggleDesliza(btn) { const el = btn.closest('.desliza'); if (el) poner(el, !el.classList.contains('abierta')); }
if (typeof document !== 'undefined') {
  document.addEventListener('touchstart', e => {
    const f = e.target.closest && e.target.closest('.desliza-fila'); if (!f) return;
    inicio = { el: f.closest('.desliza'), x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, horizontal: null, abierta: f.closest('.desliza').classList.contains('abierta') };
    f.style.transition = 'none';
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!inicio) return;
    const dx = e.touches[0].clientX - inicio.x, dy = e.touches[0].clientY - inicio.y;
    if (inicio.horizontal === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) inicio.horizontal = Math.abs(dx) > Math.abs(dy);
    if (!inicio.horizontal) return;
    const w = ancho(inicio.el), base = inicio.abierta ? -w : 0;
    inicio.dx = dx;
    inicio.el.querySelector('.desliza-fila').style.transform = 'translateX(' + Math.max(-w, Math.min(0, base + dx)) + 'px)';
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!inicio) return;
    const f = inicio.el.querySelector('.desliza-fila'); f.style.transition = '';
    // Abierta: se cierra si la deslizás a la derecha. Cerrada: se abre si la deslizás a la izquierda.
    if (inicio.horizontal) poner(inicio.el, inicio.abierta ? !(inicio.dx > 30) : inicio.dx < -40);
    inicio = null;
  }, { passive: true });
}
