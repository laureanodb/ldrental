// Base de datos falsa para los tests: imita lo que la app le pide a Supabase
// (from(tabla).select/insert/upsert/update/delete con eq, in, order, range, maybeSingle, single)
// y guarda todo en memoria. Nunca toca la red: los tests que guardan tienen que usarla.
// Como Supabase, nunca devuelve más de 1000 filas por pedido (aunque se pidan más con limit) y no avisa que cortó.
//
//   const base = usarBaseFalsa({ cars: [...] });   // la conecta a la app (setSb)
//   base.filas('payments')                          // lo que quedó guardado
//   base.faltan('historial_cambios')                // simula una tabla que no existe (PGRST205)
//   base.fallar('payments', 'sin permiso')          // simula un error del servidor en esa tabla
import { setSb } from '../../src/state.js';

const copia = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
let reloj = 0;
const ahora = () => new Date(Date.UTC(2026, 0, 1) + (++reloj) * 1000).toISOString();

export function crearBaseFalsa(inicial = {}) {
  const tablas = new Map();
  const faltantes = new Set(), errores = new Map(), pedidos = [];
  const tabla = t => { if (!tablas.has(t)) tablas.set(t, []); return tablas.get(t); };
  // Las colecciones de la app se guardan como { id, data, updated_at }.
  Object.entries(inicial).forEach(([t, L]) => { tabla(t).push(...L.map(o => ({ id: o.id, data: copia(Object.assign({}, o, { id: undefined })), updated_at: ahora() }))); });

  class Consulta {
    constructor(t) { this.t = t; this.op = 'select'; this.filtros = []; this.payload = null; this.modo = ''; this.devolver = false; this.rango = null; }
    select() { if (this.op === 'select') this.op = 'select'; else this.devolver = true; return this; }
    insert(v) { this.op = 'insert'; this.payload = v; return this; }
    upsert(v, o) { this.op = 'upsert'; this.payload = v; this.sinPisar = Boolean(o && o.ignoreDuplicates); return this; }
    update(v) { this.op = 'update'; this.payload = v; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(k, v) { this.filtros.push(r => campo(r, k) === v); return this; }
    neq(k, v) { this.filtros.push(r => campo(r, k) !== v); return this; }
    in(k, vs) { this.filtros.push(r => vs.includes(campo(r, k))); return this; }
    gte(k, v) { this.filtros.push(r => campo(r, k) >= v); return this; }
    lte(k, v) { this.filtros.push(r => campo(r, k) <= v); return this; }
    like() { return this; } ilike() { return this; } or() { return this; }
    is(k, v) { this.filtros.push(r => (campo(r, k) ?? null) === v); return this; }
    order() { return this; }
    limit(n) { this.rango = [0, n - 1]; return this; }
    range(a, b) { this.rango = [a, b]; return this; }
    maybeSingle() { this.modo = 'maybe'; return this; }
    single() { this.modo = 'single'; return this; }
    then(ok, mal) { return Promise.resolve().then(() => this.correr()).then(ok, mal); }
    correr() {
      pedidos.push({ tabla: this.t, op: this.op });
      if (faltantes.has(this.t)) return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public." + this.t + "' in the schema cache" } };
      if (errores.has(this.t)) return { data: null, error: { message: errores.get(this.t) } };
      const L = tabla(this.t);
      const coinciden = () => L.filter(r => this.filtros.every(f => f(r)));
      let out, total = null;
      if (this.op === 'insert' || this.op === 'upsert') {
        const filas = (Array.isArray(this.payload) ? this.payload : [this.payload]).map(r => Object.assign({ updated_at: ahora() }, copia(r)))
          .filter(r => !(this.sinPisar && L.some(x => x.id === r.id))); // como Supabase: lo que ya existe no se toca ni se devuelve
        filas.forEach(r => {
          if (!r.id) r.id = 'auto-' + (L.length + 1);
          const i = L.findIndex(x => x.id === r.id);
          if (i >= 0 && this.op === 'upsert') L[i] = r; else L.push(r);
        });
        out = filas;
      } else if (this.op === 'update') {
        out = coinciden(); out.forEach(r => Object.assign(r, copia(this.payload)));
      } else if (this.op === 'delete') {
        out = coinciden(); out.forEach(r => L.splice(L.indexOf(r), 1));
      } else {
        out = coinciden(); total = out.length;
        const [a, b] = this.rango || [0, Infinity];
        out = out.slice(a, Math.min(b + 1, a + 1000));
      }
      out = copia(out);
      if (this.modo === 'maybe') return { data: out[0] || null, error: null };
      if (this.modo === 'single') return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: 'no hay una sola fila' } };
      return { data: this.op === 'select' || this.devolver ? out : null, error: null, count: total ?? out.length };
    }
  }
  const campo = (r, k) => (k.startsWith('data->>') ? r.data?.[k.slice(7)] : k in r ? r[k] : r.data ? r.data[k] : undefined);
  const nada = () => ({ on() { return this; }, subscribe() { return this; }, unsubscribe() {}, send() {} });
  const cliente = {
    from: t => new Consulta(t),
    rpc: async () => ({ data: null, error: null }),
    channel: nada, removeChannel() {}, removeAllChannels() {},
    auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) },
    storage: { from: () => ({ upload: async () => ({ error: null }), download: async () => ({ data: null, error: null }), remove: async () => ({ error: null }), list: async () => ({ data: [], error: null }) }) },
  };
  return {
    cliente,
    // Lo guardado en una tabla, como objetos de la app ({ id, ...data }) o filas crudas (audit_log, etc.).
    filas: t => tabla(t).map(r => (r.data ? Object.assign({ id: r.id }, copia(r.data)) : copia(r))),
    pedidos: () => pedidos.slice(),
    faltan: t => { faltantes.add(t); },
    fallar: (t, msg) => { errores.set(t, msg); },
    arreglar: t => { faltantes.delete(t); errores.delete(t); },
  };
}

// Crea la base falsa y la conecta a la app. Devuelve la base para mirar lo guardado.
export function usarBaseFalsa(inicial) {
  const base = crearBaseFalsa(inicial);
  setSb(base.cliente);
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
  return base;
}
