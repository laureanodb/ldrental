// De dónde sale un total: la lista de cobros y gastos que lo forman (se abre con totalTocable, de src/rentabilidad-ui.js).
// Solo muestra. La lista y el total salen de la misma función que calcula el número de la pantalla (rentabilidadAuto,
// tableroSemanal, cobrosDelMes, metaSemanal, panelDepositos, resultadoPorMes, deudaDeChoferes, ocupacionFlota): acá no se suma nada.
import { alDolarDeHoy, badge, carById, cobrosDelMes, cobrosDelMesEnDosMonedas, depositosEnCustodia, deudaDeChoferes, driverName, ocupacionFlota, plate, rentabilidadAuto, resultadoPorMes, sinContratoRevisar, tableroSemanal, textoDesglose, totalesTablero } from '../calc.js';
import { nombreMetodo, TIPOS } from '../constants.js';
import { textoCotizacion } from '../dolar.js';
import { openModal, toast } from '../modal.js';
import { netoHtml, dosMonedasHtml } from '../rentabilidad-ui.js';
import { canVerFinanzas } from '../roles.js';
import { anotarLista } from '../rutas.js';
import { ui } from '../state.js';
import { esc, fdate, money, moneyUSD, today } from '../utils.js';
import { panelDepositos, parteDeposito } from '../depositos-contrato.js';
import { textoHuerfanos } from '../depositos-ui.js';
import { esCobroConDeposito, nombreMovimientoDeposito } from '../../supabase/functions/_shared/depositos.js';
import { esEnDolares, textoMonedas, textoSinCotizar } from '../../supabase/functions/_shared/dolar.js';
import { cajaTotal, choferesAtrasados, choferesQueSeFueron, gananciaPorAuto } from '../cinco-numeros.js';
import { nombre as nombrePersona } from './caja-chica.js';
import { nombreMes } from './cierre-mes.js';
import { metaSemanal, notaSemanaCruzada } from './meta-semanal.js';
import { filaMovimiento, textoIngresos } from './plata-auto.js';

const patente = id => (carById(id) || {}).patente || '';
const monedas = (ars, usd) => textoMonedas({ ars, usd }, money, moneyUSD);

/* ---------- Lo de un auto, en toda su historia o en un período ---------- */
// P: lo que devuelven rentabilidadAuto y enPeriodo. `enSuMoneda`: el total no tiene los dólares al lado de los pesos.
const PARTES = {
  ingresos: P => ({ nombre: 'Ingresos', clases: ['ingreso', 'usd'], total: textoIngresos(P.ingresos, P.usd, P.enUSD), enSuMoneda: Boolean(P.usd) }),
  recuperos: P => ({ nombre: 'Recuperado del chofer', clases: ['recupero'], total: dosMonedasHtml(P.enUSD.recuperos, P.recuperos) }),
  cobrado: P => ({ nombre: 'Cobrado', clases: ['ingreso', 'recupero', 'usd'], total: monedas(P.cobrado, P.usd), enSuMoneda: true }),
  gastos: P => ({ nombre: 'Gastos', clases: ['gasto'], total: dosMonedasHtml(P.enUSD.gastos, P.gastos) }),
  neto: P => ({ nombre: 'Resultado', clases: ['ingreso', 'recupero', 'gasto'], total: netoHtml(P), conSigno: true,
    partes: [['Ingresos', dosMonedasHtml(P.enUSD.ingresos, P.ingresos)], ['Recuperado del chofer', dosMonedasHtml(P.enUSD.recuperos, P.recuperos)], ['Gastos', dosMonedasHtml(P.enUSD.gastos, P.gastos)]] }),
};
function deUnAuto(parte, c, P, periodo) {
  const { nombre, clases, ...resto } = PARTES[parte](P);
  return { titulo: nombre + ' · ' + (c.patente || 'Sin patente'), periodo, filas: P.movimientos.filter(x => clases.includes(x.clase)).map(x => ({ x })), ...resto };
}

/* ---------- Varios autos (tablero) ---------- */
const deVarios = (L, clases) => L.flatMap(f => f.periodo.movimientos.filter(x => clases.includes(x.clase)).map(x => ({ x, auto: f.c.patente })));
const SIETE_DIAS = 'Últimos 7 días.';
const TABLERO = {
  neto: T => ({ titulo: 'Ganancia neta', periodo: SIETE_DIAS + (T.aparte.length ? ' Los financiados van aparte.' : ''), filas: deVarios(T.neto.sumados, ['ingreso', 'recupero', 'gasto']), total: netoHtml(T.neto), conSigno: true }),
  cuotas: T => ({ titulo: 'Cuotas de financiados', periodo: SIETE_DIAS, filas: deVarios(T.aparte, ['usd']), total: moneyUSD(T.cuotas) }),
  gastos: T => ({ titulo: 'Gastos de financiados', periodo: SIETE_DIAS, filas: deVarios(T.aparte, ['gasto']), total: money(T.gastosAparte), enSuMoneda: true }),
};

/* ---------- Cobros sueltos (mes y semana) ---------- */
// Cada cobro va entero y en su moneda, con la misma forma que un movimiento.
const NOMBRE_COBRO = { alquiler: 'Alquiler', cuota: 'Cuota', seguro: 'Seguro', multa: 'Multas', adelanto: 'Devolución de adelanto', cargo: 'Otras deudas', deposito: 'Depósito', garantia: 'Depósito', semana_adelantada: 'Semana adelantada' };
const deCobros = (cobros, enUSD) => cobros.map(p => ({ auto: patente(p.carId), x: {
  fecha: String(p.fecha || ''), monto: +p.monto || 0, usd: null, clase: enUSD(p) ? 'usd' : 'ingreso', nombre: NOMBRE_COBRO[p.tipo] || 'Otro',
  texto: esCobroConDeposito(p) ? '' : nombreMetodo(p.metodo), choferId: p.choferId, pago: p,
} }));
function delMes(offset) {
  const C = cobrosDelMes(offset), t = today(), mes = new Date(t.getFullYear(), t.getMonth() - offset, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
  return { titulo: 'Cobrado en ' + mes, periodo: 'Todos los cobros cargados con fecha de ese mes.', filas: deCobros(C.cobros, esEnDolares), total: monedas(C.ars, C.usd), enSuMoneda: true };
}
function deLaSemana() {
  const m = metaSemanal();
  return { titulo: 'Cobrado esta semana', periodo: 'Del ' + fdate(m.desde) + ' al ' + fdate(m.hasta) + '. Solo alquileres y cuotas.' + (notaSemanaCruzada(m) ? ' ' + notaSemanaCruzada(m) : ''), total: monedas(m.cobrado, m.cobradoUSD), enSuMoneda: true,
    filas: deCobros(m.filas.flatMap(f => f.alquileres), () => false).concat(deCobros(m.filas.flatMap(f => f.cuotas), () => true)) };
}

/* ---------- Depósitos en custodia ---------- */
const NOMBRE_DEPOSITO = { recibido: 'Depósito cobrado', descontado: 'Depósito aplicado', devuelto: 'Depósito devuelto', custodia: 'Depósito en custodia' };
const periodoContrato = a => 'Contrato ' + (a.desde ? 'desde el ' + fdate(a.desde) : 'sin fecha de inicio') + (a.hasta ? ' hasta el ' + fdate(a.hasta) : '') + '.';
const DE_MAS = 'No están los de choferes a los que les salió más de lo que pagaron: cuentan como $ 0.';
// `id`: 'total', 'sin-asignar', 'huerfanos' o la `clave` de una fila del panel.
function deDepositos(parte, id) {
  const P = panelDepositos(), todas = P.contratos.concat(P.sinAsignar), G = id === 'total' ? P.total : id === 'huerfanos' ? P.huerfanos : null;
  const filas = id === 'total' ? todas : id === 'huerfanos' ? [G] : id === 'sin-asignar' ? P.sinAsignar : todas.filter(x => x.clave === id);
  const numeros = G || (id === 'sin-asignar' ? P.totalSinAsignar : filas[0]), contrato = numeros && numeros.tramo;
  if (!numeros) return null;
  // Del total y de los huérfanos, solo los movimientos que suman ese número.
  const cuentan = G && new Set(parte === 'custodia' ? G.enCustodia : G.movimientos);
  const periodo = contrato ? periodoContrato(contrato) : id === 'total' ? 'Todos los contratos y lo que está sin asignar.'
    : id === 'huerfanos' ? 'Sin chofer, o de un chofer que ya no está en la app. No están en el total.' : 'Sin asignar a un contrato.';
  return {
    titulo: NOMBRE_DEPOSITO[parte] + (contrato ? ' · ' + (contrato.patente || 'Sin patente') : ''),
    periodo: [periodo, G && G.deMas && parte === 'custodia' ? DE_MAS : '', id === 'total' ? textoHuerfanos(P.huerfanos) : ''].filter(Boolean).join(' '),
    filas: filas.flatMap(f => f.movimientos.filter(m => !cuentan || cuentan.has(m)).map(m => ({ auto: f.tramo ? f.tramo.patente : patente(m.carId), x: {
      fecha: String(m.fecha || ''), monto: parteDeposito(m, parte), usd: null, clase: 'deposito', nombre: nombreMovimientoDeposito(m), texto: m.nota || '', choferId: m.driverId,
    } }))).filter(f => f.x.monto),
    total: money(numeros[parte]), enSuMoneda: true,
  };
}

/* ---------- Resultado por mes ---------- */
const PARTES_MES = { entro: 'Entró', salio: 'Gastos de autos', generales: 'Gastos generales', panol: 'Compras para el pañol' };
function delResultado(parte, mes) {
  const R = resultadoPorMes().meses.get(mes); if (!R) return null;
  const total = k => dosMonedasHtml(R[k].usd, R[k].ars), periodo = 'Con fecha de ese mes.';
  // Los gastos de autos y los generales, con cada parte aparte arriba del total.
  if (parte === 'gastos') return { titulo: 'Gastos · ' + nombreMes(mes), periodo, total: dosMonedasHtml(R.quedo.enUSD.gastos, R.quedo.gastos), partes: ['salio', 'generales'].map(k => [PARTES_MES[k], total(k)]),
    filas: R.quedo.movimientos.filter(x => x.clase === 'gasto').map(x => ({ x, auto: x.general ? 'Gasto general' : patente(x.carId) })) };
  const filas = R[parte].movimientos.map(x => ({ x, auto: patente(x.carId) }));
  if (parte !== 'quedo') return { titulo: PARTES_MES[parte] + ' · ' + nombreMes(mes), periodo, filas, total: total(parte) };
  return { titulo: 'Quedó · ' + nombreMes(mes), periodo, filas, total: netoHtml(R.quedo), conSigno: true, partes: ['entro', 'salio', 'generales'].map(k => [PARTES_MES[k], total(k)]) };
}

/* ---------- Los números del Panel ---------- */
// Lo que hay hoy (deuda, depósitos) está en pesos: los dólares de cada fila y del total son al dólar de hoy. Sin cotización, solo pesos.
function aHoy(D, ars) {
  const usd = alDolarDeHoy(ars);
  if (usd == null) return { ...D, total: money(ars), enSuMoneda: true };
  return { ...D, periodo: D.periodo + ' En dólares, al valor de hoy (' + textoCotizacion() + ').', filas: D.filas.map(f => ({ ...f, x: { ...f.x, usd: alDolarDeHoy(f.x.monto) } })), total: dosMonedasHtml(usd, ars), enSuMoneda: false };
}
function cobradoPanel() {
  const D = delMes(0), C = cobrosDelMesEnDosMonedas(0);
  if (C.usd == null || C.ars == null) return D; // falta alguna cotización: cada cobro queda en su moneda
  return { ...D, periodo: D.periodo + ' En dólares, cada uno al dólar de su día.', enSuMoneda: false, total: dosMonedasHtml(C.usd, C.ars),
    filas: deCobros(C.filas.map(f => f.p), () => false).map((f, i) => ({ ...f, x: { ...f.x, monto: C.filas[i].ars, usd: C.filas[i].usd } })) };
}
function atrasadoPanel() {
  const { deudores, total } = deudaDeChoferes();
  return aHoy({ titulo: 'Atrasado', periodo: 'Lo que debe hoy cada chofer. Las cuotas en dólares de los financiados no están sumadas.', unidad: ['chofer', 'choferes'], ordenado: true,
    filas: deudores.map(({ d, t, c }) => ({ auto: c ? c.patente : '', x: { fecha: null, monto: t.ars, usd: null, clase: 'deuda', nombre: d.nombre || 'Sin nombre', texto: textoDesglose({ ...t, cuotas: 0 }, true) } })) }, total);
}
function ocupacionPanel() {
  const O = ocupacionFlota(), porPatente = L => L.slice().sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  const estado = c => (sinContratoRevisar(c) ? badge('warn', TIPOS[c.tipo] + ' sin chofer') : badge(c.tipo === 'alquiler' || c.tipo === 'financiado' ? 'ok' : 'mute', TIPOS[c.tipo] || c.tipo || 'Sin estado'));
  const fila = c => '<div class="row between small" data-auto="' + esc(c.id) + '" style="padding:6px 0;gap:10px;border-top:1px solid var(--border)"><div class="grow" style="min-width:0;overflow-wrap:anywhere">' + plate(c.patente) +
    '<div class="muted">' + esc([[c.marca, c.modelo].filter(Boolean).join(' '), c.choferId ? driverName(c.choferId) : ''].filter(Boolean).join(' · ')) + '</div></div>' + estado(c) + '</div>';
  const grupo = (titulo, clave, L) => '<div class="card" data-ocupacion="' + clave + '"><b>' + titulo + ' (' + L.length + ')</b>' + (porPatente(L).map(fila).join('') || '<div class="small muted">Ninguno.</div>') + '</div>';
  return { titulo: 'Ocupación', periodo: 'Alquilados con chofer y financiados, sobre todos los autos activos (sin los vendidos ni los dados de baja).', filas: [],
    cuerpo: grupo('Alquilados', 'alquilados', O.alquilados) + (O.financiados.length ? grupo('Financiados', 'financiados', O.financiados) : '') + grupo('Sin alquilar', 'libres', O.libres),
    total: O.enCalle.length + ' de ' + O.flota.length };
}
/* ---------- Los cinco números clave (la ocupación es la de arriba) ---------- */
const filaSimple = (titulo, chico, der) => '<div class="row between small" data-fila style="padding:6px 0;gap:10px;border-top:1px solid var(--border)"><div class="grow" style="min-width:0;overflow-wrap:anywhere">' + esc(titulo) +
  (chico ? '<div class="muted">' + esc(chico) + '</div>' : '') + '</div><span style="text-align:right">' + (der || '') + '</span></div>';
const grupoSimple = (clave, titulo, filas) => '<div class="card" data-grupo="' + clave + '"><b>' + titulo + ' (' + filas.length + ')</b>' + (filas.join('') || '<div class="small muted">Ninguno.</div>') + '</div>';
const nombreChofer = d => d.nombre || 'Sin nombre';
function atrasadosPanel() {
  const A = choferesAtrasados();
  return { titulo: 'Choferes atrasados', filas: [], rotulo: 'Atrasados',
    periodo: 'Choferes activos con auto que hoy deben algo, sobre todos los choferes activos con auto. Es la misma deuda que Atrasado y Cobros: las cuotas en dólares de los financiados no cuentan.' +
      (A.otros ? ' Hay ' + A.otros + ' más que ' + (A.otros === 1 ? 'debe' : 'deben') + ', pero sin auto o inactivos: no entran en el porcentaje.' : ''),
    cuerpo: grupoSimple('atrasados', 'Deben', A.atrasados.map(({ d, t, c }) => filaSimple(nombreChofer(d), [c ? c.patente : '', textoDesglose({ ...t, cuotas: 0 }, true)].filter(Boolean).join(' · '), money(t.ars)))) +
      grupoSimple('aldia', 'Sin deuda en pesos', A.alDia.map(d => filaSimple(nombreChofer(d)))),
    total: A.pct == null ? 'Sin choferes con auto' : A.atrasados.length + ' de ' + A.activos.length + ' (' + A.pct + '%)' };
}
function promedioPanel() {
  const G = gananciaPorAuto(), D = delResultado('quedo', G.mes) || { filas: [], partes: [], conSigno: true };
  return { ...D, titulo: 'Ganancia promedio por auto · ' + nombreMes(G.mes), rotulo: 'Promedio por auto', total: G.promedio ? netoHtml(G.promedio) : 'Sin autos activos',
    periodo: 'Lo que quedó en el mes hasta hoy (lo mismo que Resultado: entró − gastos de autos − gastos generales) dividido por los autos activos de la flota. Cuentan los mismos que en Ocupación, también los parados; no cuentan los vendidos ni los dados de baja.' +
      (G.R && G.R.sinPesos ? ' Los pesos están incompletos: ' + (G.R.sinPesos === 1 ? 'hay 1 movimiento' : 'hay ' + G.R.sinPesos + ' movimientos') + ' en dólares sin cotización.' : ''),
    partes: D.partes.concat([['Quedó', netoHtml(G.quedo, true)], ['Autos activos', String(G.autos)]]) };
}
function bajasPanel() {
  const B = choferesQueSeFueron();
  return { titulo: 'Choferes que se fueron', filas: [], rotulo: 'Se fueron este mes', total: String(B.delMes.length),
    periodo: 'Choferes inactivos con la liquidación final hecha este mes: esa es la fecha de baja.' + (B.sinFecha.length ? ' A los que se marcó inactivos sin liquidación no les queda fecha de baja: van aparte y no suman.' : ''),
    cuerpo: grupoSimple('delmes', 'Este mes', B.delMes.map(x => filaSimple(nombreChofer(x.d), 'Liquidación final', fdate(x.fecha)))) +
      (B.sinFecha.length ? grupoSimple('sinfecha', 'Sin fecha de baja', B.sinFecha.map(d => filaSimple(nombreChofer(d)))) : '') };
}
function cajaPanel() {
  const C = cajaTotal(), pesos = ars => dosMonedasHtml(alDolarDeHoy(ars), ars), dolar = textoCotizacion();
  return { titulo: 'Caja', filas: [], rotulo: 'Caja', total: C.total == null ? 'Falta cargar la plata disponible' : pesos(C.total),
    periodo: 'Plata disponible + caja chica. La plata disponible se anota a mano en Más → Patrimonio de la empresa: vale lo último que se cargó. La caja chica es lo que tiene hoy cada persona del equipo, igual que en Patrimonio.' + (dolar ? ' En dólares, al valor de hoy (' + dolar + ').' : ''),
    cuerpo: grupoSimple('cajachica', 'Quién tiene la caja chica', C.personas.map(x => filaSimple(nombrePersona(x.persona), '', pesos(x.saldo)))) +
      (C.leida ? '' : '<div class="small ojo">No se pudieron leer los movimientos de la caja chica: puede faltar plata.</div>'),
    partes: [['Plata disponible', C.disponible == null ? '<span class="ojo">Sin cargar</span>' : pesos(C.disponible)], ['Caja chica', pesos(C.chica)]] };
}
const PANEL = { atrasados: atrasadosPanel, promedio: promedioPanel, bajas: bajasPanel, caja: cajaPanel, cobrado: cobradoPanel, atrasado: atrasadoPanel, ocupacion: ocupacionPanel, depositos: () => aHoy(deDepositos('custodia', 'total'), depositosEnCustodia().custodia) };

/* ---------- La ventana ---------- */
// { titulo, periodo, filas: [{ x: movimiento, auto }], total, partes?, conSigno?, enSuMoneda?, unidad?, ordenado?, cuerpo? }, o null si
// ya no existe. `rotulo`: el nombre del total, si no es una suma. `ordenado`: las filas ya vienen en orden. `cuerpo`: HTML en lugar de las filas, para lo que no es plata.
export function detalleTotal(que, id) {
  if (que === 'panel') return PANEL[id]();
  if (que === 'mes') return delMes(+id || 0);
  if (que === 'semana') return deLaSemana();
  if (que === 'tablero') return TABLERO[id](totalesTablero());
  const [origen, parte] = que.split('-');
  if (origen === 'deposito') return deDepositos(parte, id);
  if (origen === 'resultado') return delResultado(parte, id);
  if (origen === 'tablero') {
    const f = tableroSemanal().find(x => x.c.id === id);
    return f ? deUnAuto(parte, f.c, f.periodo, SIETE_DIAS) : null;
  }
  const c = carById(id); if (!c) return null;
  const r = rentabilidadAuto(c);
  return deUnAuto(parte, c, { ...r, usd: r.ingresosUSD }, r.desde ? 'Desde el ' + fdate(r.desde) + '.' : '');
}
export function verDetalleTotal(que, id) {
  if (!canVerFinanzas()) { toast('Tu usuario no tiene acceso a las finanzas'); return; }
  const D = detalleTotal(que, id);
  if (!D) { toast((que.startsWith('deposito-') ? 'Ese contrato' : que.startsWith('resultado-') ? 'Ese mes' : 'Ese auto') + ' ya no está en la lista'); return; }
  const [uno, varios] = D.unidad || ['movimiento', 'movimientos'];
  const filas = D.ordenado ? D.filas : D.filas.slice().sort((a, b) => b.x.fecha.localeCompare(a.x.fecha)); // lo más nuevo arriba
  const sinDolar = D.enSuMoneda ? 0 : filas.filter(f => f.x.usd == null).length;
  const linea = (l, v) => '<div class="row between small" style="gap:10px"><span class="muted">' + l + '</span><span style="text-align:right">' + v + '</span></div>';
  ui.desdeMas = 0; // es una ventana encima de la pantalla, no una página de Más
  openModal('<h3 style="margin-bottom:4px">' + esc(D.titulo) + '</h3><div class="small muted" style="margin-bottom:10px">' + esc(D.periodo) + (D.cuerpo ? '' : ' ' + filas.length + ' ' + (filas.length === 1 ? uno : varios) + '.') +
      (D.enSuMoneda || D.cuerpo ? '' : ' Los importes se muestran sin centavos, pero el total los suma.') + '</div>' +
    (D.cuerpo || '<div class="card">' + (filas.map(f => filaMovimiento(f.x, { auto: f.auto, resta: D.conSigno && f.x.clase === 'gasto', enSuMoneda: D.enSuMoneda })).join('') || '<div class="small muted">Sin movimientos.</div>') + '</div>') +
    '<div class="stickysave">' + (D.partes || []).map(p => linea(p[0], p[1])).join('') +
      '<div class="row between" id="detalle_total" style="gap:10px"><b>' + (D.rotulo || 'Total') + '</b><b style="text-align:right">' + D.total + '</b></div>' +
      (sinDolar && !D.conSigno ? '<div class="small muted">' + esc(textoSinCotizar(sinDolar)) + '</div>' : '') + // con signo, ya lo dice netoHtml
      '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button></div>');
  anotarLista();
}
