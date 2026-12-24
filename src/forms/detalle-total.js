// De dónde sale un total: la lista de cobros y gastos que lo forman (se abre con totalTocable, de src/rentabilidad-ui.js).
// Solo muestra. La lista y el total salen de la misma función que calcula el número de la pantalla (rentabilidadAuto,
// tableroSemanal, cobrosDelMes, metaSemanal, panelDepositos, resultadoPorMes): acá no se suma nada.
import { carById, cobrosDelMes, rentabilidadAuto, resultadoPorMes, tableroSemanal, totalesTablero } from '../calc.js';
import { nombreMetodo } from '../constants.js';
import { openModal, toast } from '../modal.js';
import { netoHtml, dosMonedasHtml } from '../rentabilidad-ui.js';
import { canVerFinanzas } from '../roles.js';
import { anotarLista } from '../rutas.js';
import { ui } from '../state.js';
import { esc, fdate, money, moneyUSD, today } from '../utils.js';
import { panelDepositos, parteDeposito } from '../depositos-contrato.js';
import { esCobroConDeposito, nombreMovimientoDeposito } from '../../supabase/functions/_shared/depositos.js';
import { esEnDolares, textoMonedas, textoSinCotizar } from '../../supabase/functions/_shared/dolar.js';
import { nombreMes } from './cierre-mes.js';
import { metaSemanal } from './meta-semanal.js';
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
  return { titulo: 'Cobrado esta semana', periodo: 'Del ' + fdate(m.desde) + ' al ' + fdate(m.hasta) + '. Solo alquileres y cuotas.', total: monedas(m.cobrado, m.cobradoUSD), enSuMoneda: true,
    filas: deCobros(m.filas.flatMap(f => f.alquileres), () => false).concat(deCobros(m.filas.flatMap(f => f.cuotas), () => true)) };
}

/* ---------- Depósitos en custodia ---------- */
const NOMBRE_DEPOSITO = { recibido: 'Depósito cobrado', descontado: 'Depósito aplicado', devuelto: 'Depósito devuelto', custodia: 'Depósito en custodia' };
const periodoContrato = a => 'Contrato ' + (a.desde ? 'desde el ' + fdate(a.desde) : 'sin fecha de inicio') + (a.hasta ? ' hasta el ' + fdate(a.hasta) : '') + '.';
// `id`: 'total', 'sin-asignar' o la `clave` de una fila del panel.
function deDepositos(parte, id) {
  const P = panelDepositos(), todas = P.contratos.concat(P.sinAsignar);
  const filas = id === 'total' ? todas : id === 'sin-asignar' ? P.sinAsignar : todas.filter(x => x.clave === id);
  const numeros = id === 'total' ? P.total : id === 'sin-asignar' ? P.totalSinAsignar : filas[0], contrato = numeros && numeros.tramo;
  if (!numeros) return null;
  return {
    titulo: NOMBRE_DEPOSITO[parte] + (contrato ? ' · ' + (contrato.patente || 'Sin patente') : ''),
    periodo: contrato ? periodoContrato(contrato) : id === 'total' ? 'Todos los contratos y lo que está sin asignar.' : 'Sin asignar a un contrato.',
    filas: filas.flatMap(f => f.movimientos.map(m => ({ auto: f.tramo ? f.tramo.patente : patente(m.carId), x: {
      fecha: String(m.fecha || ''), monto: parteDeposito(m, parte), usd: null, clase: 'deposito', nombre: nombreMovimientoDeposito(m), texto: m.nota || '', choferId: m.driverId,
    } }))).filter(f => f.x.monto),
    total: money(numeros[parte]), enSuMoneda: true,
  };
}

/* ---------- Resultado por mes ---------- */
const PARTES_MES = { entro: 'Entró', salio: 'Gastos de autos', generales: 'Gastos generales', panol: 'Compras para el pañol' };
function delResultado(parte, mes) {
  const R = resultadoPorMes().meses.get(mes); if (!R) return null;
  const filas = R[parte].movimientos.map(x => ({ x, auto: patente(x.carId) })), total = k => dosMonedasHtml(R[k].usd, R[k].ars), periodo = 'Con fecha de ese mes.';
  if (parte !== 'quedo') return { titulo: PARTES_MES[parte] + ' · ' + nombreMes(mes), periodo, filas, total: total(parte) };
  return { titulo: 'Quedó · ' + nombreMes(mes), periodo, filas, total: netoHtml(R.quedo), conSigno: true, partes: ['entro', 'salio', 'generales'].map(k => [PARTES_MES[k], total(k)]) };
}

/* ---------- La ventana ---------- */
// { titulo, periodo, filas: [{ x: movimiento, auto }], total, partes?, conSigno?, enSuMoneda? }, o null si ya no existe.
export function detalleTotal(que, id) {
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
  const filas = D.filas.slice().sort((a, b) => b.x.fecha.localeCompare(a.x.fecha)); // lo más nuevo arriba
  const sinDolar = D.enSuMoneda ? 0 : filas.filter(f => f.x.usd == null).length;
  const linea = (l, v) => '<div class="row between small" style="gap:10px"><span class="muted">' + l + '</span><span style="text-align:right">' + v + '</span></div>';
  ui.desdeMas = 0; // es una ventana encima de la pantalla, no una página de Más
  openModal('<h3 style="margin-bottom:4px">' + esc(D.titulo) + '</h3><div class="small muted" style="margin-bottom:10px">' + esc(D.periodo) + ' ' + filas.length + (filas.length === 1 ? ' movimiento.' : ' movimientos.') +
      (D.enSuMoneda ? '' : ' Los importes se muestran sin centavos, pero el total los suma.') + '</div>' +
    '<div class="card">' + (filas.map(f => filaMovimiento(f.x, { auto: f.auto, resta: D.conSigno && f.x.clase === 'gasto', enSuMoneda: D.enSuMoneda })).join('') || '<div class="small muted">Sin movimientos.</div>') + '</div>' +
    '<div class="stickysave">' + (D.partes || []).map(p => linea(p[0], p[1])).join('') +
      '<div class="row between" id="detalle_total" style="gap:10px"><b>Total</b><b style="text-align:right">' + D.total + '</b></div>' +
      (sinDolar && !D.conSigno ? '<div class="small muted">' + esc(textoSinCotizar(sinDolar)) + '</div>' : '') + // con signo, ya lo dice netoHtml
      '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button></div>');
  anotarLista();
}
