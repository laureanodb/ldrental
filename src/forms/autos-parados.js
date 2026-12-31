// Autos parados: los que no tienen chofer (disponibles, en taller o con contrato sin chofer),
// cuántos días llevan así, por qué, y lo que dejan de cobrar según su valor semanal.
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { esc, val, iso, money, fdate, parse, today, days } from '../utils.js';
import { isContract } from '../calc.js';
import { TIPOS, MOTIVOS_PARADA } from '../constants.js';
import { openModal, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { modoConsultaActivo } from '../consulta.js';
import { autoConMotivo, autoSinMotivo, lineaDeTiempo, motivoParada, motivoSugerido, nombreMotivo } from '../paradas.js';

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
// El motivo de la parada: el elegido a mano o el sugerido, que va marcado y dice por qué.
function motivoHtml(c, edita) {
  const m = motivoParada(lineaDeTiempo(c)), nombre = nombreMotivo(m.motivo);
  return '<div class="small motivo-parada" style="margin-top:4px"><b>' + esc(nombre) + '</b> ' +
    (m.manual ? '<span class="muted">desde el ' + fdate(m.desde) + '</span>' : '<span class="badge b-mute" title="' + esc('Sugerido: ' + m.porque) + '">sugerido</span>') +
    (edita ? ' <button class="btn sec sm" data-id="' + esc(c.id) + '" aria-label="' + esc('Cambiar el motivo de ' + (c.patente || 'este auto')) + '" onclick="event.stopPropagation();motivoParadaForm(this.dataset.id)">Cambiar</button>' : '') +
    (m.nota ? '<div class="muted" style="overflow-wrap:anywhere">' + esc(m.nota) + '</div>' : '') + '</div>';
}
export function autosParadosView() {
  const L = autosParados(), edita = !modoConsultaActivo();
  const porSemana = L.reduce((a, x) => a + x.semanal, 0), total = L.reduce((a, x) => a + x.perdido, 0);
  openModal('<h3>Autos parados</h3>' +
    explicacion('Autos sin chofer (disponibles, en taller o con contrato sin chofer), desde cuándo y cuánto dejan de cobrar según su valor semanal. Los que no tienen valor semanal cargado no suman. El motivo "sugerido" lo deduce la app con lo que ya está cargado; el que elegís vos vale hasta que el auto vuelva a trabajar.') +
    (L.length ? '<div class="grid" style="margin-bottom:12px"><div class="kpi"><div class="l" style="margin:0 0 4px">Autos parados</div><div class="n">' + L.length + '</div></div>' +
      '<div class="kpi"><div class="l" style="margin:0 0 4px">Se deja de cobrar por semana</div><div class="n" style="color:var(--debt)">' + money(porSemana) + '</div></div></div>' +
      (total ? '<div class="small" style="margin-bottom:10px">En total, desde que están parados: <b style="color:var(--debt)">' + money(total) + '</b></div>' : '') +
      '<div style="overflow-x:auto"><table class="tabla"><thead><tr><th>Patente</th><th>Estado y motivo</th><th class="num">Días</th><th class="num">Semanal</th><th class="num">Dejó de cobrar</th></tr></thead><tbody>' +
      L.map(x => '<tr class="tap" onclick="carForm(\'' + x.c.id + '\')"><td><span class="plate">' + esc(x.c.patente || '—') + '</span></td><td style="padding-top:8px;padding-bottom:8px"><span class="badge b-mute">' + esc(TIPOS[x.c.tipo] || x.c.tipo || '') + (isContract(x.c) ? ' sin chofer' : '') + '</span>' + (x.desde ? '<div class="small muted">desde el ' + fdate(x.desde) + '</div>' : '') + motivoHtml(x.c, edita) + '</td>' +
        '<td class="num">' + (x.dias != null ? x.dias : '—') + '</td><td class="num">' + (x.semanal ? money(x.semanal) : '<span class="muted">sin cargar</span>') + '</td><td class="num"' + (x.perdido ? ' style="color:var(--debt)"' : '') + '>' + (x.perdido ? money(x.perdido) : '—') + '</td></tr>').join('') + '</tbody></table></div>'
      : '<div class="card empty"><b>No hay autos parados</b>Todos los autos tienen chofer.</div>') +
    '<button class="btn sec block" style="margin-top:12px" onclick="closeModal()">Cerrar</button>');
}

/* ---------- Elegir el motivo a mano ---------- */
const puedeGuardar = () => { if (!modoConsultaActivo()) return true; toast('Estás en modo solo consulta: no se puede cambiar', 'error'); return false; };
// El auto como está ahora: mientras la ventana estaba abierta, otra persona lo pudo asignar.
function autoParado(id) {
  const x = autosParados().find(p => p.c.id === id);
  if (!x) { toast('Ese auto ya no está parado', 'error'); autosParadosView(); }
  return x;
}
export function motivoParadaForm(id) {
  if (!puedeGuardar()) return;
  const x = autoParado(id); if (!x) return;
  const L = lineaDeTiempo(x.c), m = motivoParada(L), s = motivoSugerido(L);
  // Sin nada elegido, se propone desde que está parado. Si esa fecha no sirve (datos cruzados), hoy.
  const desde = m.manual ? m.desde : x.desde && autoConMotivo(x.c, { motivo: m.motivo, desde: x.desde }) ? x.desde : L.hoy;
  openModal('<h3>Motivo de la parada — ' + esc(x.c.patente || '') + '</h3>' +
    '<div class="small muted" style="margin-bottom:10px">Sugerido: <b>' + esc(nombreMotivo(s.motivo)) + '</b>, porque ' + esc(s.porque) + '.</div>' +
    '<label class="f"><span>Motivo</span><select id="mp_motivo">' + MOTIVOS_PARADA.map(([k, l]) => '<option value="' + k + '"' + (k === m.motivo ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
    '<label class="f"><span>Desde cuándo</span><input id="mp_desde" type="date" max="' + L.hoy + '" value="' + esc(desde) + '"></label>' +
    '<label class="f"><span>Nota <small>opcional</small></span><input id="mp_nota" maxlength="120" autocomplete="off" value="' + esc(m.nota) + '"></label>' +
    '<div class="row"><button class="btn grow" id="mp_btn" data-id="' + esc(id) + '" onclick="guardarMotivoParada(this.dataset.id)">Guardar</button><button class="btn sec" onclick="autosParadosView()">Cancelar</button></div>' +
    (m.manual ? '<button class="btn sec block" style="margin-top:8px" data-id="' + esc(id) + '" onclick="quitarMotivoParada(this.dataset.id)">Volver al motivo sugerido</button>' : ''));
}
// Guarda solo `motivosParada`, sobre lo que haya en el servidor: no pisa otros cambios del auto.
async function guardar(c, aviso) {
  const btn = document.getElementById('mp_btn'); if (btn) btn.disabled = true;
  try {
    if (await save('cars', c, { soloCambios: true })) { toast(aviso); autosParadosView(); }
  } finally { if (btn) btn.disabled = false; }
}
export async function guardarMotivoParada(id) {
  if (!puedeGuardar() || !autoParado(id)) return;
  const motivo = val('mp_motivo'), desde = val('mp_desde');
  if (!MOTIVOS_PARADA.some(x => x[0] === motivo)) { toast('Elegí el motivo', 'error'); return; }
  if (!desde) { toast('Poné desde cuándo', 'error'); return; }
  if (desde > iso(today())) { toast('La fecha no puede ser futura', 'error'); return; }
  const o = autoConMotivo(de('cars', 'id', id)[0], { motivo, desde, nota: val('mp_nota').slice(0, 120) });
  if (!o) { toast('Esa fecha es anterior a esta parada: el auto todavía estaba trabajando', 'error'); return; }
  await guardar(o, 'Motivo guardado');
}
export async function quitarMotivoParada(id) {
  if (!puedeGuardar() || !autoParado(id)) return;
  await guardar(autoSinMotivo(de('cars', 'id', id)[0]), 'Quedó el motivo sugerido');
}
