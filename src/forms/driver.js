import { telWa } from '../telefono.js';
import { $, esc, val, uid, money, moneyUSD, fdate, iso, today } from '../utils.js';
import { S } from '../state.js';
import { DOCS, RATINGS, MULTA_ESTADOS, ETAPAS_PROSPECTO, ONBOARDING_ITEMS, CANALES_PROSPECTO, METODOS_PAGO, COMUNICACION_TIPOS } from '../constants.js';
import { estadoPlan, seguroPendiente, seguroPendienteDesde, plate, driverDebt, deudaPorTipo, textoDesglose, otrasDeudasDetalle, carHistoryForDriver, driverScore, multasDeChofer, estadoMultaCls, badge, saldoDeposito, desgloseDepositoChofer, gruposDuplicadosLedger, depositosDeChofer, saldoSemanaAdelantada, semanaAdelantadaDeChofer, semanaAdelantadaDisponible, sugerirAptoFinanciar, driverEnRiesgo, driverCalificaBono, puntosLicencia, metodoPreferidoChofer, estadoGeneralChofer, promedioIngresos3MesesChofer, encuestasDeChofer, promedioNpsChofer, desafiosCumplidos, vs } from '../calc.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save, remove } from '../data.js';
import { renderFiles, purgeFiles } from '../files.js';
import { hydrateThumbs } from '../storage.js';
import { canDelete, canVerFinanzas } from '../roles.js';
import { seccionAdelantos } from './adelanto.js';
import { valorSemanalRow, actualizarHistorialChoferes } from './car.js';
import { movimientosDeSalida } from '../depositos-contrato.js';
import { aFavorDeposito, textoSaldoDeposito, nombreMovimientoDeposito } from '../../supabase/functions/_shared/depositos.js';
import { settings, featureOculta } from '../settings.js';
import { de } from '../memo.js';
import { grupo } from './grupos.js';
import { seccionCambiosDatos } from './portal-pedidos.js';
import { seccionReclamos, MOTIVOS_CONTACTO, motivoContacto, ultimoContacto, rachaSinAtraso, textoRacha, fechaIngreso } from './choferes-extra.js';
import { seccionPedidosChofer } from './pedidos-chofer.js';
import { estadoPortalVisto } from './mensajes.js';
import { seccionManejoChofer } from './gps.js';
import { fichaCompletaCard, camposChofer } from './ficha-completa.js';
import { campoReferidoPor } from './referidos.js';
import { normalizarTelAR, dniValido, cuitValido, mismoTel, mismoDni, avisarUnaVez } from '../validar.js';
import { urlPortal, linkVencido, nuevoToken } from './portal-ajustes.js';
import { membrete, pies, proximoNumero } from '../membrete.js';
import { anotarFicha } from '../rutas.js';
import { esComprador } from '../personas.js';
import { autosQueTuvoHtml } from './asignaciones-ui.js';
import { depositosPorContratoHtml } from './depositos-contrato-ui.js';
import { selectorTipoPersona } from './personas-ui.js';
import { botonHistorialCambios } from './historial-cambios-ui.js';

function telRow(t) {
  t = t || {};
  return '<div class="two d-tel"><input class="d-tel-etq" placeholder="Etiqueta (familiar, taller...)" value="' + esc(t.etiqueta) + '">' +
  '<div class="row"><input class="d-tel-num grow" type="tel" placeholder="Teléfono" value="' + esc(t.tel) + '"><button class="btn danger sm" onclick="this.closest(\'.d-tel\').remove()">✕</button></div></div>';
}
export function addTelRow() { $('#d_tels').insertAdjacentHTML('beforeend', telRow()); }
export function onFotoPerfil(input) {
  const f = input.files && input.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    const data = document.getElementById('d_fotoPerfilData'); if (data) data.value = reader.result;
    const img = document.getElementById('d_fotoPreview'); if (img) { img.src = reader.result; img.style.display = ''; }
  };
  reader.readAsDataURL(f);
}

export function setTabChofer(t) {
  document.querySelectorAll('.tabpanel[data-scope="chofer"]').forEach(el => { el.style.display = el.dataset.tab === t ? '' : 'none'; });
  document.querySelectorAll('.tabs[data-scope="chofer"] .tab').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); });
}
function tabpanelChofer(tab, visible, content) {
  return '<div class="tabpanel" data-scope="chofer" data-tab="' + tab + '"' + (visible ? '' : ' style="display:none"') + '>' + content + '</div>';
}

export function driverForm(id) {
  const ex = de('drivers', 'id', id)[0];
  const d = ex || { docs: {} };
  let h = '<h3' + (ex ? ' data-ayuda="Chofer"' : '') + '>' + (ex ? esc(d.nombre) + (esComprador(d) ? ' <span class="badge b-info">Comprador</span>' : '') : 'Nueva persona') + '</h3>';
  if (ex) h += seccionCambiosDatos(d);
  if (ex && d.inactivo) h += '<div class="card" style="margin-bottom:10px"><span class="badge b-mute">Inactivo</span></div>';
  if (ex && d.prospecto) h += '<div class="card row between" style="margin-bottom:10px"><span class="badge b-info">Prospecto · ' + esc((ETAPAS_PROSPECTO.find(x => x[0] === d.etapaProspecto) || [0, 'Contacto inicial'])[1]) + '</span><button class="btn sm" onclick="aprobarProspecto(\'' + d.id + '\')">Aprobar y dar de alta</button></div>';
  if (ex) h += '<div class="card" style="margin-bottom:10px">' + selectorTipoPersona(d) + '</div>';
  if (ex && !d.inactivo && !d.prospecto) {
    const estGen = estadoGeneralChofer(d);
    const estLabel = { ok: 'Todo al día', soft: 'Todo al día', warn: 'Algo pendiente', bad: 'Requiere atención' }[estGen];
    h += '<div class="card" style="margin-bottom:10px">' + badge(estGen, estLabel) + '</div>';
  }
  if (ex && !d.inactivo && !d.prospecto) h += fichaCompletaCard(camposChofer(d));
  if (ex) h += seccionPedidosChofer(d);
  if (ex && !d.prospecto) {
    const uc = ultimoContacto(d);
    if (uc) h += '<div class="small muted" style="margin:-4px 0 10px">Último contacto: ' + fdate(uc.fecha) + ' · ' + esc((COMUNICACION_TIPOS.find(x => x[0] === uc.tipo) || [0, uc.tipo])[1]) + (uc.motivo ? ' por ' + esc(motivoContacto(uc.motivo).toLowerCase()) : '') + '</div>';
    const autoAsignado = S.cars.find(c => c.choferId === d.id && !c.vendido);
    // Si fue chofer y después comprador (o al revés), su historial sigue en la misma ficha.
    h += '<div class="card" style="margin-bottom:10px">' + (autoAsignado ?
      '<div class="row between"><div><div class="small muted">Auto asignado</div><b>' + esc(autoAsignado.patente) + '</b></div>' +
      '<div class="row"><button class="btn sec sm" onclick="bienvenidaForm(\'' + autoAsignado.id + '\',\'chofer\')">Bienvenida</button><button class="btn sec sm" onclick="carForm(\'' + autoAsignado.id + '\')">Ver</button><button class="btn sec sm" onclick="asignarAutoForm(\'' + d.id + '\')">Cambiar</button>' +
      (autoAsignado.tipo === 'alquiler' ? '<button class="btn danger sm" onclick="confirmDel(this,()=>quitarAutoDeChofer(\'' + d.id + '\',\'' + autoAsignado.id + '\'))">Quitar</button>' : '') + '</div></div>' +
      valorSemanalRow(autoAsignado, d.id)
      : '<div class="row between"><span class="muted">Sin auto asignado</span><button class="btn sm" onclick="asignarAutoForm(\'' + d.id + '\')">Asignar auto</button></div>') +
    '</div>';
  }
  if (ex) {
    const portalUrl = urlPortal(d);
    h += '<div class="card" style="margin-bottom:10px"><div class="small muted" style="margin-bottom:6px">Portal del chofer <small>link de solo lectura, sin login</small></div>' +
    (d.portalDesactivado ? '<div class="row between" style="margin-bottom:8px"><span class="small" style="color:var(--bad)">Acceso desactivado</span><button class="btn sec sm" onclick="togglePortalDesactivado(\'' + d.id + '\')">Reactivar</button></div>' : '') +
    (portalUrl && linkVencido(d) ? '<div class="small" style="color:var(--warn);margin-bottom:6px">Este link venció: tocá Regenerar y mandale el nuevo.</div>' : '') +
    (portalUrl ? '<input readonly value="' + esc(portalUrl) + '" onclick="this.select()" style="margin-bottom:8px">' +
      '<div class="row"><button class="btn sec sm" onclick="copiarLinkPortal(\'' + esc(portalUrl) + '\')">Copiar</button>' +
      '<a class="btn sec sm" target="_blank" href="https://wa.me/' + telWa(d.tel) + '?text=' + encodeURIComponent('Hola ' + (d.nombre || '').split(' ')[0] + ', acá podés ver tu estado de cuenta: ' + portalUrl) + '" onclick="marcarLinkEnviado(\'' + d.id + '\')">WhatsApp</a>' +
      '<button class="btn sec sm" onclick="regenerarLinkPortal(\'' + d.id + '\')">Regenerar</button></div>' +
      estadoPortalVisto(d) +
      (!d.portalDesactivado ? '<button class="btn sec sm block" style="margin-top:6px" onclick="togglePortalDesactivado(\'' + d.id + '\')">Desactivar acceso temporalmente</button>' : '')
      : '<button class="btn sec block" onclick="regenerarLinkPortal(\'' + d.id + '\')">Generar link del portal</button>') +
    '</div>';
  }

  /* ---- Datos ---- */
  let datos = '';
  datos += '<div class="row" style="align-items:center;gap:12px;margin-bottom:10px">' +
  '<img id="d_fotoPreview" src="' + esc(d.fotoPerfil || '') + '" alt="" style="width:56px;height:56px;border-radius:50%;object-fit:cover;background:var(--soft);display:' + (d.fotoPerfil ? '' : 'none') + '">' +
  '<label class="btn sec sm filebtn">Foto de perfil<input id="fotoPerfilIn" type="file" accept="image/*" onchange="onFotoPerfil(this)"></label>' +
  '<input type="hidden" id="d_fotoPerfilData" value="' + esc(d.fotoPerfil || '') + '">' +
  '</div>' +
  (ex ? seccionDocsPortal(d) : '') +
  '<label class="f"><span>Nombre y apellido</span><input id="d_nombre" value="' + esc(d.nombre) + '"></label>' +
  '<label class="chk"><input type="checkbox" id="d_prospecto" onchange="document.getElementById(\'etapaBox\').style.display=this.checked?\'\':\'none\'"' + (d.prospecto ? ' checked' : '') + '><span>Es un prospecto (todavía no firmó contrato)</span></label>' +
  '<div id="etapaBox" style="display:' + (d.prospecto ? '' : 'none') + '"><label class="f"><span>Etapa del embudo</span><select id="d_etapaProspecto">' + ETAPAS_PROSPECTO.map(x => '<option value="' + x[0] + '"' + (d.etapaProspecto === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div>' +
  '<div class="two"><label class="f"><span>DNI</span><input id="d_dni" inputmode="numeric" value="' + esc(d.dni) + '"></label>' +
  '<label class="f"><span>Vence la licencia</span><input id="d_lic" type="date" value="' + esc(d.licVenc) + '"></label></div>' +
  '<label class="f"><span>Tipo de licencia</span><input id="d_tipoLicencia" placeholder="ej: B1, profesional..." value="' + esc(d.tipoLicencia) + '"></label>' +
  '<div class="two"><label class="f"><span>CUIT/CUIL <small>para facturarle</small></span><input id="d_cuit" inputmode="numeric" value="' + esc(d.cuit || '') + '"></label>' +
  '<label class="f"><span>Condición ante el IVA</span><select id="d_condIva">' + [['', 'Sin especificar'], ['6', 'Monotributista'], ['5', 'Consumidor final'], ['1', 'Responsable inscripto'], ['4', 'Exento']].map(x => '<option value="' + x[0] + '"' + (String(d.condicionIva || '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div>' +
  '<label class="f"><span>Vence el certificado de antecedentes</span><input id="d_antecedentesVenc" type="date" value="' + esc(d.antecedentesVenc) + '"></label>' +
  '<label class="f"><span>Teléfono <small>con código de país, ej: +5491155551234</small></span><input id="d_tel" type="tel" value="' + esc(d.tel) + '"></label>' +
  '<div class="two"><label class="f"><span>Domicilio</span><input id="d_dom" value="' + esc(d.domicilio) + '"></label>' +
  '<label class="f"><span>Link de Google Maps <small>opcional</small></span><input id="d_domMaps" type="url" value="' + esc(d.domicilioMaps) + '"></label></div>' +
  grupo('chofer', 'adic', 'Datos adicionales', 'opcionales: origen, nacimiento, calificación, referencias, estudios', (campoReferidoPor(d) +
  '<label class="f"><span>Referido por otra persona <small>opcional</small></span><input id="d_referidoPor" value="' + esc(d.referidoPor) + '"></label>' +
  '<label class="f"><span>Canal de origen</span><select id="d_canalOrigen" onchange="document.getElementById(\'canalOrigenOtroBox\').style.display=this.value===\'otro\'?\'\':\'none\'"><option value="">Sin especificar</option>' + CANALES_PROSPECTO.map(x => '<option value="' + x[0] + '"' + (d.canalOrigen === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<div id="canalOrigenOtroBox" style="display:' + (d.canalOrigen === 'otro' ? '' : 'none') + '"><label class="f"><span>¿Cuál?</span><input id="d_canalOrigenOtro" value="' + esc(d.canalOrigenOtro) + '"></label></div>' +
  '<div class="two"><label class="f"><span>Fecha de nacimiento</span><input id="d_nac" type="date" value="' + esc(d.fechaNacimiento) + '"></label>' +
  '<label class="f"><span>Calificación</span><select id="d_rating"><option value="">Sin calificar</option>' + RATINGS.map(x => '<option value="' + x[0] + '"' + (d.rating === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div>' +
  '<label class="f"><span>Trabaja con la empresa desde <small>para el aviso de aniversario</small></span><input id="d_ingreso" type="date" value="' + esc(d.fechaIngreso || (ex ? fechaIngreso(d) : '')) + '"></label>' +
  '<div class="two"><label class="f"><span>Nacionalidad</span><input id="d_nacionalidad" value="' + esc(d.nacionalidad) + '"></label>' +
  '<label class="f"><span>Estado civil / familia</span><input id="d_estadoCivil" value="' + esc(d.estadoCivil) + '"></label></div>' +
  '<div class="two"><label class="f"><span>Referencia personal <small>nombre</small></span><input id="d_refNombre" value="' + esc(d.referenciaNombre) + '"></label>' +
  '<label class="f"><span>Referencia personal <small>teléfono</small></span><input id="d_refTel" type="tel" value="' + esc(d.referenciaTel) + '"></label></div>' +
  '<div class="two"><label class="f"><span>Nivel de estudios</span><input id="d_estudios" value="' + esc(d.nivelEstudios) + '"></label>' +
  '<label class="f"><span>Otros ingresos</span><input id="d_otrosIngresos" value="' + esc(d.otrosIngresos) + '"></label></div>' +
  '<div class="two"><label class="f"><span>Ocupación anterior</span><input id="d_ocupacion" value="' + esc(d.ocupacionAnterior) + '"></label>' +
  '<label class="f"><span>Experiencia previa como chofer</span><input id="d_experiencia" value="' + esc(d.experienciaChofer) + '"></label></div>')) +
  grupo('chofer', 'emerg', 'Contacto de emergencia y otros teléfonos', (d.contactoEmergencia || {}).nombre ? esc(d.contactoEmergencia.nombre) : 'sin cargar', ('<div class="sec-t">Contacto de emergencia</div><div class="two"><label class="f"><span>Nombre</span><input id="d_emerg_nombre" value="' + esc((d.contactoEmergencia || {}).nombre) + '"></label>' +
  '<label class="f"><span>Teléfono</span><input id="d_emerg_tel" type="tel" value="' + esc((d.contactoEmergencia || {}).tel) + '"></label></div>' +
  '<div class="sec-t">Teléfonos adicionales</div><div id="d_tels">' + (d.otrosTelefonos || []).map(telRow).join('') + '</div>' +
  '<button class="btn sec sm" style="margin-bottom:14px" onclick="addTelRow()">+ Agregar teléfono</button>')) +
  grupo('chofer', 'papeles', 'Papeles y onboarding', 'papeles ' + DOCS.filter(x => d.docs && d.docs[x[0]]).length + '/' + DOCS.length + ' · onboarding ' + ONBOARDING_ITEMS.filter(x => d.onboarding && d.onboarding[x[0]]).length + '/' + ONBOARDING_ITEMS.length, ('<div class="sec-t">Documentación entregada</div>' + DOCS.map(x => '<label class="chk"><input type="checkbox" id="dc_' + x[0] + '"' + (d.docs && d.docs[x[0]] ? ' checked' : '') + '><span>' + x[1] + '</span></label>').join('') +
  '<div class="sec-t">Checklist de onboarding</div>' + ONBOARDING_ITEMS.map(x => '<label class="chk"><input type="checkbox" id="ob_' + x[0] + '"' + (d.onboarding && d.onboarding[x[0]] ? ' checked' : '') + '><span>' + x[1] + '</span></label>').join('')), !ex) +
  '<div class="sec-t">Archivos</div><div id="files"></div><div id="fstatus" class="small" style="margin:-4px 0 12px;overflow-wrap:anywhere"></div>' +
  '<label class="f" style="margin-top:14px"><span>Notas</span><textarea id="d_notas">' + esc(d.notas) + '</textarea></label>';

  /* ---- Financiación ---- */
  let financiacion = '';
  if (ex) financiacion += seccionComprobantesPortal(d);
  if (ex) {
    const cars = de('cars', 'choferId', d.id).filter(c => c.choferId === d.id); const debt = driverDebt(d.id); const score = driverScore(d.id);
    const mon = cars.some(c => c.registrarPagosEnApp && c.tipo === 'financiado') ? moneyUSD : money;
    financiacion += '<div class="card"><div class="row between"><span class="muted">Autos</span><span>' + (cars.length ? cars.map(c => plate(c.patente)).join(' ') : 'Ninguno') + '</span></div>' +
    '<div class="row between"><span class="muted">Deuda</span><b style="color:' + (debt > 0 ? 'var(--bad)' : 'var(--ok)') + '">' + mon(debt) + '</b></div>' +
    (debt > 0 ? '<div class="small muted" style="text-align:right;margin:-2px 0 4px">' + esc(textoDesglose(deudaPorTipo(d.id))) + '</div>' : '') +
    // Saldos separados del alquiler: cuotas / otras deudas (con lo que falta de cuotas futuras) y multas.
    (() => {
      const R = otrasDeudasDetalle(d.id).filter(r => r.saldo > 0); if (!R.length) return '';
      const hoy = R.reduce((a, r) => a + r.debeHoy, 0), total = R.reduce((a, r) => a + r.saldo, 0);
      return '<div class="row between small"><span class="muted">Cuotas / otras deudas</span><span>' + (hoy ? '<b style="color:var(--bad)">' + money(hoy) + '</b> vencido · ' : '') + 'saldo total ' + money(total) + '</span></div>';
    })() +
    (() => {
      const pend = seguroPendiente(d.id), auto = cars.find(c => c.seguroPaga === 'recupera');
      if (!pend && !auto) return '';
      const desde = seguroPendienteDesde(d.id);
      return '<div class="row between"><span class="muted">Seguro a pagar</span><b style="color:' + (pend > 0 ? 'var(--bad)' : 'var(--ok)') + '">' + money(pend) + '</b></div>' +
        (desde ? '<div class="small muted" style="margin:-2px 0 4px">Sin pagar desde el ' + fdate(desde) + '</div>' : '') +
        (pend > 0 && auto ? '<button class="btn sec sm block" style="margin:4px 0 6px" onclick="payFormSeguro(\'' + auto.id + '\')">Registrar pago de seguro</button>' : '');
    })() +
    (score != null ? '<div class="row between"><span class="muted">Puntualidad</span><b>' + score + '%</b></div>' : '') +
    (() => { const rc = rachaSinAtraso(d.id); return rc == null ? '' : '<div class="row between"><span class="muted">Racha</span><b style="color:' + (rc ? 'var(--ok)' : 'var(--muted)') + '">' + (rc ? '🔥 ' : '') + esc(textoRacha(rc)) + '</b></div>'; })() +
    (() => { const pr = promedioIngresos3MesesChofer(d.id); return (pr.promedio || pr.promedioUSD) ? '<div class="row between"><span class="muted">Promedio mensual (3 meses)</span><b>' + (pr.promedio ? money(pr.promedio) : '') + (pr.promedioUSD ? (pr.promedio ? ' + ' : '') + moneyUSD(pr.promedioUSD) : '') + '</b></div>' : ''; })() +
    (!d.prospecto && driverEnRiesgo(d.id) ? '<div class="row between"><span class="muted">Riesgo</span>' + badge('bad', 'En riesgo por atrasos') + '</div>' : '') +
    (!d.prospecto && driverCalificaBono(d.id) ? '<div class="row between"><span class="muted">Bono</span>' + badge('ok', 'Califica por puntualidad') + '</div>' : '') +
    (!d.prospecto && !featureOculta('desafios') ? desafiosCumplidos(d.id).map(x => '<div class="row between"><span class="muted">' + esc(x.titulo) + '</span>' + badge('ok', '★ Cumplido') + '</div>').join('') : '') +
    (() => { const m = metodoPreferidoChofer(d.id); return m ? '<div class="row between small"><span class="muted">Método de pago habitual</span><span>' + esc((METODOS_PAGO.find(x => x[0] === m) || [0, m])[1]) + '</span></div>' : ''; })() + '</div>';
  }
  financiacion += (ex ? (() => { const s = sugerirAptoFinanciar(d.id); return '<div class="small muted" style="margin-bottom:8px">Sugerido según puntualidad, antigüedad y sanciones: <b style="color:' + (s.cumple ? 'var(--ok)' : 'var(--muted)') + '">' + (s.cumple ? 'Calificaría' : 'Todavía no calificaría') + '</b></div>'; })() : '') +
  '<label class="chk"><input type="checkbox" id="d_apto"' + (d.aptoFinanciar ? ' checked' : '') + '><span>Apto para financiar un auto (decisión final)</span></label>' +
  '<div class="two"><label class="f"><span>Objetivo del depósito de garantía</span><input id="d_depositoObjetivo" inputmode="decimal" value="' + esc(d.depositoObjetivo || '') + '"></label>' +
  '<label class="f"><span>Fecha objetivo <small>opcional</small></span><input id="d_depositoFechaObjetivo" type="date" value="' + esc(d.depositoFechaObjetivo) + '"></label></div>' +
  '<div class="sec-t">Garante / aval</div>' +
  '<div class="two"><label class="f"><span>Nombre</span><input id="d_garanteNombre" value="' + esc(d.garanteNombre) + '"></label>' +
  '<label class="f"><span>Teléfono</span><input id="d_garanteTel" type="tel" value="' + esc(d.garanteTel) + '"></label></div>';
  if (ex) {
    const DEP = depositosDeChofer(d.id);
    const saldoDep = saldoDeposito(d.id);
    const SEM = semanaAdelantadaDeChofer(d.id);
    const saldoSem = saldoSemanaAdelantada(d.id);
    const aFavorDep = aFavorDeposito(saldoDep);
    if (aFavorDep || saldoSem) {
      financiacion += '<div class="card row between" style="margin-bottom:4px"><span class="muted">Depósito + semana adelantada</span><b>' + money(aFavorDep + saldoSem) + '</b></div>';
    }
    const medioLabel = m => m === 'cuenta' ? 'en cuenta' : m === 'transferencia' ? 'transferencia' : m === 'efectivo' ? 'efectivo' : '';
    const objVs = d.depositoFechaObjetivo && saldoDep < (+d.depositoObjetivo || 0) ? vs(d.depositoFechaObjetivo) : null;
    financiacion += '<div class="sec-t row between">Depósito de garantía<span class="small muted"' + (saldoDep < 0 ? ' style="color:var(--warn)"' : '') + '>' + textoSaldoDeposito(desgloseDepositoChofer(d.id), money) + (d.depositoObjetivo ? (saldoDep < 0 ? ' · objetivo ' : ' de ') + money(d.depositoObjetivo) : '') + '</span></div>' +
    (objVs ? '<div class="small muted" style="margin-bottom:6px">Objetivo para ' + fdate(d.depositoFechaObjetivo) + ' · ' + objVs.t + '</div>' : '');
    if (DEP.length) financiacion += DEP.map(x => '<div class="card row"><div class="grow"><div>' + (x.monto >= 0 ? '+' + money(x.monto) : '-' + money(-x.monto)) + ' <span class="small muted">' + fdate(x.fecha) + (medioLabel(x.medio) ? ' · ' + medioLabel(x.medio) : '') + '</span></div><div class="small muted">' + [nombreMovimientoDeposito(x), esc(x.nota)].filter(Boolean).join(' · ') + '</div></div>' + (canDelete() ? '<button class="btn danger sm" onclick="confirmDel(this,()=>delDeposito(\'' + x.id + '\'))">Borrar</button>' : '') + '</div>').join('');
    if (canDelete() && gruposDuplicadosLedger(d.id, 'garantia').length) financiacion += '<div class="card row between small" style="background:#fff8c4;border-color:#e8d47a;margin-bottom:8px"><span>Hay movimientos que parecen duplicados</span><button class="btn sec sm" onclick="fusionarDuplicadosLedger(\'' + d.id + '\',\'garantia\')">Fusionar</button></div>';
    financiacion += depositosPorContratoHtml(d.id);
    financiacion += '<button class="btn sec block" style="margin:8px 0 20px" onclick="depositoForm(\'' + d.id + '\')">+ Registrar movimiento de depósito</button>';
    financiacion += '<div class="sec-t row between">Semana adelantada<span class="small muted">' + money(saldoSem) + '</span></div>' +
    '<div class="small muted" style="margin-bottom:8px">Plata pagada de más que se descuenta sola de las próximas semanas de deuda.</div>';
    if (SEM.length) financiacion += SEM.map(x => '<div class="card row"><div class="grow"><div>' + (x.monto >= 0 ? '+' + money(x.monto) : '-' + money(-x.monto)) + ' <span class="small muted">' + fdate(x.fecha) + (medioLabel(x.medio) ? ' · ' + medioLabel(x.medio) : '') + '</span></div>' + (x.nota ? '<div class="small muted">' + esc(x.nota) + '</div>' : '') + '</div>' + (canDelete() ? '<button class="btn danger sm" onclick="confirmarBorrarSemanaAdelantada(\'' + x.id + '\')">Borrar</button>' : '') + '</div>').join('');
    if (canDelete() && gruposDuplicadosLedger(d.id, 'semana_adelantada').length) financiacion += '<div class="card row between small" style="background:#fff8c4;border-color:#e8d47a;margin-bottom:8px"><span>Hay movimientos que parecen duplicados</span><button class="btn sec sm" onclick="fusionarDuplicadosLedger(\'' + d.id + '\',\'semana_adelantada\')">Fusionar</button></div>';
    financiacion += '<button class="btn sec block" style="margin:8px 0 20px" onclick="semanaAdelantadaForm(\'' + d.id + '\')">+ Registrar semana adelantada</button>';
    financiacion += '<button class="btn block" style="margin-bottom:8px" onclick="cuentaCorrienteView(\'' + d.id + '\')">Cuenta corriente' + (estadoPlan(d) ? ' y plan de pagos' : '') + '</button>';
    if (canVerFinanzas()) financiacion += '<button class="btn sec block" style="margin-bottom:8px" onclick="cargarDeudaForm(\'' + d.id + '\')">+ Cargar deuda (adelanto, daños, cuotas de algo que debe…)</button>';
    const autoCobro = S.cars.find(c => c.choferId === d.id && !c.vendido);
    if (canVerFinanzas() && autoCobro) financiacion += '<button class="btn sec block" style="margin-bottom:8px" onclick="cobroRepartidoForm(\'' + autoCobro.id + '\')">Cobro repartido (semana, depósito, adelanto, otras deudas…)</button>';
    if (canVerFinanzas()) financiacion += '<button class="btn sec block" style="margin-bottom:20px" onclick="estadoCuentaPDF(\'' + d.id + '\')">Estado de cuenta del mes (PDF)</button>';
    if (!featureOculta('adelantos')) financiacion += seccionAdelantos(d);
    if (!d.inactivo && !d.prospecto) {
      financiacion += '<div class="sec-t">Baja del chofer</div><button class="btn danger block" style="margin-bottom:20px" onclick="liquidacionForm(\'' + d.id + '\')">Dar de baja / Liquidación final</button>';
    }
  }

  /* ---- Sanciones y multas ---- */
  let sanciones = '';
  if (ex) {
    const San = de('sanciones', 'driverId', d.id).filter(s => s.driverId === d.id).sort((a, b) => b.fecha.localeCompare(a.fecha));
    sanciones += '<div class="sec-t">Sanciones</div>';
    if (San.length) sanciones += San.map(s => '<div class="card row"><div class="grow"><div class="small muted">' + fdate(s.fecha) + '</div><div>' + esc(s.motivo) + '</div></div>' + (canDelete() ? '<button class="btn danger sm" onclick="confirmDel(this,()=>delSancion(\'' + s.id + '\'))">Borrar</button>' : '') + '</div>').join('');
    else sanciones += '<div class="small muted" style="margin-bottom:8px">Sin sanciones registradas.</div>';
    sanciones += '<button class="btn sec block" style="margin:8px 0 20px" onclick="sancionForm(\'' + d.id + '\')">+ Agregar sanción</button>';
    sanciones += seccionManejoChofer(d.id);
    const M = multasDeChofer(d.id);
    sanciones += '<div class="sec-t">Multas</div>';
    const pts = puntosLicencia(d.id);
    if (pts) sanciones += '<div class="card row between small" style="margin-bottom:8px"><span class="muted">Puntos de licencia acumulados</span><b style="color:' + (pts >= settings.puntosLimite ? 'var(--bad)' : 'inherit') + '">' + pts + ' de ' + settings.puntosLimite + '</b></div>';
    if (M.length) {
      const estLabel = e => (MULTA_ESTADOS.find(x => x[0] === e) || [0, e])[1];
      sanciones += M.map(m => '<div class="card row tap" onclick="multaForm(\'' + m.carId + '\',\'' + m.id + '\')"><div class="grow"><div>' + money(m.monto) + (m.recargo ? ' <span class="small" style="color:var(--bad)">+' + money(m.recargo) + '</span>' : '') + ' <span class="small muted">' + fdate(m.fecha) + '</span></div><div class="small muted">' + plate((de('cars', 'id', m.carId)[0] || {}).patente) + '</div></div>' + badge(estadoMultaCls(m.estado), estLabel(m.estado)) + '</div>').join('');
    } else sanciones += '<div class="small muted" style="margin-bottom:8px">Sin multas registradas.</div>';
  }

  /* ---- Historial ---- */
  let hist = '';
  if (ex) {
    const H = carHistoryForDriver(d.id);
    hist += '<div class="sec-t">Historial de autos</div>';
    hist += H.length || S.cars.some(c => c.choferId === d.id) ? autosQueTuvoHtml(d.id) : '<div class="small muted" style="margin-bottom:20px">Sin autos asignados todavía.</div>';
    const COM = (d.comunicaciones || []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha));
    hist += botonHistorialCambios('drivers', d.id, d.nombre);
    hist += seccionReclamos(d);
    hist += '<div class="sec-t row between">Llamados y comunicaciones' + (d.tel ? '<button class="btn sec sm" onclick="llamarYAnotar(\'' + d.id + '\')">Llamar y anotar</button>' : '') + '</div>' +
    '<div class="two"><label class="f"><span>Tipo</span><select id="cm_tipo">' + COMUNICACION_TIPOS.map(x => '<option value="' + x[0] + '">' + x[1] + '</option>').join('') + '</select></label>' +
    '<label class="f"><span>Fecha</span><input id="cm_fecha" type="date" value="' + iso(today()) + '"></label></div>' +
    '<label class="f"><span>Motivo</span><select id="cm_motivo">' + MOTIVOS_CONTACTO.map(x => '<option value="' + x[0] + '">' + x[1] + '</option>').join('') + '</select></label>' +
    '<label class="f"><span>Qué se habló / cómo quedó</span><textarea id="cm_notas" placeholder="ej: dice que paga el viernes"></textarea></label>' +
    '<button class="btn sec block" style="margin-bottom:14px" onclick="agregarComunicacion(\'' + d.id + '\')">Agregar</button>' +
    (COM.length ? COM.map(c => '<div class="card row"><div class="grow"><div>' + esc((COMUNICACION_TIPOS.find(x => x[0] === c.tipo) || [0, c.tipo])[1]) + '</div><div class="small muted">' + fdate(c.fecha) + (c.motivo ? ' · ' + esc(motivoContacto(c.motivo)) : '') + (c.notas ? ' · ' + esc(c.notas) : '') + '</div></div><button class="btn danger sm" onclick="confirmDel(this,()=>borrarComunicacion(\'' + d.id + '\',\'' + c.id + '\'))">Borrar</button></div>').join('') : '<div class="small muted" style="margin-bottom:20px">Sin comunicaciones registradas.</div>');
    const ENC = encuestasDeChofer(d.id);
    const prom = promedioNpsChofer(d.id);
    hist += '<div class="sec-t row between">Encuestas de satisfacción' + (prom != null ? '<span class="small muted">' + prom.toFixed(1) + '/5 promedio</span>' : '') + '</div>';
    hist += ENC.length ? ENC.map(e => '<div class="card row between small"><span>' + '★'.repeat(e.rating) + '<span style="opacity:.3">' + '★'.repeat(5 - e.rating) + '</span>' + (e.comentario ? ' — ' + esc(e.comentario) : '') + '</span><span class="muted">' + fdate(e.fecha) + '</span></div>').join('') : '<div class="small muted">Todavía no respondió ninguna encuesta desde el portal.</div>';
    if (canVerFinanzas()) hist += '<div class="sec-t">Documentación legal</div><button class="btn sec block" style="margin-bottom:20px" onclick="plantillaForm(\'' + d.id + '\')">Generar carta documento / intimación</button>';
  }

  const saveCancelRow = '<div class="row stickysave"><button class="btn grow" onclick="saveDriver(' + (ex ? "'" + d.id + "'" : 'null') + ')">Guardar</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>';
  const accionesRow = ex ? '<div class="row" style="margin-top:20px"><button class="btn sec grow" onclick="toggleInactivo(\'' + d.id + '\')">' + (d.inactivo ? 'Reactivar' : 'Marcar como inactivo') + '</button></div>' +
    (canDelete() ? '<div style="margin-top:8px"><button class="btn danger block" onclick="confirmDel(this,()=>delDriver(\'' + d.id + '\'))">Eliminar chofer</button></div>' : '') : '';

  if (ex) {
    h += '<div class="tabs" data-scope="chofer">' +
      '<button class="tab on" data-tab="datos" onclick="setTabChofer(\'datos\')">Datos</button>' +
      '<button class="tab" data-tab="financiacion" onclick="setTabChofer(\'financiacion\')">Financiación</button>' +
      '<button class="tab" data-tab="sanciones" onclick="setTabChofer(\'sanciones\')">Sanciones y multas</button>' +
      '<button class="tab" data-tab="hist" onclick="setTabChofer(\'hist\')">Historial</button>' +
    '</div>';
    h += tabpanelChofer('datos', true, datos);
    h += tabpanelChofer('financiacion', false, financiacion);
    h += tabpanelChofer('sanciones', false, sanciones);
    h += tabpanelChofer('hist', false, hist);
    h += accionesRow;
    // Guardar al final y fijo abajo: se ve siempre, en cualquier pestaña y bajando hasta el fondo.
    h += saveCancelRow;
  } else {
    h += datos + financiacion + saveCancelRow;
  }
  openModal(h); if (ex) anotarFicha('chofer', ex); renderFiles('drivers', ex ? ex.id : null); hydrateThumbs(document.getElementById('modal'));
}
export async function saveDriver(id) {
  const nombre = val('d_nombre');
  if (!nombre) { toast('Falta el nombre'); return; }
  const dni = val('d_dni').replace(/\D/g, '');
  const repDni = dni && S.drivers.find(x => x.id !== id && mismoDni(x.dni, dni));
  if (repDni) { toast('Ya existe un chofer con ese DNI: ' + repDni.nombre + (repDni.inactivo ? ' (inactivo)' : '')); return; }
  if (dni && !dniValido(dni) && avisarUnaVez('dni' + id, 'El DNI tiene que tener 7 u 8 números.', toast)) return;
  const cuitCh = val('d_cuit').replace(/\D/g, '');
  if (cuitCh && !cuitValido(cuitCh) && avisarUnaVez('cuit' + id, 'El CUIT/CUIL no es válido (revisá los números).', toast)) return;
  // Teléfonos siempre en formato de WhatsApp (+549…), así los links nunca fallan.
  const tel = normalizarTelAR(val('d_tel'));
  if (tel && !/^\+?[\d\s()-]{6,}$/.test(tel)) { toast('El teléfono no parece válido. Usá solo números, espacios, +, - o paréntesis'); return; }
  const repTel = tel && S.drivers.find(x => x.id !== id && mismoTel(x.tel, tel));
  if (repTel) { toast('Ya existe un chofer con ese teléfono: ' + repTel.nombre + (repTel.inactivo ? ' (inactivo)' : '')); return; }
  if (tel && !tel.startsWith('+') && avisarUnaVez('tel' + id, 'No pude pasar el teléfono al formato de WhatsApp (+54 9 …). Revisá el código de área.', toast)) return;
  const docs = {}; DOCS.forEach(x => { docs[x[0]] = document.getElementById('dc_' + x[0]).checked; });
  const onboarding = {}; ONBOARDING_ITEMS.forEach(x => { onboarding[x[0]] = document.getElementById('ob_' + x[0]).checked; });
  const otrosTelefonos = [...document.querySelectorAll('.d-tel')].map(row => ({
    etiqueta: row.querySelector('.d-tel-etq').value.trim(), tel: normalizarTelAR(row.querySelector('.d-tel-num').value)
  })).filter(t => t.tel);
  const ex = de('drivers', 'id', id)[0];
  // Se parte del registro guardado para no perder lo que no está en el formulario
  // (link del portal, comprobantes, comunicaciones, adelantos, etc.).
  const o = Object.assign({}, ex || {}, {
    id: id || uid(), nombre, dni, cuit: val('d_cuit').replace(/\D/g, ''), condicionIva: val('d_condIva'), licVenc: val('d_lic'), tipoLicencia: val('d_tipoLicencia'), antecedentesVenc: val('d_antecedentesVenc'), tel, domicilio: val('d_dom'), notas: val('d_notas'), docs,
    fechaNacimiento: val('d_nac'), fechaIngreso: val('d_ingreso'), rating: val('d_rating'),
    domicilioMaps: val('d_domMaps'), nacionalidad: val('d_nacionalidad'), estadoCivil: val('d_estadoCivil'),
    referenciaNombre: val('d_refNombre'), referenciaTel: normalizarTelAR(val('d_refTel')), nivelEstudios: val('d_estudios'),
    otrosIngresos: val('d_otrosIngresos'), ocupacionAnterior: val('d_ocupacion'), experienciaChofer: val('d_experiencia'),
    aptoFinanciar: document.getElementById('d_apto').checked, depositoObjetivo: +val('d_depositoObjetivo') || 0, depositoFechaObjetivo: val('d_depositoFechaObjetivo'),
    garanteNombre: val('d_garanteNombre'), garanteTel: normalizarTelAR(val('d_garanteTel')),
    contactoEmergencia: { nombre: val('d_emerg_nombre'), tel: normalizarTelAR(val('d_emerg_tel')) },
    otrosTelefonos, inactivo: (ex || {}).inactivo || false, favorito: (ex || {}).favorito || false, prospecto: document.getElementById('d_prospecto').checked,
    etapaProspecto: val('d_etapaProspecto'), referidoPor: val('d_referidoPor'), referidoPorId: val('d_referidoPorId'), onboarding,
    canalOrigen: val('d_canalOrigen'), canalOrigenOtro: val('d_canalOrigenOtro'),
    fotoPerfil: val('d_fotoPerfilData'),
    files: (ex || {}).files || []
  });
  if (await save('drivers', o)) { closeModal(); toast('Chofer guardado'); }
}
function seccionComprobantesPortal(d) {
  const L = (d.comprobantesPortal || []).slice().sort((a, b) => (Boolean(a.revisado) - Boolean(b.revisado)) || String(b.fecha || '').localeCompare(a.fecha || ''));
  if (!L.length) return '';
  const pend = L.filter(x => !x.revisado).length;
  return '<div class="sec-t">Comprobantes subidos desde el portal' + (pend ? ' ' + badge('warn', pend + ' sin revisar') : '') + '</div>' + L.map(x => {
    const car = de('cars', 'id', x.carId)[0];
    const pago = x.pagoId ? de('payments', 'id', x.pagoId)[0] : null;
    const ver = 'viewFile(\'' + esc(x.id) + '\',\'comprobante\')';
    return '<div class="card"><div class="row"><img class="fthumb tap" alt="Comprobante" data-path="' + esc(x.id) + '" onclick="' + ver + '">' +
      '<div class="grow tap" onclick="' + ver + '"><div>' + (x.revisado ? badge('ok', pago ? 'Cobro registrado' : 'Revisado') : badge('warn', 'Sin revisar')) + '</div>' +
      '<div class="small muted">Subido el ' + fdate(x.fecha) + (car ? ' · ' + esc(car.patente) : '') + (pago ? ' · ' + (pago.tipo === 'cuota' ? moneyUSD(pago.monto) : money(pago.monto)) + ' del ' + fdate(pago.fecha) : '') + '</div></div></div>' +
      '<div class="row" style="margin-top:8px">' + (x.revisado
        ? '<button class="btn sec sm" onclick="marcarComprobantePortal(\'' + d.id + '\',\'' + esc(x.id) + '\',false)">Volver a sin revisar</button>'
        : '<button class="btn sm grow" onclick="cobrarComprobantePortal(\'' + d.id + '\',\'' + esc(x.id) + '\')">Registrar cobro</button><button class="btn sec sm" onclick="marcarComprobantePortal(\'' + d.id + '\',\'' + esc(x.id) + '\',true)">Marcar revisado</button>') +
      '</div></div>';
  }).join('');
}
// Licencia o antecedentes nuevos que subió el chofer desde el portal.
const DOC_PORTAL = { lic: ['Licencia de conducir', 'licVenc'], ant: ['Certificado de antecedentes', 'antecedentesVenc'] };
function seccionDocsPortal(d) {
  const L = (d.docsPortal || []).filter(x => !x.revisado && !x.rechazado);
  if (!L.length) return '';
  return '<div class="sec-t">Documentos subidos desde el portal ' + badge('warn', L.length + ' para revisar') + '</div>' + L.map(x => {
    const [label, campo] = DOC_PORTAL[x.tipo] || ['Documento', ''];
    const ver = 'viewFile(\'' + esc(x.id) + '\',\'' + esc(label) + '\')';
    return '<div class="card"><div class="row"><img class="fthumb tap" alt="" data-path="' + esc(x.id) + '" onclick="' + ver + '">' +
      '<div class="grow"><b>' + esc(label) + '</b><div class="small muted">Subida el ' + fdate(x.fecha) + (d[campo] ? ' · la actual vence el ' + fdate(d[campo]) : '') + '</div></div></div>' +
      '<label class="f" style="margin-top:8px"><span>Nuevo vencimiento' + (x.venceInformado ? ' <small>(lo puso el chofer, revisalo en la foto)</small>' : '') + '</span><input type="date" id="dp_vence_' + esc(x.id.replace(/\W/g, '')) + '" value="' + esc(x.venceInformado || '') + '"></label>' +
      '<div class="row"><button class="btn sm grow" onclick="aceptarDocPortal(\'' + d.id + '\',\'' + esc(x.id) + '\')">Aceptar y actualizar</button>' +
      '<button class="btn sec sm" onclick="rechazarDocPortal(\'' + d.id + '\',\'' + esc(x.id) + '\')">Rechazar</button></div></div>';
  }).join('');
}
export async function aceptarDocPortal(id, docId) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  const x = (d.docsPortal || []).find(v => v.id === docId); if (!x) return;
  const [, campo] = DOC_PORTAL[x.tipo] || [];
  const vence = val('dp_vence_' + docId.replace(/\W/g, ''));
  if (!vence) { toast('Poné la fecha de vencimiento del documento nuevo'); return; }
  const patch = { docsPortal: d.docsPortal.map(v => v.id === docId ? Object.assign({}, v, { revisado: true, venceAceptado: vence }) : v), docs: Object.assign({}, d.docs || {}, { [x.tipo]: true }) };
  if (campo) patch[campo] = vence;
  if (await save('drivers', Object.assign({}, d, patch))) { toast('Documento aceptado: vence el ' + fdate(vence)); driverForm(id); }
}
export async function rechazarDocPortal(id, docId) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  const docsPortal = (d.docsPortal || []).map(v => v.id === docId ? Object.assign({}, v, { rechazado: true }) : v);
  if (await save('drivers', Object.assign({}, d, { docsPortal }))) { toast('Documento rechazado: pedile al chofer que suba otra foto'); driverForm(id); }
}
export async function marcarComprobantePortal(id, compId, revisado) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  const comprobantesPortal = (d.comprobantesPortal || []).map(x => x.id === compId ? Object.assign({}, x, { revisado }) : x);
  if (await save('drivers', Object.assign({}, d, { comprobantesPortal }))) { toast(revisado ? 'Comprobante marcado como revisado' : 'Comprobante sin revisar'); driverForm(id); setTabChofer('financiacion'); }
}
export async function agregarComunicacion(id) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  const notas = val('cm_notas');
  const comunicaciones = (d.comunicaciones || []).concat([{ id: uid(), tipo: val('cm_tipo'), motivo: val('cm_motivo'), fecha: val('cm_fecha') || iso(today()), notas }]);
  if (await save('drivers', Object.assign({}, d, { comunicaciones }))) { toast('Comunicación registrada'); driverForm(id); setTabChofer('hist'); }
}
export async function borrarComunicacion(id, comId) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  const comunicaciones = (d.comunicaciones || []).filter(c => c.id !== comId);
  if (await save('drivers', Object.assign({}, d, { comunicaciones }))) { toast('Borrado'); driverForm(id); }
}
export async function regenerarLinkPortal(id) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  if (!(await save('drivers', Object.assign({}, d, nuevoToken())))) return;
  toast('Link generado'); driverForm(id);
}
export async function togglePortalDesactivado(id) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  if (!(await save('drivers', Object.assign({}, d, { portalDesactivado: !d.portalDesactivado })))) return;
  toast(d.portalDesactivado ? 'Portal reactivado' : 'Portal desactivado'); driverForm(id);
}
export async function copiarLinkPortal(url) {
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copiado');
  } catch (e) {
    toast('No se pudo copiar: seleccioná el texto y copialo a mano');
  }
}
export async function toggleFavoritoChofer(id) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  await save('drivers', Object.assign({}, d, { favorito: !d.favorito }));
}
export async function toggleInactivo(id, liberar) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  const autos = de('cars', 'choferId', id).filter(c => c.choferId === id && !c.vendido);
  // Al marcarlo inactivo con autos asignados, se pregunta si se liberan (igual que en la liquidación).
  if (!d.inactivo && autos.length && liberar === undefined) {
    openModal('<h3>Marcar inactivo a ' + esc(d.nombre) + '</h3><div class="small muted" style="margin-bottom:12px">Tiene asignado' + (autos.length === 1 ? ' el auto ' : 's los autos ') + esc(autos.map(c => c.patente).join(', ')) + '. Si lo liberás, el auto queda Disponible y su contrato se cierra (queda en el historial). Las deudas no se borran.</div>' +
      '<button class="btn block" style="margin-bottom:8px" onclick="toggleInactivo(\'' + d.id + '\', true)">Marcar inactivo y liberar ' + (autos.length === 1 ? 'el auto' : 'los autos') + '</button>' +
      '<button class="btn sec block" style="margin-bottom:8px" onclick="toggleInactivo(\'' + d.id + '\', false)">Solo marcarlo inactivo</button>' +
      '<button class="btn sec block" onclick="driverForm(\'' + d.id + '\')">Cancelar</button>');
    return;
  }
  if (!(await save('drivers', Object.assign({}, d, { inactivo: !d.inactivo })))) return;
  if (!d.inactivo && liberar) {
    for (const c of autos) await save('cars', Object.assign({}, c, { choferId: '', tipo: 'disponible', disponibleDesde: iso(today()), historialChoferes: actualizarHistorialChoferes(c, '') }));
  }
  closeModal(); toast(d.inactivo ? 'Chofer reactivado' : 'Chofer marcado como inactivo' + (liberar && autos.length ? ' y ' + (autos.length === 1 ? 'auto liberado' : 'autos liberados') : ''), 'ok');
}
export async function aprobarProspecto(id) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  if (await save('drivers', Object.assign({}, d, { prospecto: false, etapaProspecto: 'aprobado' }))) { toast('Chofer dado de alta'); driverForm(id); }
}
export async function delDriver(id) {
  await purgeFiles(de('drivers', 'id', id)[0]);
  for (const c of de('cars', 'choferId', id).filter(c => c.choferId === id)) await save('cars', Object.assign({}, c, { choferId: '', tipo: 'disponible' }));
  if (await remove('drivers', id)) { closeModal(); toast('Chofer eliminado'); }
}
function conceptoRow(x) {
  x = x || {};
  return '<div class="two d-concepto"><input class="d-concepto-motivo" placeholder="Motivo (ej: daño en el paragolpes)" value="' + esc(x.motivo) + '">' +
  '<div class="row"><input class="d-concepto-monto grow" inputmode="decimal" placeholder="Monto a descontar" value="' + esc(x.monto || '') + '"><button class="btn danger sm" onclick="this.closest(\'.d-concepto\').remove()">✕</button></div></div>';
}
export function addConceptoRow() { $('#lq_conceptos').insertAdjacentHTML('beforeend', conceptoRow()); }
export function liquidacionForm(id) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  const dep = desgloseDepositoChofer(d.id);
  const saldoSem = semanaAdelantadaDisponible(d.id);
  const deuda = driverDebt(d.id);
  const h = '<h3>Liquidación final — ' + esc(d.nombre) + '</h3>' +
  '<div class="card"><div class="row between"><span class="muted">Saldo de depósito</span><b' + (dep.custodia < 0 ? ' style="color:var(--warn)"' : '') + '>' + textoSaldoDeposito(dep, money) + '</b></div>' +
  (dep.descontado ? '<div class="small muted">Recibido ' + money(dep.recibido) + ' · ya descontado ' + money(dep.descontado) + '</div>' : '') +
  (dep.custodia < 0 ? '<div class="small muted">No entra en esta liquidación: revisá los movimientos en la ficha.</div>' : '') +
  (saldoSem ? '<div class="row between"><span class="muted">Semana adelantada sin consumir</span><b>' + money(saldoSem) + '</b></div>' : '') +
  '<div class="row between"><span class="muted">Deuda pendiente</span><b style="color:' + (deuda > 0 ? 'var(--bad)' : 'var(--ok)') + '">' + money(deuda) + '</b></div></div>' +
  '<div class="sec-t">Descuentos adicionales <small>opcional, ej. daños</small></div><div id="lq_conceptos"></div>' +
  '<button class="btn sec sm" style="margin-bottom:14px" onclick="addConceptoRow()">+ Agregar descuento</button>' +
  '<div class="small muted" style="margin-bottom:14px">Al confirmar: se calcula el monto final a devolver, se descarga un comprobante en PDF, el chofer queda inactivo y el auto que tenía asignado (si tiene) vuelve a estar disponible.</div>' +
  '<div class="row"><button class="btn grow" onclick="confirmarLiquidacion(\'' + d.id + '\')">Confirmar liquidación</button><button class="btn sec" onclick="driverForm(\'' + d.id + '\')">Cancelar</button></div>';
  openModal(h);
}
async function comprobanteLiquidacion(d, r) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  const numero = proximoNumero('liquidacion');
  let y = membrete(doc, { titulo: 'Liquidación final', numero });
  const linea = (label, val) => { doc.text(label, 12, y); doc.text(String(val), 70, y); y += 7; };
  linea('Chofer:', d.nombre || '—');
  linea('Fecha:', fdate(iso(today())));
  linea('Saldo de depósito:', money(r.saldoDep));
  if (r.saldoSem) linea('Saldo de semana adelantada:', money(r.saldoSem));
  linea('Deuda pendiente:', '-' + money(r.deuda));
  r.conceptos.forEach(c => linea((c.motivo || 'Descuento') + ':', '-' + money(c.monto)));
  y += 4;
  doc.setFontSize(13); doc.text('Monto a devolver: ' + money(r.montoFinal), 12, y);
  y += 14;
  doc.setFontSize(8); doc.setTextColor(140); doc.text('Comprobante generado por ' + (settings.companyName || 'LD Rental'), 12, y);
  pies(doc, numero);
  doc.save('liquidacion-' + String(d.nombre || 'chofer').replace(/\s+/g, '-') + '-' + iso(today()) + '.pdf');
}
export async function confirmarLiquidacion(id) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  // Un saldo negativo es un error viejo para revisar: no se corrige solo ni se le cobra acá.
  const saldoDep = aFavorDeposito(saldoDeposito(d.id));
  const saldoSemTotal = saldoSemanaAdelantada(d.id);
  const saldoSem = semanaAdelantadaDisponible(d.id);
  const deuda = driverDebt(d.id);
  const conceptos = [...document.querySelectorAll('.d-concepto')].map(row => ({
    motivo: row.querySelector('.d-concepto-motivo').value.trim(),
    monto: +row.querySelector('.d-concepto-monto').value || 0,
  })).filter(c => c.monto > 0);
  const totalDescuentos = conceptos.reduce((a, c) => a + c.monto, 0);
  const montoFinal = saldoDep + saldoSem - deuda - totalDescuentos;
  if (saldoDep) {
    // Lo que no cubre la semana adelantada sale del depósito: esa parte se aplica a la deuda y el resto se devuelve.
    const aplicado = Math.min(saldoDep, Math.max(0, deuda + totalDescuentos - saldoSem));
    const movs = movimientosDeSalida(id, saldoDep, { fecha: iso(today()), nota: 'Liquidación final' }, { aplicado, grupo: uid(), meta: { usuario: (S.user && S.user.email) || '' } });
    for (const m of movs) if (!(await save('depositos', Object.assign({ id: uid() }, m)))) return;
  }
  if (saldoSemTotal) {
    if (!(await save('depositos', { id: uid(), driverId: id, fecha: iso(today()), monto: -saldoSemTotal, tipo: 'semana_adelantada', nota: 'Liquidación final' }))) return;
  }
  for (const c of de('cars', 'choferId', id).filter(c => c.choferId === id)) {
    await save('cars', Object.assign({}, c, { choferId: '', tipo: 'disponible' }));
  }
  if (!(await save('drivers', Object.assign({}, d, { inactivo: true })))) return;
  await comprobanteLiquidacion(d, { saldoDep, saldoSem, deuda, conceptos, montoFinal });
  closeModal(); toast('Chofer dado de baja. Liquidación registrada.');
}
