// Pagos de alquiler que entran después de cerrar el contrato de un chofer.
//
// Al cerrar, el alquiler adeudado puede pasar a "Cuotas / otras deudas" como un cargo "Saldo de alquiler".
// Un pago de un día en que ese chofer tenía el auto tiene que bajar ESE cargo, y nada más. Se guarda como
// un solo cobro, con el monto entero y tipo 'cargo' (así ninguna cuenta de alquiler lo suma), más:
//   imputadoACargo: { driverId, cargoId, monto, excedente?, tipoAntes: 'alquiler' }
// La imputación no se copia a ningún otro lado: el saldo se calcula mirando los cobros. Por eso borrar el
// cobro o deshacer la importación devuelve el saldo solo, y no puede descontarse dos veces.
//
// Sin DOM ni base de datos: todo recibe los datos que usa.
import { detalleOtras } from '../supabase/functions/_shared/cobros-contrato.js';
import { CONCEPTO_SALDO } from '../supabase/functions/_shared/cierre-contrato.js';
import { esCobroConDeposito } from '../supabase/functions/_shared/depositos.js';
import { desdeReal, tramoContiene } from './tramos.js';
import { money } from './utils.js';

export { CONCEPTO_SALDO };
export { pendienteOtras, detalleOtras, atrasoOtras, abonoOtras, esDeContratoCerrado } from '../supabase/functions/_shared/cobros-contrato.js';
export const esImputado = p => Boolean(p && p.imputadoACargo);
// Imputado al alquiler que quedó de un contrato cerrado (los que se pagan con el depósito pueden ir a otra deuda).
export const pagaSaldoAlquiler = p => esImputado(p) && (p.imputadoACargo.tipoAntes || 'alquiler') === 'alquiler';

/* ---------- Encontrar el tramo y el cargo ---------- */
const refTramo = (c, h, i) => h.id || (c.id + ':h' + i);
// Tramos cerrados del auto: { ref, id (solo si es propio), h, choferId, desde (real), hasta }.
export function tramosCerrados(c) {
  return ((c && c.historialChoferes) || []).map((h, i) => ({ h, i })).filter(x => x.h && x.h.choferId && x.h.hasta)
    .map(({ h, i }) => ({ ref: refTramo(c, h, i), id: h.id || '', h, choferId: h.choferId, desde: desdeReal(c, h), hasta: h.hasta }));
}
// Tramo cerrado de ese chofer (o de cualquiera) en esa fecha. Si ese día también corre un tramo abierto
// del mismo chofer, manda el abierto: ese pago es de su contrato actual.
export function tramosCerradosEnFecha(c, fecha, choferId) {
  const abiertos = new Set(((c && c.historialChoferes) || []).filter(h => h && !h.hasta && h.choferId === c.choferId && tramoContiene(c, h, fecha)).map(h => h.choferId));
  return tramosCerrados(c).filter(t => (!choferId || t.choferId === choferId) && !abiertos.has(t.choferId) && tramoContiene(c, t.h, fecha));
}
// El cargo "Saldo de alquiler" que se creó al cerrar ese tramo. Los cierres nuevos guardan cuál es; en los
// anteriores se reconoce por el concepto, el monto del saldo final y el auto (o la fecha de cierre).
export function cargoDelTramo(driver, c, t) {
  const s = t.h.saldoFinal, L = (driver && driver.cargosOtros) || [];
  if (!s || !s.alquilerPasadoAOtras) return null;
  if (s.cargoId) return L.find(x => x.id === s.cargoId) || null;
  const iguales = L.filter(x => x.concepto === CONCEPTO_SALDO && !x.asignacionId && Math.abs((+x.monto || 0) - (+s.alquiler || 0)) < 1);
  const delAuto = c.patente ? iguales.filter(x => String(x.nota || '').includes(c.patente)) : [];
  const mismaFecha = (delAuto.length ? delAuto : iguales).filter(x => x.fecha === t.hasta);
  const cand = mismaFecha.length ? mismaFecha : delAuto;
  return cand.length === 1 ? cand[0] : null;
}

/* A qué se imputa un pago de `monto` de ese tramo. Devuelve { estado, cargo, pendiente, aplica, excedente, texto, aviso }.
   estado: 'imputa' (aunque sobre) | 'saldado' | 'sin-pasar' | 'sin-deuda' | 'sin-cargo' | 'sin-saldo-final' */
export function planImputacion({ driver, payments, c, tramo, monto, hoy }) {
  const nombre = (driver && driver.nombre) || 'el chofer', s = tramo.h.saldoFinal;
  const nada = (estado, aviso) => ({ estado, cargo: null, pendiente: 0, aplica: 0, excedente: 0, texto: '', aviso });
  const quedaAsi = 'El pago se guarda en su contrato, pero no baja ninguna deuda.';
  if (!s) return nada('sin-saldo-final', 'el contrato de ' + nombre + ' está cerrado y no tiene un saldo pasado a otras deudas. ' + quedaAsi);
  if (!s.alquilerPasadoAOtras) {
    return +s.alquiler > 0 ? nada('sin-pasar', 'al cerrar el contrato de ' + nombre + ' no se pasó a otras deudas el alquiler adeudado (' + money(s.alquiler) + '). ' + quedaAsi)
      : nada('sin-deuda', 'el contrato de ' + nombre + ' se cerró sin alquiler adeudado. ' + quedaAsi);
  }
  const cargo = cargoDelTramo(driver, c, tramo);
  if (!cargo) return nada('sin-cargo', 'no se encontró el saldo de alquiler de ' + nombre + ' en otras deudas (puede haberse borrado). ' + quedaAsi);
  const fila = detalleOtras(driver.cargosOtros, (payments || []).filter(p => p.choferId === driver.id), hoy).find(r => r.x === cargo);
  const pendiente = fila.saldo;
  if (!(pendiente > 0)) return Object.assign(nada('saldado', 'el saldo de alquiler de ' + nombre + ' pasado a otras deudas ya está pago: ' + money(monto) + ' quedan sin imputar, para revisar.'), { cargo, excedente: monto });
  const aplica = Math.min(monto, pendiente), excedente = Math.round((monto - aplica) * 100) / 100;
  return {
    estado: 'imputa', cargo, pendiente, aplica, excedente,
    texto: 'se imputa al saldo de alquiler de ' + nombre + ' pasado a otras deudas (' + money(aplica) + ' de ' + money(pendiente) + ')',
    aviso: excedente > 0 ? 'el pago supera lo que falta del saldo de alquiler de ' + nombre + ' (' + money(pendiente) + '): ' + money(excedente) + ' quedan sin imputar, para revisar.' : '',
  };
}
// Los campos que se agregan al cobro (o {} si no hay a qué imputarlo: queda como alquiler, sin inventar).
export function camposImputacion(plan, driverId) {
  if (!plan || plan.estado !== 'imputa') return {};
  return { tipo: 'cargo', imputadoACargo: Object.assign({ driverId, cargoId: plan.cargo.id, monto: plan.aplica, tipoAntes: 'alquiler' }, plan.excedente > 0 ? { excedente: plan.excedente } : {}) };
}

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
    (payments || []).filter(p => p.carId === c.id && p.choferId === t.choferId && p.tipo === 'alquiler' && tramoContiene(c, t.h, String(p.fecha || ''))).forEach(p => {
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
