// Contratos que se cerraron sin anotar la deuda de alquiler (cierres viejos). Para "Revisar tramos" (administrador):
// calcula cuánto quedó debiendo con las tarifas y los cobros de ese contrato, y arma el cargo para anotarlo. Es la misma
// cuenta de siempre (deudaAlquiler) hecha sobre el tramo. Sin DOM ni base: no guarda nada ni corrige nada solo.
import { CONCEPTO_SALDO, deudaAlquiler } from '../supabase/functions/_shared/cierre-contrato.js';
import { tarifasContrato } from '../supabase/functions/_shared/tarifas.js';
import { cargoDelTramo, siguioPorTraspaso, tramosCerrados } from '../supabase/functions/_shared/imputacion-cierre.js';
import { tramoContiene } from './tramos.js';
import { fdate, money } from './utils.js';

const suma = L => L.reduce((a, x) => a + (+x.monto || 0), 0);

// Se cerró sin anotar: no hay saldo final, o quedó escrito que debía pero no se pasó y nadie lo eligió así.
function sinAnotar(c, t, driver) {
  if (t.financiado || siguioPorTraspaso(c, t.h) || cargoDelTramo(driver, c, t)) return false;
  const s = t.h.saldoFinal;
  return !s || (+s.alquiler > 0 && !s.alquilerPasadoAOtras && !s.alquilerNoPasado);
}
// Cobros de alquiler de ese contrato: los atados a su tramo y, si no están atados a ninguno, los de sus fechas.
function cobrosDelTramo(c, t, payments) {
  const refs = new Set((c.historialChoferes || []).map((h, i) => h && (h.id || c.id + ':h' + i)));
  return (payments || []).filter(p => p.carId === c.id && p.choferId === t.choferId && p.tipo === 'alquiler' && !p.imputadoACargo &&
    (p.asignacionId && refs.has(p.asignacionId) ? p.asignacionId === t.ref : tramoContiene(c, t.h, String(p.fecha || ''))));
}

/* La deuda de un tramo cerrado: { motivo } si no se puede calcular, o { semanas, debia, cobrado, ajustes, deuda, pagos,
   avisos }. Cuenta los miércoles vencidos hasta el día en que terminó, igual que un cierre hecho ese día. */
export function deudaDeTramo(c, t, { payments, driver }) {
  const h = t.h, falta = motivo => ({ motivo });
  if (!driver) return falta('el chofer ya no está cargado');
  if (!t.desde) return falta('falta la fecha de inicio');
  if (t.hasta < t.desde) return falta('la fecha de fin es anterior a la de inicio');
  if (h.revisar) return falta('las fechas del tramo están marcadas para revisar: corregilas primero');
  if (h.inicioContrato && (c.historialChoferes || []).some(o => o && o !== h && o.choferId !== h.choferId && o.inicioContrato === h.inicioContrato)) return falta('en ese contrato hubo un traspaso y la deuda es de más de un chofer');
  const base = { id: c.id, tipo: 'alquiler', choferId: t.choferId, inicio: t.desde, tarifas: h.tarifas || [], tarifasInicio: t.desde, historialChoferes: [] };
  const L = tarifasContrato(base);
  if (!L.length) return falta('faltan las tarifas del contrato');
  const pagos = cobrosDelTramo(c, t, payments);
  const contrato = Object.assign(base, {
    monto: L[L.length - 1].monto, ajustesDeuda: h.ajustesDeuda || [],
    corteDeuda: c.corteDeuda && c.corteDeuda.inicio === t.desde ? c.corteDeuda : null,
  });
  // Uno atado a este contrato cuenta aunque tenga fecha anterior al inicio, y aunque haya entrado después del cierre.
  const r = deudaAlquiler(contrato, pagos.map(p => ({ carId: c.id, choferId: t.choferId, tipo: 'alquiler', monto: p.monto, fecha: String(p.fecha || '') < t.desde ? t.desde : p.fecha })), t.hasta);
  const avisos = [], enFechas = x => x.fecha && t.desde <= x.fecha && x.fecha <= t.hasta;
  if (h.importada) avisos.push('El tramo viene de una planilla: fijate que estén cargados todos sus cobros.');
  if (L[0].desde > t.desde) avisos.push('No hay tarifa cargada antes del ' + fdate(L[0].desde) + ': para esas semanas se usó la primera.');
  const sueltos = (payments || []).filter(p => p.carId === c.id && !p.choferId && p.tipo === 'alquiler' && enFechas(p));
  if (sueltos.length) avisos.push('Hay cobros de esas fechas sin chofer por ' + money(suma(sueltos)) + ' que no están descontados.');
  const ajustes = h.ajustesDeuda ? [] : (c.ajustesDeuda || []).filter(enFechas);
  if (ajustes.length) avisos.push('En el auto hay descuentos de deuda de esas fechas por ' + money(suma(ajustes)) + ' que no están descontados acá.');
  if ((c.historialChoferes || []).some((o, i) => o && o.choferId !== t.choferId && (o.id || c.id + ':h' + i) !== t.ref && (o.desde || '9') <= t.hasta && (o.hasta || '9') >= t.desde && (o.desde || '') !== t.hasta && (o.hasta || '') !== t.desde)) avisos.push('Las fechas se superponen con las de otro chofer: revisalas antes.');
  const otros = (driver.cargosOtros || []).filter(x => x && x.concepto === CONCEPTO_SALDO && !x.asignacionId);
  if (otros.length) avisos.push('Ya tiene cargado a mano "' + CONCEPTO_SALDO + '" por ' + money(suma(otros)) + ': fijate que no sea esta misma deuda.');
  if (h.saldoFinal && Math.abs(+h.saldoFinal.alquiler - r.debt) >= 1) avisos.push('Al cerrar figuraba que debía ' + money(h.saldoFinal.alquiler) + '.');
  return { semanas: r.weeks, debia: r.due, cobrado: r.paid, ajustes: r.ajustes, deuda: r.debt, pagos, avisos };
}

// Los contratos del auto cerrados sin anotar deuda, con su cuenta. Los que dan cero no hay que anotarlos: no se listan.
export function cierresSinDeuda(c, { payments, drivers }) {
  return tramosCerrados(c).map(t => ({ t, driver: (drivers || []).find(d => d.id === t.choferId) })).filter(({ t, driver }) => sinAnotar(c, t, driver)).map(({ t, driver }) =>
    ({ ref: t.ref, tramo: t, choferId: t.choferId, driver, nombre: (driver && driver.nombre) || 'chofer sin nombre', desde: t.desde, hasta: t.hasta, cuenta: deudaDeTramo(c, t, { payments, driver }) }))
    .filter(x => x.cuenta.motivo || x.cuenta.deuda > 0);
}

/* Anota la deuda en el chofer: { driver, cargo, x }. Es un solo guardado (el auto no se toca). El cargo dice de qué
   tramo es y qué cobros ya están descontados, igual que en un cierre nuevo: los pagos que entren después lo bajan. */
export function anotarDeudaDeTramo(c, ref, { payments, drivers }, meta) {
  const x = cierresSinDeuda(c, { payments, drivers }).find(z => z.ref === ref);
  if (!x) throw new Error('ese contrato ya tiene la deuda anotada o no debe nada');
  if (x.cuenta.motivo) throw new Error('no se puede calcular la deuda: ' + x.cuenta.motivo);
  const cargo = {
    id: 'saldo-' + (x.tramo.id || c.id + ':' + x.hasta), fecha: x.hasta, monto: x.cuenta.deuda, concepto: CONCEPTO_SALDO,
    nota: 'Contrato cerrado de ' + (c.patente || 'el auto') + ' (' + fdate(x.desde) + ' – ' + fdate(x.hasta) + ')',
    carId: c.id, asignacionId: ref, pagosIncluidos: x.cuenta.pagos.map(p => p.id), anotadoDespues: meta,
  };
  return { cargo, x, driver: Object.assign({}, x.driver, { cargosOtros: (x.driver.cargosOtros || []).filter(z => z.id !== cargo.id).concat([cargo]) }) };
}
// Las anotadas así en este auto, para poder deshacerlas.
export const deudasAnotadas = (c, drivers) => (drivers || []).flatMap(d => (d.cargosOtros || []).filter(x => x && x.anotadoDespues && x.carId === c.id).map(cargo => ({ driver: d, cargo })));
export function deshacerDeudaAnotada(c, cargoId, { payments, drivers }) {
  const x = deudasAnotadas(c, drivers).find(z => z.cargo.id === cargoId);
  if (!x) throw new Error('esa deuda ya no está anotada');
  const imputados = (payments || []).filter(p => p.imputadoACargo && p.imputadoACargo.cargoId === cargoId);
  if (imputados.length) throw new Error('esa deuda ya tiene pagos imputados (' + money(suma(imputados)) + '): primero deshacé la imputación de cada uno');
  return { cargo: x.cargo, driver: Object.assign({}, x.driver, { cargosOtros: x.driver.cargosOtros.filter(z => z.id !== cargoId) }) };
}
