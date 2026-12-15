import { salirDeAjustes, capturarAjustes, restaurarAjustes } from './ajustes-cambios.js';
import { $, esc } from './utils.js';
import { S, ui, configured } from './state.js';
import { urgent, mantenimientoVencidosCount, multasPendientesCount } from './calc.js';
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
import { puedeVer } from './roles.js';
import { programarRecorrido } from './recorrido.js';
import { anotarPantalla } from './rutas.js';

const ICONS = {
  panel: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 8h6V4h-6z"/>',
  autos: '<path d="M5 16v-4l2-5h10l2 5v4M3 16h18M7 19v-3M17 19v-3M7.5 12h9"/>',
  choferes: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  cobros: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v.01M18 15v.01"/>',
  venc: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16M12 13v3l2 1"/>',
  multas: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  mas: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
};
export function renderNav() {
  document.body.classList.toggle('sin-sesion', !configured() || !S.user);
  if (!configured() || !S.user) { $('#nav').innerHTML = ''; return; }
  const n = urgent().length;
  const nMas = mantenimientoVencidosCount() + multasPendientesCount();
  const nMultas = multasPendientesCount();
  // Multas va directo a Más → Multas. Solo en el menú de la izquierda (compu): en el celular la barra de abajo no tiene lugar.
  const items = [['panel', 'Panel'], ['autos', 'Autos'], ['choferes', 'Choferes'], ['cobros', 'Cobros'], ['venc', 'Vencimientos'], ['multas', 'Multas'], ['mas', 'Más']]
    .filter(x => (x[0] !== 'cobros' || puedeVer('cobros')) && (x[0] !== 'multas' || puedeVer('multas')));
  const activo = k => (k === 'multas' ? ui.tab === 'mas' && ui.masView === 'multas' : k === 'mas' ? ui.tab === 'mas' && ui.masView !== 'multas' : ui.tab === k);
  $('#nav').innerHTML = items.map(([k, l]) => '<button class="' + (activo(k) ? 'on' : '') + (k === 'multas' ? ' solo-compu' : '') + '" onclick="' + (k === 'autos' ? "ui.filtroAutoTipo='';" : '') + (k === 'mas' ? "ui.masView='';" : '') + (k === 'multas' ? "ui.masView='multas';go('mas')" : 'go(\'' + k + '\')') + '"><svg viewBox="0 0 24 24">' + ICONS[k] + '</svg>' + l + (k === 'venc' && n ? '<span class="dot">' + n + '</span>' : '') + (k === 'multas' && nMultas ? '<span class="dot">' + nMultas + '</span>' : '') + (k === 'mas' && nMas ? '<span class="dot solo-celu">' + nMas + '</span>' : '') + (k === 'mas' && nMas - nMultas > 0 && puedeVer('multas') ? '<span class="dot solo-compu">' + (nMas - nMultas) + '</span>' : '') + (k === 'mas' && nMas && !puedeVer('multas') ? '<span class="dot solo-compu">' + nMas + '</span>' : '') + '</button>').join('');
}
export function go(t) {
  if (!salirDeAjustes()) return;
  ui.tab = t;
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
function syncDot() {
  const n = queueLength();
  const cls = !navigator.onLine ? 'bad' : n ? 'warn' : 'ok';
  const title = !navigator.onLine ? 'Sin conexión' : n ? n + ' cambio' + (n === 1 ? '' : 's') + ' por sincronizar (tocá para reintentar)' : 'Todo sincronizado';
  return '<span class="syncdot ' + cls + '" title="' + esc(title) + '"' + (navigator.onLine && n ? ' onclick="sincronizarAhora()"' : '') + '></span>';
}
function topBar() {
  return '<div class="topbar"><span class="tb-brand">' + esc(settings.companyName || 'LD Rental') + syncDot() + '</span>' +
  '<span class="row" style="gap:18px"><button class="tb-search" onclick="ayudaPantalla()" aria-label="Ayuda de esta pantalla" style="font:700 17px system-ui">?</button><button class="tb-search" onclick="searchView()" aria-label="Buscar"><svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg></button></span></div>';
}
const FAB_CATALOG = {
  buscar: ['Buscar', 'searchView()', '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'],
  gasto: ['Gasto rápido', 'gastoGeneralForm()', '<path d="M12 5v14M5 12h14"/>'],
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
  const v = { panel: viewPanel, autos: viewAutos, choferes: viewChoferes, cobros: viewCobros, venc: viewVenc, mas: viewMas }[ui.tab]();
  app.innerHTML = practicaBar() + offlineBar() + consultaBar() + topBar() + v + (modoConsultaActivo() ? '' : fabBar());
  if (!modoConsultaActivo()) bindFabScroll();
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
