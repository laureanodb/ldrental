// Formulario "Editar cobro" (lista de Cobros y cuenta corriente del chofer). Qué se puede cambiar y qué más hay que
// tocar lo decide src/cobro-editar.js; acá están los permisos, el guardado y los avisos. No le manda nada a nadie.
import { S } from '../state.js';
import { de } from '../memo.js';
import { val, esc, money, moneyUSD, fdate } from '../utils.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { settings } from '../settings.js';
import { isAdmin, puedeEditarCobro, puedeModificarCobro } from '../roles.js';
import { modoConsultaActivo } from '../consulta.js';
import { carById, driverName } from '../calc.js';
import { METODOS_PAGO, METODOS_COBRO } from '../constants.js';
import { normalizarNumero } from '../numeros.js';
import { camposCambiados, preguntarConflicto } from '../conflictos.js';
import { armarEdicion, bloqueosDeCobro, cantidadDePartes, partesDelCobro, notaEditable, CONCEPTOS_COBRO, CONCEPTOS_EDITABLES } from '../cobro-editar.js';
import { mesCerradoDe } from '../../supabase/functions/_shared/mes-cerrado.js';

let abierto = null; // { id, base, driverId, faltan }: cómo estaba al abrirlo y, si se cortó, los pasos sin guardar
let guardando = false;

// Lo que define la plata de un cobro: si otra persona cambió algo de esto, no se combina con lo mío.
const PLATA = ['monto', 'tipo', 'fecha', 'choferId', 'carId', 'asignacionId', 'pesos', 'cotizacion', 'grupoCobro', 'imputacionDeposito', 'imputadoACargo', 'fueraDeContrato', 'multaIds', 'factura'];
const tocaPlata = campos => campos.some(k => PLATA.includes(k));

function sinPermiso(p) {
  if (puedeModificarCobro(p)) return '';
  if (modoConsultaActivo()) return 'Estás en modo solo consulta: no se puede editar.';
  return 'Tu usuario no puede editar este cobro. Los de más de ' + settings.cobroEdicionDias + ' días los edita solo un administrador, y los más nuevos también un supervisor.';
}

export function editarCobroForm(id, driverId) {
  const p = de('payments', 'id', id)[0];
  if (!p) { toast('Cobro no encontrado', 'error'); return; }
  const no = sinPermiso(p); if (no) { toast(no, 'error'); return; }
  abierto = { id, base: p, driverId: driverId || '', faltan: null };
  const B = bloqueosDeCobro(p), c = carById(p.carId), partes = cantidadDePartes(p), tipo = p.tipo || 'otro';
  const off = k => (B[k] ? ' disabled' : '');
  const conceptos = CONCEPTOS_COBRO.filter(([k]) => k === tipo || (!B.tipo && CONCEPTOS_EDITABLES.includes(k)));
  const metodos = B.metodo ? METODOS_COBRO : METODOS_PAGO.some(m => m[0] === p.metodo) ? METODOS_PAGO : [[p.metodo || '', p.metodo || 'Sin dato']].concat(METODOS_PAGO);
  const opciones = (L, v) => L.map(([k, t]) => '<option value="' + esc(k) + '"' + (k === v ? ' selected' : '') + '>' + esc(t) + '</option>').join('');
  const motivos = [...new Set(Object.values(B))];
  const enPesos = +p.pesos > 0;
  openModal('<h3>Editar cobro</h3>' +
    '<div class="small muted" style="margin-bottom:10px">' + (p.tipo === 'cuota' ? moneyUSD : money)(p.monto) + ' del ' + fdate(p.fecha) + (c ? ' · ' + esc(c.patente) : '') + (driverName(p.choferId) ? ' · ' + esc(driverName(p.choferId)) : '') + '</div>' +
    '<div class="two">' + (enPesos
      ? '<label class="f"><span>Pesos que te dio</span><input id="ec_pesos" inputmode="decimal" autocomplete="off" value="' + esc(p.pesos) + '"' + off('monto') + '></label><label class="f"><span>Dólar a</span><input id="ec_cotizacion" inputmode="decimal" autocomplete="off" value="' + esc(p.cotizacion || '') + '"' + off('monto') + '></label></div><div class="two">'
      : '<label class="f"><span>' + (p.tipo === 'cuota' ? 'Monto (en dólares)' : 'Monto') + '</span><input id="ec_monto" inputmode="decimal" autocomplete="off" value="' + esc(p.monto) + '"' + off('monto') + '></label>') +
    '<label class="f"><span>Fecha</span><input id="ec_fecha" type="date" value="' + esc(p.fecha || '') + '"' + off('fecha') + '></label></div>' +
    '<div class="two"><label class="f"><span>Concepto</span><select id="ec_tipo"' + off('tipo') + '>' + opciones(conceptos, tipo) + '</select></label>' +
    '<label class="f"><span>Método de pago</span><select id="ec_metodo"' + off('metodo') + '>' + opciones(metodos, p.metodo || '') + '</select></label></div>' +
    '<label class="f"><span>Nota</span><input id="ec_nota" value="' + esc(notaEditable(p)) + '"></label>' +
    motivos.map(t => '<div class="card small muted" style="margin-bottom:8px">' + esc(t) + '</div>').join('') +
    (partes > 1 ? '<div class="small muted" style="margin-bottom:10px">' + (p.imputacionDeposito && partes === 2 ? 'La fecha y el método se cambian también en la parte que pasó al depósito.' : 'La nota, la fecha y el método se cambian en las ' + partes + ' partes de este cobro repartido.') + '</div>' : '') +
    '<div class="row"><button class="btn grow" onclick="guardarEdicionCobro(\'' + esc(p.id) + '\')">Guardar cambios</button><button class="btn sec" onclick="cerrarEdicionCobro()">Cancelar</button></div>');
  // El valor elegido se pone también acá: hay navegadores que no respetan "selected" al dibujar.
  document.getElementById('ec_tipo').value = tipo;
  document.getElementById('ec_metodo').value = p.metodo || '';
}
export function cerrarEdicionCobro() {
  const volver = abierto && abierto.driverId; abierto = null;
  if (volver && window.cuentaCorrienteView) window.cuentaCorrienteView(volver); else closeModal();
}

export async function guardarEdicionCobro(id) {
  if (guardando) { toast('Ya se está guardando el cobro…', 'ok'); return; }
  guardando = true;
  try { await guardar(id); } finally { guardando = false; }
}
function leerFormulario() {
  const datos = {};
  ['nota', 'fecha', 'tipo', 'metodo', 'monto', 'pesos', 'cotizacion'].forEach(k => {
    const el = document.getElementById('ec_' + k); if (!el || el.disabled) return;
    datos[k] = ['monto', 'pesos', 'cotizacion'].includes(k) ? +normalizarNumero(val('ec_' + k)) : val('ec_' + k);
  });
  return datos;
}
// Si alguien guardó otra cosa en este cobro mientras lo editaba.
async function alChocar(antes, mio, servidor) {
  const mios = camposCambiados(antes, mio), suyos = camposCambiados(antes, servidor);
  if (tocaPlata(mios) && tocaPlata(suyos)) { toast('Otra persona cambió este cobro mientras lo editabas. No se guardó lo tuyo: volvé a abrirlo y fijate cómo quedó.', 'error'); return 'suyo'; }
  const choque = mios.filter(k => suyos.includes(k));
  return choque.length ? preguntarConflicto(choque) : 'mio';
}
async function guardar(id) {
  const p = de('payments', 'id', id)[0];
  if (!p || !abierto || abierto.id !== id) { toast('Cobro no encontrado', 'error'); return; }
  const no = sinPermiso(p); if (no) { toast(no, 'error'); return; }
  let e = abierto.faltan; // se había cortado: sigue con lo que falta
  if (!e) {
    const cambiaron = camposCambiados(abierto.base, p);
    if (tocaPlata(cambiaron) || cambiaron.includes('nota') || cambiaron.includes('metodo')) {
      toast('Este cobro cambió mientras lo editabas: te muestro cómo está ahora.', 'error'); editarCobroForm(id, abierto.driverId); return;
    }
    e = armarEdicion(p, leerFormulario());
    if (e.error) { toast(e.error, e.sinCambios ? 'ok' : 'error'); return; }
    const motivo = noSePuede(p, e.parche.fecha); if (motivo) { toast(motivo, 'error'); return; }
  }
  const esta = abierto, total = e.pasos.length;
  while (e.pasos.length) {
    const { col, id: de1, cambiar } = e.pasos[0], actual = de(col, 'id', de1)[0];
    const nuevo = actual && cambiar(actual);
    if (actual && camposCambiados(actual, nuevo).length && !(await save(col, nuevo, { soloCambios: true, alChocar }))) {
      if (e.cortado || e.pasos.length < total) { esta.faltan = Object.assign(e, { cortado: true }); toast('Quedó a medias: falta guardar una parte de lo que va junto con este cobro. Tocá Guardar cambios de nuevo para terminar.', 'error'); return; }
      // No se guardó ni el primero: no cambió nada. Si quedó lo de otra persona se muestra eso, no lo escrito antes.
      const ahora = de('payments', 'id', id)[0];
      if (!ahora) cerrarEdicionCobro(); else if (camposCambiados(p, ahora).length) editarCobroForm(id, esta.driverId);
      return;
    }
    e.pasos.shift();
  }
  terminar(id, e);
}
// Permiso y mes cerrado de todas las partes, antes de guardar la primera: que no quede un cobro cambiado a medias.
function noSePuede(p, fecha) {
  const { pagos, depositos } = partesDelCobro(p);
  if (pagos.some(x => !puedeEditarCobro(x))) return sinPermiso(pagos.find(x => !puedeEditarCobro(x)));
  if (fecha && !puedeEditarCobro({ fecha })) return 'No podés ponerle esa fecha: los cobros de más de ' + settings.cobroEdicionDias + ' días los maneja solo un administrador.';
  if (isAdmin()) return '';
  const cerrado = pagos.map(x => ['payments', x]).concat(depositos.map(x => ['depositos', x]), fecha ? [['payments', { fecha }]] : []).some(([col, x]) => mesCerradoDe(settings.mesesCerrados, col, x));
  return cerrado ? 'Ese mes está cerrado: solo un administrador puede cambiar sus cobros y gastos.' : '';
}
function terminar(id, e) {
  const p = S.payments.find(x => x.id === id) || {};
  const avisos = e.avisos.slice();
  const recibo = e.conRecibo && p.reciboNumero;
  if (recibo) avisos.push('Este cobro ya tenía el recibo ' + p.reciboNumero + '. Si lo entregaste, conviene volver a generarlo: sale con los datos nuevos y el mismo número.');
  if (!avisos.length) { cerrarEdicionCobro(); toast('Cobro actualizado', 'ok'); return; }
  const volver = abierto && abierto.driverId;
  openModal('<h3>Cobro actualizado</h3>' + avisos.map(t => '<div class="small" style="margin-bottom:10px">' + esc(t) + '</div>').join('') +
    '<div class="row">' + (recibo ? '<button class="btn grow" onclick="reciboPDF(\'' + esc(id) + '\')">Volver a generar el recibo</button>' : '') + '<button class="btn sec' + (recibo ? '' : ' grow') + '" onclick="cerrarEdicionCobro()">Cerrar</button></div>');
  abierto = { id: '', driverId: volver };
}
