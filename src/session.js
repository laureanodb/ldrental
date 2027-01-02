import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { S, sb, setSb, setAs, configured } from './state.js';
import { $, val, esc } from './utils.js';
import { COLS } from './constants.js';
import { load, flushQueue, aplicarCambios, asignarColeccion } from './data.js';
import { readCachedCollections } from './offline.js';
import { render } from './nav.js';
import { toast } from './modal.js';
import { makeStorage } from './storage.js';
import { loadOwnProfile } from './roles.js';
import { iniciarAlertasSupervisor, detenerAlertasSupervisor } from './admin-alertas.js';
import { alRecibirAjustes, brandH1, cargarSettingsServidor, settings, sincronizarAjustes } from './settings.js';
import { generarGastosRecurrentes } from './recurrentes.js';
import { checkChangelog } from './changelog.js';
import { cargarDolar, cargarSerieDolar } from './dolar.js';
import { biometricRegistrado } from './biometric.js';
import { tocarDatos } from './memo.js';
import { nuevaContrasenaForm } from './forms/contrasena.js';
import { ejecutarAtajo } from './atajos.js';
import { verificarCierreForzado } from './forms/contrasena.js';
import { cargarSensibles } from './sensibles.js';
import { cargarCajaChica } from './forms/caja-chica.js';
import { enPractica, crearSbPractica, USUARIO_PRACTICA } from './practica.js';
import { aplicarRutaInicial, instalarRutas } from './rutas.js';
import { tablaFalta } from './tablas.js';
import { programarRevisionDiaria, cancelarRevisionDiaria } from './forms/para-corregir-ui.js';

export function viewSetup() {
  return '<div class="login">' + brandH1() + '<div class="card"><b>Falta configurar la conexión</b><p class="small muted">Completá VITE_SUPABASE_URL y VITE_SUPABASE_KEY en el archivo .env, con los datos de tu proyecto de Supabase.</p></div></div>';
}
// Logo arriba del formulario: el de la empresa si está cargado, si no el cuadrado "LD".
function marcaLogin() {
  const nombre = esc(settings.companyName || 'LD Rental');
  return '<div class="login-logo">' + (settings.companyLogo ? '<img src="' + settings.companyLogo + '" alt="" style="height:32px">' : '<span class="logo-ld">LD</span>') + nombre + '</div>';
}
export function viewLogin() {
  return '<div class="login">' + marcaLogin() + '<h1>Ingresar</h1><p class="sub">Ingresá con tu usuario</p>' +
  (biometricRegistrado() ? '<button class="btn block" style="margin-bottom:10px" onclick="loginConBiometria()">Entrar con huella / rostro</button><div class="small muted" style="text-align:center;margin-bottom:14px">o con tu contraseña</div>' : '') +
  '<label class="f"><span>Email</span><input id="l_email" type="email" autocomplete="username" inputmode="email" autocapitalize="none"></label>' +
  '<label class="f"><span>Contraseña</span><input id="l_pass" type="password" autocomplete="current-password" onkeydown="if(event.key===\'Enter\')doLogin()"></label>' +
  '<button class="btn block" onclick="doLogin()">Entrar</button>' +
  '<button class="btn sec block" style="margin-top:8px;border:0;background:transparent" onclick="olvideContrasena()">¿Olvidaste tu contraseña?</button>' +
  '<div id="l_err" class="small" style="color:var(--bad);margin-top:10px"></div>' +
  '<button class="btn sec block" style="margin-top:14px" onclick="entrarPractica()">Probar la app con datos de ejemplo</button>' +
  '<div class="small muted" style="text-align:center;margin-top:6px">Modo práctica: nada de lo que hagas se guarda.</div></div>';
}
export async function doLogin() {
  const email = val('l_email'), password = document.getElementById('l_pass').value;
  const err = document.getElementById('l_err');
  if (!email || !password) { err.textContent = 'Completá el email y la contraseña.'; return; }
  err.textContent = 'Entrando…'; err.style.color = 'var(--muted)';
  const r = await sb.auth.signInWithPassword({ email, password });
  if (r.error) { err.style.color = 'var(--bad)'; err.textContent = /invalid login/i.test(r.error.message) ? 'Email o contraseña incorrectos.' : r.error.message; }
}
export async function logout() {
  if (enPractica()) { await sb.auth.signOut(); return; }
  try { localStorage.removeItem('flota-biometria'); } catch (e) {}
  await sb.auth.signOut();
}
const PRIORITY_COLS = ['cars', 'drivers', 'payments'];
let vigilandoVuelta = false;
let sesionCarga = 0;
let todoCargado = false; // se leyeron todas las tablas: recién ahí se puede hacer la revisión del día
// "Reintentar" del aviso de rol sin verificar. Si ahora se pudo leer, hace también lo que al abrir se salteó por no saber
// el rol. `solo`: lo pidió la app (al volver internet), sin avisar si vuelve a fallar.
let reintentando = null;
export function reintentarPerfil(solo) {
  if (!reintentando) reintentando = volverALeerPerfil(solo).finally(() => { reintentando = null; });
  return reintentando;
}
async function volverALeerPerfil(solo) {
  await loadOwnProfile();
  if (!S.user) return;
  render();
  if (S.perfilEstado === 'error' || (S.perfilEstado === 'ok' && !S.profile)) {
    if (!solo) toast('Todavía no pudimos verificar tu rol. Fijate si tenés conexión y probá de nuevo en un rato.', 'error');
    return;
  }
  iniciarAlertasSupervisor();
  cargarSensibles().then(hay => { if (hay) render(); });
  if (todoCargado) programarRevisionDiaria(render);
}
export async function start() {
  const sesion = ++sesionCarga;
  S.ready = false; todoCargado = false;
  // Inicio espera todas las tablas: la copia local y la carga parcial pueden mostrar otros números.
  S.inicioCargando = true;
  S.profile = null; S.profilesEnabled = false; S.perfilEstado = 'cargando'; // nunca el rol de quien entró antes
  render();
  const cache = await readCachedCollections(COLS);
  COLS.forEach(c => { if (cache[c]) asignarColeccion(c, cache[c]); });
  tocarDatos();
  if (PRIORITY_COLS.every(c => S[c].length)) S.ready = true;
  render();
  await flushQueue();
  // Todas las tablas se piden juntas, así Inicio no espera dos veces.
  const restoCarga = Promise.all(COLS.filter(c => !PRIORITY_COLS.includes(c)).map(load));
  const [, ...cargadas] = await Promise.all([loadOwnProfile().then(render), ...PRIORITY_COLS.map(load)]);
  S.ready = true; render();
  aplicarRutaInicial();
  checkChangelog();
  ejecutarAtajo();
  iniciarAlertasSupervisor();
  const ajustesCarga = cargarSettingsServidor().then(changed => { if (changed) render(); verificarCierreForzado(); });
  cargarSensibles().then(hay => { if (hay) render(); });
  cargarCajaChica().then(() => render()).catch(() => {}); // Inicio puede mostrar la caja
  // Una vez por mes, probar sola la última copia automática (cuando ya cargó todo).
  setTimeout(() => import('./forms/prueba-copia.js').then(m => m.pruebaMensualCopia()).then(hizo => { if (hizo) render(); }).catch(() => {}), 60000);
  if (!vigilandoVuelta) {
    vigilandoVuelta = true;
    alRecibirAjustes(render);
    window.addEventListener('online', () => {
      if (!S.user) return;
      sincronizarAjustes();
      if (S.perfilEstado === 'error') reintentarPerfil(true);
    });
    // Al volver a la app: ajustes nuevos (cierres de sesión, meses cerrados) y cambios para revisar.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !S.user) return;
      cargarSettingsServidor().then(changed => { if (changed) render(); verificarCierreForzado(); });
      cargarSensibles().then(hay => { if (hay) render(); });
      cargarSerieDolar().then(cambio => { if (cambio) render(); });
    });
  }
  cargarDolar().then(() => render());
  cargarSerieDolar().then(cambio => { if (cambio) render(); }); // por detrás: la app no la espera
  Promise.all([restoCarga, ajustesCarga]).then(([r]) => {
    if (sesion !== sesionCarga) return;
    S.inicioCargando = false;
    render();
    // La revisión del día va al final, con todo cargado: si una tabla no se pudo leer, saldrían avisos falsos.
    const completo = todoCargado = cargadas.concat(r).every(Boolean);
    generarGastosRecurrentes().finally(() => { if (completo) programarRevisionDiaria(render); });
    suscribirEnVivo();
  });
  vigilarVuelta();
}
function suscribirEnVivo() {
  if (S.chan || !sb) return;
  // Una tabla que no existe (por ejemplo depositos, si falta el script) no se escucha: si no, el canal entero falla.
  const cols = COLS.filter(c => !tablaFalta(c));
  if (!cols.length) return;
  S.chan = sb.channel('flota');
  // Los cambios en vivo se juntan unos milisegundos y se aplican directo,
  // sin volver a descargar la tabla entera (salvo que el aviso venga incompleto).
  const cola = {}; let timer = null;
  const procesar = async () => {
    timer = null;
    const lotes = Object.assign({}, cola); Object.keys(cola).forEach(k => delete cola[k]);
    let redibujar = false;
    for (const c of Object.keys(lotes)) {
      const r = aplicarCambios(c, lotes[c]);
      if (r === 'recargar') { await load(c); redibujar = true; } else if (r) redibujar = true;
    }
    if (redibujar && S.chan) render();
  };
  cols.forEach(c => S.chan.on('postgres_changes', { event: '*', schema: 'public', table: c }, payload => {
    (cola[c] = cola[c] || []).push(payload);
    if (!timer) timer = setTimeout(procesar, 250);
  }));
  S.chan.subscribe();
}
/* Con el celular bloqueado se pueden perder avisos en vivo: si la app estuvo
   más de 2 minutos en segundo plano, al volver se actualiza todo por detrás. */
let vigilando = false, ocultaDesde = 0;
function vigilarVuelta() {
  if (vigilando) return;
  vigilando = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { ocultaDesde = Date.now(); return; }
    if (!ocultaDesde || Date.now() - ocultaDesde < 120000 || !S.user || !S.ready || !navigator.onLine) return;
    ocultaDesde = 0;
    flushQueue().then(() => Promise.all(COLS.map(load))).then(r => { render(); if (r.every(Boolean)) programarRevisionDiaria(render); });
  });
}
export function stop() {
  sesionCarga++;
  S.inicioCargando = false;
  if (S.chan) { try { sb.removeChannel(S.chan); } catch (e) {} S.chan = null; }
  detenerAlertasSupervisor(); cancelarRevisionDiaria();
  COLS.forEach(c => S[c] = []); S.pendientes = { gastos: [], mantenimientos: [] }; S.ready = false; S.profile = null; S.profilesEnabled = false; S.perfilEstado = 'cargando'; todoCargado = false;
}

export async function init() {
  instalarRutas();
  render();
  if (enPractica()) {
    // Modo práctica: base de datos falsa en memoria, con datos de ejemplo.
    try { localStorage.removeItem('flota-settings-practica'); } catch (e) {}
    setSb(crearSbPractica()); setAs(makeStorage());
    S.user = USUARIO_PRACTICA; start(); return;
  }
  if (!configured()) return;
  // Si se entra con el link de "olvidé mi contraseña", hay que pedir la nueva.
  // Se mira antes de crear el cliente, que limpia la dirección al leer el link.
  let recuperando = /type=recovery/.test(location.hash + location.search);
  setSb(createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }));
  setAs(makeStorage());
  // Access token por vencer: no cargar datos hasta que el refresh termine.
  // Si el refresh responde 400 (token viejo), Supabase cierra la sesión y se muestra el login, sin pegarle a las tablas.
  const porVencer = s => { const exp = s && s.expires_at; return Boolean(exp && exp * 1000 < Date.now() + 20000); };
  let arranco = false;
  const arrancar = session => {
    const u = session && session.user;
    if (!u) { if (arranco) { arranco = false; stop(); } S.user = null; render(); return; }
    const mismo = arranco && S.user && S.user.id === u.id;
    S.user = u;
    if (!mismo) { arranco = true; setTimeout(() => start(), 0); }
  };
  const g = await sb.auth.getSession();
  const inicial = g.data && g.data.session;
  if (inicial && !porVencer(inicial)) arrancar(inicial);
  else if (!inicial) render();
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') recuperando = true;
    if (ev === 'SIGNED_OUT') { arrancar(null); return; }
    if (ev === 'INITIAL_SESSION' && porVencer(session)) return;
    if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN' || ev === 'TOKEN_REFRESHED' || ev === 'USER_UPDATED') arrancar(session);
    if (recuperando && session && session.user) { recuperando = false; setTimeout(nuevaContrasenaForm, 600); }
  });
  if (recuperando && S.user) { recuperando = false; setTimeout(nuevaContrasenaForm, 600); }
}
