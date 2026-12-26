// Pestaña "Plata" de la ficha del auto: lo que costó, cada cobro, cada recupero, cada gasto y lo que dejó.
// Solo muestra. Todos los números salen de rentabilidadAuto (supabase/functions/_shared/rentabilidad.js): acá no se hace ninguna cuenta.
// Los totales de Kuotta de un financiado van en una tarjeta aparte (src/kuotta-ui.js).
import { rentabilidadAuto, driverName } from '../calc.js';
import { conExplicacion } from '../explicacion.js';
import { esc, fdate, money, moneyUSD } from '../utils.js';
import { dosMonedas, dosMonedasHtml, netoHtml, resultadoVentaHtml, revisarHtml, textoPago, textoRoi } from '../rentabilidad-ui.js';
import { FALTA_COSTO, NOMBRE_CATEGORIA, enPeriodo } from '../../supabase/functions/_shared/rentabilidad.js';
import { textoMonedas } from '../../supabase/functions/_shared/dolar.js';
import { NOMBRE_METODO_DEPOSITO, esCobroConDeposito } from '../../supabase/functions/_shared/depositos.js';
import { tarjetaKuottaPlata } from '../kuotta-ui.js';
import { grupo } from './grupos.js';

const fila = (l, v) => '<div class="row between small" style="padding:2px 0;gap:10px"><span class="muted">' + l + '</span><span style="text-align:right">' + v + '</span></div>';
const conFecha = x => /^\d{4}-\d{2}-\d{2}$/.test(x.fecha);

// Las cuotas en dólares nunca se suman con los pesos: con cuotas, cada parte va en su moneda.
export const textoIngresos = (ingresos, usd, enUSD) => (usd ? textoMonedas({ ars: ingresos, usd }, money, moneyUSD) : dosMonedas(enUSD.ingresos, ingresos));

/* ---------- Lo que costó ---------- */
function monedaCargada(moneda) {
  if (moneda === 'USD') return 'cargado en dólares';
  if (moneda === 'ARS') return 'cargado en pesos';
  return '<span style="color:var(--warn)">Confirmá la moneda</span>';
}
const TRANSFERENCIA = 'Transferencia a nombre de LD';
function tarjetaCompra(c, r) {
  const U = r.enUSD, hayCompra = r.compra || U.compra;
  // Sin costoCompra, el valor viene de costoCompraUSD.
  const monedaCompra = +c.costoCompra > 0 ? monedaCargada(c.costoCompraMoneda) : 'cargado en dólares';
  const linea = (nombre, detalle, valor) => fila(nombre + (detalle ? '<div>' + detalle + '</div>' : ''), valor);
  return '<div class="card"><div class="sec-t" style="margin-top:0">Lo que pagaste</div>' +
    linea('Compra' + (c.fechaCompra ? ' · ' + esc(fdate(c.fechaCompra)) : ''), hayCompra ? monedaCompra : '', hayCompra ? dosMonedasHtml(U.compra, r.compra) : FALTA_COSTO) +
    (+c.gastosPatentamiento > 0 ? linea('Patentamiento', monedaCargada(c.gastosPatentamientoMoneda), dosMonedasHtml(U.patentamiento, r.patentamiento)) : fila('Patentamiento', 'sin cargar')) +
    (c.yaTransferido ? fila(TRANSFERENCIA, 'ya vino transferido') : +c.costoTransferencia > 0 ? linea(TRANSFERENCIA, monedaCargada(c.costoTransferenciaMoneda), dosMonedasHtml(U.transferencia, r.transferencia)) : fila(TRANSFERENCIA, 'sin cargar')) +
    (r.costosExtra || []).map(x => linea(esc(x.nombre), monedaCargada(x.moneda), dosMonedasHtml(x.usd, x.ars))).join('') +
    (r.invertido || U.invertido ? '<div class="row between" style="margin-top:6px"><b>Total</b><b style="text-align:right">' + dosMonedasHtml(U.invertido, r.invertido) + '</b></div>' : '') + '</div>';
}

/* ---------- Cada movimiento ---------- */
// Una cuota está solo en dólares. Un gasto en dólares sin cotización no tiene pesos: no se muestra "$ 0".
// `resta`: con el signo menos. `enSuMoneda`: sin los dólares al lado, para las listas cuyo total no los tiene.
function montoMovimiento(x, { resta, enSuMoneda }) {
  const s = resta ? -1 : 1;
  if (x.clase === 'usd') return moneyUSD(s * x.monto);
  if (enSuMoneda && x.monto) return money(s * x.monto);
  return dosMonedasHtml(x.usd == null ? null : s * x.usd, x.monto ? s * x.monto : null);
}
// `auto`: la patente, para las listas con movimientos de varios autos. `x.nombre`: cuando no va el de la categoría.
// `x.fecha` en null: no es un movimiento con fecha (lo que debe hoy un chofer).
export function filaMovimiento(x, opciones = {}) {
  const categoria = x.nombre || NOMBRE_CATEGORIA[x.cat] || NOMBRE_CATEGORIA.otro;
  const detalle = [x.fecha == null ? '' : conFecha(x) ? fdate(x.fecha) : 'sin fecha', opciones.auto, x.texto === categoria ? '' : x.texto, x.choferId ? driverName(x.choferId) : '', esCobroConDeposito(x.pago) ? NOMBRE_METODO_DEPOSITO : '',
    x.clase !== 'usd' && !x.monto ? 'sin cotización de ese día: no está sumado en los pesos' : ''].filter(Boolean);
  return '<div class="row between small" data-mov="' + x.clase + '" style="padding:6px 0;gap:10px;border-top:1px solid var(--border)"><div class="grow" style="min-width:0;overflow-wrap:anywhere">' + esc(categoria) +
    '<div class="muted">' + detalle.map(esc).join(' · ') + '</div></div><span style="text-align:right">' + montoMovimiento(x, opciones) + '</span></div>';
}
// Un grupo plegado, lo más nuevo arriba. Con movimientos de varios años, cada año va plegado con su total.
function grupoMovimientos(r, clave, titulo, clases, total, totalDe) {
  const L = r.movimientos.filter(x => clases.includes(x.clase)).reverse();
  if (!L.length) return '<div class="card row between small"><b>' + titulo + '</b><span class="muted">Sin movimientos</span></div>';
  const anios = new Map();
  L.forEach(x => { const a = conFecha(x) ? x.fecha.slice(0, 4) : ''; if (anios.has(a)) anios.get(a).push(x); else anios.set(a, [x]); });
  const filas = anios.size === 1 ? L.map(x => filaMovimiento(x)).join('') : [...anios].map(([a, M], i) =>
    '<details' + (i ? '' : ' open') + '><summary class="small" style="cursor:pointer;padding:8px 0"><b>' + (a || 'Sin fecha') + '</b> <span class="muted">(' + M.length + ')' + (a ? ' · ' + totalDe(enPeriodo(r, a + '-01-01', a + '-12-31')) : '') + '</span></summary>' + M.map(x => filaMovimiento(x)).join('') + '</details>').join('');
  return grupo('plata', clave, titulo + ' (' + L.length + ')', total, filas);
}

/* ---------- La pestaña ---------- */
export function seccionPlata(c) {
  const r = rentabilidadAuto(c), U = r.enUSD, vendido = Boolean(c.vendido && c.precioVenta);
  const ingresos = textoIngresos(r.ingresos, r.ingresosUSD, U), recuperos = dosMonedas(U.recuperos, r.recuperos), gastos = dosMonedas(U.gastos, r.gastos);
  return '<div class="card"><div class="sec-t" style="margin-top:0">Lo que te dejó</div>' +
    fila('Cobrado', ingresos) + fila('Recuperado del chofer', recuperos) + fila('Gastos', gastos) +
    '<div class="row between" style="margin-top:6px;gap:10px"><b>Resultado</b>' + netoHtml(r) + '</div>' +
    '' + conExplicacion('<span class="small muted">' + (r.desde ? 'Desde el ' + fdate(r.desde) : 'Cómo se calcula') + '</span>', 'Cobrado más recuperado, menos gastos. No incluye lo que pagaste por el auto.') +
    (r.falta > 0 || U.falta > 0 ? fila(vendido ? 'Faltaba recuperar antes de venderlo' : 'Falta recuperar', '<b>' + dosMonedasHtml(U.falta, r.falta) + '</b>') : '') +
    (r.roi != null || U.roi != null ? fila('Retorno (ROI)', esc(textoRoi(r))) : '') +
    (r.incompleto || vendido ? '' : fila('Lo invertido', esc(textoPago(r)))) +
    (vendido ? fila('Precio de venta', money(r.precioVenta)) + '<div class="row between" style="margin-top:6px;gap:10px"><b>Resultado con la venta</b>' + resultadoVentaHtml(r) + '</div>' : '') +
    revisarHtml(r) + '</div>' +
    tarjetaKuottaPlata(c, r) +
    tarjetaCompra(c, r) +
    '<div class="sec-t">Movimientos</div>' +
    grupoMovimientos(r, 'cobros', 'Cobros', ['ingreso', 'usd'], ingresos, p => textoIngresos(p.ingresos, p.usd, p.enUSD)) +
    grupoMovimientos(r, 'recuperos', 'Recuperado del chofer', ['recupero'], recuperos, p => dosMonedas(p.enUSD.recuperos, p.recuperos)) +
    grupoMovimientos(r, 'gastos', 'Gastos', ['gasto'], gastos, p => dosMonedas(p.enUSD.gastos, p.gastos)) +
    '<div class="card"><div class="row between"><span>Depósito en custodia</span><b>' + money(r.deposito) + '</b></div><div class="small muted">Es plata del chofer que tenés guardada: no es un ingreso y no está sumada en el resultado.</div></div>';
}
