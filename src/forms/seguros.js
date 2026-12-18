// Seguros de toda la flota en una sola lista: aseguradora, póliza, vencimiento, si cubre apps y estado.
// Primero lo que hay que atender: vencidos, sin fecha y los que vencen en 30 días.
import { esc, fdate } from '../utils.js';
import { activeCars, vs, badge } from '../calc.js';
import { COBERTURAS_SEGURO } from '../constants.js';
import { ui } from '../state.js';

export function estadoSeguro(c) {
  if (!c.seguro) return { orden: 1, cls: 'warn', t: 'Sin fecha' };
  const s = vs(c.seguro);
  if (s.dudosa) return { orden: 1, cls: 'warn', t: 'Fecha dudosa' };
  if (s.d < 0) return { orden: 0, cls: 'bad', t: 'Vencido hace ' + (-s.d) + ' d' };
  if (s.d <= 30) return { orden: 2, cls: s.d <= 7 ? 'bad' : 'warn', t: s.d === 0 ? 'Vence hoy' : 'Vence en ' + s.d + ' d' };
  return { orden: 3, cls: 'ok', t: 'Vigente' };
}
export function numeroPoliza(c) {
  return String((c && (c.polizaNumero || c.numeroPoliza || c.nroPoliza || c.poliza)) || '').trim();
}
function textoPoliza(c) {
  const n = numeroPoliza(c);
  if (n) return esc(n);
  const doc = (c.files || []).find(f => f.cat === 'seguro' || f.cat === 'seguroCertificado' || f.cat === 'seguroCredencial');
  if (doc) return '<span class="muted">Adjunta' + (doc.name ? ' · ' + esc(String(doc.name).replace(/\.[^.]+$/, '')) : '') + '</span>';
  return '<span class="muted">Sin número</span>';
}
const FILTROS_SEGURO = [['', 'Todos'], ['vencido', 'Vencido'], ['porvencer', 'Por vencer'], ['sinfecha', 'Sin fecha']];
const pasaFiltroSeguro = e => !ui.segFiltro || (ui.segFiltro === 'vencido' ? e.orden === 0 : ui.segFiltro === 'sinfecha' ? e.orden === 1 : e.orden === 2);
// Los avisos viejos llaman segurosView(): abre la página, no una ventana encima de Más.
export function segurosView() { if (window.goMas) window.goMas('segurosflota'); }
export function htmlSegurosFlota() {
  const todos = activeCars().map(c => ({ c, e: estadoSeguro(c) })).sort((a, b) => a.e.orden - b.e.orden || String(a.c.seguro || '').localeCompare(String(b.c.seguro || '')) || String(a.c.patente).localeCompare(String(b.c.patente)));
  const L = todos.filter(x => pasaFiltroSeguro(x.e));
  const n = k => todos.filter(x => x.e.orden === k).length;
  const apps = v => v === 'si' ? badge('ok', 'Cubre apps') : v === 'no' ? badge('bad', 'Uso particular') : '<span class="small muted">Sin confirmar</span>';
  const cob = k => (COBERTURAS_SEGURO.find(x => x[0] === k) || [0, ''])[1];
  const chip = ([k, l]) => '<button class="chip' + ((ui.segFiltro || '') === k ? ' on' : '') + '" onclick="ui.segFiltro=\'' + k + '\';render()">' + l + '</button>';
  return '<p class="sub">Tocá un auto para cargar o actualizar la póliza (pestaña Seguro).</p>' +
    '<div class="chips" style="margin-bottom:10px">' + FILTROS_SEGURO.map(chip).join('') + '</div>' +
    '<div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:12px">' + (n(0) ? badge('bad', n(0) + ' vencido' + (n(0) === 1 ? '' : 's')) : '') + (n(1) ? badge('warn', n(1) + ' sin fecha') : '') + (n(2) ? badge('warn', n(2) + ' vence' + (n(2) === 1 ? '' : 'n') + ' en 30 días') : '') + (n(3) ? badge('ok', n(3) + ' vigente' + (n(3) === 1 ? '' : 's')) : '') + '</div>' +
    (L.length ? '' : '<div class="card empty">No hay autos en este filtro.</div>') +
    '<div class="solo-celu-block">' + L.map(({ c, e }) => '<div class="row between tap" style="padding:10px 0;border-top:1px solid var(--border);gap:8px" onclick="carForm(\'' + c.id + '\');setTimeout(()=>setTabAuto(\'seguro\'),0)"><div style="min-width:0"><span class="plate">' + esc(c.patente || '—') + '</span>' +
      '<div class="small muted" style="margin-top:4px">' + esc([c.aseguradora, numeroPoliza(c) ? 'póliza ' + numeroPoliza(c) : '', c.seguro ? 'vence ' + fdate(c.seguro) : ''].filter(Boolean).join(' · ') || 'Sin datos de la póliza') + '</div>' +
      '<div style="margin-top:4px">' + apps(c.seguroApps) + '</div></div>' + badge(e.cls, e.t) + '</div>').join('') + '</div>' +
    '<div class="solo-compu-block" style="overflow-x:auto"><table class="tabla"><thead><tr><th>Patente</th><th>Aseguradora</th><th class="poliza">Póliza</th><th>Vence</th><th>Apps</th><th>Estado</th></tr></thead><tbody>' +
    L.map(({ c, e }) => '<tr class="tap" onclick="carForm(\'' + c.id + '\');setTimeout(()=>setTabAuto(\'seguro\'),0)"><td><span class="plate">' + esc(c.patente || '—') + '</span></td><td>' + esc(c.aseguradora || '—') + (c.coberturaSeguro ? '<div class="small muted">' + esc(cob(c.coberturaSeguro)) + '</div>' : '') + '</td><td class="poliza">' + textoPoliza(c) + '</td><td>' + (c.seguro ? fdate(c.seguro) : '<span class="muted">—</span>') + '</td><td>' + apps(c.seguroApps) + '</td><td>' + badge(e.cls, e.t) + '</td></tr>').join('') +
    '</tbody></table></div>';
}
