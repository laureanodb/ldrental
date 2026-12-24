// Qué paga cada cobro: el contrato actual del auto o las "Cuotas / otras deudas" del chofer.
// Mismo archivo para la app (src/imputacion-cierre.js lo reexporta) y para las funciones de Supabase
// (portal, avisos, WhatsApp), así dan siempre lo mismo. Sin base ni pantalla: recibe los datos.
import { cuotasDeCargo, vencidoDeCargo, itemsAtrasoCargo } from './cuotas-deuda.js';

const suma = L => L.reduce((a, x) => a + x, 0);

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

/* ---------- Cobros del contrato actual ----------
   Los cobros de un chofer anterior, de un contrato que ya terminó, no pueden bajar la deuda del que tiene hoy
   el auto, aunque la fecha coincida con el inicio del contrato nuevo (es lo normal: el auto se entrega el mismo
   día). En cambio un traspaso sigue el mismo contrato (mismo inicio): ahí los cobros anteriores sí cuentan.
   Un tramo es de otro contrato si se cerró con su saldo final, o si terminó antes de que empezara el actual
   (o ese mismo día), y no tiene guardado el mismo inicio. Ante la duda (tramo abierto, superpuesto), cuenta. */
function deOtroContrato(c, h) {
  if (h.hasta && h.contratoCerrado) return true; // cerrado con cierre-contrato.js: el que sigue es otro contrato
  if (!h.hasta || h.inicioContrato === c.inicio) return false;
  return Boolean(h.saldoFinal) || h.hasta < c.inicio || (h.hasta === c.inicio && c.tipo === 'alquiler');
}
// Los pagos que entraron con el contrato ya cerrado vienen marcados (fueraDeContrato): nunca cuentan para el actual,
// aunque las fechas se superpongan o el auto lo tenga otra vez el mismo chofer con un contrato nuevo.
export function esDeContratoCerrado(c, p) {
  if (p.fueraDeContrato) return true;
  if (!p.choferId || p.choferId === c.choferId) return false;
  const H = (c.historialChoferes || []).filter(h => h && h.choferId === p.choferId);
  return H.length > 0 && H.every(h => deOtroContrato(c, h));
}
// Cobros de alquiler (o cuotas) que cuentan para el contrato actual del auto. `pagos`: los de toda la base.
export function pagosDelContrato(c, pagos) {
  const kind = c.tipo === 'alquiler' ? 'alquiler' : 'cuota';
  return (pagos || []).filter(p => p.carId === c.id && p.tipo === kind && p.fecha >= c.inicio && !esDeContratoCerrado(c, p));
}
