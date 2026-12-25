// Más → "Revisar datos" (administrador y operador). Solo lectura: lista las inconsistencias que encuentra
// revisar-datos.js y cada fila abre la ficha para corregirla a mano. No tiene botones que guarden ni borren.
import { esc } from '../utils.js';
import { explicacion } from '../explicacion.js';
import { openModal, toast } from '../modal.js';
import { isAdmin, puedeRevisarDatos } from '../roles.js';
import { revisarDatos, TIPOS_REVISION } from '../revisar-datos.js';
import { GRAVEDAD, PANTALLAS, MAXIMO, NOTAS, datosParaRevisar, abrirAviso } from './aviso-datos.js';

function fila(x) {
  const ir = abrirAviso(x), [cls, txt] = GRAVEDAD[x.gravedad];
  return '<div class="row between small' + (ir ? ' tap' : '') + '" style="padding:8px 0;border-top:1px solid var(--line);gap:8px"' + (ir ? ' onclick="' + ir + '"' : '') + '>' +
    '<span class="grow"><b>' + esc(x.titulo) + '</b> <span class="badge ' + cls + '">' + txt + '</span><br>' + esc(x.detalle) +
    (x.corrige ? '<br><span class="muted">Se corrige en ' + PANTALLAS[x.corrige][0] + (isAdmin() ? '' : ' (lo hace un administrador)') + '</span>' : '') + '</span>' +
    (ir ? '<span class="muted">›</span>' : '') + '</div>';
}

export function revisarDatosView() {
  if (!puedeRevisarDatos()) { toast('Tu usuario no tiene esta sección', 'error'); return; }
  const L = revisarDatos(datosParaRevisar());
  let h = '<h3>Revisar datos</h3>' +
    explicacion('Datos cargados que no cierran entre sí. Esta pantalla solo muestra: tocá una fila para abrir la ficha y corregirla a mano.');
  if (!L.length) h += '<div class="card small" style="color:var(--ok)">✓ No se encontraron datos para revisar.</div>';
  else h += '<div class="small" style="margin-bottom:8px"><b>' + L.length + (L.length === 1 ? ' aviso' : ' avisos') + '</b></div>';
  TIPOS_REVISION.forEach(([tipo, titulo]) => {
    const G = L.filter(x => x.tipo === tipo);
    if (!G.length) return;
    const pantallas = isAdmin() ? [...new Set(G.map(x => x.corrige).filter(Boolean))].map(k => PANTALLAS[k]) : [];
    h += '<details class="card" style="margin-bottom:8px"' + (G.length <= 10 ? ' open' : '') + '><summary style="cursor:pointer"><b>' + esc(titulo) + '</b> <span class="muted">(' + G.length + ')</span></summary>' +
      pantallas.map(([n, fn]) => '<div class="small" style="padding:6px 0"><a class="tap" style="text-decoration:underline" onclick="' + fn + '">Abrir ' + n + '</a></div>').join('') +
      (NOTAS[tipo] ? '<div class="small muted" style="padding:6px 0">' + NOTAS[tipo] + '</div>' : '') +
      G.slice(0, MAXIMO).map(fila).join('') +
      (G.length > MAXIMO ? '<div class="small muted" style="padding:8px 0">Se muestran ' + MAXIMO + ' de ' + G.length + '. Los demás aparecen a medida que se corrigen estos.</div>' : '') + '</details>';
  });
  h += '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>';
  openModal(h);
}
