// Pantalla "Historial de cambios" de un registro (auto, chofer, cobro o multa): cuándo (hora de
// Argentina), quién, qué campo, valor anterior y valor nuevo. Solo la ven administrador y operador
// (no supervisores de solo lectura, ni compradores, ni el portal del chofer).
// Es la única pantalla de historial: al administrador le muestra también los guardados viejos de la auditoría, que
// no tienen detalle (antes estaban aparte, en "Ver historial completo de cambios" de la ficha del auto).
import { S } from '../state.js';
import { esc, money, moneyUSD } from '../utils.js';
import { DOCS_LEGALES } from '../constants.js';
import { openModal } from '../modal.js';
import { de } from '../memo.js';
import { rolesSinInstalar } from '../consulta.js';
import { isAdmin } from '../roles.js';
import { leerHistorial, leerSinDetalle, ultimoErrorHistorial } from '../historial-cambios.js';

// Administrador y operador (rol "empleado"). En una instalación sin la tabla de roles, todos.
// Si no se pudo leer el rol, nadie.
export function puedeVerHistorialCambios() {
  if (rolesSinInstalar()) return true;
  return Boolean(S.profile && S.profile.activo !== false && ['admin', 'empleado'].includes(S.profile.rol));
}
const llamada = (tabla, id, titulo) => "historialCambiosView('" + tabla + "','" + esc(String(id)).replace(/'/g, '') + "','" + esc(String(titulo || '')).replace(/'/g, '') + "')";
export const botonHistorialCambios = (tabla, id, titulo) => (puedeVerHistorialCambios() && id
  ? '<button class="btn sec block" style="margin:8px 0" onclick="' + llamada(tabla, id, titulo) + '">Historial de cambios (quién cambió qué)</button>' : '');
export const linkHistorialCambios = (tabla, id, titulo) => (puedeVerHistorialCambios() && id
  ? ' · <a class="tap" style="text-decoration:underline" onclick="event.stopPropagation();' + llamada(tabla, id, titulo) + '">historial</a>' : '');

// Nombres legibles de los campos más comunes; el resto se separa en palabras.
const NOMBRES = {
  patente: 'Patente', marca: 'Marca', modelo: 'Modelo', anio: 'Año', tipo: 'Estado / tipo', choferId: 'Chofer', carId: 'Auto',
  monto: 'Monto', inicio: 'Inicio del contrato', fecha: 'Fecha', estado: 'Estado', nota: 'Nota', notas: 'Notas', metodo: 'Medio de pago',
  nombre: 'Nombre', tel: 'Teléfono', dni: 'DNI', email: 'Email', inactivo: 'Inactivo', tipoPersona: 'Tipo de persona',
  numeroActa: 'N° de acta', linkActa: 'Link al acta', fechaLimitePago: 'Vence el pago', fechaPago: 'Fecha de pago', pagadaPor: 'La pagó', organismo: 'Organismo',
  tipoInfraccion: 'Tipo de infracción', descontada: 'Descontada de la deuda', descontadaDeposito: 'Descontada del depósito', recargo: 'Recargo',
  tarifas: 'Tarifas', tarifasInicio: 'Inicio de las tarifas', historialChoferes: 'Historial de choferes', cargosOtros: 'Otras deudas',
  adelantos: 'Adelantos', montoHistorial: 'Historial de montos', ajustesDeuda: 'Ajustes de deuda', corteDeuda: 'Deuda en cero',
  deudaInicial: 'Deuda inicial', valorSemanal: 'Valor semanal', km: 'Kilometraje', seguro: 'Vencimiento del seguro', vtv: 'Vencimiento de la VTV', vtvTurno: 'Turno de VTV', vtvHistorial: 'Historial de la VTV', agendaSemanal: 'Hora y responsable de entregas y devoluciones', motivosParada: 'Motivo de la parada', valorMercado: 'Valor de mercado', valorMercadoHist: 'Historial del valor de mercado', carpetaLegal: 'Carpeta legal (dónde está el original)',
  costosExtra: 'Otros costos de la compra', costoTransferencia: 'Costo de la transferencia a nombre de LD', costoTransferenciaMoneda: 'Moneda de la transferencia', yaTransferido: 'Ya vino transferido', tituloTransferido: 'Título transferido al chofer',
  vendido: 'Vendido', files: 'Archivos', parcial: 'Pago parcial', aCuenta: 'A cuenta', depositado: 'Depositado', asignacionId: 'Asignación',
  seguroFinanciado: 'Seguro del financiado', seguroCuotas: 'Cuotas del seguro',
  kuotta: 'Totales de Kuotta', total: 'Total', cuotas: 'Cuotas', anticipo: 'Anticipo', puntos: 'Puntos', liquidacion: 'Liquidación final',
  factura: 'Factura', docs: 'Documentación', docsPortal: 'Documentos del portal', comprobantesPortal: 'Comprobantes del portal', cambiosPendientes: 'Datos a aprobar',
  gastosChofer: 'Gastos del chofer', avisosAtraso: 'Avisos de atraso', turnosService: 'Turnos de service', ordenes: 'Órdenes de trabajo', kmHistorial: 'Historial de km', kmRecorridos: 'Km recorridos',
  actas: 'Actas de entrega y devolución', firmasActas: 'Actas firmadas desde el portal', firmaRemota: 'Firma del contrato', terminosAceptados: 'Términos aceptados', devolucion: 'Devolución', reclamos: 'Reclamos', auxilios: 'Pedidos de auxilio',
};
export const nombreCampo = k => NOMBRES[k] || String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()).toLowerCase().replace(/^./, c => c.toUpperCase());

const nombreChofer = id => ((de('drivers', 'id', id)[0] || {}).nombre || id);
const patente = id => ((de('cars', 'id', id)[0] || {}).patente || id);
const fechaIso = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s));
const dmy = s => s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4);
// Valor legible: nombres en vez de ids, fechas en DD/MM/AAAA, plata con $, listas resumidas.
export function valorLegible(campo, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (campo === 'choferId') return nombreChofer(v);
  if (campo === 'carId') return patente(v);
  if (campo === 'kuotta' && v.fecha) {
    const plata = v.moneda === 'ARS' ? money : moneyUSD;
    return [v.cobrado != null && 'cobrado ' + plata(v.cobrado), v.falta != null && 'falta cobrar ' + plata(v.falta), 'al ' + dmy(v.fecha)].filter(Boolean).join(' · ');
  }
  if (campo === 'seguroFinanciado' && v.paga) {
    return ['lo paga ' + (v.paga === 'chofer' ? 'el chofer (exceptuado)' : 'Laureano'), v.paga === 'laureano' && (v.cobrar === false ? 'no se le cobra al chofer' : 'se le cobra al chofer'), v.inicio && 'desde el ' + dmy(v.inicio),
      v.titular && 'titular ' + v.titular, v.medioPago, (v.anulaciones || []).length && 'anulaciones: ' + v.anulaciones.map(dmy).join(', ')].filter(Boolean).join(' · ');
  }
  if (campo === 'carpetaLegal') return DOCS_LEGALES.filter(([k]) => v[k] && v[k].original).map(([k, l]) => l + ': ' + v[k].original).join(' · ') || '—';
  if (campo === 'firmasActas') return Object.values(v).map(f => (f.nombreFirmante || 'Chofer') + ' el ' + horaArgentina(f.firmadoEn)).join(' · ') || '—';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'number') return /monto|total|recargo|deuda|valor|anticipo/i.test(campo) ? money(v) : String(v);
  if (typeof v === 'string') return fechaIso(v) ? dmy(v) : v;
  if (Array.isArray(v)) {
    if (!v.length) return '(vacío)';
    if (campo === 'costosExtra') return v.map(x => (x.nombre || 'Otro costo') + ' ' + (x.moneda === 'USD' ? moneyUSD : money)(+x.monto || 0)).join(' · ');
    const ult = v[v.length - 1];
    const det = ult && typeof ult === 'object' ? [ult.choferId && nombreChofer(ult.choferId), ult.desde && 'desde ' + dmy(ult.desde), ult.hasta && 'hasta ' + dmy(ult.hasta), ult.concepto, ult.name, ult.monto != null && money(+ult.monto), campo === 'seguroCuotas' && 'cuota ' + ult.nro + ' de ' + money(ult.valor) + (ult.devolucion === 'devuelto' ? ', devuelta' : ''), campo === 'kmRecorridos' && (+ult.km || 0).toLocaleString('es-AR') + ' km'].filter(Boolean).join(' ') : String(ult);
    return v.length + (v.length === 1 ? ' elemento' : ' elementos') + (det ? ' (último: ' + det + ')' : '');
  }
  if (v && v.resumen) return v.resumen;
  const s = JSON.stringify(v);
  return s.length > 160 ? s.slice(0, 160) + '…' : s;
}
// Fecha y hora de Argentina (UTC−3).
export function horaArgentina(iso) {
  const d = new Date(iso); if (isNaN(d)) return '';
  return d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}
const ACCION = { creado: 'Creado', modificado: 'Cambió', eliminado: 'Eliminado' };
const ORIGEN = { importacion: ' · importación', sin_conexion: ' · cargado sin conexión', restauracion: ' · restauración' };

// "Cambios en los cobros": los últimos cambios de todos los cobros, cada uno con su fecha, auto y monto.
export const botonCambiosCobros = () => (puedeVerHistorialCambios()
  ? '<button class="btn sec sm" style="margin:0 0 10px" onclick="historialCambiosView(\'payments\',\'\',\'Cobros\')">Cambios en los cobros (quién cambió qué)</button>' : '');
// Cómo se llama un registro en la lista general: "16/12/2026 · OOK915 · $ 330.000".
function describirCobro(f) {
  const p = de('payments', 'id', f.registro_id)[0] || f.valor_anterior || f.valor_nuevo || {};
  return [p.fecha && dmy(p.fecha), p.carId && patente(p.carId), p.monto != null && money(+p.monto)].filter(Boolean).join(' · ') || 'Cobro ' + f.registro_id;
}

// En "creado" y "eliminado" va el registro entero: se muestran sus datos principales.
const PRINCIPALES = ['patente', 'nombre', 'tipo', 'choferId', 'carId', 'fecha', 'monto', 'estado', 'metodo', 'inicio', 'numeroActa', 'tel', 'dni', 'nota', 'notas'];
function resumenRegistro(v) {
  if (!v || typeof v !== 'object') return '';
  if (v.resumen) return v.resumen;
  return PRINCIPALES.filter(k => v[k] != null && v[k] !== '').map(k => nombreCampo(k) + ': ' + valorLegible(k, v[k])).join(' · ');
}
function detalle(f) {
  if (f.accion === 'modificado' && f.campo) return '<span class="muted">Antes:</span> ' + esc(valorLegible(f.campo, f.valor_anterior)) + '<br><span class="muted">Después:</span> ' + esc(valorLegible(f.campo, f.valor_nuevo));
  return esc(resumenRegistro(f.accion === 'eliminado' ? f.valor_anterior : f.valor_nuevo));
}
const tituloCambio = f => (f.accion === 'modificado' && !f.campo ? 'Guardado' : (ACCION[f.accion] || esc(f.accion)) + (f.campo ? ' · ' + esc(nombreCampo(f.campo)) : ''));
// Lo que viene de la auditoría, que no dice qué cambió.
function tituloViejo(a) {
  const x = String(a.accion || '');
  if (x === 'guardado') return 'Guardado (sin detalle, registro anterior)';
  if (x === 'eliminado') return 'Eliminado (sin detalle, registro anterior)';
  return esc(x.startsWith('sensible:') ? 'Aviso · ' + x.slice(9) : x);
}
const entrada = (titulo, fecha, pie, cuerpo) => '<div style="padding:8px 0;border-top:1px solid var(--line)">' +
  '<div class="row between"><b>' + titulo + '</b><span class="muted">' + esc(horaArgentina(fecha)) + '</span></div>' +
  '<div class="muted">' + pie + '</div>' + (cuerpo ? '<div style="margin-top:2px;overflow-wrap:anywhere">' + cuerpo + '</div>' : '') + '</div>';

export async function historialCambiosView(tabla, id, titulo) {
  if (!puedeVerHistorialCambios()) return;
  openModal('<h3>Historial de cambios' + (titulo ? ' — ' + esc(titulo) : '') + '</h3><div id="hc_lista" class="small muted">Cargando…</div>' +
    '<button class="btn sec block" style="margin-top:12px" onclick="closeModal()">Cerrar</button>');
  const r = await leerHistorial(tabla, id);
  const filas = r.filas || [];
  const viejos = isAdmin() ? await leerSinDetalle(tabla, id, filas, r.cortado) : [];
  const el = document.getElementById('hc_lista'); if (!el) return;
  const aviso = r.estado === 'sin_tabla' ? 'El historial de cambios todavía no está habilitado.'
    : r.estado === 'error' ? 'No se pudo cargar el historial (' + esc(r.motivo) + ').'
      : filas.length || viejos.length ? '' : 'Todavía no hay cambios registrados' + (id ? ' para este registro' : '') + '. Se anotan desde que se habilitó el historial.';
  const falla = r.estado === 'ok' ? ultimoErrorHistorial() : null;
  const pie = f => (!id && tabla === 'payments' ? esc(describirCobro(f)) + ' · ' : '') + esc(f.user_email || 'usuario desconocido') + esc(ORIGEN[f.origen] || '');
  const lista = filas.map(f => [f.created_at, entrada(tituloCambio(f), f.created_at, pie(f), detalle(f))])
    .concat(viejos.map(a => [a.created_at, entrada(tituloViejo(a), a.created_at, pie(a), '')]))
    .sort((a, b) => (Date.parse(b[0]) || 0) - (Date.parse(a[0]) || 0)).map(x => x[1]).join('');
  if (lista) el.classList.remove('muted');
  el.innerHTML = (falla ? '<div style="color:var(--bad);margin-bottom:8px">En este dispositivo no se pudo anotar un cambio el ' + esc(horaArgentina(falla.fecha)) + ' (' + esc(falla.motivo) + '). Lo que guardaste está bien: falta solo su detalle acá.</div>' : '') + aviso + lista;
}
