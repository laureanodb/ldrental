// Corre el código real de las funciones de Supabase contra datos en memoria (nada sale a la red ni a la base).
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const cache = new Map();
function codigo(nombre) {
  if (!cache.has(nombre)) cache.set(nombre, execFileSync(process.execPath, [join('tests', 'helpers', 'empaquetar-funcion.mjs'), join('supabase', 'functions', nombre, 'index.ts')], { encoding: 'utf8', maxBuffer: 1e8 }));
  return cache.get(nombre);
}
// Doble de supabase-js con lo que usan estas funciones. `db`: { tabla: [registro plano] }.
// La versión (updated_at) de cada registro va aparte, para no ensuciar los datos; los filtros se aplican al
// ejecutar el pedido, como en la base, así sirve para probar guardados simultáneos.
// Como Supabase, nunca devuelve más de 1000 filas por pedido y no avisa que cortó.
function clienteDe(db, errorAlLeer, historialFalla, antesDeGuardar, puedeBorrar, auditoria, erroresFalla) {
  const versiones = new WeakMap();
  const valor = (x, k) => (k === 'updated_at' && !(k in x) ? versiones.get(x) ?? null : x[k]);
  const tabla = t => db[t] || (db[t] = []);
  const fila = o => { const data = JSON.parse(JSON.stringify(o)); delete data.id; return { ...o, id: o.id, data, updated_at: valor(o, 'updated_at') }; };
  return { from: t => {
    let uno = false, rango = null, cambio = null, orden = null, borra = false;
    const filtros = [];
    const q = {
      select: () => q, order: k => { orden = k; return q; }, delete: () => { if (!puedeBorrar.includes(t)) throw new Error('la función intentó borrar en ' + t); borra = true; return q; },
      eq: (k, v) => { filtros.push(x => valor(x, k) === v); return q; },
      is: (k, v) => { filtros.push(x => (valor(x, k) ?? null) === v); return q; },
      range: (a, b) => { rango = [a, b]; return q; }, maybeSingle: () => { uno = true; return q; },
      update: o => { cambio = o; return q; },
      insert: async o => {
        if (t === 'historial_cambios') { if (historialFalla) return historialFalla(); tabla(t).push(...JSON.parse(JSON.stringify([].concat(o)))); }
        if (t === 'app_errores') { if (erroresFalla) return erroresFalla(); tabla(t).push(...JSON.parse(JSON.stringify([].concat(o)))); }
        if (t === 'audit_log') auditoria.push(...[].concat(o));
        return { error: null };
      },
      upsert: async (o, op) => { const L = tabla(t), n = { id: o.id, ...o.data }, i = L.findIndex(x => x.id === o.id); if (i >= 0 && op && op.ignoreDuplicates) return { error: null }; versiones.set(n, o.updated_at); if (i >= 0) L[i] = n; else L.push(n); return { error: null }; },
      then: (ok, mal) => Promise.resolve(cambio && antesDeGuardar && antesDeGuardar(t, cambio)).then(() => {
        const filas = tabla(t).filter(x => filtros.every(f => f(x)));
        // Como en la base, `data` se reemplaza entero: un campo que no viene deja de estar.
        if (cambio && cambio.data) filas.forEach(x => Object.keys(x).filter(k => k !== 'id' && !(k in cambio.data)).forEach(k => { delete x[k]; }));
        if (cambio) filas.forEach(x => { Object.assign(x, cambio.data || cambio); if (cambio.data) versiones.set(x, cambio.updated_at); });
        if (borra) filas.forEach(x => tabla(t).splice(tabla(t).indexOf(x), 1));
        const error = !cambio && errorAlLeer && errorAlLeer(t, rango ? rango[0] : 0);
        if (error) return { data: null, error };
        if (orden) filas.sort((a, b) => (valor(a, orden) < valor(b, orden) ? -1 : valor(a, orden) > valor(b, orden) ? 1 : 0));
        const [a, b] = rango || [0, Infinity];
        const r = filas.slice(a, Math.min(b + 1, a + 1000)).map(fila);
        return { data: uno ? r[0] || null : r, error: null };
      }).then(ok, mal),
    };
    return q;
  } };
}
/* Devuelve { pedir(url, opciones), mensajes, pushes, estados }: `pedir` llama a la función; `mensajes` son los textos
   mandados por WhatsApp, `pushes` los avisos y `estados` el código HTTP de cada respuesta. En `pedir`, `crudo` es el
   cuerpo tal cual llega (si no, se arma con `body`) y `headers` suma encabezados. */
/* Opcionales: `ia` (recibe los parámetros del pedido a Claude y devuelve el JSON que "leyó", o tira error),
   `medios` ({ idDeWhatsApp: tipo }), `rol` del usuario del bot y `subidaFalla`. En `subidas` queda lo que fue a Storage.
   `voz` (recibe el formulario del pedido de transcripción y devuelve el texto "escuchado", o tira error) habilita las
   notas de voz; los pedidos quedan en `pedidosVoz`. `comando` (recibe el texto) devuelve el comando que "entiende" la IA. `secrets` suma o pisa variables de entorno.
   `envioFalla` (recibe el mensaje que sale por WhatsApp) devuelve el error de Meta si tiene que rechazarlo, o lo tira si se corta la red.
   `dolar` (recibe la dirección) devuelve la serie de argentinadatos, o tira error; sin esto es como no tener internet. Los pedidos quedan en `pedidosDolar`.
   `errorAlLeer` (recibe la tabla y desde qué fila se pide) devuelve el error de la base ({ message, code }) si esa lectura tiene que fallar.
   Lo que se anota en el historial de cambios queda en `db.historial_cambios`; `historialFalla` reemplaza ese guardado (devuelve { error } o tira error).
   Los mensajes del bot que fallaron quedan en `db.app_errores`; `erroresFalla` reemplaza ese guardado, igual que `historialFalla`.
   `antesDeGuardar` (recibe la tabla y { data, updated_at }) corre justo antes de cada update, para simular que otro guarda en el medio.
   `base` es el cliente que usa la función: sirve para mirar la versión (updated_at) de un registro o guardar como si fuera otro.
   `puedeBorrar` son las tablas donde la función puede borrar (sin esto, intentarlo es un error). Lo que se anota en audit_log queda en `auditoria`.
   `pushFalla` (recibe la suscripción) devuelve el error si ese aviso no se puede mandar. En `destinos` queda a qué endpoint fue cada aviso.
   `copias` ({ nombre: contenido }) son los archivos de la carpeta backups/ de Storage; lo que se borra ahí queda en `copiasBorradas`.
   `drive` es la carpeta de Google Drive: { archivos: [nombres], falla(pedido) } (`falla` devuelve { status, body } o tira error).
   Todo lo que se pide a Google queda en `pedidosDrive` ({ url, method, headers, body }). Sin `drive` es como no tener conexión.
   `usuario` ({ id, email }) es el de la sesión, y `arca` (recibe el pedido) devuelve la respuesta de ARCA.
   `kuotta` (recibe el pedido) devuelve { status, body } de Kuotta, o tira error; los pedidos quedan en `pedidosKuotta`. */
export function cargarFuncion(nombre, db, { ia, medios = {}, rol = 'admin', subidaFalla = false, voz, comando, secrets = {}, envioFalla, errorAlLeer, dolar, historialFalla, usuario = null, arca, antesDeGuardar, puedeBorrar = [], erroresFalla, pushFalla, copias = {}, drive, kuotta } = {}) {
  const auditoria = [], subidas = [], pedidosIA = [], pedidosVoz = [], pedidosDolar = [], copiasBorradas = [], pedidosDrive = [], pedidosKuotta = [];
  const env = { SUPABASE_URL: 'http://base', SUPABASE_SERVICE_ROLE_KEY: 'x', VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'x', WHATSAPP_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '1', WHATSAPP_TO_NUMBER: '1', WHATSAPP_OWNER_NUMBERS: '5491100000000:' + rol + ':Prueba', ...(ia || comando ? { ANTHROPIC_API_KEY: 'x' } : {}), ...(voz ? { OPENAI_API_KEY: 'clave-voz' } : {}), ...secrets };
  const mensajes = [], pushes = [], destinos = [], estados = []; let atender = null;
  const Deno = { env: { get: k => env[k] }, serve: h => { atender = h; } };
  const responderIA = async p => { pedidosIA.push(p); if (comando && p.tools) return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'comando', input: { comando: comando(p.messages[0].content) } }] }; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(await ia(p)) }] }; };
  const mensajesIA = { create: responderIA, stream: p => ({ finalMessage: () => responderIA(p) }) };
  const storage = { from: () => ({ createSignedUrl: async path => ({ data: { signedUrl: 'http://firmado/' + path }, error: null }), upload: async (path, bytes, o) => { if (subidaFalla) return { error: { message: 'sin espacio' } }; if (subidas.some(x => x.path === path)) return { error: { message: 'The resource already exists' } }; subidas.push({ path, size: bytes.byteLength ?? bytes.size, type: o.contentType }); if (path.startsWith('backups/')) copias[path.slice(8)] = await bytes.text(); return { error: null }; },
    list: async (_, { limit = 100, offset = 0, sortBy = {} } = {}) => { const L = Object.keys(copias).sort(); if (sortBy.order === 'desc') L.reverse(); return { data: L.slice(offset, offset + limit).map(name => ({ name })), error: null }; },
    download: async path => { const c = copias[path.replace(/^backups\//, '')]; return c == null ? { data: null, error: { message: 'Object not found' } } : { data: new Blob([c]), error: null }; },
    remove: async L => { L.forEach(p => { copiasBorradas.push(p); delete copias[p.replace(/^backups\//, '')]; }); return { error: null }; },
  }) };
  class ErrorIA extends Error {}
  const libreria = Object.assign(function () { this.messages = mensajesIA; this.beta = { messages: mensajesIA }; }, { AuthenticationError: class extends ErrorIA {}, RateLimitError: class extends ErrorIA {}, APIError: ErrorIA, setVapidDetails() {}, sendNotification: async (s, b) => { const mal = pushFalla && await pushFalla(s); if (mal) throw mal; destinos.push(s.endpoint); pushes.push(JSON.parse(b).body); } });
  const base = Object.assign(clienteDe(db, errorAlLeer, historialFalla, antesDeGuardar, puedeBorrar, auditoria, erroresFalla), { storage, auth: { getUser: async () => ({ data: { user: usuario } }) } });
  const dobles = { createClient: () => base, libreria };
  const fetchDoble = async (u, o) => {
    if (String(u).startsWith('https://api.openai.com/')) {
      pedidosVoz.push({ url: String(u), clave: o.headers.Authorization, datos: o.body });
      const text = await voz(o.body);
      return { ok: true, status: 200, json: async () => ({ text }) };
    }
    if (String(u).startsWith('https://api.argentinadatos.com/')) {
      pedidosDolar.push({ url: String(u), conLimite: Boolean(o && o.signal) });
      if (!dolar) throw new Error('sin internet');
      return { ok: true, status: 200, json: async () => dolar(String(u)) };
    }
    if (/^https:\/\/[a-z0-9]+\.googleapis\.com\//.test(String(u))) {
      const p = { url: String(u), method: (o && o.method) || 'GET', headers: (o && o.headers) || {}, body: o && o.body ? (typeof o.body === 'string' ? o.body : await o.body.text()) : '' };
      pedidosDrive.push(p);
      if (!drive) throw new Error('sin internet');
      const responder = (status, b) => ({ ok: status < 300, status, json: async () => b });
      const mal = drive.falla && await drive.falla(p);
      if (mal) return responder(mal.status, mal.body);
      if (p.url.startsWith('https://oauth2.')) return responder(200, { access_token: 'token-de-acceso', expires_in: 3599 });
      if (p.url.includes('/upload/')) { drive.archivos.push(JSON.parse(p.body.split('\r\n\r\n')[1].split('\r\n')[0]).name); return responder(200, { id: 'nuevo' }); }
      const nombre = new URL(p.url).searchParams.get('q').match(/^name='(.*?)' and /)[1];
      return responder(200, { files: drive.archivos.filter(x => x === nombre).map(id => ({ id })) });
    }
    if (String(u).startsWith('https://app.kuotta.com.ar/')) {
      const p = { url: String(u), method: (o && o.method) || 'GET', headers: (o && o.headers) || {} };
      pedidosKuotta.push(p);
      if (!kuotta) throw new Error('sin internet');
      const { status = 200, body } = await kuotta(p);
      return { ok: status < 300, status, json: async () => { if (body === undefined) throw new SyntaxError('no es JSON'); return JSON.parse(JSON.stringify(body)); } };
    }
    if (arca && /afip\.gov\.ar/.test(String(u))) return { ok: true, status: 200, text: async () => arca(o.body) };
    const medio = String(u).split('/').pop();
    if (medios[medio]) return String(u).startsWith('http://archivo/') ? { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer } : { ok: true, json: async () => ({ url: 'http://archivo/' + medio, mime_type: medios[medio] }) };
    mensajes.push(o && typeof o.body === 'string' ? o.body : '');
    const error = envioFalla && o && typeof o.body === 'string' ? envioFalla(JSON.parse(o.body)) : '';
    if (error) return { ok: false, status: 400, text: async () => JSON.stringify({ error: { message: error } }) };
    return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
  };
  new Function('Deno', '__dobles', 'fetch', 'Response', codigo(nombre))(Deno, dobles, fetchDoble, class { constructor(b, o) { this.body = b; this.status = (o && o.status) || 200; } clone() { return this; } async json() { return JSON.parse(this.body); } });
  const pedir = async (url = 'http://f/', { method = 'GET', body, clave = '', crudo, headers = {} } = {}) => {
    let leido = false; // como en un pedido real, el cuerpo se puede leer una sola vez
    const leer = x => { if (leido) throw new TypeError('Body already consumed'); leido = true; return x; };
    const r = await atender({ url, method, headers: { get: k => (k === 'Authorization' ? clave : headers[k] || '') }, json: async () => leer(body), arrayBuffer: async () => leer(new TextEncoder().encode(crudo ?? JSON.stringify(body)).buffer) });
    estados.push(r.status);
    try { return JSON.parse(r.body); } catch (e) { return r.body; }
  };
  return { pedir, mensajes, pushes, destinos, estados, subidas, pedidosIA, pedidosVoz, pedidosDolar, auditoria, base, copias, copiasBorradas, pedidosDrive, pedidosKuotta };
}
let n = 0;
// Un mensaje de WhatsApp entrante: texto, un archivo (`foto`: { image | document | audio }), o el botón "Confirmar" de una acción.
// `hora`: cuándo se mandó, en segundos (como lo informa Meta). `boton`: el id de un botón tal cual ('no'). `de`: desde qué número.
export async function whatsapp(f, { texto, accion, foto, hora, boton, de = '5491100000000' }) {
  const m = { id: 'm' + (++n), from: de, ...(hora ? { timestamp: String(hora) } : {}), ...(foto ? { type: Object.keys(foto)[0], ...foto } : texto ? { type: 'text', text: { body: texto } } : { type: 'interactive', interactive: { button_reply: { id: boton || 'ok:' + JSON.stringify(accion) } } }) };
  const antes = f.mensajes.length;
  await f.pedir('http://f/', { method: 'POST', body: { entry: [{ changes: [{ value: { messages: [m] } }] }] } });
  return f.mensajes.slice(antes).join('\n').replace(/\u00a0/g, ' ');
}
