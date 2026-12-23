// Cobro manual de un chofer anterior: si la fecha cae en un contrato ya cerrado de ese auto, se pregunta de
// quién es el pago antes de guardar (nunca se asigna en silencio al chofer actual). Lo usan "Registrar cobro"
// (prefijo p) y "Cobro repartido" (prefijo cr).
import { S } from '../state.js';
import { esc, money, fdate, iso, today } from '../utils.js';
import { driverName } from '../calc.js';
import { de } from '../memo.js';
import { tramosCerrados, tramosCerradosEnFecha, planImputacion, camposImputacion } from '../imputacion-cierre.js';

const ACTUAL = 'actual';
const driverDe = id => de('drivers', 'id', id)[0];
const planDe = (c, t, monto) => planImputacion({ driver: driverDe(t.choferId), payments: S.payments, c, tramo: t, monto, hoy: iso(today()) });

// Contratos cerrados de otros choferes a los que puede ir un pago de ese día: el que corría en esa fecha y,
// como opción, los que todavía deben su saldo de alquiler pasado a otras deudas.
export function opcionesAnteriores(c, fecha) {
  if (!c) return { enFecha: [], tramos: [] };
  const enFecha = fecha ? tramosCerradosEnFecha(c, fecha).filter(t => t.choferId !== c.choferId || fecha < (c.inicio || '')) : [];
  const conSaldo = tramosCerrados(c).filter(t => t.choferId !== c.choferId && planDe(c, t, 1).estado === 'imputa');
  return { enFecha, tramos: enFecha.concat(conSaldo.filter(t => !enFecha.some(x => x.ref === t.ref))) };
}
// Autos sin chofer hoy, pero con un chofer anterior que todavía debe el saldo de su contrato.
export const autosConSaldoAnterior = () => S.cars.filter(c => !c.choferId && !c.vendido && tramosCerrados(c).some(t => planDe(c, t, 1).estado === 'imputa'));

const elegido = prefijo => (document.getElementById(prefijo + '_deQuien') || {}).value || '';
const caja = prefijo => document.getElementById(prefijo + '_anterior');
// Redibuja la pregunta. `activa` = el cobro es de alquiler. Conserva lo elegido si sigue siendo válido.
export function pintarAnterior(prefijo, c, { fecha, monto, activa }) {
  const el = caja(prefijo); if (!el) return;
  const { enFecha, tramos } = activa ? opcionesAnteriores(c, fecha) : { enFecha: [], tramos: [] };
  if (!tramos.length) { el.innerHTML = ''; el.style.display = 'none'; return; }
  const obligatorio = Boolean(enFecha.length || !c.choferId);
  const prev = elegido(prefijo), [autoAntes, fechaAntes] = (el.dataset.clave || '|').split('|');
  // Con otro auto se vuelve a elegir; con otra fecha se conserva el chofer anterior ya elegido, pero no "el actual".
  const sigue = autoAntes === c.id && (prev === ACTUAL ? fechaAntes === fecha && c.choferId : tramos.some(t => t.ref === prev));
  let v = sigue ? prev : '';
  if (!v && !obligatorio) v = ACTUAL;
  el.dataset.clave = c.id + '|' + fecha; el.style.display = '';
  const t = tramos.find(x => x.ref === v);
  const pl = t ? planDe(c, t, monto || 0) : null;
  const redibujar = prefijo === 'p' ? 'avisoMontoCobro()' : 'sumarCobroRepartido()';
  el.innerHTML = '<label class="f" style="margin-bottom:6px"><span>¿De quién es este pago de alquiler?</span><select id="' + prefijo + '_deQuien" onchange="' + redibujar + '">' +
    (obligatorio ? '<option value="">Elegí el chofer</option>' : '') +
    (c.choferId ? '<option value="' + ACTUAL + '">' + esc(driverName(c.choferId)) + ' (tiene el auto hoy)</option>' : '') +
    tramos.map(x => '<option value="' + esc(x.ref) + '">' + esc(driverName(x.choferId) || 'Chofer eliminado') + ' (' + fdate(x.desde) + ' – ' + fdate(x.hasta) + ', contrato cerrado)</option>').join('') + '</select></label>' +
    (enFecha.length && !v ? '<div class="small" style="color:var(--warn)">El ' + fdate(fecha) + ' el auto lo tenía ' + esc(enFecha.map(x => driverName(x.choferId)).join(' o ')) + '. Elegí de quién es el pago.</div>' : '') +
    (pl ? '<div class="small">' + (pl.estado === 'imputa' ? 'Este pago ' + (monto ? esc(pl.texto) + '.' : 'baja el saldo de alquiler pasado a otras deudas (falta ' + money(pl.pendiente) + ').') : '') + (pl.aviso && monto ? '<div style="color:var(--warn)">⚠ ' + esc(pl.aviso.charAt(0).toUpperCase() + pl.aviso.slice(1)) + '</div>' : '') + '</div>' : '');
  document.getElementById(prefijo + '_deQuien').value = v;
}

/* Lo elegido al guardar: { falta: true } si hay que elegir y no se eligió; null si es del chofer actual;
   si no, { choferId, campos, plan, avisos } para armar el cobro del chofer anterior. */
export function anteriorElegido(prefijo, c, { fecha, monto, activa }) {
  if (!activa) return null;
  pintarAnterior(prefijo, c, { fecha, monto, activa });
  const { enFecha, tramos } = opcionesAnteriores(c, fecha), v = elegido(prefijo);
  if (!v) return enFecha.length || (tramos.length && !c.choferId) ? { falta: true } : null;
  if (v === ACTUAL) return null;
  const t = tramos.find(x => x.ref === v); if (!t) return { falta: true };
  const plan = planDe(c, t, monto), avisos = plan.aviso ? [plan.aviso] : [];
  const igual = S.payments.find(p => p.carId === c.id && p.choferId === t.choferId && p.fecha === fecha && +p.monto === +monto && (p.tipo === 'alquiler' || p.tipo === 'cargo'));
  if (igual) avisos.unshift('ya hay un cobro igual de ' + driverName(t.choferId) + ' (' + fdate(fecha) + ', ' + money(monto) + '): si es el mismo, no lo cargues de nuevo.');
  return { choferId: t.choferId, campos: Object.assign({ choferId: t.choferId, tipo: 'alquiler' }, t.id ? { asignacionId: t.id } : {}, camposImputacion(plan, t.choferId)), plan, avisos };
}
// Avisos que piden tocar el botón otra vez. Si cambia algo (monto, fecha, chofer), vuelve a pedirlo.
let armado = '';
export function confirmarAvisos(avisos, clave) {
  const k = clave + '|' + avisos.join('|');
  if (!avisos.length || armado === k) { armado = ''; return ''; }
  armado = k;
  const t = avisos.join(' ');
  return t.charAt(0).toUpperCase() + t.slice(1) + ' Tocá el botón de nuevo para guardarlo igual.';
}
