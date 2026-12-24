// Asignaciones: cada tramo de un chofer en un auto (desde, hasta, depósito, semana adelantada,
// tarifas y saldo final). Se guardan dentro del auto, en `historialChoferes`, que ya existía y ya
// usan las multas por fecha, los reportes y el backup: no hace falta una tabla nueva.
// Los tramos viejos (solo { choferId, desde, hasta }) se leen igual: lo que falta se completa al leer.
// El `choferId` del auto sigue siendo el de la asignación activa (portal, avisos, WhatsApp).
import { S } from './state.js';
import { iso, today, fdate } from './utils.js';
import { de } from './memo.js';
import { deudaPorTipo, rentabilidadAuto, saldoDeposito, semanaAdelantadaDisponible } from './calc.js';
import { tarifasContrato } from '../supabase/functions/_shared/tarifas.js';
import { armarSaldo, contratoVigente, deudaAlquiler, esAlquilerVigente, otrasSinEsteCierre, autoConCambioDeChofer as cambiarChofer } from '../supabase/functions/_shared/cierre-contrato.js';
import { desdeReal, diaAnterior } from './tramos.js';
import { depositoAFavorAlSalir, depositosSinAsignarDeChofer, montoAcordadoTramo } from './depositos-contrato.js';

const idTramo = (c, h, i) => h.id || (c.id + ':h' + i);

// Todos los tramos del auto, del más viejo al más nuevo. El activo trae sus tarifas en vivo.
export function asignacionesDeAuto(c) {
  if (!c) return [];
  const H = (c.historialChoferes || []).map((h, i) => ({ h, i })).filter(x => x.h && x.h.choferId);
  const out = H.map(({ h, i }) => {
    const activa = !h.hasta && h.choferId === c.choferId;
    return {
      id: idTramo(c, h, i), carId: c.id, patente: c.patente || '', choferId: h.choferId,
      desde: desdeReal(c, h), // inicio real del contrato, también en los cerrados (ver tramos.js)
      hasta: h.hasta || '', estado: h.hasta ? 'cerrada' : (activa ? 'activa' : 'cerrada'),
      deposito: +h.deposito || 0, depositoAcordado: montoAcordadoTramo(h), semanaAdelantada: +h.semanaAdelantada || 0,
      tarifas: activa ? (c.tipo === 'alquiler' ? tarifasContrato(c) : []) : (h.tarifas || []),
      saldoFinal: h.saldoFinal || null, notas: h.notas || '', importada: Boolean(h.importada),
    };
  });
  // Auto con chofer pero sin historial (autos viejos): un tramo activo desde el inicio del contrato.
  if (c.choferId && !out.some(a => a.estado === 'activa' && a.choferId === c.choferId)) {
    out.push({ id: c.id + ':actual', carId: c.id, patente: c.patente || '', choferId: c.choferId, desde: c.inicio || '', hasta: '', estado: 'activa', deposito: 0, depositoAcordado: 0, semanaAdelantada: 0, tarifas: c.tipo === 'alquiler' ? tarifasContrato(c) : [], saldoFinal: null, notas: '', importada: false });
  }
  return out.sort((a, b) => String(a.desde).localeCompare(String(b.desde)));
}
export const asignacionActiva = c => asignacionesDeAuto(c).find(a => a.estado === 'activa') || null;

// Autos que tuvo un chofer (todos los tramos, de todos los autos), del más nuevo al más viejo.
export function asignacionesDeChofer(driverId) {
  const out = [];
  S.cars.forEach(c => asignacionesDeAuto(c).forEach(a => { if (a.choferId === driverId) out.push(a); }));
  return out.sort((a, b) => String(b.desde).localeCompare(String(a.desde)));
}

// A qué asignación pertenece un cobro: la que tiene guardada o, para los cobros viejos,
// la del mismo chofer en ese auto que estaba vigente en la fecha del cobro.
export function asignacionDePago(p) {
  const c = p && de('cars', 'id', p.carId)[0];
  if (!c) return null;
  const L = asignacionesDeAuto(c);
  if (p.asignacionId) { const a = L.find(x => x.id === p.asignacionId); if (a) return a; }
  const f = String(p.fecha || '');
  const delChofer = L.filter(a => !p.choferId || a.choferId === p.choferId);
  return delChofer.find(a => a.desde <= f && (!a.hasta || f <= a.hasta)) || delChofer[delChofer.length - 1] || null;
}
export const pagosDeAsignacion = a => (a ? de('payments', 'carId', a.carId).filter(p => p.carId === a.carId && (asignacionDePago(p) || {}).id === a.id) : []);

// Id de la asignación activa, para guardarlo en los cobros nuevos (solo si el tramo tiene id propio).
export function idAsignacionActiva(c) {
  const h = c && (c.historialChoferes || []).find(x => !x.hasta && x.choferId === c.choferId && x.id);
  return h ? h.id : '';
}

// Saldo final del chofer que deja el auto: lo que debe (alquiler por tramos, multas, adelantos,
// seguro y otras deudas) y lo que hay a su favor (depósito y semana adelantada sin usar).
export function saldoFinalSalida(c) {
  if (!c || !c.choferId) return null;
  const hoy = iso(today()), t = deudaPorTipo(c.choferId), alq = esAlquilerVigente(c);
  const sinAsignar = alq ? depositosSinAsignarDeChofer(c.choferId) : [];
  return armarSaldo({
    fecha: hoy, alquiler: alq ? deudaAlquiler(contratoVigente(c), de('payments', 'carId', c.id), hoy).debt : 0,
    multas: t.multas, adelantos: t.adelantos, seguro: t.seguro,
    otras: otrasSinEsteCierre(c, de('drivers', 'id', c.choferId)[0], de('payments', 'choferId', c.choferId), hoy),
    deposito: depositoAFavorAlSalir(c.choferId, alq ? asignacionActiva(c) : null), semanaAdelantada: semanaAdelantadaDisponible(c.choferId),
    avisoDeposito: [saldoDeposito(c.choferId) < 0 ? 'el depósito quedó en negativo: revisalo en la ficha del chofer' : '', sinAsignar.length ? 'hay depósitos sin asignar' : ''].filter(Boolean).join(' · '),
  });
}

// Cierra la asignación activa y abre la del chofer nuevo (devuelve el auto con los cambios; no guarda).
export const autoConCambioDeChofer = (c, o) => cambiarChofer(c, Object.assign({ hoy: iso(today()) }, o));

/* ---------- Tramos viejos sin cerrar ----------
   El historial viejo (cambios de chofer hechos desde la ficha antes de las asignaciones) puede dejar
   abierto el tramo de otro chofer. Se cierra el día anterior al inicio del tramo actual; si eso daría
   un tramo al revés (empieza después del inicio actual), queda marcado para revisar. Nunca se borra. */
export { diaAnterior };
export function tramosViejosAbiertos(c) {
  return (c.historialChoferes || []).filter(h => h && h.choferId && !h.hasta && h.choferId !== c.choferId && !h.revisar && !h.revisado);
}
export function cerrarTramosViejos(H, choferActual, inicioActual) {
  const cambios = [];
  const out = (H || []).map(h => {
    if (!h || !h.choferId || h.hasta || h.choferId === choferActual || h.revisar || h.revisado) return h;
    const hasta = inicioActual ? diaAnterior(inicioActual) : '';
    const origen = h.origen || (h.id ? '' : 'historial-viejo');
    if (hasta && (!h.desde || h.desde <= hasta)) {
      cambios.push({ choferId: h.choferId, desde: h.desde || '', hasta, revisar: false });
      return Object.assign({}, h, { hasta, estado: 'cerrada', cerradoAuto: true }, origen ? { origen } : {});
    }
    cambios.push({ choferId: h.choferId, desde: h.desde || '', hasta: null, revisar: true, motivo: 'empieza después del inicio del contrato actual' + (inicioActual ? ' (' + fdate(inicioActual) + ')' : '') });
    return Object.assign({}, h, { revisar: true, estado: 'cerrada' }, origen ? { origen } : {});
  });
  return { H: out, cambios };
}

/* ---------- Migración: preparar las asignaciones actuales ----------
   Para cada auto alquilado con chofer: deja una asignación activa con su propio id (para atar los
   cobros) y la tarifa actual como primera tarifa del contrato. Si quedó abierto un tramo viejo de
   otro chofer, se muestra y se cierra (o queda para revisar). La deuda no cambia. */
export function planPrepararAsignaciones(cars) {
  return (cars || S.cars).filter(c => !c.vendido && c.tipo === 'alquiler' && c.choferId && c.inicio && +c.monto > 0).map(c => {
    const act = (c.historialChoferes || []).find(h => !h.hasta && h.choferId === c.choferId);
    const faltaTramo = !act || !act.id;
    const faltaTarifa = !(c.tarifasInicio === c.inicio && (c.tarifas || []).length);
    const viejos = cerrarTramosViejos(c.historialChoferes, c.choferId, c.inicio).cambios;
    return faltaTramo || faltaTarifa || viejos.length ? { c, faltaTramo, faltaTarifa, viejos } : null;
  }).filter(Boolean);
}
export function autoPreparado(c, nuevoId) {
  let H = cerrarTramosViejos(c.historialChoferes, c.choferId, c.inicio).H.slice();
  const i = H.findIndex(h => !h.hasta && h.choferId === c.choferId);
  if (i < 0) H = H.concat([{ id: nuevoId, choferId: c.choferId, desde: c.inicio, hasta: null, estado: 'activa' }]);
  else if (!H[i].id) H[i] = Object.assign({}, H[i], { id: nuevoId, estado: 'activa' });
  const conTarifa = c.tarifasInicio === c.inicio && (c.tarifas || []).length ? {} : { tarifas: [{ desde: c.inicio, monto: +c.monto }], tarifasInicio: c.inicio };
  return Object.assign({}, c, { historialChoferes: H }, conTarifa);
}

/* ---------- Lo cobrado por chofer en un auto ----------
   Cada cobro va a su asignación (asignacionDePago: primero la guardada, si no la del mismo chofer
   vigente en la fecha). Nunca por fecha sola ni dos veces. Los gastos van al tramo de esa fecha. */
export function desgloseCobradoPorChofer(c) {
  if (!c || !(c.historialChoferes || []).some(h => h && h.choferId)) return [];
  const L = asignacionesDeAuto(c);
  const por = {};
  const fila = id => por[id] || (por[id] = { choferId: id, cobrado: 0, gastos: 0, usd: 0, neto: 0 }); // `cobrado` en pesos, `usd` las cuotas
  const contiene = (a, f) => a.desde <= f && (!a.hasta || f <= a.hasta);
  // Los mismos movimientos que la rentabilidad del auto, cada uno en su chofer.
  // `netoUSD` va solo si todo lo de ese chofer tiene la cotización de su día.
  const R = rentabilidadAuto(c), M = R.movimientos, enUSD = {};
  const sumarUSD = (ch, usd) => { enUSD[ch] = usd == null || enUSD[ch] === null ? null : (enUSD[ch] || 0) + usd; };
  M.filter(x => x.clase !== 'gasto').forEach(x => {
    const p = x.pago, a = p && asignacionDePago(p);
    const ch = p && p.asignacionId && a && a.id === p.asignacionId ? a.choferId : (x.choferId || (a && contiene(a, x.fecha) ? a.choferId : ''));
    if (ch) { fila(ch)[x.clase === 'usd' ? 'usd' : 'cobrado'] += x.monto; sumarUSD(ch, x.usd); }
  });
  // Gastos: la multa cobrada a un chofer va con él; el resto, al tramo de su fecha (el activo primero, después los cerrados).
  const orden = L.slice().sort((x, y) => (x.estado === 'activa' ? 0 : x.hasta ? 1 : 2) - (y.estado === 'activa' ? 0 : y.hasta ? 1 : 2));
  M.filter(x => x.clase === 'gasto').forEach(x => {
    const ch = x.choferId || (orden.find(a => contiene(a, x.fecha)) || {}).choferId;
    if (ch) { fila(ch).gastos += x.monto; sumarUSD(ch, x.usd == null ? null : -x.usd); }
  });
  // Quien lo tiene (o tuvo) financiado no tiene neto: sus cobros se siguen en Kuotta y no se restan pesos a dólares.
  const deCuotas = new Set((c.historialChoferes || []).filter(h => h && h.tipoContrato === 'financiado').map(h => h.choferId).concat(c.tipo === 'financiado' || c.tipoPrevioTaller === 'financiado' ? [c.choferId] : []));
  return Object.values(por).map(({ usd, ...x }) => Object.assign(x, { neto: usd || deCuotas.has(x.choferId) ? null : x.cobrado - x.gastos }, usd ? { cobradoUSD: usd } : enUSD[x.choferId] != null && !deCuotas.has(x.choferId) ? { netoUSD: Math.round(enUSD[x.choferId] * 100) / 100 } : {}))
    .sort((a, b) => b.cobrado - a.cobrado || (b.cobradoUSD || 0) - (a.cobradoUSD || 0));
}
