// Aviso interno al asignar un auto: si la licencia del chofer está vencida (o no tiene fecha cargada) se ve en el mismo
// formulario, debajo de donde se elige. Solo informa: no frena la asignación, no guarda nada y no le manda nada al chofer.
import { S } from '../state.js';
import { esc, fdate, iso, today } from '../utils.js';

// { vencida, texto } o null si no hay nada que avisar. El día que vence todavía sirve: vencida es desde el día siguiente.
export function avisoLicencia(d, hoy = iso(today())) {
  if (!d) return null;
  const nombre = d.nombre || 'esta persona';
  if (!d.licVenc) return { vencida: false, texto: 'Falta cargar cuándo vence la licencia de ' + nombre + '. Podés asignar el auto igual.' };
  return d.licVenc < hoy ? { vencida: true, texto: 'La licencia de ' + nombre + ' venció el ' + fdate(d.licVenc) + '. Podés asignar el auto igual.' } : null;
}
function html(id) {
  const a = avisoLicencia(S.drivers.find(d => d.id === id));
  if (!a) return '';
  return '<div class="small' + (a.vencida ? '' : ' muted') + '" style="margin:-4px 0 10px' + (a.vencida ? ';color:var(--bad)' : '') + '">' + (a.vencida ? '⚠ ' : '') + esc(a.texto) + '</div>';
}
// El lugar del aviso, después del desplegable `selId`. Con choferId ya sale con lo de ese chofer.
export const cajaLicencia = (selId, choferId) => '<div id="' + selId + '_licencia" role="status">' + html(choferId) + '</div>';
// Para el onchange del desplegable de chofer.
export function avisarLicencia(sel) {
  const el = sel && document.getElementById(sel.id + '_licencia');
  if (el) el.innerHTML = html(sel.value);
}
