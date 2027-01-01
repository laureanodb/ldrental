// "Depósitos en custodia": cuánta plata es de los choferes, contrato por contrato y en total. Solo muestra: los números
// salen de panelDepositos (src/depositos-contrato.js) y cada uno se toca para ver sus movimientos.
import { S } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { esc, fdate, money } from '../utils.js';
import { canVerFinanzas, isAdmin } from '../roles.js';
import { driverName, plate, rentabilidadAuto, totalSemanaAdelantadaFlota } from '../calc.js';
import { panelDepositos, parteDeposito } from '../depositos-contrato.js';
import { notaHuerfanos } from '../depositos-ui.js';
import { totalTocable } from '../rentabilidad-ui.js';
import { nombreMovimientoDeposito, textoSaldoDeposito } from '../../supabase/functions/_shared/depositos.js';

const nombre = id => esc(driverName(id) || 'Chofer que ya no está en la lista');
const linea = (l, v) => '<div class="row between small" style="padding:4px 0;gap:10px"><span class="muted">' + l + '</span><span style="text-align:right">' + v + '</span></div>';
const COLUMNAS = [['recibido', 'Cobrado'], ['descontado', 'Aplicado a deudas o daños'], ['devuelto', 'Devuelto al chofer']];
const cent = n => Math.round(n * 100) / 100;

// Cobrado, aplicado, devuelto y en custodia de una fila (o de un total), cada uno en su renglón.
function numeros(x, movimientos, clave) {
  const tocable = (html, parte) => totalTocable(html, 'deposito-' + parte, esc(clave), (parte === 'custodia' && x.enCustodia || movimientos).some(m => parteDeposito(m, parte)));
  return COLUMNAS.map(([k, l]) => linea(l, tocable(money(x[k]), k))).join('') + (x.deMas ? linea('Salió de más: no resta', money(x.deMas)) : '') +
    '<div class="row between" style="margin-top:4px;gap:10px"><b>En custodia</b><b style="text-align:right' + (x.custodia < 0 ? ';color:var(--warn)' : '') + '">' + tocable(textoSaldoDeposito(x, money), 'custodia') + '</b></div>';
}
function tarjetaContrato(x) {
  const a = x.tramo;
  return '<div class="card" data-deposito="' + esc(x.clave) + '"><div class="row between"><b>' + nombre(a.choferId) + '</b>' + plate(a.patente) + '</div>' +
    '<div class="small muted" style="margin-bottom:4px">' + (a.desde ? fdate(a.desde) : 'Sin fecha de inicio') + ' – ' + (a.hasta ? fdate(a.hasta) : x.cerrado ? 'terminado' : 'actual') + '</div>' +
    linea('Depósito acordado', x.acordado ? money(x.acordado) : 'Sin cargar') + numeros(x, x.movimientos, x.clave) +
    (x.cerrado && x.custodia > 0 ? '<div class="small" style="color:var(--warn)">El contrato terminó y esta plata sigue guardada.</div>' : '') +
    (x.conHuerfanos ? '<div class="small muted">Lo de un chofer que ya no está en la app no está sumado en el total.</div>' : '') + '</div>';
}

// El total es el mismo de las otras pantallas (depositosEnCustodia): acá van quiénes cuentan como $ 0 y la diferencia con las fichas.
function comparacion(P) {
  const porAuto = cent(S.cars.reduce((t, c) => t + rentabilidadAuto(c).deposito, 0)), { custodia: total, negativos } = P.total;
  let h = '<div class="card" id="dep_comparacion">' + linea('Total de este panel', money(total)) + '<div class="small" style="color:var(--ok)">✓ Coincide con Reportes, Inicio y Patrimonio.</div>' +
    negativos.map(x => linea(nombre(x.driverId) + ': salió más de lo que se cobró. Cuenta como $ 0 y no resta de lo de los demás', money(x.saldo))).join('');
  h += linea('Suma de las fichas de los autos (pestaña Plata)', money(porAuto));
  if (cent(total - porAuto)) h += '<div class="small muted">La diferencia, ' + money(total - porAuto) + ', es de depósitos que no dicen de qué auto son o de autos que ya no están: la ficha muestra los que no tienen auto solo si el chofer tiene uno solo.' +
    (negativos.length || P.huerfanos.movimientos.length ? ' Además, la ficha del auto resta lo que salió de más y puede contar lo de choferes que ya no están en la app.' : '') + '</div>';
  return h + '</div>';
}

export function viewDepositos() {
  if (!canVerFinanzas()) return '';
  const P = panelDepositos(), semana = totalSemanaAdelantadaFlota();
  const orden = (a, b) => a.cerrado - b.cerrado || String(a.tramo.patente).localeCompare(String(b.tramo.patente)) || String(b.tramo.desde).localeCompare(String(a.tramo.desde));
  const L = P.contratos.slice().sort(orden), vigentes = L.filter(x => !x.cerrado || x.custodia), terminados = L.filter(x => x.cerrado && !x.custodia);
  const mezcladas = P.total.movimientos.some(m => nombreMovimientoDeposito(m) === 'Devuelto o aplicado a la deuda');
  let h = '<h1>Depósitos en custodia</h1><p class="sub">La plata de los choferes que tenés guardada: no es tuya</p>';
  h += '<div class="card" id="dep_total">' + conExplicacion('<div class="sec-t" style="margin-top:0">Total</div>', 'En custodia = cobrado − aplicado − devuelto. Lo aplicado ya cubrió deudas o daños y cuenta como ingreso. Lo que sigue en custodia es del chofer.' +
    (mezcladas ? ' Las liquidaciones viejas no guardaban qué parte se devolvió y qué parte cubrió deuda: figuran enteras en Devuelto.' : '')) + numeros(P.total, P.total.movimientos, 'total') +
    (P.huerfanos.custodia ? '<div class="small muted" id="dep_nota_huerfanos" style="margin-top:8px">' + notaHuerfanos(P.huerfanos) + '</div>' : '') + '</div>';
  h += '<h2>Por contrato</h2>' + (vigentes.map(tarjetaContrato).join('') || '<div class="card small muted">No hay contratos con depósito guardado.</div>');
  if (terminados.length) h += '<details id="dep_terminados"><summary class="sec-t" style="cursor:pointer">Contratos terminados, sin nada en custodia (' + terminados.length + ')</summary>' + terminados.map(tarjetaContrato).join('') + '</details>';
  if (P.sinAsignar.length) {
    h += '<h2>Sin asignar a un contrato</h2><div class="small muted" style="margin:0 2px 8px">Movimientos que no se sabe de qué contrato son. Están sumados en el total.</div>' +
      P.sinAsignar.map(x => '<div class="card" data-deposito="' + esc(x.clave) + '"><b>' + nombre(x.driverId) + '</b>' + numeros(x, x.movimientos, x.clave) + '</div>').join('') +
      (P.sinAsignar.length > 1 ? '<div class="card" id="dep_sin_asignar"><div class="sec-t" style="margin-top:0">Total sin asignar</div>' + numeros(P.totalSinAsignar, P.sinAsignar.flatMap(x => x.movimientos), 'sin-asignar') + '</div>' : '') +
      (isAdmin() ? '<button class="btn sec block" onclick="revisarDepositosView()">Revisar depósitos</button>' : '');
  }
  if (P.huerfanos.movimientos.length) h += '<h2>De choferes que ya no están en la app</h2><div class="small muted" style="margin:0 2px 8px">Movimientos sin chofer, o de un chofer que ya no existe. No están sumados en el total.</div>' +
    '<div class="card" id="dep_huerfanos">' + numeros(P.huerfanos, P.huerfanos.movimientos, 'huerfanos') + '</div>';
  h += '<h2>Comparado con el resto de la app</h2>' + comparacion(P);
  if (semana) h += '<div class="card" id="dep_semana">' + linea('Semana adelantada disponible', money(semana)) + '<div class="small muted">Va aparte: no es depósito y no está sumada en ningún número de esta pantalla.</div></div>';
  return h;
}
