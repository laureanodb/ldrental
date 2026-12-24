// Depósito por contrato: cada tramo de alquiler tiene un monto acordado, lo pagado y lo que falta.
// El depósito vive en `depositos` (no en `payments`) y nunca entra en la deuda de alquiler.
// Los movimientos ya cargados no se reasignan solos: acá solo se calcula a qué tramo pertenecen
// (si se puede saber) y se proponen arreglos para "Revisar depósitos".
import { S } from './state.js';
import { de } from './memo.js';
import { asignacionesDeAuto } from './asignaciones.js';
import { esMovimientoDeposito, desgloseDeposito, saldoDeDeposito, aFavorDeposito, textoSaldoDeposito } from '../supabase/functions/_shared/depositos.js';

const idPropio = id => Boolean(id) && !String(id).endsWith(':actual') && !/:h\d+$/.test(String(id));

// Monto acordado del tramo: depositoAcordado, si no el `deposito` que ya cargó la importación.
// No se inventa a partir de drivers.depositoObjetivo.
export function montoAcordadoTramo(h) {
  if (!h) return 0;
  if (h.depositoAcordado != null && h.depositoAcordado !== '') return Math.max(0, +h.depositoAcordado || 0);
  return Math.max(0, +h.deposito || 0);
}

const contiene = (a, f) => Boolean(a && a.desde) && a.desde <= f && (!a.hasta || f <= a.hasta);

// Todos los tramos del chofer que pueden tener depósito (con `sinVendidos`, sin los de autos ya vendidos).
function tramosDeChofer(driverId, sinVendidos) {
  const out = [];
  (S.cars || []).forEach(c => {
    if (!c || (sinVendidos && c.vendido) || c.tipo === 'financiado') return;
    asignacionesDeAuto(c).forEach(a => { if (a.choferId === driverId) out.push(a); });
  });
  return out;
}
export const tramosAlquilerDeChofer = driverId => tramosDeChofer(driverId, true);

export function tramosAlquilerVigentes(driverId, fecha) {
  const f = String(fecha || '');
  return tramosAlquilerDeChofer(driverId).filter(a => contiene(a, f));
}

function tramoPorId(asignacionId) {
  if (!asignacionId) return null;
  for (const c of S.cars || []) {
    if (!c || c.tipo === 'financiado') continue;
    const a = asignacionesDeAuto(c).find(x => x.id === asignacionId);
    if (a) return a;
  }
  return null;
}

function tramoPorAutoFecha(carId, driverId, fecha) {
  const c = (S.cars || []).find(x => x.id === carId);
  if (!c || c.tipo === 'financiado') return null;
  const L = asignacionesDeAuto(c);
  const f = String(fecha || '');
  const delChofer = L.filter(a => !driverId || a.choferId === driverId);
  return delChofer.find(a => contiene(a, f)) || null;
}

// Una devolución o un descuento se suele cargar después de cerrado el contrato. Si el chofer tuvo un solo
// tramo (en ese auto, si el movimiento lo dice) y ya terminó, es de ese.
function tramoCerradoDeSalida(m) {
  if (!(+m.monto < 0)) return null;
  const f = String(m.fecha || '');
  const L = tramosDeChofer(m.driverId).filter(a => (!m.carId || a.carId === m.carId) && a.desde && a.desde <= f);
  return L.length === 1 && L[0].hasta && L[0].hasta < f ? L[0] : null;
}

// A qué tramo pertenece un movimiento, sin escribir nada en el registro.
// 1) asignacionId  2) carId + chofer + fecha dentro del tramo  3) sin auto: solo si el chofer
// tenía un único tramo de alquiler vigente ese día  4) salidas posteriores al cierre de su único tramo.
// Si no, queda sin asignar.
export function asignacionDeDeposito(m) {
  if (!esMovimientoDeposito(m)) return null;
  if (m.asignado && m.asignado.sinAsignar) return null;
  if (m.asignacionId) return tramoPorId(m.asignacionId);
  if (m.carId) return tramoPorAutoFecha(m.carId, m.driverId, m.fecha) || tramoCerradoDeSalida(m);
  const vigentes = tramosAlquilerVigentes(m.driverId, m.fecha);
  return vigentes.length === 1 ? vigentes[0] : vigentes.length ? null : tramoCerradoDeSalida(m);
}

export function movimientosDeTramo(a) {
  if (!a) return [];
  return (S.depositos || []).filter(m => {
    const dest = asignacionDeDeposito(m);
    return dest && dest.id === a.id && dest.carId === a.carId;
  }).sort((x, y) => String(y.fecha || '').localeCompare(String(x.fecha || '')));
}

export function depositosSinAsignar() {
  return (S.depositos || []).filter(m => esMovimientoDeposito(m) && !asignacionDeDeposito(m));
}
export const depositosSinAsignarDeChofer = driverId => depositosSinAsignar().filter(m => m.driverId === driverId);

// Los números de un contrato a partir de sus movimientos. `pagado` es lo que queda en custodia.
// Cerrado el contrato no "falta" nada: el depósito ya se devolvió, se aplicó o está para devolver.
export function numerosDeposito(acordado, movimientos, cerrado) {
  const d = desgloseDeposito(movimientos), pagado = d.custodia;
  return Object.assign({ acordado, pagado, falta: cerrado ? 0 : Math.max(0, acordado - pagado), pagadoDeMas: Math.max(0, pagado - acordado), cerrado: Boolean(cerrado) }, d);
}
export function estadoDepositoTramo(a) {
  const vacio = Object.assign(numerosDeposito(0, [], a && a.estado === 'cerrada'), { movimientos: [], sinAsignar: [] });
  if (!a) return vacio;
  const c = (S.cars || []).find(x => x.id === a.carId);
  if (c && c.tipo === 'financiado') return vacio;
  const h = c && (c.historialChoferes || []).find((x, i) => (x.id || (c.id + ':h' + i)) === a.id);
  const acordado = a.depositoAcordado != null ? Math.max(0, +a.depositoAcordado || 0) : montoAcordadoTramo(h || { deposito: a.deposito });
  const movimientos = movimientosDeTramo(a);
  const sinAsignar = depositosSinAsignarDeChofer(a.choferId);
  return Object.assign(numerosDeposito(acordado, movimientos, a.estado === 'cerrada'), { movimientos, sinAsignar });
}

// Depósito a favor del chofer que deja el tramo `a`: el saldo de su ficha. Si sigue con otro auto alquilado, lo de
// ese otro contrato queda ahí. Nunca más que lo que la ficha dice que hay.
export function depositoAFavorAlSalir(driverId, a) {
  const saldo = aFavorDeposito(saldoDeDeposito((S.depositos || []).filter(m => m.driverId === driverId)));
  const otros = tramosAlquilerDeChofer(driverId).filter(x => x.estado === 'activa' && !(a && x.id === a.id && x.carId === a.carId));
  if (!otros.length) return saldo;
  const est = a ? estadoDepositoTramo(a) : null;
  if (est && est.movimientos.length) return Math.min(saldo, aFavorDeposito(est.pagado));
  return aFavorDeposito(saldo - otros.reduce((s, x) => s + aFavorDeposito(estadoDepositoTramo(x).pagado), 0));
}

/* Movimientos (sin id) para sacar `monto` del depósito de un chofer: salen de los contratos que tienen plata en
   custodia (primero los cerrados), así cada contrato queda con el mismo saldo que la ficha. Lo que no alcanza a
   cubrirse sale de los depósitos sin asignar y, si todavía sobra, va con los datos de `resto`.
   `aplicado`: qué parte cubre deuda en vez de devolverse. `grupo`: marca las partes de una misma salida. */
export function movimientosDeSalida(driverId, monto, base, { aplicado, grupo, resto, meta } = {}) {
  const cent = n => Math.round(n * 100) / 100;
  const partes = [];
  let queda = cent(+monto || 0);
  const sacar = (hasta, datos) => {
    const x = cent(Math.min(queda, hasta)); if (!(x > 0)) return;
    partes.push(Object.assign({ driverId }, base, { monto: -x, tipo: 'garantia' }, datos)); queda = cent(queda - x);
  };
  tramosDeChofer(driverId).map(a => ({ a, custodia: estadoDepositoTramo(a).pagado })).filter(x => x.custodia > 0)
    .sort((x, y) => (x.a.estado === 'activa') - (y.a.estado === 'activa') || String(x.a.desde).localeCompare(String(y.a.desde)))
    .forEach(({ a, custodia }) => {
      const datos = Object.assign({ carId: a.carId }, idPropio(a.id) ? { asignacionId: a.id } : {});
      const dest = asignacionDeDeposito(Object.assign({ driverId, tipo: 'garantia', monto: -1 }, base, datos));
      if (dest && dest.id === a.id && dest.carId === a.carId) sacar(custodia, datos);
    });
  const antes = partes.length;
  sacar(aFavorDeposito(saldoDeDeposito(depositosSinAsignarDeChofer(driverId))), {});
  // Si por la fecha caería en un contrato que no puso esa plata, se deja marcado sin asignar.
  if (partes.length > antes && asignacionDeDeposito(partes[antes])) partes[antes] = dejarDepositoSinAsignar(partes[antes], meta);
  sacar(queda, resto || {});
  if (partes.length > 1 && grupo) partes.forEach(m => { m.grupoReparto = grupo; });
  if (aplicado != null) {
    let ap = cent(+aplicado || 0);
    partes.forEach(m => { m.aplicado = cent(Math.min(-m.monto, Math.max(0, ap))); ap = cent(ap - m.aplicado); });
  }
  return partes;
}

export function depositosPorCobrarTotal() {
  let t = 0;
  (S.cars || []).forEach(c => {
    if (!c || c.vendido || c.tipo !== 'alquiler') return;
    asignacionesDeAuto(c).forEach(a => { if (a.estado === 'activa') t += estadoDepositoTramo(a).falta; });
  });
  return t;
}

// Lo que pone un movimiento en 'recibido', 'descontado', 'devuelto' o 'custodia': la misma cuenta, sobre ese movimiento solo.
export const parteDeposito = (m, parte) => desgloseDeposito([m])[parte];

/* Todo lo que hay en custodia, contrato por contrato (panel "Depósitos en custodia"). Solo lectura.
   Cada movimiento cae una sola vez: en su contrato (asignacionDeDeposito) o en `sinAsignar`, junto por chofer. Se arma en
   una pasada, como en revisar-datos.js. `total` = contratos + sin asignar.
   Reportes (totalDepositosFlota) suma el saldo de cada chofer sin contar los negativos ni a quien no está en la lista:
   `negativos` y `sinFicha` son esa diferencia. total = Reportes + negativos + sinFicha. */
export function panelDepositos() {
  const porTramo = new Map(), porChofer = new Map(), sueltos = new Map();
  const poner = (M, k, m) => { if (M.has(k)) M.get(k).push(m); else M.set(k, [m]); };
  const movimientos = (S.depositos || []).filter(esMovimientoDeposito);
  movimientos.forEach(m => {
    const a = asignacionDeDeposito(m);
    if (a) poner(porTramo, a.carId + '|' + a.id, m); else poner(sueltos, m.driverId || '', m);
    poner(porChofer, m.driverId || '', m);
  });
  const contratos = (S.cars || []).filter(c => c && c.tipo !== 'financiado').flatMap(c => asignacionesDeAuto(c).map(a => {
    const k = c.id + '|' + a.id, L = porTramo.get(k) || [];
    porTramo.delete(k);
    return { clave: 'contrato|' + k, tramo: a, movimientos: L, ...numerosDeposito(a.depositoAcordado, L, a.estado === 'cerrada') };
  }).filter(x => x.acordado || x.movimientos.length || (!x.cerrado && c.tipo === 'alquiler' && !c.vendido)));
  const sinAsignar = [...sueltos].map(([driverId, L]) => ({ clave: 'suelto|' + driverId, driverId, movimientos: L, ...desgloseDeposito(L) }));
  const conFicha = new Set((S.drivers || []).map(d => d.id));
  const saldos = [...porChofer].map(([driverId, L]) => ({ driverId, saldo: saldoDeDeposito(L) }));
  return {
    contratos, sinAsignar, total: { movimientos, ...desgloseDeposito(movimientos) }, totalSinAsignar: desgloseDeposito([...sueltos.values()].flat()),
    negativos: saldos.filter(x => conFicha.has(x.driverId) && x.saldo < 0),
    sinFicha: saldoDeDeposito(movimientos.filter(m => !conFicha.has(m.driverId))),
  };
}

export function textoEstadoDeposito(e, fmt = n => '$' + Math.round(n).toLocaleString('es-AR')) {
  if (!e) return '';
  if (e.cerrado) return 'recibido ' + fmt(e.recibido) + ' · descontado o aplicado ' + fmt(e.descontado) + ' · devuelto ' + fmt(e.devuelto) + ' · ' + (e.custodia < 0 ? '' : 'en custodia ') + textoSaldoDeposito(e, fmt);
  return 'acordado ' + fmt(e.acordado) + ' · pagado ' + fmt(e.pagado) + ' · ' + (e.pagadoDeMas > 0 ? 'pagado de más ' + fmt(e.pagadoDeMas) : 'falta ' + fmt(e.falta));
}

// Completa o crea el tramo activo con id propio, sin cambiar fechas (como autoPreparado).
export function autoConDepositoAcordado(c, tramoId, monto, nuevoId) {
  if (!c) throw new Error('auto no encontrado');
  if (c.tipo === 'financiado') throw new Error('los financiados no llevan depósito de alquiler');
  const n = Math.max(0, +monto || 0);
  let H = (c.historialChoferes || []).slice();
  const idxDe = (h, i) => (h && (h.id || (c.id + ':h' + i))) || '';
  let i = H.findIndex((h, k) => h && idxDe(h, k) === tramoId);
  if (i < 0 && (tramoId === c.id + ':actual' || !tramoId)) {
    i = H.findIndex(h => h && !h.hasta && h.choferId === c.choferId);
    if (i < 0) {
      if (!c.choferId) throw new Error('el auto no tiene chofer');
      H = H.concat([{ id: nuevoId, choferId: c.choferId, desde: c.inicio || '', hasta: null, estado: 'activa', depositoAcordado: n, deposito: n }]);
      return Object.assign({}, c, { historialChoferes: H });
    }
  }
  if (i < 0) throw new Error('no se encontró el tramo');
  const h = Object.assign({}, H[i], { id: H[i].id || nuevoId || tramoId, depositoAcordado: n });
  if (h.deposito == null || h.deposito === '') h.deposito = n;
  H[i] = h;
  return Object.assign({}, c, { historialChoferes: H });
}

export function aplicarDepositoAcordadoActivo(c, monto, nuevoId) {
  if (!c || c.tipo !== 'alquiler' || !c.choferId) return c;
  const act = asignacionesDeAuto(c).find(a => a.estado === 'activa' && a.choferId === c.choferId);
  return autoConDepositoAcordado(c, act ? act.id : (c.id + ':actual'), monto, nuevoId);
}

const marca = meta => ({ fecha: (meta && meta.fecha) || new Date().toISOString().slice(0, 10), usuario: (meta && meta.usuario) || '' });

export function fotoAsignacionDeposito(m) {
  return { carId: m.carId || null, asignacionId: m.asignacionId || null };
}

export function asignarDepositoATramo(m, tramo, meta) {
  if (!m) throw new Error('movimiento no encontrado');
  if (!tramo || !tramo.id) throw new Error('no hay un tramo con id para atar el depósito (corré "Preparar asignaciones")');
  if (!idPropio(tramo.id)) throw new Error('el tramo todavía no tiene id propio: corré "Preparar asignaciones"');
  return Object.assign({}, m, {
    carId: tramo.carId, asignacionId: tramo.id, driverId: m.driverId || tramo.choferId,
    asignado: Object.assign(marca(meta), { antes: fotoAsignacionDeposito(m) }),
  });
}

export function dejarDepositoSinAsignar(m, meta) {
  if (!m) throw new Error('movimiento no encontrado');
  const o = Object.assign({}, m, { asignado: Object.assign(marca(meta), { antes: fotoAsignacionDeposito(m), sinAsignar: true }) });
  delete o.asignacionId;
  delete o.carId;
  return o;
}

export function deshacerAsignacionDeposito(m) {
  if (!m || !m.asignado) throw new Error('ese depósito no tiene una asignación para deshacer');
  const a = m.asignado.antes || {};
  const o = Object.assign({}, m);
  if (a.carId) o.carId = a.carId; else delete o.carId;
  if (a.asignacionId) o.asignacionId = a.asignacionId; else delete o.asignacionId;
  delete o.asignado;
  return o;
}

const MOTIVO_SALIDA = 'salida posterior al cierre de su único contrato';
export function propuestaTramoDeposito(m) {
  if (!m) return { tramo: null, motivo: 'movimiento vacío', ambiguo: false };
  if (m.asignacionId) {
    const a = tramoPorId(m.asignacionId);
    if (a) return { tramo: a, motivo: 'ya está atado a un tramo', ambiguo: false, asignado: true };
    return { tramo: null, motivo: 'el tramo guardado ya no existe', ambiguo: true };
  }
  if (m.carId) {
    const a = tramoPorAutoFecha(m.carId, m.driverId, m.fecha);
    if (a) return { tramo: a, motivo: 'mismo auto, chofer y fecha dentro del tramo', ambiguo: false };
    const s = tramoCerradoDeSalida(m);
    if (s) return { tramo: s, motivo: MOTIVO_SALIDA, ambiguo: false };
    return { tramo: null, motivo: 'tiene auto pero no hay un tramo de ese chofer en esa fecha', ambiguo: true };
  }
  const vigentes = tramosAlquilerVigentes(m.driverId, m.fecha);
  if (vigentes.length === 1) return { tramo: vigentes[0], motivo: 'el chofer tenía un solo tramo de alquiler ese día', ambiguo: false };
  if (vigentes.length > 1) return { tramo: null, motivo: 'el chofer tenía más de un tramo vigente ese día', ambiguo: true, candidatos: vigentes };
  const salida = tramoCerradoDeSalida(m);
  if (salida) return { tramo: salida, motivo: MOTIVO_SALIDA, ambiguo: false };
  return { tramo: null, motivo: 'el chofer no tenía un tramo de alquiler vigente ese día', ambiguo: true };
}

export function revisarDepositos({ cars, depositos, drivers } = {}) {
  const C = cars || S.cars, D = depositos || S.depositos, Dr = drivers || S.drivers;
  const nombre = id => ((Dr || []).find(d => d.id === id) || {}).nombre || 'chofer';
  const movimientos = (D || []).filter(esMovimientoDeposito).map(m => {
    const p = propuestaTramoDeposito(m);
    if (m.asignado && m.asignado.sinAsignar) return null;
    const sinAsignar = !m.asignacionId;
    if (!sinAsignar && p.tramo) return null;
    return {
      movimiento: m, nombre: nombre(m.driverId), motivo: p.motivo, ambiguo: p.ambiguo || sinAsignar,
      tramoPropuesto: p.tramo, candidatos: p.candidatos || (p.tramo ? [p.tramo] : tramosAlquilerDeChofer(m.driverId)),
      asignado: Boolean(m.asignacionId),
    };
  }).filter(Boolean);
  const tramos = [];
  (C || []).forEach(c => {
    if (!c || c.vendido || c.tipo === 'financiado') return;
    asignacionesDeAuto(c).forEach(a => {
      const e = estadoDepositoTramo(a);
      if (e.acordado || e.movimientos.length) tramos.push({ tramo: a, patente: c.patente, nombre: nombre(a.choferId), estado: e });
    });
  });
  const corregidos = (D || []).filter(m => m.asignado).map(m => ({ movimiento: m, nombre: nombre(m.driverId) }));
  return { movimientos, tramos, corregidos };
}

/* ---------- Imputar parte de un cobro de alquiler al depósito ---------- */
export function planImputarParteAlDeposito(pago, montoDeposito) {
  if (!pago) return { error: 'cobro no encontrado' };
  if (pago.tipo !== 'alquiler') return { error: 'solo se puede imputar un cobro de alquiler' };
  if (pago.imputacionDeposito) return { error: 'este cobro ya tiene una parte imputada al depósito' };
  const dep = Math.round((+montoDeposito || 0) * 100) / 100;
  const total = +pago.monto || 0;
  if (!(dep > 0)) return { error: 'poné el monto a imputar al depósito' };
  if (dep > total) return { error: 'el depósito no puede ser mayor que el cobro' };
  const alquiler = Math.round((total - dep) * 100) / 100;
  return { alquiler, deposito: dep, total };
}

export function pagoTrasImputar(pago, plan, depositoId, grupoCobro) {
  return Object.assign({}, pago, {
    monto: plan.alquiler,
    grupoCobro: pago.grupoCobro || grupoCobro,
    imputacionDeposito: { depositoId, monto: plan.deposito, montoAnterior: +pago.monto },
  });
}

export function pagoTrasDeshacerImputacion(pago) {
  if (!pago || !pago.imputacionDeposito) throw new Error('ese cobro no tiene una imputación para deshacer');
  const o = Object.assign({}, pago, { monto: pago.imputacionDeposito.montoAnterior });
  delete o.imputacionDeposito;
  return o;
}

export function datosAsignacionParaDeposito(car, fecha) {
  if (!car || car.tipo !== 'alquiler') return {};
  const a = asignacionesDeAuto(car).find(x => x.estado === 'activa') || tramoPorAutoFecha(car.id, car.choferId, fecha);
  const out = { carId: car.id };
  if (a && idPropio(a.id)) out.asignacionId = a.id;
  return out;
}
