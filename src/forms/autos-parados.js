// Autos parados: los que no tienen chofer (disponibles, en taller o con contrato sin chofer),
// cuántos días llevan así y lo que dejan de cobrar según su valor semanal.
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { esc, money, fdate, parse, today, days } from '../utils.js';
import { isContract } from '../calc.js';
import { TIPOS } from '../constants.js';
import { openModal } from '../modal.js';

// Desde cuándo está sin chofer: la fecha en que quedó disponible, o cuando se fue el último chofer.
export function desdeSinChofer(c) {
  const finUltimo = (c.historialChoferes || []).map(h => h.hasta).filter(Boolean).sort().pop() || '';
  const t = (c.historialTaller || []).filter(h => !h.hasta).map(h => h.desde).sort().pop() || '';
  return [c.disponibleDesde, finUltimo, t].filter(Boolean).sort().pop() || c.fechaCompra || '';
}
export function autosParados() {
  return S.cars.filter(c => !c.vendido && !(isContract(c) && c.choferId)).map(c => {
    const desde = desdeSinChofer(c);
    const dias = desde ? Math.max(0, days(parse(desde), today())) : null;
    const semanal = +c.valorSemanal || (isContract(c) ? +c.monto || 0 : 0);
    return { c, desde, dias, semanal, perdido: dias != null && semanal ? Math.round(dias / 7 * semanal) : 0 };
  }).sort((a, b) => b.perdido - a.perdido || (b.dias || 0) - (a.dias || 0));
}
export function autosParadosView() {
  const L = autosParados();
  const porSemana = L.reduce((a, x) => a + x.semanal, 0), total = L.reduce((a, x) => a + x.perdido, 0);
  openModal('<h3>Autos parados</h3>' +
    explicacion('Autos sin chofer (disponibles, en taller o con contrato sin chofer), desde cuándo y cuánto dejan de cobrar según su valor semanal. Los que no tienen valor semanal cargado no suman.') +
    (L.length ? '<div class="grid" style="margin-bottom:12px"><div class="kpi"><div class="l" style="margin:0 0 4px">Autos parados</div><div class="n">' + L.length + '</div></div>' +
      '<div class="kpi"><div class="l" style="margin:0 0 4px">Se deja de cobrar por semana</div><div class="n" style="color:var(--debt)">' + money(porSemana) + '</div></div></div>' +
      (total ? '<div class="small" style="margin-bottom:10px">En total, desde que están parados: <b style="color:var(--debt)">' + money(total) + '</b></div>' : '') +
      '<div style="overflow-x:auto"><table class="tabla"><thead><tr><th>Patente</th><th>Estado</th><th class="num">Días</th><th class="num">Semanal</th><th class="num">Dejó de cobrar</th></tr></thead><tbody>' +
      L.map(x => '<tr class="tap" onclick="carForm(\'' + x.c.id + '\')"><td><span class="plate">' + esc(x.c.patente || '—') + '</span></td><td><span class="badge b-mute">' + esc(TIPOS[x.c.tipo] || x.c.tipo || '') + (isContract(x.c) ? ' sin chofer' : '') + '</span>' + (x.desde ? '<div class="small muted">desde el ' + fdate(x.desde) + '</div>' : '') + '</td>' +
        '<td class="num">' + (x.dias != null ? x.dias : '—') + '</td><td class="num">' + (x.semanal ? money(x.semanal) : '<span class="muted">sin cargar</span>') + '</td><td class="num"' + (x.perdido ? ' style="color:var(--debt)"' : '') + '>' + (x.perdido ? money(x.perdido) : '—') + '</td></tr>').join('') + '</tbody></table></div>'
      : '<div class="card empty"><b>No hay autos parados</b>Todos los autos tienen chofer.</div>') +
    '<button class="btn sec block" style="margin-top:12px" onclick="closeModal()">Cerrar</button>');
}
