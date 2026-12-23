// Historial de cambios por registro (autos, choferes, cobros y multas): quién, cuándo, qué campo,
// valor anterior y valor nuevo. Lo escribe la app desde src/data.js, después de cada guardado o borrado
// que salió bien (también los hechos sin conexión, al sincronizarse, y las importaciones).
//
// Reglas:
// - Nunca bloquea ni hace fallar un guardado: se manda aparte y cualquier error se ignora.
// - Si la tabla `historial_cambios` todavía no existe (sql/pendiente-historial-cambios.sql), no se
//   pide más por unas horas (src/tablas.js) y la app sigue igual.
// - No guarda datos sensibles (tokens, claves) ni valores enormes: las listas largas van resumidas.
import { S, sb } from './state.js';
import { tablaFalta, marcarTabla, esTablaFaltante } from './tablas.js';

export const TABLA_HISTORIAL = 'historial_cambios';
export const TABLAS_CON_HISTORIAL = ['cars', 'drivers', 'payments', 'multas'];

// Campos que no se guardan nunca: credenciales y marcas internas que cambian solas.
const SENSIBLE = /token|password|contrase|clave|secret|^pin$|otp/i;
const IGNORAR = new Set(['id', 'updated_at', 'actualizadaPorImportacion', 'importada']);
export const campoGuardable = k => !IGNORAR.has(k) && !SENSIBLE.test(k);

const MAX = 2000; // caracteres por valor guardado
const vacio = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
const igual = (a, b) => (vacio(a) && vacio(b)) || JSON.stringify(a) === JSON.stringify(b);
const limpiar = v => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !SENSIBLE.test(k))) : v);

// Valor listo para guardar: sin claves sensibles y, si es muy largo, resumido.
export function valorParaHistorial(v) {
  if (v === undefined) return null;
  const x = Array.isArray(v) ? v.map(limpiar) : limpiar(v);
  const s = JSON.stringify(x);
  if (s == null || s.length <= MAX) return x;
  if (Array.isArray(x)) return { resumen: x.length + ' elementos', ultimo: recortar(x[x.length - 1]) };
  return { resumen: 'valor largo (' + s.length + ' caracteres)' };
}
const recortar = v => { const s = JSON.stringify(v); return s && s.length > 500 ? s.slice(0, 500) + '…' : v; };

// Campos que cambiaron entre dos versiones de un registro: [{ campo, anterior, nuevo }].
export function diferencias(antes, despues) {
  const a = antes || {}, d = despues || {};
  return [...new Set(Object.keys(a).concat(Object.keys(d)))].filter(campoGuardable)
    .filter(k => !igual(a[k], d[k]))
    .sort()
    .map(k => ({ campo: k, anterior: valorParaHistorial(a[k]), nuevo: valorParaHistorial(d[k]) }));
}

// Filas para la tabla: una por campo cambiado; al crear o borrar, una sola con el registro entero.
export function filasHistorial(tabla, antes, despues, origen) {
  const id = (despues && despues.id) || (antes && antes.id);
  if (!id || !TABLAS_CON_HISTORIAL.includes(tabla)) return [];
  const quien = { user_id: (S.user && S.user.id) || null, user_email: (S.user && S.user.email) || '' };
  const base = Object.assign({ tabla, registro_id: String(id), origen: origen || 'manual' }, quien);
  const registro = o => valorParaHistorial(Object.fromEntries(Object.entries(o).filter(([k]) => campoGuardable(k))));
  if (!antes && despues) return [Object.assign({ accion: 'creado', campo: null, valor_anterior: null, valor_nuevo: registro(despues) }, base)];
  if (antes && !despues) return [Object.assign({ accion: 'eliminado', campo: null, valor_anterior: registro(antes), valor_nuevo: null }, base)];
  return diferencias(antes, despues).map(x => Object.assign({ accion: 'modificado', campo: x.campo, valor_anterior: x.anterior, valor_nuevo: x.nuevo }, base));
}

// Anota los cambios sin esperar la respuesta. No tira errores nunca.
export function anotarCambios(tabla, antes, despues, origen) {
  try {
    if (!TABLAS_CON_HISTORIAL.includes(tabla) || !sb || !S.user || tablaFalta(TABLA_HISTORIAL)) return;
    const filas = filasHistorial(tabla, antes, despues, origen);
    if (!filas.length) return;
    Promise.resolve()
      .then(() => sb.from(TABLA_HISTORIAL).insert(filas))
      .then(r => { if (r && r.error && esTablaFaltante(r.error)) marcarTabla(TABLA_HISTORIAL, true); }, () => {});
  } catch (e) { /* el historial nunca frena un guardado */ }
}

// Lee el historial de un registro (o, sin registroId, los últimos cambios de toda la tabla). Devuelve { estado: 'ok', filas } | { estado: 'sin_tabla' } | { estado: 'error', motivo }.
export async function leerHistorial(tabla, registroId) {
  if (tablaFalta(TABLA_HISTORIAL)) return { estado: 'sin_tabla' };
  if (!sb) return { estado: 'error', motivo: 'sin conexión con la base' };
  try {
    let q = sb.from(TABLA_HISTORIAL).select('*').eq('tabla', tabla);
    if (registroId) q = q.eq('registro_id', String(registroId));
    const r = await q.order('created_at', { ascending: false }).limit(300);
    if (r.error) {
      if (esTablaFaltante(r.error)) { marcarTabla(TABLA_HISTORIAL, true); return { estado: 'sin_tabla' }; }
      return { estado: 'error', motivo: r.error.message || 'error del servidor' };
    }
    return { estado: 'ok', filas: r.data || [] };
  } catch (e) { return { estado: 'error', motivo: (e && e.message) || 'error' }; }
}
