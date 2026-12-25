// "Resultado por mes": lo que entró, lo que salió en gastos de autos, los gastos generales aparte y lo que quedó. Solo muestra:
// los números salen de resultadoPorMes (la misma cuenta que la rentabilidad) y cada uno se toca para ver sus movimientos.
import { ui } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { esc, iso, today } from '../utils.js';
import { canVerFinanzas } from '../roles.js';
import { resultadoPorMes } from '../calc.js';
import { nombreMes } from '../forms/cierre-mes.js';
import { dosMonedasHtml, netoHtml, totalTocable } from '../rentabilidad-ui.js';
import { sumarMes } from '../../supabase/functions/_shared/gastos-vigentes.js';

const linea = (l, v) => '<div class="row between small" style="padding:4px 0;gap:10px"><span class="muted">' + l + '</span><span style="text-align:right">' + v + '</span></div>';
const REGLAS = [
  'Son las mismas reglas que la rentabilidad de cada auto. Entró: alquileres, cuotas cargadas en LD y lo recuperado del chofer (multas, daños y otros cargos).',
  'El depósito aplicado a una deuda cuenta como ingreso. El que sigue en custodia, no: es del chofer.',
  'No cuentan como ingreso la semana adelantada, la devolución de adelantos ni las ventas del pañol. Cierre de mes suma todos los cobros.',
  'El seguro a cargo del chofer queda afuera de los dos lados: ni lo que se le cobra ni lo que se paga.',
  'Los gastos de autos incluyen mantenimientos, multas, siniestros y repuestos usados. Cierre de mes suma solo los gastos cargados.',
  'Las compras para el pañol no restan cuando se compran, sino cuando el repuesto se usa en un auto: así no se cuentan dos veces.',
  'La compra y la venta de un auto no están en el mes: se ven en la rentabilidad de ese auto.',
];

function tarjetaMes(mes, R) {
  const titulo = '<div class="card" data-mes="' + mes + '"><b>' + esc(nombreMes(mes)) + '</b>';
  if (!R) return titulo + '<div class="small muted">Sin cobros ni gastos.</div></div>';
  const numero = k => totalTocable(dosMonedasHtml(R[k].usd, R[k].ars), 'resultado-' + k, mes, R[k].movimientos.length);
  const F = R.financiados, deFinanciados = [['entró ', F.entro], ['salió ', F.salio]].filter(x => x[1].movimientos.length).map(([l, x]) => l + dosMonedasHtml(x.usd, x.ars));
  return titulo + linea('Entró', numero('entro')) + linea('Salió en gastos de autos', numero('salio')) + linea('Gastos generales', numero('generales')) +
    '<div class="row between" style="margin-top:4px;gap:10px"><b>Quedó</b>' + totalTocable(netoHtml(R.quedo), 'resultado-quedo', mes, R.quedo.movimientos.length) + '</div>' +
    (R.sinPesos ? '<div class="small" style="color:var(--warn)">Los pesos están incompletos: ' + R.sinPesos + (R.sinPesos === 1 ? ' movimiento' : ' movimientos') + ' en dólares sin cotización de ese día.</div>' : '') +
    (deFinanciados.length ? '<div class="small muted" style="margin-top:4px">De esto, autos que son o fueron financiados: ' + deFinanciados.join(' · ') + '. Lo que está solo en Kuotta no está sumado.</div>' : '') +
    (R.panol.movimientos.length ? linea('Compras para el pañol (no restan acá)', numero('panol')) : '') + '</div>';
}

export function viewResultadoMes() {
  if (!canVerFinanzas()) return '';
  const { meses, sinFecha } = resultadoPorMes(), actual = iso(today()).slice(0, 7), elegido = ui.resultadoMes;
  const conDatos = [...meses.keys()].sort(), primero = conDatos[0] || actual;
  const ultimos = n => Array.from({ length: n }, (_, i) => sumarMes(actual, -i)).filter((m, i) => !i || m >= primero);
  // Un mes elegido que ya no tiene movimientos se sigue mostrando, vacío.
  const unMes = /^\d{4}-\d{2}$/.test(elegido), opciones = [...new Set(conDatos.concat(actual, unMes ? elegido : []))].sort().reverse();
  const opcion = (v, l) => '<option value="' + v + '"' + (elegido === v ? ' selected' : '') + '>' + esc(l) + '</option>';
  return '<h1>Resultado por mes</h1><p class="sub">Lo que entró, lo que salió y lo que quedó</p>' +
    conExplicacion('<label class="f"><span>Qué meses ver</span><select id="resultado_mes" onchange="ui.resultadoMes=this.value;render()">' + opcion('6', 'Los últimos 6 meses') + opcion('12', 'Los últimos 12 meses') + opciones.map(m => opcion(m, nombreMes(m))).join('') + '</select></label>', 'Quedó = entró − gastos de autos − gastos generales. En dólares, cada movimiento al dólar de su día; al lado, en pesos.', 'campo') +
    (unMes ? [elegido] : ultimos(elegido === '12' ? 12 : 6)).map(m => tarjetaMes(m, meses.get(m))).join('') +
    (sinFecha ? '<div class="small" style="color:var(--warn);margin:0 2px 8px">Hay ' + sinFecha + (sinFecha === 1 ? ' movimiento' : ' movimientos') + ' sin una fecha válida: no están en ningún mes.</div>' : '') +
    '<details class="card" id="resultado_reglas"><summary class="small" style="cursor:pointer"><b>Qué cuenta y por qué puede no dar igual que Cierre de mes</b></summary><div class="small muted">' +
    REGLAS.map(x => '<div style="padding:2px 0">• ' + x + '</div>').join('') + '</div></details>';
}
