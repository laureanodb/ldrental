// Ficha del chofer para mirar: lo que debe, los últimos movimientos y sus datos principales. Es lo primero que se abre
// al tocar un chofer; "Editar" abre el formulario de siempre (driverForm). No guarda nada.
// Los saldos y los movimientos son los de la cuenta corriente, así siempre coinciden.
import { S } from '../state.js';
import { $, esc, fdate } from '../utils.js';
import { badge, vs, plate, estadoGeneralChofer, estadoPlan } from '../calc.js';
import { ETAPAS_PROSPECTO } from '../constants.js';
import { openModal } from '../modal.js';
import { modoConsultaActivo } from '../consulta.js';
import { de } from '../memo.js';
import { anotarFicha } from '../rutas.js';
import { esComprador } from '../personas.js';
import { avatarChofer } from '../avatar.js';
import { periodosPorChofer, avisosHistorial } from '../historial-chofer.js';
import { tarjetaSaldos, movimientosCuenta, filaMovimiento } from './cuenta.js';
import { seccionCambiosDatos } from './portal-pedidos.js';
import { seccionPedidosChofer } from './pedidos-chofer.js';

const ULTIMOS = 10;
const ESTADO = { ok: 'Todo al día', soft: 'Todo al día', warn: 'Algo pendiente', bad: 'Requiere atención' };
const SIN_CARGAR = '<span class="muted">Sin cargar</span>';

function estadoBadge(d) {
  if (d.prospecto) return badge('info', 'Prospecto · ' + (ETAPAS_PROSPECTO.find(x => x[0] === d.etapaProspecto) || [0, 'Contacto inicial'])[1]);
  if (d.inactivo) return badge('mute', 'Inactivo');
  const e = estadoGeneralChofer(d);
  return badge(e, ESTADO[e]);
}
// ¿Mandó algo desde el portal que se ve o se resuelve en la ficha completa?
const hayDelPortal = d => Boolean(seccionCambiosDatos(d) || seccionPedidosChofer(d) ||
  (d.comprobantesPortal || []).some(x => !x.revisado) || (d.docsPortal || []).some(x => !x.revisado && !x.rechazado));

const fila = (l, html) => '<div class="row between" style="padding:4px 0;gap:12px"><span class="muted">' + l + '</span><span style="text-align:right;min-width:0;overflow-wrap:anywhere">' + html + '</span></div>';
const siempre = (l, v) => fila(l, v ? esc(v) : SIN_CARGAR);
const siHay = (l, v) => (v ? fila(l, esc(v)) : '');
function vence(l, f) {
  const v = f && vs(f);
  return fila(l, f ? fdate(f) + (v && v.cls !== 'ok' ? ' ' + badge(v.cls, v.t) : '') : SIN_CARGAR);
}
function datosPrincipales(d) {
  const em = d.contactoEmergencia || {};
  return '<div class="sec-t">Datos principales</div><div class="card">' +
    siempre('Teléfono', d.tel) + siempre('DNI', d.dni) + siHay('CUIT/CUIL', d.cuit) + siempre('Domicilio', d.domicilio) +
    vence('Licencia', d.licVenc) + siHay('Tipo de licencia', d.tipoLicencia) + (d.antecedentesVenc ? vence('Antecedentes', d.antecedentesVenc) : '') +
    (d.fechaIngreso ? fila('Trabaja con la empresa desde', fdate(d.fechaIngreso)) : '') +
    siHay('Contacto de emergencia', [em.nombre, em.tel].filter(Boolean).join(' · ')) +
    siHay('Garante', [d.garanteNombre, d.garanteTel].filter(Boolean).join(' · ')) + siHay('Notas', d.notas) + '</div>';
}

// Lo que no cierra en su historial de autos o en la fecha de ingreso. Solo avisa: no frena nada ni cambia datos.
function avisosHistorialHtml(d) {
  const L = avisosHistorial(d, periodosPorChofer(S.cars).get(d.id));
  return L.length ? '<div class="card small" id="fc_avisos" style="border-color:var(--warn)"><b>Para revisar</b>' + L.map(x => '<div style="margin-top:4px">' + esc(x.texto) + '</div>').join('') + '</div>' : '';
}

export function fichaChoferView(id) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  const autos = de('cars', 'choferId', id).filter(c => c.choferId === id && !c.vendido);
  const M = movimientosCuenta(id), plan = estadoPlan(d), consulta = modoConsultaActivo();
  const abrir = "driverForm('" + d.id + "')";
  let h = '<h3 data-ayuda="Chofer">' + avatarChofer(d) + esc(d.nombre) + (esComprador(d) ? ' <span class="badge b-info">Comprador</span>' : '') + '</h3>' +
    '<div class="card">' + fila('Estado', estadoBadge(d)) +
    fila(autos.length > 1 ? 'Autos' : 'Auto', autos.length ? autos.map(c => '<a class="tap" onclick="carForm(\'' + c.id + '\')">' + plate(c.patente) + '</a>').join(' ') : '<span class="muted">Sin auto asignado</span>') +
    (plan ? fila('Plan de pagos', plan.cumplido ? badge('ok', 'Cumplido') : plan.alDia ? badge('ok', 'Al día') : badge('bad', 'Atrasado')) : '') + '</div>';
  if (hayDelPortal(d)) h += '<div class="card row between" style="border-color:var(--warn)"><span class="small">Mandó algo desde el portal: está en la ficha completa.</span><button class="btn sec sm" onclick="' + abrir + '">Ver</button></div>';
  h += avisosHistorialHtml(d);
  h += '<div class="sec-t">Saldo</div>' + tarjetaSaldos(id) +
    '<div class="sec-t">Últimos movimientos</div>' + (M.length ? M.slice(-ULTIMOS).reverse().map(x => filaMovimiento(x)).join('') : '<div class="card empty">Sin movimientos todavía.</div>') +
    '<button class="btn sec block" style="margin:10px 0 14px" onclick="cuentaCorrienteView(\'' + d.id + '\')">Ver la cuenta corriente completa</button>' +
    datosPrincipales(d) +
    // Quien no puede editar no ve "Editar", pero sigue llegando a todo lo demás: la ficha completa se abre bloqueada.
    '<div class="row stickysave"><button class="btn ' + (consulta ? 'sec ' : '') + 'grow" onclick="' + abrir + '">' + (consulta ? 'Ver ficha completa' : 'Editar') + '</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>';
  openModal(h);
  $('#modal').classList.remove('lectura'); // si se llegó desde la ficha de un auto, que no tape los botones de abajo
  anotarFicha('chofer', d);
}
