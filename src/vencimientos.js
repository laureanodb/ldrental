// Vencimientos: en qué pestaña va cada aviso, su color (semáforo), el orden por urgencia y los contadores.
// Es solo lectura: junta los avisos de calc.js con las cuotas y los alquileres, y no guarda ni manda nada.
import { S } from './state.js';
import { alerts, calc, driverName, isContract, cronogramaCuotas, urgent } from './calc.js';
import { VENC } from './constants.js';
import { iso, today, parse, days, fdate, money } from './utils.js';
import { de } from './memo.js';
import { isSnoozed } from './snooze.js';
import { enPesos } from './dolar.js';
import { dosMonedas } from './rentabilidad-ui.js';
import { puedeVer } from './roles.js';
import { esMensual, montoMensual, siguePagosEnApp } from './financiados.js';
import { cobroEnFecha } from './forms/agenda.js';
import { vencimientosAlquiler } from '../supabase/functions/_shared/tarifas.js';

// La clave de cada pestaña es también su dirección: /vencimientos, /vencimientos/pagos, /vencimientos/otros.
export const PESTANAS_VENC = [['docs', 'Documentación'], ['pagos', 'Pagos'], ['otros', 'Otros avisos']];
export const pestanaValida = k => (PESTANAS_VENC.some(p => p[0] === k) ? k : 'docs');
export const DIAS_AMARILLO = 30;

const PAPELES = VENC.map(v => v[0]).join('|');
const RE_MULTAS = /^multa:|^grupo:multas|^driver:[^:]+:multaumbral$|^sistema:consultamultas/;
const RE_DOCS = new RegExp('^car:[^:]+:(' + PAPELES + '|contrato|cedulafalta|cedulabaja|cedulavence|seguroapps|vtvturno)(:|$)|^driver:[^:]+:(lic|antecedentes)$|^patente:|^flota:sinseguro$');
const RE_PAGOS = /^pago:|^proveedor:[^:]+:deuda$|^driver:[^:]+:(seguro|plan|comprobantes|atraso|atrasoinc)(:|$)/;
// Avisos cuyo "d" son los días que faltan para una fecha de verdad (en los demás es solo un orden).
const RE_FECHA = new RegExp('^car:[^:]+:(' + PAPELES + '|contrato|vtvturno|cedulavence)(:|$)|^driver:[^:]+:(lic|antecedentes|atraso|devolucion)(:|$)|^patente:|^pago:|^proveedor:|^recordatorio:|^repuesto:[^:]+:vence:');

export function pestanaDeAviso(a) {
  const k = String(a.key || '');
  if (a.kind === 'multa' || RE_MULTAS.test(k)) return 'multas'; // tienen su propia sección
  return RE_DOCS.test(k) ? 'docs' : RE_PAGOS.test(k) ? 'pagos' : 'otros';
}
export const conFecha = a => !a.dudosa && !a.sinFecha && RE_FECHA.test(String(a.key || ''));
// Rojo: vencido. Amarillo: vence hoy o en 30 días o menos. Verde: el resto.
// Lo que no tiene fecha sigue la gravedad del aviso, y un papel o un pago sin fecha nunca queda en verde.
export function semaforo(a) {
  if (conFecha(a)) return a.d < 0 ? 'bad' : a.d <= DIAS_AMARILLO ? 'warn' : 'ok';
  if (a.cls === 'bad') return 'bad';
  return a.cls === 'warn' || pestanaDeAviso(a) !== 'otros' ? 'warn' : 'ok';
}
const ORDEN = { bad: 0, warn: 1, ok: 2 };
export const porUrgencia = L => L.slice().sort((a, b) => ORDEN[semaforo(a)] - ORDEN[semaforo(b)] || a.d - b.d || String(a.who).localeCompare(String(b.who)));

/* ---------- Cuotas y alquileres ---------- */
// Desde qué fecha se debe: lo pagado cubre primero lo más viejo, así que lo impago son los últimos vencimientos.
function debeDesde(vencidos, deuda) {
  let falta = deuda;
  for (let i = vencidos.length - 1; i >= 0; i--) {
    falta -= vencidos[i].monto;
    if (falta <= 0.01 || i === 0) return vencidos[i].fecha;
  }
  return '';
}
function proximoPago(c, hoy) {
  const sumar = n => { const f = parse(hoy); f.setDate(f.getDate() + n); return iso(f); };
  if (c.tipo === 'alquiler') return vencimientosAlquiler(c, sumar(DIAS_AMARILLO)).find(v => v.fecha > hoy) || null;
  for (let n = 1; n <= 31; n++) {
    const f = sumar(n);
    if (cobroEnFecha(c, f)) return { fecha: f, monto: esMensual(c) ? montoMensual(c) : +c.monto };
  }
  return null;
}
// Una fila por auto: lo que debe, o el próximo pago si está al día. Los financiados que se cobran en Kuotta no entran.
export function pagosDeContratos() {
  if (!puedeVer('cobros')) return [];
  const hoy = iso(today()), out = [];
  S.cars.forEach(c => {
    if (c.vendido || !isContract(c) || !c.choferId || !siguePagosEnApp(c) || (de('drivers', 'id', c.choferId)[0] || {}).inactivo) return;
    const i = calc(c), usd = c.tipo === 'financiado', que = usd ? 'Cuota' : 'Alquiler';
    const plata = n => (usd ? dosMonedas(n, enPesos(n)) : money(n));
    const add = (key, d, sub, t) => {
      if (isSnoozed(key)) return;
      out.push({ who: c.patente || 'Auto sin patente', sub: sub + ' · ' + (driverName(c.choferId) || 'Sin chofer'), kind: 'car', id: c.id, key, d, cls: d < 0 ? 'bad' : 'warn', t, accion: "payForm('" + c.id + "')" });
    };
    if (i.debt > 0) {
      const vencidos = usd ? cronogramaCuotas(c).filter(x => x.fecha <= hoy) : vencimientosAlquiler(c, hoy);
      const desde = debeDesde(vencidos, i.debt);
      const d = desde ? days(parse(hoy), parse(desde)) : -7 * Math.max(1, Math.floor(i.late));
      add('pago:' + c.id + ':debe', d, que + (d < 0 ? ' con atraso' : ' de hoy'), 'Debe ' + plata(i.debt) + (desde ? (d < 0 ? ' · venció el ' : ' · vence hoy, ') + fdate(desde) : ''));
      return;
    }
    const p = proximoPago(c, hoy);
    if (!p) return;
    const falta = p.monto - Math.max(0, i.paid + (i.ajustes || 0) - i.due); // descuenta lo que ya pagó de más
    if (falta > 0.01) add('pago:' + c.id + ':' + p.fecha, days(parse(hoy), parse(p.fecha)), que + ' por vencer', plata(falta) + ' · vence el ' + fdate(p.fecha));
  });
  return out;
}

/* ---------- Pestañas ---------- */
export function avisosPorPestana() {
  const P = { docs: [], pagos: pagosDeContratos(), otros: [], multas: [] };
  alerts().forEach(a => P[pestanaDeAviso(a)].push(a));
  Object.keys(P).forEach(k => { P[k] = porUrgencia(P[k]); });
  return P;
}
// "atender" es el número de la pestaña: todo menos lo verde. Siempre es vencidos + próximos + para revisar.
export function contarVenc(L) {
  const n = { vencidos: 0, proximos: 0, revisar: 0, resto: 0 };
  L.forEach(a => {
    const s = semaforo(a), f = conFecha(a);
    if (s === 'ok') n.resto++;
    else if (s === 'bad' && (f || pestanaDeAviso(a) !== 'docs')) n.vencidos++;
    else if (s === 'warn' && f) n.proximos++;
    else n.revisar++;
  });
  return Object.assign(n, { atender: L.length - n.resto });
}
const cant = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
export function resumenVenc(L, pestana) {
  const n = contarVenc(L);
  if (pestana === 'otros') return n.atender ? cant(n.vencidos, 'urgente', 'urgentes') + ' · ' + (n.proximos + n.revisar) + ' para atender' : 'Nada para atender';
  return cant(n.vencidos, 'vencido', 'vencidos') + ' · ' + n.proximos + ' en los próximos 30 días' + (n.revisar ? ' · ' + n.revisar + ' para revisar' : '');
}
// Avisos urgentes sin las multas: el globo de Vencimientos y los números de Inicio.
export const urgentesVenc = () => urgent().filter(a => pestanaDeAviso(a) !== 'multas');
