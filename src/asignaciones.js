// Asignaciones: cada tramo de un chofer en un auto (desde, hasta, depósito, semana adelantada,
// tarifas y saldo final). Se guardan dentro del auto, en `historialChoferes`, que ya existía y ya
// usan las multas por fecha, los reportes y el backup: no hace falta una tabla nueva.
// Los tramos viejos (solo { choferId, desde, hasta }) se leen igual: lo que falta se completa al leer.
// El `choferId` del auto sigue siendo el de la asignación activa (portal, avisos, WhatsApp).
import { S } from './state.js';
import { iso, today } from './utils.js';
import { de } from './memo.js';
import { calc, deudaPorTipo, saldoDeposito, semanaAdelantadaDisponible } from './calc.js';
import { tarifasContrato } from '../supabase/functions/_shared/tarifas.js';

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
      tarifas: activa ? (c.tipo === 'alquiler' ? tarifasContrato(c) : []) : (h.tarifas || []),
      saldoFinal: h.saldoFinal || null, notas: h.notas || '', importada: Boolean(h.importada),
    };
  });
  // Auto con chofer pero sin historial (autos viejos): un tramo activo desde el inicio del contrato.
  if (c.choferId && !out.some(a => a.estado === 'activa' && a.choferId === c.choferId)) {
    out.push({ id: c.id + ':actual', carId: c.id, patente: c.patente || '', choferId: c.choferId, desde: c.inicio || '', hasta: '', estado: 'activa', deposito: 0, semanaAdelantada: 0, tarifas: c.tipo === 'alquiler' ? tarifasContrato(c) : [], saldoFinal: null, notas: '', importada: false });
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
  const t = deudaPorTipo(c.choferId);
  const alquilerAuto = c.tipo === 'alquiler' ? calc(c).debt : 0;
  const deposito = Math.max(0, saldoDeposito(c.choferId));
  const semanaAdelantada = Math.max(0, semanaAdelantadaDisponible(c.choferId));
  const debe = alquilerAuto + (t.multas || 0) + (t.adelantos || 0) + (t.seguro || 0) + (t.otras || 0);
  const aFavor = deposito + semanaAdelantada;
  return {
    fecha: iso(today()), alquiler: alquilerAuto, multas: t.multas || 0, adelantos: t.adelantos || 0, seguro: t.seguro || 0, otras: t.otras || 0,
    deposito, semanaAdelantada, debe, aFavor,
    // Positivo: el chofer todavía debe eso después de descontar depósito y adelanto. Negativo: hay que devolverle.
    neto: debe - aFavor,
  };
}

// Cierra la asignación activa y abre la del chofer nuevo (devuelve el auto con los cambios; no guarda).
// `saldo` es la foto del saldo final que se mostró al confirmar.
export function autoConCambioDeChofer(c, { nuevoId, fechaFin, fechaInicio, tarifa, deposito, semanaAdelantada, notas, saldo, idTramoNuevo }) {
  const fin = fechaFin || iso(today()), ini = fechaInicio || fin;
  const tarifasCerradas = c.tipo === 'alquiler' ? tarifasContrato(c) : [];
  let cerrada = false;
  let H = (c.historialChoferes || []).map(h => {
    if (cerrada || h.hasta || h.choferId !== c.choferId) return h;
    cerrada = true;
    return Object.assign({}, h, { hasta: fin, estado: 'cerrada', tarifas: tarifasCerradas, inicioContrato: c.inicio || '', saldoFinal: saldo || null, ajustesDeuda: (c.ajustesDeuda || []).length ? c.ajustesDeuda : undefined });
  });
  if (!cerrada && c.choferId) H = H.concat([{ id: c.id + ':' + (c.inicio || 'x'), choferId: c.choferId, desde: c.inicio || fin, hasta: fin, estado: 'cerrada', tarifas: tarifasCerradas, inicioContrato: c.inicio || '', saldoFinal: saldo || null }]);
  if (nuevoId) H = H.concat([Object.assign({ id: idTramoNuevo, choferId: nuevoId, desde: ini, hasta: null, estado: 'activa' }, +deposito ? { deposito: +deposito } : {}, +semanaAdelantada ? { semanaAdelantada: +semanaAdelantada } : {}, notas ? { notas } : {})]);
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

/* ---------- Migración: preparar las asignaciones actuales ----------
   Para cada auto alquilado con chofer: deja una asignación activa con su propio id (para atar los
   cobros) y la tarifa actual como primera tarifa del contrato. La deuda no cambia: con una sola
   tarifa se calcula igual que antes. Devuelve la lista para la vista previa. */
export function planPrepararAsignaciones(cars) {
  return (cars || S.cars).filter(c => !c.vendido && c.tipo === 'alquiler' && c.choferId && c.inicio && +c.monto > 0).map(c => {
    const act = (c.historialChoferes || []).find(h => !h.hasta && h.choferId === c.choferId);
    const faltaTramo = !act || !act.id;
    const faltaTarifa = !(c.tarifasInicio === c.inicio && (c.tarifas || []).length);
    return faltaTramo || faltaTarifa ? { c, faltaTramo, faltaTarifa } : null;
  }).filter(Boolean);
}
export function autoPreparado(c, nuevoId) {
  let H = (c.historialChoferes || []).slice();
  const i = H.findIndex(h => !h.hasta && h.choferId === c.choferId);
  if (i < 0) H = H.concat([{ id: nuevoId, choferId: c.choferId, desde: c.inicio, hasta: null, estado: 'activa' }]);
  else if (!H[i].id) H[i] = Object.assign({}, H[i], { id: nuevoId, estado: 'activa' });
  const conTarifa = c.tarifasInicio === c.inicio && (c.tarifas || []).length ? {} : { tarifas: [{ desde: c.inicio, monto: +c.monto }], tarifasInicio: c.inicio };
  return Object.assign({}, c, { historialChoferes: H }, conTarifa);
}
