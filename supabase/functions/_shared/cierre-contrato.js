// Cierre de un contrato de alquiler: la única cuenta y la única forma de hacerlo. La usan la app ("Cerrar y
// asignar otro", ficha del auto, asignar o quitar chofer, inactivo, liquidación final, venta) y el bot de WhatsApp.
//
// Cerrar es: 1) el tramo termina con su inicio real, sus tarifas y su saldo final; 2) el alquiler adeudado pasa a
// "Cuotas / otras deudas" del chofer que se va, una sola vez; 3) el auto queda limpio para el próximo.
// El traspaso (sigue el mismo contrato) y el reemplazo temporal que termina NO son cierres: no pasan por acá.
//
// Todo es puro: no guarda nada. El que guarda escribe PRIMERO el chofer (con el cargo) y DESPUÉS el auto. Si se corta
// en el medio, repetirlo no duplica nada: el cargo lleva un id fijo por contrato y se reemplaza a sí mismo.
import { vencimientosAlquiler, esperadoAlquiler } from './tarifas.js';
import { pagosDelContrato, pendienteOtras } from './cobros-contrato.js';
import { camposAlCerrar, tarifasAlCerrar, diaAnterior } from './tramos.js';

export const CONCEPTO_SALDO = 'Saldo de alquiler';
const suma = (L, f) => L.reduce((a, x) => a + (+f(x) || 0), 0);
const dmy = f => (/^\d{4}-\d{2}-\d{2}$/.test(String(f || '')) ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : 'sin fecha');

/* ---------- Deuda de alquiler ---------- */
// Lo que se debe de alquiler en el contrato actual: semanas vencidas + deuda inicial − cobros − ajustes, desde la
// fecha de corte si la deuda se puso en cero. `pagos`: los de toda la base (o los del auto).
export function deudaAlquiler(c, pagos, hoy) {
  if (!c || c.tipo !== 'alquiler' || !c.inicio || !c.monto || c.inicio > hoy) return { weeks: 0, due: 0, paid: 0, ajustes: 0, debt: 0 };
  // El corte vale mientras el contrato sea el mismo (mismo inicio).
  const corte = c.corteDeuda && c.corteDeuda.inicio === c.inicio && c.corteDeuda.fecha ? c.corteDeuda : null;
  const cuenta = x => !corte || String(x.fecha || '') >= corte.fecha;
  const paid = suma(pagosDelContrato(c, pagos).filter(cuenta), p => p.monto);
  const ajustes = suma((c.ajustesDeuda || []).filter(cuenta), x => x.monto);
  const inicial = Math.max(0, +c.deudaInicial || 0);
  const total = esperadoAlquiler(c, hoy) + inicial;
  const due = corte ? Math.max(0, total - esperadoAlquiler(c, corte.fecha) - inicial) : total;
  return { weeks: vencimientosAlquiler(c, hoy).length, due, paid, ajustes, debt: Math.max(0, due - paid - ajustes), corte };
}

// Un auto en el taller sigue con su contrato (al salir del taller vuelve a contar): para cerrarlo se mira el contrato.
export const contratoVigente = c => (c && c.tipo === 'taller' && c.choferId && c.tipoPrevioTaller === 'alquiler' ? Object.assign({}, c, { tipo: 'alquiler' }) : c);
// ¿Hay un contrato de alquiler para cerrar? (los financiados no pasan cuotas a otras deudas)
export const esAlquilerVigente = c => Boolean(c && c.choferId && contratoVigente(c).tipo === 'alquiler');

/* ---------- Saldo final ---------- */
// Multas que el chofer todavía debe: las ya sumadas a otra deuda o descontadas del depósito no se cuentan de nuevo.
export const esMultaConDeuda = m => (m.estado === 'pendiente' || m.estado === 'vencida') && !m.descontada && !m.descontadaDeposito;
// Neto positivo: el chofer todavía debe eso después de descontar depósito y adelanto. Negativo: hay que devolverle.
export function armarSaldo({ fecha, alquiler = 0, multas = 0, adelantos = 0, seguro = 0, otras = 0, deposito = 0, semanaAdelantada = 0, avisoDeposito = '' }) {
  const debe = alquiler + multas + adelantos + seguro + otras, aFavor = deposito + semanaAdelantada;
  return { fecha, alquiler, multas, adelantos, seguro, otras, deposito, semanaAdelantada, debe, aFavor, avisoDeposito, neto: debe - aFavor };
}
// "Otras deudas" sin el cargo de este mismo cierre, por si quedó anotado en un intento que se cortó.
export const otrasSinEsteCierre = (c, driver, pagosDelChofer, hoy) => pendienteOtras(((driver && driver.cargosOtros) || []).filter(x => x.id !== idCargoCierre(c)), pagosDelChofer, hoy);

/* ---------- El tramo que se cierra ---------- */
const abiertoDe = c => (c.historialChoferes || []).findIndex(h => h && !h.hasta && h.choferId === c.choferId);
// Id del tramo abierto: el propio, el de su posición (historial viejo) o el que se le pone al cerrarlo si no había tramo.
export function refTramoAbierto(c) {
  const i = abiertoDe(c);
  return i < 0 ? c.id + ':' + (c.inicio || 'x') : c.historialChoferes[i].id || c.id + ':h' + i;
}
export const idCargoCierre = c => 'saldo-' + refTramoAbierto(c);

// El contrato nuevo no puede empezar el mismo día (o antes) que el que se cierra si ya hay semanas vencidas:
// esas semanas se le cobrarían a los dos.
export function errorInicioNuevo(c, inicio, hoy) {
  if (!esAlquilerVigente(c) || !inicio || inicio > (c.inicio || '') || !vencimientosAlquiler(contratoVigente(c), hoy).length) return '';
  return 'La fecha de inicio es la del contrato que se cierra (' + dmy(c.inicio) + ') o anterior: esas semanas se le cobrarían a los dos choferes. Poné desde qué día tiene el auto el chofer nuevo. Si sigue el mismo contrato, usá Traspaso.';
}

/* ---------- Cerrar ---------- */
// Lo que un contrato nuevo no puede heredar del anterior (los ajustes quedan guardados en el tramo que se cerró).
export const sinContratoAnterior = () => ({ deudaInicial: 0, deudaInicialNota: '', ajustesDeuda: [], corteDeuda: null, tarifas: [], tarifasInicio: '' });
// Último día del contrato que se cierra: el indicado, o el día antes de que empiece el nuevo, u hoy.
// Si así quedara al revés (termina antes de empezar), se cierra hoy y se marca para revisar.
function finDeTramo(desde, { hoy, fin, inicioNuevo }) {
  if (fin) return { hasta: fin };
  const hasta = inicioNuevo && inicioNuevo <= hoy ? diaAnterior(inicioNuevo) : hoy;
  return desde && hasta < desde ? { hasta: hoy, revisar: true } : { hasta };
}
// Cierra el tramo y devuelve el auto sin chofer y sin nada del contrato anterior.
function autoCerrado(c, op) {
  const v = contratoVigente(c), alq = v.tipo === 'alquiler', saldo = op.saldo;
  const deAlquiler = alq ? { contratoCerrado: true } : {}; // sus cobros no cuentan para el contrato que sigue
  let H = c.historialChoferes || [];
  if (c.choferId) {
    const i = abiertoDe(c);
    H = H.map((h, k) => {
      if (!h || h.hasta || h.choferId !== c.choferId) return h;
      const campos = camposAlCerrar(v, h);
      return Object.assign({}, h, campos, finDeTramo(campos.desde, op), { estado: 'cerrada' }, deAlquiler,
        k === i && saldo ? { saldoFinal: saldo } : {}, k === i && (c.ajustesDeuda || []).length ? { ajustesDeuda: c.ajustesDeuda } : {});
    });
    if (i < 0) {
      const f = finDeTramo(c.inicio, op);
      H = H.concat([Object.assign({ id: refTramoAbierto(c), choferId: c.choferId, desde: c.inicio || f.hasta }, f, { estado: 'cerrada', tarifas: alq ? tarifasAlCerrar(v) : [], inicioContrato: c.inicio || '' }, v.tipo === 'financiado' ? { tipoContrato: 'financiado' } : {}, deAlquiler, saldo ? { saldoFinal: saldo } : {})]);
    }
  }
  return Object.assign({}, c, sinContratoAnterior(), {
    historialChoferes: H, choferId: '', tipo: 'disponible',
    valorSemanal: (alq && +c.monto) || +c.valorSemanal || 0,
    disponibleDesde: finDeTramo(c.inicio, op).hasta,
  }, alq ? { inicio: '', monto: 0 } : {}, c.tipoPrevioTaller ? { tipoPrevioTaller: '' } : {}, c.esReemplazoTemporalDe ? { esReemplazoTemporalDe: '' } : {},
  c.reemplazoTemporalActivo ? { reemplazoTemporalActivo: false, reemplazoTemporalCarId: '', reemplazoTemporalChoferId: '', reemplazoTemporalDesde: '' } : {});
}

// Cierra el contrato y, si hay `nuevoId`, abre el del chofer nuevo ("Cerrar y asignar otro").
// `saldo`: el saldo final que se mostró al confirmar.
export function autoConCambioDeChofer(c, { nuevoId, fechaFin, fechaInicio, tarifa, deposito, depositoAcordado, semanaAdelantada, notas, saldo, idTramoNuevo, hoy }) {
  const fin = fechaFin || hoy, ini = fechaInicio || fin;
  const libre = autoCerrado(c, { hoy, fin, saldo });
  return nuevoId ? abrirContratoAlquiler(libre, { nuevoId, inicio: ini, tarifa, depositoAcordado: depositoAcordado != null ? depositoAcordado : deposito, semanaAdelantada, notas, idTramo: idTramoNuevo })
    : Object.assign(libre, +tarifa ? { valorSemanal: +tarifa } : {});
}
// Abre un contrato de alquiler en un auto libre, con su tramo y su primera tarifa.
export function abrirContratoAlquiler(libre, { nuevoId, inicio, tarifa, depositoAcordado, semanaAdelantada, notas, idTramo }) {
  const acordado = +depositoAcordado || 0;
  return Object.assign({}, libre, sinContratoAnterior(), {
    historialChoferes: abrirTramo(libre, Object.assign({ id: idTramo, choferId: nuevoId, desde: inicio }, acordado ? { deposito: acordado, depositoAcordado: acordado } : {}, +semanaAdelantada ? { semanaAdelantada: +semanaAdelantada } : {}, notas ? { notas } : {})),
    choferId: nuevoId, tipo: 'alquiler', inicio, monto: +tarifa, tarifas: [{ desde: inicio, monto: +tarifa }], tarifasInicio: inicio,
    valorSemanal: +tarifa || +libre.valorSemanal || 0, disponibleDesde: '',
  });
}

/* Todo lo que hay que guardar para cerrar el contrato de `c`. Devuelve { auto, driver, saldo, cargo }:
   - `driver`: el chofer que se va, con el cargo (o null si no hay que tocarlo). Se guarda primero.
   - `auto`: cerrado y limpio. Quien abre otro contrato le suma los campos nuevos y el tramo (abrirTramo).
   `saldo`: el saldo final (armarSaldo) con el alquiler que se debe. `pasar: false`: no pasa el alquiler a otras
   deudas y queda anotado quién lo eligió. `pagos`: los de toda la base (o los del auto). */
export function cerrarContrato(c, { driver, pagos, saldo, hoy, fin, inicioNuevo, pasar = true, usuario = '' }) {
  const op = { hoy, fin, inicioNuevo };
  if (!esAlquilerVigente(c)) return { auto: autoCerrado(c, op), driver: null, saldo: null, cargo: null };
  const s = Object.assign({}, saldo), id = idCargoCierre(c), previos = (driver && driver.cargosOtros) || [];
  let cargo = null;
  if (s.alquiler > 0 && pasar && driver) {
    // El cargo guarda de qué tramo es y qué cobros ya estaban descontados: así un pago que entre después se
    // puede imputar a este saldo, y uno de antes no se descuenta dos veces.
    cargo = {
      id, fecha: finDeTramo(c.inicio, op).hasta, monto: s.alquiler, concepto: CONCEPTO_SALDO, nota: 'Al cerrar ' + (c.patente || 'el auto') + ' (contrato desde ' + dmy(c.inicio) + ')',
      carId: c.id, asignacionId: refTramoAbierto(c),
      pagosIncluidos: (pagos || []).filter(p => p.carId === c.id && p.choferId === c.choferId && p.tipo === 'alquiler').map(p => p.id),
    };
    s.alquilerPasadoAOtras = true; s.cargoId = id;
  } else if (s.alquiler > 0) {
    s.alquilerNoPasado = { fecha: hoy, usuario, motivo: pasar ? 'el chofer ya no está cargado' : 'se eligió al cerrar' };
  }
  const resto = previos.filter(x => x.id !== id), cambia = cargo || resto.length !== previos.length;
  return {
    auto: autoCerrado(c, Object.assign({ saldo: s }, op)), saldo: s, cargo,
    driver: driver && cambia ? Object.assign({}, driver, { cargosOtros: cargo ? resto.concat([cargo]) : resto }) : null,
  };
}
// El historial de un auto libre con el tramo nuevo: { id, choferId, desde } y lo que se haya acordado.
export const abrirTramo = (auto, tramo) => (auto.historialChoferes || []).concat([Object.assign({}, tramo, { hasta: null, estado: 'activa' })]);

// ¿El auto todavía tiene abierto ese contrato? Para no cerrar otro y para confirmar que lo guardado es lo que se quiso.
export const sigueAbierto = (c, ref, choferId) => Boolean(c) && c.choferId === choferId && refTramoAbierto(c) === ref;
