import { salirDeAjustes, capturarAjustes, restaurarAjustes } from './ajustes-cambios.js';
import { $, esc } from './utils.js';
import { S, ui, configured } from './state.js';
import { mantenimientoVencidosCount, multasPendientesCount } from './calc.js';
import { viewSetup, viewLogin } from './session.js';
import { viewPanel } from './views/panel.js';
import { viewAutos, listAutos } from './views/autos.js';
import { viewChoferes, listChoferes } from './views/choferes.js';
import { viewCobros } from './views/cobros.js';
import { viewVenc } from './views/venc.js';
import { viewMas } from './views/mas.js';
import { listMantenimiento } from './views/mantenimiento.js';
import { listMultas } from './views/multas.js';
import { listSiniestros } from './views/siniestros.js';
import { listStock } from './views/stock.js';
import { listTablero } from './views/tablero.js';
import { queueLength } from './offline.js';
import { settings, featureOculta } from './settings.js';
import { modoConsultaActivo, modoConsultaHasta, rolSoloLectura } from './consulta.js';
import { nuevaPasada } from './memo.js';
import { guardarFiltros } from './preferencias.js';
import { enPractica } from './practica.js';
import { puedeVer, etiquetaRol } from './roles.js';
import { programarRecorrido } from './recorrido.js';
import { anotarPantalla } from './rutas.js';
import { pestanaValida, urgentesVenc } from './vencimientos.js';
import { ICONS } from './iconos.js';

// Botones que no entran en la barra del celular: ahí se llega desde Más → Todos los días.
export const NAV_SOLO_COMPU = ['cobros', 'multas'];
export function renderNav() {
  document.body.classList.toggle('sin-sesion', !configured() || !S.user);
  if (!configured() || !S.user) { $('#nav').innerHTML = ''; return; }
  const nVenc = urgentesVenc().length;
  // El globo de Más es el mismo en el celular y en la compu: ítems de mantenimiento vencidos.
  // Las multas pendientes van en el globo de Multas (en el celular, en la fila Multas de Más).
  const nMas = mantenimientoVencidosCount();
  const nMultas = multasPendientesCount();
  // Barra del celular: Inicio, Flota, Choferes, Vencimientos y Más. Mientras se ven Cobros o Multas queda marcado "Más".
  const items = [['panel', 'Inicio'], ['autos', 'Flota'], ['choferes', 'Choferes'], ['cobros', 'Cobros'], ['venc', 'Vencimientos'], ['multas', 'Multas'], ['mas', 'Más']]
    .filter(x => (x[0] !== 'cobros' || puedeVer('cobros')) && (x[0] !== 'multas' || puedeVer('multas')));
  const enMultas = ui.tab === 'mas' && ui.masView === 'multas';
  const activo = k => (k === 'multas' ? enMultas : k === 'mas' ? ui.tab === 'mas' && !enMultas : ui.tab === k);
  const boton = ([k, l]) => '<button data-nav="' + k + '" class="' + (activo(k) ? 'on' : '') + (NAV_SOLO_COMPU.includes(k) ? ' solo-compu' : '') + (k === 'mas' && (ui.tab === 'cobros' || enMultas) ? ' on-celu' : '') + '"' + (activo(k) ? ' aria-current="page"' : '') + ' onclick="' + (k === 'autos' ? "ui.filtroAutoTipo='';" : '') + (k === 'mas' ? "ui.masView='';" : '') + (k === 'multas' ? "ui.masView='multas';go('mas')" : 'go(\'' + k + '\')') + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[k] + '</svg><span class="nl">' + l + '</span>' + (k === 'venc' && nVenc ? '<span class="dot" title="Vencimientos urgentes">' + nVenc + '</span>' : '') + (k === 'multas' && nMultas ? '<span class="dot" title="Multas pendientes de pago">' + nMultas + '</span>' : '') + (k === 'mas' && nMas ? '<span class="dot" title="Ítems de mantenimiento vencidos">' + nMas + '</span>' : '') + '</button>';
  // En la compu: logo, buscador, el menú con el grupo "Control" (Vencimientos y Multas) y abajo Ajustes y el usuario.
  // En el celular solo se ve la barra de abajo (lo demás está oculto por CSS).
  const nombre = esc(settings.companyName || 'LD Rental');
  const usuario = S.user && S.user.email ? S.user.email : '';
  const cab = '<div class="nav-x nav-marca">' + (settings.companyLogo ? '<img src="' + settings.companyLogo + '" alt="" style="height:28px;max-width:40px;object-fit:contain">' : '<span class="logo-ld">LD</span>') + '<span>' + nombre + '</span></div>' +
    '<button class="nav-x nav-buscar" onclick="searchView()"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg><span>Buscar…</span></button>';
  const pie = '<div class="nav-x nav-pie"><button class="' + (ui.tab === 'mas' && ui.masView === 'ajustes' ? 'on' : '') + '" onclick="goMas(\'ajustes\')"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg><span class="nl">Ajustes</span></button>' +
    (usuario ? '<div class="nav-usuario tap" onclick="goMas(\'\')" title="Más → Cuenta"><span class="avatar chico">' + esc(usuario.slice(0, 2).toUpperCase()) + '</span><span class="nu-t"><span>' + esc(usuario) + '</span><span class="muted">' + esc(etiquetaRol()) + '</span></span></div>' : '') + '</div>';
  const antes = items.filter(x => !['venc', 'multas', 'mas'].includes(x[0])), control = items.filter(x => ['venc', 'multas'].includes(x[0])), resto = items.filter(x => x[0] === 'mas');
  $('#nav').innerHTML = cab + antes.map(boton).join('') + '<div class="nav-x nav-grupo">Control</div>' + control.map(boton).join('') + '<div class="nav-x nav-sep"></div>' + resto.map(boton).join('') + pie;
}
// `sub`: la pestaña de Vencimientos (sin ella, Documentación).
export function go(t, sub) {
  if (!salirDeAjustes()) return;
  ui.tab = t;
  if (t === 'venc') ui.vencTab = pestanaValida(sub);
  if (document.querySelector('#modal.pagina')) window.closeModal(true);
  render(); anotarPantalla(); window.scrollTo(0, 0);
}
function offlineBar() {
  const n = queueLength();
  if (navigator.onLine && !n) return '';
  return '<div class="offlinebar row between"><span>' + (!navigator.onLine ? 'Sin conexión' : 'Conectado') + (n ? ' · ' + n + ' cambio' + (n === 1 ? '' : 's') + ' por sincronizar' : '') + '</span>' +
  (navigator.onLine && n ? '<span class="tap" style="text-decoration:underline" onclick="sincronizarAhora()">Reintentar</span>' : '') + '</div>';
}
function practicaBar() {
  if (!enPractica()) return '';
  return '<div class="offlinebar practicabar row between"><span>Modo práctica: datos de ejemplo, nada se guarda</span><span class="tap" style="text-decoration:underline" onclick="salirPractica()">Salir</span></div>';
}
function consultaBar() {
  if (!modoConsultaActivo()) return '';
  const hasta = modoConsultaHasta();
  const txt = hasta ? new Date(hasta).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  if (rolSoloLectura()) return '<div class="offlinebar row between"><span>Tu usuario es de solo lectura: podés ver, no cambiar</span></div>';
  return '<div class="offlinebar row between"><span>Modo solo consulta activado' + (txt ? ' hasta ' + txt : '') + '</span></div>';
}
// No se pudo confirmar el rol: se explica por qué faltan opciones y se ofrece volver a probar.
function rolBar() {
  const sinRol = S.perfilEstado === 'ok' && !S.profile;
  if (S.perfilEstado !== 'error' && !sinRol) return '';
  return '<div class="offlinebar row between" id="rolBar" role="status"><span>' + (sinRol
    ? 'Tu usuario no tiene un rol asignado. Por seguridad no mostramos las opciones de administración: pedile a un administrador que lo revise.'
    : 'No pudimos verificar tu rol. Por seguridad no mostramos las opciones de administración.') +
  '</span><button class="btn sec sm" onclick="reintentarPerfil()">Reintentar</button></div>';
}
function syncDot() {
  const n = queueLength();
  const cls = !navigator.onLine ? 'bad' : n ? 'warn' : 'ok';
  const title = !navigator.onLine ? 'Sin conexión' : n ? n + ' cambio' + (n === 1 ? '' : 's') + ' por sincronizar (tocá para reintentar)' : 'Todo sincronizado';
  return '<span class="syncdot ' + cls + '" title="' + esc(title) + '"' + (navigator.onLine && n ? ' onclick="sincronizarAhora()"' : '') + '></span>';
}
// Nombre de la pantalla para las migas del encabezado ("LD Rental / Inicio").
const NOMBRES_TAB = { panel: 'Inicio', autos: 'Flota', choferes: 'Choferes', cobros: 'Cobros', venc: 'Vencimientos', mas: 'Más' };
const NOMBRES_MAS = { multas: 'Multas', mantenimiento: 'Mantenimiento', reportes: 'Reportes', siniestros: 'Siniestros', stock: 'Pañol', tablero: 'Tablero semanal', ajustes: 'Ajustes', backup: 'Copia de seguridad', saluddatos: 'Salud de los datos', paracorregir: 'Para corregir', google: 'Google', cruce: 'Cruce con el banco', segurosflota: 'Seguros de la flota', depositos: 'Depósitos en custodia', resultadomes: 'Resultado por mes' };
function migas() {
  const t = ui.tab === 'mas' && ui.masView ? (NOMBRES_MAS[ui.masView] ? (ui.masView === 'multas' || ui.masView === 'ajustes' ? '' : 'Más / ') + NOMBRES_MAS[ui.masView] : 'Más') : NOMBRES_TAB[ui.tab] || '';
  return '<span class="tb-brand"><span class="solo-compu-inline">' + esc(settings.companyName || 'LD Rental') + ' / </span><b class="tb-pag solo-compu-inline">' + esc(t) + '</b><span class="solo-celu-inline">' + esc(settings.companyName || 'LD Rental') + '</span>' + syncDot() + '</span>';
}
// Accesos rápidos (antes eran botones flotantes que tapaban montos): ahora van arriba a la derecha.
// En el Panel: Exportar, A cuenta y "+ Registrar cobro" como botón principal.
function accionesRapidas() {
  if (modoConsultaActivo() || featureOculta('fab')) return '';
  const claves = ((settings.fabAcciones || []).filter(k => FAB_CATALOG[k]).length ? settings.fabAcciones.filter(k => FAB_CATALOG[k]) : ['buscar', 'gasto', 'cobro']).slice(0, 3).filter(k => k !== 'buscar');
  const enPanel = ui.tab === 'panel';
  const compu = (enPanel ? '<button class="btn sec" onclick="exportCSV()">Exportar</button><button class="btn sec" onclick="payFormACuenta()">A cuenta</button>' : '') +
    claves.filter(k => !(k === 'cobro' && (ui.tab === 'cobros' || enPanel))).map(k => '<button class="btn sec" onclick="' + FAB_CATALOG[k][1] + '">' + esc(k === 'cobro' ? 'Registrar cobro' : FAB_CATALOG[k][0]) + '</button>').join('') +
    (enPanel ? '<button class="btn" onclick="payForm()">+ Registrar cobro</button>' : '');
  const celu = claves.filter(k => !(k === 'cobro' && (ui.tab === 'cobros' || enPanel))).map(k => '<button class="tb-search" onclick="' + FAB_CATALOG[k][1] + '" title="' + esc(FAB_CATALOG[k][0]) + '" aria-label="' + esc(FAB_CATALOG[k][0]) + '"><svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + FAB_CATALOG[k][2] + '</svg></button>').join('');
  return '<span class="tb-acc solo-compu-flex">' + compu + '</span><span class="row solo-celu-flex" style="gap:14px">' + celu + '</span>';
}
function topBar() {
  return '<div class="topbar">' + migas() +
  '<span class="row" style="gap:14px"><button class="tb-search" onclick="ayudaPantalla()" aria-label="Ayuda de esta pantalla" style="font:600 16px var(--fuente,inherit)">?</button><button class="tb-search solo-celu-flex" onclick="searchView()" aria-label="Buscar"><svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg></button>' + accionesRapidas() + '</span></div>';
}
const FAB_CATALOG = {
  buscar: ['Buscar', 'searchView()', '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'],
  gasto: ['Gasto rápido', 'gastoRapidoForm()', '<path d="M12 5v14M5 12h14"/>'],
  cobro: ['Cobro rápido', 'payForm()', '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>'],
  chofer: ['Buscar chofer', "ui.tab='choferes';render();window.scrollTo(0,0)", '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>'],
};
export const FAB_OPCIONES = Object.keys(FAB_CATALOG).map(k => [k, FAB_CATALOG[k][0]]);
function fabBar() {
  if (featureOculta('fab')) return '';
  const claves = (settings.fabAcciones || []).filter(k => FAB_CATALOG[k]);
  const acciones = (claves.length ? claves : ['buscar', 'gasto', 'cobro']).slice(0, 3);
  return '<div class="fab-bar" id="fabBar">' + acciones.map((k, i) => {
    const [label, action, svg] = FAB_CATALOG[k];
    const main = i === acciones.length - 1;
    const size = main ? 24 : 20;
    return '<button class="fab ' + (main ? 'main' : 'sec') + '" title="' + esc(label) + '" onclick="' + action + '"><svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + svg + '</svg></button>';
  }).join('') + '</div>';
}
let fabScrollBound = false, fabLastY = 0;
function bindFabScroll() {
  if (fabScrollBound) return;
  fabScrollBound = true;
  window.addEventListener('scroll', () => {
    const el = document.getElementById('fabBar'); if (!el) return;
    const y = window.scrollY;
    if (y > fabLastY && y > 80) el.classList.add('hide');
    else el.classList.remove('hide');
    fabLastY = y;
  }, { passive: true });
}
export function render() {
  nuevaPasada();
  guardarFiltros();
  renderNav();
  const app = $('#app');
  if (!configured()) { app.innerHTML = viewSetup(); return; }
  if (!S.user) { app.innerHTML = viewLogin(); return; }
  if (!S.ready) { app.innerHTML = '<div class="loading">Cargando tu flota…</div>'; return; }
  if (ui.tab === 'cobros' && !puedeVer('cobros')) ui.tab = 'panel';
  const aj = capturarAjustes();
  const v = ui.tab === 'panel' && S.inicioCargando
    ? '<h1>Inicio</h1><div class="loading" role="status" id="inicio_cargando">Cargando los datos de Inicio…</div>'
    : { panel: viewPanel, autos: viewAutos, choferes: viewChoferes, cobros: viewCobros, venc: viewVenc, mas: viewMas }[ui.tab]();
  app.innerHTML = practicaBar() + offlineBar() + rolBar() + consultaBar() + topBar() + v;
  renderList();
  restaurarAjustes(aj);
  programarRecorrido();
  // Si está abierta la pantalla para la oficina, que muestre los datos nuevos.
  if (document.getElementById('po') && window.refrescarPantallaOficina) window.refrescarPantallaOficina();
}
export function renderList() {
  const el = $('#list'); if (!el) return;
  if (ui.tab === 'autos') el.innerHTML = listAutos();
  if (ui.tab === 'choferes') el.innerHTML = listChoferes();
  if (ui.tab === 'mas' && ui.masView === 'mantenimiento') el.innerHTML = listMantenimiento();
  if (ui.tab === 'mas' && ui.masView === 'multas') el.innerHTML = listMultas();
  if (ui.tab === 'mas' && ui.masView === 'siniestros') el.innerHTML = listSiniestros();
  if (ui.tab === 'mas' && ui.masView === 'stock') el.innerHTML = listStock();
  if (ui.tab === 'mas' && ui.masView === 'tablero') el.innerHTML = listTablero();
}
