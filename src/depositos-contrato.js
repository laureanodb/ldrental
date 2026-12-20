// Depósito por contrato: cada tramo de alquiler (un chofer en un auto) tiene un monto de depósito
// acordado, y los movimientos de la tabla `depositos` se atan a ese tramo. El depósito NUNCA se mezcla
// con la deuda de alquiler (calc solo suma `payments`) ni con otras deudas o multas.
// Sin DOM ni base de datos: las funciones devuelven datos u objetos nuevos; las pantallas guardan.
//
// Monto acordado: historialChoferes[].depositoAcordado (o, como respaldo, el `deposito` que cargó la
// importación de tramos). No se inventa a partir del objetivo del chofer.
// A qué tramo va un movimiento (garantía y descuentos de multa/siniestro; la semana adelantada no):
//   1) el `asignacionId` guardado (si es un tramo del mismo chofer);
//   2) si no, el tramo del chofer en ese auto (`carId`) vigente en la fecha (como asignacionDePago);
//   3) sin auto: solo si el chofer tenía un único tramo de alquiler vigente en esa fecha.
// Si no, queda "sin asignar" para "Revisar depósitos". Cada movimiento va a un solo tramo (o a ninguno).
import { S } from './state.js';
import { de, enPasada } from './memo.js';
import { asignacionesDeAuto, asignacionDePago } from './asignaciones.js';

export const TIPOS_DEPOSITO_TRAMO = ['garantia', 'cuota', 'descuento_multa', 'descuento_siniestro'];
// Garantía (o vacío, o el 'cuota' viejo) y descuentos. La semana adelantada no es depósito.
export const esMovDeposito = x => Boolean(x) && (!x.tipo || TIPOS_DEPOSITO_TRAMO.includes(x.tipo));
// Los financiados (compradores) quedan afuera de todo esto.
export const autoConDeposito = c => Boolean(c) && c.tipo !== 'financiado';
const contiene = (a, f) => a.desde <= f && (!a.hasta || f <= a.hasta);
const carDe = id => de('cars', 'id', id)[0];

// Todos los tramos de alquiler de un chofer (de todos los autos que no son financiados).
export function tramosDeChofer(driverId) {
  return enPasada('dep:tramos:' + driverId, () => {
    const out = [];
    S.cars.filter(autoConDeposito).forEach(c => asignacionesDeAuto(c).forEach(a => { if (a.choferId === driverId) out.push(a); }));
    return out.sort((a, b) => String(a.desde).localeCompare(String(b.desde)));
  });
}
const buscarTramo = id => {
  if (!id) return null;
  for (const c of S.cars) { if (!autoConDeposito(c)) continue; const a = asignacionesDeAuto(c).find(t => t.id === id); if (a) return a; }
  return null;
};

/* Tramo de un movimiento de depósito.
   → { tramo, por: 'asignacion' | 'auto' | 'fecha' | '', motivo, candidatos, financiado } */
export function tramoDeDeposito(x) {
  if (!esMovDeposito(x)) return { tramo: null, por: '', motivo: 'no es un movimiento de depósito', candidatos: [] };
  if (x.sinTramo) return { tramo: null, por: '', motivo: 'quedó sin asignar a propósito', candidatos: tramosDeChofer(x.driverId), marcado: true };
  const f = String(x.fecha || '');
  if (x.asignacionId) {
    const a = buscarTramo(x.asignacionId);
    if (a && a.choferId === x.driverId) return { tramo: a, por: 'asignacion', motivo: '', candidatos: [a] };
  }
  if (x.carId) {
    const c = carDe(x.carId);
    if (c && !autoConDeposito(c)) return { tramo: null, por: '', motivo: 'auto financiado', candidatos: [], financiado: true };
    const L = c ? asignacionesDeAuto(c).filter(a => a.choferId === x.driverId) : [];
    const a = L.find(t => contiene(t, f)) || L[L.length - 1];
    if (a) return { tramo: a, por: 'auto', motivo: '', candidatos: [a] };
    return { tramo: null, por: '', motivo: c ? 'el chofer no figura con ese auto' : 'el auto ya no existe', candidatos: tramosDeChofer(x.driverId) };
  }
  const T = tramosDeChofer(x.driverId);
  const V = T.filter(a => contiene(a, f));
  if (V.length === 1) return { tramo: V[0], por: 'fecha', motivo: '', candidatos: V };
  return { tramo: null, por: '', motivo: V.length ? 'tenía más de un contrato vigente en esa fecha' : 'no tenía ningún contrato vigente en esa fecha', candidatos: V.length ? V : T };
}

const movsDeChofer = driverId => de('depositos', 'driverId', driverId).filter(x => x.driverId === driverId && esMovDeposito(x));
// Movimientos del chofer que no quedan en ningún tramo (sin contar los que se dejaron sin asignar a propósito).
export function sinAsignarDeChofer(driverId) {
  return enPasada('dep:sin:' + driverId, () => movsDeChofer(driverId).filter(x => { const r = tramoDeDeposito(x); return !r.tramo && !r.marcado && !r.financiado; }));
}

/* Estado del depósito de un tramo: { acordado, pagado, falta, deMas, movimientos, sinAsignar }.
   null para financiados. pagado = aportes − devoluciones − descuentos de ese tramo. */
export function estadoDepositoTramo(a) {
  if (!a) return null;
  const c = carDe(a.carId);
  if (!autoConDeposito(c)) return null;
  return enPasada('dep:estado:' + a.id, () => {
    const movimientos = movsDeChofer(a.choferId).filter(x => (tramoDeDeposito(x).tramo || {}).id === a.id)
      .sort((p, q) => String(q.fecha || '').localeCompare(String(p.fecha || '')));
    const pagado = movimientos.reduce((s, x) => s + (+x.monto || 0), 0);
    const acordado = +a.depositoAcordado || 0;
    return { acordado, pagado, falta: Math.max(0, acordado - pagado), deMas: acordado > 0 ? Math.max(0, pagado - acordado) : 0, movimientos, sinAsignar: sinAsignarDeChofer(a.choferId) };
  });
}
// Texto corto: "acordado $X · pagado $Y · falta $Z" (o "pagado de más $X").
export function textoDepositoTramo(e, money) {
  if (!e) return '';
  if (!e.acordado) return 'sin monto acordado · pagado ' + money(e.pagado);
  return 'acordado ' + money(e.acordado) + ' · pagado ' + money(e.pagado) + ' · ' + (e.deMas > 0 ? 'pagado de más ' + money(e.deMas) : 'falta ' + money(e.falta));
}

/* Movimientos para "Revisar depósitos":
   - sinAsignar: no caen en ningún tramo (o caen en más de uno); propuesto = el único candidato o el
     tramo del chofer que empezó más cerca antes de la fecha.
   - aConfirmar: caen en un tramo por auto + fecha o por fecha sola, pero no tienen `asignacionId`;
     se propone guardarlo. Nada se toca solo: todo se confirma en la pantalla. */
export function depositosSinAsignar(depositos) {
  const L = depositos || S.depositos;
  const out = [];
  L.filter(esMovDeposito).forEach(x => {
    const r = tramoDeDeposito(x);
    if (r.tramo || r.marcado || r.financiado) return;
    if (!tramosDeChofer(x.driverId).length) return; // chofer sin contratos de alquiler: no hay a qué atarlo
    const f = String(x.fecha || '');
    const cand = r.candidatos || [];
    const propuesto = cand.length === 1 ? cand[0] : (cand.filter(a => a.desde <= f).pop() || cand[0] || null);
    out.push({ mov: x, motivo: r.motivo, candidatos: cand, propuesto });
  });
  return out.sort((a, b) => String(b.mov.fecha || '').localeCompare(String(a.mov.fecha || '')));
}
export function depositosAConfirmar(depositos) {
  const L = depositos || S.depositos;
  return L.filter(esMovDeposito).map(x => ({ mov: x, r: tramoDeDeposito(x) }))
    .filter(({ mov, r }) => r.tramo && (r.por === 'auto' || r.por === 'fecha') && !mov.revisionDeposito)
    .map(({ mov, r }) => ({ mov, motivo: r.por === 'auto' ? 'cae en el contrato por auto y fecha' : 'único contrato vigente del chofer en esa fecha', propuesto: r.tramo }))
    .sort((a, b) => String(b.mov.fecha || '').localeCompare(String(a.mov.fecha || '')));
}
// Tramos de alquiler con depósito acordado o con movimientos (para la lista de la revisión).
export function tramosConDeposito(cars) {
  const out = [];
  (cars || S.cars).filter(autoConDeposito).forEach(c => asignacionesDeAuto(c).forEach(a => {
    const e = estadoDepositoTramo(a);
    if (e && (e.acordado || e.movimientos.length)) out.push({ tramo: a, estado: e });
  }));
  return out.sort((x, y) => String(y.tramo.desde).localeCompare(String(x.tramo.desde)));
}
// Total que falta cobrar de depósitos en los contratos activos (línea aparte; no es deuda).
export function depositosPorCobrar(cars) {
  return (cars || S.cars).filter(c => !c.vendido && c.tipo === 'alquiler' && c.choferId).reduce((s, c) => {
    const a = asignacionesDeAuto(c).find(t => t.estado === 'activa');
    const e = estadoDepositoTramo(a);
    return s + (e ? e.falta : 0);
  }, 0);
}

/* ---------- Cambios (devuelven objetos nuevos; no guardan) ---------- */
const marca = meta => ({ fecha: (meta && meta.fecha) || new Date().toISOString().slice(0, 10), usuario: (meta && meta.usuario) || '' });

// Monto acordado de un tramo. Si es el tramo activo sin entrada en el historial (id `auto:actual`),
// se crea (o completa) la entrada activa con id propio, sin cambiar fechas.
export function autoConDepositoAcordado(c, tramoId, monto, nuevoId) {
  const m = Math.max(0, +monto || 0);
  let hallado = false;
  const H = (c.historialChoferes || []).map((h, i) => {
    if (!h || !h.choferId) return h;
    const ref = h.id || (c.id + ':h' + i);
    if (ref !== tramoId) return h;
    hallado = true;
    return Object.assign({}, h, { id: h.id || ref, depositoAcordado: m });
  });
  if (!hallado) {
    if (tramoId !== c.id + ':actual' || !c.choferId) throw new Error('no se encontró el contrato');
    if (!nuevoId) throw new Error('falta el id del tramo nuevo');
    const i = H.findIndex(h => h && !h.hasta && h.choferId === c.choferId);
    if (i >= 0) H[i] = Object.assign({}, H[i], { id: H[i].id || nuevoId, estado: 'activa', depositoAcordado: m });
    else H.push({ id: nuevoId, choferId: c.choferId, desde: c.inicio || '', hasta: null, estado: 'activa', depositoAcordado: m });
  }
  return Object.assign({}, c, { historialChoferes: H });
}

// "Imputar parte al depósito": el cobro de alquiler baja en `monto` y se crea el movimiento de depósito
// con el mismo grupoCobro. El cobro guarda lo que había antes para poder deshacer.
export function planImputarDeposito(p, monto, { uid, meta } = {}) {
  const m = Math.round((+monto || 0) * 100) / 100;
  if (!p) throw new Error('no se encontró el cobro');
  if (p.tipo !== 'alquiler') throw new Error('solo se puede imputar al depósito un cobro de alquiler');
  if (p.imputadoDeposito) throw new Error('este cobro ya tiene una parte en el depósito: deshacela primero');
  if (!(m > 0)) throw new Error('poné el monto que va al depósito');
  if (m > (+p.monto || 0)) throw new Error('el monto es mayor que el cobro');
  const c = carDe(p.carId);
  if (!c || c.tipo !== 'alquiler') throw new Error('el auto no está alquilado');
  const grupoCobro = p.grupoCobro || uid();
  const t = asignacionDePago(p);
  const asignacionId = p.asignacionId || (t && t.idPropio ? t.id : '');
  const deposito = Object.assign({ id: uid(), driverId: p.choferId, carId: p.carId, fecha: p.fecha, monto: m, tipo: 'garantia', metodo: p.metodo || '', nota: 'Parte de un cobro de alquiler pasada al depósito', grupoCobro, pagoOrigen: p.id }, asignacionId ? { asignacionId } : {});
  const pago = Object.assign({}, p, { monto: (+p.monto || 0) - m, grupoCobro, imputadoDeposito: Object.assign(marca(meta), { depositoId: deposito.id, monto: m, montoAntes: +p.monto || 0, grupoCobroAntes: p.grupoCobro || null }) });
  return { pago, deposito, texto: 'Alquiler ' + pago.monto + ' · Depósito ' + m };
}
export function planDeshacerImputacion(p) {
  const im = p && p.imputadoDeposito;
  if (!im) throw new Error('ese cobro no tiene una parte imputada al depósito');
  const pago = Object.assign({}, p, { monto: im.montoAntes });
  if (im.grupoCobroAntes) pago.grupoCobro = im.grupoCobroAntes; else delete pago.grupoCobro;
  delete pago.imputadoDeposito;
  return { pago, depositoId: im.depositoId };
}

// Revisión: atar un movimiento a un tramo (o dejarlo sin asignar), guardando lo anterior para deshacer.
const fotoMov = x => ({ asignacionId: x.asignacionId || null, carId: x.carId || null, sinTramo: Boolean(x.sinTramo) });
export function asignarDepositoATramo(x, tramo, meta) {
  if (!tramo) throw new Error('elegí el contrato');
  if (!tramo.idPropio) throw new Error('ese contrato no tiene id propio todavía (corré "Preparar asignaciones" o cargá su depósito acordado)');
  if (tramo.choferId !== x.driverId) throw new Error('ese contrato es de otro chofer');
  const o = Object.assign({}, x, { asignacionId: tramo.id, carId: tramo.carId, revisionDeposito: Object.assign(marca(meta), { antes: x.revisionDeposito ? x.revisionDeposito.antes : fotoMov(x) }) });
  delete o.sinTramo;
  return o;
}
export function dejarDepositoSinAsignar(x, meta) {
  const o = Object.assign({}, x, { sinTramo: true, revisionDeposito: Object.assign(marca(meta), { antes: x.revisionDeposito ? x.revisionDeposito.antes : fotoMov(x) }) });
  delete o.asignacionId;
  return o;
}
export function deshacerRevisionDeposito(x) {
  const a = x && x.revisionDeposito && x.revisionDeposito.antes;
  if (!a) throw new Error('ese movimiento no tiene una revisión para deshacer');
  const o = Object.assign({}, x);
  if (a.asignacionId) o.asignacionId = a.asignacionId; else delete o.asignacionId;
  if (a.carId) o.carId = a.carId; else delete o.carId;
  if (a.sinTramo) o.sinTramo = true; else delete o.sinTramo;
  delete o.revisionDeposito;
  return o;
}
