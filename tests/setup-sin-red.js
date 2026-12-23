// Se corre antes de cada archivo de tests: ningún test puede conectarse a internet ni a un Supabase real.
// Para guardar, los tests usan la base falsa de tests/helpers/base-falsa.js (o el modo sin conexión).
import { vi } from 'vitest';

const bloqueado = que => { throw new Error('Los tests no pueden usar la red (' + que + '). Usá la base falsa de tests/helpers/base-falsa.js.'); };
globalThis.fetch = vi.fn(async url => bloqueado('fetch ' + String(url).slice(0, 80)));
globalThis.WebSocket = class { constructor(url) { bloqueado('WebSocket ' + url); } };
if (globalThis.XMLHttpRequest) globalThis.XMLHttpRequest.prototype.open = function (m, url) { bloqueado('XMLHttpRequest ' + url); };

// Temporizadores de la app (avisos que se borran solos, focos, etc.) que quedan pendientes cuando un
// archivo de tests termina: se cancelan, para que no se disparen sin pantalla ("document is not defined").
import { afterAll } from 'vitest';
const pendientes = new Set();
const ponerReal = globalThis.setTimeout, sacarReal = globalThis.clearTimeout;
globalThis.setTimeout = function (fn, ms, ...args) {
  const id = ponerReal(function () { pendientes.delete(id); if (typeof fn === 'function') fn(...args); }, ms);
  pendientes.add(id);
  return id;
};
globalThis.clearTimeout = function (id) { pendientes.delete(id); return sacarReal(id); };
afterAll(() => { pendientes.forEach(id => sacarReal(id)); pendientes.clear(); });
