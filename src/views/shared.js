import { preferenciasCampos } from '../preferencias.js';
import { grupo } from '../forms/grupos.js';
import { conExplicacion, explicacion } from '../explicacion.js';
import { S, ui } from '../state.js';
import { save } from '../data.js';
import { esc, val, fdate, iso, today } from '../utils.js';
import { badge, usoDeDatos, saludDeDatos , alerts } from '../calc.js';
import { settings, saveSettings, featureOculta } from '../settings.js';
import { CASAS_DOLAR, cotizacion, textoCotizacion, cargarDolar, cargarSerieDolar } from '../dolar.js';
import { PANEL_KPIS, FEATURES_TOGGLEABLES, FEATURES_OCULTAS_POR_DEFECTO } from '../constants.js';
import { snooze } from '../snooze.js';
import { accionDeAviso } from '../forms/completar-dato.js';
import { isEnTramite, marcarEnTramite, quitarEnTramite } from '../tramite.js';
import { toast, openModal } from '../modal.js';
import { render, FAB_OPCIONES } from '../nav.js';
import { isAdmin } from '../roles.js';
import { pushSoportado, pushConfigurado, pushEstadoCache, refrescarPushEstado, guardarPreferenciasPush, guardarHorarioPush } from '../push.js';
import { canVerFinanzas } from '../roles.js';
import { biometricSoportado, biometricRegistrado } from '../biometric.js';
import { marcarAjustesCambiados, olvidarCambiosAjustes, camposCambiados, barraAjustes } from '../ajustes-cambios.js';
import { modoConsultaActivo, modoConsultaHasta, activarModoConsulta, desactivarModoConsulta } from '../consulta.js';
import { cbuValido, cuitValido, avisarUnaVez, normalizarTelAR } from '../validar.js';
import { lineaUltimaCopia, lineaUltimaPrueba } from '../forms/prueba-copia.js';
import { erroresDeTexto } from '../textos.js';
import { AVISOS_APAGADOS, AVISOS_ENCENDIDOS, HORAS_ENTRE_AVISOS, avisosEncendidos } from '../../supabase/functions/_shared/aviso-errores.js';

// Corrige los errores de tipeo que propone Salud de los datos: de un auto y campo, o todos.
export async function corregirTextosAutos(carId, campo) {
  const cambios = {};
  S.cars.filter(c => !carId || c.id === carId).forEach(c => erroresDeTexto(c).filter(e => !campo || e.campo === campo).forEach(e => { (cambios[c.id] = cambios[c.id] || {})[e.campo] = e.despues; }));
  let n = 0;
  for (const id of Object.keys(cambios)) { const c = S.cars.find(x => x.id === id); if (c && await save('cars', Object.assign({}, c, cambios[id]))) n += Object.keys(cambios[id]).length; }
  toast(n ? (n === 1 ? 'Corregido' : n + ' datos corregidos') : 'No había nada para corregir'); render();
}
export function saludDatosCard() {
  if (!isAdmin()) return '';
  const items = saludDeDatos();
  if (!items.length) return '<div class="card"><b>Salud de los datos</b><div class="small muted" style="margin-top:6px">Todo en orden: no falta ningún dato.</div></div>';
  // Solo datos faltantes o inconsistentes (los vencimientos están en Vencimientos). Los autos sin
  // monto de seguro o patente van en una sola línea, con la lista desplegable.
  const fila = x => '<div class="row between small tap" style="padding:4px 0" onclick="' + (x.tipo === 'car' ? "carForm('" + x.id + "')" : x.tipo === 'driver' ? "driverForm('" + x.id + "')" : '') + '"><span>' + esc(x.texto) + '</span><span class="muted">›</span></div>';
  const GRUPOS = [['estado', n => n + (n === 1 ? ' auto con estado y chofer que no cierran' : ' autos con estado y chofer que no cierran'), '(afecta la disponibilidad y los cobros)'],
    ['sinseguro', n => n + (n === 1 ? ' auto sin fecha de vencimiento del seguro' : ' autos sin fecha de vencimiento del seguro'), '(sin la fecha no hay aviso cuando vence)'],
    ['gastofijo', n => n + (n === 1 ? ' auto' : ' autos') + ' sin monto mensual de seguro o patente', '(hace falta para calcular la rentabilidad)']];
  const enGrupo = x => GRUPOS.some(g => g[0] === x.grupo);
  const tx = items.filter(x => x.tipo === 'texto'), resto = items.filter(x => !enGrupo(x) && x.tipo !== 'texto');
  // Varios avisos del mismo auto (estado + multas, por ejemplo) son una sola línea y cuentan como un auto.
  const porEntidad = L => {
    const map = new Map();
    L.forEach(x => {
      const k = (x.tipo || '') + '\0' + (x.id || x.texto);
      let g = map.get(k);
      if (!g) { g = Object.assign({}, x, { partes: [] }); map.set(k, g); }
      if (x.texto && g.partes.indexOf(x.texto) < 0) g.partes.push(x.texto);
    });
    return [...map.values()].map(g => {
      const razones = g.partes.map(t => { const i = t.indexOf(':'); return (i >= 0 ? t.slice(i + 1) : t).trim(); });
      const pat = (g.partes[0] || g.texto || '').split(':')[0];
      return Object.assign({}, g, { texto: pat + (razones.length ? ': ' + razones.join('; ') : '') });
    });
  };
  const bloqueGrupos = GRUPOS.map(([k, titulo, nota]) => { const L = porEntidad(items.filter(x => x.grupo === k)); return L.length ? '<details' + (L.length <= 3 ? ' open' : '') + '><summary class="small" style="cursor:pointer;padding:4px 0"><b>' + titulo(L.length) + '</b> <span class="muted">' + nota + '</span></summary>' + L.map(fila).join('') + '</details>' : ''; }).join('');
  const filaTexto = x => '<div class="row between small" style="padding:4px 0;gap:8px"><span class="tap" onclick="carForm(\'' + x.id + '\')">' + esc(x.texto) + '</span><button class="btn sec sm" onclick="corregirTextosAutos(\'' + x.id + '\',\'' + x.campo + '\')">Corregir</button></div>';
  const bloqueTx = tx.length ? '<div style="margin-top:6px"><div class="small"><b>' + tx.length + (tx.length === 1 ? ' posible error de tipeo' : ' posibles errores de tipeo') + '</b> <span class="muted">(no se cambia nada hasta que toques Corregir)</span></div>' + tx.map(filaTexto).join('') +
    (tx.length > 1 ? '<button class="btn sec sm" style="margin-top:4px" onclick="corregirTextosAutos()">Corregir los ' + tx.length + '</button>' : '') + '</div>' : '';
  return '<div class="card"><b>Salud de los datos</b><div class="small muted" style="margin:4px 0 8px">Datos que faltan o no cierran. Tocá cada uno para corregirlo.</div>' +
    bloqueGrupos +
    resto.map(fila).join('') + bloqueTx + '</div>';
}
function biometricCard() {
  if (!biometricSoportado()) return '';
  const on = biometricRegistrado();
  return '<div class="card"><div class="row between"><div><div>Acceso con huella / rostro</div><div class="small muted">' + (on ? 'Activado en este dispositivo.' : 'Entrá más rápido usando la biometría del dispositivo, sin escribir la contraseña.') + '</div></div>' +
  '<button class="btn sec sm" onclick="' + (on ? 'desactivarBiometria()' : 'activarBiometria()') + '">' + (on ? 'Desactivar' : 'Activar') + '</button></div></div>';
}
function pushCard() {
  if (!pushSoportado() || !pushConfigurado()) return '';
  const cache = pushEstadoCache();
  if (!cache.checked) refrescarPushEstado();
  const on = cache.estado === 'activo';
  const bloqueado = cache.estado === 'bloqueado';
  return '<div class="card"><div class="row between"><div><div>Notificaciones push</div><div class="small muted">' + (bloqueado ? 'Bloqueadas en el navegador. Habilitalas en los ajustes del sitio.' : 'Un resumen diario de vencimientos, deudas y multas.' + (isAdmin() ? ' También los avisos de errores, si están encendidos (abajo).' : '')) + '</div></div>' +
  (bloqueado ? '' : '<button class="btn sec sm" onclick="' + (on ? 'desactivarPush()' : 'activarPush()') + '">' + (on ? 'Desactivar' : 'Activar') + '</button>') + '</div>' +
  (on ? '<div style="margin-top:10px"><div class="small muted" style="margin-bottom:6px">Qué querés que te avise el resumen diario</div>' +
  '<label class="chk"><input type="checkbox" id="pp_venc"' + (cache.prefs.vencimientos !== false ? ' checked' : '') + '><span>Vencimientos urgentes</span></label>' +
  '<label class="chk"><input type="checkbox" id="pp_deuda"' + (cache.prefs.deuda !== false ? ' checked' : '') + '><span>Choferes con deuda</span></label>' +
  '<label class="chk"><input type="checkbox" id="pp_multas"' + (cache.prefs.multas !== false ? ' checked' : '') + '><span>Multas pendientes</span></label>' +
  '</div>' : '') +
  (isAdmin() ? '<div style="margin-top:10px"><label class="f"><span>Hora del resumen <small>Argentina</small></span><input id="a_pushHora" inputmode="numeric" value="08:00" placeholder="08:00"></label></div>' : '') +
  '</div>';
}
// Vale para toda la empresa, no solo para este dispositivo: se ve aunque acá no se puedan activar las push.
function avisosErroresCard() {
  if (!isAdmin()) return '';
  return '<div class="card">' + conExplicacion('<label class="chk"><input type="checkbox" id="a_avisosErrores"' + (avisosEncendidos(settings) ? ' checked' : '') + (modoConsultaActivo() ? ' disabled' : '') + '><span>Avisarme cuando algo falla</span></label>',
  'Manda una notificación en el momento si falla el bot de WhatsApp, el portal del chofer o la app de un administrador. Les llega a todos los administradores activos que tengan activadas las notificaciones push en su dispositivo. El mismo error no se repite por ' + HORAS_ENTRE_AVISOS + ' horas. Si está apagado no se manda nada: los errores igual quedan en Más → Errores de la app y en Cargas del bot que fallaron.') + '</div>';
}

// A la vista, lo básico. El resto va en grupos cerrados: los campos siguen en la pantalla, así guardar lee siempre todos.
export function ajustesCard() {
  const admin = isAdmin(), consulta = modoConsultaActivo();
  const plegado = (clave, titulo, contenido) => grupo('ajustes', clave, titulo, '', contenido);
  return '<div id="ajustes" oninput="marcarAjustesCambiados(event)" onchange="marcarAjustesCambiados(event)"><h2>Ajustes</h2>' +
  (admin ? '<div class="card">' + lineaUltimaCopia() + '<a class="tap small" style="text-decoration:underline" onclick="goMas(\'backup\')">Copia de seguridad</a></div>' : '') +
  pushCard() + avisosErroresCard() + biometricCard() +
  (admin ? empresaCard() + dolarCard() + datosPagoCard() : '') +
  // Si está activado queda a la vista, para poder apagarlo.
  (admin && consulta ? '<div class="card"><div class="sec-t" style="margin-top:0">Modo solo consulta</div>' + modoConsultaCampos() + '</div>' : '') +
  '<div class="sec-t">Más ajustes</div>' +
  plegado('limites', admin ? 'Avisos y límites de la flota' : 'Avisos de vencimientos', limitesCampos()) +
  plegado('indicadores', 'Indicadores de Inicio', indicadoresCampos()) +
  (admin ? plegado('funciones', 'Funciones opcionales', funcionesCampos()) + plegado('accesos', 'Accesos rápidos', accesosCampos()) : '') +
  plegado('celular', 'En este dispositivo', preferenciasCampos()) +
  (admin ? plegado('emergencia', 'Protocolo de emergencia', emergenciaCampos()) + (consulta ? '' : plegado('consulta', 'Modo solo consulta', modoConsultaCampos())) : '') +
  '</div>' + barraAjustes();
}
function limitesCampos() {
  return '<div class="small muted" style="margin-bottom:10px">Cuántos días antes querés que un vencimiento se marque como urgente o próximo.</div>' +
  '<div class="two"><label class="f"><span>Aviso urgente (días)</span><input id="a_warn" inputmode="numeric" value="' + settings.avisoWarn + '"></label>' +
  '<label class="f"><span>Aviso próximo (días)</span><input id="a_soft" inputmode="numeric" value="' + settings.avisoSoft + '"></label></div>' +
  (isAdmin() ? '<div class="sec-t">Límites de la flota</div>' +
  '<div class="two"><label class="f"><span>Depósito: avisar si baja de <small>%</small></span><input id="a_depPct" inputmode="numeric" value="' + settings.depositoAvisoPct + '"></label>' +
  '<label class="f"><span>Multas: límite acumulado</span><input id="a_multaUmbral" inputmode="numeric" value="' + settings.multaUmbral + '"></label></div>' +
  '<div class="two"><label class="f"><span>Multas: plazo de pago <small>días</small></span><input id="a_multaPlazo" inputmode="numeric" value="' + settings.multaPlazoDias + '"></label>' +
  '<label class="f"><span>Km esperados por semana</span><input id="a_kmSemana" inputmode="numeric" value="' + settings.kmSemanaEsperado + '"></label></div>' +
  '<div class="two"><label class="f"><span>Fotos de control cada <small>días</small></span><input id="a_fotoDias" inputmode="numeric" value="' + settings.fotoControlDias + '"></label>' +
  '<label class="f"><span>Bono: semanas sin atraso</span><input id="a_bonoSemanas" inputmode="numeric" value="' + settings.bonoSemanas + '"></label></div>' +
  '<label class="f"><span>Chofer en riesgo: semanas de atraso</span><input id="a_riesgoSemanas" inputmode="numeric" value="' + settings.riesgoSemanas + '"></label>' +
  '<div class="two"><label class="f"><span>Multas: recargo por pago tardío <small>%</small></span><input id="a_multaRecargo" inputmode="numeric" value="' + settings.multaRecargoPct + '"></label>' +
  '<label class="f"><span>Puntos de licencia: límite de aviso</span><input id="a_puntosLimite" inputmode="numeric" value="' + settings.puntosLimite + '"></label></div>' +
  '<label class="f"><span>Auto disponible sin asignar: avisar a los <small>días</small></span><input id="a_autoParadoDias" inputmode="numeric" value="' + settings.autoParadoDias + '"></label>' +
  '<label class="f"><span>Cobros: solo admin puede borrar/editar los de más de <small>días</small></span><input id="a_cobroEdicionDias" inputmode="numeric" value="' + settings.cobroEdicionDias + '"></label>' +
  '<label class="f"><span>Recargo por pago tardío del alquiler <small>monto sugerido; se cobra solo si lo cargás vos</small></span><input id="a_recargoAtraso" inputmode="numeric" value="' + (+settings.recargoAtrasoSugerido || 15000) + '"></label>' +
  '<label class="f"><span>Bloquear la app si no se usa por <small>minutos, en este celular (0 = nunca)</small></span><input id="a_bloqueoMin" inputmode="numeric" value="' + (settings.bloqueoMinutos === undefined ? 15 : settings.bloqueoMinutos) + '"></label>' +
  '<label class="f"><span>Avisar si el almacenamiento de archivos supera <small>MB</small></span><input id="a_almacenamientoMB" inputmode="numeric" value="' + settings.almacenamientoAvisoMB + '"></label>' +
  '<div class="two"><label class="f"><span>Vigencia de contrato de alquiler <small>meses</small></span><input id="a_vigenciaAlquiler" inputmode="numeric" value="' + settings.vigenciaContratoAlquilerMeses + '"></label>' +
  '<label class="f"><span>Vigencia de contrato financiado <small>meses</small></span><input id="a_vigenciaFinanciado" inputmode="numeric" value="' + settings.vigenciaContratoFinanciadoMeses + '"></label></div>' +
  '<div class="two"><label class="f"><span>Costo mensual estimado de una aseguradora externa</span><input id="a_autoseguroCosto" inputmode="numeric" value="' + settings.autoseguroCostoEstimadoMensual + '"></label>' +
  '<label class="f"><span>Avisar si el fondo de autoseguro baja de</span><input id="a_autoseguroUmbral" inputmode="numeric" value="' + settings.autoseguroUmbralAviso + '"></label></div>' +
  (featureOculta('indiceSalud') ? '' : '<div class="sec-t">Peso de cada factor del índice de salud <small>%, se normalizan solos</small></div>' +
  '<div class="two"><label class="f"><span>Choferes al día</span><input id="a_pesoAlDia" inputmode="numeric" value="' + settings.pesoIndiceAlDia + '"></label>' +
  '<label class="f"><span>Sin vencimientos urgentes</span><input id="a_pesoUrgentes" inputmode="numeric" value="' + settings.pesoIndiceUrgentes + '"></label></div>' +
  '<label class="f"><span>Utilización de flota</span><input id="a_pesoUtilizacion" inputmode="numeric" value="' + settings.pesoIndiceUtilizacion + '"></label>') : '');
}
function indicadoresCampos() {
  return '<div class="small muted" style="margin-bottom:10px">Elegí qué indicadores mostrar arriba en Inicio.</div>' +
  PANEL_KPIS.map(x => '<label class="chk"><input type="checkbox" class="a_kpi" value="' + x[0] + '"' + (settings.panelKpis.includes(x[0]) ? ' checked' : '') + '><span>' + x[1] + '</span></label>').join('');
}
function funcionesCampos() {
  return explicacion('Marcá las que quieras ver y desmarcá las que no uses. Ocultar una función no borra sus datos: la podés volver a mostrar cuando quieras.') +
  FEATURES_TOGGLEABLES.map(x => '<label class="chk"><input type="checkbox" class="a_feat" value="' + x[0] + '"' + (featureOculta(x[0]) ? '' : ' checked') + '><span>' + x[1] + '</span></label>').join('');
}
function accesosCampos() {
  return explicacion('Elegí las acciones que aparecen arriba a la derecha (en el celular, como íconos al lado de la lupa). Buscar ya está siempre a mano.') +
  [0, 1, 2].map(i => '<label class="f"><span>Botón ' + (i + 1) + (i === 2 ? ' (principal)' : '') + '</span><select id="a_fab' + i + '">' + FAB_OPCIONES.map(x => '<option value="' + x[0] + '"' + ((settings.fabAcciones || [])[i] === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>').join('');
}
function empresaCard() {
  return '<div class="card"><div class="small muted" style="margin-bottom:10px">Nombre, teléfono y logo que aparecen en el login, el panel y los QR de los autos.</div>' +
  '<label class="f"><span>Nombre de la empresa</span><input id="a_companyName" value="' + esc(settings.companyName) + '"></label>' +
  '<label class="f"><span>Teléfono de WhatsApp <small>para QR de reporte</small></span><input id="a_companyPhone" type="tel" placeholder="ej: 11 2233-4455" value="' + esc(settings.companyPhone) + '"></label>' +
  (settings.companyLogo ? '<div class="row" style="margin-bottom:10px;align-items:center"><img src="' + settings.companyLogo + '" alt="" style="height:36px"><button class="btn sec sm" onclick="quitarLogo()">Quitar logo</button></div>' : '') +
  '<label class="btn sec block filebtn" style="margin-bottom:10px">' + (settings.companyLogo ? 'Cambiar logo' : 'Subir logo') + '<input id="logoIn" type="file" accept="image/*" onchange="subirLogo(this)"></label>' +
  '</div>';
}
function emergenciaCampos() {
  return explicacion('Se muestra a todos los usuarios y a los choferes en su portal.') +
  '<label class="f"><span>Teléfono de emergencia</span><input id="a_telEmergencia" type="tel" value="' + esc(settings.telefonoEmergencia) + '"></label>' +
  '<label class="f"><span>Pasos a seguir</span><textarea id="a_protocoloEmergencia" placeholder="ej: 1) Ponerse a salvo. 2) Llamar al teléfono de emergencia. 3) Sacar fotos si es seguro hacerlo...">' + esc(settings.protocoloEmergencia) + '</textarea></label>';
}
function modoConsultaCampos() {
  const activo = modoConsultaActivo();
  const hasta = modoConsultaHasta();
  const txt = hasta ? new Date(hasta).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return explicacion('Bloquea guardar y eliminar para todos, por un tiempo. Útil para revisar datos sin riesgo de cambios accidentales.') +
  (activo ? '<div class="row between" style="margin-bottom:10px"><span>Activado hasta ' + esc(txt) + '</span><button class="btn sec sm" onclick="desactivarModoConsultaUI()">Desactivar</button></div>' :
  '<div class="two"><select id="a_consultaHoras"><option value="1">1 hora</option><option value="4">4 horas</option><option value="24">24 horas</option></select>' +
  '<button class="btn sec" onclick="activarModoConsultaUI()">Activar</button></div>');
}
export function activarModoConsultaUI() {
  const horas = +val('a_consultaHoras') || 1;
  activarModoConsulta(horas);
  toast('Modo solo consulta activado'); render();
}
export function desactivarModoConsultaUI() {
  desactivarModoConsulta();
  toast('Modo solo consulta desactivado'); render();
}
export function guardarNotaInterna() {
  saveSettings({ notaInterna: val('pn_nota') });
  ui.editandoNota = false;
  toast('Nota guardada'); render();
}
function patchAjustesGenerales() {
  const w = +val('a_warn') || 15, s = +val('a_soft') || 30;
  const patch = { avisoWarn: w, avisoSoft: Math.max(w, s) };
  const kpiEls = document.querySelectorAll('.a_kpi');
  if (kpiEls.length) patch.panelKpis = [...kpiEls].filter(el => el.checked).map(el => el.value);
  const depPct = document.getElementById('a_depPct');
  if (depPct) Object.assign(patch, {
    depositoAvisoPct: +depPct.value || settings.depositoAvisoPct,
    multaUmbral: +val('a_multaUmbral') || settings.multaUmbral,
    multaPlazoDias: +val('a_multaPlazo') || settings.multaPlazoDias,
    kmSemanaEsperado: +val('a_kmSemana') || settings.kmSemanaEsperado,
    fotoControlDias: +val('a_fotoDias') || settings.fotoControlDias,
    bonoSemanas: +val('a_bonoSemanas') || settings.bonoSemanas,
    riesgoSemanas: +val('a_riesgoSemanas') || settings.riesgoSemanas,
    multaRecargoPct: +val('a_multaRecargo') || settings.multaRecargoPct,
    puntosLimite: +val('a_puntosLimite') || settings.puntosLimite,
    autoParadoDias: +val('a_autoParadoDias') || settings.autoParadoDias,
    cobroEdicionDias: +val('a_cobroEdicionDias') || settings.cobroEdicionDias,
    recargoAtrasoSugerido: +String(val('a_recargoAtraso') || '').replace(/\D/g, '') || settings.recargoAtrasoSugerido || 15000,
    almacenamientoAvisoMB: +val('a_almacenamientoMB') || settings.almacenamientoAvisoMB,
    bloqueoMinutos: Math.max(0, Math.round(+val('a_bloqueoMin') || 0)),
    vigenciaContratoAlquilerMeses: +val('a_vigenciaAlquiler') || settings.vigenciaContratoAlquilerMeses,
    vigenciaContratoFinanciadoMeses: +val('a_vigenciaFinanciado') || settings.vigenciaContratoFinanciadoMeses,
    autoseguroCostoEstimadoMensual: +val('a_autoseguroCosto') || 0,
    autoseguroUmbralAviso: +val('a_autoseguroUmbral') || 0,
    fabAcciones: [val('a_fab0'), val('a_fab1'), val('a_fab2')].filter(Boolean),
  });
  // Los pesos del índice de salud están en la pantalla solo si esa función se muestra.
  if (document.getElementById('a_pesoAlDia')) Object.assign(patch, {
    pesoIndiceAlDia: +val('a_pesoAlDia') || settings.pesoIndiceAlDia,
    pesoIndiceUrgentes: +val('a_pesoUrgentes') || settings.pesoIndiceUrgentes,
    pesoIndiceUtilizacion: +val('a_pesoUtilizacion') || settings.pesoIndiceUtilizacion,
  });
  const featEls = document.querySelectorAll('.a_feat');
  if (featEls.length) {
    patch.featuresOcultas = [...featEls].filter(el => !el.checked).map(el => el.value);
    patch.featuresMostradas = [...featEls].filter(el => el.checked && FEATURES_OCULTAS_POR_DEFECTO.includes(el.value)).map(el => el.value);
  }
  return patch;
}
// Un solo guardado para toda la pantalla de Ajustes. Primero se valida todo; si algo no está bien, no se guarda nada.
export async function guardarTodoAjustes() {
  const cambiados = camposCambiados();
  const cambio = pre => cambiados.some(k => k.startsWith(pre));
  const patch = patchAjustesGenerales();
  if (document.getElementById('a_pagoAlias')) { const pago = patchDatosPago(); if (!pago) return; Object.assign(patch, pago); }
  if (document.getElementById('a_companyName')) Object.assign(patch, { companyName: val('a_companyName') || 'LD Rental', companyPhone: normalizarTelAR(val('a_companyPhone')) });
  if (document.getElementById('a_telEmergencia')) Object.assign(patch, { telefonoEmergencia: normalizarTelAR(val('a_telEmergencia')), protocoloEmergencia: val('a_protocoloEmergencia') });
  const dolar = document.getElementById('a_tipoDolar') && cambiados.some(k => /^a_(tipoDolar|dolarPrecio|dolarManual)$/.test(k));
  if (document.getElementById('a_tipoDolar')) Object.assign(patch, { tipoDolar: val('a_tipoDolar'), dolarPrecio: val('a_dolarPrecio'), dolarManual: +val('a_dolarManual') || 0 });
  // Solo si se tocó: guardar otra cosa no tiene que prender ni apagar los avisos.
  const avisos = document.getElementById('a_avisosErrores');
  if (avisos && cambiados.includes('a_avisosErrores')) patch.avisosErrores = avisos.checked ? AVISOS_ENCENDIDOS : AVISOS_APAGADOS;
  saveSettings(patch);
  olvidarCambiosAjustes();
  if (dolar) { await cargarDolar(true); cargarSerieDolar().then(cambioSerie => { if (cambioSerie) render(); }); }
  if (cambio('pp_')) await guardarPreferenciasPush();
  if (cambiados.includes('a_pushHora')) await guardarHorarioPush();
  toast('Ajustes guardados'); render();
}
export function descartarCambiosAjustes() { olvidarCambiosAjustes(); render(); toast('Cambios descartados'); }
// Los nombres de antes siguen andando (los usan otras pantallas y atajos).
export const saveAjustes = guardarTodoAjustes;
function dolarCard() {
  const c = cotizacion();
  return '<div class="card">' + conExplicacion('<b>Dólar</b>', 'Se usa para mostrar en pesos la deuda de las cuotas, para convertir a dólares una cuota que te pagan en pesos y para medir la rentabilidad en dólares (cada movimiento, con el dólar de su día).') +
  '<div class="small muted" style="margin:4px 0 10px">' + (c ? 'Hoy: <b>' + esc(textoCotizacion()) + '</b>.' : 'Todavía no se pudo traer la cotización.') + '</div>' +
  '<div class="two"><label class="f"><span>Cotización</span><select id="a_tipoDolar">' + CASAS_DOLAR.map(x => '<option value="' + x[0] + '"' + ((settings.tipoDolar || 'blue') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
  '<label class="f"><span>Valor</span><select id="a_dolarPrecio"><option value="venta"' + (settings.dolarPrecio !== 'compra' ? ' selected' : '') + '>Venta</option><option value="compra"' + (settings.dolarPrecio === 'compra' ? ' selected' : '') + '>Compra</option></select></label></div>' +
  '<label class="f"><span>Fijar un valor a mano <small>opcional, deja de usar la cotización del día; no cambia los movimientos viejos</small></span><input id="a_dolarManual" inputmode="decimal" value="' + (+settings.dolarManual || '') + '"></label>' +
  '</div>';
}
export const guardarDolarAjustes = guardarTodoAjustes;
function datosPagoCard() {
  return '<div class="card">' + conExplicacion('<b>Datos para que te paguen</b>', 'Los choferes los ven en su portal con un botón para copiarlos, junto con lo que tienen que pagar.') +
  '<div class="two"><label class="f"><span>Alias</span><input id="a_pagoAlias" value="' + esc(settings.pagoAlias) + '"></label>' +
  '<label class="f"><span>CBU / CVU</span><input id="a_pagoCbu" inputmode="numeric" value="' + esc(settings.pagoCbu) + '"></label></div>' +
  '<div class="two"><label class="f"><span>Titular</span><input id="a_pagoTitular" value="' + esc(settings.pagoTitular) + '"></label>' +
  '<label class="f"><span>CUIT</span><input id="a_pagoCuit" inputmode="numeric" value="' + esc(settings.pagoCuit) + '"></label></div>' +
  '<label class="f"><span>Banco o billetera</span><input id="a_pagoBanco" placeholder="ej: Mercado Pago, Galicia..." value="' + esc(settings.pagoBanco) + '"></label>' +
  '<label class="f"><span>Aclaración <small>opcional</small></span><input id="a_pagoNota" placeholder="ej: poné tu patente en el concepto" value="' + esc(settings.pagoNota) + '"></label>' +
  '</div>';
}
function patchDatosPago() {
  const cbu = val('a_pagoCbu').replace(/\D/g, '');
  if (cbu && cbu.length !== 22) { toast('El CBU/CVU tiene que tener 22 números', 'error'); return null; }
  if (cbu && !cbuValido(cbu) && avisarUnaVez('cbu', 'El CBU/CVU no pasa el control de dígitos: revisá que esté bien copiado.', toast)) return null;
  const cuit = val('a_pagoCuit').replace(/\D/g, '');
  if (cuit && !cuitValido(cuit) && avisarUnaVez('cuit', 'El CUIT no es válido (el último número no coincide).', toast)) return null;
  return { pagoAlias: val('a_pagoAlias').trim(), pagoCbu: cbu, pagoTitular: val('a_pagoTitular').trim(), pagoCuit: cuit, pagoBanco: val('a_pagoBanco').trim(), pagoNota: val('a_pagoNota').trim() };
}
export const guardarDatosPago = guardarTodoAjustes;
export const guardarNombreEmpresa = guardarTodoAjustes;
export function subirLogo(input) {
  const f = input.files && input.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = () => { saveSettings({ companyLogo: reader.result }); toast('Logo guardado'); render(); };
  reader.readAsDataURL(f);
}
export function quitarLogo() { saveSettings({ companyLogo: '' }); toast('Logo quitado'); render(); }
export const guardarProtocoloEmergencia = guardarTodoAjustes;
export function anunciosForm() {
  const L = (settings.anuncios || []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha));
  const h = '<h3>Tablón de anuncios</h3><div class="small muted" style="margin-bottom:10px">Se muestra a los choferes en su portal.</div>' +
  '<label class="f"><span>Nuevo anuncio</span><textarea id="an_texto"></textarea></label>' +
  '<button class="btn sec block" style="margin-bottom:14px" onclick="agregarAnuncio()">Publicar</button>' +
  (L.length ? L.map(a => '<div class="card row"><div class="grow"><div>' + esc(a.texto) + '</div><div class="small muted">' + fdate(a.fecha) + '</div></div><button class="btn danger sm" onclick="borrarAnuncio(\'' + a.id + '\')">Borrar</button></div>').join('') : '<div class="small muted">Sin anuncios publicados.</div>') +
  '<div class="row" style="margin-top:14px"><button class="btn sec grow" onclick="closeModal()">Cerrar</button></div>';
  openModal(h);
}
export function agregarAnuncio() {
  const texto = val('an_texto');
  if (!texto) { toast('Escribí el anuncio'); return; }
  const anuncios = (settings.anuncios || []).concat([{ id: String(Date.now()), texto, fecha: iso(today()) }]);
  saveSettings({ anuncios });
  toast('Anuncio publicado');
  anunciosForm();
}
export function borrarAnuncio(id) {
  saveSettings({ anuncios: (settings.anuncios || []).filter(a => a.id !== id) });
  anunciosForm();
}
const DESAFIO_CRITERIOS = [['puntual', 'Al día con los pagos y pagó algo este mes'], ['sin_siniestros', 'Sin siniestros este mes'], ['sin_multas', 'Sin multas este mes'], ['satisfaccion', 'Encuesta de satisfacción ≥ 4/5']];
export function desafioMesForm() {
  const L = (settings.desafiosMes || []);
  const h = '<h3>Desafíos del mes</h3>' +
  explicacion('Se muestran como insignia en la ficha de cada chofer que los cumpla. Se recalculan solos todos los meses, no hace falta recrearlos. Vos decidís si hay algún premio real para quien los logre.') +
  (L.length ? L.map(d => '<div class="card row"><div class="grow"><div>' + esc(d.titulo) + '</div><div class="small muted">' + esc((DESAFIO_CRITERIOS.find(x => x[0] === d.criterio) || [0, d.criterio])[1]) + '</div></div><button class="btn danger sm" onclick="borrarDesafioMes(\'' + d.id + '\')">Quitar</button></div>').join('') : '<div class="small muted" style="margin-bottom:10px">Sin desafíos activos.</div>') +
  '<div class="sec-t">Agregar desafío</div>' +
  '<label class="f"><span>Título</span><input id="dm_titulo" placeholder="ej: Desafío puntualidad de marzo"></label>' +
  '<label class="f"><span>Criterio</span><select id="dm_criterio">' + DESAFIO_CRITERIOS.map(x => '<option value="' + x[0] + '">' + x[1] + '</option>').join('') + '</select></label>' +
  '<button class="btn sec block" style="margin-bottom:14px" onclick="guardarDesafioMes()">Agregar</button>' +
  '<div class="row"><button class="btn sec grow" onclick="closeModal()">Cerrar</button></div>';
  openModal(h);
}
export function guardarDesafioMes() {
  const titulo = val('dm_titulo');
  if (!titulo) { toast('Poné un título'); return; }
  const desafiosMes = (settings.desafiosMes || []).concat([{ id: String(Date.now()), titulo, criterio: val('dm_criterio') }]);
  saveSettings({ desafiosMes });
  toast('Desafío agregado');
  desafioMesForm();
}
export function borrarDesafioMes(id) {
  saveSettings({ desafiosMes: (settings.desafiosMes || []).filter(x => x.id !== id) });
  desafioMesForm();
}
export function protocoloEmergenciaForm() {
  const tel = settings.telefonoEmergencia;
  const h = '<h3>Protocolo de emergencia</h3>' +
  (tel ? '<a class="btn block" style="margin-bottom:14px" href="tel:' + esc(tel) + '">Llamar a ' + esc(tel) + '</a>' : '<div class="small muted" style="margin-bottom:14px">Todavía no se cargó un teléfono de emergencia.</div>') +
  (settings.protocoloEmergencia ? '<div class="card" style="white-space:pre-wrap">' + esc(settings.protocoloEmergencia) + '</div>' : '<div class="small muted">Todavía no se cargaron los pasos a seguir.</div>') +
  '<div class="row" style="margin-top:14px"><button class="btn sec grow" onclick="closeModal()">Cerrar</button></div>';
  openModal(h);
}
function fmtBytes(b) {
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB';
  return (b / (1024 * 1024)).toFixed(1) + ' MB';
}
export function backupCard() {
  const u = usoDeDatos();
  return conExplicacion('<h2>Copia de seguridad</h2>', 'Descargá un archivo con todos tus autos, choferes y cobros y guardalo en tu celular, Drive o mail. Sirve para recuperar todo si algo se pierde. Las fotos y PDF adjuntos no van dentro del archivo.') + '<div class="card">' +
  '<div class="row">' + '<button class="btn grow" onclick="backup()">Descargar copia</button>' + '<label class="btn sec grow filebtn">Restaurar copia<input id="restoreIn" type="file" onchange="pickRestore(this)"></label></div></div>' +
  '<div class="card"><div class="row between"><span class="muted">Uso de datos</span><b>' + u.registros + ' registros · ' + fmtBytes(u.bytes) + '</b></div>' +
  u.porColeccion.slice(0, 6).map(x => '<div class="row between small" style="padding:2px 0"><span class="muted">' + esc(x.nombre || x.col) + '</span><span>' + x.n + ' · ' + fmtBytes(x.bytes) + '</span></div>').join('') +
  (isAdmin() ? lineaUltimaCopia() + '<button class="btn sec block" style="margin-top:8px" onclick="hacerCopiaAhora(this)">Hacer una copia ahora</button>' : '') +
  (isAdmin() ? '<button class="btn sec block" style="margin-top:8px" onclick="probarCopiaAhora()">Probar la última copia automática</button>' + lineaUltimaPrueba() : '') +
  (isAdmin() ? '<button class="btn sec block" style="margin-top:8px" onclick="buscarArchivosHuerfanos()">Buscar archivos huérfanos</button>' : '') +
  (isAdmin() ? '<button class="btn sec block" style="margin-top:8px" onclick="archivarCobrosViejosForm()">Archivar cobros viejos</button>' : '') + '</div>' +
  (canVerFinanzas() ? '<div class="card">' + conExplicacion('<div class="sec-t" style="margin-top:0">Excel</div>', 'Exportá todos los datos a un archivo Excel (una hoja por sección) para analizarlos o compartirlos.') +
  '<button class="btn sec block" onclick="exportarExcel()">Exportar todo a Excel</button></div>' : '');
}
// La fecha exacta del vencimiento, además del "hace N d" / "vence en N d".
export function fechaDeAviso(a) {
  if (typeof a.d !== 'number' || a.dudosa || /\d{2}\/\d{2}\/\d{4}/.test(a.t || '') || !/((hace|en) \d+ d(?![\wáéíóú])|^vence hoy$)/i.test(a.t || '')) return '';
  const f = new Date(today()); f.setDate(f.getDate() + a.d);
  return '<div class="small muted" style="margin-top:2px">' + (a.d < 0 ? 'desde el ' : a.d === 0 ? 'hoy, ' : 'el ') + fdate(iso(f)) + '</div>';
}
function detalleGrupo(a) {
  const n = a.grupo.length;
  const mant = String(a.key || '').indexOf('grupo:mant:') === 0;
  const etiqueta = mant ? (n === 1 ? 'ítem' : 'ítems') : (n === 1 ? 'aviso' : 'avisos');
  const lineas = a.grupo.map(x => {
    const quien = x.who && x.who !== a.who ? esc(x.who) + ': ' : '';
    return '<div>· ' + quien + esc(x.sub) + (mant ? '' : (x.t ? ' — ' + esc(x.t) : '')) + '</div>';
  }).join('');
  return '<details class="small muted" onclick="event.stopPropagation()" style="margin-top:2px"><summary style="cursor:pointer">Ver ' + n + ' ' + etiqueta + '</summary>' + lineas + '</details>';
}
// `color`: el del semáforo de Vencimientos (bad, warn u ok). Sin él, el del aviso.
export function alertRow(a, conCasilla, color) {
  const open = a.accion ? a.accion : a.kind === 'car' ? "carForm('" + a.id + "')" : a.kind === 'multa' ? "multaForm('" + a.carId + "','" + a.id + "')" : a.kind === 'proveedor' ? "proveedoresView('" + a.id + "')" : a.kind === 'recordatorio' ? "tareaView('" + a.id + "')" : a.kind === 'repuesto' ? "repuestoForm('" + a.id + "')" : a.kind === 'sistema' ? "go('cobros')" : "driverForm('" + a.id + "')";
  const enTramite = isEnTramite(a.key);
  const vencCls = (color ? color === 'bad' : a.d < 0) ? ' alert-vencida' : (color ? color === 'warn' : a.d <= 7) ? ' alert-proxima' : '';
  const detalle = a.grupo && a.grupo.length > 1 ? detalleGrupo(a) : '';
  const completar = accionDeAviso(a);
  return '<div class="card row' + vencCls + '">' + (conCasilla ? '<input type="checkbox" class="al-sel" data-key="' + esc(a.key) + '" aria-label="Elegir este aviso" style="flex:none;margin-right:8px" onchange="contarAvisosSel()">' : '') + '<div class="grow tap" onclick="' + open + '"><div>' + esc(a.who) + '</div><div class="small muted">' + esc(a.sub) + '</div>' + detalle + '</div>' +
  '<div class="right">' + badge(color || a.cls, a.t) + (enTramite ? ' ' + badge('info', 'En trámite') : '') + fechaDeAviso(a) +
  '<div style="margin-top:4px;display:flex;gap:4px;justify-content:flex-end;flex-wrap:wrap">' +
  (completar ? '<button class="btn sm" onclick="' + esc(completar.accion) + '">' + completar.texto + '</button>' : '') +
  '<button class="btn sec sm" onclick="toggleEnTramite(\'' + esc(a.key) + '\')">' + (enTramite ? 'Quitar trámite' : 'En trámite') + '</button>' +
  '<button class="btn sec sm" onclick="snoozeAlert(\'' + esc(a.key) + '\')">Posponer</button></div></div></div>';
}
// Un aviso agrupado (varias multas, varios motivos de un chofer) se pospone entero.
export const clavesDeAviso = key => { const a = alerts().find(x => x.key === key); return a && a.grupo ? a.grupo.map(x => x.key) : [key]; };
// Un seguro vencido se puede posponer 1 día como máximo (ni "Resuelto 30 días" ni 7 días): hay que actualizar la póliza.
export const esSeguroVencido = key => { if (!/:seguro$/.test(String(key))) return false; const a = alerts().find(x => x.key === key); return Boolean(a && a.d < 0); };
export function snoozeAlert(key, dias, silencioso) {
  let n = +dias || 7;
  if (esSeguroVencido(key)) { n = 1; if (!silencioso) toast('Un seguro vencido solo se puede posponer 1 día: actualizá la fecha de la póliza o marcalo En trámite', 'error'); }
  else if (!silencioso) toast(n === 7 ? 'Pospuesto 7 días' : 'Oculto por ' + n + ' días');
  clavesDeAviso(key).forEach(k => snooze(k, n)); render();
}
export function toggleEnTramite(key) { const ks = clavesDeAviso(key); const on = !isEnTramite(key); ks.concat([key]).forEach(k => (on ? marcarEnTramite(k) : quitarEnTramite(k))); render(); }
export function silenciarAlertasAuto(id) { snooze('car:' + id + ':all', 30); toast('Alertas de este auto silenciadas por 30 días'); render(); }
