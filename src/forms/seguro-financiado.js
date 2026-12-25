// Seguro de un auto financiado: la sección de la ficha (pestaña Seguro), el renglón de la pestaña Contrato y los formularios
// para cargar quién lo paga y cada cuota. La regla está en supabase/functions/_shared/seguro-financiado.js. Lo edita solo el
// administrador; los demás lo ven. No toca Kuotta, la deuda ni las cuotas del auto, y no le avisa nada al chofer.
import { S } from '../state.js';
import { esc, fdate, iso, money, today, val } from '../utils.js';
import { openModal, toast, volverDeForm } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { isAdmin } from '../roles.js';
import { modoConsultaActivo } from '../consulta.js';
import { badge, driverName, seguroPaga } from '../calc.js';
import { leerFechaTexto } from '../fechas.js';
import { normalizarNumero } from '../numeros.js';
import { unaALaVez } from '../cierre.js';
import { esFinanciado } from '../../supabase/functions/_shared/kuotta.js';
import { ESTADOS_CUOTA, PAGA_SEGURO, aCargoDelChofer, antesDelInicio, cuotasSeguro, debitada, devuelta, errorDeCuota, errorDeSeguro, esProporcional, montoDevuelto, normCuota, resumenSeguro, sellarCuotas } from '../../supabase/functions/_shared/seguro-financiado.js';

const autoDe = id => de('cars', 'id', id)[0];
export const puedeEditarSeguro = () => isAdmin() && !modoConsultaActivo();
const sinPermiso = () => { if (puedeEditarSeguro()) return false; toast('Solo un administrador puede cambiar el seguro del financiado', 'error'); return true; };
const nombreDe = (L, k) => (L.find(x => x[0] === k) || [0, ''])[1];
const mesTexto = m => (m ? m.slice(5) + '/' + m.slice(0, 4) : '');
// "06/2026" o "2026-06" → "2026-06". Lo que no se entiende vuelve igual, y la validación lo rechaza.
export function leerMes(s) {
  const t = String(s == null ? '' : s).trim(), a = /^(\d{4})-(\d{1,2})$/.exec(t), b = /^(\d{1,2})[/-](\d{4})$/.exec(t);
  return a ? a[1] + '-' + a[2].padStart(2, '0') : b ? b[2] + '-' + b[1].padStart(2, '0') : t;
}

/* ---------- En la ficha ---------- */
const fila = (l, v) => '<div class="row between small" style="padding:2px 0;gap:10px"><span class="muted">' + l + '</span><span style="text-align:right">' + v + '</span></div>';
const cuotas = n => n + (n === 1 ? ' cuota' : ' cuotas');
function cuotaHtml(c, q, editable) {
  const suya = aCargoDelChofer(c, q), otro = q.choferId && q.choferId !== c.choferId;
  const detalle = [q.vencimiento && 'vence ' + fdate(q.vencimiento), 'aseguradora: ' + nombreDe(ESTADOS_CUOTA, q.estado).toLowerCase(), otro && driverName(q.choferId), q.nota].filter(Boolean);
  const pago = devuelta(q) ? [q.devueltoFecha && 'devuelta el ' + fdate(q.devueltoFecha), q.devueltoMedio, montoDevuelto(q) !== +q.valor && 'cobraste ' + money(montoDevuelto(q)), q.comprobante && 'comprobante ' + q.comprobante].filter(Boolean) : [];
  const estado = devuelta(q) ? badge('ok', 'Devuelta') : !suya ? badge('mute', 'No se cobra') : debitada(q) ? badge('warn', 'Falta devolver') : badge('soft', 'Sin debitar');
  return '<div class="card row" data-cuota-seguro="' + esc(q.nro) + '"><div class="grow"><div><b>Cuota ' + esc(q.nro) + '</b> · ' + mesTexto(q.mes) + ' · ' + money(q.valor) + '</div>' +
    '<div class="small muted" style="overflow-wrap:anywhere">' + detalle.map(esc).join(' · ') + '</div>' + (pago.length ? '<div class="small muted" style="overflow-wrap:anywhere">' + pago.map(esc).join(' · ') + '</div>' : '') + '</div>' + estado +
    (editable ? '<button class="btn sec sm" onclick="cuotaSeguroForm(\'' + c.id + '\',\'' + esc(encodeURIComponent(q.nro).replace(/'/g, '%27')) + '\')">Editar</button>' : '') + '</div>';
}
// Lo que se cargó arriba y abajo de la misma pestaña y no va junto.
function avisosHtml(c, r) {
  const A = [];
  if (r.exceptuado && seguroPaga(c) !== 'chofer') A.push('En "Datos del seguro" dice que lo pagás vos: mientras tenga un monto mensual, la app sigue sumando un estimado como gasto tuyo. Si lo paga el chofer, elegí "El chofer, por su cuenta".');
  if (!r.exceptuado && seguroPaga(c) === 'recupera') A.push('En "Datos del seguro" está elegido "Yo, y se lo cobro al chofer": eso le suma el seguro a su deuda en LD, además de estas cuotas. Para no cobrarlo dos veces, elegí "Yo, es costo mío".');
  return A.map(a => '<div class="small" style="color:var(--warn);margin-top:6px">' + a + '</div>').join('');
}
export function seccionSeguroFinanciado(c) {
  const r = resumenSeguro(c), editable = puedeEditarSeguro();
  if (!r && !esFinanciado(c)) return '';
  const boton = (t, f) => '<button class="btn sec sm" onclick="' + f + '(\'' + c.id + '\')">' + t + '</button>';
  let h = '<div class="sec-t">Seguro del financiado</div>';
  if (!r) return h + '<div class="card" data-seguro-financiado><div class="small muted">Todavía no se cargó quién paga el seguro.</div>' + (editable ? '<div style="margin-top:8px">' + boton('Cargar', 'seguroFinanciadoForm') + '</div>' : '') + '</div>';
  const cfg = c.seguroFinanciado, F = r.primera;
  h += '<div class="card" data-seguro-financiado>' + fila('Lo paga', '<b>' + esc(nombreDe(PAGA_SEGURO, cfg.paga)) + '</b>') +
    (c.aseguradora || c.polizaNumero ? fila('Póliza', esc([c.aseguradora, c.polizaNumero && 'N° ' + c.polizaNumero].filter(Boolean).join(' · '))) : '') +
    (cfg.titular ? fila('Titular', esc(cfg.titular)) : '') + (cfg.medioPago ? fila('Medio de pago', esc(cfg.medioPago)) : '') +
    (cfg.inicio ? fila('Inicio de la financiación', fdate(cfg.inicio)) : '') + ((cfg.anulaciones || []).length ? fila('Anulaciones', cfg.anulaciones.map(fdate).join(', ')) : '');
  if (r.exceptuado) h += '<div class="small muted" style="margin-top:6px">Lo paga el chofer por su cuenta: no te debe nada del seguro.</div>';
  else if (!r.seCobra) h += '<div class="small muted" style="margin-top:6px">Lo pagás vos y no se le cobra al chofer.</div>';
  else {
    h += fila('Primera cuota del chofer', F ? 'Cuota ' + esc(F.nro) + ' · ' + mesTexto(F.mes) : 'ninguna todavía') +
      fila('Total que tiene que devolver', '<b>' + money(r.total) + '</b>') + fila('Devuelto', money(r.devuelto)) +
      '<div class="row between" style="margin-top:6px"><b>Pendiente</b><b style="color:' + (r.pendiente > 0 ? 'var(--bad)' : 'var(--ok)') + '">' + money(r.pendiente) + '</b></div>' +
      (r.diferencia ? '<div class="small muted">Lo devuelto es ' + money(Math.abs(r.diferencia)) + (r.diferencia > 0 ? ' más' : ' menos') + ' que el valor de esas cuotas.</div>' : '') +
      (r.sinDebitar.n ? '<div class="small muted">Aparte, ' + cuotas(r.sinDebitar.n) + ' por ' + money(r.sinDebitar.monto) + ' que la aseguradora todavía no te debitó: se suman cuando figuren pagadas.</div>' : '');
  }
  h += r.anteriores.map(x => '<div class="small" style="color:var(--warn);margin-top:4px">' + esc(driverName(x.choferId)) + ' (comprador anterior) quedó debiendo ' + money(x.pendiente) + ' de seguro.</div>').join('') + avisosHtml(c, r) +
    (editable ? '<div class="row" style="margin-top:8px">' + boton('Editar', 'seguroFinanciadoForm') + boton('+ Agregar cuota', 'cuotaSeguroForm') + '</div>' : '') + '</div>';
  const L = r.cuotas.slice().reverse().map(q => cuotaHtml(c, q, editable));
  return h + (L.length ? '<div class="small muted" style="margin:0 0 6px">"Aseguradora: pagada" quiere decir que te la debitaron a vos, no que el chofer te la devolvió.</div>' : '') + L.slice(0, 6).join('') +
    (L.length > 6 ? '<details style="margin-bottom:8px"><summary class="small muted" style="cursor:pointer">Ver las ' + (L.length - 6) + ' cuotas anteriores</summary>' + L.slice(6).join('') + '</details>' : '');
}
// En la pestaña Contrato, al lado de lo que debe: siempre aparte, sin sumarlo.
export function avisoSeguroFinanciado(c) {
  const r = esFinanciado(c) ? resumenSeguro(c) : null;
  if (!r || !(r.pendiente > 0)) return '';
  return '<div class="card" data-seguro-pendiente><div class="row between"><span class="muted">Además debe del seguro</span><b style="color:var(--bad)">' + money(r.pendiente) + '</b></div>' +
    '<div class="small muted">' + cuotas(r.nPendientes) + ' que pagaste vos y todavía no te devolvió. Va aparte: no está sumado a las cuotas del auto ni a los totales de Kuotta.</div></div>';
}

/* ---------- Guardar ---------- */
const quien = () => (S.user && S.user.email) || '';
const guardar = (c, cfg, L) => save('cars', Object.assign({}, c, { seguroFinanciado: cfg }, L.length || c.seguroCuotas ? { seguroCuotas: sellarCuotas(c, cfg, L) } : {}));
const opciones = (L, elegido) => L.map(x => '<option value="' + x[0] + '"' + (x[0] === elegido ? ' selected' : '') + '>' + x[1] + '</option>').join('');
const campo = (label, id, v, extra = '') => '<label class="f"><span>' + label + '</span><input id="' + id + '" value="' + esc(v == null ? '' : v) + '" ' + extra + '></label>';
const botones = f => '<div class="row" style="margin-top:14px"><button class="btn grow" onclick="' + f + '">Guardar</button><button class="btn sec" onclick="volverDeForm(\'seguro\')">Cancelar</button></div>';

export function seguroFinanciadoForm(carId) {
  if (sinPermiso()) return;
  const c = autoDe(carId); if (!c) { toast('Auto no encontrado'); return; }
  const s = c.seguroFinanciado || { paga: '', cobrar: true, inicio: c.inicio || '' };
  openModal('<h3>Seguro del financiado · ' + esc(c.patente || '') + '</h3>' +
    '<label class="f"><span>¿Quién paga el seguro?</span><select id="sf_paga"><option value="">Elegir</option>' + opciones(PAGA_SEGURO, s.paga) + '</select></label>' +
    '<label class="chk"><input type="checkbox" id="sf_cobrar"' + (s.cobrar === false ? '' : ' checked') + '><span>Se le cobra al chofer <small>si lo paga Laureano</small></span></label>' +
    campo('Inicio de la financiación <small>desde acá el seguro le corresponde al chofer</small>', 'sf_inicio', s.inicio, 'type="date"') +
    '<div class="two">' + campo('Titular de la póliza', 'sf_titular', s.titular) + campo('Medio de pago <small>solo los últimos 4 números</small>', 'sf_medio', s.medioPago, 'placeholder="ej: VISA 1234" autocomplete="off"') + '</div>' +
    campo('Anulaciones de la póliza <small>fechas separadas por coma, opcional</small>', 'sf_anulaciones', (s.anulaciones || []).map(fdate).join(', '), 'placeholder="dd/mm/aaaa"') +
    '<div class="small muted">La aseguradora y el número de póliza se cambian en "Datos del seguro", en la misma pestaña.</div>' +
    botones('guardarSeguroFinanciado(\'' + c.id + '\')'));
}
export function guardarSeguroFinanciado(carId) {
  return unaALaVez('seguro' + carId, async () => {
    if (sinPermiso()) return;
    const c = autoDe(carId); if (!c) return;
    const fechas = val('sf_anulaciones').split(/[,;]/).map(x => x.trim()).filter(Boolean).map(leerFechaTexto), mala = fechas.find(x => x.error);
    if (mala) { toast('Anulaciones: ' + mala.error, 'error'); return; }
    const cfg = Object.assign({}, c.seguroFinanciado, {
      paga: val('sf_paga'), cobrar: document.getElementById('sf_cobrar').checked, inicio: val('sf_inicio'), titular: val('sf_titular'), medioPago: val('sf_medio'),
      anulaciones: [...new Set(fechas.map(x => x.valor))].sort(),
    });
    const error = errorDeSeguro(cfg); if (error) { toast('Seguro: ' + error, 'error'); return; }
    if (!(await guardar(c, cfg, cuotasSeguro(c)))) return;
    volverDeForm('seguro'); toast('Seguro guardado');
  });
}

export function cuotaSeguroForm(carId, nroCodificado) {
  if (sinPermiso()) return;
  const c = autoDe(carId); if (!c) { toast('Auto no encontrado'); return; }
  if (!c.seguroFinanciado) { toast('Primero cargá quién paga el seguro'); return; }
  const nro = nroCodificado ? decodeURIComponent(nroCodificado) : '', ex = nro ? cuotasSeguro(c).find(q => q.nro === nro) : null;
  if (nro && !ex) { toast('Esa cuota ya no está'); return; }
  const q = ex || { estado: 'pagada', cobrar: true, devolucion: 'pendiente' };
  openModal('<h3>' + (ex ? 'Cuota ' + esc(q.nro) : 'Nueva cuota') + ' del seguro · ' + esc(c.patente || '') + '</h3>' +
    '<div class="two">' + campo('Número de cuota <small>6, o 6-prop si es proporcional</small>', 'sc_nro', q.nro, ex ? 'disabled' : '') + campo('Mes', 'sc_mes', mesTexto(q.mes), 'placeholder="mm/aaaa"') + '</div>' +
    '<div class="two">' + campo('Vencimiento', 'sc_vencimiento', q.vencimiento, 'type="date"') + campo('Valor en pesos', 'sc_valor', q.valor, 'inputmode="decimal"') + '</div>' +
    '<label class="f"><span>Estado según la aseguradora <small>pagada o cobrada: ya te la debitó a vos</small></span><select id="sc_estado">' + opciones(ESTADOS_CUOTA, q.estado) + '</select></label>' +
    '<label class="chk"><input type="checkbox" id="sc_cobrar"' + (q.cobrar ? ' checked' : '') + '><span>Se le cobra al chofer</span></label>' +
    '<label class="f"><span>¿El chofer ya la devolvió?</span><select id="sc_devolucion" onchange="onDevolucionSeguro()"><option value="pendiente">No, está pendiente</option><option value="devuelto"' + (devuelta(q) ? ' selected' : '') + '>Sí, la devolvió</option></select></label>' +
    '<div id="sc_dev_box"' + (devuelta(q) ? '' : ' style="display:none"') + '><div class="two">' + campo('Fecha', 'sc_devFecha', q.devueltoFecha, 'type="date" max="' + iso(today()) + '"') + campo('Monto cobrado', 'sc_devMonto', q.devueltoMonto, 'inputmode="decimal"') + '</div>' +
    '<div class="two">' + campo('Medio', 'sc_devMedio', q.devueltoMedio, 'placeholder="ej: transferencia"') + campo('Comprobante <small>opcional</small>', 'sc_comprobante', q.comprobante) + '</div></div>' +
    campo('Nota <small>opcional</small>', 'sc_nota', q.nota) + botones('guardarCuotaSeguro(\'' + c.id + '\',\'' + esc(nroCodificado || '') + '\')'));
}
// Al marcarla devuelta propone hoy y el valor de la cuota.
export function onDevolucionSeguro() {
  const si = val('sc_devolucion') === 'devuelto', poner = (id, v) => { const el = document.getElementById(id); if (!el.value) el.value = v; };
  document.getElementById('sc_dev_box').style.display = si ? '' : 'none';
  if (si) { poner('sc_devFecha', iso(today())); poner('sc_devMonto', val('sc_valor')); }
}
export function guardarCuotaSeguro(carId, nroCodificado) {
  return unaALaVez('seguro' + carId, async () => {
    if (sinPermiso()) return;
    const c = autoDe(carId); if (!c || !c.seguroFinanciado) return;
    const L = cuotasSeguro(c), nro = nroCodificado ? decodeURIComponent(nroCodificado) : normCuota(val('sc_nro')), ex = L.find(q => q.nro === nro);
    if (nroCodificado && !ex) { toast('Esa cuota ya no está', 'error'); return; }
    if (!nroCodificado && ex) { toast('Este auto ya tiene la cuota ' + nro + ' (' + mesTexto(ex.mes) + '). Si es de otra póliza, usá otro número, por ejemplo ' + iso(today()).slice(0, 4) + '-' + nro, 'error'); return; }
    const numero = id => { const t = normalizarNumero(val(id)).trim(); return t === '' ? null : Number(t); }, si = val('sc_devolucion') === 'devuelto', vencimiento = val('sc_vencimiento'), hoy = iso(today());
    const q = Object.assign({}, ex, {
      nro, mes: leerMes(val('sc_mes')) || vencimiento.slice(0, 7), vencimiento, valor: numero('sc_valor'), estado: val('sc_estado'), cobrar: document.getElementById('sc_cobrar').checked,
      devolucion: si ? 'devuelto' : 'pendiente', devueltoFecha: si ? val('sc_devFecha') : '', devueltoMedio: si ? val('sc_devMedio') : '', devueltoMonto: si ? numero('sc_devMonto') : null,
      comprobante: si ? val('sc_comprobante') : '', nota: val('sc_nota'),
    }, ex ? { editadoPor: quien(), editadoEl: hoy } : { cargadoPor: quien(), cargadoEl: hoy });
    const error = errorDeCuota(q, hoy); if (error) { toast('Cuota: ' + error, 'error'); return; }
    const anterior = q.cobrar && !esProporcional(q) && (!q.choferId || q.choferId === c.choferId) && antesDelInicio(c.seguroFinanciado, q);
    if (anterior) q.cobrar = false;
    if (!(await guardar(c, c.seguroFinanciado, ex ? L.map(x => (x.nro === nro ? q : x)) : L.concat([q])))) return;
    volverDeForm('seguro'); toast('Cuota guardada' + (anterior ? '. Es anterior al inicio de la financiación: no se le cobra al chofer' : ''));
  });
}
