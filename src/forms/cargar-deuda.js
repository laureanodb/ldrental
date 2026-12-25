// Cargar deuda que no es alquiler: un adelanto (plata que se le prestó) u "otra" (daños, franquicia,
// gastos a cargo del chofer…). Los adelantos van a la lista de adelantos de siempre; las otras a
// cargosOtros del chofer. Las multas se cargan desde Multas.
import { S } from '../state.js';
import { conExplicacion, explicacion } from '../explicacion.js';
import { val, uid, iso, today, esc, money, fdate } from '../utils.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { canDelete, canVerFinanzas } from '../roles.js';
import { de } from '../memo.js';
import { otrasPendiente, otrasDeudasDetalle } from '../calc.js';
import { RECARGO_CONCEPTO, recargoSugerido } from '../recargo.js';

const CONCEPTOS = [RECARGO_CONCEPTO, 'Daños al auto', 'Franquicia del seguro', 'Gastos a cargo del chofer', 'Cuotas de algo que debe', 'Saldo de alquiler', 'Otra'];
export function cargarDeudaForm(driverId) {
  if (!canVerFinanzas()) { toast('Tu usuario no puede cargar deudas', 'error'); return; }
  const d = driverId ? de('drivers', 'id', driverId)[0] : null;
  const choferes = S.drivers.filter(x => !x.prospecto).slice().sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  const otros = d ? (d.cargosOtros || []).slice().sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))) : [];
  openModal('<h3>Cargar deuda' + (d ? ' — ' + esc(d.nombre) : '') + '</h3>' +
    explicacion('Para lo que el chofer debe y no es alquiler. Suma a su deuda total y a su cuenta corriente. Las multas se cargan desde Multas.') +
    (d ? '<input type="hidden" id="cd_chofer" value="' + esc(d.id) + '">' : '<label class="f"><span>Chofer</span><select id="cd_chofer">' + choferes.map(x => '<option value="' + esc(x.id) + '">' + esc(x.nombre) + '</option>').join('') + '</select></label>') +
    '<label class="f"><span>Tipo</span><select id="cd_tipo" onchange="document.getElementById(\'cd_conceptoBox\').style.display=document.getElementById(\'cd_cuotasBox\').style.display=this.value===\'otra\'?\'\':\'none\'"><option value="otra">Otra deuda (daños, franquicia, gastos…)</option><option value="adelanto">Adelanto (plata que le diste)</option></select></label>' +
    '<div id="cd_conceptoBox"><label class="f"><span>Concepto</span><select id="cd_concepto" onchange="sugerirRecargo(this.value)">' + CONCEPTOS.map(c => '<option' + (c === 'Daños al auto' ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></label>' +
    '<div id="cd_recargoNota" class="small muted" style="display:none;margin:-4px 0 10px">Solo si decidís cobrarlo: si el atraso es corto, no hace falta. No cambia la deuda de las semanas.</div></div>' +
    '<div class="two"><label class="f"><span>Monto</span><input id="cd_monto" inputmode="decimal"></label><label class="f"><span>Fecha</span><input id="cd_fecha" type="date" value="' + iso(today()) + '"></label></div>' +
    '<label class="f"><span>Fecha para devolver / cobrar <small>opcional: el atraso cuenta desde ahí (si no, desde la fecha de carga)</small></span><input id="cd_vence" type="date"></label>' +
    '<div id="cd_cuotasBox">' + conExplicacion('<div class="two"><label class="f"><span>Cuotas <small>opcional</small></span><input id="cd_cuotas" inputmode="numeric" placeholder="ej: 10"></label>' +
    '<label class="f"><span>Cada</span><select id="cd_frec"><option value="semanal">Semana</option><option value="mensual">Mes</option></select></label></div>',
      'Con cuotas, solo se debe lo de las cuotas ya vencidas (la primera vence en la fecha para cobrar, o en la de carga). Se paga aparte del alquiler.', 'campo') + '</div>' +
    '<label class="f"><span>Nota <small>opcional</small></span><input id="cd_nota" placeholder="ej: paragolpes trasero, siniestro del 10/12"></label>' +
    '<div class="row"><button class="btn grow" onclick="guardarDeudaCargada()">Guardar</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>' +
    (otros.length ? '<div class="sec-t">Otras deudas cargadas <span class="small muted">(pendiente ' + money(otrasPendiente(d.id)) + ')</span></div>' + otros.map(x => '<div class="row between small" style="padding:6px 0;border-top:1px solid var(--line)"><span>' + fdate(x.fecha) + ' · ' + esc(x.concepto || 'Otra') + (x.nota ? ' · ' + esc(x.nota) : '') + (x.vence ? ' · a cobrar el ' + fdate(x.vence) : '') + detalleCargo(d.id, x.id) + '</span><span class="row" style="gap:8px"><b>' + money(x.monto) + '</b>' +
      (canDelete() ? '<button class="btn danger sm" onclick="confirmDel(this,()=>borrarDeudaCargada(\'' + esc(d.id) + '\',\'' + esc(x.id) + '\'))">Borrar</button>' : '') + '</span></div>').join('') : ''));
}
// "· cuota 3 de 10 · pagado $X · saldo $Y" para una deuda de la lista.
function detalleCargo(driverId, id) {
  const r = otrasDeudasDetalle(driverId).find(z => z.x.id === id); if (!r) return '';
  return (r.cuotas ? ' · ' + r.cuotasVencidas + ' de ' + r.cuotas + ' cuotas vencidas (' + money(r.valorCuota) + ' c/u)' : '') + (r.pagado ? ' · pagado ' + money(r.pagado) : '') + ' · saldo ' + money(r.saldo);
}
// Recargo por pago tardío: propone el monto de Ajustes (se puede cambiar).
export function sugerirRecargo(concepto) {
  const es = concepto === RECARGO_CONCEPTO, m = document.getElementById('cd_monto'), n = document.getElementById('cd_recargoNota');
  if (n) n.style.display = es ? '' : 'none';
  if (es && m && !m.value) m.value = recargoSugerido();
}
export async function guardarDeudaCargada() {
  const d = de('drivers', 'id', val('cd_chofer'))[0]; if (!d) { toast('Elegí el chofer', 'error'); return; }
  const monto = +String(val('cd_monto')).replace(/\./g, '').replace(',', '.');
  if (!monto || monto <= 0) { toast('Poné el monto', 'error'); return; }
  const fecha = val('cd_fecha') || iso(today()), nota = val('cd_nota').trim(), vence = val('cd_vence');
  if (vence && vence < fecha) { toast('La fecha para devolver no puede ser anterior a la de carga', 'error'); return; }
  const cuotas = Math.floor(+val('cd_cuotas') || 0);
  if (val('cd_tipo') !== 'adelanto' && val('cd_cuotas') && (cuotas < 1 || cuotas > 520)) { toast('La cantidad de cuotas no parece válida', 'error'); return; }
  const cambio = val('cd_tipo') === 'adelanto'
    ? { adelantos: (d.adelantos || []).concat([Object.assign({ id: uid(), fecha, monto, motivo: nota || 'Adelanto' }, vence ? { vence } : {})]) }
    : { cargosOtros: (d.cargosOtros || []).concat([Object.assign({ id: uid(), fecha, monto, concepto: val('cd_concepto'), nota }, vence ? { vence } : {}, cuotas > 1 ? { cuotas, frecuenciaCuotas: val('cd_frec') || 'semanal' } : {})]) };
  if (await save('drivers', Object.assign({}, d, cambio))) { closeModal(); toast('Deuda cargada: ' + money(monto)); window.render(); }
}
export async function borrarDeudaCargada(driverId, id) {
  const d = de('drivers', 'id', driverId)[0]; if (!d) return;
  if (await save('drivers', Object.assign({}, d, { cargosOtros: (d.cargosOtros || []).filter(x => x.id !== id) }))) { toast('Borrada'); cargarDeudaForm(driverId); }
}
