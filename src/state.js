import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

// perfilEstado: qué se sabe del rol de quien entró. 'cargando' (todavía no se leyó), 'ok' (se leyó), 'error' (falló la
// lectura) o 'sin-tabla' (instalación vieja, sin la tabla profiles). Solo 'sin-tabla' deja a todos como administradores.
export const S = { cars: [], drivers: [], payments: [], gastos: [], proveedores: [], sanciones: [], prospectos: [], inspecciones: [], mantenimientos: [], multas: [], depositos: [], siniestros: [], gastosrecurrentes: [], recordatorios: [], encuestas: [], repuestos: [], pendientes: { gastos: [], mantenimientos: [] }, ready: false, user: null, chan: null, profile: null, profilesEnabled: false, perfilEstado: 'cargando' };
export const ui = { tab: 'panel', masView: '', vencTab: 'docs', repTab: 'plata', desdeMas: 0, qCars: '', qDrivers: '', filterCar: '', showVendidos: false, showInactivos: false, showProspectos: false, qMant: '', mantProveedor: '', mantDesde: '', mantHasta: '', mantAuto: '', mantItem: '', mantTipo: '', mantOrden: 'fecha', ordenAutos: 'patente', ordenChoferes: 'nombre', filtroAutoTipo: '', filtroChofer: '', muQ: '', muVieja: false, filtroSinLlave: false, filtroCobrosMetodo: '', showDesgloseCobrado: false, ordenCompChoferes: 'antiguedad', ordenCompAutos: 'neta', muAuto: '', muEstado: '', muOrden: 'fecha', siAuto: '', siEstado: '', siOrden: 'fecha', repDesde: '', repHasta: '', autosLimite: 30, choferesLimite: 30, editandoNota: false, qStock: '', stockCat: '', stockSoloBajo: false, panolTipo: '', panolUbicacion: '', panolValuacion: 'costo', otFiltro: 'abiertas', tableroOrden: 'neto', resultadoMes: '6' };

export let sb = null, dl = null, as = null;
export function setSb(v) { sb = v; }
export function setAs(v) { as = v; }
export function setDl(v) { dl = v; }

export const configured = () => Boolean(SUPABASE_URL && SUPABASE_KEY);
