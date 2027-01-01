import { vencimientosAlquiler } from '../supabase/functions/_shared/tarifas.js';
import { deudaAlquiler, esMultaConDeuda } from '../supabase/functions/_shared/cierre-contrato.js';
import { cuotasDeCargo } from '../supabase/functions/_shared/cuotas-deuda.js';
import { pendienteOtras, detalleOtras, atrasoOtras, pagosDelContrato as cobrosDelContrato } from '../supabase/functions/_shared/cobros-contrato.js';
import { esMovimientoDeposito, esPagoODevolucion, esCobroConDeposito, desgloseDeposito, aFavorDeposito, textoSaldoDeposito } from '../supabase/functions/_shared/depositos.js';
import { desdeImpago } from '../supabase/functions/_shared/recordatorio.js';
import { desdeReal, tramoContiene } from './tramos.js';
import { erroresDeTexto } from './textos.js';
import { S } from './state.js';
import { isAdmin } from './consulta.js';
import { VENC, TIPOS, MANTENIMIENTO_ITEMS, COLS } from './constants.js';
import { days, parse, today, iso, esc, fdate, money, moneyUSD, num1 } from './utils.js';
import { settings } from './settings.js';
import { snoozedHasta, isSnoozed } from './snooze.js';
import { isEnTramite } from './tramite.js';
import { de, derivadoDeVarias, enPasada } from './memo.js';
import { stockBajoPanol, tipoDe } from './panol.js';
import { alertasAuto, textoTurnoVtv } from './calc-auto.js';
import { alertasControl } from './forms/control.js';
import { alertasPortal } from './forms/portal-pedidos.js';
import { alertasExtra } from './alertas-extra.js';
import { esMensual, vencidoMensual, cargosVencidos, totalCargos, totalPlan, montoMensual, cuotasMensuales, fechaMes, registraPagosEnApp, siguePagosEnApp, pagosDesdeFinanciado, vencidoDesde, cargosVencidosDesde } from './financiados.js';
import { kmHistorialAjustado } from './km.js';
import { clasificarVencimiento as clasificar, estadoDelPlan } from '../supabase/functions/_shared/km-recorridos.js';
import { compararNetos, costoSalida, enPeriodo, filaTablero, netoPrincipal, prepararRentabilidad, sumarNetos } from '../supabase/functions/_shared/rentabilidad.js';
import { cotizacionDe, enDosMonedas, esEnDolares, sumarPorMoneda, textoMonedas } from '../supabase/functions/_shared/dolar.js';
import { claveSerieDolar, cotizacion, cotizar } from './dolar.js';
import { esCategoriaFija, esSeguroRecuperable, mesesDelGasto, segurosACargoDe, textoReemplazo, vigentes, vigentesDeAuto } from './gastos-vigentes.js';

export const isContract = c => c.tipo === 'alquiler' || c.tipo === 'financiado';
export { registraPagosEnApp, siguePagosEnApp };
// Financiado o alquilado sin chofer: no hay contrato para cobrar. No es "al día".
export const sinContratoRevisar = c => Boolean(c && !c.vendido && isContract(c) && !c.choferId);
// Misma cuenta que el Panel ("Autos en la calle"): alquilados con chofer y financiados activos.
export function autosEnLaCalle(lista) {
  const flota = lista || activeCars();
  return flota.filter(c => (c.tipo === 'alquiler' && c.choferId) || c.tipo === 'financiado');
}
// La ocupación, con los autos de cada grupo: los que están en la calle (`alquilados` y `financiados`) y los `libres`.
export function ocupacionFlota() {
  const flota = activeCars(), enCalle = autosEnLaCalle(flota), calle = new Set(enCalle);
  return { flota, enCalle, alquilados: enCalle.filter(c => c.tipo === 'alquiler'), financiados: enCalle.filter(c => c.tipo !== 'alquiler'), libres: flota.filter(c => !calle.has(c)) };
}
// Flota activa: sin los vendidos ni los dados de baja.
export const activeCars = () => S.cars.filter(c => !c.vendido && c.tipo !== 'baja');
export const activeDrivers = () => S.drivers.filter(d => !d.inactivo);

export function finFinanciado(c) {
  if (c.tipo !== 'financiado' || !c.inicio || !c.cuotas) return null;
  if (esMensual(c)) return fechaMes(c.inicio, cuotasMensuales(c) + 1);
  const d = parse(c.inicio);
  d.setDate(d.getDate() + (+c.cuotas) * 7);
  return d;
}

// Cobros de alquiler (o cuotas) que cuentan para el contrato actual del auto: desde su inicio, sin los de un
// chofer anterior cuyo contrato ya terminó (misma regla que las funciones de Supabase).
export function pagosDelContrato(c) {
  return cobrosDelContrato(c, de('payments', 'carId', c.id));
}
export function calc(c) {
  const r = { debt: 0, late: 0, paid: 0, due: 0, weeks: 0, saldo: null, total: 0 };
  if (!isContract(c) || !c.inicio || !c.monto) return r;
  const d = days(parse(c.inicio), today());
  if (d < 0) return r;
  // Alquiler: se paga los miércoles la semana que pasó. La cuenta es la misma para la app, el bot y el cierre.
  // La semana adelantada es una garantía: no se descuenta de cada semana (se usa al devolver el auto).
  if (c.tipo === 'alquiler') {
    const a = deudaAlquiler(c, de('payments', 'carId', c.id), iso(today()));
    return Object.assign(r, a, { adelantoAplicado: 0, late: a.debt / c.monto });
  }
  let weeks = Math.floor(d / 7) + 1;
  if (c.cuotas) weeks = Math.min(weeks, +c.cuotas);
  const pagos = pagosDelContrato(c);
  const paidTodo = pagos.reduce((a, p) => a + (+p.monto || 0), 0);
  const inicial = Math.max(0, +c.deudaInicial || 0);
  // Financiado sin seguimiento en esta app: se ven los datos del contrato, no la deuda.
  // Los cobros ya cargados no se tocan; simplemente no se usan para calcular atraso.
  if (!registraPagosEnApp(c)) {
    r.weeks = weeks; r.paid = paidTodo; r.due = 0; r.debt = 0; r.late = 0;
    r.ajustes = 0; r.adelantoAplicado = 0;
    r.total = totalPlan(c) + totalCargos(c) + inicial;
    r.saldo = null; r.sinSeguimientoPagos = true;
    return r;
  }
  // Corte de deuda ("poner en cero"): lo esperado hasta esa fecha no se cuenta, y desde ahí
  // solo cuentan los cobros y ajustes posteriores. Vale mientras el contrato sea el mismo (mismo inicio).
  const corte = c.corteDeuda && c.corteDeuda.inicio === c.inicio && c.corteDeuda.fecha ? c.corteDeuda : null;
  const desdeTrack = pagosDesdeFinanciado(c);
  const usarDesdeTrack = Boolean(desdeTrack && desdeTrack > c.inicio && (!corte || desdeTrack > corte.fecha));
  const desde = usarDesdeTrack ? desdeTrack : (corte ? corte.fecha : c.inicio);
  const paid = (corte || usarDesdeTrack) ? pagos.filter(p => p.fecha >= desde).reduce((a, p) => a + (+p.monto || 0), 0) : paidTodo;
  const ajustes = (c.ajustesDeuda || []).filter(x => !(corte || usarDesdeTrack) || String(x.fecha || '') >= desde).reduce((a, x) => a + (+x.monto || 0), 0);
  // Plan mensual: se cuentan los meses empezados; los arreglos financiados suman sus cuotas.
  // La deuda inicial (lo que ya debía al arrancar) se suma desde el primer día.
  const dueTotal = usarDesdeTrack
    ? vencidoDesde(c, desdeTrack) + cargosVencidosDesde(c, desdeTrack)
    : (esMensual(c) ? vencidoMensual(c) : weeks * c.monto) + cargosVencidos(c) + inicial;
  const due = (!usarDesdeTrack && corte) ? Math.max(0, dueTotal - (+corte.esperado || 0)) : dueTotal;
  const adelantoDisponible = c.choferId ? saldoSemanaAdelantada(c.choferId) : 0;
  const debtSinAdelanto = Math.max(0, due - paid - ajustes);
  r.weeks = weeks; r.paid = paid; r.due = due; r.ajustes = ajustes;
  r.adelantoAplicado = Math.min(adelantoDisponible, debtSinAdelanto);
  r.debt = Math.max(0, debtSinAdelanto - adelantoDisponible); r.late = c.monto ? r.debt / c.monto : 0;
  r.corte = corte;
  r.total = totalPlan(c) + totalCargos(c) + inicial; r.saldo = Math.max(0, r.total - paidTodo);
  return r;
}

// Lo esperado hasta hoy de un contrato, sin corte (lo que se guarda al poner la deuda en cero).
export function esperadoSinCorte(c) {
  return calc(Object.assign({}, c, { corteDeuda: null })).due;
}
// Fechas que no pueden ser reales (vencida hace más de 3 años, o para dentro de más de 15):
// casi siempre un año mal tipeado o mal leído. Se avisa como "fecha dudosa" con la fecha guardada.
export function fechaDudosa(f) {
  if (!f || !/^\d{4}-\d{2}-\d{2}$/.test(String(f))) return Boolean(f);
  const d = days(today(), parse(f));
  return d < -1095 || d > 5475;
}
export function vs(f) {
  if (!f) return null;
  const d = days(today(), parse(f));
  if (fechaDudosa(f)) return { d: 0, cls: 'warn', t: 'Fecha dudosa: ' + fdate(f) + ' (revisala)', dudosa: true };
  if (d < 0) return { d, cls: 'bad', t: 'Vencido hace ' + (-d) + ' d' };
  if (d === 0) return { d, cls: 'bad', t: 'Vence hoy' };
  if (d <= settings.avisoWarn) return { d, cls: 'warn', t: 'Vence en ' + d + ' d' };
  if (d <= settings.avisoSoft) return { d, cls: 'soft', t: 'Vence en ' + d + ' d' };
  return { d, cls: 'ok', t: 'Vence ' + fdate(f) };
}

let _indiceSaludCache = null;
export function indiceSaludFlota() {
  const now = Date.now();
  if (_indiceSaludCache && now - _indiceSaludCache.t < 30000) return _indiceSaludCache.v;
  const v = _indiceSaludFlota();
  _indiceSaludCache = { t: now, v };
  return v;
}
function _indiceSaludFlota() {
  const flota = activeCars();
  if (!flota.length) return null;
  const conChofer = flota.filter(c => isContract(c) && c.choferId && siguePagosEnApp(c));
  const pctAlDia = conChofer.length ? conChofer.filter(c => calc(c).debt <= 0).length / conChofer.length * 100 : 100;
  const urg = urgent().length;
  const pctSinUrgentes = Math.max(0, 100 - Math.min(100, urg * 5));
  const U = utilizacionFlota(90);
  const pctUtilizacion = U.length ? U.reduce((a, x) => a + x.pct, 0) / U.length : 100;
  const pAlDia = settings.pesoIndiceAlDia != null ? settings.pesoIndiceAlDia : 40;
  const pUrg = settings.pesoIndiceUrgentes != null ? settings.pesoIndiceUrgentes : 30;
  const pUtil = settings.pesoIndiceUtilizacion != null ? settings.pesoIndiceUtilizacion : 30;
  const totalPeso = pAlDia + pUrg + pUtil || 100;
  const score = Math.round(pctAlDia * (pAlDia / totalPeso) + pctSinUrgentes * (pUrg / totalPeso) + pctUtilizacion * (pUtil / totalPeso));
  return { score, pctAlDia: Math.round(pctAlDia), pctUtilizacion: Math.round(pctUtilizacion), urg };
}
export function segmentoMasRentable() {
  const grupos = {};
  S.cars.filter(c => c.tipo !== 'financiado' && (c.marca || c.modelo)).forEach(c => {
    const key = [c.marca, c.modelo].filter(Boolean).join(' ') || 'Sin marca/modelo';
    const r = rentabilidadAuto(c);
    if (r.neto != null) (grupos[key] = grupos[key] || []).push(r);
  });
  // En dólares si se pueden comparar todos; si a alguno le falta la cotización, todos en pesos.
  const L = Object.keys(grupos).map(key => Object.assign({ key }, sumarNetos(grupos[key]))), enUSD = L.every(g => g.enUSD.neto != null);
  const filas = L.map(g => ({ key: g.key, promedio: (enUSD ? g.enUSD.neto : g.neto) / g.n, n: g.n }));
  if (!filas.length) return null;
  filas.sort((a, b) => b.promedio - a.promedio);
  return { moneda: enUSD ? 'USD' : 'ARS', mejor: filas[0], peor: filas.length > 1 ? filas[filas.length - 1] : null };
}
export function cumpleCriterioDesafio(driverId, criterio) {
  const mesActual = iso(today()).slice(0, 7);
  if (criterio === 'puntual') {
    const cars = de('cars', 'choferId', driverId).filter(c => c.choferId === driverId && isContract(c) && siguePagosEnApp(c));
    if (!cars.length) return false;
    const alDia = cars.every(c => calc(c).debt <= 0);
    const pagoEsteMes = de('payments', 'choferId', driverId).some(p => p.choferId === driverId && String(p.fecha).slice(0, 7) === mesActual);
    return alDia && pagoEsteMes;
  }
  if (criterio === 'sin_siniestros') {
    return !de('siniestros', 'choferId', driverId).some(s => s.choferId === driverId && String(s.fecha).slice(0, 7) === mesActual);
  }
  if (criterio === 'sin_multas') {
    return !de('multas', 'choferId', driverId).some(m => m.choferId === driverId && String(m.fecha).slice(0, 7) === mesActual);
  }
  if (criterio === 'satisfaccion') {
    const p = promedioNpsChofer(driverId);
    return p != null && p >= 4;
  }
  return false;
}
export function desafiosCumplidos(driverId) {
  return (settings.desafiosMes || []).filter(d => cumpleCriterioDesafio(driverId, d.criterio));
}
export function utilizacionAuto(c, dias) {
  const hasta = today(); const desdeVentana = new Date(hasta); desdeVentana.setDate(desdeVentana.getDate() - dias);
  const desdeVentanaIso = iso(desdeVentana), hastaIso = iso(hasta);
  const periodos = (c.historialChoferes || []).map(h => ({ h, d: desdeReal(c, h) })).map(({ h, d }) => ({ desde: d > desdeVentanaIso ? d : desdeVentanaIso, hasta: (h.hasta && h.hasta < hastaIso) ? h.hasta : hastaIso }))
    .filter(p => p.desde <= p.hasta);
  if (!periodos.length && c.choferId && c.inicio) periodos.push({ desde: c.inicio > desdeVentanaIso ? c.inicio : desdeVentanaIso, hasta: hastaIso });
  let diasOcupado = 0;
  periodos.forEach(p => { diasOcupado += days(parse(p.desde), parse(p.hasta)) + 1; });
  diasOcupado = Math.min(dias, diasOcupado);
  return Math.round((diasOcupado / dias) * 100);
}
export function utilizacionFlota(dias) {
  return activeCars().map(c => ({ c, pct: utilizacionAuto(c, dias) })).sort((a, b) => a.pct - b.pct);
}
export function flujoCajaSemanal(semanas, carId) {
  const egresoSemanal = S.gastosrecurrentes.filter(g => g.activo).reduce((a, g) => a + (+g.montoMensual || 0), 0) / 4.33;
  const activos = activeCars().filter(c => isContract(c) && c.choferId && c.tipo !== 'financiado' && (!carId || c.id === carId));
  const ingresoSemanal = activos.reduce((a, c) => a + (+c.monto || 0), 0);
  const hoy = today();
  const puntuales = vigentes().concat(S.mantenimientos).filter(g => g.fecha && parse(g.fecha) > hoy && (+g.costo || 0) > 0);
  const out = [];
  for (let i = 0; i < semanas; i++) {
    const desdeSem = new Date(hoy); desdeSem.setDate(desdeSem.getDate() + i * 7);
    const hastaSem = new Date(hoy); hastaSem.setDate(hastaSem.getDate() + (i + 1) * 7);
    const egresoPuntual = carId ? 0 : puntuales.filter(g => { const f = parse(g.fecha); return f >= desdeSem && f < hastaSem; }).reduce((a, g) => a + (+g.costo || 0), 0);
    const egreso = (carId ? 0 : egresoSemanal) + egresoPuntual;
    out.push({ semana: i + 1, ingreso: ingresoSemanal, egreso, egresoPuntual, neto: ingresoSemanal - egreso });
  }
  return out;
}
export function flujoCajaSemanalUSD(semanas) {
  const activos = activeCars().filter(c => isContract(c) && c.choferId && c.tipo === 'financiado');
  const ingresoSemanal = activos.reduce((a, c) => a + (+c.monto || 0), 0);
  const out = [];
  for (let i = 0; i < semanas; i++) out.push({ semana: i + 1, ingreso: ingresoSemanal });
  return out;
}
export function tableroSemanal() {
  const hoy = today();
  const desde = new Date(hoy); desde.setDate(desde.getDate() - 7);
  const desdeIso = iso(desde), hastaIso = iso(hoy);
  return activeCars().filter(c => c.choferId && isContract(c)).map(c => {
    return Object.assign(filaTablero(c, rentabilidadAuto(c), desdeIso, hastaIso), { deuda: calc(c).debt });
  });
}
// Los totales del tablero. Los financiados van aparte: sus gastos son en pesos y sus cuotas en dólares, no se resta una cosa de la otra.
export function totalesTablero(L = tableroSemanal()) {
  const aparte = L.filter(x => x.neto == null);
  return { neto: sumarNetos(L), aparte, cuotas: aparte.reduce((a, x) => a + x.cobradoUSD, 0), gastosAparte: aparte.reduce((a, x) => a + x.gasto, 0) };
}
export function contratoVencimiento(c) {
  // Financiado: el contrato dura lo que el plan de cuotas (fin estimado), no la
  // vigencia de 12 meses del alquiler. Si todavía no hay cuotas cargadas, no hay fecha.
  if (c.tipo === 'financiado') {
    const fin = finFinanciado(c);
    return fin ? iso(fin) : null;
  }
  const hist = c.contratoHistorial || [];
  const desde = hist.length ? hist[hist.length - 1].fecha : c.inicio;
  if (!desde) return null;
  const meses = settings.vigenciaContratoAlquilerMeses;
  const venc = parse(desde);
  venc.setMonth(venc.getMonth() + (meses || 12));
  return iso(venc);
}
export function alertaService(c) {
  const km = +c.km || 0, prox = +c.proximoServiceKm || 0;
  if (!prox) return null;
  const restante = prox - km;
  if (restante <= 0) return { cls: 'bad', d: -1, t: 'Service vencido (' + km.toLocaleString('es-AR') + ' km)' };
  if (restante <= 1000) return { cls: 'warn', d: 7, t: 'Service en ' + restante.toLocaleString('es-AR') + ' km' };
  if (restante <= 3000) return { cls: 'soft', d: 20, t: 'Service en ' + restante.toLocaleString('es-AR') + ' km' };
  return null;
}

/* Plan de mantenimiento: [{item, label, intervaloKm, intervaloMeses, ultimoKm, ultimaFecha}] por auto. */
export function planMantenimientoDefault(km, fecha) {
  return MANTENIMIENTO_ITEMS.map(([item, label, intervaloKm, intervaloMeses]) => ({
    item, label, intervaloKm: intervaloKm || null, intervaloMeses: intervaloMeses || null, ultimoKm: +km || 0, ultimaFecha: fecha,
  }));
}
const diasDeAviso = () => ({ warn: settings.avisoWarn, soft: settings.avisoSoft });
const clasificarVencimiento = (restanteKm, restanteDias) => clasificar(restanteKm, restanteDias, diasDeAviso());
// Hay un service cargado de ese ítem. El plan que se arma al crear el auto pone fecha y km
// de hoy, pero eso no es un service: sin un registro, el ítem está "Sin cargar".
export function serviceDeItemCargado(c, item) {
  if (!c || !item) return false;
  return de('mantenimientos', 'carId', c.id).some(m => m.carId === c.id && m.item === item);
}
// La cuenta está en _shared/km-recorridos.js, la misma del bot. En `km` viene de dónde salen los km y la fecha estimada.
export function estadoPlanItem(c, p) {
  if (!serviceDeItemCargado(c, p.item)) return { cls: 'mute', sinDatos: true, restanteKm: null, restanteDias: null };
  return estadoDelPlan(c, p, iso(today()), diasDeAviso());
}
export function estadoGeneralAuto(c) {
  const orden = { ok: 0, soft: 1, warn: 2, bad: 3 };
  let peor = 'ok';
  const marcar = cls => { if (orden[cls] > orden[peor]) peor = cls; };
  VENC.forEach(v => { const s = vs(c[v[0]]); if (s) marcar(s.cls); });
  (c.mantenimientoPlan || []).forEach(p => {
    if (!p.intervaloKm && !p.intervaloMeses) return;
    const e = estadoPlanItem(c, p);
    if (e.sinDatos) return;
    marcar(e.cls);
  });
  if (de('siniestros', 'carId', c.id).some(s => s.carId === c.id && s.estado !== 'cerrado')) marcar('bad');
  if (de('multas', 'carId', c.id).some(m => m.carId === c.id && (m.estado === 'pendiente' || m.estado === 'vencida'))) marcar('warn');
  return peor;
}
export function textoRestante(e) {
  if (e.sinDatos) return 'Sin cargar';
  if (e.cls === 'ok') return 'Al día';
  if (e.cls === 'bad') return 'Vencido';
  const partes = [];
  if (e.restanteKm != null && e.restanteKm > 0) partes.push(e.restanteKm.toLocaleString('es-AR') + ' km');
  if (e.restanteDias != null && e.restanteDias > 0) partes.push(e.restanteDias + ' d');
  return 'En ' + (partes.join(' / ') || 'breve');
}
export function textoEstadoItem(label, e) {
  if (e.sinDatos) return 'Sin cargar';
  if (e.cls === 'bad') return label + ' vencido';
  const partes = [];
  if (e.restanteKm != null && e.restanteKm > 0) partes.push(e.restanteKm.toLocaleString('es-AR') + ' km');
  if (e.restanteDias != null && e.restanteDias > 0) partes.push(e.restanteDias + ' d');
  return label + ' en ' + (partes.join(' / ') || 'breve');
}
const CLS_ORDEN = { bad: 0, warn: 1, soft: 2, ok: 3 };
export function peorItemMantenimiento(c) {
  let peor = null;
  (c.mantenimientoPlan || []).forEach(p => {
    if (!p.intervaloKm && !p.intervaloMeses) return;
    const e = estadoPlanItem(c, p);
    if (e.sinDatos || e.cls === 'ok') return;
    if (!peor || CLS_ORDEN[e.cls] < CLS_ORDEN[peor.e.cls]) peor = { p, e };
  });
  if (!peor) return null;
  return { cls: peor.e.cls, t: textoEstadoItem(peor.p.label || peor.p.item, peor.e), item: peor.p.item };
}
export function agendaMantenimiento() {
  const out = [];
  activeCars().forEach(c => {
    (c.mantenimientoPlan || []).forEach(p => {
      if (!p.intervaloKm && !p.intervaloMeses) return;
      const e = estadoPlanItem(c, p);
      if (e.sinDatos || e.cls === 'ok' || e.cls === 'soft') return;
      out.push({ c, p, e, t: textoEstadoItem(p.label || p.item, e) });
    });
  });
  return out.sort((a, b) => CLS_ORDEN[a.e.cls] - CLS_ORDEN[b.e.cls]);
}
export function fichaTecnica(c) {
  const porItem = {};
  de('mantenimientos', 'carId', c.id).filter(m => m.carId === c.id && (m.marca || m.especificacion)).forEach(m => {
    const cur = porItem[m.item];
    if (!cur || m.fecha > cur.fecha) porItem[m.item] = m;
  });
  return Object.values(porItem).map(m => {
    const planItem = (c.mantenimientoPlan || []).find(p => p.item === m.item);
    return { item: m.item, label: m.label || (planItem && planItem.label) || m.item, marca: m.marca, especificacion: m.especificacion, fecha: m.fecha };
  }).sort((a, b) => String(a.label).localeCompare(String(b.label)));
}
export function mantenimientoVencidosCount() {
  let n = 0;
  activeCars().forEach(c => (c.mantenimientoPlan || []).forEach(p => {
    if (!p.intervaloKm && !p.intervaloMeses) return;
    const e = estadoPlanItem(c, p);
    if (!e.sinDatos && e.cls === 'bad') n++;
  }));
  return n;
}
export function garantiasPorVencer() {
  const out = [];
  S.mantenimientos.forEach(m => {
    if (!m.garantiaMeses && !m.garantiaKm) return;
    const c = carById(m.carId);
    if (!c || c.vendido) return;
    let restanteDias = null, restanteKm = null;
    if (m.garantiaMeses) { const venc = parse(m.fecha); venc.setMonth(venc.getMonth() + (+m.garantiaMeses)); restanteDias = days(today(), venc); }
    if (m.garantiaKm) restanteKm = (+m.km || 0) + (+m.garantiaKm) - (+c.km || 0);
    const cls = clasificarVencimiento(restanteKm, restanteDias);
    if (cls === 'ok') return;
    out.push({ m, c, cls, restanteKm, restanteDias });
  });
  return out.sort((a, b) => CLS_ORDEN[a.cls] - CLS_ORDEN[b.cls]);
}
export function rankingTalleresMantenimiento() {
  const porTaller = {};
  S.mantenimientos.filter(m => m.proveedorId).forEach(m => {
    if (!porTaller[m.proveedorId]) porTaller[m.proveedorId] = { proveedorId: m.proveedorId, cantidad: 0, total: 0 };
    porTaller[m.proveedorId].cantidad++; porTaller[m.proveedorId].total += (+m.costo || 0);
  });
  return Object.values(porTaller).map(x => {
    const p = de('proveedores', 'id', x.proveedorId)[0];
    return Object.assign(x, { nombre: p ? p.nombre : 'Proveedor eliminado' });
  }).sort((a, b) => b.total - a.total);
}
export function rankingItemsMantenimiento() {
  const porItem = {};
  S.mantenimientos.forEach(m => {
    const k = m.item || 'otro';
    if (!porItem[k]) porItem[k] = { item: k, label: m.label || k, cantidad: 0, total: 0 };
    porItem[k].cantidad++; porItem[k].total += (+m.costo || 0);
  });
  return Object.values(porItem).sort((a, b) => b.total - a.total);
}
export function proporcionMantenimiento() {
  const preventivo = S.mantenimientos.filter(m => m.tipo !== 'correctivo').length;
  const correctivo = S.mantenimientos.filter(m => m.tipo === 'correctivo').length;
  return { preventivo, correctivo, total: preventivo + correctivo };
}
export function gastoMantenimientoDelMes(offsetMeses) {
  const t = today();
  const d = new Date(t.getFullYear(), t.getMonth() - offsetMeses, 1);
  const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  return S.mantenimientos.filter(m => (m.fecha || '').slice(0, 7) === key).reduce((a, m) => a + (+m.costo || 0), 0);
}
// El depósito son los pagos, las devoluciones y los descuentos por multa o siniestro (ver _shared/depositos.js).
// Con tipo 'semana_adelantada', la semana adelantada.
const esDeTipo = (x, tipo) => (tipo === 'semana_adelantada' ? x.tipo === tipo : esMovimientoDeposito(x));
export function depositosDeChofer(driverId, tipo) {
  return de('depositos', 'driverId', driverId).filter(x => x.driverId === driverId && esDeTipo(x, tipo)).sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
}
export const desgloseDepositoChofer = driverId => desgloseDeposito(depositosDeChofer(driverId));
// Puede dar negativo si alguna vez se devolvió de más: para lo que hay a favor, aFavorDeposito().
export function saldoDeposito(driverId, tipo) {
  if (tipo === 'semana_adelantada') return depositosDeChofer(driverId, tipo).reduce((a, x) => a + (+x.monto || 0), 0);
  return desgloseDepositoChofer(driverId).custodia;
}
// Movimientos que parecen cargados dos veces. Los descuentos por multa o siniestro no se miran (dos iguales pueden
// ser dos multas distintas), ni las partes de una misma salida repartida entre contratos.
export function gruposDuplicadosLedger(driverId, tipo) {
  const grupos = {};
  depositosDeChofer(driverId, tipo).filter(x => (tipo === 'semana_adelantada' ? !x.paymentId : esPagoODevolucion(x)) && !x.grupoReparto).forEach(x => {
    const key = x.fecha + '|' + x.monto + '|' + (x.medio || '');
    (grupos[key] = grupos[key] || []).push(x);
  });
  return Object.values(grupos).filter(g => g.length > 1);
}
export function saldoSemanaAdelantada(driverId) {
  return saldoDeposito(driverId, 'semana_adelantada');
}
export function semanaAdelantadaConsumida(driverId) {
  return de('cars', 'choferId', driverId).filter(c => c.choferId === driverId && isContract(c)).reduce((a, c) => a + (calc(c).adelantoAplicado || 0), 0);
}
export function semanaAdelantadaDisponible(driverId) {
  return Math.max(0, saldoSemanaAdelantada(driverId) - semanaAdelantadaConsumida(driverId));
}
export function saludDeDatos() {
  const items = [];
  activeCars().forEach(c => {
    const faltaSeg = seguroPaga(c) !== 'chofer' && !(+c.seguroMensual > 0);
    if (faltaSeg || !(+c.patenteMensual > 0)) {
      items.push({ tipo: 'car', id: c.id, grupo: 'gastofijo', texto: (c.patente || 'Auto') + ': falta el monto mensual de ' + (faltaSeg && !(+c.patenteMensual > 0) ? 'seguro y patente' : faltaSeg ? 'seguro' : 'patente') });
    }
  });
  activeCars().filter(c => !c.seguro).forEach(c => items.push({ tipo: 'car', id: c.id, grupo: 'sinseguro', texto: (c.patente || 'Auto') + ': falta la fecha de vencimiento del seguro' }));
  // Vendidos que siguen con chofer o contrato, y autos asignados a choferes inactivos.
  S.cars.filter(c => c.vendido && (c.choferId || isContract(c))).forEach(c => items.push({ tipo: 'car', id: c.id, grupo: 'estado', texto: (c.patente || 'Auto') + ': está vendido pero sigue ' + (c.choferId ? 'con chofer (' + driverName(c.choferId) + ')' : 'como ' + TIPOS[c.tipo]) }));
  S.cars.filter(c => !c.vendido && c.choferId).forEach(c => { const d = de('drivers', 'id', c.choferId)[0]; if (d && d.inactivo) items.push({ tipo: 'car', id: c.id, grupo: 'estado', texto: (c.patente || 'Auto') + ': asignado a ' + (d.nombre || 'un chofer') + ', que está inactivo' }); });
  // Estado y chofer que no cierran (la disponibilidad y los cobros dependen de esto).
  const haceDias = n => { const f = today(); f.setDate(f.getDate() - n); return iso(f); };
  const desde60 = haceDias(60);
  S.cars.filter(c => !c.vendido).forEach(c => {
    const pat = c.patente || 'Auto';
    if (!isContract(c) && c.choferId) items.push({ tipo: 'car', id: c.id, grupo: 'estado', texto: pat + ': figura ' + (TIPOS[c.tipo] || c.tipo) + ' pero tiene chofer asignado (' + driverName(c.choferId) + ')' });
    if (isContract(c) && !c.choferId) items.push({ tipo: 'car', id: c.id, grupo: 'estado', texto: pat + ': figura ' + TIPOS[c.tipo] + ' pero no tiene ' + (c.tipo === 'financiado' ? 'comprador' : 'chofer') + ' asignado' });
    if (isContract(c) && c.choferId && (!(+c.monto > 0) || !c.inicio)) items.push({ tipo: 'car', id: c.id, grupo: 'estado', texto: pat + ': contrato sin ' + [!(+c.monto > 0) ? 'monto' : '', !c.inicio ? 'fecha de inicio' : ''].filter(Boolean).join(' ni ') });
    if (!isContract(c) || !c.choferId) {
      const rec = de('multas', 'carId', c.id).filter(m => m.carId === c.id && m.fecha >= desde60).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
      if (rec.length) items.push({ tipo: 'car', id: c.id, grupo: 'estado', texto: pat + ': figura ' + (TIPOS[c.tipo] || c.tipo) + ' sin ' + (c.tipo === 'financiado' ? 'comprador' : 'chofer') + ' pero tiene ' + (rec.length === 1 ? 'una multa' : rec.length + ' multas') + ' reciente' + (rec.length === 1 ? '' : 's') + ' (' + fdate(rec[0].fecha) + '): ¿está alquilado?' });
    }
  });
  // Errores de tipeo en marca, modelo o color (se proponen; se corrigen con un botón).
  S.cars.forEach(c => erroresDeTexto(c).forEach(e => items.push({ tipo: 'texto', id: c.id, campo: e.campo, despues: e.despues, texto: (c.patente || 'Auto') + ': ' + e.campo + ' "' + e.antes + '" → "' + e.despues + '"' })));
  const huerfanos = S.payments.filter(p => p.carId && !S.cars.some(c => c.id === p.carId)).length;
  if (huerfanos) items.push({ tipo: 'sistema', texto: huerfanos + ' cobro' + (huerfanos === 1 ? '' : 's') + ' con un auto que ya no existe' });
  S.drivers.forEach(d => {
    ['garantia', 'semana_adelantada'].forEach(tipo => {
      const dup = gruposDuplicadosLedger(d.id, tipo);
      if (dup.length) items.push({ tipo: 'driver', id: d.id, texto: (d.nombre || 'Chofer') + ': ' + dup.length + ' posible' + (dup.length === 1 ? '' : 's') + ' movimiento' + (dup.length === 1 ? '' : 's') + ' duplicado' + (dup.length === 1 ? '' : 's') + ' de ' + (tipo === 'garantia' ? 'depósito' : 'semana adelantada') });
    });
  });
  return items;
}
/* Depósitos en custodia: la única cuenta del total (Inicio, Reportes, Patrimonio y la pantalla Depósitos en custodia).
   `custodia` es lo que la empresa les debe a los choferes de la lista, también a los inactivos. Se mira chofer por chofer: un
   saldo negativo cuenta como 0 y no resta de lo de los demás (`negativos`; `deMas` es cuánto suman, en positivo).
   Los movimientos sin chofer, o de uno que ya no está en la app, no entran: van en `huerfanos`, con la misma cuenta.
   `movimientos` son todos los del grupo; `enCustodia`, los que suman exactamente `custodia`. */
export function depositosEnCustodia() {
  const conFicha = new Set((S.drivers || []).map(d => d.id)), porChofer = new Map();
  (S.depositos || []).filter(esMovimientoDeposito).forEach(m => {
    const k = m.driverId || '';
    if (porChofer.has(k)) porChofer.get(k).push(m); else porChofer.set(k, [m]);
  });
  const filas = [...porChofer].map(([driverId, movimientos]) => ({ driverId, movimientos, saldo: desgloseDeposito(movimientos).custodia }));
  const cent = n => Math.round(n * 100) / 100;
  const grupo = L => {
    const movimientos = L.flatMap(x => x.movimientos), negativos = L.filter(x => x.saldo < 0);
    return { ...desgloseDeposito(movimientos), custodia: cent(L.reduce((a, x) => a + aFavorDeposito(x.saldo), 0)), deMas: cent(negativos.reduce((a, x) => a - x.saldo, 0)),
      movimientos, enCustodia: L.filter(x => x.saldo >= 0).flatMap(x => x.movimientos), negativos, conSaldo: L.filter(x => x.saldo > 0).map(x => x.driverId) };
  };
  return { ...grupo(filas.filter(x => conFicha.has(x.driverId))), huerfanos: grupo(filas.filter(x => !conFicha.has(x.driverId))) };
}
export const totalDepositosFlota = () => depositosEnCustodia().custodia;
export function totalSemanaAdelantadaFlota() {
  return activeDrivers().reduce((a, d) => a + semanaAdelantadaDisponible(d.id), 0);
}
export function semanaAdelantadaDeChofer(driverId) {
  return depositosDeChofer(driverId, 'semana_adelantada');
}
export function comprobantesPortalPendientes(d) {
  return ((d && d.comprobantesPortal) || []).filter(x => !x.revisado);
}
export function multasPendientesChofer(driverId) {
  // Las que ya se sumaron a la deuda del alquiler (descontada) o se cobraron del depósito no se cuentan de nuevo.
  return de('multas', 'choferId', driverId).filter(m => m.choferId === driverId && esMultaConDeuda(m)).reduce((a, m) => a + (+m.monto || 0), 0);
}
export function puntosLicencia(driverId) {
  const desde = new Date(); desde.setMonth(desde.getMonth() - (settings.puntosVigenciaMeses || 24));
  const desdeIso = iso(desde);
  return de('multas', 'choferId', driverId).filter(m => m.choferId === driverId && m.fecha >= desdeIso && m.resultadoDescargo !== 'aceptado').reduce((a, m) => a + (+m.puntos || 0), 0);
}
export function alertaFotoControl(c) {
  const fotos = (c.files || []).filter(f => !f.link && f.cat === 'fotos');
  if (!fotos.length) return null;
  const ultima = fotos.reduce((a, f) => (f.fecha > a ? f.fecha : a), fotos[0].fecha);
  const restante = settings.fotoControlDias - days(parse(ultima), today());
  const cls = clasificarVencimiento(null, restante);
  if (cls === 'ok') return null;
  return { cls, restante };
}
export function kmUltimaSemana(c) {
  const hist = kmHistorialAjustado(c);
  if (hist.length < 2) return null;
  const ultima = hist[hist.length - 1];
  const dLimite = parse(ultima.fecha); dLimite.setDate(dLimite.getDate() - 7);
  const fechaLimite = iso(dLimite);
  const anterior = [...hist].reverse().find(h => h.fecha <= fechaLimite) || hist[0];
  const dias = days(parse(anterior.fecha), parse(ultima.fecha));
  if (dias <= 0) return null;
  return Math.round(((+ultima.km || 0) - (+anterior.km || 0)) / dias * 7);
}
export function sugerirAptoFinanciar(driverId) {
  const score = driverScore(driverId);
  const hist = carHistoryForDriver(driverId);
  const desde = hist.reduce((min, h) => (!min || h.desde < min ? h.desde : min), null);
  const antiguedadDias = desde ? days(parse(desde), today()) : 0;
  const sancionesRecientes = de('sanciones', 'driverId', driverId).some(s => s.driverId === driverId && days(parse(s.fecha), today()) <= 180);
  return { cumple: score != null && score >= 80 && antiguedadDias >= 90 && !sancionesRecientes, score, antiguedadDias, sancionesRecientes };
}
// Avisos ya ordenados: sin repetidos, agrupados y con gravedad (urgente / importante / info).
export const alerts = () => enPasada('alerts', () => agruparAlertas(_alerts()));
export const alertasCrudas = () => enPasada('alertasCrudas', _alerts);
export const gravedadDe = a => (a.cls === 'bad' ? 'urgente' : a.cls === 'warn' ? 'importante' : 'info');
const ORDEN_GRAV = { urgente: 0, importante: 1, info: 2 };
const ORDEN_CLS = { bad: 0, warn: 1, soft: 2, info: 3, ok: 4 };
// Motivos de atraso de un chofer, del más grave al más leve: se muestra uno solo por chofer.
const MOTIVOS_CHOFER = ['Chofer en riesgo por atrasos', 'Posible chofer inactivo', 'Posible comprador inactivo', 'Sin cobro cargado esta semana', 'Empezó a atrasarse'];
function agruparAlertas(L) {
  const out = [], porChofer = new Map(), porMultas = new Map(), porMant = new Map(), faltantes = [];
  const agregar = (M, k, a) => { if (!M.has(k)) M.set(k, []); M.get(k).push(a); };
  for (const a of L) {
    if (a.sub === 'Dato faltante para la rentabilidad') { faltantes.push(a); continue; }
    if (MOTIVOS_CHOFER.includes(a.sub)) {
      const choferId = a.kind === 'driver' ? a.id : ((carById(a.id) || {}).choferId || '');
      if (choferId) { agregar(porChofer, choferId, a); continue; }
    }
    // Mantenimiento: todos los ítems vencidos o por vencer de un auto van en una sola tarjeta.
    if (/^car:[^:]+:mant:/.test(a.key || '')) { agregar(porMant, a.id, a); continue; }
    if (a.kind === 'multa') {
      const m = de('multas', 'id', a.id)[0];
      agregar(porMultas, a.carId + '|' + ((m && m.fechaLimitePago) || (m && m.fecha) || ''), a); continue;
    }
    out.push(a);
  }
  porChofer.forEach((G, choferId) => {
    if (G.length === 1) { out.push(G[0]); return; }
    G.sort((x, y) => MOTIVOS_CHOFER.indexOf(x.sub) - MOTIVOS_CHOFER.indexOf(y.sub));
    const p = G[0], car = S.cars.find(c => c.choferId === choferId && !c.vendido);
    out.push(Object.assign({}, p, {
      who: (driverName(choferId) || p.who) + (car && car.patente ? ' · ' + car.patente : ''), kind: 'driver', id: choferId,
      // "Sin cobros hace N días" y "Hace N días que no se carga un cobro" dicen lo mismo: queda uno.
      t: [...new Set(G.filter(x => !(x.sub === 'Sin cobro cargado esta semana' && G.some(y => /^Posible (chofer|comprador) inactivo$/.test(y.sub)))).map(x => x.t))].join(' · '), key: 'grupo:chofer:' + choferId, grupo: G,
      cls: G.map(x => x.cls).sort((x, y) => ORDEN_CLS[x] - ORDEN_CLS[y])[0], d: Math.min(...G.map(x => x.d)),
    }));
  });
  porMultas.forEach((G, k) => {
    if (G.length === 1) { out.push(G[0]); return; }
    const total = G.reduce((s2, a) => s2 + (+((de('multas', 'id', a.id)[0] || {}).monto) || 0), 0);
    const carId = k.split('|')[0];
    out.push(Object.assign({}, G[0], {
      sub: G.length + ' multas pendientes de pago · total ' + money(total), key: 'grupo:multas:' + k, grupo: G,
      accion: "ui.muAuto='" + carId + "';goMas('multas')",
      cls: G.map(x => x.cls).sort((x, y) => ORDEN_CLS[x] - ORDEN_CLS[y])[0], d: Math.min(...G.map(x => x.d)),
    }));
  });
  porMant.forEach((G, carId) => {
    if (G.length === 1) { out.push(G[0]); return; }
    G.sort((x, y) => ORDEN_CLS[x.cls] - ORDEN_CLS[y.cls] || x.d - y.d);
    const vencidos = G.filter(x => x.cls === 'bad').length;
    out.push(Object.assign({}, G[0], {
      sub: 'Mantenimiento: ' + G.length + (G.length === 1 ? ' ítem' : ' ítems') + (vencidos ? ' (' + vencidos + (vencidos === 1 ? ' vencido)' : ' vencidos)') : ''),
      t: vencidos ? vencidos + (vencidos === 1 ? ' vencido' : ' vencidos') : G.length + ' por vencer', key: 'grupo:mant:' + carId, grupo: G,
      accion: "carForm('" + carId + "');setTimeout(()=>setTabAuto('mant'),0)",
      cls: G[0].cls, d: Math.min(...G.map(x => x.d)),
    }));
  });
  if (faltantes.length) {
    out.push({ who: faltantes.length + (faltantes.length === 1 ? ' auto' : ' autos') + ' sin monto de seguro o patente', sub: 'Dato faltante para la rentabilidad',
      kind: 'sistema', id: '', key: 'grupo:gastofijo', d: 25, cls: 'soft', t: 'Ver la lista en Salud de los datos', accion: "goMas('saluddatos')", grupo: faltantes });
  }
  return out.map(a => Object.assign(a, { gravedad: gravedadDe(a) }))
    .sort((a, b) => ORDEN_GRAV[a.gravedad] - ORDEN_GRAV[b.gravedad] || a.d - b.d);
}
// Seguro vencido pospuesto: solo vale si es por 2 días como máximo (los "Resuelto 30 días" de antes no lo esconden).
function seguroPospuestoCorto(key) {
  const h = snoozedHasta(key); if (!h) return false;
  const lim = today(); lim.setDate(lim.getDate() + 2);
  return h <= iso(lim);
}
function _alerts() {
  const out = [];
  activeCars().forEach(c => VENC.forEach(([k, l]) => {
    const s = vs(c[k]); if (!s) return;
    const key = 'car:' + c.id + ':' + k;
    // Un seguro vencido no se puede esconder más de 2 días: hay que actualizar la póliza.
    if (k === 'seguro' && s.d < 0 && !s.dudosa) { if (seguroPospuestoCorto(key)) return; } else if (isSnoozed(key)) return;
    // Seguro por vencer que paga la empresa: recordar pedir y comparar cotizaciones.
    if (k === 'seguro' && s.d <= 30 && seguroPaga(c) !== 'chofer') {
      const n = (c.cotizacionesSeguro || []).length;
      out.push(Object.assign({ who: c.patente || 'Auto sin patente', sub: 'Seguro: renovación', kind: 'car', id: c.id, key }, s, { t: s.t + ' · ' + (n ? n + (n === 1 ? ' cotización cargada' : ' cotizaciones cargadas') : 'pedí cotizaciones') }));
      return;
    }
    const sv = k === 'vtv' && s.d <= 30 ? Object.assign({}, s, { t: s.t + textoTurnoVtv(c) }) : s;
    out.push(Object.assign({ who: c.patente || 'Auto sin patente', sub: l, kind: 'car', id: c.id, key }, sv));
  }));
  activeCars().forEach(c => {
    if (!c.choferId || !isContract(c)) return;
    const s = vs(contratoVencimiento(c)); if (!s || s.cls === 'ok') return;
    const key = 'car:' + c.id + ':contrato'; if (isSnoozed(key)) return;
    out.push(Object.assign({ who: c.patente || 'Auto sin patente', sub: 'Contrato para renovar', kind: 'car', id: c.id, key }, s));
  });
  (() => {
    const saldo = (settings.autoseguroFondo || []).reduce((a, x) => a + (+x.monto || 0), 0);
    if (saldo >= (settings.autoseguroUmbralAviso || 0)) return;
    const key = 'autoseguro:saldo'; if (isSnoozed(key)) return;
    out.push({ who: 'Fondo de autoseguro', sub: 'Saldo bajo', kind: 'autoseguro', id: 'autoseguro', key, d: 0, cls: saldo < 0 ? 'bad' : 'warn', t: money(saldo) });
  })();
  activeCars().forEach(c => {
    (c.mantenimientoPlan || []).forEach(p => {
      if (!p.intervaloKm && !p.intervaloMeses) return;
      const e = estadoPlanItem(c, p); if (e.sinDatos || e.cls === 'ok') return;
      const key = 'car:' + c.id + ':mant:' + p.item; if (isSnoozed(key)) return;
      const d = e.cls === 'bad' ? -1 : (e.restanteDias != null ? e.restanteDias : (e.cls === 'warn' ? 7 : 20));
      out.push({ who: c.patente || 'Auto sin patente', sub: p.label || p.item, kind: 'car', id: c.id, key, d, cls: e.cls, t: textoEstadoItem(p.label || p.item, e) });
    });
  });
  activeDrivers().forEach(d => {
    const s = vs(d.licVenc); if (!s) return;
    const key = 'driver:' + d.id + ':lic'; if (isSnoozed(key)) return;
    out.push(Object.assign({ who: d.nombre, sub: 'Licencia', kind: 'driver', id: d.id, key }, s));
  });
  activeDrivers().forEach(d => {
    const s = vs(d.antecedentesVenc); if (!s) return;
    const key = 'driver:' + d.id + ':antecedentes'; if (isSnoozed(key)) return;
    out.push(Object.assign({ who: d.nombre, sub: 'Certificado de antecedentes', kind: 'driver', id: d.id, key }, s));
  });
  S.multas.filter(m => m.estado === 'pendiente' || m.estado === 'vencida').forEach(m => {
    const s = vs(m.fechaLimitePago); if (!s) return;
    const key = 'multa:' + m.id; if (isSnoozed(key)) return;
    const auto = carById(m.carId);
    // Asignada a un chofer y todavía no vencida: el aviso dice a quién cobrársela antes del recargo.
    const aCobrar = m.choferId && !m.descontada && !m.descontadaDeposito && !s.dudosa && s.d >= 0 ? ' · cobrásela a ' + driverName(m.choferId) + ' antes del recargo' : '';
    out.push(Object.assign({ who: (auto && auto.patente) || 'Auto', sub: 'Multa pendiente de pago' + (m.numeroActa ? ' · acta ' + m.numeroActa : '') + aCobrar + (s.dudosa ? ' · vencimiento cargado: ' + fdate(m.fechaLimitePago) : ''), kind: 'multa', id: m.id, carId: m.carId, key }, s));
  });
  activeDrivers().forEach(d => {
    const objetivo = +d.depositoObjetivo || 0; if (!objetivo) return;
    const saldo = saldoDeposito(d.id);
    const umbral = objetivo * (settings.depositoAvisoPct / 100);
    if (saldo >= umbral) return;
    const key = 'driver:' + d.id + ':deposito'; if (isSnoozed(key)) return;
    out.push({ who: d.nombre, sub: 'Depósito de garantía bajo', kind: 'driver', id: d.id, key, d: 0, cls: saldo <= 0 ? 'bad' : 'warn', t: 'Depósito: ' + textoSaldoDeposito(desgloseDepositoChofer(d.id), money) + (saldo < 0 ? ' · objetivo ' : ' de ') + money(objetivo) });
  });
  activeDrivers().forEach(d => {
    const objetivo = +d.depositoObjetivo || 0; if (!objetivo) return;
    const saldo = saldoDeposito(d.id);
    if (saldo >= objetivo || saldo < objetivo * 0.9) return;
    const key = 'driver:' + d.id + ':depositocasi'; if (isSnoozed(key)) return;
    out.push({ who: d.nombre, sub: 'Depósito casi completo', kind: 'driver', id: d.id, key, d: 20, cls: 'soft', t: 'Falta ' + money(objetivo - saldo) + ' para el objetivo' });
  });
  activeDrivers().forEach(d => {
    const pend = seguroPendiente(d.id); if (!pend) return;
    const desde = seguroPendienteDesde(d.id); if (!desde) return;
    const dias = days(parse(desde), today()); if (dias < 7) return;
    const key = 'driver:' + d.id + ':seguro'; if (isSnoozed(key)) return;
    out.push({ who: d.nombre, sub: 'Seguro sin pagar', kind: 'driver', id: d.id, key, d: 0, cls: dias >= 30 ? 'bad' : 'warn', t: money(pend) + ' desde el ' + fdate(desde) });
  });
  activeDrivers().forEach(d => {
    const e = estadoPlan(d); if (!e || e.alDia) return;
    const key = 'driver:' + d.id + ':plan'; if (isSnoozed(key)) return;
    const m = n => (e.p.moneda === 'USD' ? moneyUSD(n) : money(n));
    out.push({ who: d.nombre, sub: 'Plan de pagos atrasado', kind: 'driver', id: d.id, key, d: 0, cls: 'bad', t: m(e.atraso) + ' atrasado' });
  });
  activeDrivers().forEach(d => {
    const n = (d.docsPortal || []).filter(x => !x.revisado && !x.rechazado).length;
    if (!n) return;
    const key = 'driver:' + d.id + ':docsportal'; if (isSnoozed(key)) return;
    out.push({ who: d.nombre, sub: 'Documento subido desde el portal', kind: 'driver', id: d.id, key, d: 0, cls: 'warn', t: n + ' para revisar' });
  });
  activeDrivers().forEach(d => {
    const n = comprobantesPortalPendientes(d).length;
    if (!n) return;
    const key = 'driver:' + d.id + ':comprobantes'; if (isSnoozed(key)) return;
    out.push({ who: d.nombre, sub: 'Comprobante subido desde el portal', kind: 'driver', id: d.id, key, d: 0, cls: 'warn', t: n + ' sin revisar' });
  });
  activeDrivers().forEach(d => {
    const pend = multasPendientesChofer(d.id);
    if (pend < settings.multaUmbral) return;
    const key = 'driver:' + d.id + ':multaumbral'; if (isSnoozed(key)) return;
    out.push({ who: d.nombre, sub: 'Multas acumuladas superan el límite', kind: 'driver', id: d.id, key, d: 0, cls: 'bad', t: money(pend) + ' en multas pendientes' });
  });
  activeDrivers().forEach(d => {
    const pts = puntosLicencia(d.id);
    if (pts < settings.puntosLimite) return;
    const key = 'driver:' + d.id + ':puntoslicencia'; if (isSnoozed(key)) return;
    out.push({ who: d.nombre, sub: 'Puntos de licencia acumulados', kind: 'driver', id: d.id, key, d: 0, cls: 'bad', t: pts + ' de ' + settings.puntosLimite + ' puntos' });
  });
  activeDrivers().forEach(d => {
    if (!driverEnRiesgo(d.id)) return;
    const key = 'driver:' + d.id + ':riesgo'; if (isSnoozed(key)) return;
    out.push({ who: d.nombre, sub: 'Chofer en riesgo por atrasos', kind: 'driver', id: d.id, key, d: 0, cls: 'bad', t: num1(driverWeeksInfo(d.id).lateWeeks) + ' semanas de atraso' });
  });
  activeCars().forEach(c => {
    const f = alertaFotoControl(c); if (!f) return;
    const key = 'car:' + c.id + ':foto'; if (isSnoozed(key)) return;
    const d = f.cls === 'bad' ? -1 : f.restante;
    out.push({ who: c.patente || 'Auto sin patente', sub: 'Fotos de control', kind: 'car', id: c.id, key, d, cls: f.cls, t: f.cls === 'bad' ? 'Sin fotos hace ' + (-f.restante) + ' d' : 'Actualizar fotos en ' + f.restante + ' d' });
  });
  activeCars().forEach(c => {
    const semanal = kmUltimaSemana(c);
    if (semanal == null || semanal <= settings.kmSemanaEsperado) return;
    const key = 'car:' + c.id + ':sobrekm'; if (isSnoozed(key)) return;
    out.push({ who: c.patente || 'Auto sin patente', sub: 'Sobrekilometraje', kind: 'car', id: c.id, key, d: 20, cls: 'warn', t: semanal.toLocaleString('es-AR') + ' km/semana (esperado ' + settings.kmSemanaEsperado.toLocaleString('es-AR') + ')' });
  });
  repuestosBajoStock().forEach(r => {
    const key = 'repuesto:' + r.id; if (isSnoozed(key)) return;
    const sinStock = (+r.stockActual || 0) <= 0;
    out.push({ who: r.nombre, sub: 'Stock bajo', kind: 'repuesto', id: r.id, key, d: sinStock ? -1 : 15, cls: sinStock ? 'bad' : 'warn', t: (r.stockActual || 0) + ' ' + (r.unidad || 'unidad') + (r.stockActual === 1 ? '' : 's') + ' (mínimo: ' + (r.stockMinimo || 0) + ')' });
  });
  repuestosStockQuieto().forEach(x => {
    const key = 'repuesto:' + x.r.id + ':quieto'; if (isSnoozed(key)) return;
    out.push({ who: x.r.nombre, sub: 'Stock quieto', kind: 'repuesto', id: x.r.id, key, d: 30, cls: 'soft', t: x.dias + ' días sin moverse' });
  });
  activeDrivers().forEach(d => {
    if (d.prospecto) return;
    const cars = de('cars', 'choferId', d.id).filter(c => c.choferId === d.id && isContract(c) && c.inicio && siguePagosEnApp(c));
    if (!cars.length) return;
    const ultimoPago = de('payments', 'choferId', d.id).filter(p => p.choferId === d.id).reduce((max, p) => (!max || p.fecha > max ? p.fecha : max), null);
    const inicioMasViejo = cars.reduce((min, c) => (!min || c.inicio < min ? c.inicio : min), null);
    // Si se pusieron las deudas en cero, se cuenta desde ese día (no desde antes).
    const corte = cars.map(c => (c.corteDeuda && c.corteDeuda.inicio === c.inicio ? c.corteDeuda.fecha : '')).sort().slice(-1)[0] || '';
    const desde = [ultimoPago || inicioMasViejo, corte].filter(Boolean).sort().slice(-1)[0];
    if (!desde) return;
    const diasSinPago = days(parse(desde), today());
    if (diasSinPago < 14) return;
    const key = 'driver:' + d.id + ':inactivo'; if (isSnoozed(key)) return;
    const nuncaCobro = !ultimoPago;
    out.push({ who: d.nombre, sub: 'Posible ' + (cars.some(c => c.tipo !== 'financiado') ? 'chofer' : 'comprador') + ' inactivo', kind: 'driver', id: d.id, key, d: 0, cls: 'bad', t: nuncaCobro ? 'Sin cobros desde el inicio del contrato (' + fdate(inicioMasViejo) + ')' : 'Sin cobros hace ' + diasSinPago + ' días' });
  });
  S.proveedores.filter(p => !p.inactivo && p.deudaPendiente).forEach(p => {
    const key = 'proveedor:' + p.id + ':deuda'; if (isSnoozed(key)) return;
    const s = p.fechaPago ? vs(p.fechaPago) : { d: 0, cls: 'warn', t: 'Pago pendiente', sinFecha: true };
    out.push(Object.assign({ who: p.nombre, sub: 'Cuenta por pagar: ' + money(p.deudaPendiente), kind: 'proveedor', id: p.id, key }, s));
  });
  activeCars().forEach(c => {
    if (c.tipo !== 'disponible' || !c.disponibleDesde) return;
    const dias = days(parse(c.disponibleDesde), today());
    if (dias < settings.autoParadoDias) return;
    const key = 'car:' + c.id + ':parado'; if (isSnoozed(key)) return;
    out.push({ who: c.patente || 'Auto sin patente', sub: 'Auto parado sin generar ingresos', kind: 'car', id: c.id, key, d: 0, cls: 'warn', t: dias + ' días disponible sin asignar' });
  });
  // Tareas: cada uno ve las suyas; el admin ve también las del equipo que se atrasaron.
  const yoEmail = ((S.user && S.user.email) || '').toLowerCase();
  S.recordatorios.filter(r => !r.hecho && r.fecha).forEach(r => {
    const s = vs(r.fecha); if (!s) return;
    const mia = r.asignadoA ? r.asignadoA.toLowerCase() === yoEmail : !r.creadoPor || r.creadoPor.toLowerCase() === yoEmail;
    if (!mia && !(isAdmin() && s.d < 0)) return;
    const key = 'recordatorio:' + r.id; if (isSnoozed(key)) return;
    out.push(Object.assign({ who: r.texto, sub: mia ? 'Tarea' : 'Tarea de ' + String(r.asignadoA || r.creadoPor || '').split('@')[0] + ' atrasada', kind: 'recordatorio', id: r.id, key }, s));
  });
  activeCars().forEach(c => {
    if (!alertaRoturaProbable(c)) return;
    const key = 'car:' + c.id + ':rotura'; if (isSnoozed(key)) return;
    out.push({ who: c.patente || 'Auto sin patente', sub: 'Posible rotura', kind: 'car', id: c.id, key, d: 10, cls: 'warn', t: 'Gasto de mantenimiento en aumento' });
  });
  activeDrivers().forEach(d => {
    if (d.prospecto || !driverCambioPatron(d.id)) return;
    const key = 'driver:' + d.id + ':cambiopatron'; if (isSnoozed(key)) return;
    out.push({ who: d.nombre, sub: 'Empezó a atrasarse', kind: 'driver', id: d.id, key, d: 15, cls: 'soft', t: 'Antes cumplía y ahora tiene atraso' });
  });
  activeCars().forEach(c => {
    if (!autoBajaRentabilidadSostenida(c)) return;
    const key = 'car:' + c.id + ':bajarenta'; if (isSnoozed(key)) return;
    out.push({ who: c.patente || 'Auto sin patente', sub: 'Rentabilidad negativa sostenida', kind: 'car', id: c.id, key, d: 20, cls: 'warn', t: 'Gasta más de lo que cobra hace tiempo' });
  });
  const diasSinCobros = diasSinCobrosGlobal();
  if (diasSinCobros != null && diasSinCobros >= 7) {
    const key = 'sistema:sincobros'; if (!isSnoozed(key)) {
      out.push({ who: 'Sin cobros cargados', sub: 'Recordatorio', kind: 'sistema', id: '', key, d: 0, cls: 'soft', t: 'Hace ' + diasSinCobros + ' días que no se carga ningún cobro' });
    }
  }
  activeCars().forEach(c => {
    if (!c.choferId || !isContract(c) || !siguePagosEnApp(c)) return;
    const ultimoPago = de('payments', 'carId', c.id).filter(p => p.carId === c.id).map(p => p.fecha).sort().slice(-1)[0];
    const corte = c.corteDeuda && c.corteDeuda.inicio === c.inicio ? c.corteDeuda.fecha : '';
    const desde = [ultimoPago || c.inicio, corte].filter(Boolean).sort().slice(-1)[0]; if (!desde) return;
    const diasSinCobro = days(parse(desde), today());
    if (diasSinCobro < 8) return;
    const key = 'car:' + c.id + ':sincobrosemana'; if (isSnoozed(key)) return;
    const nuncaCobro = !ultimoPago;
    out.push({ who: c.patente || 'Auto sin patente', sub: 'Sin cobro cargado esta semana', kind: 'car', id: c.id, key, d: 0, cls: diasSinCobro >= 14 ? 'bad' : 'warn', t: nuncaCobro ? 'Sin cobros desde el inicio del contrato (' + fdate(c.inicio) + ')' : 'Hace ' + diasSinCobro + ' días que no se carga un cobro' });
  });
  activeCars().forEach(c => {
    const faltaSeguro = seguroPaga(c) !== 'chofer' && !(+c.seguroMensual > 0), faltaPatente = !(+c.patenteMensual > 0);
    if (!faltaSeguro && !faltaPatente) return;
    const key = 'car:' + c.id + ':gastofijo'; if (isSnoozed(key)) return;
    const t = faltaSeguro && faltaPatente ? 'Falta el monto mensual de seguro y de patente' : faltaSeguro ? 'Falta el monto mensual de seguro' : 'Falta el monto mensual de patente';
    out.push({ who: c.patente || 'Auto sin patente', sub: 'Dato faltante para la rentabilidad', kind: 'car', id: c.id, key, d: 25, cls: 'soft', t });
  });
  // Autos sin fecha de vencimiento del seguro: un solo aviso con la lista (no se puede controlar lo que no está cargado).
  const sinSeguro = activeCars().filter(c => !c.seguro);
  if (sinSeguro.length && !isSnoozed('flota:sinseguro')) out.push({ who: sinSeguro.length === 1 ? (sinSeguro[0].patente || 'Auto') : sinSeguro.length + ' autos', sub: 'Seguro: sin fecha de vencimiento cargada', kind: 'sistema', id: '', key: 'flota:sinseguro', d: 0, cls: 'warn', t: sinSeguro.length === 1 ? 'Cargá la fecha de vencimiento de la póliza' : sinSeguro.slice(0, 6).map(c => c.patente).join(', ') + (sinSeguro.length > 6 ? '…' : ''), accion: 'segurosView()' });
  out.push(...alertasAuto(), ...alertasControl(), ...alertasPortal(), ...alertasExtra());
  // "Km imposible" y "Sobrekilometraje" del mismo auto cuentan el mismo salto: queda el más concreto.
  const conKmImposible = new Set(out.filter(a => a.sub === 'Km imposible').map(a => a.kind === 'car' ? a.id : ''));
  const avisos = out.filter(a => !(a.sub === 'Sobrekilometraje' && conKmImposible.has(a.id)));
  return avisos.filter(a => {
    const carId = a.kind === 'car' ? a.id : a.kind === 'multa' ? a.carId : null;
    // "Silenciar alertas del auto" no esconde un seguro vencido.
    if (a.key && /:seguro$/.test(a.key) && a.d < 0) return true;
    return !(carId && isSnoozed('car:' + carId + ':all'));
  }).map(a => Object.assign(a, { enTramite: isEnTramite(a.key) })).sort((a, b) => a.d - b.d);
}
export function alertaRoturaProbable(c) {
  const MH = de('mantenimientos', 'carId', c.id).filter(m => m.carId === c.id).sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (MH.length < 3) return false;
  const ultimos = MH.slice(-3).map(m => +m.costo || 0);
  return ultimos[0] > 0 && ultimos[0] < ultimos[1] && ultimos[1] < ultimos[2];
}
export function driverCambioPatron(driverId) {
  const score = driverScore(driverId);
  if (score == null || score < 85) return false;
  const { lateWeeks } = driverWeeksInfo(driverId);
  return lateWeeks >= 1 && lateWeeks < settings.riesgoSemanas;
}
export function autoBajaRentabilidadSostenida(c) {
  if (c.tipo === 'financiado' || !c.inicio) return false;
  if (days(parse(c.inicio), today()) < 90) return false;
  const r = rentabilidadAuto(c);
  return r.neto != null && netoPrincipal(r) < 0;
}
export function diasSinCobrosGlobal() {
  if (!S.payments.length) return null;
  const ultima = S.payments.reduce((max, p) => (!max || p.fecha > max ? p.fecha : max), null);
  return ultima ? days(parse(ultima), today()) : null;
}
// Lo urgente (lo que cuenta el globito de Vencimientos y el Panel).
export const urgent = () => alerts().filter(a => a.gravedad === 'urgente');
export const driverName = id => { const d = de('drivers', 'id', id)[0]; return d ? d.nombre : ''; };
export const carById = id => de('cars', 'id', id)[0];
/* Seguro: quién lo paga ('empresa' = costo propio, 'recupera' = lo paga la empresa y se lo cobra
   al chofer en pesos, 'chofer' = el chofer lo paga por su cuenta). */
export const seguroPaga = c => (c && c.seguroPaga) || 'empresa';
export { esSeguroRecuperable };
export function seguroCargado(driverId) {
  return segurosACargoDe(driverId).reduce((a, g) => a + (+g.costo || 0), 0);
}
export function seguroPagado(driverId) {
  return de('payments', 'choferId', driverId).filter(p => p.tipo === 'seguro' && p.choferId === driverId).reduce((a, p) => a + (+p.monto || 0), 0);
}
export function seguroPendiente(driverId) {
  return Math.max(0, seguroCargado(driverId) - seguroPagado(driverId));
}
/* Fecha del cargo de seguro más viejo que todavía no está pagado (los pagos cubren primero lo más viejo). */
export function seguroPendienteDesde(driverId) {
  let pagado = seguroPagado(driverId);
  const cargos = segurosACargoDe(driverId).slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  for (const g of cargos) { pagado -= +g.costo || 0; if (pagado < 0) return g.fecha; }
  return null;
}
export function saldoAdelantos(driverId) {
  const d = de('drivers', 'id', driverId)[0];
  return ((d && d.adelantos) || []).reduce((a, x) => a + (+x.monto || 0), 0);
}
// Deuda total del chofer: alquiler o cuotas + multas + adelantos + seguro + otras (cada concepto una sola vez).
export function driverDebt(id) {
  const t = deudaPorTipo(id);
  return t.alquiler + t.cuotas + t.multas + t.adelantos + t.seguro + t.otras;
}
// Otras deudas cargadas a mano (daños, franquicia, gastos a cargo…) menos lo cobrado como "Otras deudas".
/* Cuotas / otras deudas (aparte del alquiler): daños, franquicia, algo que el chofer paga en cuotas…
   Cada una puede tener cuotas (opcional): { monto total, cuotas, frecuenciaCuotas: 'semanal'|'mensual', fecha de la 1ª }.
   Sin cuotas, se debe todo desde la fecha (o desde "vence"). Con cuotas, solo lo de las cuotas ya vencidas.
   Se pagan con cobros de tipo 'cargo' (no tocan el alquiler ni al revés), lo más viejo primero. */
export { cuotasDeCargo };
// Un cobro imputado al saldo de un contrato cerrado solo baja ese cargo (ver imputacion-cierre.js).
const cargosDe = driverId => (de('drivers', 'id', driverId)[0] || {}).cargosOtros || [];
const cobrosDe = driverId => de('payments', 'choferId', driverId).filter(p => p.choferId === driverId);
export function otrasPendiente(driverId) {
  return pendienteOtras(cargosDe(driverId), cobrosDe(driverId), iso(today()));
}
// Detalle de cada deuda con lo pagado (lo más viejo primero), las cuotas vencidas y el saldo total.
export function otrasDeudasDetalle(driverId) {
  return detalleOtras(cargosDe(driverId), cobrosDe(driverId), iso(today()));
}
export function otrasSaldoTotal(driverId) {
  return otrasDeudasDetalle(driverId).reduce((a, r) => a + r.saldo, 0);
}
// Desde cuándo se debe cada multa a efectos del atraso: desde que se le asignó con la herramienta,
// si no desde su fecha límite de pago, y si no tiene, desde la infracción.
export const desdeMulta = m => m.asignadaPorFecha || m.fechaLimitePago || m.fecha || '';
const semanasDesde = f => (f ? Math.floor(Math.max(0, days(parse(f), today())) / 7) : 0);
// La deuda separada por tipo, con el atraso (en semanas) de lo más viejo sin pagar de cada tipo.
// Alquiler en pesos y cuotas de financiados en dólares van aparte. "late" es el atraso más grande
// entre los tipos que tienen deuda (para el color de la pastilla "Debe").
export function deudaPorTipo(driverId) {
  const d = de('drivers', 'id', driverId)[0];
  const autos = de('cars', 'choferId', driverId).filter(c => c.choferId === driverId && isContract(c));
  let alquiler = 0, cuotas = 0, lateAlq = 0, lateCuotas = 0;
  autos.forEach(c => { const i = calc(c); if (c.tipo === 'financiado') { cuotas += i.debt; lateCuotas = Math.max(lateCuotas, i.late || 0); } else { alquiler += i.debt; lateAlq = Math.max(lateAlq, i.late || 0); } });
  const multas = multasPendientesChofer(driverId), adelantos = Math.max(0, saldoAdelantos(driverId)), seguro = seguroPendiente(driverId), otras = otrasPendiente(driverId);
  const mp = de('multas', 'choferId', driverId).filter(m => m.choferId === driverId && esMultaConDeuda(m));
  const adelSi = ((d && d.adelantos) || []).filter(x => +x.monto > 0).map(x => ({ desde: x.vence || x.fecha, monto: +x.monto }));
  const adelPagado = -((d && d.adelantos) || []).filter(x => +x.monto < 0).reduce((a, x) => a + (+x.monto || 0), 0);
  const otrasAtraso = atrasoOtras(cargosDe(driverId), cobrosDe(driverId), iso(today()));
  const atraso = {
    alquiler: alquiler > 0 ? lateAlq : 0, cuotas: cuotas > 0 ? lateCuotas : 0,
    multas: multas > 0 ? semanasDesde(mp.map(desdeMulta).filter(Boolean).sort()[0]) : 0,
    adelantos: adelantos > 0 ? semanasDesde(desdeImpago(adelSi, adelPagado)) : 0,
    seguro: seguro > 0 ? semanasDesde(seguroPendienteDesde(driverId)) : 0,
    otras: otras > 0 ? semanasDesde(desdeImpago(otrasAtraso.items, otrasAtraso.pagado)) : 0,
  };
  const late = Math.max(0, ...Object.values(atraso));
  return { alquiler, cuotas, multas, adelantos, seguro, otras, atraso, late, ars: alquiler + multas + adelantos + seguro + otras };
}
// Lo que deben hoy todos los choferes, en pesos (alquiler + multas + adelantos + seguro + otras), del que más debe al que menos.
// Las cuotas en dólares no están sumadas.
export function deudaDeChoferes() {
  const deudores = S.drivers.filter(d => !d.prospecto).map(d => ({ d, t: deudaPorTipo(d.id), c: de('cars', 'choferId', d.id).find(c => c.choferId === d.id && isContract(c)) || null })).filter(x => x.t.ars > 0).sort((a, b) => b.t.ars - a.t.ars);
  return { deudores, total: deudores.reduce((a, x) => a + x.t.ars, 0) };
}
// Un saldo en pesos (una deuda, un depósito guardado) al dólar de hoy, o null si no hay cotización. No sirve para movimientos.
export function alDolarDeHoy(ars) {
  const c = cotizacion();
  return c ? enDosMonedas(ars, false, c.valor).usd : null;
}
// Deuda de alquiler (o de cuotas) de UN auto: la misma cifra que la ficha del auto ("Deuda").
// El Panel la usa igual, y aparte muestra las otras deudas del chofer, rotuladas.
export const deudaAlquilerAuto = c => (c && isContract(c) ? calc(c).debt : 0);
// Lo que el chofer debe aparte del alquiler: multas, adelantos, seguro y cuotas de otras deudas.
export function otrasDeudasChofer(driverId) {
  const t = deudaPorTipo(driverId);
  return { multas: t.multas || 0, adelantos: t.adelantos || 0, seguro: t.seguro || 0, otras: t.otras || 0, total: (t.multas || 0) + (t.adelantos || 0) + (t.seguro || 0) + (t.otras || 0) };
}
export const TIPOS_DEUDA = [['alquiler', 'Alquiler'], ['multas', 'Multas'], ['adelantos', 'Adelantos'], ['seguro', 'Seguro'], ['otras', 'Cuotas / otras']];
const semTxt = w => (w >= 1 ? ' (' + num1(w) + ' sem.)' : '');
// "Alquiler $X · Multas $Y · Adelantos $Z" (solo lo que no es cero).
// Con conAtraso, cada tipo dice además cuánto lleva atrasado: "Multas $ 180.000 (5 sem.)".
export function textoDesglose(t, conAtraso) {
  const at = k => (conAtraso && t.atraso ? semTxt(t.atraso[k] || 0) : '');
  return TIPOS_DEUDA.filter(([k]) => t[k] > 0).map(([k, l]) => l + ' ' + money(t[k]) + at(k))
    .concat(t.cuotas > 0 ? ['Cuotas ' + moneyUSD(t.cuotas) + at('cuotas')] : []).join(' · ');
}
export function choferEnFecha(c, fecha) {
  // Primero el tramo que contiene la fecha tal como está guardado; si no hay, con el inicio real del contrato.
  const H = (c.historialChoferes || []).filter(Boolean);
  const h = H.find(x => x.desde <= fecha && (!x.hasta || fecha <= x.hasta)) || H.find(x => tramoContiene(c, x, fecha));
  if (h) return h.choferId;
  if (c.choferId && (!c.inicio || fecha >= c.inicio)) return c.choferId;
  return '';
}
export function carHistoryForDriver(driverId) {
  const out = [];
  S.cars.forEach(c => (c.historialChoferes || []).forEach(h => { if (h.choferId === driverId) out.push({ patente: c.patente, desde: desdeReal(c, h), hasta: h.hasta }); }));
  return out.sort((a, b) => b.desde.localeCompare(a.desde));
}
export function diasEnTaller(c) {
  return (c.historialTaller || []).reduce((a, h) => a + Math.max(0, days(parse(h.desde), h.hasta ? parse(h.hasta) : today())), 0);
}
export function resumenAnual(year) {
  const inicio = year + '-01-01', fin = year + '-12-31';
  const enRango = S.payments.filter(p => p.fecha >= inicio && p.fecha <= fin);
  const { ars: cobrado, usd: cobradoUSD } = sumarPorMoneda(enRango);
  const gastos = vigentes().filter(g => g.fecha >= inicio && g.fecha <= fin).reduce((a, g) => a + (+g.costo || 0), 0) +
    S.mantenimientos.filter(m => m.fecha >= inicio && m.fecha <= fin).reduce((a, m) => a + (+m.costo || 0), 0);
  return { year, cobrado, cobradoUSD, gastos, neta: cobrado - gastos };
}
export function financiacionesProximas(semanas) {
  return activeCars().filter(c => c.tipo === 'financiado' && c.cuotas && c.choferId).map(c => {
    const i = calc(c);
    return { c, restantes: Math.max(0, (+c.cuotas) - i.weeks) };
  }).filter(x => x.restantes > 0 && x.restantes <= semanas).sort((a, b) => a.restantes - b.restantes);
}
export function cronogramaCuotas(c) {
  if (c.tipo !== 'financiado' || !c.inicio || !c.cuotas || !c.monto) return [];
  const i = calc(c);
  const cubierto = i.paid + (i.ajustes || 0);
  const sinPagos = Boolean(i.sinSeguimientoPagos);
  if (esMensual(c)) {
    const m = montoMensual(c), out = [];
    for (let n = 1; n <= cuotasMensuales(c); n++) {
      const f = fechaMes(c.inicio, n);
      const cub = Math.max(0, Math.min(cubierto - (n - 1) * m, m));
      out.push({ numero: n, fecha: iso(f), monto: m, estado: sinPagos ? 'pendiente' : cub >= m - 0.01 ? 'pagada' : cub > 0 ? 'parcial' : days(today(), f) < 0 ? 'atrasada' : 'pendiente' });
    }
    return out;
  }
  const inicio = parse(c.inicio);
  const out = [];
  for (let n = 1; n <= +c.cuotas; n++) {
    const f = new Date(inicio); f.setDate(f.getDate() + (n - 1) * 7);
    const cubiertoCuota = Math.max(0, Math.min(cubierto - (n - 1) * c.monto, c.monto));
    let estado;
    if (sinPagos) estado = 'pendiente';
    else if (cubiertoCuota >= c.monto) estado = 'pagada';
    else if (cubiertoCuota > 0) estado = 'parcial';
    else estado = days(today(), f) < 0 ? 'atrasada' : 'pendiente';
    out.push({ numero: n, fecha: iso(f), monto: c.monto, estado });
  }
  return out;
}
export function financiacionesCompletadasSinTransferir() {
  return activeCars().filter(c => {
    if (c.tipo !== 'financiado' || !c.cuotas || c.tituloTransferido || !registraPagosEnApp(c)) return false;
    const i = calc(c);
    return i.saldo != null && i.saldo <= 0;
  });
}
export function promedioAnticipacionVenc(tipo) {
  const registros = [];
  S.cars.forEach(c => (c.vencHistorial || []).forEach(h => {
    if (h.tipo !== tipo || !h.fechaAnterior || !h.cambiado) return;
    registros.push(days(parse(h.cambiado), parse(h.fechaAnterior)));
  }));
  if (registros.length < 2) return null;
  return Math.round(registros.reduce((a, b) => a + b, 0) / registros.length);
}
export function sugerenciasAnticipacionVenc() {
  return VENC.map(v => ({ tipo: v[0], label: v[1], dias: promedioAnticipacionVenc(v[0]) })).filter(x => x.dias != null);
}
export function rentabilidadPorChofer() {
  return activeCars().filter(c => c.choferId && c.tipo !== 'financiado').map(c => { const { neto, enUSD, incompleto } = rentabilidadAuto(c); return { c, driverId: c.choferId, neto, enUSD, incompleto }; }).filter(x => x.neto != null).sort(compararNetos);
}
export function montoSugeridoGasto(categoria) {
  const G = vigentes().filter(g => g.categoria === categoria).slice(-5);
  if (!G.length) return null;
  const counts = {};
  G.forEach(g => { counts[g.costo] = (counts[g.costo] || 0) + 1; });
  const moda = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  return +moda || null;
}
export function repuestoById(id) { return de('repuestos', 'id', id)[0]; }
export function repuestosActivos() { return S.repuestos.filter(r => !r.inactivo); }
export const stockBajo = stockBajoPanol;
export function repuestosBajoStock() { return repuestosActivos().filter(stockBajo).sort((a, b) => (+a.stockActual || 0) - (+b.stockActual || 0)); }
export function valorStock() { return repuestosActivos().reduce((a, r) => a + (+r.stockActual || 0) * (+r.costoUnitario || 0), 0); }
export function movimientosSalidaPorAuto(carId) {
  const out = [];
  S.repuestos.forEach(r => (r.movimientos || []).forEach(m => { if (m.tipo === 'salida' && m.carId === carId) out.push({ r, m }); }));
  return out.sort((a, b) => b.m.fecha.localeCompare(a.m.fecha));
}
export function gastosRepuestosPorAuto(carId) {
  return movimientosSalidaPorAuto(carId).reduce((a, x) => a + costoSalida(x.r, x.m), 0);
}
export function rankingGastoRepuestosPorAuto() {
  return activeCars().map(c => ({ c, gasto: gastosRepuestosPorAuto(c.id) })).filter(x => x.gasto > 0).sort((a, b) => b.gasto - a.gasto);
}
export function fechaReferenciaStock(r) {
  const movs = (r.movimientos || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  return movs.length ? movs[movs.length - 1].fecha : (r.creadoFecha || null);
}
export function repuestosStockQuieto(diasUmbral) {
  const umbral = diasUmbral || 90;
  const hoy = today();
  return repuestosActivos().filter(r => (+r.stockActual || 0) > 0 && tipoDe(r) !== 'herramienta').map(r => {
    const fref = fechaReferenciaStock(r);
    if (!fref) return null;
    const d = days(parse(fref), hoy);
    return d >= umbral ? { r, dias: d } : null;
  }).filter(Boolean).sort((a, b) => b.dias - a.dias);
}
export function preciosPorProveedor(repuestoId) {
  const r = repuestoById(repuestoId);
  if (!r) return [];
  const grupos = {};
  (r.movimientos || []).forEach(m => {
    if (m.tipo !== 'entrada' || !m.proveedorId || !m.costoUnitario) return;
    if (!grupos[m.proveedorId]) grupos[m.proveedorId] = { proveedorId: m.proveedorId, precios: [], ultimaFecha: m.fecha };
    grupos[m.proveedorId].precios.push(+m.costoUnitario);
    if (m.fecha > grupos[m.proveedorId].ultimaFecha) grupos[m.proveedorId].ultimaFecha = m.fecha;
  });
  return Object.values(grupos).map(g => ({
    proveedorId: g.proveedorId,
    proveedorNombre: (de('proveedores', 'id', g.proveedorId)[0] || {}).nombre || 'Proveedor',
    precioPromedio: g.precios.reduce((a, b) => a + b, 0) / g.precios.length,
    ultimaFecha: g.ultimaFecha,
  })).sort((a, b) => a.precioPromedio - b.precioPromedio);
}
export function listaDeCompra() {
  const grupos = {};
  repuestosBajoStock().forEach(r => {
    const key = r.proveedorId || '';
    if (!grupos[key]) grupos[key] = { proveedorId: key, proveedorNombre: key ? ((de('proveedores', 'id', key)[0] || {}).nombre || 'Proveedor') : 'Sin proveedor asignado', items: [] };
    const sugerido = Math.max((+r.stockMinimo || 0) - (+r.stockActual || 0), 0) || 1;
    grupos[key].items.push({ r, sugerido });
  });
  return Object.values(grupos).sort((a, b) => (a.proveedorId ? 0 : 1) - (b.proveedorId ? 0 : 1) || a.proveedorNombre.localeCompare(b.proveedorNombre));
}
export function montoSugeridoCobro(c) {
  const kind = c.tipo === 'alquiler' ? 'alquiler' : 'cuota';
  const pagos = de('payments', 'carId', c.id).filter(p => p.carId === c.id && p.tipo === kind && !p.parcial).slice(-5);
  if (!pagos.length) return esMensual(c) ? montoMensual(c) : +c.monto || 0;
  const counts = {};
  pagos.forEach(p => { counts[p.monto] = (counts[p.monto] || 0) + 1; });
  const moda = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  return +moda || +c.monto || 0;
}
export function repartoSocios(c) {
  const socios = c.socios || [];
  if (!socios.length) return null;
  const rent = rentabilidadAuto(c);
  if (rent.neto == null) return null;
  const asignadoPct = socios.reduce((a, s) => a + (+s.pct || 0), 0);
  const filas = socios.map(s => ({ id: s.id, nombre: s.nombre, pct: +s.pct || 0, monto: rent.neto * ((+s.pct || 0) / 100), montoUSD: rent.enUSD.neto == null ? null : rent.enUSD.neto * ((+s.pct || 0) / 100) }));
  return { neto: rent.neto, enUSD: rent.enUSD, socios: filas, asignadoPct, sinAsignarPct: Math.max(0, 100 - asignadoPct) };
}
// Seguro y patente, sean el estimado o el recibo que lo reemplaza.
const esGastoFijoAuto = g => esCategoriaFija(g.categoria);
// La cuenta está en _shared/rentabilidad.js (la misma que usa el bot): acá solo se le pasan los datos de la app.
const COLS_RENTABILIDAD = ['cars', 'drivers', 'payments', 'gastos', 'mantenimientos', 'repuestos', 'siniestros', 'multas', 'depositos'];
const rentabilidad = () => {
  const hoy = iso(today());
  return derivadoDeVarias('rentabilidad', COLS_RENTABILIDAD, hoy + '|' + claveSerieDolar(), () => prepararRentabilidad(Object.assign({ hoy, cotizar }, Object.fromEntries(COLS_RENTABILIDAD.map(k => [k, S[k] || []])),
    { gastos: (S.gastos || []).concat((S.pendientes || {}).gastos || []) }))); // los pendientes no suman, pero se sabe que existen
};
export const rentabilidadAuto = c => rentabilidad().auto(c);
// Gastos sin auto: van aparte, no se reparten entre los autos.
export const gastosSinAuto = () => rentabilidad().generales;
// Lo que entró, lo que salió, los gastos generales y lo que quedó en cada mes, con los mismos movimientos: { meses, sinFecha }.
export const resultadoPorMes = () => rentabilidad().porMes();
export function gastosFijosMensuales(c) {
  const seguro = seguroPaga(c) === 'empresa' ? (+c.seguroMensual || 0) : 0, patente = +c.patenteMensual || 0, mantenimientoEstimado = +c.mantenimientoMensualEstimado || 0;
  return { seguro, patente, mantenimientoEstimado, total: seguro + patente + mantenimientoEstimado };
}
// Un monto mensual de seguro o patente más de 5 veces mayor que el promedio de los otros autos: suele tener ceros de más.
export function avisosMontoMensual(id, seguro, patente) {
  const promedio = k => { const L = S.cars.filter(x => x.id !== id && +x[k] > 0).map(x => +x[k]); return L.length ? L.reduce((a, x) => a + x, 0) / L.length : null; };
  const pSeguro = promedio('seguroMensual'), pPatente = promedio('patenteMensual'), out = [];
  if (seguro && pSeguro && seguro > pSeguro * 5) out.push('el seguro mensual parece muy alto comparado con el resto de la flota (¿ceros de más?)');
  if (patente && pPatente && patente > pPatente * 5) out.push('la patente mensual parece muy alta comparada con el resto de la flota (¿ceros de más?)');
  return out;
}
export function gastosFijosFlotaMensual() {
  return activeCars().reduce((a, c) => a + gastosFijosMensuales(c).total, 0);
}
export function historialGastosFijos(c) {
  return vigentesDeAuto(c.id).filter(esGastoFijoAuto).sort((a, b) => b.fecha.localeCompare(a.fecha));
}
export function comparacionGastoFijo(c) {
  const H = historialGastosFijos(c);
  return ['seguro', 'patente'].map(cat => {
    const entries = H.filter(g => g.categoria === cat).slice(0, 6);
    if (!entries.length) return null;
    const promedioReal = entries.reduce((a, g) => a + (+g.costo || 0) / (mesesDelGasto(g).length || 1), 0) / entries.length;
    const actual = cat === 'seguro' ? (+c.seguroMensual || 0) : (+c.patenteMensual || 0);
    const difPct = promedioReal ? Math.round(Math.abs(actual - promedioReal) / promedioReal * 100) : 0;
    return { categoria: cat, actual, promedioReal, difPct, distinto: difPct >= 15 };
  }).filter(Boolean);
}
export function gastoMantenimientoAuto(c) {
  return de('mantenimientos', 'carId', c.id).filter(m => m.carId === c.id).reduce((a, m) => a + (+m.costo || 0), 0);
}
export function lineaDeTiempoAuto(c) {
  const out = [];
  (c.historialChoferes || []).forEach(x => {
    out.push({ fecha: desdeReal(c, x), texto: 'Asignado a ' + (de('drivers', 'id', x.choferId)[0] || {}).nombre || 'chofer eliminado' });
    if (x.hasta) out.push({ fecha: x.hasta, texto: 'Desasignado de ' + ((de('drivers', 'id', x.choferId)[0] || {}).nombre || 'chofer eliminado') });
  });
  montosHistorialVisibles(c.montoHistorial).forEach(x => out.push({ fecha: x.fecha, texto: 'Monto actualizado a ' + (c.tipo === 'financiado' ? moneyUSD(x.monto) : money(x.monto)) }));
  (c.vencHistorial || []).forEach(x => {
    const label = (VENC.find(v => v[0] === x.tipo) || [0, x.tipo])[1];
    out.push({ fecha: x.cambiado, texto: x.fechaAnterior ? label + ' actualizado' : label + ': fecha cargada' });
  });
  de('mantenimientos', 'carId', c.id).filter(m => m.carId === c.id).forEach(m => out.push({ fecha: m.fecha, texto: 'Mantenimiento: ' + (m.label || m.item) + ' — ' + money(m.costo) }));
  de('gastos', 'carId', c.id).filter(g => g.carId === c.id).forEach(g => out.push({ fecha: g.fecha, texto: 'Gasto: ' + money(g.costo) + (textoReemplazo(g) ? ' (' + textoReemplazo(g) + ')' : '') }));
  multasDelAuto(c).forEach(m => out.push({ fecha: m.fecha, texto: 'Multa' + (m.numeroActa ? ' ' + m.numeroActa : '') + ' — ' + money(m.monto) }));
  de('siniestros', 'carId', c.id).filter(s => s.carId === c.id).forEach(s => out.push({ fecha: s.fecha, texto: 'Siniestro registrado' }));
  de('inspecciones', 'carId', c.id).filter(x => x.carId === c.id).forEach(x => out.push({ fecha: x.fecha, texto: (x.tipo === 'entrega' ? 'Inspección de entrega' : 'Inspección de recepción') }));
  if (c.vendido && c.fechaVenta) out.push({ fecha: c.fechaVenta, texto: 'Auto vendido' });
  return out.filter(x => x.fecha).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 25);
}
// Mes de mejor y de peor resultado neto: [AAAA-MM, neto]. En dólares si se pueden convertir todos los meses; si no, en
// pesos (`moneda`), sin comparar unos con otros.
export function mejorPeorMesAuto(c) {
  const r = rentabilidadAuto(c);
  if (r.incompleto) return null;
  const meses = [...new Set(r.movimientos.map(x => x.fecha.slice(0, 7)).filter(Boolean))];
  if (meses.length < 2) return null;
  const L = meses.map(m => [m, enPeriodo(r, m + '-01', m + '-31')]), enUSD = L.every(x => x[1].enUSD.neto != null);
  const entries = L.map(([m, p]) => [m, enUSD ? p.enUSD.neto : p.neto]).sort((a, b) => b[1] - a[1]);
  return { mejor: entries[0], peor: entries[entries.length - 1], moneda: enUSD ? 'USD' : 'ARS' };
}
// Lo que lleva puesto el auto: la compra y todos sus gastos, cada uno una vez.
export function costoTotalAuto(c) {
  const { invertido, gastos, gastosPor, enUSD: U, compra } = rentabilidadAuto(c), sinCompra = !compra && U.compra == null;
  // En dólares, solo si se pudo convertir todo. Sin costo de compra cargado, son los gastos.
  const totalUSD = U.gastos == null || (U.invertido == null && !sinCompra) ? null : (U.invertido || 0) + U.gastos;
  return { invertido, gastos, gastosPor, total: (invertido || 0) + gastos, invertidoUSD: U.invertido, totalUSD };
}
export function autosConGastoExcesivo() {
  const cars = activeCars().filter(c => !c.aReemplazar);
  const gastos = cars.map(c => ({ c, gasto: gastoMantenimientoAuto(c) }));
  const conGasto = gastos.filter(x => x.gasto > 0);
  if (!conGasto.length) return [];
  const promedio = conGasto.reduce((a, x) => a + x.gasto, 0) / conGasto.length;
  if (!promedio) return [];
  return conGasto.filter(x => x.gasto > promedio * 2).map(x => ({ c: x.c, gasto: x.gasto, promedio })).sort((a, b) => b.gasto - a.gasto);
}
export function resumenEstadoFlota() {
  const flota = activeCars();
  const porTipo = { alquiler: 0, financiado: 0, disponible: 0, taller: 0 };
  const porEstado = { ok: 0, soft: 0, warn: 0, bad: 0 };
  flota.forEach(c => {
    if (porTipo[c.tipo] != null) porTipo[c.tipo]++;
    const e = estadoGeneralAuto(c);
    if (porEstado[e] != null) porEstado[e]++;
  });
  return { total: flota.length, porTipo, porEstado };
}
export function planRenovacionFlota() {
  const t = today();
  const cars = activeCars().filter(c => c.aReemplazar || c.fechaRenovacionPlan);
  return cars.map(c => {
    const diasPlan = c.fechaRenovacionPlan ? days(t, parse(c.fechaRenovacionPlan)) : null;
    return { c, diasPlan, motivo: c.motivoReemplazo };
  }).sort((a, b) => {
    if (a.diasPlan == null && b.diasPlan == null) return 0;
    if (a.diasPlan == null) return 1;
    if (b.diasPlan == null) return -1;
    return a.diasPlan - b.diasPlan;
  });
}
export function gastosPorCategoria(meses) {
  const out = {};
  let desde = null;
  if (meses) { const d = today(); d.setMonth(d.getMonth() - meses); desde = iso(d); }
  vigentes().forEach(g => {
    if (desde && (g.fecha || '') < desde) return;
    const k = g.categoria || 'otro'; out[k] = (out[k] || 0) + (+g.costo || 0);
  });
  return out;
}
// Plata que entró de verdad: el depósito aplicado a una deuda cuenta como cobrado, pero esa plata ya estaba.
export const cobrosEnPlata = () => S.payments.filter(p => !esCobroConDeposito(p));
export function flujoCajaReal(nMeses) {
  const t = today();
  const out = [];
  for (let i = nMeses - 1; i >= 0; i--) {
    const d = new Date(t.getFullYear(), t.getMonth() - i, 1);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const cobrado = sumarPorMoneda(cobrosEnPlata().filter(p => (p.fecha || '').slice(0, 7) === key)).ars;
    const gastos = vigentes().filter(g => (g.fecha || '').slice(0, 7) === key).reduce((a, g) => a + (+g.costo || 0), 0) +
      S.mantenimientos.filter(m => (m.fecha || '').slice(0, 7) === key).reduce((a, m) => a + (+m.costo || 0), 0);
    out.push({ label: d.toLocaleDateString('es-AR', { month: 'short' }), cobrado, gastos, neto: cobrado - gastos });
  }
  return out;
}
export function mapaCalorGastos(nMeses) {
  const t = today();
  const meses = [];
  for (let i = nMeses - 1; i >= 0; i--) {
    const d = new Date(t.getFullYear(), t.getMonth() - i, 1);
    meses.push({ key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), label: d.toLocaleDateString('es-AR', { month: 'short' }) });
  }
  const cars = activeCars();
  const filas = cars.map(c => {
    const r = rentabilidadAuto(c);
    const valores = meses.map(m => enPeriodo(r, m.key + '-01', m.key + '-31').gastos);
    return { c, valores, total: valores.reduce((a, v) => a + v, 0) };
  }).filter(f => f.total > 0).sort((a, b) => b.total - a.total);
  const max = Math.max(1, ...filas.flatMap(f => f.valores));
  return { meses, filas, max };
}
const RATING_ORDEN = { bueno: 0, regular: 1, malo: 2 };
export function proveedoresActivos() {
  return S.proveedores.filter(p => !p.inactivo).slice().sort((a, b) => {
    if (Boolean(a.preferido) !== Boolean(b.preferido)) return a.preferido ? -1 : 1;
    const ra = RATING_ORDEN[a.rating] != null ? RATING_ORDEN[a.rating] : 3;
    const rb = RATING_ORDEN[b.rating] != null ? RATING_ORDEN[b.rating] : 3;
    return ra !== rb ? ra - rb : String(a.nombre).localeCompare(String(b.nombre));
  });
}
export function gastoTotalProveedor(proveedorId) {
  const p = de('proveedores', 'id', proveedorId)[0];
  if (!p) return 0;
  const deGastos = vigentes().filter(g => g.proveedor === p.nombre).reduce((a, g) => a + (+g.costo || 0), 0);
  const deMant = S.mantenimientos.filter(m => m.proveedorId === proveedorId).reduce((a, m) => a + (+m.costo || 0), 0);
  const deSin = S.siniestros.filter(s => s.proveedorId === proveedorId).reduce((a, s) => a + (+s.costoTaller || 0), 0);
  return deGastos + deMant + deSin;
}
export function siniestrosDeAuto(c) {
  return de('siniestros', 'carId', c.id).filter(s => s.carId === c.id).sort((a, b) => b.fecha.localeCompare(a.fecha));
}
export function rankingSiniestrosChoferes() {
  const porChofer = {};
  S.siniestros.forEach(s => {
    if (!s.choferId) return;
    if (!porChofer[s.choferId]) porChofer[s.choferId] = { driverId: s.choferId, cantidad: 0 };
    porChofer[s.choferId].cantidad++;
  });
  return Object.values(porChofer).map(x => Object.assign(x, { nombre: driverName(x.driverId) })).sort((a, b) => b.cantidad - a.cantidad);
}
export function comparativaChoferes() {
  return S.drivers.filter(d => !d.inactivo && !d.prospecto).map(d => {
    const hist = carHistoryForDriver(d.id);
    const desde = hist.reduce((min, h) => (!min || h.desde < min ? h.desde : min), null);
    const antiguedadDias = desde ? days(parse(desde), today()) : 0;
    const pagado = driverPagadoPorMoneda(d.id);
    return { driverId: d.id, nombre: d.nombre, antiguedadDias, totalPagado: pagado.ars, totalPagadoUSD: pagado.usd, deuda: driverDebt(d.id), textoDeuda: textoDeudaChofer(d.id), score: driverScore(d.id) };
  });
}
export function comparativaAutos() {
  return activeCars().filter(c => c.tipo !== 'financiado').map(c => {
    const rent = rentabilidadAuto(c);
    return { c, neto: rent.neto, enUSD: rent.enUSD, incompleto: rent.incompleto, km: +c.km || 0, diasTaller: diasEnTaller(c) };
  });
}
export function resumenGeneral() {
  const { ars: cobrado, usd: cobradoUSD } = sumarPorMoneda(S.payments);
  const gastos = vigentes().reduce((a, g) => a + (+g.costo || 0), 0) + S.mantenimientos.reduce((a, m) => a + (+m.costo || 0), 0);
  const deudaTotal = activeCars().filter(c => isContract(c) && c.tipo !== 'financiado').reduce((a, c) => a + calc(c).debt, 0);
  const deudaTotalUSD = activeCars().filter(c => c.tipo === 'financiado' && registraPagosEnApp(c)).reduce((a, c) => a + calc(c).debt, 0);
  return {
    cobrado, cobradoUSD, gastos, neta: cobrado - gastos, deudaTotal, deudaTotalUSD,
    autosActivos: activeCars().length,
    choferesActivos: S.drivers.filter(d => !d.inactivo && !d.prospecto).length,
  };
}
// El retorno se compara en dólares: en pesos, la inflación hace ver mejor al que se compró antes.
export function rankingRoiAutos() {
  return activeCars().map(c => { const r = rentabilidadAuto(c); return { c, roi: r.enUSD.roi, roiPesos: r.roi }; }).filter(x => x.roi != null).sort((a, b) => b.roi - a.roi);
}
// Los que tienen retorno en pesos pero les falta alguna cotización: van aparte, con el motivo.
export const autosSinRoiEnDolares = () => activeCars().map(c => ({ c, r: rentabilidadAuto(c) })).filter(x => x.r.enUSD.roi == null && x.r.roi != null).map(({ c, r }) => ({ c, roiPesos: r.roi, incompleto: r.enUSD.incompleto }));
export function porcentajePerdidaGanancia() {
  const rows = activeCars().map(c => rentabilidadAuto(c)).filter(r => r.neto != null);
  if (!rows.length) return null;
  // Un auto sin cobros ni gastos no está en ganancia ni en pérdida: "sin movimientos".
  const sinMov = rows.filter(r => !r.movimientos.length).length;
  const ganancia = rows.filter(r => netoPrincipal(r) > 0).length, perdida = rows.filter(r => netoPrincipal(r) < 0).length;
  return { total: rows.length, ganancia, perdida, sinMovimientos: sinMov, pctGanancia: Math.round(ganancia / rows.length * 100) };
}
export function saludChoferes() {
  return S.drivers.filter(d => !d.inactivo && !d.prospecto).map(d => {
    const pend = S.multas.filter(m => (m.estado === 'pendiente' || m.estado === 'vencida') && (responsableMulta(m) || {}).choferId === d.id);
    const multas = pend.length, multasPorFecha = pend.filter(m => !m.choferId).length;
    const siniestros = de('siniestros', 'choferId', d.id).filter(s => s.choferId === d.id).length;
    return { driverId: d.id, nombre: d.nombre, score: driverScore(d.id), deuda: driverDebt(d.id), textoDeuda: textoDeudaChofer(d.id), multas, multasPorFecha, siniestros };
  });
}
export function alertasTendencia() {
  const hoy = today();
  const d90 = new Date(hoy); d90.setDate(d90.getDate() - 90);
  const d180 = new Date(hoy); d180.setDate(d180.getDate() - 180);
  const hoyIso = iso(hoy), ini1 = iso(d90), ini2 = iso(d180);
  const enRango = (desde, hasta) => vigentes().filter(g => g.fecha >= desde && g.fecha < hasta).concat(S.mantenimientos.filter(m => m.fecha >= desde && m.fecha < hasta));
  const suma = L => L.reduce((a, g) => a + (+g.costo || 0), 0);
  const prev = enRango(ini2, ini1), act = enRango(ini1, hoyIso);
  const anterior = suma(prev), actual = suma(act);
  const out = [];
  const delta = anterior > 0 ? Math.round((actual - anterior) / anterior * 100) : null;
  // Un trimestre casi vacío no es una base: un 1000% no dice nada.
  const sinBase = !prev.length || !(anterior > 0) || (delta != null && Math.abs(delta) >= 500 && prev.length < 3);
  if (sinBase) {
    if (actual > 0) out.push({ t: 'Gastos de mantenimiento y gastos generales: sin datos para comparar con el trimestre anterior', cls: 'soft' });
  } else if (Math.abs(delta) >= 20) out.push({ t: 'Gastos de mantenimiento y gastos generales ' + (delta > 0 ? 'subieron' : 'bajaron') + ' ' + Math.abs(delta) + '% este trimestre respecto al anterior', cls: delta > 0 ? 'bad' : 'ok' });
  return out;
}
export function proyeccionRentabilidadTendencia() {
  const t = today();
  const meses = [0, 1, 2].map(i => {
    const cobrado = cobradoDelMes(i);
    const d = new Date(t.getFullYear(), t.getMonth() - i, 1);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const gastos = vigentes().filter(g => (g.fecha || '').slice(0, 7) === key).reduce((a, g) => a + (+g.costo || 0), 0) +
      S.mantenimientos.filter(m => (m.fecha || '').slice(0, 7) === key).reduce((a, m) => a + (+m.costo || 0), 0);
    return cobrado - gastos;
  });
  const promedioMensual = meses.reduce((a, b) => a + b, 0) / meses.length;
  return { promedioMensual, proyeccion3: promedioMensual * 3, proyeccion6: promedioMensual * 6, proyeccion12: promedioMensual * 12 };
}
// Lo que pagó un chofer, sin mezclar monedas: { ars, usd }.
export const driverPagadoPorMoneda = driverId => sumarPorMoneda(de('payments', 'choferId', driverId).filter(p => p.choferId === driverId));
export const driverTotalPagado = driverId => driverPagadoPorMoneda(driverId).ars;
// Lo que debe, cada parte en su moneda: "US$ 60 y $ 5.000".
export const textoDeudaChofer = driverId => { const t = deudaPorTipo(driverId); return textoMonedas({ ars: t.ars, usd: t.cuotas }, money, moneyUSD); };
export function driverWeeksInfo(driverId) {
  const cars = de('cars', 'choferId', driverId).filter(c => c.choferId === driverId && isContract(c) && c.inicio && siguePagosEnApp(c));
  let totalWeeks = 0, lateWeeks = 0;
  cars.forEach(c => { const i = calc(c); totalWeeks += i.weeks; lateWeeks += i.late; });
  return { totalWeeks, lateWeeks, tieneCars: cars.length > 0 };
}
export function driverScore(driverId) {
  const { totalWeeks, lateWeeks, tieneCars } = driverWeeksInfo(driverId);
  // Sin historial suficiente no hay puntualidad para medir: "sin datos" en vez de 0%.
  // Hace falta al menos 2 semanas de contrato y algún cobro cargado desde el inicio.
  if (!tieneCars || totalWeeks < 2) return null;
  const autos = de('cars', 'choferId', driverId).filter(c => c.choferId === driverId && isContract(c) && c.inicio && siguePagosEnApp(c));
  if (!autos.some(c => calc(c).paid > 0)) return null;
  return Math.max(0, Math.round((1 - lateWeeks / totalWeeks) * 100));
}
export function driverEnRiesgo(driverId) {
  const { lateWeeks } = driverWeeksInfo(driverId);
  return settings.riesgoSemanas > 0 && lateWeeks >= settings.riesgoSemanas;
}
export function estadoGeneralChofer(d) {
  const orden = { ok: 0, soft: 1, warn: 2, bad: 3 };
  let peor = 'ok';
  const marcar = cls => { if (orden[cls] > orden[peor]) peor = cls; };
  const sLic = vs(d.licVenc); if (sLic) marcar(sLic.cls);
  const sAnt = vs(d.antecedentesVenc); if (sAnt) marcar(sAnt.cls);
  if (driverDebt(d.id) > 0) marcar('warn');
  if (driverEnRiesgo(d.id)) marcar('bad');
  if (de('multas', 'choferId', d.id).some(m => m.choferId === d.id && (m.estado === 'pendiente' || m.estado === 'vencida'))) marcar('warn');
  return peor;
}
export function promedioIngresos3MesesChofer(driverId) {
  const t = today();
  let total = 0, totalUSD = 0;
  for (let i = 0; i < 3; i++) {
    const desde = iso(new Date(t.getFullYear(), t.getMonth() - i, 1));
    const hasta = iso(new Date(t.getFullYear(), t.getMonth() - i + 1, 0));
    de('payments', 'choferId', driverId).filter(p => p.choferId === driverId && p.fecha >= desde && p.fecha <= hasta).forEach(p => {
      if (esEnDolares(p)) totalUSD += (+p.monto || 0); else total += (+p.monto || 0);
    });
  }
  return { promedio: Math.round(total / 3), promedioUSD: Math.round(totalUSD / 3) };
}
export function rankingMensualChoferes() {
  const inicioMes = new Date(today().getFullYear(), today().getMonth(), 1);
  const inicioMesIso = iso(inicioMes);
  return activeDrivers().filter(d => !d.prospecto).map(d => {
    const score = driverScore(d.id);
    const sancionesMes = de('sanciones', 'driverId', d.id).filter(s => s.driverId === d.id && s.fecha >= inicioMesIso).length;
    const siniestrosMes = de('siniestros', 'choferId', d.id).filter(s => s.choferId === d.id && s.fecha >= inicioMesIso).length;
    return { driverId: d.id, nombre: d.nombre, score, sancionesMes, siniestrosMes };
  }).filter(x => x.score != null).sort((a, b) => {
    const penA = a.sancionesMes + a.siniestrosMes, penB = b.sancionesMes + b.siniestrosMes;
    if (penA !== penB) return penA - penB;
    return b.score - a.score;
  }).slice(0, 5);
}
export function driverCalificaBono(driverId) {
  const { totalWeeks, lateWeeks, tieneCars } = driverWeeksInfo(driverId);
  return tieneCars && lateWeeks === 0 && totalWeeks >= settings.bonoSemanas;
}
function pagosDelMes(offsetMeses) {
  const t = today();
  const d = new Date(t.getFullYear(), t.getMonth() - offsetMeses, 1);
  const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  return S.payments.filter(p => (p.fecha || '').slice(0, 7) === key);
}
// Lo cobrado en un mes, en cada moneda, con los cobros que lo forman.
export function cobrosDelMes(offsetMeses) {
  const cobros = pagosDelMes(offsetMeses);
  return Object.assign({ cobros }, sumarPorMoneda(cobros));
}
// Lo mismo, con cada cobro en las dos monedas al dólar de su día. Un total queda en null si a algún cobro le falta la cotización.
export function cobrosDelMesEnDosMonedas(offsetMeses) {
  const filas = pagosDelMes(offsetMeses).map(p => ({ p, ...enDosMonedas(p.monto, esEnDolares(p), cotizacionDe(p, p.fecha, cotizar)) }));
  const total = k => (filas.some(x => x[k] == null) ? null : Math.round(filas.reduce((a, x) => a + x[k], 0) * 100) / 100);
  return { filas, ars: total('ars'), usd: total('usd') };
}
export function cobradoDelMes(offsetMeses) {
  return cobrosDelMes(offsetMeses).ars;
}
export function cobradoDelMesUSD(offsetMeses) {
  return cobrosDelMes(offsetMeses).usd;
}
/* Lo cobrado en lo que va del mes contra los mismos días del mes anterior (el 1/1, contra el 1/12), en pesos. Si el mes anterior fue
   más corto, llega hasta su último día. `pct` es null si en alguno de los dos tramos no hubo cobros en pesos: un 100% ahí no dice nada. */
export function comparacionCobrado() {
  const t = today(), a = t.getFullYear(), m = t.getMonth(), dia = Math.min(t.getDate(), new Date(a, m, 0).getDate()), fin = new Date(a, m - 1, dia);
  const tramo = (offset, hasta) => sumarPorMoneda(pagosDelMes(offset).filter(p => p.fecha <= hasta));
  const actual = tramo(0, iso(t)), anterior = tramo(1, iso(fin)), pesos = actual.usd || anterior.usd ? ' en pesos' : '';
  const periodo = (dia === 1 ? 'el ' : 'del 1 al ') + fin.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });
  const pct = actual.ars > 0 && anterior.ars > 0 ? Math.round((actual.ars - anterior.ars) / anterior.ars * 100) : null;
  const texto = pct != null ? 'Contra lo cobrado' + pesos + ' ' + periodo + ': ' + money(anterior.ars)
    : 'Todavía no hay con qué comparar: ' + (actual.ars > 0 ? 'no hubo cobros' + pesos + ' ' + periodo : 'este mes no hay cobros' + pesos);
  return { pct, actual: actual.ars, anterior: anterior.ars, periodo, texto };
}
export function cobradoDelMesPorMetodo(offsetMeses) {
  const out = {};
  pagosDelMes(offsetMeses).filter(p => !esEnDolares(p)).forEach(p => {
    const m = p.metodo || 'sin_especificar';
    out[m] = (out[m] || 0) + (+p.monto || 0);
  });
  return out;
}
export function metodoPreferidoChofer(driverId) {
  const conteo = {};
  de('payments', 'choferId', driverId).filter(p => p.choferId === driverId && p.metodo && !esCobroConDeposito(p)).forEach(p => { conteo[p.metodo] = (conteo[p.metodo] || 0) + 1; });
  let mejor = '', max = 0;
  Object.entries(conteo).forEach(([m, n]) => { if (n > max) { max = n; mejor = m; } });
  return mejor;
}
export function proyeccionFlujoCaja(semanas) {
  const out = [];
  const hoy = today();
  for (let i = 0; i < semanas; i++) {
    const d = new Date(hoy); d.setDate(d.getDate() + i * 7);
    out.push({ semana: i + 1, fecha: iso(d), ars: 0, usd: 0 });
  }
  activeCars().filter(c => isContract(c) && c.choferId && c.monto).forEach(c => {
    const info = calc(c);
    for (let i = 0; i < semanas; i++) {
      if (c.tipo === 'financiado') {
        const semanaContrato = info.weeks + i;
        if (c.cuotas && semanaContrato > +c.cuotas) continue;
        out[i].usd += +c.monto;
      } else {
        out[i].ars += +c.monto;
      }
    }
  });
  return out;
}
const NOMBRE_COLECCION = { cars: 'Autos', drivers: 'Choferes', payments: 'Cobros', gastos: 'Gastos', proveedores: 'Proveedores', sanciones: 'Sanciones', prospectos: 'Prospectos', inspecciones: 'Inspecciones', mantenimientos: 'Mantenimiento', multas: 'Multas', depositos: 'Depósitos', siniestros: 'Siniestros', gastosrecurrentes: 'Gastos recurrentes', recordatorios: 'Recordatorios', encuestas: 'Encuestas', repuestos: 'Pañol' };
export const nombreColeccion = c => NOMBRE_COLECCION[c] || c;
export function usoDeDatos() {
  let registros = 0, bytes = 0;
  const porColeccion = COLS.map(c => {
    const arr = S[c] || [];
    const b = new Blob ? new Blob([JSON.stringify(arr)]).size : JSON.stringify(arr).length;
    registros += arr.length; bytes += b;
    return { col: c, nombre: nombreColeccion(c), n: arr.length, bytes: b };
  }).filter(x => x.n);
  return { registros, bytes, porColeccion: porColeccion.sort((a, b) => b.bytes - a.bytes) };
}
export const plate = p => '<span class="plate">' + esc(p || 'Sin patente') + '</span>';
// Color de la pastilla "Debe" según el atraso: amarillo hasta 2 semanas, naranja hasta 4 y rojo después.
export const claseAtraso = semanas => (+semanas || 0) > 4 ? 'bad' : (+semanas || 0) > 2 ? 'naranja' : 'amarillo';
export const badgeDeuda = (texto, semanas) => badge(claseAtraso(semanas), texto);
// Pastilla de cobro: un financiado sin seguimiento no dice "Al día" ni "Debe".
export function badgeEstadoPago(c, i) {
  if (c && c.tipo === 'financiado' && !registraPagosEnApp(c)) return badge('mute', 'Financiado');
  if (c && isContract(c) && i && i.debt > 0) return badgeDeuda('Debe ' + (c.tipo === 'financiado' ? moneyUSD(i.debt) : money(i.debt)), i.late);
  if (c && isContract(c)) return badge('ok', 'Al día');
  return badge('mute', TIPOS[c && c.tipo] || (c && c.tipo) || '');
}
export const badge = (cls, t) => '<span class="badge b-' + cls + '">' + esc(t) + '</span>';
export const tipoBadge = t => badge(t === 'alquiler' ? 'info' : t === 'financiado' ? 'ok' : 'mute', TIPOS[t] || t);
export const estadoMultaCls = e => e === 'pagada' ? 'ok' : e === 'vencida' ? 'bad' : e === 'apelada' ? 'info' : 'warn';
// Responsable de una multa: el chofer asignado o, si está sin asignar, quien tenía el auto ese día.
export function responsableMulta(m) {
  if (m.choferId) return { choferId: m.choferId, porFecha: false };
  const c = carById(m.carId);
  const id = c && m.fecha ? choferEnFecha(c, m.fecha) : '';
  return id ? { choferId: id, porFecha: true } : null;
}
export function multasDeChofer(driverId) {
  return de('multas', 'choferId', driverId).filter(m => m.choferId === driverId).sort((a, b) => b.fecha.localeCompare(a.fecha));
}
export function encuestasDeChofer(driverId) {
  return de('encuestas', 'choferId', driverId).filter(e => e.choferId === driverId).sort((a, b) => b.fecha.localeCompare(a.fecha));
}
export function promedioNpsChofer(driverId) {
  const es = encuestasDeChofer(driverId);
  if (!es.length) return null;
  return es.reduce((a, e) => a + (+e.rating || 0), 0) / es.length;
}
export function tendenciaNps(meses) {
  const porMes = {};
  S.encuestas.forEach(e => {
    if (!e.fecha || !e.rating) return;
    const k = e.fecha.slice(0, 7);
    if (!porMes[k]) porMes[k] = { total: 0, n: 0 };
    porMes[k].total += +e.rating; porMes[k].n++;
  });
  const claves = Object.keys(porMes).sort().slice(-meses);
  return claves.map(k => ({ mes: k, promedio: porMes[k].total / porMes[k].n, n: porMes[k].n }));
}
export const esMultaPendiente = m => m.estado === 'pendiente' || m.estado === 'vencida';
const normPatente = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Multas del auto: por id y, si hay otro registro con la misma patente, también las de ese id.
export function multasDelAuto(c) {
  if (!c) return [];
  const pat = normPatente(c.patente);
  const ids = new Set();
  if (c.id) ids.add(c.id);
  if (pat) (S.cars || []).forEach(x => { if (x.id && normPatente(x.patente) === pat) ids.add(x.id); });
  return (S.multas || []).filter(m => (m.carId && ids.has(m.carId)) || (pat && normPatente(m.patente || m.dominio) === pat))
    .slice().sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
}
// Entradas de monto que no cambian el valor anterior no se muestran (ni se vuelven a guardar).
export function montosHistorialVisibles(lista) {
  const out = [];
  let prev = null;
  (lista || []).slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).forEach(x => {
    if (prev != null && +x.monto === prev) return;
    out.push(x);
    prev = +x.monto;
  });
  return out;
}
export function multasPendientesLista() {
  return (S.multas || []).filter(esMultaPendiente);
}
export function multasPendientesCount() {
  return multasPendientesLista().length;
}
// Sin chofer cargado en la multa (cualquier estado).
export function multasSinChoferAsignado() {
  return (S.multas || []).filter(m => !m.choferId && m.carId);
}
// Pendientes que tampoco se pueden atribuir por la fecha (el auto no tenía chofer ese día).
export function multasSinAtribuir() {
  return multasPendientesLista().filter(m => !responsableMulta(m));
}
export function rankingMultasChoferes() {
  const porChofer = {};
  S.multas.forEach(m => {
    const r = responsableMulta(m); if (!r) return;
    if (!porChofer[r.choferId]) porChofer[r.choferId] = { driverId: r.choferId, cantidad: 0, total: 0, porFecha: 0 };
    porChofer[r.choferId].cantidad++; porChofer[r.choferId].total += (+m.monto || 0); if (r.porFecha) porChofer[r.choferId].porFecha++;
  });
  return Object.values(porChofer).map(x => Object.assign(x, { nombre: driverName(x.driverId) })).sort((a, b) => b.total - a.total);
}

/* ---------- Cuenta corriente del chofer y plan de pagos ---------- */
// Lo que debe hoy, por concepto. Es lo mismo que muestra el resto de la app.
export function saldosCuenta(driverId) {
  const autos = de('cars', 'choferId', driverId).filter(c => c.choferId === driverId && isContract(c));
  const alquiler = autos.filter(c => c.tipo !== 'financiado').reduce((a, c) => a + calc(c).debt, 0);
  const cuotas = autos.filter(c => c.tipo === 'financiado').reduce((a, c) => a + calc(c).debt, 0);
  const seguro = seguroPendiente(driverId);
  const multas = multasPendientesChofer(driverId);
  const adelantos = saldoAdelantos(driverId);
  const otras = otrasPendiente(driverId);
  return {
    alquiler, cuotas, seguro, multas, adelantos, otras,
    ars: Math.max(0, alquiler + seguro + multas + adelantos + otras), usd: cuotas,
    deposito: saldoDeposito(driverId), semanaAdelantada: semanaAdelantadaDisponible(driverId),
  };
}

// El plan reparte una deuda en cuotas semanales que se pagan además del
// alquiler. Se sigue comparando la deuda de hoy contra lo que debería quedar.
export function estadoPlan(d) {
  const p = d && d.planPagos;
  if (!p || !p.activo) return null;
  const s = saldosCuenta(d.id);
  const deudaHoy = p.moneda === 'USD' ? s.usd : s.ars;
  const dd = days(parse(p.inicio), today());
  const semanas = dd < 0 ? 0 : Math.min(+p.cuotas || 0, Math.floor(dd / 7) + 1);
  const deberiaQuedar = Math.max(0, (+p.deudaInicial || 0) - semanas * (+p.montoCuota || 0));
  const cumplido = deudaHoy <= 0.5;
  const fin = parse(p.inicio); fin.setDate(fin.getDate() + 7 * ((+p.cuotas || 1) - 1));
  return {
    p, deudaHoy, semanas, deberiaQuedar, cumplido, fin: iso(fin),
    atraso: cumplido ? 0 : Math.max(0, deudaHoy - deberiaQuedar),
    alDia: cumplido || deudaHoy <= deberiaQuedar + 0.5,
    pagadoDelPlan: Math.max(0, (+p.deudaInicial || 0) - deudaHoy),
  };
}
