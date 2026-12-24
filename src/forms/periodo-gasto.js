// Al cargar un gasto de seguro o patente de un auto: a qué mes corresponde y cuántos meses cubre. Lo usan Agregar
// gasto y Caja chica; `p` es el prefijo de los campos del formulario (p + 'cat', p + 'fecha').
import { iso, today } from '../utils.js';
import { camposPeriodo, choferDelSeguro, esCategoriaFija, MAX_MESES } from '../gastos-vigentes.js';

const campo = (p, k) => document.getElementById(p + k);

export function periodoGastoHtml(p) {
  return '<div id="' + p + 'periodoBox" style="display:none"><div class="two">' +
    '<label class="f"><span>Mes al que corresponde</span><input id="' + p + 'mes" type="month" value="' + iso(today()).slice(0, 7) + '" oninput="this.dataset.tocado=1"></label>' +
    '<label class="f"><span>Cuántos meses cubre</span><select id="' + p + 'meses">' + Array.from({ length: MAX_MESES }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '</option>').join('') + '</select></label></div>' +
    '<div class="small muted" style="margin:-4px 0 10px">El recibo reemplaza el estimado automático de esos meses: no se suman los dos.</div></div>';
}
// Al cambiar la categoría o la fecha: muestra los campos solo si hacen falta y sigue el mes de la fecha.
export function onPeriodoGasto(p) {
  const box = campo(p, 'periodoBox'); if (!box) return;
  box.style.display = esCategoriaFija((campo(p, 'cat') || {}).value) ? '' : 'none';
  const mes = campo(p, 'mes'), fecha = (campo(p, 'fecha') || {}).value;
  if (fecha && !mes.dataset.tocado) mes.value = fecha.slice(0, 7);
}
/* Lo que se agrega a un gasto nuevo de un auto: el período y, si el seguro se le cobra al chofer, a cargo de quién
   queda. Con `p`, toma el período del formulario; sin él, el mes de la fecha del gasto. */
export function datosDelRecibo(g, c, p) {
  const v = k => (p && campo(p, k) ? campo(p, k).value : '');
  const periodo = camposPeriodo(g, v('mes'), v('meses'));
  const chofer = choferDelSeguro(c, Object.assign({}, g, periodo), iso(today()));
  return Object.assign(periodo, chofer ? { recuperaDe: chofer } : {});
}
