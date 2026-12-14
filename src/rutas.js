// Direcciones de la app: cada sección tiene la suya y el botón Atrás del navegador funciona.
//   /                      Panel
//   /autos                 Autos          /autos/AF127DW   ficha del auto (por patente)
//   /choferes              Choferes       /choferes/<id>   ficha del chofer
//   /cobros  /vencimientos /multas
//   /mas                   Más            /mas/<sección>   (mantenimiento, reportes, panol, …)
// El portal del chofer, la postulación y la página de la empresa siguen con # (#/portal/…), como siempre.
import { S, ui } from './state.js';

const TAB_A_RUTA = { panel: '', autos: 'autos', choferes: 'choferes', cobros: 'cobros', venc: 'vencimientos', mas: 'mas' };
const RUTA_A_TAB = Object.fromEntries(Object.entries(TAB_A_RUTA).map(([k, v]) => [v, k]));
const MAS_A_RUTA = { stock: 'panol', saluddatos: 'salud-de-los-datos', backup: 'copia-de-seguridad' };
const RUTA_A_MAS = Object.fromEntries(Object.entries(MAS_A_RUTA).map(([k, v]) => [v, k]));
const slugPatente = p => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

let aplicando = false;      // mientras se aplica una dirección (Atrás/Adelante o al abrir), no se escribe otra
let fichaAbierta = null;    // { tipo, id } de la ficha que abrió una dirección propia

// Dirección de la pantalla actual (sin ficha abierta).
export function rutaDePantalla() {
  if (ui.tab === 'mas' && ui.masView === 'multas') return '/multas';
  if (ui.tab === 'mas' && ui.masView) return '/mas/' + (MAS_A_RUTA[ui.masView] || ui.masView);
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
export function anotarFicha(tipo, obj) {
  if (aplicando || !obj) return;
  const ruta = tipo === 'auto' ? '/autos/' + encodeURIComponent(slugPatente(obj.patente) || obj.id) : '/choferes/' + encodeURIComponent(obj.id);
  const yaEstaba = fichaAbierta && location.pathname === ruta;
  fichaAbierta = { tipo, id: obj.id };
  if (!yaEstaba) escribir(ruta, Boolean(location.pathname.match(/^\/(autos|choferes)\/./)), { ficha: true });
}
// Al cerrar la ventana de una ficha: volver a la dirección de la pantalla.
export function cerrarFicha() {
  if (!fichaAbierta) return;
  fichaAbierta = null;
  if (aplicando) return;
  if (history.state && history.state.ficha) { aplicando = true; history.back(); setTimeout(() => { aplicando = false; }, 300); }
  else escribir(rutaDePantalla(), true);
}

// Lee la dirección y muestra lo que corresponde (al abrir la app y con Atrás/Adelante).
export function aplicarRuta() {
  const partes = location.pathname.replace(/^\/+|\/+$/g, '').split('/').map(decodeURIComponent);
  const [a, b] = partes;
  aplicando = true;
  try {
    if (a === 'multas') { ui.tab = 'mas'; ui.masView = 'multas'; }
    else if (a === 'mas') { ui.tab = 'mas'; ui.masView = b ? (RUTA_A_MAS[b] || b) : ''; }
    else if (a in RUTA_A_TAB) { ui.tab = RUTA_A_TAB[a]; if (ui.tab !== 'mas') ui.masView = ''; }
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
    if (ficha) {
      fichaAbierta = ficha;
      if (ficha.tipo === 'auto') window.carForm(ficha.id); else window.driverForm(ficha.id);
    } else if (fichaAbierta || document.querySelector('#modal.open')) {
      fichaAbierta = null;
      window.closeModal && window.closeModal();
    }
  } finally { aplicando = false; }
}
let instalado = false;
export function instalarRutas() {
  if (instalado) return; instalado = true;
  window.addEventListener('popstate', () => aplicarRuta());
}

// Al abrir la app con una dirección (ej. un link a /autos/AF127DW): una sola vez, cuando ya hay datos.
let inicialHecha = false;
export function aplicarRutaInicial() {
  if (inicialHecha) return; inicialHecha = true;
  if (location.pathname !== '/') aplicarRuta();
}
