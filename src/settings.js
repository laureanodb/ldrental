import { esc } from './utils.js';
import { sb } from './state.js';
import { modoConsultaActivo } from './consulta.js';
import { toast } from './toast.js';
import { FEATURES_OCULTAS_POR_DEFECTO } from './constants.js';

import { enPractica } from './practica.js';
const KEY = enPractica() ? 'flota-settings-practica' : 'flota-settings';
const PORTAL_KEYS = ['companyName', 'companyLogo', 'companyPhone', 'telefonoEmergencia', 'protocoloEmergencia', 'anuncios', 'tipoDolar', 'dolarPrecio', 'dolarManual', 'pagoAlias', 'pagoCbu', 'pagoTitular', 'pagoCuit', 'pagoBanco', 'pagoNota'];
export const SYNC_KEYS = PORTAL_KEYS.concat(['notaInterna', 'autoseguroFondo', 'desafioMes', 'desafiosMes', 'indiceSaludHistorial', 'kitsPanol', 'inventariosPanol', 'panolCoberturaDias', 'bitacoraDecisiones', 'metasFlota', 'aprobacionUmbral', 'valorHoraMecanico', 'panolMargenPct', 'mensajesProgramados', 'candidatosCompra', 'checklistsTrabajo', 'gpsZonas', 'chequeosNegocio', 'papelera', 'compraCajaHoy', 'compraPrecioObjetivo', 'ventaGananciaAnualPct', 'gpsConfig', 'multasJurisdicciones', 'multasConsultaDias', 'patenteLugares', 'patenteConsultaDias', 'referidoSemanas', 'cajaChica', 'patrimonioHistorial', 'patrimonioCaja', 'patrimonioDeudas', 'bienvenidaTexto', 'bienvenidaReglas', 'guiasChofer', 'fichasModelo', 'sitioEmpresa', 'mesesCerrados', 'mesesCerradosPor', 'cierresSesion', 'docNumeros', 'portalBaseUrl', 'colorPortal', 'portalVigenciaDias', 'soporteHorario', 'soporteTel', 'terminosPortal', 'permisosSecciones', 'pruebaCopia', 'contratoModelo', 'arca', 'featuresMostradas']);
const DEFAULTS = { papelera: [], mensajesProgramados: [], candidatosCompra: [], checklistsTrabajo: [], gpsZonas: [], chequeosNegocio: [], bitacoraDecisiones: [], metasFlota: [], aprobacionUmbral: 0, valorHoraMecanico: 0, panolMargenPct: 30, kitsPanol: [], inventariosPanol: [], panolCoberturaDias: 30, tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0, pagoAlias: '', pagoCbu: '', pagoTitular: '', pagoCuit: '', pagoBanco: '', pagoNota: '', avisoWarn: 15, avisoSoft: 30, depositoAvisoPct: 50, multaUmbral: 500000, multaPlazoDias: 7, kmSemanaEsperado: 1500, fotoControlDias: 30, companyName: 'LD Rental', companyLogo: '', companyPhone: '', bonoSemanas: 8, riesgoSemanas: 2, multaRecargoPct: 10, puntosLimite: 20, puntosVigenciaMeses: 24, autoParadoDias: 14, cobroEdicionDias: 30, almacenamientoAvisoMB: 800, telefonoEmergencia: '', protocoloEmergencia: '', anuncios: [], notaInterna: '', vigenciaContratoAlquilerMeses: 12, vigenciaContratoFinanciadoMeses: 12, autoseguroFondo: [], autoseguroCostoEstimadoMensual: 0, autoseguroUmbralAviso: 0, desafioMes: null, desafiosMes: [], featuresOcultas: [], featuresMostradas: [],fabAcciones: ['buscar', 'gasto', 'cobro'], indiceSaludHistorial: [], pesoIndiceAlDia: 40, pesoIndiceUrgentes: 30, pesoIndiceUtilizacion: 30, panelKpis: ['cobrado', 'esperado', 'deuda', 'saldoFin', 'autosCalle', 'vencUrgentes', 'autosDisponibles'] };
const CAR_ICON = '<svg viewBox="0 0 24 24" style="width:26px;height:26px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;vertical-align:-5px;margin-right:8px"><path d="M5 16v-4l2-5h10l2 5v4M3 16h18M7 19v-3M17 19v-3M7.5 12h9"/></svg>';

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? Object.assign({}, DEFAULTS, JSON.parse(raw)) : Object.assign({}, DEFAULTS);
  } catch (e) { return Object.assign({}, DEFAULTS); }
}

export const settings = read();

// Los ajustes se suben enteros. Lo que otro mandó a la papelera (el bot de WhatsApp, otro celular) mientras esta app
// estaba abierta se suma antes de subir, para no pisarlo; lo que ya se había visto acá y no está, se recuperó.
const papeleraVista = new Set();
const verPapelera = L => (L || []).forEach(x => papeleraVista.add(x.id));
verPapelera(settings.papelera);
async function traerPapeleraAjena(cliente) {
  try {
    const r = await cliente.from('app_settings').select('data').eq('id', 'main').maybeSingle();
    const nuevas = ((r.data && r.data.data && r.data.data.papelera) || []).filter(x => !papeleraVista.has(x.id) && !(settings.papelera || []).some(y => y.id === x.id));
    if (nuevas.length) settings.papelera = (settings.papelera || []).concat(nuevas);
  } catch (e) { /* sin poder leerla se sube lo de acá, como siempre */ }
  verPapelera(settings.papelera);
}

let syncTimer = null;
async function sincronizarSettingsServidor() {
  const cliente = sb; // puede cambiar mientras se lee
  if (!cliente) return;
  await traerPapeleraAjena(cliente);
  const data = {}; SYNC_KEYS.forEach(k => { data[k] = settings[k]; });
  cliente.from('app_settings').upsert({ id: 'main', data, updated_at: new Date().toISOString() }).then(() => {}, () => {});
}
export async function cargarSettingsServidor() {
  if (!sb) return false;
  try {
    const r = await sb.from('app_settings').select('data').eq('id', 'main').maybeSingle();
    if (!r.data || !r.data.data) return false;
    const patch = {};
    SYNC_KEYS.forEach(k => { if (r.data.data[k] !== undefined) patch[k] = r.data.data[k]; });
    Object.assign(settings, patch); verPapelera(settings.papelera);
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
    return true;
  } catch (e) { return false; }
}
export function saveSettings(patch) {
  if (modoConsultaActivo()) { toast('No se puede guardar: modo solo consulta activado', 'error'); return; }
  Object.assign(settings, patch);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sincronizarSettingsServidor, 400);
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
