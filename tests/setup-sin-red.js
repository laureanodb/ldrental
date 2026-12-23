// Se corre antes de cada archivo de tests: ningún test puede conectarse a internet ni a un Supabase real.
// Para guardar, los tests usan la base falsa de tests/helpers/base-falsa.js (o el modo sin conexión).
import { vi } from 'vitest';

const bloqueado = que => { throw new Error('Los tests no pueden usar la red (' + que + '). Usá la base falsa de tests/helpers/base-falsa.js.'); };
globalThis.fetch = vi.fn(async url => bloqueado('fetch ' + String(url).slice(0, 80)));
globalThis.WebSocket = class { constructor(url) { bloqueado('WebSocket ' + url); } };
if (globalThis.XMLHttpRequest) globalThis.XMLHttpRequest.prototype.open = function (m, url) { bloqueado('XMLHttpRequest ' + url); };
