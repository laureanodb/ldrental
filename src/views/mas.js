import { salirDeAjustes } from '../ajustes-cambios.js';
import { conExplicacion } from '../explicacion.js';
import { S, ui } from '../state.js';
import { esc } from '../utils.js';
import { render } from '../nav.js';
import { icono } from '../iconos.js';
import { flecha } from '../modulos.js';
import { isAdmin, canVerFinanzas, puedeVer, puedeRevisarDatos } from '../roles.js';
import { proveedoresView } from '../forms/proveedor.js';
import { recordatoriosView } from '../forms/recordatorio.js';
import { gastosGeneralesView } from '../forms/gastos-generales.js';
import { usuariosView } from '../forms/usuarios.js';
import { auditoriaView } from '../forms/auditoria.js';
import { mapaFlotaView } from '../forms/mapa.js';
import { compararAutosForm } from '../forms/comparar.js';
import { reportePersonalizadoForm } from '../forms/reporte-personalizado.js';
import { viewMantenimiento } from './mantenimiento.js';
import { viewReportes } from './reportes.js';
import { viewDepositos } from './depositos.js';
import { viewResultadoMes } from './resultado-mes.js';
import { viewMultas } from './multas.js';
import { viewSiniestros } from './siniestros.js';
import { viewStock } from './stock.js';
import { cantidadPendientes } from '../forms/control.js';
import { viewTablero } from './tablero.js';
import { ajustesCard, backupCard, saludDatosCard } from './shared.js';
import { googleCard } from './google-ui.js';
import { featureOculta, settings, saveSettings, verHerramientasAvanzadas } from '../settings.js';
import { viewCruce } from '../forms/cruce.js';
import { TAMANOS_LETRA, tamanoLetra } from '../preferencias.js';
import { anotarPantalla } from '../rutas.js';
import { badge, multasPendientesCount, mantenimientoVencidosCount } from '../calc.js';
import { htmlSegurosFlota } from '../forms/seguros.js';
import { viewParaCorregir, resumenParaCorregir } from '../forms/para-corregir-ui.js';
import { puedeCargarKm } from '../forms/km-recorridos.js';
import { selectorMonedaVista } from '../moneda-vista.js';
import { grupoAbierto } from '../forms/grupos.js';

const SECCION_DE_VISTA = { mantenimiento: 'mantenimiento', multas: 'multas', siniestros: 'siniestros', stock: 'stock', reportes: 'reportes', tablero: 'reportes', depositos: 'reportes', resultadomes: 'reportes', cruce: 'cobros' };
export function goMas(v) {
  if (v !== 'ajustes' && !salirDeAjustes()) return;
  if (SECCION_DE_VISTA[v] && !puedeVer(SECCION_DE_VISTA[v])) { window.toast('Tu usuario no tiene esta sección', 'error'); return; }
  ui.masView = v; ui.tab = 'mas';
  if (document.querySelector('#modal.pagina')) window.closeModal(true);
  render(); anotarPantalla(); window.scrollTo(0, 0);
}

function backBar(title) {
  return '<div class="row between" style="margin-bottom:6px"><button class="btn sec sm" onclick="goMas(\'\')">‹ Más</button>' + (title ? '<b>' + title + '</b><span style="width:1px"></span>' : '') + '</div>';
}
// Página de Más: el nombre va arriba una sola vez (si la página ya empieza con ese título, la barra no lo repite).
function conBarra(title, body) {
  const m = String(body).match(/<(h[1-3]|b)\b[^>]*>([\s\S]*?)<\/\1>/);
  const propio = m && m[2].replace(/<[^>]+>/g, '').trim() === title;
  return backBar(propio ? '' : title) + body;
}
// Acciones de Más que no abren una pantalla (no llevan dirección propia).
const SIN_RUTA = ['entrarPractica', 'logout', 'cerrarSesionGlobal', 'pantallaOficina', 'buscarActualizacion'];
// Pantallas de Más que son ventanas: dirección /mas/<nombre> → acción. Se completa al dibujar el menú.
export const PAGINAS_MAS = new Map();
export const slugMas = label => sinAcentos(String(label).toLowerCase()).replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
// Ícono de cada acceso de todos los días (los de adentro de un grupo no llevan). etiqueta: lo pendiente, a la derecha.
const ICONO_DE = { 'go:cobros': 'cobros', gastosGeneralesView: 'gastos', 'goMas:multas': 'multas', 'goMas:segurosflota': 'seguro', 'goMas:paracorregir': 'corregir', 'goMas:reportes': 'reportes', 'goMas:ajustes': 'ajustes' };
function tarjeta(label, action, clase, palabras, etiqueta) {
  // Todo lo que se abre desde Más se ve como página (con "‹ Más" arriba), sea una sección o una ventana,
  // y las ventanas tienen su dirección (/mas/cierre-de-mes) para recargar, compartir y volver con Atrás.
  const fn = (/^(\w+)\(/.exec(action) || [])[1] || '';
  const conRuta = fn && fn !== 'goMas' && !SIN_RUTA.includes(fn);
  const slug = conRuta ? slugMas(label) : '';
  if (slug) PAGINAS_MAS.set(slug, action);
  const ico = ICONO_DE[fnDe(action)];
  return '<div class="fila tap mas-item' + (clase ? ' ' + clase : '') + '" data-q="' + esc(sinAcentos((label + ' ' + (palabras || '')).toLowerCase())) + '" onclick="ui.desdeMas=Date.now();' + (slug ? "anotarPaginaMas('" + slug + "');" : '') + action + '">' + (ico ? icono(ico) : '') + '<span class="t">' + label + '</span>' + (etiqueta ? badge('warn', etiqueta) : '') + flecha() + '</div>';
}
// Ejecuta una acción del menú escrita como texto ("cajaChicaView('')") sin usar eval.
export function ejecutarAccionMas(action) {
  const m = /^(\w+)\((.*)\)$/.exec(String(action).trim()); if (!m || typeof window[m[1]] !== 'function') return false;
  const args = m[2].trim() ? m[2].split(',').map(a => a.trim().replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1')) : [];
  ui.desdeMas = Date.now();
  window[m[1]](...args);
  return true;
}
const sinAcentos = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Buscador del menú: muestra solo lo que coincide y los títulos de los grupos que quedan con algo.
export function filtrarMas(q) {
  const t = sinAcentos(String(q || '').toLowerCase().trim());
  let hay = 0;
  document.querySelectorAll('.mas-grupo').forEach(g => {
    let n = 0;
    const compu = window.matchMedia('(min-width:1000px)').matches;
    // Buscando, también aparece lo que en la compu está en el menú de la izquierda (ej. Multas).
    g.querySelectorAll('.mas-item').forEach(el => { const ok = !t || el.dataset.q.includes(t); el.style.display = ok ? '' : 'none'; el.classList.toggle('coincide', Boolean(t && ok)); if (ok && !(compu && !t && el.classList.contains('solo-celu'))) n++; });
    g.style.display = n ? '' : 'none'; hay += n;
    if (g.tagName !== 'DETAILS') return;
    // Buscando, se abre el grupo plegado si tiene algo; al borrar la búsqueda queda como estaba.
    if (t) { if (!('antes' in g.dataset)) g.dataset.antes = g.open ? '1' : ''; g.open = n > 0; }
    else if ('antes' in g.dataset) { g.open = g.dataset.antes === '1'; delete g.dataset.antes; }
  });
  // El título "Por tema" se esconde si ningún grupo tiene nada.
  document.querySelectorAll('.mas-temas').forEach(el => { el.style.display = [...el.querySelectorAll('.mas-grupo')].some(g => g.style.display !== 'none') ? '' : 'none'; });
  const v = document.getElementById('mas_vacio'); if (v) v.style.display = hay ? 'none' : '';
  document.querySelectorAll('.mas-extra').forEach(el => { el.style.display = t ? 'none' : ''; });
  document.body.classList.toggle('mas-buscando', Boolean(t));
}
/* ---------- Menú simple ----------
   Lo de todos los días queda a la vista y el resto va en pocos grupos plegados. Las herramientas avanzadas (calculadoras, pañol, GPS, metas,
   comunicación extra…) se esconden hasta que un administrador las muestre (Ajustes → Funciones, o el botón
   al final de Más): no se borra nada y sus direcciones (/mas/…) siguen andando.
   Las herramientas para revisar y ordenar datos van juntas, en un grupo plegado. */
const fnDe = action => { const m = /^(\w+)\((.*)\)$/.exec(String(action).trim()); if (!m) return String(action); return m[1] === 'goMas' || m[1] === 'go' ? m[1] + ':' + m[2].replace(/['"]/g, '') : m[1]; };
export const HERRAMIENTAS_AVANZADAS = new Set([
  // Flota
  'fichasModeloView', 'ordenesView', 'mantenimientoLoteForm', 'consultaPatenteView', 'goMas:stock', 'proveedoresView',
  'mapaFlotaView', 'gpsView', 'valoresMercadoView', 'candidatosCompraView', 'calendarioComprasView', 'comprasPorVendedorView',
  // Finanzas
  'cajaChicaView', 'patrimonioView', 'autoseguroForm',
  // Análisis
  'goMas:tablero', 'reportePersonalizadoForm', 'metaSemanalView', 'metasForm', 'chequeoView', 'tiemposRespuestaView', 'kmFlotaView',
  'servicesATiempoView', 'duracionChoferesView', 'pantallaOficina', 'rankingFinanciacionesView',
  // Herramientas
  'recordatoriosView', 'agendaView', 'simuladorFinanciacionForm', 'calculadoraForm', 'roiAutoForm', 'escenarioFlotaForm', 'compararAutosForm', 'desafioMesForm',
  // Comunicación
  'mensajesProgramadosView', 'bienvenidaConfigForm', 'referidosView', 'guiasView', 'anunciosForm', 'sitioEmpresaForm',
  // Administración
  'goMas:google', 'bitacoraView', 'modeloContratoForm',
]);
// Se abren desde "Para corregir" (al pie, "Las pantallas de siempre"): no van en el menú, pero su dirección sigue andando.
export const EN_PARA_CORREGIR = new Set(['revisarDatosView', 'goMas:saluddatos', 'datosFaltantesView', 'revisarTramosView', 'revisarDepositosView']);
// No van en el menú, pero su función sigue y sus direcciones también: el glosario se abre desde la ayuda ("?"),
// la práctica desde el ingreso y las novedades salen solas cuando hay una versión nueva.
export const FUERA_DEL_MENU = new Set(['glosarioView', 'entrarPractica', 'mostrarNovedades']);
export const PARA_ORDENAR_DATOS = new Set([
  'historialImportarView', 'reclasificarCompradoresView', 'asignarMultasView', 'inicioContratosView', 'deudasCeroView', 'corregirMontosView',
  'revisarInstalacion', 'erroresView', 'cargasBotView', 'importarSegurosForm',
]);
export { verHerramientasAvanzadas };
let menu = { ocultas: 0, ordenar: [] };
// Palabras con las que el buscador también encuentra esos ítems (el nombre del grupo donde estaban antes).
const conPalabras = (palabras, items) => items.map(x => [x[0], x[1], x[2], x[3], palabras, x[5]]);
// plegado: va cerrado hasta que se toca, con `ico`. aviso: lo pendiente de adentro, para verlo sin abrir el grupo.
// Sin plegar es una sección con su tarjeta; `der`: un dato a la derecha del título.
function grupo(titulo, items, { plegado, aviso, ico, der } = {}) {
  const ordenando = items === menu.ordenar;
  // Un tercer dato en el ítem es la sección: si el rol no la ve, no aparece.
  items = items.filter(x => !x[2] || puedeVer(x[2]));
  const visibles = [];
  items.forEach(x => {
    const f = fnDe(x[1]);
    if (EN_PARA_CORREGIR.has(f) || FUERA_DEL_MENU.has(f)) { tarjeta(x[0], x[1], x[3]); return; } // solo registra su dirección
    if (!ordenando && PARA_ORDENAR_DATOS.has(f)) { menu.ordenar.push(x.slice(0, 4)); return; }
    if (HERRAMIENTAS_AVANZADAS.has(f) && !verHerramientasAvanzadas()) { tarjeta(x[0], x[1], x[3]); menu.ocultas++; return; } // escondida, pero su dirección sigue andando
    visibles.push(x);
  });
  if (!visibles.length) return '';
  const tarjetas = visibles.map(([label, action, , clase, palabras, etiqueta]) => tarjeta(label, action, clase, palabras || titulo, etiqueta)).join('');
  if (!plegado) return '<div class="mas-grupo seccion"><div class="sec-cab"><div class="sec-t">' + titulo + '</div>' + (der ? '<span class="der corta">' + der + '</span>' : '') + '</div><div class="card lista">' + tarjetas + '</div></div>';
  const k = 'mas:' + slugMas(titulo);
  // Se acuerda de cómo lo dejaste, salvo que lo haya abierto el buscador.
  return '<details class="mas-grupo mas-plegado" data-grupo="' + k + '"' + (grupoAbierto(k) ? ' open' : '') + ' ontoggle="if(!document.body.classList.contains(\'mas-buscando\'))recordarGrupo(this)">' +
    '<summary class="fila tap">' + icono(ico) + '<span class="t">' + titulo + '</span>' + (aviso ? badge('warn', aviso) : '') + '<span class="cant">' + visibles.length + '</span>' + icono('abajo', 16, 'fle') + '</summary>' + tarjetas + '</details>';
}
// Botón al final de Más para mostrar u ocultar las herramientas avanzadas (solo administrador).
export function mostrarHerramientasAvanzadas(mostrar) {
  if (!isAdmin()) return;
  const L = (settings.featuresMostradas || []).filter(k => k !== 'herramientasAvanzadas');
  saveSettings({ featuresMostradas: mostrar ? L.concat(['herramientasAvanzadas']) : L, featuresOcultas: (settings.featuresOcultas || []).filter(k => k !== 'herramientasAvanzadas') });
  render();
}
function filaHerramientas() {
  const boton = (texto, titulo, mostrar) => '<button class="btn sec sm" aria-label="' + titulo + '" onclick="mostrarHerramientasAvanzadas(' + mostrar + ')">' + texto + '</button>';
  if (menu.ocultas) return conExplicacion('<span class="t">Herramientas avanzadas</span>' + (isAdmin() ? boton('Mostrar', 'Mostrar las herramientas avanzadas', true) : ''),
    'Hay ' + menu.ocultas + ' herramientas avanzadas escondidas (calculadoras, pañol, GPS…).' + (isAdmin() ? '' : ' Un administrador puede mostrarlas.'), 'fila ctl');
  if (isAdmin()) return conExplicacion('<span class="t">Herramientas avanzadas</span>' + boton('Ocultar', 'Volver al menú simple', false), 'Estás viendo también las herramientas avanzadas. Al ocultarlas volvés al menú simple: no se borra nada.', 'fila ctl');
  return '';
}

export function viewMas() {
  const v = ui.masView;
  if (v === 'mantenimiento') return conBarra('Mantenimiento', viewMantenimiento());
  if (v === 'reportes') return conBarra('Reportes', viewReportes());
  if (v === 'multas') return conBarra('Multas', viewMultas());
  if (v === 'siniestros') return conBarra('Siniestros', viewSiniestros());
  if (v === 'stock') return conBarra('Pañol', viewStock());
  if (v === 'tablero') return conBarra('Tablero semanal', viewTablero());
  if (v === 'ajustes') return conBarra('Ajustes', ajustesCard());
  if (v === 'backup') return conBarra('Copia de seguridad', backupCard());
  if (v === 'paracorregir') return conBarra('Para corregir', viewParaCorregir());
  if (v === 'saluddatos') return conBarra('Salud de los datos', saludDatosCard());
  if (v === 'google') return conBarra('Google', googleCard());
  if (v === 'cruce' && canVerFinanzas()) return conBarra('Cruce con Mercado Pago / banco', viewCruce());
  if (v === 'depositos' && canVerFinanzas()) return conBarra('Depósitos en custodia', viewDepositos());
  if (v === 'resultadomes' && canVerFinanzas()) return conBarra('Resultado por mes', viewResultadoMes());
  if (v === 'segurosflota') return conBarra('Seguros de la flota', htmlSegurosFlota());

  menu = { ocultas: 0, ordenar: [] };
  document.body.classList.remove('mas-buscando'); // el menú se dibuja con el buscador vacío
  let h = '<div class="titulo"><h1>Más</h1></div>';
  h += '<label class="campo-buscar"><span class="sr-only">Buscar en el menú</span>' + icono('buscar') + '<input id="mas_q" type="search" placeholder="Buscar en el menú" oninput="filtrarMas(this.value)" autocomplete="off"></label>' +
    '<div id="mas_vacio" class="small muted" style="display:none;margin:10px 0">No hay nada con esa palabra.</div>';
  // [texto, acción, sección para los permisos por rol (opcional), clase (opcional), palabras para el buscador (opcional)]
  // Flota, Choferes y Vencimientos ya están siempre en la barra. Cobros y Multas no entran en la del celular:
  // van acá con solo-celu, porque en la compu están en el menú de la izquierda.
  const nMultas = multasPendientesCount(), nMant = mantenimientoVencidosCount(), nPend = cantidadPendientes(), corregir = resumenParaCorregir();
  h += grupo('Todos los días', [
    ['Pagos y cobros', "go('cobros')", 'cobros', 'solo-celu'],
    ['Gastos generales', 'gastosGeneralesView()', 'gastos', '', 'finanzas'],
    ['Multas', "goMas('multas')", 'multas', 'solo-celu', '', nMultas ? nMultas + ' sin pagar' : ''],
    ['Seguros de la flota', "goMas('segurosflota')", '', '', 'vencimientos, pólizas, cobertura para apps'],
    // Con los nombres de las pantallas que se abren desde ahí, para que el buscador la encuentre.
    ['Para corregir', "goMas('paracorregir')", '', '', 'flota, datos que faltan cargar o no cierran, revisar datos, revisar tramos del historial, revisar depósitos, salud de los datos, ficha completa', corregir ? String(corregir.n) : ''],
    ['Reportes', "goMas('reportes')", 'reportes', '', 'análisis'],
    ['Ajustes', "goMas('ajustes')"],
  ]);
  h += '<section class="seccion mas-temas"><div class="sec-cab"><div class="sec-t">Por tema</div></div><div class="card lista">';
  h += grupo('Flota', [
    ...(isAdmin() ? [['Marcar compradores de autos financiados (vista previa antes de cambiar)', 'reclasificarCompradoresView()']] : []),
    ...(isAdmin() ? [['Historial de choferes: preparar asignaciones e importar planillas', 'historialImportarView()'], ['Revisar tramos del historial', 'revisarTramosView()'], ['Revisar depósitos', 'revisarDepositosView()']] : []),
    ...(puedeRevisarDatos() ? [['Revisar datos', 'revisarDatosView()']] : []),
    ['Datos que faltan cargar (ficha completa)', 'datosFaltantesView()'],
    ['Ficha técnica por modelo', 'fichasModeloView()'],
    ['Mantenimiento', "goMas('mantenimiento')", 'mantenimiento', '', '', nMant ? nMant + (nMant === 1 ? ' vencido' : ' vencidos') : ''],
    ...(puedeCargarKm() ? [['Carga semanal de km (todos los autos)', 'kmSemanaForm()']] : []),
    ['Órdenes de trabajo del taller', 'ordenesView()', 'mantenimiento'],
    ['Mantenimiento preventivo en lote', 'mantenimientoLoteForm()', 'mantenimiento'],
    ...(isAdmin() ? [['Asignar multas a los choferes (según quién tenía el auto)', 'asignarMultasView()', 'multas']] : []),
    ['Deuda de patente (AGIP, ARBA, municipio)', 'consultaPatenteView()', 'multas'],
    ['Siniestros', "goMas('siniestros')", 'siniestros'],
    ['Pañol (repuestos, insumos y herramientas)', "goMas('stock')", 'stock'],
    ['Proveedores y talleres', 'proveedoresView()', 'gastos'],
    ...(isAdmin() ? [['Importar el seguro de los autos financiados (vista previa antes de cargar)', 'importarSegurosForm()']] : []),
    ['Autos parados (días sin chofer y lo que se deja de cobrar)', 'autosParadosView()'],
    ['Mapa de flota', 'mapaFlotaView()'],
    ['GPS de la flota (zonas, batería, velocidad)', 'gpsView()'],
    ['Valores de mercado', 'valoresMercadoView()', 'compras'],
    ['Autos para comprar (checklist de revisión)', 'candidatosCompraView()', 'compras'],
    ['Cuándo conviene comprar otro auto', 'calendarioComprasView()', 'compras'],
    ['Cómo salió cada compra (por vendedor)', 'comprasPorVendedorView()', 'compras'],
  ], { plegado: true, ico: 'autos', aviso: nMant && puedeVer('mantenimiento') ? nMant + ' de mantenimiento' : '' });
  const cobros = !canVerFinanzas() ? [] : [
    ['Cruzar con el resumen de Mercado Pago o del banco', "goMas('cruce')", 'cobros'],
    ['Inicio de los contratos (desde cuándo se cuenta la deuda)', 'inicioContratosView()', 'cobros'],
    ['Corregir montos cargados sin los ceros', 'corregirMontosView()', 'cobros'],
    ['Exportación para el contador (mensual)', 'contadorForm()', 'cobros'],
    ['Cargar deuda a un chofer (adelanto, daños, franquicia…)', 'cargarDeudaForm()', 'cobros'],
  ].concat(isAdmin() ? [['Poner las deudas en cero (empezar a cargar desde una fecha)', 'deudasCeroView()', 'cobros'], ['Facturación electrónica (ARCA)', 'arcaForm()', 'cobros'], ['Cierre de mes', 'cierreMesView()', 'cobros']] : []);
  const finanzas = [
    ['Caja chica del equipo', "cajaChicaView('')", 'cajachica'],
  ].concat(canVerFinanzas() ? [['Resultado por mes (lo que entró, lo que salió y lo que quedó)', "goMas('resultadomes')", 'reportes'], ['Depósitos en custodia (la plata de los choferes)', "goMas('depositos')", 'reportes'], ['Patrimonio de la empresa', 'patrimonioView()']].concat(featureOculta('autoseguro') ? [] : [['Fondo de autoseguro', 'autoseguroForm()']]) : []);
  h += grupo('Cobros y finanzas', conPalabras('Cobros y facturación', cobros).concat(conPalabras('Finanzas', finanzas)), { plegado: true, ico: 'finanzas' });
  const analisis = [
    ['Tablero semanal por auto', "goMas('tablero')", 'reportes'],
    ['Reporte personalizado', 'reportePersonalizadoForm()', 'reportes'],
    ['Cobranza de la semana (meta)', 'metaSemanalView()', 'reportes'],
    ['Metas de la flota', 'metasForm()', 'reportes'],
    ...(featureOculta('chequeo') ? [] : [['Chequeo trimestral del negocio (IA)', 'chequeoView()', 'reportes']]),
    ['Cuánto tardás en resolver cada cosa', 'tiemposRespuestaView()', 'reportes'],
    ['Km de la flota por semana', 'kmFlotaView()', 'reportes'],
    ['Services hechos a tiempo', 'servicesATiempoView()', 'reportes'],
    ['Cuánto duran los choferes (edad y experiencia)', 'duracionChoferesView()', 'reportes'],
    ['Pantalla para la oficina (TV)', 'pantallaOficina()', 'reportes'],
  ].concat(canVerFinanzas() ? [['Rendimiento de las financiaciones', 'rankingFinanciacionesView()', 'reportes']] : []);
  const herramientas = [
    ['Tareas y recordatorios (del equipo)', 'recordatoriosView()'],
    ['Agenda semanal (entregas, devoluciones, services y VTV)', 'agendaSemanalView()'],
    ['Agenda de hoy y mañana', 'agendaView()'],
    ['Simulador de financiación', 'simuladorFinanciacionForm()', 'herramientas'],
    ['Calculadora: financiar vs. alquilar', 'calculadoraForm()', 'herramientas'],
    ['Calculadora: ROI antes de comprar', 'roiAutoForm()', 'herramientas'],
    ['Simular un aumento general de la flota', 'escenarioFlotaForm()', 'herramientas'],
    ['Comparar autos', 'compararAutosForm()', 'herramientas'],
    ['Protocolo de emergencia', 'protocoloEmergenciaForm()'],
  ].concat(isAdmin() && !featureOculta('desafios') ? [['Desafío del mes', 'desafioMesForm()']] : []).concat([
    ['Glosario (qué significa cada cosa)', 'glosarioView()'],
    ['Modo práctica (datos de ejemplo, para aprender)', 'entrarPractica()'],
    ['Novedades de la app', 'mostrarNovedades()'],
  ]);
  const comunicacion = [
    ['Mensaje a todos los choferes', 'mensajeATodosForm()', 'comunicacion'],
    ['Mensajes programados por WhatsApp', 'mensajesProgramadosView()', 'comunicacion'],
    ['Mensaje de bienvenida', 'bienvenidaConfigForm()', 'comunicacion'],
    ['Premio por referido', 'referidosView()', 'comunicacion'],
    ['Portal del chofer: ajustes', 'portalAjustesForm()', 'comunicacion'],
    ['Guías para el chofer (portal)', 'guiasView()', 'comunicacion'],
  ].concat(isAdmin() ? [['Tablón de anuncios (portal del chofer)', 'anunciosForm()', 'comunicacion']] : []).concat([
    ['Página de la empresa (web)', 'sitioEmpresaForm()', 'comunicacion'],
  ]);
  h += grupo('Mensajes y herramientas', conPalabras('Comunicación', comunicacion).concat(conPalabras('Herramientas', herramientas), conPalabras('Análisis', analisis)), { plegado: true, ico: 'mensajes' });
  const admin = (isAdmin() || nPend ? [['Gastos para aprobar', 'aprobacionesView()', '', '', '', nPend ? String(nPend) : '']] : [])
    .concat([['Copia de seguridad', "goMas('backup')"], ['Salud de los datos', "goMas('saluddatos')"], ['Google (Calendar, Sheets, Drive)', "goMas('google')"]])
    .concat(isAdmin() ? [['Usuarios y permisos', 'usuariosView()'], ['Auditoría', 'auditoriaView()'], ...(featureOculta('bitacoraDecisiones') ? [] : [['Bitácora de decisiones', 'bitacoraView()']]),['Modelo de contrato (versión y cláusulas)', 'modeloContratoForm()'], ['Errores de la app', 'erroresView()'], ['Cargas del bot que fallaron', 'cargasBotView()'], ['Revisar instalación (qué falta configurar)', 'revisarInstalacion()']] : [])
    .concat([['Papelera (lo borrado en los últimos 30 días)', 'papeleraView()']]);
  h += grupo('Administración', admin, { plegado: true, ico: 'admin', aviso: nPend ? nPend + ' para aprobar' : '' });
  // Revisar y ordenar datos: lo que se usa de vez en cuando para corregir o completar datos.
  if (menu.ordenar.length) h += grupo('Revisar y ordenar datos', menu.ordenar, { plegado: true, ico: 'ordenar' });
  h += '</div></section><section class="seccion mas-extra"><div class="sec-cab"><div class="sec-t">Preferencias</div><span class="der">En este dispositivo</span></div><div class="card lista">' +
    (canVerFinanzas() ? '<div class="fila ctl"><div class="t">Ver los montos en</div>' + selectorMonedaVista() + '</div>' : '') +
    '<div class="fila ctl"><div class="t">Tamaño de letra</div><div class="moneda-vista letra-vista" role="group" aria-label="Tamaño de letra">' +
    TAMANOS_LETRA.map(([k, l]) => '<button type="button" class="' + (tamanoLetra() === k ? 'on' : '') + '" aria-pressed="' + (tamanoLetra() === k) + '" onclick="elegirLetra(\'' + k + '\');render()">' + l + '</button>').join('') + '</div></div></div></section>';
  const correo = esc(S.user && S.user.email || '');
  h += grupo('Cuenta', [['Cambiar mi contraseña', 'cambiarMiContrasenaForm()'], ['Cerrar mi sesión en todos los dispositivos', 'cerrarSesionGlobal()'], ['Cerrar sesión', 'logout()']], { der: correo });
  const ver = typeof __VERSION__ !== 'undefined' ? __VERSION__ : '';
  h += '<section class="seccion mas-pie mas-extra"><div class="sec-cab"><div class="sec-t">La app</div><span class="der">' + (ver ? 'Versión del ' + esc(ver.slice(8, 10) + '/' + ver.slice(5, 7) + ' ' + ver.slice(11)) : 'Versión actual') + '</span></div><div class="card lista">' +
    '<button type="button" class="fila tap" onclick="go(\'panel\');setTimeout(()=>recorridoApp(true),300)"><span class="t">Cómo usar la app</span>' + flecha() + '</button>' +
    '<button type="button" class="fila tap" onclick="buscarActualizacion()"><span class="t">Buscar actualización</span>' + flecha() + '</button>' + filaHerramientas() + '</div></section>';
  return '<div class="mas-menu">' + h + '</div>';
}
