import { esc } from './utils.js';
import { sb } from './state.js';
import { isAdmin, modoConsultaActivo } from './consulta.js';
import { toast } from './toast.js';
import { FEATURES_OCULTAS_POR_DEFECTO } from './constants.js';
import { esTablaFaltante } from './tablas.js';
import { isNetworkError } from './offline.js';
import { juntarAjuste, nombresAjustes } from './settings-juntar.js';
import { igual } from '../supabase/functions/_shared/historial-cambios.js';

import { enPractica } from './practica.js';
const KEY = enPractica() ? 'flota-settings-practica' : 'flota-settings';
const PORTAL_KEYS = ['companyName', 'companyLogo', 'companyPhone', 'telefonoEmergencia', 'protocoloEmergencia', 'anuncios', 'tipoDolar', 'dolarPrecio', 'dolarManual', 'pagoAlias', 'pagoCbu', 'pagoTitular', 'pagoCuit', 'pagoBanco', 'pagoNota'];
export const SYNC_KEYS = PORTAL_KEYS.concat(['notaInterna', 'autoseguroFondo', 'desafioMes', 'desafiosMes', 'indiceSaludHistorial', 'kitsPanol', 'inventariosPanol', 'panolCoberturaDias', 'bitacoraDecisiones', 'metasFlota', 'aprobacionUmbral', 'valorHoraMecanico', 'panolMargenPct', 'mensajesProgramados', 'candidatosCompra', 'checklistsTrabajo', 'gpsZonas', 'chequeosNegocio', 'papelera', 'compraCajaHoy', 'compraPrecioObjetivo', 'ventaGananciaAnualPct', 'gpsConfig', 'multasJurisdicciones', 'multasConsultaDias', 'patenteLugares', 'patenteConsultaDias', 'referidoSemanas', 'cajaChica', 'patrimonioHistorial', 'patrimonioCaja', 'patrimonioDeudas', 'bienvenidaTexto', 'bienvenidaReglas', 'guiasChofer', 'fichasModelo', 'sitioEmpresa', 'mesesCerrados', 'mesesCerradosPor', 'cierresSesion', 'docNumeros', 'portalBaseUrl', 'colorPortal', 'portalVigenciaDias', 'soporteHorario', 'soporteTel', 'terminosPortal', 'permisosSecciones', 'pruebaCopia', 'contratoModelo', 'arca', 'featuresMostradas', 'avisosErrores']);
// Los que solo cambia un administrador, venga de donde venga el guardado. `avisosErrores` no tiene valor de fábrica: si falta, está apagado.
const SOLO_ADMIN = ['avisosErrores'];
const puedeCambiar = k => !SOLO_ADMIN.includes(k) || isAdmin();
const DEFAULTS = { papelera: [], mensajesProgramados: [], candidatosCompra: [], checklistsTrabajo: [], gpsZonas: [], chequeosNegocio: [], bitacoraDecisiones: [], metasFlota: [], aprobacionUmbral: 0, valorHoraMecanico: 0, panolMargenPct: 30, kitsPanol: [], inventariosPanol: [], panolCoberturaDias: 30, tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0, pagoAlias: '', pagoCbu: '', pagoTitular: '', pagoCuit: '', pagoBanco: '', pagoNota: '', avisoWarn: 15, avisoSoft: 30, depositoAvisoPct: 50, multaUmbral: 500000, multaPlazoDias: 7, kmSemanaEsperado: 1500, fotoControlDias: 30, companyName: 'LD Rental', companyLogo: '', companyPhone: '', bonoSemanas: 8, riesgoSemanas: 2, multaRecargoPct: 10, puntosLimite: 20, puntosVigenciaMeses: 24, autoParadoDias: 14, cobroEdicionDias: 30, almacenamientoAvisoMB: 800, telefonoEmergencia: '', protocoloEmergencia: '', anuncios: [], notaInterna: '', vigenciaContratoAlquilerMeses: 12, vigenciaContratoFinanciadoMeses: 12, autoseguroFondo: [], autoseguroCostoEstimadoMensual: 0, autoseguroUmbralAviso: 0, desafioMes: null, desafiosMes: [], featuresOcultas: [], featuresMostradas: [],fabAcciones: ['buscar', 'gasto', 'cobro'], indiceSaludHistorial: [], pesoIndiceAlDia: 40, pesoIndiceUrgentes: 30, pesoIndiceUtilizacion: 30, panelKpis: ['cobrado', 'esperado', 'deuda', 'saldoFin', 'autosCalle', 'vencUrgentes', 'autosDisponibles'] };
const CAR_ICON = '<svg viewBox="0 0 24 24" style="width:26px;height:26px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;vertical-align:-5px;margin-right:8px"><path d="M5 16v-4l2-5h10l2 5v4M3 16h18M7 19v-3M17 19v-3M7.5 12h9"/></svg>';

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? Object.assign({}, DEFAULTS, JSON.parse(raw)) : Object.assign({}, DEFAULTS);
  } catch (e) { return Object.assign({}, DEFAULTS); }
}

export const settings = read();

/* Ajustes compartidos entre celulares: la fila 'main' de app_settings, con control de versión como save() (data.js).
   Solo se sube lo que cambió este celular, y solo si la fila sigue siendo la que se conocía; si otro guardó en el
   medio, se relee, se junta clave por clave (ver settings-juntar.js) y se prueba de nuevo.
   - conocidos: lo último que se vio en el servidor de cada clave (antes de la primera lectura, lo guardado acá).
   - pendientes: { clave: { antes, ts } }, lo que cambió acá y todavía no subió. Queda en el celular, así un cambio
     hecho sin conexión no se pierde al cerrar la app.
   - servidor: { cliente, fila }, la última fila leída (fila null: todavía no existe); null si hay que releerla. */
const CLAVE_PEND = KEY + '-pendientes';
const FECHAS = '_cambios'; // dentro de data: cuándo se cambió cada clave, para saber cuál cambio es el más nuevo
const INTENTOS = 5;
const copia = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const conocidos = read();
const pendientes = leerPendientes();
const hayPendientes = () => Object.keys(pendientes).length > 0;
let servidor = null, syncTimer = null, turno = Promise.resolve(), avisarCambio = () => {};

function leerPendientes() {
  if (enPractica()) return {};
  try { return JSON.parse(localStorage.getItem(CLAVE_PEND) || '{}') || {}; } catch (e) { return {}; }
}
function guardarLocal() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
  if (enPractica()) return;
  try {
    if (hayPendientes()) localStorage.setItem(CLAVE_PEND, JSON.stringify(pendientes)); else localStorage.removeItem(CLAVE_PEND);
  } catch (e) {}
}
// Leer y subir van de a uno: una lectura vieja que llega tarde no tiene que pisar lo recién subido.
const enTurno = f => { const r = turno.then(f); turno = r.catch(() => {}); return r; };
// Para redibujar cuando, al guardar, entran cambios de otra persona.
export function alRecibirAjustes(f) { avisarCambio = f; }

// Pasa a este celular lo leído del servidor, sin perder lo que todavía no subió. Devuelve si cambió algo.
function recibir(data, updatedAt, choques) {
  let cambio = false;
  SYNC_KEYS.forEach(k => {
    const suyo = data[k], p = pendientes[k];
    let valor = suyo;
    if (p) {
      const ganaMio = p.ts >= (Date.parse((data[FECHAS] || {})[k] || updatedAt) || 0);
      const r = juntarAjuste(k, p.antes, suyo, settings[k], ganaMio);
      valor = r.valor;
      if (r.choque) { choques.mio.delete(k); choques.suyo.delete(k); choques[ganaMio ? 'mio' : 'suyo'].add(k); }
      if (suyo !== undefined && igual(valor, suyo)) delete pendientes[k]; else p.antes = copia(suyo);
    }
    if (suyo !== undefined) conocidos[k] = copia(suyo);
    if (valor === undefined) return;
    if (!igual(valor, settings[k])) cambio = true;
    settings[k] = copia(valor);
  });
  return cambio;
}
async function leer(cliente, choques) {
  const r = await cliente.from('app_settings').select('data,updated_at').eq('id', 'main').maybeSingle();
  if (r.error) return { error: r.error };
  const fila = r.data ? { data: copia(r.data.data) || {}, updated_at: r.data.updated_at } : null;
  servidor = { cliente, fila };
  const cambio = fila ? recibir(fila.data, fila.updated_at, choques) : false;
  if (fila) guardarLocal();
  return { fila, cambio };
}
// Un intento de subir lo pendiente. Devuelve 'ok', 'cambio' (otro guardó en el medio) o { error }.
async function subir(cliente) {
  const fila = servidor.fila, ahora = new Date().toISOString();
  const data = Object.assign({}, fila && fila.data);
  // Lo que el servidor todavía no tiene se completa con lo de este celular.
  SYNC_KEYS.forEach(k => { if (data[k] === undefined && settings[k] !== undefined && puedeCambiar(k)) data[k] = copia(settings[k]); });
  const subidas = Object.keys(pendientes).map(k => ({ k, valor: copia(settings[k]), ts: pendientes[k].ts }));
  data[FECHAS] = Object.assign({}, data[FECHAS]);
  subidas.forEach(x => { data[x.k] = x.valor; data[FECHAS][x.k] = new Date(x.ts).toISOString(); });
  const tabla = cliente.from('app_settings');
  let r;
  if (fila) {
    const q = tabla.update({ data, updated_at: ahora }).eq('id', 'main');
    r = await (fila.updated_at ? q.eq('updated_at', fila.updated_at) : q.is('updated_at', null)).select('id,updated_at');
  } else r = await tabla.upsert({ id: 'main', data, updated_at: ahora }, { onConflict: 'id', ignoreDuplicates: true }).select('id,updated_at');
  if (r.error) return { error: r.error };
  if (!r.data || !r.data.length) return 'cambio';
  servidor = { cliente, fila: { data: copia(data), updated_at: r.data[0].updated_at || ahora } };
  SYNC_KEYS.forEach(k => { if (data[k] !== undefined) conocidos[k] = copia(data[k]); });
  // Si mientras subía se volvió a cambiar algo, eso sigue pendiente.
  subidas.forEach(x => { if (igual(settings[x.k], x.valor)) delete pendientes[x.k]; else pendientes[x.k].antes = copia(x.valor); });
  guardarLocal();
  return 'ok';
}
const sinChoques = () => ({ mio: new Set(), suyo: new Set() });
function avisarChoques({ mio, suyo }) {
  const partes = [];
  if (mio.size) partes.push('Otra persona cambió lo mismo (' + nombresAjustes(mio) + '): quedó tu cambio, que es el más nuevo.');
  if (suyo.size) partes.push('Otra persona cambió lo mismo después que vos (' + nombresAjustes(suyo) + '): quedó lo de esa persona.');
  if (partes.length) toast(partes.join(' '), suyo.size ? 'error' : 'ok');
}
async function sincronizar() {
  const cliente = sb; // puede cambiar mientras se guarda
  if (!cliente || !hayPendientes() || modoConsultaActivo() || navigator.onLine === false) return;
  const choques = sinChoques();
  let entraron = false, caidas = 0, resultado = null;
  for (let intento = 0; intento < INTENTOS; intento++) {
    if (intento > 1) await new Promise(ok => setTimeout(ok, 20 + Math.random() * 150));
    try {
      if (!servidor || servidor.cliente !== cliente) {
        const leido = await leer(cliente, choques);
        if (leido.error) { resultado = leido; break; }
        entraron = leido.cambio || entraron;
        if (!hayPendientes()) { resultado = 'ok'; break; } // el servidor ya quedó como corresponde
      }
      resultado = await subir(cliente);
      if (resultado !== 'cambio') break;
    } catch (e) { resultado = null; if (++caidas > 1) break; } // pudo haber entrado igual: se relee antes de volver a probar
    servidor = null;
  }
  avisarChoques(choques);
  // Sin conexión, o si falta crear la tabla, no se molesta: queda pendiente en el celular.
  const error = resultado && resultado.error;
  if (resultado === 'cambio' || (error && !esTablaFaltante(error) && !isNetworkError(error))) {
    toast('No se pudieron compartir los ajustes' + (error ? ' (' + (error.message || 'error') + ')' : ': hay muchos cambios al mismo tiempo') + '. Quedaron guardados en este celular y se vuelve a probar solo.', 'error');
  }
  if (entraron) avisarCambio();
}
// Vuelve a probar lo que quedó sin subir (al volver internet, al abrir la app o al volver a ella).
export const sincronizarAjustes = () => enTurno(sincronizar).catch(() => {});
function programarSubida() { clearTimeout(syncTimer); syncTimer = setTimeout(sincronizarAjustes, 400); }
export function cargarSettingsServidor() {
  return enTurno(async () => {
    if (!sb) return false;
    try {
      const choques = sinChoques(), r = await leer(sb, choques);
      avisarChoques(choques);
      if (!r.error && hayPendientes()) programarSubida();
      return Boolean(r.fila);
    } catch (e) { return false; }
  });
}
export function saveSettings(patch) {
  if (modoConsultaActivo()) { toast('No se puede guardar: modo solo consulta activado', 'error'); return; }
  patch = Object.fromEntries(Object.entries(patch).filter(([k]) => puedeCambiar(k)));
  const fila = servidor && servidor.cliente === sb ? servidor.fila : undefined;
  // Las pantallas mandan también lo que no se tocó: se sube solo lo que cambió, o lo que el servidor no tiene.
  Object.keys(patch).filter(k => SYNC_KEYS.includes(k)).forEach(k => {
    const p = pendientes[k], falta = fila === null || Boolean(fila && fila.data[k] === undefined);
    if (p ? !igual(patch[k], settings[k]) : falta || !igual(patch[k], conocidos[k])) pendientes[k] = { antes: p ? p.antes : copia(conocidos[k]), ts: Date.now() };
  });
  Object.assign(settings, patch);
  guardarLocal();
  programarSubida();
}
// Las ocultas de fábrica se ven solo si un administrador las volvió a mostrar (featuresMostradas, compartido
// entre usuarios). Unos ajustes viejos, sin ese dato, las dejan ocultas sin tener que guardar nada.
// Menú y Panel simples: las herramientas avanzadas se ven solo si un administrador las activa.
export const verHerramientasAvanzadas = () => !featureOculta('herramientasAvanzadas');
export function featureOculta(key) {
  if (FEATURES_OCULTAS_POR_DEFECTO.includes(key)) return !(settings.featuresMostradas || []).includes(key);
  return (settings.featuresOcultas || []).includes(key);
}
export function brandH1() {
  return (settings.companyLogo ? '<img src="' + settings.companyLogo + '" alt="" style="height:32px;display:block;margin-bottom:6px">' : '') +
    '<h1>' + (settings.companyLogo ? '' : CAR_ICON) + esc(settings.companyName || 'LD Rental') + '</h1>';
}
