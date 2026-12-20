// Asignaciones: cada tramo de un chofer en un auto (desde, hasta, depósito, semana adelantada,
// tarifas y saldo final). Se guardan dentro del auto, en `historialChoferes`, que ya existía y ya
// usan las multas por fecha, los reportes y el backup: no hace falta una tabla nueva.
// Los tramos viejos (solo { choferId, desde, hasta }) se leen igual: lo que falta se completa al leer.
// El `choferId` del auto sigue siendo el de la asignación activa (portal, avisos, WhatsApp).
import { S } from './state.js';
import { iso, today, parse } from './utils.js';
import { de } from './memo.js';
import { calc, deudaPorTipo, saldoDeposito, semanaAdelantadaDisponible } from './calc.js';
import { tarifasContrato } from '../supabase/functions/_shared/tarifas.js';
import { estadoDepositoTramo } from './depositos-contrato.js';

const idTramo = (c, h, i) => h.id || (c.id + ':h' + i);

// Todos los tramos del auto, del más viejo al más nuevo. El activo trae sus tarifas en vivo.
export function asignacionesDeAuto(c) {
  if (!c) return [];
  const H = (c.historialChoferes || []).map((h, i) => ({ h, i })).filter(x => x.h && x.h.choferId);
  const out = H.map(({ h, i }) => {
    const activa = !h.hasta && h.choferId === c.choferId;
    return {
      id: idTramo(c, h, i), carId: c.id, patente: c.patente || '', choferId: h.choferId,
      desde: activa && c.inicio && c.tipo === 'alquiler' && c.inicio < (h.desde || '9999') ? c.inicio : (h.desde || ''),
      hasta: h.hasta || '', estado: h.hasta ? 'cerrada' : (activa ? 'activa' : 'cerrada'),
      deposito: +h.deposito || 0, semanaAdelantada: +h.semanaAdelantada || 0,
      // Depósito acordado del contrato; los tramos importados antes solo tenían `deposito` (dato del tramo).
      depositoAcordado: +h.depositoAcordado || +h.deposito || 0, idPropio: Boolean(h.id),
      tarifas: activa ? (c.tipo === 'alquiler' ? tarifasContrato(c) : []) : (h.tarifas || []),
      saldoFinal: h.saldoFinal || null, notas: h.notas || '', importada: Boolean(h.importada),
    };
  });
  // Auto con chofer pero sin historial (autos viejos): un tramo activo desde el inicio del contrato.
  if (c.choferId && !out.some(a => a.estado === 'activa' && a.choferId === c.choferId)) {
    out.push({ id: c.id + ':actual', carId: c.id, patente: c.patente || '', choferId: c.choferId, desde: c.inicio || '', hasta: '', estado: 'activa', deposito: 0, depositoAcordado: 0, idPropio: false, semanaAdelantada: 0, tarifas: c.tipo === 'alquiler' ? tarifasContrato(c) : [], saldoFinal: null, notas: '', importada: false });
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
// Depósito: el del contrato (tramo) si todos los movimientos del chofer están asignados; si hay
// alguno sin asignar, el saldo total del chofer como antes, con un aviso.
export function saldoFinalSalida(c) {
  if (!c || !c.choferId) return null;
  const t = deudaPorTipo(c.choferId);
  const alquilerAuto = c.tipo === 'alquiler' ? calc(c).debt : 0;
  const dep = c.tipo === 'alquiler' ? estadoDepositoTramo(asignacionActiva(c)) : null;
  const avisoDeposito = dep && dep.sinAsignar.length ? 'hay depósitos sin asignar' : '';
  const deposito = Math.max(0, dep && !avisoDeposito ? dep.pagado : saldoDeposito(c.choferId));
  const semanaAdelantada = Math.max(0, semanaAdelantadaDisponible(c.choferId));
  const debe = alquilerAuto + (t.multas || 0) + (t.adelantos || 0) + (t.seguro || 0) + (t.otras || 0);
  const aFavor = deposito + semanaAdelantada;
  return {
    fecha: iso(today()), alquiler: alquilerAuto, multas: t.multas || 0, adelantos: t.adelantos || 0, seguro: t.seguro || 0, otras: t.otras || 0,
    deposito, semanaAdelantada, debe, aFavor, depositoDelContrato: Boolean(dep && !avisoDeposito), avisoDeposito,
    // Positivo: el chofer todavía debe eso después de descontar depósito y adelanto. Negativo: hay que devolverle.
    neto: debe - aFavor,
  };
}

// Cierra la asignación activa y abre la del chofer nuevo (devuelve el auto con los cambios; no guarda).
// `saldo` es la foto del saldo final que se mostró al confirmar.
// `depositoAcordado` es el monto pactado del contrato nuevo (no es un cobro): lo cobrado va aparte a `depositos`.
export function autoConCambioDeChofer(c, { nuevoId, fechaFin, fechaInicio, tarifa, depositoAcordado, semanaAdelantada, notas, saldo, idTramoNuevo }) {
  const fin = fechaFin || iso(today()), ini = fechaInicio || fin;
  const tarifasCerradas = c.tipo === 'alquiler' ? tarifasContrato(c) : [];
  let cerrada = false;
  let H = (c.historialChoferes || []).map(h => {
    if (cerrada || h.hasta || h.choferId !== c.choferId) return h;
    cerrada = true;
    return Object.assign({}, h, { hasta: fin, estado: 'cerrada', tarifas: tarifasCerradas, inicioContrato: c.inicio || '', saldoFinal: saldo || null, ajustesDeuda: (c.ajustesDeuda || []).length ? c.ajustesDeuda : undefined });
  });
  if (!cerrada && c.choferId) H = H.concat([{ id: c.id + ':' + (c.inicio || 'x'), choferId: c.choferId, desde: c.inicio || fin, hasta: fin, estado: 'cerrada', tarifas: tarifasCerradas, inicioContrato: c.inicio || '', saldoFinal: saldo || null }]);
  if (nuevoId) H = H.concat([Object.assign({ id: idTramoNuevo, choferId: nuevoId, desde: ini, hasta: null, estado: 'activa' }, +depositoAcordado ? { depositoAcordado: +depositoAcordado } : {}, +semanaAdelantada ? { semanaAdelantada: +semanaAdelantada } : {}, notas ? { notas } : {})]);
  return Object.assign({}, c, {
    historialChoferes: H,
    choferId: nuevoId || '',
    tipo: nuevoId ? 'alquiler' : 'disponible',
    inicio: nuevoId ? ini : '',
    monto: nuevoId ? +tarifa : 0,
    tarifas: nuevoId ? [{ desde: ini, monto: +tarifa }] : [],
    tarifasInicio: nuevoId ? ini : '',
    valorSemanal: +tarifa || +c.valorSemanal || +c.monto || 0,
    // Lo del contrato anterior queda en su tramo: el chofer nuevo arranca sin deuda inicial ni ajustes.
    deudaInicial: 0, deudaInicialNota: '', ajustesDeuda: [], corteDeuda: null,
    disponibleDesde: nuevoId ? '' : fin,
  });
}

/* ---------- Tramos viejos sin cerrar ----------
   El historial viejo (cambios de chofer hechos desde la ficha antes de las asignaciones) puede dejar
   abierto el tramo de otro chofer. Se cierra el día anterior al inicio del tramo actual; si eso daría
   un tramo al revés (empieza después del inicio actual), queda marcado para revisar. Nunca se borra. */
export const diaAnterior = f => { const d = parse(f); d.setDate(d.getDate() - 1); return iso(d); };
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
    cambios.push({ choferId: h.choferId, desde: h.desde || '', hasta: null, revisar: true, motivo: 'empieza después del inicio del contrato actual' + (inicioActual ? ' (' + inicioActual + ')' : '') });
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
  const fila = id => por[id] || (por[id] = { choferId: id, cobrado: 0, gastos: 0 });
  const contiene = (a, f) => a.desde <= f && (!a.hasta || f <= a.hasta);
  de('payments', 'carId', c.id).filter(p => p.carId === c.id).forEach(p => {
    const a = asignacionDePago(p);
    const ch = p.asignacionId && a && a.id === p.asignacionId ? a.choferId : (p.choferId || (a && contiene(a, String(p.fecha || '')) ? a.choferId : ''));
    if (ch) fila(ch).cobrado += +p.monto || 0;
  });
  // Gastos: al tramo vigente en la fecha (el activo primero, después los cerrados con fin).
  const orden = L.slice().sort((x, y) => (x.estado === 'activa' ? 0 : x.hasta ? 1 : 2) - (y.estado === 'activa' ? 0 : y.hasta ? 1 : 2));
  const gastoA = (f, monto) => { const a = orden.find(x => contiene(x, String(f || ''))); if (a) fila(a.choferId).gastos += +monto || 0; };
  de('gastos', 'carId', c.id).filter(g => g.carId === c.id).forEach(g => gastoA(g.fecha, g.costo));
  de('mantenimientos', 'carId', c.id).filter(m => m.carId === c.id).forEach(m => gastoA(m.fecha, m.costo));
  return Object.values(por).map(x => Object.assign(x, { neta: x.cobrado - x.gastos })).sort((a, b) => b.cobrado - a.cobrado);
}
