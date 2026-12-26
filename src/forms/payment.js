import { telWa } from '../telefono.js';
import { conExplicacion } from '../explicacion.js';
import { TIPOS_APLICAR, planAplicacion, textoPlan, registrarCobroAplicado, deshacerAplicacion } from '../cobro-aplicar.js';
const APLICA = ['auto', 'multa', 'adelanto', 'cargo']; // los mismos de TIPOS_APLICAR (cobro-aplicar.js)
import { aplicacionDe, borrarAplicacion } from '../deposito-aplicado.js';
import { S } from '../state.js';
import { $, val, uid, iso, today, esc, money, moneyUSD, num1, fdate } from '../utils.js';
import { isContract, calc, carById, driverName, metodoPreferidoChofer, montoSugeridoCobro, seguroPendiente, deudaPorTipo, textoDesglose, plate, badge, badgeDeuda } from '../calc.js';
import { icono } from '../iconos.js';
import { alerta } from '../modulos.js';
import { verMonto } from '../campo-monto.js';
import { METODOS_PAGO } from '../constants.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save, remove } from '../data.js';
import { actualizarKm } from './car.js';
import { leerDocumento } from '../ia.js';
import { cotizacion, cotizar, textoCotizacion } from '../dolar.js';
import { subirArchivoSuelto } from '../files.js';
import { de } from '../memo.js';
import { esMensual, montoMensual } from '../financiados.js';
import { idAsignacionActiva, asignacionActiva, asignacionesDeChofer } from '../asignaciones.js';
import { actualEnFecha, tramosCerradosEnFecha } from '../imputacion-cierre.js';
import { estadoDepositoTramo, datosAsignacionParaDeposito } from '../depositos-contrato.js';
import { canVerFinanzas } from '../roles.js';
import { pintarAnterior, anteriorElegido, confirmarAvisos, autosConSaldoAnterior, opcionesAnteriores, choferDelPago } from './cobro-anterior.js';
import { pintarDuplicado, confirmarDuplicado } from './cobro-duplicado.js';

// Comprobante que se adjunta al próximo cobro guardado: el que subió el chofer
// desde el portal (trae driverId) o una foto/PDF que se sube desde el formulario.
let comprobantePortal = null;
// Número de operación leído con IA, para avisar si el mismo comprobante se usa dos veces, y la nota que se armó con él.
let comprobanteRef = '', notaLeida = '';
// Carga en tanda: después de "Guardar y cargar otro" el formulario vuelve con la
// misma fecha y método, y el próximo auto que todavía no tiene cobro esta semana.
const cobrosSeguidos = { n: 0, resumen: [], fecha: '', metodo: '', hechos: [], continuar: false };
function resetCobrosSeguidos() { Object.assign(cobrosSeguidos, { n: 0, resumen: [], fecha: '', metodo: '', hechos: [], continuar: false }); }
// Lo que corresponde cobrar ahora: la deuda si hay, si no el monto semanal.
function montoCorrespondiente(c) {
  const i = calc(c);
  return i.debt > 0 ? i.debt : (esMensual(c) ? montoMensual(c) : +c.monto || 0);
}
// "Alquiler" y "Automático" pueden ser de un chofer anterior del auto; el resto de los tipos sigue igual.
const datosAnterior = () => ({ fecha: val('p_fecha'), monto: +val('p_monto') || 0, activa: ['alquiler', 'auto'].includes(val('p_tipo')), choferId: quienSubio() });
// Quién subió el comprobante desde el portal, y si ya no es el que tiene el auto elegido.
const quienSubio = () => (comprobantePortal && comprobantePortal.driverId) || '';
const subioOtro = c => Boolean(quienSubio() && quienSubio() !== c.choferId);
// Un cobro a nombre del chofer actual que podría ser de otro: se avisa antes de guardarlo.
function avisosDelActual(c) {
  const out = [], otro = driverName(quienSubio()) || 'otro chofer', ahora = driverName(c.choferId) || 'el chofer actual';
  if (subioOtro(c)) out.push('el comprobante lo subió ' + otro + ' y este cobro va a quedar a nombre de ' + ahora + '. Si es de ' + otro + ', elegí el tipo Alquiler y su contrato.');
  else if (['cuota', 'alquiler', 'auto'].includes(val('p_tipo')) && !actualEnFecha(c, val('p_fecha'))) {
    // En "Alquiler" ya se preguntó de quién es, salvo que el contrato anterior fuera un financiado.
    const preguntado = val('p_tipo') !== 'cuota' && opcionesAnteriores(c, val('p_fecha')).tramos.length;
    const antes = preguntado ? [] : tramosCerradosEnFecha(c, val('p_fecha')).filter(t => t.choferId !== c.choferId).map(t => driverName(t.choferId));
    if (antes.length) out.push('el ' + fdate(val('p_fecha')) + ' el auto lo tenía ' + antes.join(' o ') + ' y este cobro va a quedar a nombre de ' + ahora + '. Si no es suyo, elegí el tipo Alquiler y el contrato anterior.');
  }
  return out;
}
// Lo que se compara con lo ya cargado: el número leído, el que esté en la nota y el archivo adjunto.
const datosDuplicado = choferId => ({ monto: +val('p_monto') || 0, fecha: val('p_fecha'), choferId, ref: comprobanteRef, nota: val('p_nota'), archivo: comprobantePortal && comprobantePortal.id });
export function avisoDuplicadoCobro() {
  const c = carById(val('p_car'));
  if (c) pintarDuplicado('p', datosDuplicado(choferDelPago('p', c, datosAnterior())));
}
export function avisoMontoCobro() {
  const auto = carById(val('p_car'));
  pintarMonto();
  dolarSegunFecha();
  if (auto) pintarAnterior('p', auto, datosAnterior());
  avisoDuplicadoCobro();
  const quien = document.getElementById('p_deQuien');
  if (quien && quien.value !== 'actual') { const a = document.getElementById('p_montoAviso'); if (a) a.style.display = 'none'; return; }
  const el = document.getElementById('p_montoAviso'); if (!el) return;
  const c = carById(val('p_car')); const monto = +val('p_monto');
  const tipo = val('p_tipo');
  if (c && monto && APLICA.includes(tipo)) {
    const pl = planAplicacion(c, monto, tipo);
    el.style.display = ''; el.className = 'small aviso-linea';
    el.innerHTML = pl.partes.length ? 'Se aplica a: <b>' + esc(textoPlan(pl)) + '</b>' + (pl.sobra > 0 ? '<div style="color:var(--bad)">Sobran ' + money(pl.sobra) + ': no hay más deuda de este tipo' + (tipo === 'multa' ? ' (las multas se pagan enteras)' : '') + '. Cambiá el monto o elegí Automático.</div>' : '')
      : '<span style="color:var(--bad)">' + (c.choferId ? 'No hay deuda de este tipo para aplicar.' : 'El auto no tiene chofer.') + '</span>';
    return;
  }
  if (!c || !monto || (tipo !== 'alquiler' && tipo !== 'cuota')) { el.style.display = 'none'; return; }
  const semanal = esMensual(c) ? montoMensual(c) : +c.monto || 0, deuda = calc(c).debt;
  const mon = c.tipo === 'financiado' ? moneyUSD : money;
  const coincide = [semanal, deuda].some(x => x > 0 && Math.abs(monto - x) <= Math.max(1, x * 0.02));
  const explicado = document.getElementById('p_parcial').checked || document.getElementById('p_acuenta').checked;
  if (coincide || !semanal) { el.style.display = 'none'; return; }
  const ref = deuda > 0 ? deuda : semanal;
  const dif = monto - ref;
  el.style.display = '';
  const corresponde = 'Corresponde ' + mon(ref) + (deuda > 0 ? ' (lo que debe)' : ' (semanal)'), diferencia = 'stás cargando ' + mon(Math.abs(dif)) + (dif > 0 ? ' de más' : ' de menos') + '.';
  el.className = explicado ? 'small muted aviso-linea' : 'alerta';
  if (explicado) el.textContent = corresponde + ': e' + diferencia;
  else el.innerHTML = alerta(corresponde, 'E' + diferencia + ' Si es a propósito, en "Más opciones" marcá "pago parcial" o "no coincide con el semanal".');
}
const personaDelAuto = x => (x.choferId ? driverName(x.choferId) : x.vendido ? 'vendido (chofer anterior)' : 'sin chofer (chofer anterior)');
let pintarMonto = () => {}; // vuelve a dibujar el monto con su signo (campo-monto.js)
export function payForm(carId, comprobante) {
  if (!cobrosSeguidos.continuar) resetCobrosSeguidos();
  cobrosSeguidos.continuar = false;
  const cars = S.cars.filter(c => isContract(c) && c.choferId && !c.vendido && !(de('drivers', 'id', c.choferId)[0] || {}).inactivo);
  cars.push(...autosConSaldoAnterior(cars));
  // El auto del comprobante va siempre: si no estuviera en la lista, el cobro caería en otro.
  const delPortal = comprobante && comprobante.driverId && !cars.some(x => x.id === carId) && carById(carId);
  if (delPortal) cars.push(delPortal);
  if (!cars.length) { toast('Primero cargá un auto alquilado o financiado con chofer'); return; }
  comprobantePortal = comprobante || null;
  comprobanteRef = ''; notaLeida = '';
  const siguiente = cobrosSeguidos.n ? cars.find(x => !cobrosSeguidos.hechos.includes(x.id) && calc(x).debt > 0) || cars.find(x => !cobrosSeguidos.hechos.includes(x.id)) : null;
  const c = cars.find(x => x.id === carId) || siguiente || cars[0];
  // Lo de todos los días va arriba; el resto sigue en el formulario, plegado, y se guarda igual aunque no se abra.
  const h = '<h3 class="con-ayuda"><span>Registrar cobro' + (cobrosSeguidos.n ? ' <small class="muted">(' + (cobrosSeguidos.n + 1) + '°)</small>' : '') + '</span></h3>' +
  (comprobante ? '<div class="card small" style="margin-bottom:10px">📎 Se adjunta el comprobante que subió ' + esc(driverName(comprobante.driverId) || 'el chofer') + ' el ' + fdate(comprobante.fecha) + '.<div id="p_ia" class="small muted" style="margin-top:4px"></div></div>' : '') +
  '<div class="card cobro-campos"><label class="f"><span class="elegir-auto">¿De qué auto es?</span><span class="campo-vista"><select id="p_car" onchange="onPayCar()">' + cars.map(x => '<option value="' + x.id + '"' + (x.id === c.id ? ' selected' : '') + '>' + esc(x.patente) + ' · ' + esc(personaDelAuto(x)) + '</option>').join('') + '</select><span class="campo-ver" id="p_carVer" aria-hidden="true"></span></span></label>' +
  '<div class="cobro-info" id="p_info"></div>' +
  '<div class="two"><label class="f"><span id="p_lblmonto">Monto</span><span class="campo-vista campo-monto"><input id="p_monto" inputmode="decimal" autocomplete="off" oninput="avisoMontoCobro()"><span class="campo-ver" aria-hidden="true"></span></span></label>' +
  '<label class="f"><span>Fecha</span><span class="campo-vista campo-fecha"><input id="p_fecha" type="date" value="' + iso(today()) + '" onchange="avisoMontoCobro()">' + icono('calendario') + '</span></label></div></div>' +
  '<div id="p_anterior" class="card small" style="display:none"></div>' +
  '<div id="p_montoAviso" class="small aviso-linea" style="display:none"></div>' +
  '<div id="p_duplicado" class="alerta" style="display:none"></div>' +
  '<details class="grupo en-linea" id="p_mas"><summary><b>Más opciones</b><span class="small muted">Comprobante, método, nota…</span></summary><div class="grupo-c">' +
  (comprobante ? '' : '<label class="btn sec sm block filebtn" style="margin-bottom:4px">📷 Leer un comprobante (foto o PDF)<input id="p_compIn" type="file" accept="image/*,application/pdf" onchange="leerComprobanteCobro()"></label><div id="p_ia" class="small muted" style="margin-bottom:10px"></div>') +
  '<div class="small" style="margin:0 0 12px"><a class="tap" style="text-decoration:underline" onclick="cobroRepartidoForm(document.getElementById(\'p_car\').value)">¿Una transferencia con varias cosas? Repartila en partes (semana, depósito, adelanto, otras deudas, multas)</a></div>' +
  '<div id="p_pesosBox" class="card small" style="display:none;margin-bottom:10px">' +
  '<div class="row" style="gap:6px;margin-bottom:8px;align-items:center"><span>Pagó en</span><button type="button" class="btn sm" id="p_enUsd" onclick="monedaCobro(\'USD\')">Dólares</button><button type="button" class="btn sec sm" id="p_enArs" onclick="monedaCobro(\'ARS\')">Pesos</button></div>' +
  '<div id="p_pesosCampos" style="display:none"><div class="two"><label class="f"><span>Pesos que te dio</span><input id="p_pesos" inputmode="decimal" oninput="onPayPesos()"></label>' +
  '<label class="f"><span>Dólar a</span><input id="p_cot" inputmode="decimal" oninput="onPayPesos()"></label></div></div><div class="small muted" id="p_cotInfo"></div></div>' +
  '<div class="two"><label class="f"><span>Tipo</span><select id="p_tipo" onchange="onPayTipo()"><option value="alquiler">Alquiler</option><option value="deposito">Depósito</option><option value="cuota">Cuota de financiación</option><option value="seguro">Seguro (en pesos)</option>' + TIPOS_APLICAR.map(x => '<option value="' + x[0] + '">' + x[1] + '</option>').join('') + '<option value="otro">Otro (anticipo, seña, etc.)</option></select></label>' +
  '<label class="f"><span>Método de pago</span><select id="p_metodo">' + METODOS_PAGO.map(x => '<option value="' + x[0] + '">' + x[1] + '</option>').join('') + '</select></label></div>' +
  '<label class="chk"><input type="checkbox" id="p_parcial" onchange="avisoMontoCobro()"><span>Es un pago parcial</span></label>' +
  '<label class="chk"><input type="checkbox" id="p_acuenta" onchange="avisoMontoCobro()"><span>El monto no coincide con el semanal (a cuenta, adelanto de varias semanas, etc.)</span></label>' +
  '<label class="chk"><input type="checkbox" id="p_generaradelanto"><span>Si sobra plata después de cubrir la deuda, generar semana adelantada con el resto <small>(en alquiler, lo que sobra queda a cuenta de las próximas semanas sin tildar esto)</small></span></label>' +
  '<label class="f"><span>Km actual <small>opcional</small></span><input id="p_km" inputmode="numeric" placeholder="' + esc(c.km || '') + '"></label>' +
  '<label class="f"><span>Nota</span><input id="p_nota" oninput="avisoDuplicadoCobro()"></label></div></details>' +
  '<div class="botones-pie"><button class="btn" onclick="savePay(this)">Guardar cobro</button><button class="btn sec" onclick="savePay(this,true)" title="Guarda este cobro y abre otro con la misma fecha y método">Guardar y cargar otro</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>' +
  (cobrosSeguidos.n ? '<div class="small muted" style="margin-top:8px">Llevás ' + cobrosSeguidos.n + ' cobro' + (cobrosSeguidos.n === 1 ? '' : 's') + ' cargado' + (cobrosSeguidos.n === 1 ? '' : 's') + ' seguidos: ' + esc(cobrosSeguidos.resumen.join(', ')) + '</div>' : '');
  openModal(h);
  pintarMonto = verMonto($('#p_monto'), () => (val('p_tipo') === 'cuota' ? 'US$' : '$'));
  onPayCar();
  if (cobrosSeguidos.fecha) { $('#p_fecha').value = cobrosSeguidos.fecha; $('#p_metodo').value = cobrosSeguidos.metodo; avisoMontoCobro(); }
  if (comprobante) leerComprobanteEnCobro(comprobante.id);
}
// Sube la foto o PDF elegido en el formulario, lo deja para adjuntar al cobro y lo lee con IA.
export async function leerComprobanteCobro() {
  const inp = document.getElementById('p_compIn');
  const f = inp && inp.files && inp.files[0]; if (!f) return;
  const st = document.getElementById('p_ia');
  if (st) { st.style.color = 'var(--muted)'; st.textContent = 'Subiendo el comprobante…'; }
  const r = await subirArchivoSuelto(f);
  if (inp) inp.value = '';
  if (!r) { if (st) st.textContent = ''; return; }
  comprobantePortal = Object.assign({ fecha: iso(today()) }, r);
  // Es otro comprobante: lo leído del anterior ya no vale.
  comprobanteRef = '';
  if (notaLeida && val('p_nota') === notaLeida) $('#p_nota').value = '';
  notaLeida = '';
  await leerComprobanteEnCobro(r.id);
}
async function leerComprobanteEnCobro(path) {
  const st = document.getElementById('p_ia'); if (!st) return;
  st.style.color = 'var(--muted)'; st.textContent = '📎 Comprobante adjunto. Leyéndolo con IA…';
  const j = await leerDocumento('comprobante', { path });
  if (!document.getElementById('p_ia')) return;
  if (!j.ok) { st.textContent = '📎 Comprobante adjunto. No se pudo leer con IA: ' + j.error + '. Completá los datos a mano.'; return; }
  aplicarLecturaComprobante(j.datos);
}
function mismaPersona(a, b) {
  const pal = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter(w => w.length > 2);
  const A = pal(a), B = pal(b);
  return !A.length || !B.length || A.some(w => B.includes(w));
}
export function aplicarLecturaComprobante(d) {
  const st = document.getElementById('p_ia'); if (!st) return;
  const c = carById(val('p_car')), ajeno = Boolean(c && subioOtro(c));
  if (!d.esComprobante) { st.style.color = 'var(--warn)'; st.textContent = '⚠ La IA no reconoce esto como un comprobante de pago. Revisalo antes de guardar.'; return; }
  const avisos = [];
  const pendSeguro = c && c.choferId && !ajeno ? seguroPendiente(c.choferId) : 0;
  if (d.monto > 0) {
    if (d.moneda === 'ARS' && pendSeguro > 0 && Math.abs(d.monto - pendSeguro) < 1 && Math.abs(d.monto - (+c.monto || 0)) >= 1) {
      $('#p_tipo').value = 'seguro'; onPayTipo(); $('#p_monto').value = d.monto;
    } else if (c && c.tipo === 'financiado' && d.moneda === 'ARS' && $('#p_tipo').value === 'cuota') {
      $('#p_pesos').value = d.monto; onPayPesos();
      avisos.push(+val('p_cot') ? 'Pagó en pesos: lo pasé a dólares a ' + money(+val('p_cot')) + '. Revisá la cotización.' : 'Pagó en pesos: escribí a cuánto tomás el dólar.');
    } else $('#p_monto').value = d.monto;
  }
  if (d.fecha) {
    $('#p_fecha').value = d.fecha;
    const dias = Math.round((today() - new Date(d.fecha + 'T00:00:00')) / 864e5);
    if (dias < 0) avisos.push('La fecha del comprobante es futura.');
    else if (dias > 30) avisos.push('El comprobante es de hace ' + dias + ' días.');
  }
  if (['transferencia', 'mercadopago', 'efectivo'].includes(d.metodo)) $('#p_metodo').value = d.metodo;
  if (d.referencia) comprobanteRef = d.referencia; // si ya está cargado, lo muestra avisoMontoCobro
  const chofer = c ? driverName(ajeno ? quienSubio() : c.choferId) : '';
  if (d.pagador && chofer && !mismaPersona(d.pagador, chofer)) avisos.push('Lo pagó ' + d.pagador + ', no ' + chofer + '.');
  if (d.observaciones) avisos.push(d.observaciones);
  if (!val('p_nota') && (d.referencia || d.pagador)) $('#p_nota').value = notaLeida = [d.referencia ? 'Op. ' + d.referencia : '', d.pagador ? 'de ' + d.pagador : ''].filter(Boolean).join(' · ');
  const leido = [d.monto ? (d.moneda === 'USD' ? moneyUSD(d.monto) : money(d.monto)) : '', d.fecha ? 'del ' + fdate(d.fecha) : '', d.pagador ? 'de ' + d.pagador : ''].filter(Boolean).join(' ');
  st.style.color = avisos.length ? 'var(--warn)' : 'var(--ok)';
  st.innerHTML = '✓ Leído con IA: ' + esc(leido || 'sin datos claros') + '. Revisá antes de guardar.' + avisos.map(a => '<div>⚠ ' + esc(a) + '</div>').join('');
  avisoMontoCobro(); // con la fecha leída puede ser de un contrato cerrado
}
export function payFormSeguro(carId) {
  payForm(carId);
  const c = carById(carId); if (!c) return;
  $('#p_tipo').value = 'seguro'; onPayTipo();
  $('#p_monto').value = c.choferId ? (seguroPendiente(c.choferId) || '') : '';
}
// Cuota en dólares pagada en pesos: se convierte con el dólar del día (o el que se escriba).
function actualizarPesosBox() {
  const box = document.getElementById('p_pesosBox'); if (!box) return;
  const esCuota = $('#p_tipo').value === 'cuota';
  box.style.display = esCuota ? '' : 'none';
  if (!esCuota) return;
  const cot = dolarDelCobro();
  if (cot && (!val('p_cot') || +val('p_cot') === dolarPuesto)) { $('#p_cot').value = cot.valor; dolarPuesto = cot.valor; }
  $('#p_cotInfo').textContent = cot ? cot.texto : 'Sin cotización del día: escribí a cuánto tomás el dólar.';
}
// El dólar de la fecha del cobro. Si es de otro día y no se consigue, se propone el de hoy pero se avisa.
let dolarPuesto = 0, fechaDolar = ''; // el valor que puso la app: si el usuario escribió otro, no se toca
function dolarDelCobro() {
  const fecha = val('p_fecha'), hoy = cotizacion();
  if (!fecha || fecha === iso(today())) return hoy && { valor: hoy.valor, nombre: textoCotizacion(), texto: textoCotizacion() + (hoy.manual ? '' : ' (cotización del día)') };
  const x = cotizar(fecha);
  if (x) { const t = 'Dólar del ' + fdate(x.fecha) + ': ' + money(x.valor); return { valor: x.valor, nombre: t, texto: t }; }
  const t = textoCotizacion() + '. Ojo: es el dólar de hoy, no el del ' + fdate(fecha);
  return hoy && { valor: hoy.valor, nombre: textoCotizacion() + ' (de hoy, no del ' + fdate(fecha) + ')', texto: t + '. Si lo tomaste a otro valor, escribilo.' };
}
// Al cambiar la fecha de una cuota cambia el dólar propuesto y, si pagó en pesos, la cuenta.
function dolarSegunFecha() {
  if (val('p_tipo') !== 'cuota' || val('p_fecha') === fechaDolar) return;
  fechaDolar = val('p_fecha');
  actualizarPesosBox();
  if (+val('p_pesos')) onPayPesos();
}
// Financiados: la cuota se lleva en dólares. Si pagó en pesos, se escribe lo que dio y el dólar, y se convierte.
export function monedaCobro(m) {
  const ars = m === 'ARS';
  const box = document.getElementById('p_pesosCampos'); if (!box) return;
  box.style.display = ars ? '' : 'none';
  document.getElementById('p_enUsd').className = 'btn ' + (ars ? 'sec ' : '') + 'sm';
  document.getElementById('p_enArs').className = 'btn ' + (ars ? '' : 'sec ') + 'sm';
  const mon = document.getElementById('p_monto');
  mon.readOnly = ars; mon.style.opacity = ars ? '.7' : '';
  if ($('#p_tipo').value === 'cuota') $('#p_lblmonto').textContent = ars ? 'Equivale a (en dólares)' : 'Monto (en dólares)';
  if (ars) { if (!val('p_pesos') && +mon.value && +val('p_cot')) $('#p_pesos').value = Math.round(+mon.value * +val('p_cot')); setTimeout(() => $('#p_pesos').focus(), 0); onPayPesos(); }
  else { $('#p_pesos').value = ''; actualizarPesosBox(); }
}
export function onPayPesos() {
  const pesos = +val('p_pesos'), cot = +val('p_cot');
  if (!pesos) { actualizarPesosBox(); return; }
  if (!cot) { $('#p_cotInfo').textContent = 'Escribí a cuánto tomás el dólar.'; return; }
  const usd = Math.round(pesos / cot * 100) / 100;
  $('#p_monto').value = usd;
  $('#p_cotInfo').textContent = money(pesos) + ' ÷ ' + money(cot) + ' = ' + moneyUSD(usd) + ' (US$ ' + usd.toLocaleString('es-AR') + ')';
}
export function onPayTipo() {
  const c = carById($('#p_car').value); if (!c) return;
  const t = $('#p_tipo').value;
  if (t !== 'cuota') monedaCobro('USD');
  actualizarPesosBox();
  $('#p_lblmonto').textContent = t === 'cuota' ? 'Monto (en dólares)' : t === 'seguro' ? 'Monto del seguro (en pesos)' : 'Monto';
  if (t === 'seguro') $('#p_info').textContent = 'Seguro pendiente de ' + (driverName(c.choferId) || 'el chofer') + ': ' + money(c.choferId ? seguroPendiente(c.choferId) : 0) + '.';
  if (t === 'deposito') {
    const e = c.tipo === 'alquiler' ? estadoDepositoTramo(asignacionActiva(c)) : null;
    $('#p_info').textContent = e ? 'Depósito del contrato: acordado ' + money(e.acordado) + ' · pagado ' + money(e.pagado) + ' · falta ' + money(e.falta) + '. No baja la deuda de alquiler.' : 'El depósito es solo para autos de alquiler.';
    $('#p_monto').value = e && e.falta ? e.falta : '';
  }
  ['p_parcial', 'p_acuenta', 'p_generaradelanto'].forEach(id => { const el = document.getElementById(id); if (el && el.parentElement) el.parentElement.style.display = (t === 'alquiler' || t === 'cuota') ? '' : 'none'; });
  if (APLICA.includes(t)) $('#p_info').textContent = c.choferId ? 'Debe: ' + textoDesglose(deudaPorTipo(c.choferId)) + '.' : 'El auto no tiene chofer.';
  avisoMontoCobro();
}
// Cobrarle una multa al chofer: abre el cobro con el tipo "Multas" y el monto puesto.
export function cobrarMulta(carId, monto) {
  payForm(carId || undefined);
  const t = document.getElementById('p_tipo'); if (!t) return;
  t.value = 'multa'; onPayTipo();
  const m = document.getElementById('p_monto'); if (m && monto) { m.value = monto; avisoMontoCobro(); }
}
export function payFormACuenta(carId) {
  payForm(carId);
  const el = document.getElementById('p_acuenta');
  if (el) el.checked = true;
}
export function onPayCar() {
  const c = carById($('#p_car').value); if (!c) return;
  const i = calc(c);
  const mon = c.tipo === 'financiado' ? moneyUSD : money;
  const ajeno = subioOtro(c); // el comprobante es de un chofer que ya no tiene este auto
  $('#p_monto').value = (!ajeno && montoSugeridoCobro(c)) || '';
  $('#p_tipo').value = c.tipo === 'alquiler' || !c.choferId || ajeno ? 'alquiler' : 'cuota';
  const optDep = [...$('#p_tipo').options].find(o => o.value === 'deposito');
  if (optDep) optDep.hidden = c.tipo !== 'alquiler';
  $('#p_lblmonto').textContent = c.tipo === 'financiado' && !ajeno ? 'Monto (en dólares)' : 'Monto';
  $('#p_carVer').innerHTML = plate(c.patente) + '<span class="nombre">' + esc(personaDelAuto(c)) + '</span>' + icono('abajo');
  const aviso = ajeno ? (driverName(quienSubio()) || 'El chofer') + ' ya no tiene este auto: el pago va a su contrato cerrado.' : !c.choferId ? 'Hoy no tiene chofer. El pago se imputa al saldo del chofer anterior que elijas.' : '';
  const debe = i.debt > 0 ? badgeDeuda('Debe ' + mon(i.debt) + ' · ' + num1(i.late) + ' sem.', i.late) : badge('ok', 'Al día');
  $('#p_info').innerHTML = aviso ? esc(aviso) : (c.tipo === 'financiado' && !c.registrarPagosEnApp ? '<span>Los pagos de este financiado se siguen en otra app.</span>' : debe) +
    '<span>' + (c.tipo === 'alquiler' ? 'Alquiler semanal' : esMensual(c) ? 'Cuota mensual' : 'Cuota semanal') + ' <b>' + mon(esMensual(c) ? montoMensual(c) : c.monto) + '</b></span>';
  const metodoHabitual = metodoPreferidoChofer(c.choferId);
  if (metodoHabitual) $('#p_metodo').value = metodoHabitual;
  if (document.getElementById('p_pesos')) { $('#p_pesos').value = ''; monedaCobro('USD'); }
  actualizarPesosBox();
  avisoMontoCobro();
  const t = $('#p_tipo').value;
  ['p_parcial', 'p_acuenta', 'p_generaradelanto'].forEach(id => { const el = document.getElementById(id); if (el && el.parentElement) el.parentElement.style.display = (t === 'alquiler' || t === 'cuota') ? '' : 'none'; });
}
let payAnomaloArmed = null;
let guardando = false; // un doble toque en "Guardar" no carga el cobro dos veces
export async function savePay(btn, otro) {
  if (guardando) { toast('Ya se está guardando el cobro…', 'ok'); return; }
  try { await guardarCobro(btn, otro); } finally { guardando = false; }
}
// Último paso antes de guardar: si la transferencia ya está cargada, pregunta.
async function puedeGuardar(choferId) {
  if (!(await confirmarDuplicado(datosDuplicado(choferId))) || guardando || !document.getElementById('p_car')) return false;
  return (guardando = true);
}
const adjunto = comp => [{ id: comp.id, name: (comp.driverId ? 'comprobante-portal-' : 'comprobante-') + comp.fecha + '.' + (String(comp.type || '').split('/')[1] || 'jpg').replace('jpeg', 'jpg'), cat: 'comprobante', type: comp.type, size: comp.size, fecha: comp.fecha }];
// Con el cobro guardado, el comprobante del portal queda revisado, sea del tipo que sea el cobro.
async function cerrarComprobante(comp, pagoId) {
  comprobantePortal = null; comprobanteRef = '';
  const dr = comp && comp.driverId && de('drivers', 'id', comp.driverId)[0];
  if (dr) await save('drivers', Object.assign({}, dr, { comprobantesPortal: (dr.comprobantesPortal || []).map(x => x.id === comp.id ? Object.assign({}, x, { revisado: true, pagoId }) : x) }));
}
async function guardarCobro(btn, otro) {
  const c = carById(val('p_car')); const monto = +val('p_monto');
  if (!c) { toast('Elegí un auto'); return; }
  if (!monto || monto <= 0) { toast('Poné el monto cobrado'); return; }
  if (!val('p_fecha')) { toast('Poné la fecha'); return; }
  // Un tipo que no pregunta de quién es (depósito, seguro, multas…) o "tiene el auto hoy" con el comprobante de otro.
  const ant = anteriorElegido('p', c, datosAnterior());
  if (!ant && c.choferId) {
    const aviso = confirmarAvisos(avisosDelActual(c), ['pa', c.id, c.choferId, val('p_tipo'), val('p_fecha'), monto].join('|'));
    if (aviso) { toast(aviso, 'error'); return; }
  }
  if (val('p_tipo') === 'deposito') {
    if (!canVerFinanzas()) { toast('Tu usuario no puede registrar cobros', 'error'); return; }
    if (c.tipo !== 'alquiler' || !c.choferId) { toast('El depósito es solo para autos de alquiler con chofer', 'error'); return; }
    const asig = datosAsignacionParaDeposito(c, val('p_fecha'));
    const o = Object.assign({ id: uid(), driverId: c.choferId, fecha: val('p_fecha'), monto, tipo: 'garantia', metodo: val('p_metodo'), nota: val('p_nota') || 'Cobro de depósito' }, asig);
    const comp = comprobantePortal;
    if (comp) o.files = adjunto(comp);
    if (comprobanteRef) o.comprobanteRef = comprobanteRef;
    if (!(await puedeGuardar(c.choferId))) return;
    if (!(await save('depositos', o))) return;
    await cerrarComprobante(comp, o.id);
    resetCobrosSeguidos();
    toast('Depósito registrado. No baja la deuda de alquiler.', 'ok');
    closeModal();
    return;
  }
  // Pago de alquiler de un chofer anterior: va a su contrato y, si pasó a otras deudas, baja ese saldo.
  if ((ant && ant.falta) || (!ant && !c.choferId)) { toast(subioOtro(c) ? 'Elegí de quién es el pago: el comprobante lo subió ' + (driverName(quienSubio()) || 'otro chofer') : c.choferId ? 'Elegí de quién es el pago: ese día el auto no lo tenía solo el chofer actual' : 'El auto no tiene chofer: elegí "Alquiler" y a qué chofer anterior corresponde', 'error'); return; }
  if (ant) {
    const aviso = confirmarAvisos(ant.avisos, ['p', c.id, ant.choferId, val('p_fecha'), monto].join('|'));
    if (aviso) { toast(aviso, 'error'); return; }
  }
  // Cobro de multas, adelanto, otras deudas o automático: se reparte y se guarda un cobro por concepto.
  if (!ant && APLICA.includes(val('p_tipo'))) {
    if (!c.choferId) { toast('El auto no tiene chofer', 'error'); return; }
    const pl = planAplicacion(c, monto, val('p_tipo'));
    if (!pl.partes.length) { toast('No hay deuda de este tipo para aplicar', 'error'); return; }
    if (pl.sobra > 0) { toast('Sobran ' + money(pl.sobra) + ': cambiá el monto o elegí Automático', 'error'); return; }
    const comp = comprobantePortal;
    const files = comp ? adjunto(comp) : null;
    if (!(await puedeGuardar(c.choferId))) return;
    const hechos = await registrarCobroAplicado(c, monto, val('p_tipo'), { fecha: val('p_fecha'), metodo: val('p_metodo'), nota: val('p_nota'), files, comprobanteRef });
    if (!hechos.length) return;
    await cerrarComprobante(comp, hechos[0].id);
    resetCobrosSeguidos();
    openModal('<h3>Cobro registrado</h3><div class="small muted" style="margin-bottom:14px">' + money(monto) + ' aplicados a: ' + esc(textoPlan(pl)) + '.</div>' +
      '<div class="row"><button class="btn grow" onclick="reciboCompartir(\'' + hechos[0].id + '\')">Compartir recibo</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>');
    return;
  }
  const parcial = !ant && document.getElementById('p_parcial').checked;
  const aCuenta = !ant && document.getElementById('p_acuenta').checked;
  const esperado = esMensual(c) ? montoMensual(c) : +c.monto || 0;
  const tipoCobro = ant ? '' : val('p_tipo');
  const corresponde = montoCorrespondiente(c);
  const distinto = (tipoCobro === 'alquiler' || tipoCobro === 'cuota') && esperado && ![esperado, corresponde].some(x => x > 0 && Math.abs(monto - x) <= Math.max(1, x * 0.02));
  if (distinto && !parcial && !aCuenta && payAnomaloArmed !== btn) {
    payAnomaloArmed = btn;
    const mon = c.tipo === 'financiado' ? moneyUSD : money;
    toast('Este monto (' + mon(monto) + ') no es el que corresponde (' + mon(corresponde) + '). Tocá el botón de nuevo para guardarlo igual.');
    return;
  }
  payAnomaloArmed = null;
  const tipo = ant ? 'alquiler' : val('p_tipo');
  const generarAdelanto = !ant && document.getElementById('p_generaradelanto').checked;
  let montoPago = monto, excedente = 0;
  if (generarAdelanto && c.choferId && (tipo === 'alquiler' || tipo === 'cuota')) {
    const debtActual = calc(c).debt;
    excedente = Math.max(0, monto - debtActual);
    if (excedente > 0) montoPago = monto - excedente;
  }
  const o = { id: uid(), carId: c.id, choferId: c.choferId, fecha: val('p_fecha'), monto: montoPago, tipo, metodo: val('p_metodo'), parcial, aCuenta, nota: val('p_nota'), depositado: false };
  const asigId = ant ? '' : idAsignacionActiva(c); if (asigId) o.asignacionId = asigId; // cobro atado al tramo del chofer
  if (ant) Object.assign(o, ant.campos); // chofer, tramo e imputación del contrato cerrado
  if (distinto) { o.montoEsperado = corresponde; o.montoDistinto = true; }
  const comp = comprobantePortal;
  if (comp) o.files = adjunto(comp);
  if (comprobanteRef) o.comprobanteRef = comprobanteRef;
  // El dólar del día lo agrega save() a todos los cobros nuevos (ver dolar.js), según la fecha cargada.
  if (tipo === 'cuota' && +val('p_pesos') > 0 && +val('p_cot') > 0) { o.pesos = +val('p_pesos'); o.cotizacion = +val('p_cot'); const x = dolarDelCobro(); o.cotizacionNombre = x && +val('p_cot') === x.valor ? x.nombre : 'Dólar a mano'; }
  const km = val('p_km');
  if (!(await puedeGuardar(o.choferId))) return;
  if (!(await save('payments', o))) return;
  await cerrarComprobante(comp, o.id);
  if (excedente > 0) {
    await save('depositos', { id: uid(), driverId: c.choferId, fecha: val('p_fecha'), monto: excedente, tipo: 'semana_adelantada', nota: 'Generado desde un cobro' });
  }
  if (km) await actualizarKm(c.id, km);
  const mon2 = c.tipo === 'financiado' && !ant ? moneyUSD : money;
  if (otro) {
    Object.assign(cobrosSeguidos, { n: cobrosSeguidos.n + 1, fecha: o.fecha, metodo: o.metodo, hechos: cobrosSeguidos.hechos.concat([c.id]), resumen: cobrosSeguidos.resumen.concat([(c.patente || '') + ' ' + mon2(montoPago)]) });
    toast('Cobro de ' + (c.patente || '') + ' guardado');
    cobrosSeguidos.continuar = true;
    payForm();
    return;
  }
  resetCobrosSeguidos();
  const msgOk = excedente > 0 ? 'Cobro registrado y ' + mon2(excedente) + ' quedaron como semana adelantada' : 'Cobro registrado' + (ant ? ' a nombre de ' + driverName(ant.choferId) + (ant.plan.texto ? ': ' + ant.plan.texto : '') + (ant.plan.aviso ? '. Ojo: ' + ant.plan.aviso.replace(/\.$/, '') : '') : '');
  const d = de('drivers', 'id', o.choferId)[0];
  if (d && d.tel) {
    const wa = 'https://wa.me/' + telWa(d.tel) + '?text=' + encodeURIComponent('Hola ' + (d.nombre || '').split(' ')[0] + ', te confirmamos que registramos tu pago de ' + mon2(montoPago) + ' del ' + val('p_fecha') + '. ¡Gracias!');
    openModal('<h3>Cobro registrado</h3><div class="small muted" style="margin-bottom:14px">' + esc(msgOk) + '.</div>' +
    '<div class="row" style="flex-wrap:wrap"><a class="btn grow" target="_blank" rel="noopener" href="' + wa + '">Avisar por WhatsApp</a><button class="btn sec grow" onclick="reciboCompartir(\'' + o.id + '\')">Compartir recibo</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>' +
    conExplicacion('<span class="small muted">Cómo mandar el recibo</span>', 'El recibo sale en PDF: en el celular se abre para mandarlo por WhatsApp; en la compu se descarga para adjuntarlo.'));
  } else {
    // Sin teléfono igual se puede sacar el recibo.
    openModal('<h3>Cobro registrado</h3><div class="small muted" style="margin-bottom:14px">' + esc(msgOk) + '.</div>' +
    '<div class="row"><button class="btn grow" onclick="reciboCompartir(\'' + o.id + '\')">Compartir recibo</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>');
  }
}
export function cobrarComprobantePortal(driverId, compId) {
  const d = de('drivers', 'id', driverId)[0];
  const comp = d && (d.comprobantesPortal || []).find(x => x.id === compId);
  if (!comp) { toast('No se encontró el comprobante'); return; }
  // El auto del que lo subió, aunque ya no lo tenga; si no lo dice, el que tiene hoy o el último que tuvo.
  const suyos = asignacionesDeChofer(driverId), delComprobante = S.cars.find(c => c.id === comp.carId && (c.choferId === driverId || suyos.some(a => a.carId === c.id)));
  const carId = (delComprobante || S.cars.find(c => c.choferId === driverId && isContract(c)) || {}).id || (suyos[0] || {}).carId;
  if (!carId) { toast((d.nombre || 'El chofer') + ' no tiene ni tuvo un auto cargado: no se puede saber de qué contrato es este pago', 'error'); return; }
  payForm(carId, Object.assign({ driverId }, comp));
}
export async function delPay(id) {
  const p = de('payments', 'id', id)[0], aplicacion = aplicacionDe('payments', p);
  if (aplicacion) { await borrarAplicacion(aplicacion); return; } // va junto con su movimiento de depósito
  if (await remove('payments', id)) { await deshacerAplicacion(p); toast('Cobro borrado'); }
}
export async function toggleDepositado(id) {
  const p = de('payments', 'id', id)[0]; if (!p) return;
  if (aplicacionDe('payments', p)) { toast('Ese cobro se pagó con el depósito que ya estaba guardado: no hay plata para depositar.', 'error'); return; }
  await save('payments', Object.assign({}, p, { depositado: !p.depositado }));
}
