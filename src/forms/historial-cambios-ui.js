// Pantalla "Historial de cambios" de un registro (auto, chofer, cobro o multa): cuándo (hora de
// Argentina), quién, qué campo, valor anterior y valor nuevo. Solo la ven administrador y operador
// (no supervisores de solo lectura, ni compradores, ni el portal del chofer).
import { S } from '../state.js';
import { esc, money } from '../utils.js';
import { openModal } from '../modal.js';
import { de } from '../memo.js';
import { leerHistorial } from '../historial-cambios.js';

// Administrador y operador (rol "empleado"). Sin perfiles configurados, la app trata a todos como admin.
export function puedeVerHistorialCambios() {
  if (!S.profilesEnabled) return true;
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
  deudaInicial: 'Deuda inicial', valorSemanal: 'Valor semanal', km: 'Kilometraje', seguro: 'Vencimiento del seguro', vtv: 'Vencimiento de la VTV',
  vendido: 'Vendido', files: 'Archivos', parcial: 'Pago parcial', aCuenta: 'A cuenta', depositado: 'Depositado', asignacionId: 'Asignación',
  total: 'Total', cuotas: 'Cuotas', anticipo: 'Anticipo', puntos: 'Puntos', liquidacion: 'Liquidación final',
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
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'number') return /monto|total|recargo|deuda|valor|anticipo/i.test(campo) ? money(v) : String(v);
  if (typeof v === 'string') return fechaIso(v) ? dmy(v) : v;
  if (Array.isArray(v)) {
    if (!v.length) return '(vacío)';
    const ult = v[v.length - 1];
    const det = ult && typeof ult === 'object' ? [ult.choferId && nombreChofer(ult.choferId), ult.desde && 'desde ' + dmy(ult.desde), ult.hasta && 'hasta ' + dmy(ult.hasta), ult.concepto, ult.monto != null && money(+ult.monto)].filter(Boolean).join(' ') : String(ult);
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

export async function historialCambiosView(tabla, id, titulo) {
  if (!puedeVerHistorialCambios()) return;
  openModal('<h3>Historial de cambios' + (titulo ? ' — ' + esc(titulo) : '') + '</h3><div id="hc_lista" class="small muted">Cargando…</div>' +
    '<button class="btn sec block" style="margin-top:12px" onclick="closeModal()">Cerrar</button>');
  const r = await leerHistorial(tabla, id);
  const el = document.getElementById('hc_lista'); if (!el) return;
  if (r.estado === 'sin_tabla') { el.innerHTML = 'El historial de cambios todavía no está habilitado.'; return; }
  if (r.estado === 'error') { el.innerHTML = 'No se pudo cargar el historial (' + esc(r.motivo) + ').'; return; }
  if (!r.filas.length) { el.innerHTML = 'Todavía no hay cambios registrados' + (id ? ' para este registro' : '') + '. Se anotan desde que se habilitó el historial.'; return; }
  el.classList.remove('muted');
  el.innerHTML = r.filas.map(f => '<div style="padding:8px 0;border-top:1px solid var(--line)">' +
    '<div class="row between"><b>' + (ACCION[f.accion] || esc(f.accion)) + (f.campo ? ' · ' + esc(nombreCampo(f.campo)) : '') + '</b><span class="muted">' + esc(horaArgentina(f.created_at)) + '</span></div>' +
    '<div class="muted">' + (!id && tabla === 'payments' ? esc(describirCobro(f)) + ' · ' : '') + esc(f.user_email || 'usuario desconocido') + esc(ORIGEN[f.origen] || '') + '</div>' +
    (f.accion === 'modificado' ? '<div style="margin-top:2px"><span class="muted">Antes:</span> ' + esc(valorLegible(f.campo, f.valor_anterior)) + '<br><span class="muted">Después:</span> ' + esc(valorLegible(f.campo, f.valor_nuevo)) + '</div>' : '') +
    '</div>').join('');
}
