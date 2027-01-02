// Direcciones de la app: cada sección tiene la suya y el botón Atrás del navegador funciona.
//   /                      Panel
//   /autos                 Autos          /autos/AF127DW   ficha del auto (por patente)
//   /choferes              Choferes       /choferes/<id>   ficha del chofer
//   /cobros  /multas
//   /vencimientos          Documentación  /vencimientos/pagos  /vencimientos/otros
//   /mas                   Más            /mas/<sección>   (mantenimiento, reportes, panol, …)
// El portal del chofer, la postulación y la página de la empresa siguen con # (#/portal/…), como siempre.
import { salirDeAjustes, hayCambiosAjustes } from './ajustes-cambios.js';
import { S, ui } from './state.js';
import { pestanaValida } from './vencimientos.js';

const TAB_A_RUTA = { panel: '', autos: 'autos', choferes: 'choferes', cobros: 'cobros', venc: 'vencimientos', mas: 'mas' };
const RUTA_A_TAB = Object.fromEntries(Object.entries(TAB_A_RUTA).map(([k, v]) => [v, k]));
const MAS_A_RUTA = { stock: 'panol', saluddatos: 'salud-de-los-datos', paracorregir: 'para-corregir', backup: 'copia-de-seguridad', segurosflota: 'seguros-de-la-flota', depositos: 'depositos-en-custodia', resultadomes: 'resultado-por-mes' };
const RUTA_A_MAS = Object.fromEntries(Object.entries(MAS_A_RUTA).map(([k, v]) => [v, k]));
// Secciones que se muestran dentro de Más (no son ventanas).
export const VISTAS_MAS = ['mantenimiento', 'reportes', 'multas', 'siniestros', 'stock', 'tablero', 'ajustes', 'backup', 'saluddatos', 'paracorregir', 'google', 'cruce', 'segurosflota', 'depositos', 'resultadomes'];
const slugPatente = p => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

let aplicando = false;      // mientras se aplica una dirección (Atrás/Adelante o al abrir), no se escribe otra
let fichaAbierta = null;    // { tipo, id } de la ficha que abrió una dirección propia (con edicion, si es un chofer abierto para editar)
let cerrandoLista = false;  // el Atrás que está por llegar es el de una lista que se cerró: la pantalla ya está

// Dirección de la pantalla actual (sin ficha abierta).
export function rutaDePantalla() {
  if (ui.tab === 'mas' && ui.masView === 'multas') return '/multas';
  if (ui.tab === 'mas' && ui.masView) return '/mas/' + (MAS_A_RUTA[ui.masView] || ui.masView);
  if (ui.tab === 'venc' && pestanaValida(ui.vencTab) !== 'docs') return '/vencimientos/' + ui.vencTab;
  const r = TAB_A_RUTA[ui.tab];
  return '/' + (r || '');
}
function escribir(ruta, reemplazar, estado) {
  if (aplicando) return;
  const actual = location.pathname;
  const extra = location.search.replace(/[?&]atajo=[^&]*/, '');
  if (actual === ruta && !estado) return;
  try { history[reemplazar ? 'replaceState' : 'pushState'](estado || null, '', ruta + (extra === '?' ? '' : extra)); } catch (e) {}
}
// Se llama cada vez que cambia la pestaña o la sección de Más.
export function anotarPantalla() { if (!fichaAbierta) escribir(rutaDePantalla(), false); }

// Ficha de auto o chofer: se agrega a la historia, así Atrás la cierra.
export function anotarFicha(tipo, obj, edicion = false) {
  if (aplicando || !obj) return;
  const ruta = tipo === 'auto' ? '/autos/' + encodeURIComponent(slugPatente(obj.patente) || obj.id) : '/choferes/' + encodeURIComponent(obj.id);
  const yaEstaba = fichaAbierta && location.pathname === ruta;
  fichaAbierta = { tipo, id: obj.id, edicion };
  if (!yaEstaba) escribir(ruta, Boolean(location.pathname.match(/^\/(autos|choferes)\/./)), { ficha: true });
}
// Ventana abierta desde Más: /mas/<nombre> (cierre-de-mes, auditoria, glosario…).
export function anotarPaginaMas(slug) {
  if (aplicando || !slug) return;
  fichaAbierta = { tipo: 'mas', id: slug };
  escribir('/mas/' + slug, Boolean(location.pathname.match(/^\/mas\/./) && history.state && history.state.ficha), { ficha: true });
  // Si la acción no terminó abriendo una ventana (por ejemplo, un aviso de permisos), se vuelve a /mas.
  setTimeout(() => { if (fichaAbierta && fichaAbierta.id === slug && !document.querySelector('#modal.open')) { fichaAbierta = null; escribir('/mas', true); } }, 2500);
}
// Lista abierta encima de una pantalla (de dónde sale un total): Atrás la cierra y queda la pantalla como estaba.
export function anotarLista() {
  if (aplicando || fichaAbierta) return;
  escribir(rutaDePantalla(), true); // puede no estar al día (por ejemplo, con otra pantalla de inicio)
  fichaAbierta = { tipo: 'lista', id: '' };
  escribir(rutaDePantalla(), false, { ficha: true });
}
// La ficha (o ventana de Más) desde la que se está trabajando: { tipo, id }, o null si se partió de una pantalla.
export const fichaActual = () => fichaAbierta;
// Al cerrar la ventana de una ficha: volver a la dirección de la pantalla.
export function cerrarFicha(sinHistoria) {
  if (!fichaAbierta) return;
  const eraLista = fichaAbierta.tipo === 'lista';
  fichaAbierta = null;
  if (aplicando || sinHistoria) return;
  if (history.state && history.state.ficha) { aplicando = true; cerrandoLista = eraLista; history.back(); setTimeout(() => { aplicando = false; cerrandoLista = false; }, 300); }
  else escribir(rutaDePantalla(), true);
}

// Lee la dirección y muestra lo que corresponde (al abrir la app y con Atrás/Adelante).
export function aplicarRuta() {
  let path = location.pathname.replace(/^\/+|\/+$/g, '');
  // /reportes y /ajustes eran el Panel: ahora van a su pantalla de Más.
  if (path === 'reportes' || path === 'ajustes') {
    path = 'mas/' + path;
    try { history.replaceState(history.state, '', '/' + path + location.search); } catch (e) {}
  }
  const partes = path.split('/').map(decodeURIComponent);
  const [a, b] = partes;
  aplicando = true;
  try {
    let paginaMas = '';
    if (a === 'multas') { ui.tab = 'mas'; ui.masView = 'multas'; }
    else if (a === 'mas') {
      ui.tab = 'mas';
      const vista = b ? (RUTA_A_MAS[b] || b) : '';
      // ¿Es una sección propia de Más (reportes, mantenimiento…) o una ventana (cierre-de-mes…)?
      if (vista && !VISTAS_MAS.includes(vista)) { ui.masView = ''; paginaMas = b; } else ui.masView = vista;
    }
    else if (a in RUTA_A_TAB) { ui.tab = RUTA_A_TAB[a]; if (ui.tab !== 'mas') ui.masView = ''; if (ui.tab === 'venc') ui.vencTab = pestanaValida(b); }
    else if (!a) { ui.tab = 'panel'; }
    window.render && window.render();
    // Ficha: abrirla si la dirección la pide; cerrarla si se volvió atrás.
    let ficha = null;
    if (a === 'autos' && b) {
      const c = S.cars.find(x => slugPatente(x.patente) === slugPatente(b)) || S.cars.find(x => x.id === b);
      if (c) ficha = { tipo: 'auto', id: c.id };
    } else if (a === 'choferes' && b) {
      const d = S.drivers.find(x => x.id === b);
      if (d) ficha = { tipo: 'chofer', id: d.id };
    }
    if (paginaMas) {
      const accion = window.PAGINAS_MAS && window.PAGINAS_MAS.get(paginaMas);
      if (accion) { fichaAbierta = { tipo: 'mas', id: paginaMas }; window.ejecutarAccionMas(accion); }
      else { fichaAbierta = null; ui.masView = ''; history.replaceState(null, '', '/mas'); }
    } else if (ficha) {
      fichaAbierta = ficha;
      if (ficha.tipo === 'auto') window.carForm(ficha.id); else window.fichaChoferView(ficha.id);
    } else if (fichaAbierta || document.querySelector('#modal.open')) {
      fichaAbierta = null;
      window.closeModal && window.closeModal();
    }
  } finally { aplicando = false; }
}
let instalado = false;
export function instalarRutas() {
  if (instalado) return; instalado = true;
  window.addEventListener('popstate', () => {
    if (cerrandoLista) { cerrandoLista = false; aplicando = false; return; }
    if (fichaAbierta && fichaAbierta.tipo === 'lista') { fichaAbierta = null; window.closeModal(); return; }
    // Con cambios sin guardar en Ajustes, Atrás pregunta antes de salir.
    if (hayCambiosAjustes() && !salirDeAjustes()) { history.pushState(history.state, '', rutaDePantalla()); return; }
    aplicarRuta();
  });
}

// Al abrir la app con una dirección (ej. un link a /autos/AF127DW): una sola vez, cuando ya hay datos.
let inicialHecha = false;
export function aplicarRutaInicial() {
  if (inicialHecha) return; inicialHecha = true;
  if (location.pathname !== '/') aplicarRuta();
}
