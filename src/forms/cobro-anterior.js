// Cobro manual de un chofer anterior: si el pago puede ser de un contrato ya cerrado de ese auto, se pregunta de
// quién es antes de guardar (nunca se asigna en silencio al chofer actual). Lo usan "Registrar cobro" y el comprobante
// del portal (prefijo p) y "Cobro repartido" (prefijo cr). Qué contratos se ofrecen y a qué deuda va cada pago se decide
// en supabase/functions/_shared/imputacion-cierre.js, igual que en la importación y en el bot.
import { S } from '../state.js';
import { esc, money, fdate, iso, today } from '../utils.js';
import { driverName } from '../calc.js';
import { de } from '../memo.js';
import { tramosCerrados, planImputacion, camposCobroCerrado, opcionesDePago } from '../imputacion-cierre.js';
import { esCobroConDeposito } from '../../supabase/functions/_shared/depositos.js';

const ACTUAL = 'actual';
const driverDe = id => de('drivers', 'id', id)[0];
const planDe = (c, t, monto) => planImputacion({ driver: driverDe(t.choferId), payments: S.payments, c, tramo: t, monto, hoy: iso(today()) });

// `choferId`: quién pagó, si se sabe (el que subió el comprobante desde el portal).
export const opcionesAnteriores = (c, fecha, choferId) => opcionesDePago({ c, fecha, choferId, drivers: S.drivers, payments: S.payments, hoy: iso(today()) });
/* Autos (fuera de `yaEstan`) con un chofer anterior al que se le puede cargar un pago: el que todavía debe el saldo de su
   contrato, también si el auto se vendió, o el de un cierre viejo sin deuda anotada si el auto quedó sin chofer. */
export function autosConSaldoAnterior(yaEstan = []) {
  const sirve = (c, t) => { const e = planDe(c, t, 1).estado; return e === 'imputa' || (e === 'sin-saldo-final' && !c.choferId && !c.vendido); };
  return S.cars.filter(c => !yaEstan.includes(c) && tramosCerrados(c).some(t => !t.financiado && t.choferId !== c.choferId && sirve(c, t)));
}

const elegido = prefijo => (document.getElementById(prefijo + '_deQuien') || {}).value || '';
const caja = prefijo => document.getElementById(prefijo + '_anterior');
// Redibuja la pregunta. `activa` = el cobro es de alquiler. Conserva lo elegido si sigue siendo válido.
export function pintarAnterior(prefijo, c, { fecha, monto, activa, choferId }) {
  const el = caja(prefijo); if (!el) return;
  const { enFecha, tramos, obligatorio, sugerido } = activa ? opcionesAnteriores(c, fecha, choferId) : { tramos: [] };
  if (!tramos.length) { el.innerHTML = ''; el.style.display = 'none'; return; }
  const prev = elegido(prefijo), [autoAntes, fechaAntes] = (el.dataset.clave || '|').split('|');
  // Con otro auto se vuelve a elegir; con otra fecha se conserva el chofer anterior ya elegido, pero no "el actual".
  const sigue = autoAntes === c.id && (prev === ACTUAL ? fechaAntes === fecha && c.choferId : tramos.some(t => t.ref === prev));
  let v = sigue ? prev : '';
  if (!v && choferId && sugerido) v = sugerido.ref; // se sabe quién pagó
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
export function anteriorElegido(prefijo, c, datos) {
  const { fecha, monto, activa, choferId } = datos;
  if (!activa) return null;
  pintarAnterior(prefijo, c, datos);
  const { tramos, obligatorio } = opcionesAnteriores(c, fecha, choferId), v = elegido(prefijo);
  if (!v) return obligatorio ? { falta: true } : null;
  if (v === ACTUAL) return null;
  const t = tramos.find(x => x.ref === v); if (!t) return { falta: true };
  const plan = planDe(c, t, monto), avisos = plan.aviso ? [plan.aviso] : [];
  const igual = S.payments.find(p => p.carId === c.id && p.choferId === t.choferId && p.fecha === fecha && +p.monto === +monto && (p.tipo === 'alquiler' || p.tipo === 'cargo') && !esCobroConDeposito(p));
  if (igual) avisos.unshift('ya hay un cobro igual de ' + driverName(t.choferId) + ' (' + fdate(fecha) + ', ' + money(monto) + '): si es el mismo, no lo cargues de nuevo.');
  return { choferId: t.choferId, campos: camposCobroCerrado(t, plan), plan, avisos };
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
