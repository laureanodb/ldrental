// Cobros que se aplican a una deuda que no es (solo) el alquiler: multas, devolución de adelanto,
// otras deudas o "automático" (primero lo más viejo). Se guarda un cobro por cada concepto, todos con
// el mismo grupoCobro; las multas pagadas así quedan marcadas como pagadas, y la devolución de un
// adelanto también queda en la lista de adelantos del chofer. Borrar el cobro deshace esas marcas.
import { S } from './state.js';
import { uid, iso, today, parse, money } from './utils.js';
import { calc, isContract, saldoAdelantos, otrasPendiente, seguroPendiente, seguroPendienteDesde } from './calc.js';
import { save } from './data.js';
import { de } from './memo.js';
import { idAsignacionActiva } from './asignaciones.js';
import { vencimientosAlquiler } from '../supabase/functions/_shared/tarifas.js';

export const TIPOS_APLICAR = [['auto', 'Automático: lo más viejo primero'], ['multa', 'Multas'], ['adelanto', 'Devolución de adelanto'], ['cargo', 'Otras deudas (daños, franquicia…)']];
const NOMBRE = { alquiler: 'Alquiler', multa: 'Multas', adelanto: 'Adelanto', cargo: 'Otras deudas', seguro: 'Seguro' };

// Lo que debe el chofer del auto, cada cosa con la fecha desde la que se debe.
export function itemsDeuda(c) {
  const d = c && c.choferId ? de('drivers', 'id', c.choferId)[0] : null;
  if (!d) return [];
  const out = [];
  if (isContract(c) && c.tipo !== 'financiado') {
    const i = calc(c);
    // Desde cuándo se debe: la primera semana sin pagar (contando desde el inicio del contrato).
    // Desde cuándo se debe: el miércoles de la semana más vieja sin pagar.
    const V = vencimientosAlquiler(c, iso(today()));
    if (i.debt > 0) { const f = parse((V[Math.max(0, V.length - Math.ceil(i.late || 0))] || V[0] || { fecha: c.inicio }).fecha); out.push({ kind: 'alquiler', fecha: iso(f), monto: i.debt }); }
  }
  S.multas.filter(m => m.choferId === d.id && (m.estado === 'pendiente' || m.estado === 'vencida') && !m.descontada && !m.descontadaDeposito)
    .forEach(m => out.push({ kind: 'multa', fecha: m.fecha || '', monto: +m.monto || 0, multaId: m.id }));
  const ad = Math.max(0, saldoAdelantos(d.id));
  if (ad > 0) out.push({ kind: 'adelanto', fecha: ((d.adelantos || []).filter(x => +x.monto > 0).map(x => x.fecha).sort()[0]) || iso(today()), monto: ad });
  const ot = otrasPendiente(d.id);
  if (ot > 0) out.push({ kind: 'cargo', fecha: ((d.cargosOtros || []).map(x => x.fecha).sort()[0]) || iso(today()), monto: ot });
  const sg = seguroPendiente(d.id);
  if (sg > 0) out.push({ kind: 'seguro', fecha: seguroPendienteDesde(d.id) || iso(today()), monto: sg });
  return out.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
}
// Cómo se reparte un monto. Las multas se pagan enteras (si no alcanza para una, se pasa a la siguiente deuda).
// En automático, lo que sobra va al alquiler (queda a cuenta de las próximas semanas).
export function planAplicacion(c, monto, tipo) {
  let resto = Math.round(+monto || 0);
  const items = itemsDeuda(c).filter(x => tipo === 'auto' || x.kind === tipo);
  const partes = {};
  const sumar = (kind, m, multaId) => { const p = partes[kind] || (partes[kind] = { kind, monto: 0, multaIds: [] }); p.monto += m; if (multaId) p.multaIds.push(multaId); };
  for (const it of items) {
    if (resto <= 0) break;
    if (it.kind === 'multa') { if (resto >= it.monto) { sumar('multa', it.monto, it.multaId); resto -= it.monto; } continue; }
    const m = Math.min(resto, it.monto); sumar(it.kind, m); resto -= m;
  }
  if (resto > 0 && tipo === 'auto' && isContract(c) && c.tipo !== 'financiado') { sumar('alquiler', resto); resto = 0; }
  return { partes: Object.values(partes).filter(p => p.monto > 0), sobra: resto };
}
export const textoPlan = pl => pl.partes.map(p => NOMBRE[p.kind] + ' ' + money(p.monto) + (p.multaIds.length ? ' (' + p.multaIds.length + (p.multaIds.length === 1 ? ' multa)' : ' multas)') : '')).join(' · ');

// Guarda los cobros. base: { fecha, metodo, nota, files, comprobanteRef }. Devuelve los cobros guardados.
export async function registrarCobroAplicado(c, monto, tipo, base) {
  const pl = planAplicacion(c, monto, tipo);
  const grupoCobro = base.grupoCobro || uid(), hechos = [];
  for (const p of pl.partes) {
    const o = { id: uid(), carId: c.id, choferId: c.choferId, fecha: base.fecha, monto: p.monto, tipo: p.kind, metodo: base.metodo, nota: base.nota || '', depositado: false, grupoCobro };
    const asigId = idAsignacionActiva(c); if (asigId) o.asignacionId = asigId;
    if (p.multaIds.length) o.multaIds = p.multaIds;
    if (!hechos.length && base.files) o.files = base.files;
    if (base.comprobanteRef) o.comprobanteRef = base.comprobanteRef;
    if (!(await save('payments', o))) break;
    hechos.push(o);
    if (p.kind === 'multa') {
      for (const id of p.multaIds) { const m = S.multas.find(x => x.id === id); if (m) await save('multas', Object.assign({}, m, { estado: 'pagada', fechaPago: base.fecha, pagadaConCobro: o.id, estadoAntesCobro: m.estado })); }
    }
    if (p.kind === 'adelanto') {
      const d = de('drivers', 'id', c.choferId)[0];
      if (d) await save('drivers', Object.assign({}, d, { adelantos: (d.adelantos || []).concat([{ id: uid(), fecha: base.fecha, monto: -p.monto, motivo: 'Devolución con un cobro', paymentId: o.id }]) }));
    }
  }
  return hechos;
}
// Al borrar un cobro: las multas vuelven a su estado y se saca la devolución de adelanto que generó.
export async function deshacerAplicacion(p) {
  if (!p) return;
  for (const id of p.multaIds || []) {
    const m = S.multas.find(x => x.id === id && x.pagadaConCobro === p.id);
    if (m) { const o = Object.assign({}, m, { estado: m.estadoAntesCobro || 'pendiente', fechaPago: '' }); delete o.pagadaConCobro; delete o.estadoAntesCobro; await save('multas', o); }
  }
  if (p.tipo === 'adelanto') {
    const d = de('drivers', 'id', p.choferId)[0];
    if (d && (d.adelantos || []).some(x => x.paymentId === p.id)) await save('drivers', Object.assign({}, d, { adelantos: d.adelantos.filter(x => x.paymentId !== p.id) }));
  }
}
