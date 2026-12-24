// Cómo se muestra el resultado de un auto (la cuenta está en supabase/functions/_shared/rentabilidad.js).
import { esc, money } from './utils.js';

// El neto en plata o, si no se puede calcular, por qué.
export const textoNeto = r => (r.neto == null ? esc(r.incompleto) : money(r.neto));
export const netoHtml = r => (r.neto == null ? '<span class="small muted" style="text-align:right">' + esc(r.incompleto) + '</span>' : '<b style="color:' + (r.neto >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + money(r.neto) + '</b>');
// Los datos que faltan o que no cierran: siempre al lado del resultado.
export function revisarHtml(r) {
  if (!r.revisar.length) return '';
  return '<details style="margin-top:4px"><summary class="small" style="cursor:pointer;color:var(--warn)">Datos para revisar (' + r.revisar.length + ')</summary>' +
    r.revisar.map(x => '<div class="small muted" style="padding:2px 0">• ' + esc(x.texto) + '</div>').join('') + '</details>';
}
