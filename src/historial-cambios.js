// Historial de cambios por registro (autos, choferes, cobros y multas): quién, cuándo, qué campo,
// valor anterior y valor nuevo. Lo escribe la app desde src/data.js, después de cada guardado o borrado
// que salió bien (también los hechos sin conexión, al sincronizarse, y las importaciones).
// Qué cambió se calcula en supabase/functions/_shared/historial-cambios.js, igual para el bot y el portal.
//
// Reglas:
// - Nunca bloquea ni hace fallar un guardado: se manda aparte. Si falla, el motivo queda en este celular y se
//   ve en la pantalla del historial (antes se perdía en silencio).
// - Si la tabla `historial_cambios` no existe, la app sigue igual. Se prueba en cada guardado: antes, un celular
//   que una vez no la encontraba dejaba de anotar por horas aunque la tabla ya estuviera creada.
// - No guarda datos sensibles (tokens, claves) ni valores enormes: las listas largas van resumidas.
import { S, sb } from './state.js';
import { esTablaFaltante } from './tablas.js';
import { TABLA_HISTORIAL, TABLAS_CON_HISTORIAL, filasDeCambio, filaSinDiferencias } from '../supabase/functions/_shared/historial-cambios.js';

export { TABLA_HISTORIAL, TABLAS_CON_HISTORIAL, campoGuardable, valorParaHistorial, diferencias } from '../supabase/functions/_shared/historial-cambios.js';

const quien = () => ({ user_id: (S.user && S.user.id) || null, user_email: (S.user && S.user.email) || '' });
export const filasHistorial = (tabla, antes, despues, origen) => filasDeCambio(tabla, antes, despues, origen, quien());

// Último error al anotar, para mostrarlo en la pantalla del historial. Se borra cuando vuelve a andar.
const CLAVE_ERROR = 'ld-historial-error';
export function ultimoErrorHistorial() { try { return JSON.parse(localStorage.getItem(CLAVE_ERROR) || 'null'); } catch (e) { return null; } }
function anotarError(motivo) {
  try {
    if (motivo) localStorage.setItem(CLAVE_ERROR, JSON.stringify({ fecha: new Date().toISOString(), motivo: String(motivo).slice(0, 200) }));
    else localStorage.removeItem(CLAVE_ERROR);
  } catch (e) { /* sin lugar en el celular: no pasa nada */ }
}
function mandar(filas) {
  if (!filas.length) return;
  Promise.resolve()
    .then(() => sb.from(TABLA_HISTORIAL).insert(filas))
    .then(r => anotarError(r && r.error && !esTablaFaltante(r.error) ? r.error.message || 'error del servidor' : ''))
    .catch(e => anotarError((e && e.message) || 'error'));
}
const sePuedeAnotar = tabla => TABLAS_CON_HISTORIAL.includes(tabla) && Boolean(sb && S.user);

// Anota los cambios sin esperar la respuesta. No tira errores nunca.
export function anotarCambios(tabla, antes, despues, origen) {
  try {
    if (!sePuedeAnotar(tabla)) return;
    const filas = filasHistorial(tabla, antes, despues, origen);
    // Cada "Guardar" de una persona deja su anotación; las importaciones, solo si algo cambió.
    const aMano = !origen || origen === 'manual' || origen === 'sin_conexion';
    mandar(filas.length || !aMano ? filas : filaSinDiferencias(tabla, antes, despues, origen, quien()));
  } catch (e) { /* el historial nunca frena un guardado */ }
}
// Lo mismo para muchos registros juntos (importar, restaurar), en pocos pedidos. `pares`: [[antes, despues]].
export function anotarLote(tabla, pares, origen) {
  try {
    if (!sePuedeAnotar(tabla)) return;
    const filas = pares.flatMap(([antes, despues]) => filasHistorial(tabla, antes, despues, origen));
    for (let i = 0; i < filas.length; i += 500) mandar(filas.slice(i, i + 500));
  } catch (e) { /* el historial nunca frena un guardado */ }
}

const MAX_FILAS = 300;
// Lee el historial de un registro (o, sin registroId, los últimos cambios de toda la tabla).
// Devuelve { estado: 'ok', filas, cortado } | { estado: 'sin_tabla' } | { estado: 'error', motivo }.
export async function leerHistorial(tabla, registroId) {
  if (!sb) return { estado: 'error', motivo: 'sin conexión con la base' };
  try {
    let q = sb.from(TABLA_HISTORIAL).select('*').eq('tabla', tabla);
    if (registroId) q = q.eq('registro_id', String(registroId));
    const r = await q.order('created_at', { ascending: false }).limit(MAX_FILAS);
    if (r.error) return esTablaFaltante(r.error) ? { estado: 'sin_tabla' } : { estado: 'error', motivo: r.error.message || 'error del servidor' };
    const filas = r.data || [];
    return { estado: 'ok', filas, cortado: filas.length >= MAX_FILAS };
  } catch (e) { return { estado: 'error', motivo: (e && e.message) || 'error' }; }
}

/* Guardados viejos: la auditoría (audit_log) anota desde siempre que alguien guardó o borró, pero no qué cambió.
   Devuelve los que no tienen su detalle en `filas`. Solo los puede leer un administrador (lo decide la base). */
const CERCA = 15000; // milisegundos: el detalle y la auditoría de un mismo guardado se escriben casi juntos
export async function leerSinDetalle(tabla, registroId, filas = [], cortado = false) {
  if (!sb) return [];
  try {
    let q = sb.from('audit_log').select('*').eq('tabla', tabla);
    if (registroId) q = q.eq('registro_id', String(registroId));
    const r = await q.order('created_at', { ascending: false }).limit(200);
    if (r.error) return [];
    const ms = x => Date.parse(x.created_at);
    // Si el historial vino cortado, de lo más viejo no se sabe si tenía detalle.
    const piso = cortado ? Math.min(...filas.map(ms)) : -Infinity;
    const conDetalle = a => filas.some(f => f.registro_id === String(a.registro_id) && (f.user_email || '') === (a.user_email || '') && Math.abs(ms(f) - ms(a)) <= CERCA);
    return (r.data || []).filter(a => a.registro_id && ms(a) >= piso && !(['guardado', 'eliminado'].includes(a.accion) && conDetalle(a)));
  } catch (e) { return []; }
}
