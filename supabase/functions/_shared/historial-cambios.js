// Historial de cambios por registro (autos, choferes, cobros y multas): quién, cuándo, qué campo, valor anterior
// y valor nuevo. Acá está la única cuenta de "qué cambió", para la app (src/historial-cambios.js) y para las
// funciones del servidor (bot, portal, importación de multas, ARCA, GPS y postulación).
//
// La tabla acepta solo las acciones creado/modificado/eliminado y los orígenes manual/importacion/sin_conexion/
// restauracion: lo que guardan el bot o el portal va como "manual", y quién fue se ve en user_email.

export const TABLA_HISTORIAL = 'historial_cambios';
export const TABLAS_CON_HISTORIAL = ['cars', 'drivers', 'payments', 'multas'];

// Campos que no se guardan nunca: credenciales y marcas internas que cambian solas (la posición del GPS llega
// cada pocos minutos y el portal cuenta cada uso).
const SENSIBLE = /token|password|contrase|clave|secret|^pin$|otp/i;
const IGNORAR = new Set(['id', 'updated_at', 'actualizadaPorImportacion', 'importada', 'ip', 'portalUso', 'portalVisto', 'portalVisitas', 'gps', 'gpsEventos', 'gpsBateriaAviso']);
export const campoGuardable = k => !IGNORAR.has(k) && !SENSIBLE.test(k);

const MAX = 2000; // caracteres por valor guardado
const vacio = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
// La base devuelve las claves de un objeto en otro orden: eso no es un cambio.
const ordenar = v => (Array.isArray(v) ? v.map(ordenar) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, ordenar(v[k])])) : v);
const igual = (a, b) => (vacio(a) && vacio(b)) || JSON.stringify(a) === JSON.stringify(b) || JSON.stringify(ordenar(a)) === JSON.stringify(ordenar(b));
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

// El registro entero, para "creado" y "eliminado". Si es muy largo quedan los datos simples (patente, monto, fecha…).
function registroParaHistorial(o) {
  const datos = Object.fromEntries(Object.entries(o).filter(([k]) => campoGuardable(k)));
  const entero = valorParaHistorial(datos);
  if (JSON.stringify(datos).length <= MAX) return entero;
  const simples = Object.fromEntries(Object.entries(datos).filter(([, v]) => !vacio(v) && typeof v !== 'object' && String(v).length <= 200));
  return JSON.stringify(simples).length <= MAX * 2 ? simples : entero;
}

const baseDeFila = (tabla, id, origen, quien) => ({ tabla, registro_id: String(id), origen: origen || 'manual', user_id: (quien && quien.user_id) || null, user_email: (quien && quien.user_email) || '' });

// Filas para la tabla: una por campo cambiado; al crear o borrar, una sola con el registro entero.
// `quien`: { user_id, user_email }.
export function filasDeCambio(tabla, antes, despues, origen, quien) {
  const id = (despues && despues.id) || (antes && antes.id);
  if (!id || !TABLAS_CON_HISTORIAL.includes(tabla)) return [];
  const base = baseDeFila(tabla, id, origen, quien);
  if (!antes && despues) return [Object.assign({ accion: 'creado', campo: null, valor_anterior: null, valor_nuevo: registroParaHistorial(despues) }, base)];
  if (antes && !despues) return [Object.assign({ accion: 'eliminado', campo: null, valor_anterior: registroParaHistorial(antes), valor_nuevo: null }, base)];
  return diferencias(antes, despues).map(x => Object.assign({ accion: 'modificado', campo: x.campo, valor_anterior: x.anterior, valor_nuevo: x.nuevo }, base));
}

// Un guardado sin diferencias que se puedan mostrar también queda anotado, con el motivo.
export function filaSinDiferencias(tabla, antes, despues, origen, quien) {
  if (!antes || !despues || !despues.id || !TABLAS_CON_HISTORIAL.includes(tabla)) return [];
  const claves = [...new Set(Object.keys(antes).concat(Object.keys(despues)))];
  const interno = claves.some(k => !campoGuardable(k) && !igual(antes[k], despues[k]));
  const resumen = interno ? 'Cambió un dato interno que no se muestra' : 'Se guardó sin cambiar ningún dato';
  return [Object.assign({ accion: 'modificado', campo: null, valor_anterior: null, valor_nuevo: { resumen } }, baseDeFila(tabla, despues.id, origen, quien))];
}

/* ---------- Para las funciones del servidor ---------- */
const ESPERA = 3000; // milisegundos: si la base no contesta, la función sigue sin el historial
function conLimite(pedido) {
  let t;
  const limite = new Promise((_, mal) => { t = setTimeout(() => mal(new Error('tardó demasiado')), ESPERA); });
  return Promise.race([Promise.resolve(pedido), limite]).finally(() => clearTimeout(t));
}

// Anota cambios ya guardados: `cambios` es [{ tabla, id, antes, despues }], con los datos sin id. No tira errores
// nunca: si el historial falla, queda un aviso en el log y el guardado sigue como si nada.
// Con `antes` undefined (no se pudo leer) no se anota: sería inventar que el registro se creó.
export async function anotarEnServidor(sb, cambios, quien, origen) {
  try {
    const conId = (id, d) => (d ? Object.assign({}, d, { id }) : null);
    const filas = cambios.filter(c => c.antes !== undefined).flatMap(c => filasDeCambio(c.tabla, conId(c.id, c.antes), conId(c.id, c.despues), origen, quien));
    for (let i = 0; i < filas.length; i += 500) {
      const r = await conLimite(sb.from(TABLA_HISTORIAL).insert(filas.slice(i, i + 500)));
      if (r && r.error) { console.log('No se pudo anotar el historial:', r.error.message); return; }
    }
  } catch (e) { console.log('No se pudo anotar el historial:', String(e)); }
}

// Cómo está un registro antes de pisarlo: sus datos, null si no existe, o undefined si no se pudo leer.
export async function leerAntes(sb, tabla, id) {
  if (!TABLAS_CON_HISTORIAL.includes(tabla)) return undefined;
  try {
    const { data, error } = await conLimite(sb.from(tabla).select('id,data').eq('id', id).maybeSingle());
    return error ? undefined : data ? data.data || {} : null;
  } catch (e) { return undefined; }
}
