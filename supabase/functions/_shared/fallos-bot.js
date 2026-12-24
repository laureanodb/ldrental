// Mensajes del bot de WhatsApp que fallaron: qué se guarda en app_errores y cómo se lee. Reglas puras, sin red ni base.
// Las usan whatsapp-webhook (guarda) y la app, en Más → "Cargas del bot que fallaron" (muestra y marca resueltas).
//
// En app_errores hay tres clases de fila, según data.origen:
//   sin origen       error de la app en un celular (src/errores.js)
//   'bot'            un mensaje al bot que falló (armarFallo)
//   'bot_resuelta'   la marca de que un administrador ya resolvió el fallo `de` (armarResuelta)
// La marca es una fila aparte porque los permisos de la tabla dejan agregar y borrar, pero no modificar.

export const ORIGEN_BOT = 'bot', ORIGEN_RESUELTA = 'bot_resuelta';

const MAX_TEXTO = 300;
const recortar = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
// Saca lo que no hace falta para entender la carga: links, mails, claves, alias y números largos (CBU, CUIT, teléfono, DNI).
// Los montos, los km, las fechas y las patentes quedan.
export function sinDatosSensibles(s) {
  return recortar(String(s == null ? '' : s).replace(/\s+/g, ' ').trim()
    .replace(/https?:\/\/[^\s)]+/gi, '[link]')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[mail]')
    .replace(/\bbearer\s+\S+/gi, '[clave]')
    // Separada solo por un espacio tiene que llevar algún número: "token vencido" es el motivo del error, no una clave.
    .replace(/\b(contraseña|password|clave|token|pin)(\s*:\s*|\s+es\s+|\s+(?=\S*\d))\S+/gi, '$1 [oculto]')
    .replace(/\balias(\s*:\s*|\s+es\s+|\s+)\S+/gi, 'alias [oculto]')
    .replace(/[\w-]{32,}(\.[\w-]+)*/g, '[clave]')
    .replace(/\b(dni|documento|cuit|cuil)(\D{0,5})\d[\d.\s-]{5,}\d/gi, '$1$2[número]')
    .replace(/\+\d[\d\s().-]{7,}\d/g, '[número]')
    .replace(/\b\d{2,4} \d{4}[ -]\d{4}\b/g, '[número]')
    .replace(/\d(?:[.-]?\d){8,}/g, '[número]'), MAX_TEXTO);
}

/* ---------- Qué quiso hacer ---------- */

const ACCIONES = {
  cobro: 'registrar un cobro', cc: 'elegir el chofer de un cobro', cl: 'ver más choferes para un cobro',
  gasto: 'registrar un gasto', ga: 'elegir el auto de un gasto', gl: 'ver más autos para un gasto',
  km: 'actualizar los km', rec: 'anotar un recordatorio', stock: 'descontar stock', valor: 'cambiar el valor semanal',
  asignar: 'asignar un chofer', service: 'registrar un service', venc: 'cambiar un vencimiento',
  recordar: 'mandar un recordatorio de pago', deshacer: 'deshacer la última carga',
};
const num = n => Math.round(+n).toLocaleString('es-AR');
// La acción de un botón, en palabras. El nombre de quien pagó y el número de operación no se copian.
function describirAccion(a) {
  const km = a.a === 'km' ? a.k : a.a === 'service' ? a.km : a.a === 'gasto' ? a.q : 0;
  return [ACCIONES[a.a] || 'una acción',
    +a.m ? 'monto ' + num(a.m) : '', +km ? num(km) + ' km' : '',
    a.a === 'stock' && +a.q ? 'cantidad ' + num(a.q) : '',
    ['gasto', 'ga', 'gl', 'service', 'venc'].includes(a.a) && a.k ? String(a.k) : '',
    ['gasto', 'ga', 'gl', 'rec'].includes(a.a) && a.n ? '"' + a.n + '"' : '',
    /^\d{4}-\d{2}-\d{2}$/.test(a.f || '') ? a.f.split('-').reverse().join('/') : '',
  ].filter(Boolean).join(' · ');
}
// { tipo, pidio, ids }: de qué clase es el mensaje, qué decía y de qué auto, chofer o repuesto habla (solo los ids).
function leerPedido(m, entendido) {
  const con = (que, texto) => que + (texto ? ' con el texto: ' + texto : ' sin texto');
  if (m.type === 'text') return { tipo: 'texto', pidio: m.text?.body || '' };
  if (m.type === 'button') return { tipo: 'boton', pidio: m.button?.text || '' };
  if (m.type === 'image') return { tipo: 'foto', pidio: con('Foto', m.image?.caption) };
  if (m.type === 'document') return { tipo: 'archivo', pidio: con('Archivo', m.document?.caption) };
  if (m.type === 'audio') return { tipo: 'audio', pidio: 'Nota de voz' + (entendido ? ': ' + entendido : '') };
  if (m.type !== 'interactive') return { tipo: 'otro', pidio: 'Un mensaje de otro tipo' };
  const r = m.interactive?.button_reply || m.interactive?.list_reply || {}, id = String(r.id || '');
  if (id.startsWith('cmd:')) return { tipo: 'boton', pidio: id.slice(4) };
  let a = null;
  if (id.startsWith('ok:')) { try { a = JSON.parse(id.slice(3)); } catch (e) { /* botón inválido */ } }
  if (!a || typeof a !== 'object') return { tipo: 'boton', pidio: 'Tocó un botón' };
  const ids = {};
  if (a.c) ids.carId = a.c;
  if (a.d && (a.a === 'asignar' || a.a === 'recordar')) ids.choferId = a.d;
  if (a.r && a.a === 'stock') ids.repuestoId = a.r;
  return { tipo: 'boton', pidio: 'Tocó un botón para ' + describirAccion(a), ids };
}

/* ---------- Las filas ---------- */

/* Lo que va en `data` cuando falla un mensaje.
   m: el mensaje como llega de Meta · quien: nombre o número · errores: qué falló · entendido: lo que dijo el audio
   parcial: algo de ese mensaje sí se guardó. `mensaje` y `fecha` se llaman igual que en los errores de la app. */
export function armarFallo({ m, quien, errores, entendido = '', parcial = false, ahora = Date.now() }) {
  const { tipo, pidio, ids } = leerPedido(m || {}, entendido);
  return Object.assign({
    origen: ORIGEN_BOT, mensaje: sinDatosSensibles([...new Set(errores)].join(' · ')) || 'error desconocido',
    pidio: sinDatosSensibles(pidio), tipo, quien: String(quien || ''), fecha: new Date(ahora).toISOString(),
  }, ids, parcial ? { parcial: true } : {});
}
export const armarResuelta = (id, usuario, ahora = Date.now()) => ({ origen: ORIGEN_RESUELTA, de: String(id), usuario: usuario || '', fecha: new Date(ahora).toISOString() });

// De las filas de app_errores a la lista para mostrar: solo las del bot, la más nueva primero, con `resuelta` si tiene marca.
export function listarFallos(filas) {
  const marcas = new Map(filas.filter(f => f.data?.origen === ORIGEN_RESUELTA).map(f => [String(f.data.de), f.data]));
  const cuando = f => String(f.data.fecha || f.created_at || '');
  return filas.filter(f => f.data?.origen === ORIGEN_BOT).sort((a, b) => cuando(b).localeCompare(cuando(a)))
    .map(f => ({ ...f.data, id: f.id, fecha: cuando(f), resuelta: marcas.get(String(f.id)) || null }));
}
