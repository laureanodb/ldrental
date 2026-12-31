// Informe mensual de días parado: por auto, los días trabajados y parados del mes, y los parados por motivo.
// Se abre desde Reportes → Autos. Solo muestra: no guarda nada. No tiene plata.
import { esc, fdate, iso, today } from '../utils.js';
import { conExplicacion } from '../explicacion.js';
import { openModal } from '../modal.js';
import { plate } from '../calc.js';
import { MOTIVOS_PARADA } from '../constants.js';
import { finDeMes, mesDeFlota, mesesConDatos } from '../paradas.js';
import { nombreMes } from './cierre-mes.js';

const dias = n => n + (n === 1 ? ' día' : ' días');
const linea = (l, v) => '<div class="row between small" style="padding:3px 0;gap:10px"><span class="muted">' + l + '</span><span style="text-align:right">' + v + '</span></div>';
// Los días por motivo, en el orden de siempre. Dice cuántos salen de un motivo sugerido y no de uno elegido.
const lineasMotivo = M => MOTIVOS_PARADA.filter(([k]) => M[k]).map(([k, nombre]) => {
  const { dias: n, sugeridos } = M[k], marca = sugeridos === n ? 'sugerido' : sugeridos + (sugeridos === 1 ? ' sugerido' : ' sugeridos');
  return linea(nombre, dias(n) + (sugeridos ? ' <span class="muted">(' + marca + ')</span>' : ''));
}).join('');
const numero = (n, uno, varios, estilo) => '<b' + (estilo || '') + '>' + n + '</b> <span class="small muted">' + (n === 1 ? uno : varios) + '</span>';
const resumen = r => '<span style="text-align:right">' + numero(r.trabajados, 'trabajado', 'trabajados') + ' · ' + numero(r.parados, 'parado', 'parados', r.parados ? ' style="color:var(--debt)"' : '') + '</span>';
const extras = r => (r.tallerConChofer ? '<div class="small muted">' + dias(r.tallerConChofer) + ' en el taller con chofer asignado.</div>' : '');

function tarjeta(r, mes, tope) {
  const sabe = r.trabajados + r.parados;
  const parte = [r.desde > mes + '-01' ? 'desde el ' + fdate(r.desde) : '', r.hasta < tope ? 'hasta el ' + fdate(r.hasta) : ''].filter(Boolean).join(' ');
  return '<div class="card" data-auto="' + esc(r.c.id) + '"><div class="row between" style="gap:10px"><span>' + plate(r.c.patente) + '</span>' + (sabe ? resumen(r) : '<span class="badge b-mute">Sin datos</span>') + '</div>' +
    lineasMotivo(r.motivos) + extras(r) +
    (parte ? '<div class="small muted">En la flota ' + parte + '.</div>' : '') +
    (!sabe ? '<div class="small muted">No hay historial cargado para saber si trabajó.</div>' : r.sinDatos ? '<div class="small muted">Sin datos: ' + dias(r.sinDatos) + '.</div>' : '') + '</div>';
}
// Sin mes (o con uno que no sirve): el actual.
export function diasParadosView(elegido) {
  const hoy = iso(today()), actual = hoy.slice(0, 7), mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(elegido) && elegido <= actual ? elegido : actual;
  const { filas, total: T, sinSalida } = mesDeFlota(mes), tope = mes === actual ? hoy : finDeMes(mes), sabe = T.trabajados + T.parados;
  const meses = [...new Set(mesesConDatos().concat(mes))].sort().reverse();
  const opciones = meses.map(m => '<option value="' + m + '"' + (m === mes ? ' selected' : '') + '>' + esc(nombreMes(m)) + '</option>').join('');
  openModal('<h3>Días trabajados y parados</h3>' +
    conExplicacion('<label class="f"><span>Mes</span><select id="dp_mes" onchange="diasParadosView(this.value)">' + opciones + '</select></label>',
      'Trabajado: tenía chofer asignado. Parado: sin chofer, o en el taller aunque tenga chofer. Cuenta desde la compra y hasta la venta. ' +
      '"Sugerido" es el motivo que deduce la app; lo cambiás en Autos parados mientras el auto sigue parado. "Sin datos" son los días que no se pueden saber con lo cargado. ' +
      'De un siniestro ya cerrado no queda guardado cuándo se cerró, así que no se sugiere como motivo.', 'campo') +
    (mes === actual ? '<div class="small muted" style="margin-bottom:10px">Mes en curso: hasta hoy, ' + fdate(hoy) + '.</div>' : '') +
    (filas.length ? filas.map(r => tarjeta(r, mes, tope)).join('') : '<div class="card empty">Ese mes no hay autos en la flota.</div>') +
    (sinSalida.length ? '<div class="small muted" style="margin:0 2px 10px">Sin contar, porque se vendieron o se dieron de baja sin una fecha cargada: ' + sinSalida.map(c => esc(c.patente || 'sin patente')).join(', ') + '.</div>' : '') +
    (filas.length ? '<div class="card" id="dp_total"><div class="row between" style="gap:10px"><b>Total de la flota</b>' + resumen(T) + '</div>' +
      (sabe ? linea('Parte del tiempo que trabajaron', Math.round(T.trabajados / sabe * 100) + '%') : '') + lineasMotivo(T.motivos) + extras(T) +
      (T.sinDatos ? linea('Sin datos', dias(T.sinDatos)) : '') + '</div>' : '') +
    '<button class="btn sec block" style="margin-top:12px" onclick="closeModal()">Cerrar</button>');
}
