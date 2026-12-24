// Pagos de alquiler que entran después de cerrar el contrato de un chofer. De qué contrato es cada pago y qué deuda
// baja se decide en supabase/functions/_shared/imputacion-cierre.js (lo mismo que usa el bot). Acá está lo que solo usa
// la app: los pagos ya cargados que quedaron sueltos y deshacer una imputación.
//
// Sin DOM ni base de datos: todo recibe los datos que usa.
import { cargoDelTramo, camposImputacion, planImputacion as planCompartido, tramosCerrados } from '../supabase/functions/_shared/imputacion-cierre.js';
import { esCobroConDeposito } from '../supabase/functions/_shared/depositos.js';
import { tramoContiene } from './tramos.js';
import { money } from './utils.js';

export * from '../supabase/functions/_shared/imputacion-cierre.js';
export { CONCEPTO_SALDO } from '../supabase/functions/_shared/cierre-contrato.js';
export { pendienteOtras, detalleOtras, atrasoOtras, abonoOtras, esDeContratoCerrado } from '../supabase/functions/_shared/cobros-contrato.js';
export const planImputacion = o => planCompartido(Object.assign({ fmt: money }, o));
export const esImputado = p => Boolean(p && p.imputadoACargo);
// Imputado al alquiler que quedó de un contrato cerrado (los que se pagan con el depósito pueden ir a otra deuda).
export const pagaSaldoAlquiler = p => esImputado(p) && (p.imputadoACargo.tipoAntes || 'alquiler') === 'alquiler';

/* ---------- Pagos ya cargados que quedaron sueltos ----------
   Para "Revisar tramos": cobros de alquiler cargados DESPUÉS del cierre que no bajaron el saldo.
   Los cierres nuevos anotan en el cargo qué cobros ya estaban descontados (pagosIncluidos). En los viejos
   solo se puede saber por el lote de importación; el mismo día del cierre queda en duda y se avisa. */
const diaLote = p => { const r = /^imp-(\d{4})(\d{2})(\d{2})-/.exec(p.loteImportacion || ''); return r ? r[1] + '-' + r[2] + '-' + r[3] : ''; };
export function cargadoTrasElCierre(p, cargo, tramo) {
  if (Array.isArray(cargo.pagosIncluidos)) return cargo.pagosIncluidos.includes(p.id) ? 'no' : 'si';
  const d = diaLote(p), cierre = (tramo.h.saldoFinal || {}).fecha || '';
  if (!d || !cierre || d < cierre) return 'no';
  return d > cierre ? 'si' : 'duda';
}
export function pagosSinImputar(c, { payments, drivers, hoy }) {
  const out = [];
  tramosCerrados(c).forEach(t => {
    const driver = (drivers || []).find(d => d.id === t.choferId), cargo = driver && cargoDelTramo(driver, c, t);
    if (!cargo) return;
    // Los cobros pagados con el depósito no son plata nueva: nunca se imputan de nuevo.
    (payments || []).filter(p => p.carId === c.id && p.choferId === t.choferId && p.tipo === 'alquiler' && !esCobroConDeposito(p) && ((t.id && p.asignacionId === t.id) || tramoContiene(c, t.h, String(p.fecha || '')))).forEach(p => {
      if (out.some(x => x.pago === p)) return;
      const cuando = cargadoTrasElCierre(p, cargo, t); if (cuando === 'no') return;
      const plan = planImputacion({ driver, payments, c, tramo: t, monto: +p.monto || 0, hoy });
      if (plan.estado === 'imputa') out.push({ pago: p, tramo: t, plan, nombre: driver.nombre, duda: cuando === 'duda' });
    });
  });
  return out;
}
export function imputarPagoExistente(p, x, meta) {
  if (!p || p.tipo !== 'alquiler' || esImputado(p)) throw new Error('ese cobro ya está imputado o no es de alquiler');
  const o = Object.assign({}, p, camposImputacion(x.plan, p.choferId));
  o.imputadoACargo = Object.assign({}, o.imputadoACargo, { manual: meta, asignacionAntes: p.asignacionId || null });
  if (x.tramo.id) o.asignacionId = x.tramo.id;
  return o;
}
export function deshacerImputacion(p) {
  if (!esImputado(p)) throw new Error('ese cobro no está imputado');
  if (esCobroConDeposito(p)) throw new Error('ese cobro se pagó con el depósito: para deshacerlo, borralo y la plata vuelve al depósito');
  const o = Object.assign({}, p, { tipo: p.imputadoACargo.tipoAntes || 'alquiler' });
  if (p.imputadoACargo.manual) { if (p.imputadoACargo.asignacionAntes) o.asignacionId = p.imputadoACargo.asignacionAntes; else delete o.asignacionId; }
  delete o.imputadoACargo;
  return o;
}
