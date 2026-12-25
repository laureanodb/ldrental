import { val, uid, iso, today, esc } from '../utils.js';
import { explicacion } from '../explicacion.js';
import { S } from '../state.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { carById } from '../calc.js';
import { carForm } from './car.js';
import { de } from '../memo.js';

export function ajusteForm(carId) {
  const c = carById(carId);
  if (!c) { toast('Auto no encontrado'); return; }
  const h = '<h3>Ajustar deuda — ' + esc(c.patente) + '</h3>' +
  explicacion('Un monto positivo reduce la deuda calculada (condonación, descuento, error a favor del chofer).') +
  '<div class="two"><label class="f"><span>Monto a descontar</span><input id="aj_monto" inputmode="decimal"></label>' +
  '<label class="f"><span>Fecha</span><input id="aj_fecha" type="date" value="' + iso(today()) + '"></label></div>' +
  '<label class="f"><span>Motivo <small>obligatorio</small></span><textarea id="aj_motivo"></textarea></label>' +
  '<div class="row"><button class="btn grow" onclick="saveAjuste(\'' + c.id + '\')">Guardar</button><button class="btn sec" onclick="carForm(\'' + c.id + '\')">Cancelar</button></div>';
  openModal(h);
}
export async function saveAjuste(carId) {
  const monto = +val('aj_monto');
  if (!monto || monto <= 0) { toast('Poné el monto a descontar'); return; }
  const motivo = val('aj_motivo');
  if (!motivo) { toast('Contá el motivo del ajuste'); return; }
  const c = carById(carId); if (!c) return;
  const ajuste = { id: uid(), fecha: val('aj_fecha') || iso(today()), monto, motivo };
  const ajustesDeuda = (c.ajustesDeuda || []).concat([ajuste]);
  if (await save('cars', Object.assign({}, c, { ajustesDeuda }))) { closeModal(); toast('Ajuste registrado'); }
}
export async function delAjuste(carId, ajusteId) {
  const c = carById(carId); if (!c) return;
  const borrado = (c.ajustesDeuda || []).find(x => x.id === ajusteId);
  const ajustesDeuda = (c.ajustesDeuda || []).filter(x => x.id !== ajusteId);
  if (!(await save('cars', Object.assign({}, c, { ajustesDeuda })))) return;
  if (borrado && borrado.multaId) {
    const m = de('multas', 'id', borrado.multaId)[0];
    if (m) await save('multas', Object.assign({}, m, { descontada: false }));
  }
  toast('Ajuste eliminado'); carForm(carId);
}
