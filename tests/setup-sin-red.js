// Se corre antes de cada archivo de tests: ningún test puede conectarse a internet ni a un Supabase real.
// Para guardar, los tests usan la base falsa de tests/helpers/base-falsa.js (o el modo sin conexión).
import { vi } from 'vitest';

const bloqueado = que => { throw new Error('Los tests no pueden usar la red (' + que + '). Usá la base falsa de tests/helpers/base-falsa.js.'); };
globalThis.fetch = vi.fn(async url => bloqueado('fetch ' + String(url).slice(0, 80)));
globalThis.WebSocket = class { constructor(url) { bloqueado('WebSocket ' + url); } };
if (globalThis.XMLHttpRequest) globalThis.XMLHttpRequest.prototype.open = function (m, url) { bloqueado('XMLHttpRequest ' + url); };

// Los tests que no eligen un rol (profilesEnabled: false) corren como una instalación sin la tabla de roles, donde todos
// administran. En la app de verdad se empieza en 'cargando', sin permisos: eso se prueba en tests/perfil.test.js.
// Va en beforeAll, y no suelto, para no cargar state.js antes de los vi.mock de cada archivo.
import { beforeAll } from 'vitest';
beforeAll(async () => { (await import('../src/state.js')).S.perfilEstado = 'sin-tabla'; });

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
