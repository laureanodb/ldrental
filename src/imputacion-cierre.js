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
import { cuotasDeCargo, vencidoDeCargo, itemsAtrasoCargo } from '../supabase/functions/_shared/cuotas-deuda.js';
import { desdeReal, tramoContiene } from './tramos.js';
import { money } from './utils.js';

const suma = L => L.reduce((a, x) => a + x, 0);
export const esImputado = p => Boolean(p && p.imputadoACargo);

/* ---------- Cuotas / otras deudas: qué paga cada cobro ----------
   Los cobros comunes de "otras deudas" cubren lo más viejo primero (como siempre). Los imputados al saldo de
   un contrato solo cuentan para ese cargo, hasta el monto imputado. */
function repartoCobrosOtras(pagos) {
  const porCargo = {};
  let libre = 0;
  (pagos || []).filter(p => p.tipo === 'cargo').forEach(p => {
    const m = +p.monto || 0, i = p.imputadoACargo;
    if (i) porCargo[i.cargoId] = (porCargo[i.cargoId] || 0) + Math.min(+i.monto || 0, m);
    else libre += m;
  });
  return { libre, imputado: x => Math.min(+x.monto || 0, porCargo[x.id] || 0) };
}
export function pendienteOtras(cargos, pagos, hoy) {
  const r = repartoCobrosOtras(pagos);
  return Math.max(0, suma((cargos || []).map(x => Math.max(0, vencidoDeCargo(x, hoy) - r.imputado(x)))) - r.libre);
}
export function detalleOtras(cargos, pagos, hoy) {
  const r = repartoCobrosOtras(pagos);
  let resto = r.libre;
  return (cargos || []).slice().sort((a, b) => String(a.vence || a.fecha || '').localeCompare(String(b.vence || b.fecha || ''))).map(x => {
    const total = +x.monto || 0, Q = cuotasDeCargo(x), imp = r.imputado(x);
    const deLibre = Math.min(total - imp, resto); resto -= deLibre;
    const pagado = imp + deLibre, vencido = vencidoDeCargo(x, hoy);
    return { x, total, pagado, saldo: Math.max(0, total - pagado), vencido, debeHoy: Math.max(0, vencido - pagado), cuotas: Q.length > 1 ? Q.length : 0, cuotasVencidas: Q.filter(q => !q.fecha || q.fecha <= hoy).length, valorCuota: Q.length > 1 ? Q[0].monto : 0 };
  });
}
// Para el atraso: lo que queda de cada cargo después de lo imputado, y lo pagado sin destino fijo.
export function atrasoOtras(cargos, pagos, hoy) {
  const r = repartoCobrosOtras(pagos);
  const items = (cargos || []).flatMap(x => {
    let imp = r.imputado(x);
    return itemsAtrasoCargo(x, hoy).map(i => { const d = Math.min(imp, i.monto); imp -= d; return { desde: i.desde, monto: i.monto - d }; });
  });
  return { items, pagado: r.libre };
}
// Lo que un cobro baja de "otras deudas" (para la cuenta corriente).
export function abonoOtras(cargos, p) {
  const i = p.imputadoACargo;
  if (!i) return +p.monto || 0;
  return (cargos || []).some(x => x.id === i.cargoId) ? Math.min(+i.monto || 0, +p.monto || 0) : 0;
}

/* ---------- Cobros de un contrato ya saldado ----------
   Con "Cerrar y asignar otro" lo que debía el chofer anterior queda en su saldo final. Sus cobros no pueden
   bajar además la deuda del que tiene hoy el auto, aunque la fecha coincida con el inicio del contrato nuevo
   (es lo normal: el auto se entrega el mismo día). Un traspaso sigue el mismo contrato: ahí no aplica. */
export function esDeContratoCerrado(c, p) {
  if (!p.choferId || p.choferId === c.choferId) return false;
  const H = (c.historialChoferes || []).filter(h => h && h.choferId === p.choferId);
  return H.some(h => h.hasta && h.saldoFinal) && !H.some(h => h.inicioContrato && h.inicioContrato === c.inicio);
}

/* ---------- Encontrar el tramo y el cargo ---------- */
const refTramo = (c, h, i) => h.id || (c.id + ':h' + i);
export const CONCEPTO_SALDO = 'Saldo de alquiler';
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
  const o = Object.assign({}, p, { tipo: p.imputadoACargo.tipoAntes || 'alquiler' });
  if (p.imputadoACargo.manual) { if (p.imputadoACargo.asignacionAntes) o.asignacionId = p.imputadoACargo.asignacionAntes; else delete o.asignacionId; }
  delete o.imputadoACargo;
  return o;
}
