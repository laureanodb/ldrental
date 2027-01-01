import { botonHistorialCambios } from './historial-cambios-ui.js';
import { conExplicacion } from '../explicacion.js';
import { modoConsultaActivo } from '../consulta.js';
import { marcaCorregida, textoLimpio, listaMarcas } from '../textos.js';
import { S } from '../state.js';
import { $, val, uid, iso, today, esc, fdate, money, moneyUSD, parse, days } from '../utils.js';
import { TIPOS, VENC, COMBUSTIBLES, GASTO_CATS, MULTA_ESTADOS, MOTIVOS_REEMPLAZO, TIPOS_SINIESTRO, SINIESTRO_ESTADOS, ASEGURADORAS, TRANSMISIONES, COBERTURAS_SEGURO, ELEMENTOS_SEGURIDAD, CUMPLIMIENTO_NORMATIVO_ITEMS, RECLAMO_SEGURO_ESTADOS, STOCK_UNIDADES } from '../constants.js';
import { seguroPaga, isContract, calc, finFinanciado, driverName, diasEnTaller, planMantenimientoDefault, estadoPlanItem, textoRestante, badge, estadoMultaCls, rentabilidadAuto,fichaTecnica, estadoGeneralAuto, mejorPeorMesAuto, lineaDeTiempoAuto, contratoVencimiento, vs, gastosFijosMensuales, avisosMontoMensual, historialGastosFijos, comparacionGastoFijo, movimientosSalidaPorAuto, gastosRepuestosPorAuto, multasDelAuto, montosHistorialVisibles, deudaAlquilerAuto } from '../calc.js';
import { seccionOrdenes } from './ordenes.js';
import { seccionTurnos } from './portal-pedidos.js';
import { campoGpsId } from './gps.js';
import { seccionConsultaAuto } from './consulta-multas.js';
import { camposOrigenCompra, datosOrigenCompra, seccionPrecioMinimo } from './compras.js';
import { camposFinanciado, seccionCargosFinanciados, onFrecuencia, datosFinanciado } from './financiados-ui.js';
import { registraPagosEnApp } from '../financiados.js';
import { datosKuotta, tarjetaKuotta } from '../kuotta-ui.js';
import { FALTA_COSTO, INCOMPLETO } from '../../supabase/functions/_shared/rentabilidad.js';
import { textoMonedas } from '../../supabase/functions/_shared/dolar.js';
import { dosMonedas, dosMonedasHtml, netoHtml, resultadoVentaHtml, revisarHtml } from '../rentabilidad-ui.js';
import { datoMoneda, faltaMoneda, mercadoVsInvertido, notaHtml, selectorMoneda } from '../moneda-ui.js';
import { camposCostosExtra, datosCostosExtra } from './costos-extra.js';
import { seccionPapeles, seccionCedulas, seccionVtv, seccionBateria, seccionCubiertas, seccionValorMercado, campoSeguroApps, seccionCodigosFalla, badgeAutoProblema, completarAuto, leerDolar, DOLAR_MAL } from './auto-extra.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { renderFiles } from '../files.js';
import { canDelete, isAdmin, canVerFinanzas } from '../roles.js';
import { seccionSocios } from './socios.js';
import { seccionPlata } from './plata-auto.js';
import { avisoSeguroFinanciado, seccionSeguroFinanciado } from './seguro-financiado.js';
import { detalleServiceKm, seccionKmRecorridos } from './km-recorridos.js';
import { seccionRepuestosAuto } from './repuestos-auto.js';
import { featureOculta } from '../settings.js';
import { avisoAlquilerBajo } from './corregir-montos.js';
import { patenteValida, avisarUnaVez } from '../validar.js';
import { fichaCompletaCard, camposAuto } from './ficha-completa.js';
import { seccionPatenteAuto } from './consulta-patente.js';
import { bienvenidaForm } from './bienvenida.js';
import { seccionDanos } from './danos.js';
import { seccionFichaModelo } from './ficha-modelo.js';
import { seccionActas } from './acta.js';
import { seccionCarpetaLegal } from './carpeta-legal.js';
import { botonTituloAuto, adjuntarTituloPendiente, descartarTituloPendiente, normalizarCilindrada } from './titulo-auto.js';
import { tarjetaFirmaRemota } from '../contrato.js';
import { grupo, botonesGrupos } from './grupos.js';
import { OPCION_NUEVO_CHOFER } from './chofer-rapido.js';
import { cotizacion, enPesos, textoCotizacion } from '../dolar.js';
import { campoDolar } from '../valor-mercado.js';
import { de } from '../memo.js';
import { mesesDelGasto, textoMeses, textoReemplazo, vigentesDeAuto } from '../gastos-vigentes.js';
import { rolDeAuto, rolDeAutoMin, sinPersonaTexto, esComprador } from '../personas.js';
import { casillaComprador, mostrarCasillaComprador, aplicarCasillaComprador } from './personas-ui.js';
import { SEGURO_PAGA, ayudaSeguroPaga, pasarSeguroDelMesAlChofer, renovacionSeguroHtml, seguroDocsHtml, tarjetaSeguroRecupera } from './car-seguro.js';
import { marcarEnTaller, toggleVendido, valorSemanalRow, venderAutoForm } from './car-acciones.js';
import { motivoKmRaro, ultimaLecturaKm } from '../km.js';
import { anotarFicha } from '../rutas.js';
import { historialChoferesHtml } from './asignaciones-ui.js';
import { aplicarDepositoAcordadoActivo, montoAcordadoTramo } from '../depositos-contrato.js';
import { desgloseCobradoPorChofer } from '../asignaciones.js';
import { historialConCambio, desdeReal, reanclarTarifas } from '../tramos.js';
import { cajaLicencia } from './aviso-licencia.js';
import { cerrarYGuardar, avisoSaldoAPasar, textoSaldoPasado, unaALaVez } from '../cierre.js';
import { abrirTramo, errorInicioNuevo, esAlquilerVigente, sinContratoAnterior } from '../../supabase/functions/_shared/cierre-contrato.js';
import { camposPorMontoEditado } from '../../supabase/functions/_shared/tarifas.js';
export * from './car-seguro.js';
export * from './car-acciones.js';

const gastoCatLabel = k => (GASTO_CATS.find(x => x[0] === k) || [0, 'Gasto'])[1];
// El mes de un recibo de seguro o patente, solo si no se deduce de la fecha.
const periodoRecibo = g => { const L = mesesDelGasto(g); return g.mesCorresponde && (L.length > 1 || L[0] !== String(g.fecha || '').slice(0, 7)) ? ' · ' + textoMeses(L) : ''; };
const unidadLabel = k => (STOCK_UNIDADES.find(x => x[0] === k) || [0, 'Unidad'])[1];

// Cambio de chofer: cierra el tramo del anterior y abre el del nuevo. El tramo nuevo arranca en el
// inicio del contrato que se carga (opts.desde), no en el día del cambio; el anterior se cierra el día
// antes de ese inicio (o hoy, si el inicio es futuro o no hay). Si cerrarlo así lo dejaría al revés,
// se cierra hoy y queda marcado para revisar en "Revisar tramos del historial".
export function actualizarHistorialChoferes(ex, newChoferId, opts) {
  return historialConCambio(ex, newChoferId, { hoy: iso(today()), desde: opts && opts.desde, hasta: opts && opts.hasta, id: uid() });
}
export function actualizarHistorialMonto(ex, monto) {
  const historial = (ex && ex.montoHistorial) || [];
  const prevMonto = ex ? (+ex.monto || 0) : null;
  if (!monto || monto === prevMonto) return historial;
  // Si el último registro ya es ese monto, el guardado no cambió nada: no se duplica.
  const ultimo = historial.slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).pop();
  if (ultimo && +ultimo.monto === +monto) return historial;
  return historial.concat([{ fecha: iso(today()), monto }]);
}

/* Valor semanal del alquiler: en autos alquilados es el monto del contrato;
   en el resto es la tarifa de referencia (valorSemanal) que se propone al asignar. */
export function actualizarHistorialTaller(ex, newTipo) {
  const prevTipo = ex ? ex.tipo : '';
  let historial = (ex && ex.historialTaller) || [];
  if (prevTipo === newTipo) return historial;
  const hoy = iso(today());
  if (prevTipo === 'taller') historial = historial.map(h => !h.hasta ? Object.assign({}, h, { hasta: hoy }) : h);
  if (newTipo === 'taller') historial = historial.concat([{ desde: hoy, hasta: null }]);
  return historial;
}
function actualizarHistorialVenc(ex, nuevos) {
  let historial = (ex && ex.vencHistorial) || [];
  const hoy = iso(today());
  VENC.forEach(v => {
    const prev = ex ? (ex[v[0]] || '') : '';
    const next = nuevos[v[0]] || '';
    if (next && next !== prev) {
      const ult = historial.filter(h => h.tipo === v[0]).slice(-1)[0];
      if (!(ult && ult.fechaNueva === next && (ult.fechaAnterior || '') === prev)) historial = historial.concat([{ tipo: v[0], fechaAnterior: prev, fechaNueva: next, cambiado: hoy }]);
    }
  });
  return historial;
}

// La ficha de un auto existente se abre para mirar: los campos quedan bloqueados y
// Guardar/Eliminar aparecen recién al tocar "Editar".
const CAMPOS_FICHA = '#modal [id^="c_"], #modal [id^="v_"], #modal [id^="nm_"], #modal [id^="cn_"], #modal [id^="es_"], #modal [id^="cs_"]';
export function fichaEnLectura(lectura, campos = CAMPOS_FICHA) {
  const m = document.getElementById('modal'); if (!m) return;
  m.classList.toggle('lectura', lectura);
  document.querySelectorAll(campos).forEach(el => {
    if (!/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.type === 'file') return;
    if (lectura) { if (!el.disabled) { el.disabled = true; el.dataset.bloqueado = '1'; } }
    else if (el.dataset.bloqueado) { el.disabled = false; delete el.dataset.bloqueado; }
  });
}
export function editarFichaAuto() {
  fichaEnLectura(false);
  const t = document.querySelector('#modal .tab.on'); if (t && t.dataset.tab !== 'datos' && t.dataset.tab !== 'contrato' && t.dataset.tab !== 'seguro') setTabAuto('datos');
  const f = document.querySelector('#modal .tabpanel:not([style*="none"]) input:not([type=hidden]):not([type=file])'); if (f) f.focus();
}
export function setTabAuto(t) {
  document.querySelectorAll('.tabpanel[data-scope="auto"]').forEach(el => { el.style.display = el.dataset.tab === t ? '' : 'none'; });
  document.querySelectorAll('.tabs[data-scope="auto"] .tab').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); });
}
function tabpanel(tab, visible, content) {
  return '<div class="tabpanel" data-scope="auto" data-tab="' + tab + '"' + (visible ? '' : ' style="display:none"') + '>' + content + '</div>';
}

// La transferencia a nombre de LD cuando se compra. No es "Título transferido al chofer" (tituloTransferido), que es la del financiado.
export function camposTransferencia(c) {
  return '<label class="chk"><input type="checkbox" id="c_yaTransferido" onchange="document.getElementById(\'transferenciaBox\').style.display=this.checked?\'none\':\'\'"' + (c.yaTransferido ? ' checked' : '') + '><span>Ya vino transferido <small>cuando lo compraste ya estaba a nombre de LD: no hubo costo</small></span></label>' +
    '<div class="two" id="transferenciaBox"' + (c.yaTransferido ? ' style="display:none"' : '') + '><label class="f"><span>Transferencia a nombre de LD <small>lo que costó, opcional</small></span><input id="c_costoTransferencia" inputmode="decimal" value="' + esc(c.costoTransferencia || '') + '"></label>' +
    selectorMoneda('c_costoTransferenciaMoneda', 'Moneda de la transferencia', c.costoTransferencia, c.costoTransferenciaMoneda) + '</div>';
}
// A un auto viejo no le agrega estos campos si no se cargó nada.
function datosTransferencia(ex) {
  const yaTransferido = document.getElementById('c_yaTransferido').checked, costoTransferencia = yaTransferido ? 0 : Math.max(0, +val('c_costoTransferencia') || 0);
  const tenia = k => Boolean(ex && k in ex);
  return {
    ...(yaTransferido || tenia('yaTransferido') ? { yaTransferido } : {}), ...(costoTransferencia || tenia('costoTransferencia') ? { costoTransferencia } : {}),
    ...datoMoneda('c_costoTransferenciaMoneda', 'costoTransferenciaMoneda', costoTransferencia, ex),
  };
}

export function carForm(id) {
  const ex = de('cars', 'id', id)[0];
  const c = ex || { tipo: 'disponible', inicio: iso(today()) };
  descartarTituloPendiente();
  let h = '<h3>' + (ex ? 'Auto ' + esc(c.patente) : 'Nuevo auto') + '</h3>';
  if (ex && c.vendido) h += '<div class="card" style="margin-bottom:10px"><span class="badge b-mute">Vendido</span></div>';
  else if (ex) {
    const estGen = estadoGeneralAuto(c);
    const estLabel = { ok: 'Todo al día', soft: 'Todo al día', warn: 'Algo pendiente', bad: 'Vencido / atención' }[estGen];
    const aceite = (c.mantenimientoPlan || []).find(p => p.item === 'aceite' && (p.intervaloKm || p.intervaloMeses));
    const eAceite = aceite ? estadoPlanItem(c, aceite) : null;
    h += '<div class="card" style="margin-bottom:10px">' + badge(estGen, estLabel) + (eAceite ? ' ' + badge(eAceite.cls, 'Aceite: ' + textoRestante(eAceite)) : '') + badgeAutoProblema(c) + '</div>';
  }
  if (ex && !c.vendido) h += fichaCompletaCard(camposAuto(c), 'car', c.id);
  if (ex && !c.vendido) {
    const asigActual = c.choferId ? (c.historialChoferes || []).slice().reverse().find(hh => hh.choferId === c.choferId && !hh.hasta) : null;
    const tiempoConChofer = asigActual ? days(parse(desdeReal(c, asigActual)), today()) : null;
    h += '<div class="card" style="margin-bottom:10px">' + (c.choferId ?
      '<div class="persona-asignada"><div class="small muted">' + rolDeAuto(c) + ' asignado' + (tiempoConChofer != null ? ' · hace ' + (tiempoConChofer < 30 ? tiempoConChofer + ' días' : Math.round(tiempoConChofer / 30) + ' meses') : '') + '</div>' +
      '<a class="tap persona-nombre" onclick="fichaChoferView(\'' + c.choferId + '\')">' + esc(driverName(c.choferId)) + '</a>' +
      // Alquiler: el cambio de chofer va por "Finalizar contrato y asignar otro" (cierra con su saldo); "Corregir" es para un chofer cargado por error.
      '<div class="acciones-fila">' + (c.tipo === 'alquiler'
        ? '<button class="btn sec sm" onclick="cerrarYAsignarForm(\'' + c.id + '\')" title="Cierra la asignación con su saldo final y abre la del chofer nuevo">Finalizar contrato y asignar otro</button><button class="btn sec sm" onclick="asignarChoferForm(\'' + c.id + '\')" title="Para un chofer cargado por error">Corregir</button><button class="btn danger sm" onclick="confirmDel(this,()=>quitarChofer(\'' + c.id + '\'))">Quitar</button>'
        : '<button class="btn sec sm" onclick="asignarChoferForm(\'' + c.id + '\')">Cambiar</button>') + '</div></div>'
      : '<div class="row between"><span class="muted">' + sinPersonaTexto(c) + ' asignado</span><button class="btn sm" onclick="asignarChoferForm(\'' + c.id + '\')">Asignar ' + rolDeAutoMin(c) + '</button></div>') +
    valorSemanalRow(c, 'auto') +
    '</div>';
  }

  /* ---- Datos ---- */
  let datos = ex ? seccionPapeles(c) + seccionPatenteAuto(c) + seccionDanos(c) + seccionActas(c) + seccionFichaModelo(c) : '';
  const mvi = ex && c.tipo !== 'financiado' ? mercadoVsInvertido(c) : null;
  if (mvi) datos += '<div class="card row between"><span class="muted">Valor de mercado vs. invertido' + notaHtml(mvi.nota) + '</span><b style="text-align:right;color:' + ((mvi.usd ?? mvi.ars) >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + dosMonedasHtml(mvi.usd, mvi.ars) + '</b></div>';
  datos += botonTituloAuto(ex);
  datos += botonesGrupos('auto');
  datos += grupo('auto', 'ident', 'Identificación', 'patente, marca, modelo, km y estado', ('<div class="two"><label class="f"><span>Patente</span><input id="c_patente" value="' + esc(c.patente) + '" autocapitalize="characters"></label>' +
  '<label class="f"><span>Color</span><input id="c_color" value="' + esc(c.color) + '"></label></div>' +
  '<div class="two"><label class="f"><span>Marca</span><input id="c_marca" list="lista_marcas" value="' + esc(c.marca) + '">' + listaMarcas() + '</label>' +
  '<label class="f"><span>Modelo</span><input id="c_modelo" value="' + esc(c.modelo) + '"></label></div>' +
  '<div class="two"><label class="f"><span>Año</span><input id="c_anio" inputmode="numeric" value="' + esc(c.anio) + '"></label>' +
  '<label class="f"><span>Cilindrada <small>en litros</small></span><input id="c_cilindrada" inputmode="decimal" placeholder="ej: 1.6" value="' + esc(c.cilindrada || '') + '"></label></div>' +
  '<label class="f"><span>Transmisión</span><select id="c_transmision"><option value="">Sin especificar</option>' + TRANSMISIONES.map(x => '<option value="' + x[0] + '"' + (c.transmision === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<div class="two"><label class="f"><span>VIN / chasis</span><input id="c_vin" value="' + esc(c.vin) + '"></label>' +
  '<label class="f"><span>Número de motor</span><input id="c_numeroMotor" value="' + esc(c.numeroMotor) + '"></label></div>' +
  '<label class="f"><span>Etiquetas <small>separadas por coma</small></span><input id="c_tags" value="' + esc((c.tags || []).join(', ')) + '" placeholder="ej: premium, ejecutivo, nuevo"></label>' +
  '<div class="two"><label class="f"><span>Número de flota</span><input id="c_numflota" value="' + esc(c.numeroFlota) + '"></label>' +
  '<label class="f"><span>Combustible</span><select id="c_combustible"><option value="">Sin especificar</option>' + COMBUSTIBLES.map(x => '<option value="' + x[0] + '"' + (c.combustible === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div>' +
  '<div class="two">' +
  '<label class="f"><span>Kilometraje actual' + (ex && (c.kmHistorial || []).length ? ' <a class="tap small" style="text-decoration:underline;font-weight:400" onclick="kmHistorialView(\'' + c.id + '\')">historial</a>' : '') + '</span><input id="c_km" inputmode="numeric" value="' + esc(c.km) + '"></label>' +
  '<label class="f"><span>Estado</span><select id="c_tipo" data-orig="' + esc(ex ? c.tipo : '') + '" onchange="onTipo(this)">' + Object.keys(TIPOS).map(k => '<option value="' + k + '"' + (c.tipo === k ? ' selected' : '') + '>' + TIPOS[k] + '</option>').join('') + '</select></label>' +
  '</div>'), true);
  datos += grupo('auto', 'compra', 'Compra, valor y costos', 'precio, a quién se compró, valor de mercado, patente mensual', ('<div class="two"><label class="f"><span>Costo de compra</span><input id="c_costocompra" inputmode="decimal" value="' + esc(c.costoCompra || '') + '"></label>' +
  selectorMoneda('c_costocompraMoneda', 'Moneda del costo', c.costoCompra, c.costoCompraMoneda) + '</div>' +
  '<div class="small muted" style="margin:-4px 0 8px">Se pasa de una moneda a la otra con el dólar de la fecha de compra.</div>' +
  camposOrigenCompra(c) +
  '<label class="f"><span>Valor de mercado actual <small>en pesos</small></span><input id="c_valormercado" inputmode="decimal" value="' + esc(c.valorMercado || '') + '"></label>' + campoDolar('c_dolarMercado', c) + (ex ? seccionValorMercado(c) : '') +
  '<div class="two"><label class="f"><span>Fecha de compra</span><input id="c_fechaCompra" type="date" value="' + esc(c.fechaCompra) + '"></label>' +
  '<label class="f"><span>Dónde se compró</span><input id="c_dondeCompro" value="' + esc(c.dondeCompro) + '"></label></div>' +
  '<div class="two"><label class="f"><span>Gastos de patentamiento <small>opcional</small></span><input id="c_gastosPatentamiento" inputmode="decimal" value="' + esc(c.gastosPatentamiento || '') + '"></label>' +
  selectorMoneda('c_gastosPatentamientoMoneda', 'Moneda del patentamiento', c.gastosPatentamiento, c.gastosPatentamientoMoneda) + '</div>' +
  camposTransferencia(c) + camposCostosExtra(c) +
  '<label class="f"><span>Titular registral <small>si no es la empresa</small></span><input id="c_titularRegistral" value="' + esc(c.titularRegistral) + '"></label>' +
  conExplicacion('<div class="sec-t">Costos mensuales</div>', 'Si cargás un monto mensual de patente, la app genera el gasto automáticamente cada mes (dejalo en 0 para no generarlo).' + (!isAdmin() ? ' Solo un administrador puede editar estos montos.' : '')) +
  '<div class="two">' +
  '<label class="f"><span>Patente: monto mensual</span><input id="c_patenteMensual" inputmode="decimal" value="' + esc(c.patenteMensual || '') + '"' + (isAdmin() ? '' : ' disabled') + '></label></div>' +
  '<label class="f"><span>Mantenimiento preventivo: estimado mensual <small>no genera gasto, solo para la rentabilidad</small></span><input id="c_mantenimientoMensualEstimado" inputmode="decimal" value="' + esc(c.mantenimientoMensualEstimado || '') + '"' + (isAdmin() ? '' : ' disabled') + '></label>'));
  datos += grupo('auto', 'papeles', 'Papeles y vencimientos', 'VTV, patente, cédulas, 08 y cumplimiento', ('<div class="two">' + VENC.filter(v => v[0] !== 'seguro').map(v => '<label class="f"><span>' + v[1] + '</span><input id="v_' + v[0] + '" type="date" value="' + esc(c[v[0]]) + '"></label>').join('') + '</div>' + (ex ? seccionVtv(c) : '') +
  '<label class="chk"><input type="checkbox" id="c_form08"' + (c.form08 ? ' checked' : '') + '><span>Formulario 08 firmado (para transferir el auto)</span></label>' +
  (ex ? seccionCedulas(c) : '') +
  '<div class="sec-t">Cumplimiento normativo para dar de alta</div>' + CUMPLIMIENTO_NORMATIVO_ITEMS.map(x => '<label class="chk"><input type="checkbox" id="cn_' + x[0] + '"' + (c.cumplimientoNormativo && c.cumplimientoNormativo[x[0]] ? ' checked' : '') + '><span>' + x[1] + '</span></label>').join('')));
  if (ex) datos += grupo('auto', 'legal', 'Carpeta legal', 'título, cédula, 08, prenda e informe de dominio', seccionCarpetaLegal(c));
  datos += grupo('auto', 'llaves', 'Llaves y seguridad', 'copias de llave, matafuegos, baliza', ('<label class="chk"><input type="checkbox" id="c_llaveDuplicada"' + (c.llaveDuplicada ? ' checked' : '') + '><span><b>Tiene la segunda llave (copia)</b></span></label>' +
  '<div class="two"><label class="f"><span>Copias de llave <small>en total</small></span><input id="c_copiasLlave" inputmode="numeric" value="' + esc(c.copiasLlave || '') + '"></label>' +
  '<label class="f"><span>Dónde está la copia</span><input id="c_llavesUbicacion" placeholder="ej: caja fuerte de la oficina" value="' + esc(c.llavesUbicacion) + '"></label></div>' +
  '<div class="sec-t">Elementos de seguridad</div>' + ELEMENTOS_SEGURIDAD.map(x => '<label class="chk"><input type="checkbox" id="es_' + x[0] + '"' + (c.elementosSeguridad && c.elementosSeguridad[x[0]] ? ' checked' : '') + '><span>' + x[1] + '</span></label>').join('')));
  datos += grupo('auto', 'mant', 'Mantenimiento y neumáticos', 'inspección, lavado, batería, cubiertas, GNC', ('<div class="two"><label class="f"><span>Última inspección mecánica general</span><input id="c_ultimaInspeccionGeneral" type="date" value="' + esc(c.ultimaInspeccionGeneral) + '"></label>' +
  '<label class="f"><span>Último lavado / detailing</span><input id="c_ultimoLavado" type="date" value="' + esc(c.ultimoLavado) + '"></label></div>' +
  '<label class="f"><span>Batería 12V: fecha de cambio</span><input id="c_bateria12vFecha" type="date" value="' + esc(c.bateria12vFecha) + '"></label>' + (ex ? seccionBateria(c) : '') +
  '<div class="sec-t">Neumáticos</div>' +
  '<div class="two"><label class="f"><span>Marca / modelo</span><input id="c_neumaticosMarca" value="' + esc(c.neumaticosMarca) + '"></label>' +
  '<label class="f"><span>Rodado <small>pulgadas</small></span><input id="c_rodadoPulgadas" inputmode="numeric" value="' + esc(c.rodadoPulgadas || '') + '"></label></div>' +
  ['di', 'dd', 'ti', 'td'].map(pos => {
    const n = (c.neumaticos || {})[pos] || {};
    const label = { di: 'Del. izquierdo', dd: 'Del. derecho', ti: 'Tras. izquierdo', td: 'Tras. derecho' }[pos];
    return '<div class="two"><label class="f"><span>' + label + ' · fecha</span><input id="nm_' + pos + '_fecha" type="date" value="' + esc(n.fecha || '') + '"></label>' +
    '<label class="f"><span>Profundidad <small>mm</small></span><input id="nm_' + pos + '_prof" inputmode="decimal" value="' + esc(n.profundidad || '') + '"></label></div>';
  }).join('') + seccionCubiertas(c) +
  '<div class="sec-t">GNC</div>' +
  '<label class="chk"><input type="checkbox" id="c_gncInstaladoEmpresa" onchange="document.getElementById(\'gncInstaladorBox\').style.display=this.checked?\'\':\'none\'"' + (c.gncInstaladoEmpresa ? ' checked' : '') + '><span>El GNC lo instaló la empresa</span></label>' +
  '<div id="gncInstaladorBox" class="two" style="display:' + (c.gncInstaladoEmpresa ? '' : 'none') + '"><label class="f"><span>Instalador</span><input id="c_gncInstalador" value="' + esc(c.gncInstalador) + '"></label>' +
  '<label class="f"><span>Fecha de instalación</span><input id="c_gncFechaInstalacion" type="date" value="' + esc(c.gncFechaInstalacion) + '"></label></div>'));
  datos += grupo('auto', 'ubic', 'Ubicación y GPS', 'dónde duerme y GPS', ('<div class="two"><label class="f"><span>Dónde duerme de noche</span><input id="c_dondeDuerme" value="' + esc(c.dondeDuerme) + '"></label>' +
  '<label class="f"><span>Link de Google Maps <small>opcional</small></span><input id="c_dondeDuermeMaps" type="url" value="' + esc(c.dondeDuermeMaps) + '"></label></div>' +
  '<label class="f"><span>Tipo de GPS</span><input id="c_gpsTipo" value="' + esc(c.gpsTipo) + '"></label>' + campoGpsId(c) +
  '<label class="chk"><input type="checkbox" id="c_gpsAlerta"' + (c.gpsAlerta ? ' checked' : '') + '><span>GPS roto / con alerta' + (c.gpsAlerta ? '' : ' (pone el auto en taller al guardar)') + '</span></label>'));
  datos += grupo('auto', 'flota', 'Estado de flota', 'en preparación, reservado, a reemplazar', ('<label class="chk"><input type="checkbox" id="c_soloAlquiler"' + (c.soloAlquiler ? ' checked' : '') + '><span>Solo alquiler, nunca financiado</span></label>' +
  '<label class="chk"><input type="checkbox" id="c_enPreparacion"' + (c.enPreparacion ? ' checked' : '') + '><span>En preparación (todavía no disponible para asignar)</span></label>' +
  '<label class="chk"><input type="checkbox" id="c_reservado" onchange="document.getElementById(\'reservadoBox\').style.display=this.checked?\'\':\'none\'"' + (c.reservado ? ' checked' : '') + '><span>Reservado</span></label>' +
  '<div id="reservadoBox" style="display:' + (c.reservado ? '' : 'none') + '"><label class="f"><span>Reservado para</span><input id="c_reservadoPara" value="' + esc(c.reservadoPara) + '"></label></div>' +
  '<label class="chk"><input type="checkbox" id="c_aReemplazar" onchange="document.getElementById(\'reemplazoBox\').style.display=this.checked?\'\':\'none\'"' + (c.aReemplazar ? ' checked' : '') + '><span>Marcar para reemplazar</span></label>' +
  '<div id="reemplazoBox" style="display:' + (c.aReemplazar ? '' : 'none') + '"><label class="f"><span>Motivo</span><select id="c_motivoReemplazo">' + MOTIVOS_REEMPLAZO.map(x => '<option value="' + x[0] + '"' + (c.motivoReemplazo === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<label class="f"><span>Fecha estimada de renovación</span><input id="c_fechaRenovacionPlan" type="date" value="' + esc(c.fechaRenovacionPlan) + '"></label></div>'));
  if (ex) datos += grupo('auto', 'acces', 'Accesorios y QR', (c.accesorios || []).length ? c.accesorios.length + (c.accesorios.length === 1 ? ' accesorio' : ' accesorios') : 'sin accesorios', (((c.accesorios || []).length ? c.accesorios.map((a, i) => {
    let garTxt = '';
    if (a.garantiaMeses && a.fecha) {
      const d = parse(a.fecha); d.setMonth(d.getMonth() + (+a.garantiaMeses));
      garTxt = (d < today() ? 'Garantía vencida' : 'Garantía hasta ' + fdate(iso(d)));
    }
    return '<div class="card row tap" onclick="accesorioForm(\'' + c.id + '\',' + i + ')"><div class="grow"><div>' + esc(a.nombre) + '</div><div class="small muted">' + fdate(a.fecha) + (garTxt ? ' · ' + garTxt : '') + '</div></div></div>';
  }).join('') : '<div class="small muted" style="margin-bottom:8px">Sin accesorios registrados.</div>') +
  '<button class="btn sec block" style="margin:8px 0 20px" onclick="accesorioForm(\'' + c.id + '\')">+ Agregar accesorio</button>' +
  '<button class="btn sec block" style="margin-bottom:20px" onclick="qrAutoForm(\'' + c.id + '\')">Generar QR para reportar problemas</button>'));
  datos += ('<div class="sec-t">Archivos</div><div id="files"></div><div id="fstatus" class="small" style="margin:-4px 0 12px;overflow-wrap:anywhere"></div>' +
  '<label class="f"><span>Notas</span><textarea id="c_notas">' + esc(c.notas) + '</textarea></label>');

  /* ---- Seguro ---- */
  let seguroTab = (ex ? seccionSeguroFinanciado(c) : '') + '<div class="sec-t">Datos del seguro</div>' +
  '<div class="two"><label class="f"><span>N° de póliza</span><input id="c_poliza" value="' + esc(c.polizaNumero) + '"></label>' +
  (() => {
    const fija = c.aseguradora && ASEGURADORAS.slice(0, -1).includes(c.aseguradora);
    const esOtro = c.aseguradora && !fija;
    return '<label class="f"><span>Aseguradora</span><select id="c_aseguradora" onchange="document.getElementById(\'aseguradoraOtroBox\').style.display=this.value===\'Otro\'?\'\':\'none\'">' +
    '<option value=""' + (!c.aseguradora ? ' selected' : '') + '>Sin especificar</option>' +
    ASEGURADORAS.map(a => '<option value="' + a + '"' + ((fija && c.aseguradora === a) || (esOtro && a === 'Otro') ? ' selected' : '') + '>' + a + '</option>').join('') +
    '</select></label>';
  })() + '</div>' +
  (() => {
    const fija = c.aseguradora && ASEGURADORAS.slice(0, -1).includes(c.aseguradora);
    const esOtro = c.aseguradora && !fija;
    return '<div id="aseguradoraOtroBox" style="display:' + (esOtro ? '' : 'none') + '"><label class="f"><span>Nombre de la aseguradora</span><input id="c_aseguradoraOtro" value="' + esc(esOtro ? c.aseguradora : '') + '"></label></div>';
  })() +
  campoSeguroApps(c) +
  '<div class="two"><label class="f"><span>Cobertura</span><select id="c_coberturaSeguro"><option value="">Sin especificar</option>' + COBERTURAS_SEGURO.map(x => '<option value="' + x[0] + '"' + (c.coberturaSeguro === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<label class="f"><span>Franquicia</span><input id="c_franquiciaSeguro" inputmode="decimal" value="' + esc(c.franquiciaSeguro || '') + '"></label></div>' +
  '<label class="f"><span>¿Quién paga el seguro?</span><select id="c_seguroPaga" onchange="document.getElementById(\'seguroPagaAyuda\').textContent=ayudaSeguroPaga(this.value)"' + (isAdmin() ? '' : ' disabled') + '>' +
    SEGURO_PAGA.map(x => '<option value="' + x[0] + '"' + (seguroPaga(c) === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<div id="seguroPagaAyuda" class="small muted" style="margin:-4px 0 8px">' + esc(ayudaSeguroPaga(seguroPaga(c))) + '</div>' +
  conExplicacion('<div class="two"><label class="f"><span>Vencimiento de la póliza</span><input id="v_seguro" type="date" value="' + esc(c.seguro) + '"></label>' +
  '<label class="f"><span>Seguro: monto mensual</span><input id="c_seguroMensual" inputmode="decimal" value="' + esc(c.seguroMensual || '') + '"' + (isAdmin() ? '' : ' disabled') + '></label>' + '</div>', 'Con el monto mensual cargado, la app genera el gasto del seguro cada mes (salvo que lo pague el chofer).', 'campo');
  if (ex && seguroPaga(c) === 'recupera') seguroTab += tarjetaSeguroRecupera(c);
  if (ex) seguroTab += '<div class="sec-t">Renovación y cotizaciones</div><div id="segRenov">' + renovacionSeguroHtml(c) + '</div>';
  seguroTab += '<div class="sec-t">Documentos del seguro</div>' + (ex ? '<div id="segDocs">' + seguroDocsHtml(c) + '</div><div id="segStatus" class="small" style="margin:-4px 0 12px;overflow-wrap:anywhere"></div>' : '<div class="small muted" style="margin-bottom:12px">Guardá el auto y después subís la credencial, la póliza y el certificado.</div>');

  /* ---- Contrato ---- */
  let contrato = '';
  if (ex && c.tipo !== 'financiado' && !c.vendido) contrato += '<button class="btn sec block" style="margin-bottom:10px" onclick="simuladorFinanciacionForm(\'' + c.id + '\')">Simular financiación de este auto</button>';
  if (ex && isContract(c)) {
    const i = calc(c);
    const fin = finFinanciado(c);
    const mon = c.tipo === 'financiado' ? moneyUSD : money;
    const siguePagos = c.tipo !== 'financiado' || registraPagosEnApp(c);
    if (c.tipo === 'financiado' && !siguePagos) {
      contrato += '<div class="card">' +
        '<div class="row between"><span class="muted">' + rolDeAuto(c) + '</span><b>' + esc(c.choferId ? driverName(c.choferId) : sinPersonaTexto(c)) + '</b></div>' +
        '<div class="row between"><span class="muted">Cuota</span><b>' + mon(c.monto) + (c.frecuencia === 'mensual' ? ' (plan mensual)' : ' por semana') + '</b></div>' +
        (c.cuotas ? '<div class="row between"><span class="muted">Cantidad de cuotas</span><b>' + c.cuotas + '</b></div>' : '') +
        (c.total || i.total ? '<div class="row between"><span class="muted">Total</span><b>' + mon(c.total || i.total) + '</b></div>' : '') +
        (c.inicio ? '<div class="row between"><span class="muted">Inicio</span><b>' + fdate(c.inicio) + '</b></div>' : '') +
        (fin ? '<div class="row between"><span class="muted">Fin estimado</span><b>' + fdate(iso(fin)) + '</b></div>' : '') +
        '<div class="small muted" style="margin-top:8px">Los pagos de este financiado se registran en otra app. Acá no se calcula deuda.</div>' +
        (c.cuotas ? '<div class="row" style="margin-top:8px"><button class="btn sec grow" onclick="cronogramaCuotasForm(\'' + c.id + '\')">Ver cronograma de cuotas</button></div>' : '') +
        '</div>';
    } else {
    contrato += '<div class="card"><div class="row between"><span class="muted">Pagado desde el inicio</span><b>' + mon(i.paid) + '</b></div>' +
    '<div class="row between"><span class="muted">Debería haber pagado</span><b>' + mon(i.due) + '</b></div>' +
    '<div class="row between"><span class="muted">Deuda' + (c.tipo === 'alquiler' ? ' de alquiler' : '') + '</span><b style="color:' + (deudaAlquilerAuto(c) > 0 ? 'var(--bad)' : 'var(--ok)') + '">' + mon(deudaAlquilerAuto(c)) + '</b></div>' +
    (c.tipo === 'financiado' && cotizacion() ? '<div class="row between small muted"><span>En pesos hoy (' + esc(textoCotizacion()) + ')</span><span>' + money(enPesos(i.debt)) + (c.monto ? ' · cuota ' + money(enPesos(c.monto)) : '') + '</span></div>' : '') +
    (i.ajustes !== 0 ? '<div class="row between small muted"><span>Ajustes / condonaciones</span><span>' + (i.ajustes > 0 ? '-' + mon(i.ajustes) : '+' + mon(-i.ajustes)) + '</span></div>' : '') +
    (i.adelantoAplicado ? '<div class="row between small muted"><span>Cubierto con semana adelantada</span><span>-' + mon(i.adelantoAplicado) + '</span></div>' : '') +
    (+c.deudaInicial ? '<div class="row between small muted"><span>Incluye deuda inicial' + (c.deudaInicialNota ? ' (' + esc(c.deudaInicialNota) + ')' : '') + '</span><span>' + mon(+c.deudaInicial) + '</span></div>' : '') +
    (c.anticipo ? '<div class="row between small muted"><span>Anticipo pagado</span><span>' + mon(c.anticipo) + '</span></div>' : '') +
    (i.saldo != null ? '<div class="row between"><span class="muted">Saldo total de la financiación</span><b>' + mon(i.saldo) + '</b></div>' : '') +
    (c.tipo === 'financiado' && c.cuotas ? '<div class="row between small muted"><span>Cuota actual</span><span>' + Math.min(i.weeks, +c.cuotas) + ' de ' + c.cuotas + '</span></div>' : '') +
    (fin ? '<div class="row between"><span class="muted">Fin estimado de cuotas</span><b>' + fdate(iso(fin)) + '</b></div>' : '') +
    '<div class="row" style="margin-top:10px"><button class="btn grow" onclick="payForm(\'' + c.id + '\')">Registrar cobro</button><button class="btn sec" onclick="ajusteForm(\'' + c.id + '\')">Ajustar deuda</button></div>' +
    (c.tipo === 'financiado' && c.cuotas ? '<div class="row" style="margin-top:8px"><button class="btn sec grow" onclick="cronogramaCuotasForm(\'' + c.id + '\')">Ver cronograma de cuotas</button></div>' : '') +
    (c.tipo !== 'financiado' ? '<div class="row" style="margin-top:8px"><button class="btn sec grow" onclick="simularAumentoForm(\'' + c.id + '\')">Simular aumento</button></div>' : '') +
    '</div>';
    }
    contrato += tarjetaKuotta(c) + avisoSeguroFinanciado(c);
    const AJ = (c.ajustesDeuda || []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha));
    if (AJ.length && (c.tipo !== 'financiado' || registraPagosEnApp(c))) contrato += '<div class="sec-t">Ajustes de deuda</div>' + AJ.map(x => '<div class="card row"><div class="grow"><div>' + (x.monto >= 0 ? '-' + mon(x.monto) : '+' + mon(-x.monto)) + ' <span class="small muted">' + fdate(x.fecha) + '</span></div>' + (x.motivo ? '<div class="small muted">' + esc(x.motivo) + '</div>' : '') + '</div>' + (canDelete() ? '<button class="btn danger sm" onclick="confirmDel(this,()=>delAjuste(\'' + c.id + '\',\'' + x.id + '\'))">Borrar</button>' : '') + '</div>').join('');
    if (c.tipo === 'financiado' && registraPagosEnApp(c) && i.saldo != null && i.saldo <= 0) {
      contrato += '<div class="sec-t">Financiación completada</div><div class="card">' +
      '<label class="chk"><input type="checkbox" id="c_tituloTransferido"' + (c.tituloTransferido ? ' checked' : '') + '><span>Título transferido al chofer</span></label>' +
      '<label class="f"><span>Fecha de transferencia</span><input id="c_tituloTransferidoFecha" type="date" value="' + esc(c.tituloTransferidoFecha || iso(today())) + '"></label></div>';
    }
    if (c.choferId) {
      const cv = contratoVencimiento(c);
      const cvs = cv ? vs(cv) : null;
      if (cvs && cvs.cls !== 'ok') contrato += '<div class="card row between small" style="margin-bottom:6px"><span>Contrato ' + (cvs.d < 0 ? 'vencido' : 'próximo a vencer') + '</span>' + badge(cvs.cls, cvs.t) + '</div>';
      else if (cv) contrato += '<div class="small muted" style="margin-bottom:6px">Contrato vigente hasta ' + fdate(cv) + '.</div>';
      const vencido = cvs && cvs.cls !== 'ok';
      contrato += '<div class="row" style="margin:8px 0"><button class="btn sec grow" onclick="' + (vencido ? 'renovarContratoForm' : 'contratoForm') + '(\'' + c.id + '\')">' + (vencido ? 'Renovar contrato' : 'Generar contrato') + '</button><button class="btn sec" onclick="generarConstanciaCesion(\'' + c.id + '\')">Constancia de uso</button></div>';
      contrato += tarjetaFirmaRemota(c);
      if ((c.contratoHistorial || []).length > 1) {
        contrato += '<details style="margin-bottom:8px"><summary class="small muted" style="cursor:pointer">Historial de contratos (' + c.contratoHistorial.length + ')</summary>' +
        c.contratoHistorial.slice().reverse().map(h => '<div class="row between small" style="padding:2px 0"><span>' + (h.renovacion ? 'Renovación · ' : '') + fdate(h.fecha) + '</span><span class="muted">' + (h.tipo === 'financiado' ? moneyUSD(h.monto) : money(h.monto)) + (h.cuotas ? ' · ' + h.cuotas + ' cuotas' : '') + (h.versionModelo ? ' · modelo v' + h.versionModelo : '') + (h.pdfId ? ' · <a class="tap" style="text-decoration:underline" onclick="viewFile(\'' + h.pdfId + '\',\'' + esc(h.pdfName || 'contrato.pdf') + '\')">ver PDF</a>' : '') + '</span></div>').join('') + '</details>';
      }
    }
    if (canVerFinanzas() && !featureOculta('socios')) contrato += seccionSocios(c);
    const mp = canVerFinanzas() && mejorPeorMesAuto(c); // es el neto: solo quien ve las finanzas
    if (mp) {
      const mesLabel = k => new Date(k + '-02').toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
      const plata = mp.moneda === 'USD' ? moneyUSD : money;
      contrato += '<div class="sec-t">Mejor y peor mes (neto' + (mp.moneda === 'USD' ? ', en dólares' : ', en pesos') + ')</div><div class="card">' +
      '<div class="row between small"><span class="muted">Mejor: ' + esc(mesLabel(mp.mejor[0])) + '</span><b style="color:' + (mp.mejor[1] >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + plata(mp.mejor[1]) + '</b></div>' +
      '<div class="row between small" style="margin-top:2px"><span class="muted">Peor: ' + esc(mesLabel(mp.peor[0])) + '</span><b style="color:' + (mp.peor[1] >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + plata(mp.peor[1]) + '</b></div></div>';
    }
  }
  contrato += '<div id="contrato"><label class="f"><span id="lblpersona">' + rolDeAuto(c) + '</span><select id="c_chofer" data-prev="' + esc(c.choferId || '') + '"' + (c.choferId ? ' data-orig="' + esc(c.choferId) + '"' : '') + ' onchange="if(nuevoChoferDesde(this))return;this.dataset.prev=this.value;avisarLicencia(this);' + (c.choferId ? 'if(this.value&&this.value!==this.dataset.orig)document.getElementById(\'c_inicio\').value=\'' + iso(today()) + '\'' : '') + '"><option value="">Elegir persona</option>' + OPCION_NUEVO_CHOFER + S.drivers.filter(d => (!d.inactivo && !d.prospecto) || d.id === c.choferId).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre))).map(d => '<option value="' + d.id + '"' + (c.choferId === d.id ? ' selected' : '') + '>' + esc(d.nombre) + (esComprador(d) ? ' (comprador)' : '') + '</option>').join('') + '</select></label>' + cajaLicencia('c_chofer') + casillaComprador('c', c.tipo) +
  '<div id="finbox" class="two"><label class="f"><span id="lbltotal">Total a pagar en cuotas</span><input id="c_total" inputmode="decimal" value="' + esc(c.total || '') + '" oninput="autoCuota()"></label>' +
  '<label class="f"><span>Cantidad de cuotas</span><input id="c_cuotas" inputmode="numeric" value="' + esc(c.cuotas || '') + '" oninput="autoCuota()"></label>' +
  '<label class="f"><span>Anticipo pagado <small>opcional</small></span><input id="c_anticipo" inputmode="decimal" value="' + esc(c.anticipo || '') + '"></label></div>' +
  conExplicacion('<div class="two"><label class="f"><span id="lblmonto">Monto semanal</span><input id="c_monto" inputmode="decimal" value="' + esc(c.monto || '') + '" data-vs="' + esc(c.valorSemanal || '') + '" oninput="this.dataset.touched=1;onFrecuencia()"></label>' +
  '<label class="f"><span>Inicio del contrato <small>' + (c.tipo === 'financiado' ? 'fecha de inicio del plan' : 'desde acá se cuenta la deuda') + '</small></span><input id="c_inicio" type="date" value="' + esc(c.inicio) + '"></label></div>',
    'Si cambia el chofer o pasa de alquiler a financiación, poné la fecha nueva de inicio. La deuda se cuenta desde ahí.', 'campo') +
  '<div id="depwrap"' + (c.tipo === 'alquiler' ? '' : ' style="display:none"') + '><label class="f"><span>Depósito (monto acordado) <small>opcional, no es un cobro</small></span><input id="c_depositoAcordado" inputmode="decimal" value="' + esc((() => { const h = (c.historialChoferes || []).find(x => x && !x.hasta && x.choferId === c.choferId); return h ? (montoAcordadoTramo(h) || '') : ''; })()) + '"></label></div>' +
  conExplicacion('<div class="two"><label class="f"><span id="lbldeudaini">Deuda inicial <small>opcional</small></span><input id="c_deudaInicial" inputmode="decimal" placeholder="0" value="' + esc(c.deudaInicial || '') + '" data-orig="' + esc(c.deudaInicial || '') + '"></label>' +
  '<label class="f"><span>¿De qué es? <small>opcional</small></span><input id="c_deudaInicialNota" placeholder="ej: semanas que debía antes de usar la app" value="' + esc(c.deudaInicialNota || '') + '"></label></div>', 'Lo que el chofer ya debía al empezar a usar la app (o de un contrato anterior). Se suma a la deuda y se descuenta con los cobros, como una semana más.', 'campo') +
  '<div id="frecwrap"' + (c.tipo === 'financiado' ? '' : ' style="display:none"') + '>' + camposFinanciado(c) + (ex && c.tipo === 'financiado' ? seccionCargosFinanciados(c) : '') + '</div>' +
  (ex && isContract(c) && c.tipo !== 'financiado' && c.inicio && c.monto ? '<button type="button" class="btn sec sm" style="margin:-4px 0 12px" onclick="sugerirAjusteInflacion(\'' + c.id + '\')">Sugerir ajuste por inflación</button>' : '') +
  '</div>';
  if (ex) {
    const P = de('payments', 'carId', c.id).filter(p => p.carId === c.id).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 5);
    if (P.length) contrato += '<div class="sec-t">Últimos cobros</div>' + P.map(p => '<div class="row between small"><span class="muted">' + fdate(p.fecha) + '</span><span>' + (p.tipo === 'cuota' ? moneyUSD(p.monto) : money(p.monto)) + '</span></div>').join('');
  }

  let mant = '', gastos = '', hist = '';
  if (ex) {
    /* ---- Mantenimiento ---- */
    const diasTaller = diasEnTaller(c);
    const plan = (c.mantenimientoPlan || []).filter(p => p.intervaloKm || p.intervaloMeses);
    const MH = de('mantenimientos', 'carId', c.id).filter(m => m.carId === c.id).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const totalMant = MH.reduce((a, m) => a + (+m.costo || 0), 0);
    const FT = fichaTecnica(c);
    if (FT.length) {
      mant += '<div class="sec-t" style="margin-top:0">Ficha técnica</div><div class="card">' +
      FT.map(x => '<div class="row between small" style="padding:2px 0"><span class="muted">' + esc(x.label) + '</span><span>' + esc([x.marca, x.especificacion].filter(Boolean).join(' · ')) + '</span></div>').join('') +
      '</div>';
    }
    mant += '<div class="sec-t row between">Mantenimiento<span class="small muted">' + money(totalMant) + ' en total' + (diasTaller ? ' · ' + diasTaller + ' días parado' : '') + '</span></div>';
    if (c.tipo === 'taller') {
      if (c.reemplazoTemporalActivo) {
        const temp = de('cars', 'id', c.reemplazoTemporalCarId)[0];
        mant += '<div class="card" style="margin-bottom:10px"><div class="small muted">Reemplazo temporal activo</div><div>' + esc(driverName(c.reemplazoTemporalChoferId)) + ' está manejando ' + (temp ? esc(temp.patente) : 'un auto') + '</div>' +
        '<button class="btn sec block" style="margin-top:8px" onclick="finalizarReemplazoTemporal(\'' + c.id + '\');carForm(\'' + c.id + '\')">Finalizar reemplazo temporal</button></div>';
      } else if (c.choferId) {
        mant += '<div class="row" style="margin-bottom:10px"><button class="btn sec grow" onclick="reemplazoTemporalForm(\'' + c.id + '\')">Asignar auto de reemplazo temporal</button></div>';
      }
      mant += '<div class="row" style="margin-bottom:10px"><button class="btn sec grow" onclick="sacarDeTaller(\'' + c.id + '\')">Sacar de taller</button></div>';
    }
    if (plan.length) mant += plan.map(p => { const e = estadoPlanItem(c, p); return '<div class="row between small" style="padding:4px 0"><span>' + esc(p.label || p.item) + '</span><span>' + badge(e.cls, e.cls === 'warn' ? textoRestante(e).replace(/^En /, 'Toca pronto: ') : textoRestante(e)) + '</span></div>' + detalleServiceKm(e.km, p.ultimaFecha); }).join('');
    mant += '<div class="row" style="margin:8px 0"><button class="btn sec grow" onclick="mantenimientoForm(\'' + c.id + '\')">+ Registrar mantenimiento</button>' + (plan.length ? '<button class="btn sec" onclick="editarPlanMantenimiento(\'' + c.id + '\')">Editar plan</button>' : '') + '</div>';
    mant += seccionKmRecorridos(c);
    mant += seccionOrdenes(c) + seccionTurnos(c) + seccionCodigosFalla(c);
    mant += seccionRepuestosAuto(c);
    if (MH.length) mant += '<div class="sec-t">Historial de mantenimiento</div>' + MH.map(m => '<div class="card row"><div class="grow tap" onclick="mantenimientoForm(\'' + c.id + '\',\'' + m.id + '\')"><div>' + money(m.costo) + ' <span class="small muted">' + esc(m.label || m.item) + (m.tipo === 'correctivo' ? ' · correctivo' : '') + (m.sinFactura ? ' · sin factura' : '') + '</span></div><div class="small muted">' + fdate(m.fecha) + (m.km ? ' · ' + (+m.km).toLocaleString('es-AR') + ' km' : '') + ([m.marca, m.especificacion].filter(Boolean).length ? ' · ' + esc([m.marca, m.especificacion].filter(Boolean).join(' · ')) : '') + '</div></div>' + (canDelete() ? '<button class="btn danger sm" onclick="confirmDel(this,()=>delMantenimiento(\'' + m.id + '\'))">Borrar</button>' : '') + '</div>').join('');
    const MR = MH.filter(m => m.marca || m.especificacion);
    if (MR.length) mant += '<div class="sec-t">Historial de repuestos</div>' + MR.map(m => '<div class="row between small" style="padding:4px 0"><span>' + esc(m.label || m.item) + ': ' + esc([m.marca, m.especificacion].filter(Boolean).join(' · ')) + '</span><span class="muted">' + fdate(m.fecha) + '</span></div>').join('');

    /* ---- Gastos fijos mensuales (seguro + patente) ---- */
    const GF = gastosFijosMensuales(c);
    if (GF.total || canVerFinanzas()) {
      gastos += '<div class="sec-t">Gastos fijos mensuales</div><div class="card">' +
      '<div class="row between small"><span class="muted">Seguro</span><span>' + (GF.seguro ? money(GF.seguro) + '/mes' : 'Sin cargar') + '</span></div>' +
      '<div class="row between small"><span class="muted">Patente</span><span>' + (GF.patente ? money(GF.patente) + '/mes' : 'Sin cargar') + '</span></div>' +
      (GF.mantenimientoEstimado ? '<div class="row between small"><span class="muted">Mantenimiento preventivo (estimado)</span><span>' + money(GF.mantenimientoEstimado) + '/mes</span></div>' : '') +
      '<div class="row between" style="margin-top:4px"><b>Total</b><b>' + money(GF.total) + '/mes</b></div>' +
      (canVerFinanzas() ? comparacionGastoFijo(c).filter(x => x.distinto).map(x => '<div class="small muted" style="margin-top:6px;color:var(--warn)">' + (x.categoria === 'seguro' ? 'Seguro' : 'Patente') + ': el monto cargado difiere ' + x.difPct + '% de lo que realmente se pagó en los últimos meses (' + money(x.promedioReal) + ' en promedio).</div>').join('') : '') +
      '</div>';
      const HGF = historialGastosFijos(c);
      if (HGF.length) {
        gastos += '<details style="margin-bottom:8px"><summary class="small muted" style="cursor:pointer">Historial de seguro y patente pagados (' + HGF.length + ')</summary>' +
        HGF.map(g => '<div class="row between small" style="padding:2px 0"><span>' + esc(gastoCatLabel(g.categoria)) + periodoRecibo(g) + '</span><span class="muted">' + (g.generadoAuto ? 'estimado ' : '') + money(g.costo) + ' · ' + fdate(g.fecha) + '</span></div>').join('') + '</details>';
      }
      const gfh = (c.gastoFijoHistorial || []).slice().reverse();
      if (gfh.length) {
        gastos += '<details style="margin-bottom:8px"><summary class="small muted" style="cursor:pointer">Historial de cambios en los montos (' + gfh.length + ')</summary>' +
        gfh.map(x => '<div class="row between small" style="padding:2px 0"><span>' + (x.campo === 'seguro' ? 'Seguro' : 'Patente') + ': ' + money(x.anterior) + ' → ' + money(x.nuevo) + '</span><span class="muted">' + fdate(x.fecha) + '</span></div>').join('') + '</details>';
      }
    }

    /* ---- Repuestos consumidos ---- */
    const RC = movimientosSalidaPorAuto(c.id);
    if (RC.length) {
      gastos += '<div class="sec-t row between">Repuestos consumidos<span class="small muted">' + money(gastosRepuestosPorAuto(c.id)) + ' en total</span></div><details style="margin-bottom:8px">' +
      '<summary class="small muted" style="cursor:pointer">Ver movimientos (' + RC.length + ')</summary>' +
      RC.map(x => '<div class="row between small" style="padding:2px 0"><span>' + esc(x.r.nombre) + ' · ' + x.m.cantidad + ' ' + esc(unidadLabel(x.r.unidad)) + '</span><span class="muted">' + fdate(x.m.fecha) + '</span></div>').join('') + '</details>';
    }

    /* ---- Gastos (incluye multas y siniestros) ---- */
    const G = de('gastos', 'carId', c.id).filter(g => g.carId === c.id).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const totalGastos = vigentesDeAuto(c.id).reduce((a, g) => a + (+g.costo || 0), 0);
    gastos += '<div class="sec-t row between">Gastos<span class="small muted">' + money(totalGastos) + ' en total</span></div>';
    if (G.length) gastos += G.map(g => '<div class="card row"><div class="grow tap" onclick="' + (g.reclamoSeguro ? "reclamoSeguroForm('" + g.id + "')" : '') + '"><div>' + (textoReemplazo(g) ? '<s>' + money(g.costo) + '</s>' : money(g.costo)) + ' <span class="small muted">' + esc(gastoCatLabel(g.categoria)) + periodoRecibo(g) + (g.sinFactura ? ' · sin factura' : '') + '</span></div>' + (textoReemplazo(g) ? '<div class="small muted">' + esc(textoReemplazo(g)) + '</div>' : '') + '<div class="small muted">' + fdate(g.fecha) + (g.proveedor ? ' · ' + esc(g.proveedor) : '') + (g.descripcion ? ' · ' + esc(g.descripcion) : '') + (g.files || []).filter(f => f.cat === 'factura').map(f => ' · <a class="tap" style="text-decoration:underline" onclick="event.stopPropagation();viewFile(\'' + esc(f.id) + '\',\'' + esc(f.name || 'factura') + '\')">ver factura</a>').join('') + '</div>' + (g.reclamoSeguro ? badge(g.reclamoEstado === 'aprobado' ? 'ok' : g.reclamoEstado === 'rechazado' ? 'bad' : 'warn', 'Seguro: ' + (RECLAMO_SEGURO_ESTADOS.find(x => x[0] === g.reclamoEstado) || [0, g.reclamoEstado])[1]) : '') + '</div>' + (canDelete() ? '<button class="btn danger sm" onclick="event.stopPropagation();confirmDel(this,()=>delGasto(\'' + g.id + '\'))">Borrar</button>' : '') + '</div>').join('');
    gastos += '<button class="btn sec block" style="margin:8px 0 20px" onclick="gastoForm(\'' + c.id + '\')">+ Agregar gasto</button>';
    const MU = multasDelAuto(c);
    const estLabel = e => (MULTA_ESTADOS.find(x => x[0] === e) || [0, e])[1];
    gastos += '<div class="sec-t">Multas</div>' + seccionConsultaAuto(c);
    if (MU.length) gastos += MU.map(m => '<div class="card row tap" onclick="multaForm(\'' + (m.carId || c.id) + '\',\'' + m.id + '\')"><div class="grow"><div>' + money(m.monto) + ' <span class="small muted">' + fdate(m.fecha) + (m.numeroActa ? ' · acta ' + esc(m.numeroActa) : '') + '</span></div><div class="small muted">' + esc(m.choferId ? driverName(m.choferId) : 'Sin asignar') + '</div></div>' + badge(estadoMultaCls(m.estado), estLabel(m.estado)) + (canDelete() ? '<button class="btn danger sm" onclick="event.stopPropagation();confirmDel(this,()=>delMulta(\'' + m.id + '\'))">Borrar</button>' : '') + '</div>').join('');
    else gastos += '<div class="small muted" style="margin-bottom:8px">Sin multas registradas.</div>';
    gastos += '<button class="btn sec block" style="margin:8px 0 20px" onclick="multaForm(\'' + c.id + '\')">+ Registrar multa</button>';
    const SI = de('siniestros', 'carId', c.id).filter(x => x.carId === c.id).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const estSinLabel = e => (SINIESTRO_ESTADOS.find(x => x[0] === e) || [0, e])[1];
    const tipoSinLabel = t => (TIPOS_SINIESTRO.find(x => x[0] === t) || [0, t])[1];
    gastos += '<div class="sec-t">Siniestros</div>';
    if (SI.length) gastos += SI.map(s => '<div class="card row tap" onclick="siniestroForm(\'' + c.id + '\',\'' + s.id + '\')"><div class="grow"><div>' + esc(tipoSinLabel(s.tipo)) + ' <span class="small muted">' + fdate(s.fecha) + '</span></div><div class="small muted">' + esc(s.choferId ? driverName(s.choferId) : 'Sin asignar') + (s.costoTaller ? ' · ' + money(s.costoTaller) : '') + '</div></div>' + badge(s.estado === 'cerrado' ? 'mute' : s.estado === 'tramite' ? 'warn' : 'bad', estSinLabel(s.estado)) + (canDelete() ? '<button class="btn danger sm" onclick="event.stopPropagation();confirmDel(this,()=>delSiniestro(\'' + s.id + '\'))">Borrar</button>' : '') + '</div>').join('');
    else gastos += '<div class="small muted" style="margin-bottom:8px">Sin siniestros registrados.</div>';
    gastos += '<button class="btn sec block" style="margin:8px 0 20px" onclick="siniestroForm(\'' + c.id + '\')">+ Registrar siniestro</button>';

    /* ---- Historial ---- */
    hist += seccionPrecioMinimo(c);
    if (c.vendido && c.precioVenta) {
      const r = rentabilidadAuto(c), U = r.enUSD, fila =(l, v) => '<div class="row between small"><span class="muted">' + l + '</span><span>' + v + '</span></div>';
      hist += '<div class="card"><div class="sec-t" style="margin-top:0">Resultado de la venta</div>' +
        fila('Compra, patentamiento y transferencia', r.invertido || U.invertido ? dosMonedas(U.invertido, r.invertido) : FALTA_COSTO) + fila('Ingresos', r.ingresosUSD ? textoMonedas({ ars: r.ingresos, usd: r.ingresosUSD }, money, moneyUSD) : dosMonedas(U.ingresos, r.ingresos)) + (r.recuperos ? fila('Recuperado del chofer', dosMonedas(U.recuperos, r.recuperos)) : '') +
        fila('Gastos', dosMonedas(U.gastos, r.gastos)) + fila('Precio de venta', money(r.precioVenta)) +
        '<div class="row between" style="margin-top:6px"><b>Resultado</b>' + resultadoVentaHtml(r) + '</div>' + revisarHtml(r) + '</div>';
    }
    const LT = lineaDeTiempoAuto(c);
    if (LT.length) {
      hist += '<div class="sec-t" style="margin-top:0">Línea de tiempo</div><div class="card">' +
      LT.map(x => '<div class="row between small" style="padding:3px 0"><span>' + esc(x.texto) + '</span><span class="muted">' + fdate(x.fecha) + '</span></div>').join('') + '</div>';
    }
    const I = de('inspecciones', 'carId', c.id).filter(x => x.carId === c.id).sort((a, b) => b.fecha.localeCompare(a.fecha));
    hist += '<div class="sec-t">Inspecciones de entrega/recepción</div>';
    if (I.length) hist += I.map(x => '<div class="card row"><div class="grow"><div>' + (x.tipo === 'entrega' ? 'Entrega' : 'Recepción') + ' <span class="small muted">' + fdate(x.fecha) + (x.km ? ' · ' + x.km + ' km' : '') + (x.firma ? ' · firmado' : '') + (x.fotos && Object.keys(x.fotos).length ? ' · ' + Object.keys(x.fotos).length + ' fotos' : '') + '</span></div>' + (x.notas ? '<div class="small muted">' + esc(x.notas) + '</div>' : '') +
      (x.fotos && Object.keys(x.fotos).length ? '<button class="btn sec sm" style="margin-top:4px" onclick="compararInspeccion(\'' + x.id + '\')">' + (x.tipo === 'recepcion' ? 'Comparar con la entrega' : 'Ver fotos') + '</button>' : '') + '</div>' + (canDelete() ? '<button class="btn danger sm" onclick="confirmDel(this,()=>delInspeccion(\'' + x.id + '\'))">Borrar</button>' : '') + '</div>').join('');
    else hist += '<div class="small muted" style="margin-bottom:8px">Sin inspecciones registradas.</div>';
    hist += '<button class="btn sec block" style="margin:8px 0 6px" onclick="inspeccionForm(\'' + c.id + '\')">+ Registrar inspección</button>';
    hist += '<button class="btn sec block" style="margin-bottom:20px" onclick="traspasoForm(\'' + c.id + '\')">Traspaso (cambiar chofer con checklist)</button>';
    const H = (c.historialChoferes || []).slice().sort((a, b) => String(b.desde || '').localeCompare(String(a.desde || '')));
    if (H.length || c.choferId) {
      const totalHistorico = isAdmin() ? rentabilidadAuto(c) : null;
      hist += historialChoferesHtml(c) + (totalHistorico != null ? '<div class="small muted" style="margin:-2px 0 10px">Total cobrado en este auto (alquiler, cuotas y anticipos): ' + textoMonedas({ ars: totalHistorico.ingresos, usd: totalHistorico.ingresosUSD }, money, moneyUSD) + '</div>' : '');
      // Un auto que pasó de alquilado a financiado muestra a cada chofer en su moneda.
      if (isAdmin()) {
        const desglose = desgloseCobradoPorChofer(c);
        if (desglose.length > 1) {
          const maxCobrado = Math.max(...desglose.map(x => x.cobrado), 1);
          hist += '<div class="small muted" style="margin:8px 0 4px">Cobrado y rentabilidad por chofer</div>' +
          desglose.map(x => '<div style="margin-bottom:8px"><div class="row between small"><span>' + esc(driverName(x.choferId) || 'Chofer eliminado') + '</span><b>' + textoMonedas({ ars: x.cobrado, usd: x.cobradoUSD }, money, moneyUSD) + '</b></div>' +
          // La barra compara pesos con pesos: quien solo pagó cuotas en dólares no la lleva.
          (x.cobradoUSD && !x.cobrado ? '' : '<div style="background:var(--accent-track);border-radius:3px;height:6px;overflow:hidden;margin:3px 0"><div style="width:' + Math.round(x.cobrado / maxCobrado * 100) + '%;height:100%;background:var(--teal)"></div></div>') +
          '<div class="small muted">Rentabilidad neta: ' + netoHtml({ neto: x.neto, incompleto: INCOMPLETO, enUSD: { neto: x.netoUSD } }) + '</div></div>').join('');
        }
      }
    }
    const HM = montosHistorialVisibles(c.montoHistorial).slice().sort((a, b) => b.fecha.localeCompare(a.fecha));
    if (HM.length) {
      hist += '<div class="sec-t">Historial de monto semanal</div>' + HM.map(x => '<div class="row between small" style="padding:4px 0"><span>' + (c.tipo === 'financiado' ? moneyUSD(x.monto) : money(x.monto)) + '</span><span class="muted">' + fdate(x.fecha) + '</span></div>').join('');
    }
    const HV = (c.vencHistorial || []).slice().sort((a, b) => b.cambiado.localeCompare(a.cambiado));
    if (HV.length) {
      const vencLabel = t => (VENC.find(v => v[0] === t) || [0, t])[1];
      hist += '<div class="sec-t">Historial de fechas de vencimiento</div>' + HV.map(x => '<div class="row between small" style="padding:4px 0"><span>' + esc(vencLabel(x.tipo)) + (x.fechaAnterior ? ': ' + fdate(x.fechaAnterior) + ' → ' + fdate(x.fechaNueva) : ': fecha cargada ' + fdate(x.fechaNueva)) + '</span><span class="muted">' + fdate(x.cambiado) + '</span></div>').join('');
    }
    hist += botonHistorialCambios('cars', c.id, c.patente); // historial de cambios por campo (admin y operador)
  }

  const saveCancelRow = '<div class="row stickysave"><button class="btn grow" onclick="saveCar(this' + (ex ? ",'" + c.id + "'" : ',null') + ')">Guardar</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>';
  // Acciones que cambian el auto: solo se ven al editar. Vender y eliminar van en una zona aparte,
  // plegada y lejos de Guardar, y piden confirmación.
  let accionesRow = '', zonaPeligro = '';
  if (ex && !c.vendido) accionesRow += '<div class="row" style="margin-top:20px"><button class="btn sec grow" onclick="silenciarAlertasAuto(\'' + c.id + '\')">Silenciar alertas 30 días</button></div>';
  if (ex) {
    const vender = c.vendido
      ? '<button class="btn sec block" onclick="confirmDel(this,()=>toggleVendido(\'' + c.id + '\'))">Restaurar de vendidos</button>'
      : '<button class="btn sec block" onclick="venderAutoForm(\'' + c.id + '\')">Marcar como vendido…</button>';
    const eliminar = canDelete() ? '<button class="btn danger block" style="margin-top:8px" onclick="eliminarAutoForm(\'' + c.id + '\')">Eliminar auto…</button>' : '';
    zonaPeligro = modoConsultaActivo() ? '' : '<details class="grupo peligro" style="margin-top:28px"><summary><b>Zona de peligro</b><span class="small muted">' + (c.vendido ? 'restaurar' : 'vender') + (eliminar ? ' o eliminar' : '') + ' este auto</span></summary><div class="grupo-c">' +
      '<div class="small muted" style="margin-bottom:8px">Estas acciones sacan el auto de la flota. Te vamos a pedir que confirmes.</div>' + vender + eliminar + '</div></details>';
  }

  if (ex) {
    h += '<div class="tabs" data-scope="auto">' +
      '<button class="tab on" data-tab="datos" onclick="setTabAuto(\'datos\')">Datos</button>' +
      '<button class="tab" data-tab="contrato" onclick="setTabAuto(\'contrato\')">Contrato</button>' +
      '<button class="tab" data-tab="seguro" onclick="setTabAuto(\'seguro\')">Seguro</button>' +
      '<button class="tab" data-tab="mant" onclick="setTabAuto(\'mant\')">Mantenimiento</button>' +
      '<button class="tab" data-tab="gastos" onclick="setTabAuto(\'gastos\')">Gastos</button>' +
      (canVerFinanzas() ? '<button class="tab" data-tab="plata" onclick="setTabAuto(\'plata\')">Plata</button>' : '') +
      '<button class="tab" data-tab="hist" onclick="setTabAuto(\'hist\')">Historial</button>' +
    '</div>';
    h += tabpanel('datos', true, datos);
    h += tabpanel('contrato', false, contrato);
    h += tabpanel('seguro', false, seguroTab);
    h += tabpanel('mant', false, mant);
    h += tabpanel('gastos', false, gastos);
    if (canVerFinanzas()) h += tabpanel('plata', false, seccionPlata(c));
    h += tabpanel('hist', false, hist);
    h += '<div class="solo-edicion">' + accionesRow + '</div>';
    // La zona de peligro se ve siempre al final (también sin tocar Editar): vender y eliminar piden confirmación igual.
    h += zonaPeligro;
    // Guardar al final y fijo abajo: se ve siempre, en cualquier pestaña y bajando hasta el fondo.
    h += saveCancelRow;
  } else {
    h += datos + seguroTab + contrato + saveCancelRow;
  }
  if (ex) h += '<div class="row stickysave solo-lectura"><button class="btn grow" onclick="editarFichaAuto()">Editar</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>';
  openModal(h); if (ex) anotarFicha('auto', c); onTipo($('#c_tipo'), true);
  if (ex) fichaEnLectura(true); renderFiles('cars', ex ? ex.id : null);
}

// Deuda que el chofer ya traía al arrancar el contrato. Si cambia el chofer o el tipo
// de contrato y no se tocó el campo, no se arrastra la del contrato anterior.
function datosDeudaInicial(ex, con, choferId, tipo) {
  const el = document.getElementById('c_deudaInicial');
  if (!el) return {};
  const n = +String(el.value).replace(/[^\d.,-]/g, '').replace(/\./g, '').replace(',', '.') || 0;
  const cambio = ex && (ex.choferId !== choferId || ex.tipo !== tipo);
  if (!con || (cambio && el.value === el.dataset.orig)) return { deudaInicial: 0, deudaInicialNota: '' };
  return { deudaInicial: Math.max(0, n), deudaInicialNota: n > 0 ? val('c_deudaInicialNota') : '' };
}
export function onTipo(el, init) {
  const t = el.value, con = t === 'alquiler' || t === 'financiado';
  $('#contrato').style.display = con ? '' : 'none';
  $('#finbox').style.display = t === 'financiado' ? '' : 'none';
  if (document.getElementById('frecwrap')) $('#frecwrap').style.display = t === 'financiado' ? '' : 'none';
  if (document.getElementById('depwrap')) $('#depwrap').style.display = t === 'alquiler' ? '' : 'none';
  $('#lblmonto').textContent = t === 'financiado' ? 'Cuota semanal (en dólares)' : 'Alquiler semanal';
  const lblP = document.getElementById('lblpersona'); if (lblP) lblP.textContent = rolDeAuto(t);
  mostrarCasillaComprador('c', t);
  const lblDi = $('#lbldeudaini'); if (lblDi) lblDi.innerHTML = 'Deuda inicial ' + (t === 'financiado' ? '(en dólares)' : '(en pesos)') + ' <small>opcional</small>';
  const lblTotal = $('#lbltotal'); if (lblTotal) lblTotal.textContent = 'Total a pagar en cuotas (en dólares)';
  if (!init && con && el.value !== el.dataset.orig) $('#c_inicio').value = iso(today());
  const m = $('#c_monto');
  if (!init && t === 'alquiler' && !m.value && m.dataset.vs) m.value = m.dataset.vs;
}
export function autoCuota() {
  const m = $('#c_monto'); if (m.dataset.touched) return;
  const t = +val('c_total'), n = +val('c_cuotas');
  if (t && n) m.value = Math.round(t / n);
  onFrecuencia();
}
const numCampo = x => +x || 0;
const txtCampo = x => String(x == null ? '' : x);
// Financiado o alquilado que ya estaba sin chofer: si en este guardado no se tocó
// el estado ni la financiación, se deja como está para poder cargar papeles y vencimientos.
export function conservarContratoSinChofer(ex, ahora) {
  if (!ex || !ahora) return false;
  const tipo = ahora.tipo;
  if (tipo !== 'alquiler' && tipo !== 'financiado') return false;
  if (txtCampo(ahora.choferId) || txtCampo(ex.choferId) || ex.tipo !== tipo) return false;
  if (numCampo(ahora.monto) !== numCampo(ex.monto)) return false;
  if (txtCampo(ahora.inicio) !== txtCampo(ex.inicio)) return false;
  if (numCampo(ahora.deudaInicial) !== numCampo(ex.deudaInicial)) return false;
  if (txtCampo(ahora.deudaInicialNota) !== txtCampo(ex.deudaInicialNota)) return false;
  if (tipo === 'financiado') {
    if (numCampo(ahora.total) !== numCampo(ex.total)) return false;
    if (numCampo(ahora.cuotas) !== numCampo(ex.cuotas)) return false;
    if (numCampo(ahora.anticipo) !== numCampo(ex.anticipo)) return false;
    if ((ahora.frecuencia || 'semanal') !== (ex.frecuencia || 'semanal')) return false;
    if (numCampo(ahora.ajusteFrecuenciaPct) !== numCampo(ex.ajusteFrecuenciaPct)) return false;
    if (numCampo(ahora.costoCompraUSD) !== numCampo(ex.costoCompraUSD)) return false;
  }
  return true;
}
function contratoSinChoferDelFormulario(tipo) {
  const deudaEl = document.getElementById('c_deudaInicial');
  const deudaTxt = deudaEl ? String(deudaEl.value).replace(/[^\d.,-]/g, '').replace(/\./g, '').replace(',', '.') : '';
  return Object.assign({
    tipo,
    choferId: val('c_chofer'),
    monto: numCampo(val('c_monto')),
    inicio: val('c_inicio'),
    total: numCampo(val('c_total')),
    cuotas: numCampo(val('c_cuotas')),
    anticipo: numCampo(val('c_anticipo')),
    deudaInicial: numCampo(deudaTxt),
    deudaInicialNota: document.getElementById('c_deudaInicialNota') ? val('c_deudaInicialNota') : '',
  }, datosFinanciado());
}
let saveCarAvisoArmed = null;
export function saveCar(btn, id) { return unaALaVez('contrato' + (id || ''), () => guardarFichaAuto(btn, id)); }
async function guardarFichaAuto(btn, id) {
  const patente = val('c_patente').toUpperCase();
  if (!patente) { toast('Falta la patente'); return; }
  if (!patenteValida(patente) && avisarUnaVez('pat' + id, 'La patente no tiene el formato de siempre (AB 123 CD o ABC 123).', toast)) return;
  if (S.cars.some(x => x.id !== id && String(x.patente || '').toUpperCase() === patente)) { toast('Ya existe un auto con esa patente'); return; }
  const numFlota = val('c_numflota');
  if (numFlota && S.cars.some(x => x.id !== id && String(x.numeroFlota || '').trim() === numFlota)) { toast('Ya existe un auto con ese número de flota'); return; }
  const poliza = val('c_poliza');
  if (poliza && S.cars.some(x => x.id !== id && String(x.polizaNumero || '').trim() === poliza)) { toast('Ya existe un auto con ese número de póliza'); return; }
  const vin = val('c_vin').trim();
  if (vin && S.cars.some(x => x.id !== id && String(x.vin || '').trim().toUpperCase() === vin.toUpperCase())) { toast('Ya existe un auto con ese VIN/chasis'); return; }
  const ex = de('cars', 'id', id)[0];
  if (faltaMoneda('c_costocompraMoneda', +val('c_costocompra'), ex && ex.costoCompra)) { toast('Elegí si el costo de compra está en pesos o en dólares'); return; }
  if (faltaMoneda('c_gastosPatentamientoMoneda', +val('c_gastosPatentamiento'), ex && ex.gastosPatentamiento)) { toast('Elegí si el patentamiento está en pesos o en dólares'); return; }
  if (Number.isNaN(leerDolar('c_dolarMercado'))) { toast(DOLAR_MAL); return; }
  const transferencia = datosTransferencia(ex);
  if (faltaMoneda('c_costoTransferenciaMoneda', transferencia.costoTransferencia, ex && ex.costoTransferencia)) { toast('Elegí si la transferencia está en pesos o en dólares'); return; }
  const extras = datosCostosExtra(ex);
  if (extras.error) {
    toast(extras.error);
    if (window.setTabAuto) window.setTabAuto('datos');
    const det = extras.campo.closest('details'); if (det) det.open = true;
    extras.campo.focus();
    return;
  }
  let tipo = val('c_tipo'), con = tipo === 'alquiler' || tipo === 'financiado';
  // Alquilado o financiado sin chofer: no se puede cobrar a nadie. En vez de trabar el guardado,
  // avisa una vez y, si se confirma, lo guarda como Disponible con el monto como valor de referencia.
  // Si el auto ya estaba así y este guardado no cambia estado ni financiación (papeles, VTV, notas…),
  // se conserva el contrato para no pisar datos reales al cargar vencimientos.
  let pasoADisponible = false;
  let conservarSinChofer = false;
  if (con && !val('c_chofer')) {
    conservarSinChofer = conservarContratoSinChofer(ex, contratoSinChoferDelFormulario(tipo));
    if (!conservarSinChofer) {
      if (avisarUnaVez('sinchofer' + id, 'Este auto está como ' + (tipo === 'alquiler' ? 'alquilado' : 'financiado') + ' pero no tiene ' + (tipo === 'financiado' ? 'comprador' : 'chofer') + '. Si seguís, queda como Disponible y el monto semanal queda como valor de referencia. Para que siga ' + (tipo === 'alquiler' ? 'alquilado' : 'financiado') + ', elegí ' + (tipo === 'financiado' ? 'el comprador' : 'el chofer') + '.', toast)) return;
      pasoADisponible = true; tipo = 'disponible'; con = false;
    }
  }
  const hoy = iso(today());
  const choferId = con ? val('c_chofer') : '';
  const kuotta = tipo === 'financiado' ? datosKuotta(choferId) : { datos: {} };
  if (kuotta.error) { toast(kuotta.error); return; }
  // Cambiar o sacar el chofer (o pasar su alquiler a financiado) cierra el contrato que tenía.
  const cierra = Boolean(ex && ex.choferId && (choferId !== ex.choferId || (esAlquilerVigente(ex) && tipo !== 'alquiler')));
  const saldoQuePasa = cierra ? avisoSaldoAPasar(ex) : '';
  const malInicio = cierra && choferId && choferId !== ex.choferId ? errorInicioNuevo(ex, val('c_inicio'), hoy) : '';
  if (malInicio) { toast(malInicio, 'error'); return; }
  // Pasar a Disponible o En taller un auto con chofer libera al chofer y cierra su contrato: se confirma una vez.
  if (cierra && !con && !pasoADisponible && avisarUnaVez('liberar' + id, 'Al pasar el auto a ' + (TIPOS[tipo] || tipo) + ' se libera a ' + driverName(ex.choferId) + ' y se cierra su contrato (queda en el historial).' + (saldoQuePasa ? ' ' + saldoQuePasa : ''), toast)) return;
  const avisos = [];
  if (saldoQuePasa && (con || pasoADisponible)) avisos.push('se cierra el contrato de ' + saldoQuePasa.replace(/\.$/, ''));
  if (con && val('c_inicio') && val('c_inicio') > hoy) avisos.push('el inicio del contrato es una fecha futura');
  VENC.forEach(v => {
    const nv = val('v_' + v[0]);
    const prev = ex ? (ex[v[0]] || '') : '';
    if (nv && nv !== prev && nv < hoy) avisos.push(v[1] + ' ya está vencido');
  });
  const nuevoSeguro = +val('c_seguroMensual') || 0, nuevaPatente = +val('c_patenteMensual') || 0;
  if (isAdmin()) {
    avisos.push(...avisosMontoMensual(id, nuevoSeguro, nuevaPatente));
  }
  // Km: si baja o el salto es imposible, se avisa; si se confirma, queda como corrección (no cuenta como km recorridos).
  const motivoKm = ex ? motivoKmRaro(ultimaLecturaKm(ex), +val('c_km') || 0, hoy) : '';
  if (motivoKm) avisos.push(motivoKm + '. Si estás corrigiendo un km mal cargado, se guarda como corrección y no cuenta como km recorridos');
  if (avisos.length && saveCarAvisoArmed !== btn) {
    saveCarAvisoArmed = btn;
    toast('Atención: ' + avisos.join('; ') + '. Tocá "Guardar" de nuevo para confirmar.', 'error');
    return;
  }
  saveCarAvisoArmed = null;
  const kmNuevo = +val('c_km') || 0;
  const kmViejo = ex ? (+ex.km || 0) : null;
  const kmHistorial = (ex && ex.kmHistorial) || [];
  let gastoFijoHistorial = (ex && ex.gastoFijoHistorial) || [];
  if (ex && +ex.seguroMensual !== nuevoSeguro) gastoFijoHistorial = gastoFijoHistorial.concat([{ fecha: hoy, campo: 'seguro', anterior: +ex.seguroMensual || 0, nuevo: nuevoSeguro }]);
  if (ex && +ex.patenteMensual !== nuevaPatente) gastoFijoHistorial = gastoFijoHistorial.concat([{ fecha: hoy, campo: 'patente', anterior: +ex.patenteMensual || 0, nuevo: nuevaPatente }]);
  // Se parte del registro guardado para no perder lo que no está en el formulario
  // (historial de contratos, socios, reemplazos, etc.).
  const o = Object.assign({}, ex || {}, {
    id: id || uid(), patente, marca: marcaCorregida(val('c_marca')) || textoLimpio(val('c_marca')), modelo: textoLimpio(val('c_modelo')), anio: val('c_anio'), tipo,
    choferId, monto: con ? (+val('c_monto') || 0) : 0, inicio: con ? val('c_inicio') : '',
    total: tipo === 'financiado' ? (+val('c_total') || 0) : 0, cuotas: tipo === 'financiado' ? (+val('c_cuotas') || 0) : 0,
    anticipo: tipo === 'financiado' ? (+val('c_anticipo') || 0) : 0, notas: val('c_notas'),
    ...datosDeudaInicial(ex, con, choferId, tipo),
    ...(tipo === 'financiado' ? datosFinanciado() : { frecuencia: '' }), ...kuotta.datos,
    ...datosOrigenCompra(), ...transferencia, ...extras.datos,
    tituloTransferido: document.getElementById('c_tituloTransferido') ? document.getElementById('c_tituloTransferido').checked : ((ex && ex.tituloTransferido) || false),
    tituloTransferidoFecha: document.getElementById('c_tituloTransferidoFecha') ? val('c_tituloTransferidoFecha') : ((ex && ex.tituloTransferidoFecha) || ''),
    numeroFlota: val('c_numflota'), combustible: val('c_combustible'), km: val('c_km'), costoCompra: +val('c_costocompra') || 0,
    ...datoMoneda('c_costocompraMoneda', 'costoCompraMoneda', +val('c_costocompra'), ex), ...datoMoneda('c_gastosPatentamientoMoneda', 'gastosPatentamientoMoneda', +val('c_gastosPatentamiento'), ex),
    valorMercado: +val('c_valormercado') || 0,
    polizaNumero: val('c_poliza'), aseguradora: val('c_aseguradora') === 'Otro' ? val('c_aseguradoraOtro') : val('c_aseguradora'),
    seguroPaga: document.getElementById('c_seguroPaga') ? val('c_seguroPaga') : seguroPaga(ex), seguroMensual: nuevoSeguro, patenteMensual: nuevaPatente, mantenimientoMensualEstimado: +val('c_mantenimientoMensualEstimado') || 0, gastoFijoHistorial,
    dondeDuerme: val('c_dondeDuerme'), dondeDuermeMaps: val('c_dondeDuermeMaps'),
    gpsTipo: val('c_gpsTipo'), gpsId: val('c_gpsId'), gpsAlerta: document.getElementById('c_gpsAlerta').checked,
    form08: document.getElementById('c_form08').checked,
    color: textoLimpio(val('c_color')), cilindrada: normalizarCilindrada(val('c_cilindrada')), transmision: val('c_transmision'), vin: val('c_vin'), numeroMotor: val('c_numeroMotor'),
    tags: val('c_tags').split(',').map(s => s.trim()).filter(Boolean),
    gncInstaladoEmpresa: document.getElementById('c_gncInstaladoEmpresa').checked,
    gncInstalador: val('c_gncInstalador'), gncFechaInstalacion: val('c_gncFechaInstalacion'),
    coberturaSeguro: val('c_coberturaSeguro'), franquiciaSeguro: +val('c_franquiciaSeguro') || 0,
    fechaCompra: val('c_fechaCompra'), dondeCompro: val('c_dondeCompro'),
    gastosPatentamiento: +val('c_gastosPatentamiento') || 0, titularRegistral: val('c_titularRegistral'),
    llaveDuplicada: document.getElementById('c_llaveDuplicada').checked, copiasLlave: +val('c_copiasLlave') || 0, llavesUbicacion: val('c_llavesUbicacion'),
    ultimaInspeccionGeneral: val('c_ultimaInspeccionGeneral'), ultimoLavado: val('c_ultimoLavado'),
    cumplimientoNormativo: Object.fromEntries(CUMPLIMIENTO_NORMATIVO_ITEMS.map(x => [x[0], document.getElementById('cn_' + x[0]).checked])),
    elementosSeguridad: Object.fromEntries(ELEMENTOS_SEGURIDAD.map(x => [x[0], document.getElementById('es_' + x[0]).checked])),
    bateria12vFecha: val('c_bateria12vFecha'),
    neumaticosMarca: val('c_neumaticosMarca'), rodadoPulgadas: val('c_rodadoPulgadas'),
    soloAlquiler: document.getElementById('c_soloAlquiler').checked,
    enPreparacion: document.getElementById('c_enPreparacion').checked,
    reservado: document.getElementById('c_reservado').checked, reservadoPara: val('c_reservadoPara'),
    aReemplazar: document.getElementById('c_aReemplazar').checked, motivoReemplazo: val('c_motivoReemplazo'), fechaRenovacionPlan: val('c_fechaRenovacionPlan'),
    neumaticos: {
      di: { fecha: val('nm_di_fecha'), profundidad: +String(val('nm_di_prof')).replace(',', '.') || 0 },
      dd: { fecha: val('nm_dd_fecha'), profundidad: +String(val('nm_dd_prof')).replace(',', '.') || 0 },
      ti: { fecha: val('nm_ti_fecha'), profundidad: +String(val('nm_ti_prof')).replace(',', '.') || 0 },
      td: { fecha: val('nm_td_fecha'), profundidad: +String(val('nm_td_prof')).replace(',', '.') || 0 },
    },
    accesorios: (ex || {}).accesorios || [],
    disponibleDesde: tipo === 'disponible' ? ((ex && ex.tipo === 'disponible' && ex.disponibleDesde) || iso(today())) : '',
    vendido: (ex || {}).vendido || false,
    favorito: (ex || {}).favorito || false,
    files: (ex || {}).files || [],
    ajustesDeuda: (ex || {}).ajustesDeuda || [],
    historialChoferes: actualizarHistorialChoferes(ex, choferId, { desde: con ? val('c_inicio') : '' }),
    historialTaller: actualizarHistorialTaller(ex, tipo),
    mantenimientoPlan: (ex && ex.mantenimientoPlan) || planMantenimientoDefault(kmNuevo, iso(today())),
    kmHistorial: (kmNuevo && kmNuevo !== kmViejo) ? kmHistorial.concat([Object.assign({ fecha: iso(today()), km: kmNuevo }, motivoKm ? { correccion: true } : {})]) : kmHistorial,
    montoHistorial: actualizarHistorialMonto(ex, con ? (+val('c_monto') || 0) : 0),
    valorSemanal: tipo === 'alquiler' ? (+val('c_monto') || 0) : pasoADisponible ? (+val('c_monto') || (ex && ex.valorSemanal) || (ex && +ex.monto) || 0) : ((ex && ex.valorSemanal) || (ex && ex.tipo === 'alquiler' ? +ex.monto || 0 : 0)),
  });
  // Tarifa por tramos: si el contrato ya tiene cambios de tarifa, el monto editado rige desde hoy.
  // Si se corrigió el inicio del mismo contrato, los cambios de tarifa se llevan al inicio nuevo (no se pierden).
  const mismoContrato = ex && ex.choferId && ex.choferId === o.choferId && ex.tipo === 'alquiler' && o.tipo === 'alquiler' && o.inicio && ex.inicio !== o.inicio;
  const anclado = mismoContrato ? reanclarTarifas(ex, o.inicio) : {};
  Object.assign(o, anclado);
  Object.assign(o, camposPorMontoEditado(anclado.tarifas ? Object.assign({}, ex, anclado, { inicio: o.inicio }) : ex, o, iso(today())));
  // Un contrato nuevo no hereda ajustes, corte de deuda ni tarifas del anterior (la deuda inicial es la que se cargó acá).
  const { deudaInicial: _d, deudaInicialNota: _n, ...sinLoAnterior } = sinContratoAnterior();
  if (ex && choferId && !ex.choferId) Object.assign(o, sinLoAnterior);
  const conDeposito = () => { if (tipo === 'alquiler' && choferId && document.getElementById('c_depositoAcordado')) Object.assign(o, aplicarDepositoAcordadoActivo(o, depositoAcordado, uid())); };
  const depositoAcordado = +val('c_depositoAcordado') || 0;
  if (!cierra) conDeposito();
  // Si se cierra un contrato, el auto que se guarda parte del historial ya cerrado y sin nada del chofer que se va.
  const idTramo = uid();
  const armar = limpio => {
    Object.assign(o, sinLoAnterior, { historialChoferes: choferId ? abrirTramo(limpio, { id: idTramo, choferId, desde: o.inicio }) : limpio.historialChoferes });
    ['tipoPrevioTaller', 'esReemplazoTemporalDe', 'reemplazoTemporalActivo', 'reemplazoTemporalCarId', 'reemplazoTemporalChoferId', 'reemplazoTemporalDesde'].forEach(k => { if (k in limpio) o[k] = limpio[k]; });
    conDeposito();
    return o;
  };
  VENC.forEach(v => { o[v[0]] = val('v_' + v[0]); });
  o.vencHistorial = actualizarHistorialVenc(ex, o);
  completarAuto(ex, o);
  if (con && !conservarSinChofer) {
    if (!o.choferId) { toast('Elegí el chofer (cargalo primero en Choferes)'); return; }
    if (!o.monto || !o.inicio) { toast('Completá el monto semanal y la fecha de inicio'); return; }
    const bajoAlq = avisoAlquilerBajo(tipo, o.monto); if (bajoAlq) { toast(bajoAlq); return; }
    if (tipo === 'financiado' && !o.cuotas) { toast('Completá la cantidad de cuotas'); return; }
  }
  let cerrado = null;
  if (cierra) { cerrado = await cerrarYGuardar(ex, { inicioNuevo: o.inicio, armar }); if (!cerrado) return; }
  else if (!(await save('cars', o))) return;
  const listo = 'Auto guardado' + (textoSaldoPasado(cerrado) ? '.' + textoSaldoPasado(cerrado) : '');
  if (o.seguroPaga === 'recupera' && seguroPaga(ex) !== 'recupera') await pasarSeguroDelMesAlChofer(o);
  if (o.gpsAlerta && !(ex && ex.gpsAlerta)) await marcarEnTaller(o.id);
  await adjuntarTituloPendiente(o);
  if (con && o.choferId) await aplicarCasillaComprador('c', o.choferId, o.tipo);
  // Chofer nuevo en el contrato: ofrecer el mensaje de bienvenida.
  if (con && o.choferId && (!ex || ex.choferId !== o.choferId)) { toast(listo); bienvenidaForm(o.id); return; }
  closeModal(); toast(listo);
}