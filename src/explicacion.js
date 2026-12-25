// Los textos que explican cómo funciona algo van plegados detrás de un botón "?". El texto sigue en el HTML, oculto.
// Los datos, los avisos y los errores no van acá: tienen que verse siempre.
const boton = '<button type="button" class="ayuda-btn" aria-label="Ayuda" aria-expanded="false" onclick="alternarExplicacion(this,event)">?</button>';
const plegado = texto => '<div class="explica-txt small muted" hidden>' + texto + '</div>';

// Solo el "?". Justo después del título de una ventana, el botón pasa al lado del título (ponerAyudaVentana).
export const explicacion = texto => '<div class="explica">' + boton + plegado(texto) + '</div>';
// El "?" al lado de un título o de un dato que queda a la vista. Con clase 'campo', arriba a la derecha del campo.
export const conExplicacion = (visible, texto, clase) => '<div class="explica ' + (clase || 'con-titulo') + '">' + visible + boton + plegado(texto) + '</div>';

export function alternarExplicacion(btn, ev) {
  // Puede estar adentro de una tarjeta que se toca o de un grupo plegable: que no abra otra cosa.
  if (ev) { ev.stopPropagation(); ev.preventDefault(); }
  const caja = btn.closest('.explica') || (btn.parentElement && btn.parentElement.nextElementSibling);
  const txt = caja && [...caja.children].find(x => x.classList.contains('explica-txt'));
  if (!txt) return;
  txt.hidden = !txt.hidden;
  btn.setAttribute('aria-expanded', String(!txt.hidden));
}
