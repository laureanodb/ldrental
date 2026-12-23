// Corre el código real de las funciones de Supabase contra datos en memoria (nada sale a la red ni a la base).
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const cache = new Map();
function codigo(nombre) {
  if (!cache.has(nombre)) cache.set(nombre, execFileSync(process.execPath, [join('tests', 'helpers', 'empaquetar-funcion.mjs'), join('supabase', 'functions', nombre, 'index.ts')], { encoding: 'utf8', maxBuffer: 1e8 }));
  return cache.get(nombre);
}
// Doble de supabase-js con lo que usan estas funciones. `db`: { tabla: [registro plano] }.
function clienteDe(db) {
  const tabla = t => db[t] || (db[t] = []);
  const fila = o => { const data = JSON.parse(JSON.stringify(o)); delete data.id; return { ...o, id: o.id, data }; };
  return { from: t => {
    let filas = tabla(t).slice(), uno = false, rango = null, cambio = null;
    const q = {
      select: () => q, order: () => q, delete: () => { throw new Error('la función intentó borrar en ' + t); },
      eq: (k, v) => { filas = filas.filter(x => x[k] === v); return q; },
      range: (a, b) => { rango = [a, b]; return q; }, maybeSingle: () => { uno = true; return q; },
      update: o => { cambio = o; return q; },
      insert: async () => ({ error: null }),
      upsert: async o => { const L = tabla(t), n = { id: o.id, ...o.data }, i = L.findIndex(x => x.id === o.id); if (i >= 0) L[i] = n; else L.push(n); return { error: null }; },
      then: (ok, mal) => Promise.resolve().then(() => {
        if (cambio) filas.forEach(x => Object.assign(x, cambio.data || cambio));
        const r = (rango ? filas.slice(rango[0], rango[1] + 1) : filas).map(fila);
        return { data: uno ? r[0] || null : r, error: null };
      }).then(ok, mal),
    };
    return q;
  } };
}
/* Devuelve { pedir(url, opciones), mensajes, pushes }: `pedir` llama a la función; `mensajes` son los textos
   mandados por WhatsApp y `pushes` los avisos. */
export function cargarFuncion(nombre, db) {
  const env = { SUPABASE_URL: 'http://base', SUPABASE_SERVICE_ROLE_KEY: 'x', VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'x', WHATSAPP_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '1', WHATSAPP_TO_NUMBER: '1', WHATSAPP_OWNER_NUMBERS: '5491100000000:admin:Prueba' };
  const mensajes = [], pushes = []; let atender = null;
  const Deno = { env: { get: k => env[k] }, serve: h => { atender = h; } };
  const dobles = { createClient: () => clienteDe(db), libreria: Object.assign(function () {}, { setVapidDetails() {}, sendNotification: async (_s, b) => { pushes.push(JSON.parse(b).body); } }) };
  const fetchDoble = async (_u, o) => { mensajes.push(o && typeof o.body === 'string' ? o.body : ''); return { ok: true, status: 200, json: async () => ({}), text: async () => '' }; };
  new Function('Deno', '__dobles', 'fetch', 'Response', codigo(nombre))(Deno, dobles, fetchDoble, class { constructor(b, o) { this.body = b; this.status = (o && o.status) || 200; } });
  const pedir = async (url = 'http://f/', { method = 'GET', body } = {}) => {
    const r = await atender({ url, method, headers: { get: () => '' }, json: async () => body });
    try { return JSON.parse(r.body); } catch (e) { return r.body; }
  };
  return { pedir, mensajes, pushes };
}
let n = 0;
// Un mensaje de WhatsApp entrante: texto, o el botón "Confirmar" de una acción.
export async function whatsapp(f, { texto, accion }) {
  const m = { id: 'm' + (++n), from: '5491100000000', ...(texto ? { type: 'text', text: { body: texto } } : { type: 'interactive', interactive: { button_reply: { id: 'ok:' + JSON.stringify(accion) } } }) };
  const antes = f.mensajes.length;
  await f.pedir('http://f/', { method: 'POST', body: { entry: [{ changes: [{ value: { messages: [m] } }] }] } });
  return f.mensajes.slice(antes).join('\n').replace(/\u00a0/g, ' ');
}
