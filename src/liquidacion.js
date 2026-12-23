// Liquidación final de un chofer: qué debe, qué cubre la semana adelantada y el depósito, cuánto se le devuelve o
// cuánto sigue debiendo, y el guardado de todo eso.
//
// Pasos, siempre en este orden: 1) se cierran sus contratos (cierre.js: el alquiler adeudado queda en "otras deudas");
// 2) se anota en el chofer la liquidación completa ('en_curso'), con los daños ya cargados como deuda; 3) se guarda
// cada cobro con el depósito y el movimiento que lo respalda; 4) se registra la devolución; 5) el chofer queda inactivo
// y la liquidación 'cerrada'. Los ids están fijados en el paso 2: si algo falla, retomar guarda solo lo que falta.
//
// El depósito aplicado es un movimiento 'aplicacion' (negativo) y un cobro con metodo 'deposito' unidos por paymentId:
// así la deuda baja por la cuenta de siempre. Lo que falte sigue siendo deuda del chofer. Las cuotas en dólares no entran.
import { S } from './state.js';
import { iso, today, money } from './utils.js';
import { de } from './memo.js';
import { save } from './data.js';
import { toast } from './toast.js';
import { isAdmin } from './roles.js';
import { settings } from './settings.js';
import { calc, deudaPorTipo, isContract, saldoAdelantos, saldoDeposito, saldoSemanaAdelantada, seguroPendiente } from './calc.js';
import { asignacionesDeChofer, saldoFinalSalida } from './asignaciones.js';
import { movimientosDeSalida } from './depositos-contrato.js';
import { cerrarYGuardar, unaALaVez, usuarioActual } from './cierre.js';
import { CONCEPTO_SALDO, cerrarContrato, esMultaConDeuda } from '../supabase/functions/_shared/cierre-contrato.js';
import { detalleOtras } from '../supabase/functions/_shared/cobros-contrato.js';
import { aFavorDeposito, METODO_DEPOSITO } from '../supabase/functions/_shared/depositos.js';

const cent = n => Math.round((+n || 0) * 100) / 100;
const suma = (L, f) => cent(L.reduce((a, x) => a + (+f(x) || 0), 0));
const autosDe = id => de('cars', 'choferId', id).filter(c => c.choferId === id);
const cobrosDe = id => de('payments', 'choferId', id).filter(p => p.choferId === id);
export const NOTA_LIQUIDACION = 'Liquidación final';
export const liquidacionSinTerminar = d => (d && d.liquidacion && d.liquidacion.estado === 'en_curso' ? d.liquidacion : null);

// La semana adelantada que se puede usar. Lo que ya descuenta un financiado de sus cuotas no se cuenta de nuevo.
function semanaDisponible(driverId) {
  const enCuotas = suma(autosDe(driverId).filter(c => c.tipo === 'financiado' && isContract(c)), c => calc(c).adelantoAplicado);
  return Math.max(0, cent(saldoSemanaAdelantada(driverId) - enCuotas));
}

/* Lo que debe el chofer en pesos, en el orden en que se cubre: primero lo vencido, después las multas (se pagan enteras)
   y al final las cuotas que todavía no vencieron. `d`: el chofer, con el alquiler ya pasado a sus otras deudas. */
function deudasDe(d, danos) {
  const hoy = iso(today()), otras = detalleOtras(d.cargosOtros, cobrosDe(d.id), hoy);
  const deCargo = (r, monto, futura) => {
    const alq = r.x.concepto === CONCEPTO_SALDO, c = alq && de('cars', 'id', r.x.carId)[0];
    return { kind: alq ? 'alquiler' : 'otras', futura: Boolean(futura), texto: (alq ? 'Alquiler' + (c && c.patente ? ' de ' + c.patente : '') : r.x.concepto || 'Otra deuda') + (futura ? ' (cuotas que faltan vencer)' : ''), monto: cent(monto), cargoId: r.x.id, carId: r.x.carId || '', asignacionId: r.x.asignacionId || '' };
  };
  const vencidas = otras.map(r => deCargo(r, r.debeHoy)), futuras = otras.map(r => deCargo(r, r.saldo - r.debeHoy, true));
  const multas = de('multas', 'choferId', d.id).filter(m => m.choferId === d.id && esMultaConDeuda(m)).sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));
  return [
    ...vencidas.filter(x => x.kind === 'alquiler'),
    { kind: 'seguro', texto: 'Seguro', monto: cent(seguroPendiente(d.id)) },
    { kind: 'adelantos', texto: 'Adelantos', monto: cent(Math.max(0, saldoAdelantos(d.id))) },
    ...vencidas.filter(x => x.kind === 'otras'),
    ...danos.map((x, i) => ({ kind: 'danos', texto: x.motivo || 'Daños', monto: cent(x.monto), dano: i })),
    ...multas.map(m => ({ kind: 'multas', texto: 'Multa' + (m.fecha ? ' del ' + m.fecha.split('-').reverse().join('/') : ''), monto: cent(m.monto), multaId: m.id, carId: m.carId || '' })),
    ...futuras,
  ].filter(x => x.monto > 0);
}

/* El plan: cada deuda con cuánto cubre la semana adelantada y cuánto el depósito, lo que se devuelve y lo que queda.
   `danos`: [{ motivo, monto }] agregados en la pantalla. No guarda nada. */
export function planLiquidacion(d, danos = []) {
  const semana = semanaDisponible(d.id), deposito = aFavorDeposito(saldoDeposito(d.id));
  // Los contratos que siguen abiertos, como van a quedar al cerrarlos.
  const alCierre = autosDe(d.id).reduce((ch, c) => cerrarContrato(c, { driver: ch, pagos: de('payments', 'carId', c.id), saldo: saldoFinalSalida(c), hoy: iso(today()) }).driver || ch, d);
  const lineas = deudasDe(alCierre, danos);
  let queda = cent(semana + deposito);
  const cubrir = (l, n) => { l.cubre = cent(Math.min(l.monto, n)); queda = cent(queda - l.cubre); };
  lineas.filter(l => l.kind !== 'multas' && !l.futura).forEach(l => cubrir(l, queda));
  lineas.filter(l => l.kind === 'multas').forEach(l => cubrir(l, queda >= l.monto ? queda : 0));
  // Una multa no se puede pagar en parte: si alcanza para una parte, pasa a otras deudas y se paga ahí.
  const parcial = queda > 0 && lineas.find(l => l.kind === 'multas' && !l.cubre);
  if (parcial) { cubrir(parcial, queda); parcial.aOtras = true; }
  lineas.filter(l => l.futura).forEach(l => cubrir(l, queda));
  // La semana adelantada se usa primero; lo que no cubre sale del depósito.
  let sem = semana;
  lineas.forEach(l => { l.semana = cent(Math.min(sem, l.cubre)); sem = cent(sem - l.semana); l.deposito = cent(l.cubre - l.semana); });
  const debe = suma(lineas, l => l.monto), cubierto = suma(lineas, l => l.cubre), aplicado = suma(lineas, l => l.deposito);
  return {
    lineas, debe, semana, deposito, aplicado, cubierto, semanaDevuelta: sem, depositoDevuelto: cent(deposito - aplicado),
    devolver: cent(sem + deposito - aplicado), quedaDebiendo: cent(debe - cubierto), cuotasUSD: cent(deudaPorTipo(d.id).cuotas),
  };
}
export const resultadoLiquidacion = p => (p.quedaDebiendo > 0 ? 'Queda debiendo: ' + money(p.quedaDebiendo) : 'Monto a devolver: ' + money(p.devolver));

// Todos los registros de la liquidación, con sus ids fijos: es lo que se guarda y lo que se retoma si se corta.
function armarRegistros(d, p, id) {
  const fecha = iso(today()), ultimo = asignacionesDeChofer(d.id)[0] || {}, propio = ref => (ref && !/:(actual|h\d+)$/.test(ref) ? { asignacionId: ref } : {});
  const cargos = [], multas = [], porDeuda = new Map();
  p.lineas.forEach(l => {
    let cargoId = l.cargoId || '';
    if (l.kind === 'danos') { cargoId = id + '-dano-' + l.dano; cargos.push({ id: cargoId, fecha, monto: l.monto, concepto: l.texto, nota: NOTA_LIQUIDACION }); }
    if (l.aOtras) { cargoId = id + '-multa-' + l.multaId; cargos.push({ id: cargoId, fecha, monto: l.monto, concepto: l.texto, nota: 'Pagada en parte con el depósito' }); multas.push({ id: l.multaId, cargoId }); }
    if (!l.cubre) return;
    const clave = cargoId || l.multaId || l.kind, x = porDeuda.get(clave) || { l, cargoId, semana: 0, deposito: 0 };
    x.semana = cent(x.semana + l.semana); x.deposito = cent(x.deposito + l.deposito); porDeuda.set(clave, x);
  });
  // De qué contrato sale cada peso del depósito.
  const base = { fecha, nota: NOTA_LIQUIDACION }, movimientos = [];
  const partes = movimientosDeSalida(d.id, p.deposito, base, { meta: { usuario: usuarioActual() } }).map(m => Object.assign({}, m, { queda: -m.monto }));
  const sacar = (monto, datos) => {
    const hechos = [];
    for (const m of partes) {
      const x = cent(Math.min(m.queda, monto)); if (!(x > 0)) continue;
      m.queda = cent(m.queda - x); monto = cent(monto - x);
      const { queda: _q, ...resto } = m;
      hechos.push(Object.assign(resto, datos, { id: id + '-mov-' + (movimientos.length + hechos.length), monto: -x, liquidacionId: id }));
    }
    movimientos.push(...hechos);
    return hechos;
  };
  const semana = (monto, datos) => { const m = Object.assign({ id: id + '-mov-' + movimientos.length, driverId: d.id }, base, { monto: -monto, tipo: 'semana_adelantada', liquidacionId: id }, datos); movimientos.push(m); return [m]; };
  const cobros = [...porDeuda.values()].map((x, i) => {
    const { l, cargoId } = x, monto = cent(x.semana + x.deposito), pid = id + '-cobro-' + i, detalle = l.texto;
    const movs = (x.deposito ? sacar(x.deposito, { tipo: 'aplicacion', paymentId: pid, detalle }) : []).concat(x.semana ? semana(x.semana, { paymentId: pid, detalle }) : []);
    const enSuContrato = l.carId && l.carId !== ultimo.carId;
    return Object.assign({
      id: pid, carId: l.carId || ultimo.carId || '', choferId: d.id, fecha, monto,
      tipo: cargoId ? 'cargo' : { multas: 'multa', adelantos: 'adelanto', seguro: 'seguro' }[l.kind],
      metodo: METODO_DEPOSITO, depositado: true, grupoCobro: id, depositoId: movs[0].id,
      nota: NOTA_LIQUIDACION + ' · ' + detalle + (x.semana ? x.deposito ? ' · ' + money(x.semana) + ' con la semana adelantada' : ' · con la semana adelantada' : ''),
    }, propio(l.asignacionId || (enSuContrato ? '' : ultimo.id)), cargoId ? { imputadoACargo: { driverId: d.id, cargoId, monto, tipoAntes: l.kind === 'alquiler' ? 'alquiler' : 'cargo' } } : l.multaId ? { multaIds: [l.multaId] } : {});
  });
  const devueltos = p.depositoDevuelto > 0 ? sacar(p.depositoDevuelto, { tipo: 'devolucion', detalle: 'Devuelto al chofer' }) : [];
  if (devueltos.length > 1) devueltos.forEach(m => { m.grupoReparto = id; });
  // Lo que queda de semana adelantada se da de baja entero (también lo que descontaba un financiado, igual que siempre).
  const semanaQueda = cent(saldoSemanaAdelantada(d.id) - (p.semana - p.semanaDevuelta));
  if (semanaQueda > 0) semana(semanaQueda, { detalle: p.semanaDevuelta > 0 ? 'Devuelto al chofer' : '' });
  return { cargos, multas, cobros, movimientos };
}

/* Confirma la liquidación (o retoma la que quedó por la mitad). Devuelve el resumen para el comprobante, o null si no
   se terminó: ya avisó qué quedó hecho. */
export const liquidar = (driverId, danos) => unaALaVez('liquidacion' + driverId, () => hacerLiquidacion(driverId, danos));
async function hacerLiquidacion(driverId, danos) {
  const leer = () => de('drivers', 'id', driverId)[0];
  const hecho = [];
  const cortar = que => { toast('No se terminó la liquidación: no se pudo guardar ' + que + '. ' + (hecho.length ? 'Ya quedó hecho: ' + hecho.join(', ') + '. ' : 'No cambió nada. ') + 'Confirmá de nuevo para seguir desde ahí: no se duplica nada.', 'error'); return null; };
  if ((settings.mesesCerrados || []).includes(iso(today()).slice(0, 7)) && !isAdmin()) { toast('Este mes está cerrado: la liquidación la tiene que hacer un administrador.', 'error'); return null; }
  const cerrar = async autos => {
    for (const c of autos) {
      if (!(await cerrarYGuardar(c))) { if (hecho.length) cortar('el cierre de ' + (c.patente || 'un auto')); return false; }
      hecho.push('contrato de ' + (c.patente || 'el auto') + ' cerrado');
    }
    return true;
  };
  let L = liquidacionSinTerminar(leer());
  if (!L) {
    // Los financiados se liberan después de anotar el detalle, que dice cuánto quedaba de sus cuotas.
    if (!(await cerrar(autosDe(driverId).filter(c => c.tipo !== 'financiado')))) return null;
    const d = leer(), n = (+(d.liquidacion || {}).n || 0) + 1, id = 'liq-' + driverId + '-' + n;
    const plan = planLiquidacion(d, danos), R = armarRegistros(d, plan, id);
    L = Object.assign({ id, n, fecha: iso(today()), usuario: usuarioActual(), estado: 'en_curso', resumen: resultadoLiquidacion(plan), plan }, R);
    const ids = new Set(R.cargos.map(x => x.id));
    if (!(await save('drivers', Object.assign({}, d, { liquidacion: L, cargosOtros: (d.cargosOtros || []).filter(x => !ids.has(x.id)).concat(R.cargos) }))) || (liquidacionSinTerminar(leer()) || {}).id !== id) return cortar('el detalle en la ficha del chofer');
    hecho.push('detalle' + (R.cargos.length ? ' y daños' : '') + ' en la ficha');
  } else hecho.push('lo guardado en el intento anterior');
  if (!(await cerrar(autosDe(driverId)))) return null;
  for (const x of L.multas) {
    const m = de('multas', 'id', x.id)[0];
    if (m && !m.descontada && !(await save('multas', Object.assign({}, m, { descontada: true, pasadaACargo: x.cargoId })))) return cortar('una multa');
  }
  const falta = (col, id) => !S[col].some(x => x.id === id);
  for (const p of L.cobros) {
    // Primero sale del depósito y después baja la deuda; los dos quedan unidos por paymentId.
    for (const m of L.movimientos.filter(x => x.paymentId === p.id)) if (falta('depositos', m.id) && !(await save('depositos', m))) return cortar('el depósito aplicado a ' + m.detalle);
    if (falta('payments', p.id) && !(await save('payments', p))) return cortar('el cobro de ' + money(p.monto) + ' con el depósito');
    for (const mid of p.multaIds || []) {
      const m = de('multas', 'id', mid)[0];
      if (m && m.pagadaConCobro !== p.id && !(await save('multas', Object.assign({}, m, { estado: 'pagada', fechaPago: p.fecha, pagadaConCobro: p.id, estadoAntesCobro: m.estado })))) return cortar('la multa pagada');
    }
    if (p.tipo === 'adelanto') {
      const d = leer();
      if (!(d.adelantos || []).some(x => x.paymentId === p.id) && !(await save('drivers', Object.assign({}, d, { adelantos: (d.adelantos || []).concat([{ id: p.id + '-dev', fecha: p.fecha, monto: -p.monto, motivo: 'Depósito aplicado (liquidación final)', paymentId: p.id }]) })))) return cortar('la devolución del adelanto');
    }
    hecho.push(money(p.monto) + ' aplicados');
  }
  for (const m of L.movimientos.filter(x => !x.paymentId)) if (falta('depositos', m.id) && !(await save('depositos', m))) return cortar('la devolución');
  // En la ficha queda el resumen; los registros ya están en sus tablas.
  const { cargos: _c, multas: _m, cobros: _p, movimientos: _d, ...resumen } = L;
  if (!(await save('drivers', Object.assign({}, leer(), { inactivo: true, liquidacion: Object.assign(resumen, { estado: 'cerrada' }) }))) || !leer().inactivo) return cortar('la baja del chofer');
  return resumen;
}
