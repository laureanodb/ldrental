import { tablaFalta, marcarTabla, esTablaFaltante } from './tablas.js';
import { S, sb } from './state.js';
import { toast } from './modal.js';
import { render } from './nav.js';
import { normCar } from './constants.js';
import { queueOp, getQueue, setQueue, cacheCollection, readCachedCollection, programarCache, isNetworkError } from './offline.js';
import { modoConsultaActivo, rolSoloLectura } from './consulta.js';
import { tocarDatos } from './memo.js';
import { isAdmin } from './roles.js';
import { settings } from './settings.js';
import { conCotizacion } from './dolar.js';
import { anotarCambios, anotarLote } from './historial-cambios.js';
import { alPapelera } from './forms/papelera.js';
import { camposCambiados, combinar, preguntarConflicto } from './conflictos.js';
import { money } from './utils.js';
import { mesCerradoDe } from '../supabase/functions/_shared/mes-cerrado.js';

/* Gastos y mantenimientos que superan el monto de aprobación, cargados por alguien que no es
   administrador, quedan en S.pendientes hasta que se aprueban: no cuentan en ningún número. */
const CON_APROBACION = ['gastos', 'mantenimientos'];
// Los registros nuevos de estas tablas guardan el dólar de su día (ver dolar.js).
const CON_COTIZACION = ['payments', 'gastos', 'mantenimientos'];
const esPendiente = o => Boolean(o && o.pendienteAprobacion);
function pendientesDe(col) { if (!S.pendientes) S.pendientes = {}; return S.pendientes[col] || (S.pendientes[col] = []); }
const todasDe = col => (CON_APROBACION.includes(col) ? S[col].concat(pendientesDe(col)) : S[col]);
// Asigna una colección completa separando lo pendiente de aprobación.
export function asignarColeccion(col, rows) {
  if (CON_APROBACION.includes(col)) { S[col] = rows.filter(x => !esPendiente(x)); S.pendientes[col] = rows.filter(esPendiente); }
  else S[col] = rows;
  tocarDatos();
}
function necesitaAprobacion(col, obj) {
  if (!CON_APROBACION.includes(col) || isAdmin() || obj.aprobado) return false;
  const umbral = +settings.aprobacionUmbral || 0;
  if (!umbral || (+obj.costo || 0) < umbral) return false;
  const ex = todasDe(col).find(x => x.id === obj.id);
  return !(ex && !esPendiente(ex) && (+obj.costo || 0) <= (+ex.costo || 0));
}

export function rowOf(obj) { const d = Object.assign({}, obj); delete d.id; return { id: obj.id, data: d, updated_at: new Date().toISOString() }; }
export function putLocal(col, obj) {
  if (CON_APROBACION.includes(col)) {
    if (esPendiente(obj)) S[col] = S[col].filter(x => x.id !== obj.id);
    else S.pendientes[col] = pendientesDe(col).filter(x => x.id !== obj.id);
  }
  const L = CON_APROBACION.includes(col) && esPendiente(obj) ? pendientesDe(col) : S[col];
  const i = L.findIndex(x => x.id === obj.id); if (i >= 0) L[i] = obj; else L.push(obj);
  tocarDatos(); programarCache(col, () => todasDe(col));
}
function quitarLocal(col, id) {
  S[col] = S[col].filter(x => x.id !== id);
  if (CON_APROBACION.includes(col)) S.pendientes[col] = pendientesDe(col).filter(x => x.id !== id);
  tocarDatos(); programarCache(col, () => todasDe(col));
}

/* Versión (updated_at) que tiene este celular de cada registro. Al guardar, solo se pisa
   si en el servidor sigue esa misma versión; si alguien guardó otra cosa en el medio,
   se combinan los cambios o se pregunta (ver conflictos.js). */
const versiones = new Map();
const claveVer = (col, id) => col + '\u0000' + id;
export function anotarVersion(col, id, v) { if (v) versiones.set(claveVer(col, id), v); else versiones.delete(claveVer(col, id)); }

/* Meses cerrados (Más → Cobros → Cierre de mes): cobros, gastos, depósitos y arreglos de
   esos meses solo los cambia un administrador, y queda anotado. */
const mesCerrado = (col, obj) => mesCerradoDe(settings.mesesCerrados, col, obj);
const nombreMes = m => new Date(m + '-02').toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });

/* Cambios que el dueño quiere saber: borrar un cobro, cambiar un monto de contrato,
   condonar deuda o tocar un mes cerrado. Se anotan en la auditoría con "sensible:". */
function cambiosSensibles(col, base, obj, borrado) {
  const out = [];
  const pat = id => { const c = (S.cars || []).find(x => x.id === id); return c ? c.patente : ''; };
  if (col === 'payments' && borrado) out.push('borró un cobro de ' + money(base.monto) + (pat(base.carId) ? ' (' + pat(base.carId) + ')' : '') + ' del ' + String(base.fecha || '').split('-').reverse().join('/'));
  if (col === 'payments' && base && obj && +base.monto !== +obj.monto) out.push('cambió un cobro' + (pat(obj.carId) ? ' de ' + pat(obj.carId) : '') + ' de ' + money(base.monto) + ' a ' + money(obj.monto));
  if (col === 'cars' && base && obj && base.choferId && +base.monto && +obj.monto && +base.monto !== +obj.monto) out.push('cambió el monto de ' + (obj.patente || 'un auto') + ' de ' + money(base.monto) + ' a ' + money(obj.monto));
  if (col === 'cars' && base && obj) {
    const viejos = new Set((base.ajustesDeuda || []).map(a => a.id));
    (obj.ajustesDeuda || []).filter(a => !viejos.has(a.id) && +a.monto > 0).forEach(a => out.push('le descontó ' + money(a.monto) + ' de deuda a ' + (obj.patente || 'un auto') + (a.motivo ? ': ' + String(a.motivo).slice(0, 60) : '')));
  }
  const m = mesCerrado(col, obj) || mesCerrado(col, base);
  if (m) out.push((borrado ? 'borró ' : 'cambió ') + (col === 'payments' ? 'un cobro' : 'un registro') + ' de ' + nombreMes(m) + ', que estaba cerrado');
  return out;
}

/* Cambios propios: cuando Supabase avisa en vivo de un cambio que hicimos desde
   este mismo celular, no hace falta volver a aplicarlo ni redibujar. */
const ecos = new Map();
function anotarEco(col, id, marca) {
  const k = col + '\u0000' + id;
  const l = ecos.get(k) || []; l.push(marca); ecos.delete(k); ecos.set(k, l.slice(-5));
  if (ecos.size > 500) ecos.delete(ecos.keys().next().value);
}
function esEco(col, id, marca) {
  const k = col + '\u0000' + id, l = ecos.get(k);
  const i = l ? l.indexOf(marca) : -1;
  if (i < 0) return false;
  l.splice(i, 1); if (!l.length) ecos.delete(k);
  return true;
}
const fechaMs = v => { const t = Date.parse(v); return isNaN(t) ? null : t; };

/* Aplica a S los cambios que llegan en vivo (sin volver a descargar la tabla entera).
   Devuelve true si algo cambió y hay que redibujar, o 'recargar' si el aviso vino
   incompleto y conviene traer la colección de nuevo. */
export function aplicarCambios(col, eventos) {
  let cambio = false;
  for (const p of eventos) {
    const tipo = p.eventType;
    if (tipo === 'DELETE') {
      const id = p.old && p.old.id;
      if (id == null) return 'recargar';
      anotarVersion(col, id, null);
      if (esEco(col, id, 'borrado')) continue;
      if (todasDe(col).some(x => x.id === id)) { quitarLocal(col, id); cambio = true; }
      continue;
    }
    const row = p.new;
    if (!row || row.id == null || !row.data || typeof row.data !== 'object') return 'recargar';
    anotarVersion(col, row.id, row.updated_at);
    if (esEco(col, row.id, fechaMs(row.updated_at))) continue;
    let obj = Object.assign({ id: row.id }, row.data);
    if (col === 'cars') obj = normCar(obj);
    putLocal(col, obj); cambio = true;
  }
  return cambio;
}


function logAudit(accion, tabla, registroId) {
  if (!S.user) return;
  sb.from('audit_log').insert({ user_id: S.user.id, user_email: S.user.email, accion, tabla, registro_id: registroId }).then(() => {}, () => {});
}

export async function fetchAll(col) {
  // Primera página + total de filas; el resto de las páginas se piden todas juntas.
  const step = 1000;
  const first = await sb.from(col).select('id,data,updated_at', { count: 'exact' }).order('id').range(0, step - 1);
  if (first.error) throw first.error;
  let out = first.data || [];
  if (out.length === step) {
    const total = first.count != null ? first.count : 0;
    if (total > step) {
      const pages = [];
      for (let from = step; from < total; from += step) pages.push(sb.from(col).select('id,data,updated_at').order('id').range(from, from + step - 1));
      const rs = await Promise.all(pages);
      rs.forEach(r => { if (r.error) throw r.error; });
      out = out.concat(...rs.map(r => r.data));
    }
  }
  // Si entraron filas nuevas mientras se descargaba, seguir hasta la última página.
  while (out.length && out.length % step === 0) {
    const r = await sb.from(col).select('id,data,updated_at').order('id').range(out.length, out.length + step - 1);
    if (r.error) throw r.error;
    out = out.concat(r.data);
    if (r.data.length < step) break;
  }
  const vistos = new Set();
  out.forEach(x => anotarVersion(col, x.id, x.updated_at));
  return out.filter(x => (vistos.has(x.id) ? false : vistos.add(x.id))).map(x => Object.assign({ id: x.id }, x.data || {}));
}
let avisoSinConexion = 0;
export async function load(col) {
  if (tablaFalta(col)) { asignarColeccion(col, []); return true; }
  try {
    let rows = await fetchAll(col);
    if (col === 'cars') rows = rows.map(normCar);
    asignarColeccion(col, rows); cacheCollection(col, rows); return true;
  } catch (e) {
    // Tabla que no existe en Supabase (ej. encuestas): se anota y no se vuelve a pedir por unas horas.
    if (esTablaFaltante(e)) { marcarTabla(col, true); asignarColeccion(col, []); return true; }
    // Si ya hay datos en pantalla se mantienen (pueden ser más nuevos que la copia guardada).
    const cached = todasDe(col).length ? null : await readCachedCollection(col);
    if (cached || todasDe(col).length) {
      if (cached) asignarColeccion(col, cached);
      if (Date.now() - avisoSinConexion > 10000) { avisoSinConexion = Date.now(); toast('Sin conexión: mostrando la última copia guardada en este celular.'); }
      return true;
    }
    toast('No se pudieron cargar los datos (' + ((e && e.message) || 'error') + ')'); return false;
  }
}
/* `soloSiFalta`: para lo que la app crea sola con id fijo. Si ese registro ya existe (acá o en el servidor, porque lo
   creó otro celular) no lo toca y devuelve false: nunca pisa un importe corregido a mano, tampoco desde la cola.
   `talCual`: para lo que se recupera de la papelera, que vuelve como estaba, sin agregarle la cotización del dólar.
   `origen`: cómo figura en el historial de cambios ('manual', 'importacion' o 'restauracion').
   `soloCambios`: para marcas chicas (ej. "visto"). Lee lo que hay ahora en el servidor y le pone solo los campos que
   cambiaron acá, también desde la cola: nunca pisa lo demás ni vuelve a crear algo que otra persona borró.
   `alChocar(antes, mio, servidor)`: con soloCambios y conexión, si en el servidor hay otra cosa que acá, decide si se
   guarda lo mío ('mio') o queda lo de la otra persona ('suyo': no guarda y save devuelve false). */
export async function save(col, obj, { soloSiFalta = false, talCual = false, origen = 'manual', soloCambios = false, alChocar = null } = {}) {
  if (modoConsultaActivo()) { toast(rolSoloLectura() ? 'Tu usuario es de solo lectura: no puede cargar ni cambiar datos' : 'No se puede guardar: modo solo consulta activado', 'error'); return false; }
  const base = todasDe(col).find(x => x.id === obj.id);
  if (soloSiFalta && base) return false;
  const cerrado = mesCerrado(col, obj) || mesCerrado(col, base);
  if (cerrado && !isAdmin()) { toast(nombreMes(cerrado) + ' está cerrado: solo un administrador puede cambiar sus cobros y gastos.', 'error'); return false; }
  if (CON_COTIZACION.includes(col) && !talCual) obj = conCotizacion(obj, base);
  if (necesitaAprobacion(col, obj)) {
    obj = Object.assign({}, obj, { pendienteAprobacion: true, solicitadoPor: (S.user && S.user.email) || '', solicitadoFecha: new Date().toISOString().slice(0, 10) });
    setTimeout(() => toast('Supera el monto de aprobación: queda pendiente hasta que lo apruebe un administrador'), 80);
  }
  const op = Object.assign({ type: 'save', col, obj, antes: base || null }, soloSiFalta ? { soloSiFalta } : {}, soloCambios && base ? { soloCambios } : {});
  if (!navigator.onLine) {
    putLocal(col, obj); render(); queueOp(op);
    toast('Guardado sin conexión, se sincroniza solo cuando vuelva internet'); return true;
  }
  let previo = base; // contra qué se compara para el historial
  try {
    const r = soloSiFalta ? await insertarSiFalta(col, obj) : op.soloCambios ? await guardarSoloCambios(col, obj, base, servidor => { previo = servidor; }, alChocar) : await guardarConVersion(col, obj, base, servidor => { previo = servidor; });
    if (r === 'error') return false;
    if (r === 'suyo') return !soloSiFalta && !alChocar;
    if (r === 'borrado') { quitarLocal(col, obj.id); render(); toast('Otra persona ya lo había borrado'); return false; }
    obj = r;
  } catch (e) {
    putLocal(col, obj); render(); queueOp(op);
    toast('Guardado sin conexión, se sincroniza solo cuando vuelva internet'); return true;
  }
  putLocal(col, obj); render(); logAudit('guardado', col, obj.id);
  anotarCambios(col, previo, obj, origen);
  cambiosSensibles(col, base, obj, false).forEach(t => logAudit('sensible:' + t, col, obj.id));
  return true;
}
// Alta que no pisa: devuelve el objeto, 'suyo' si ya estaba en el servidor (y lo trae a este celular) o 'error'.
async function insertarSiFalta(col, obj, traer = true) {
  const row = rowOf(obj); anotarEco(col, obj.id, fechaMs(row.updated_at));
  const r = await sb.from(col).upsert(row, { onConflict: 'id', ignoreDuplicates: true }).select('id,updated_at');
  if (r.error) { toast('No se pudo guardar: ' + r.error.message); return 'error'; }
  if (r.data && r.data.length) { anotarVersion(col, obj.id, r.data[0].updated_at); return obj; }
  if (!traer) return 'suyo';
  const srv = await sb.from(col).select('id,data,updated_at').eq('id', obj.id).maybeSingle();
  if (srv.error) { toast('No se pudo leer lo guardado: ' + srv.error.message); return 'error'; }
  if (srv.data) { anotarVersion(col, obj.id, srv.data.updated_at); putLocal(col, Object.assign({ id: srv.data.id }, srv.data.data || {})); render(); }
  return 'suyo';
}
// Pone sobre lo que hay ahora en el servidor solo los campos que cambiaron entre `antes` y `obj`.
// Devuelve el objeto guardado, 'borrado' si ya no existe, o 'error'. `alLeer` recibe lo que había en el servidor.
async function guardarSoloCambios(col, obj, antes, alLeer, alChocar) {
  for (let intento = 0; intento < 3; intento++) {
    const srv = await sb.from(col).select('id,data,updated_at').eq('id', obj.id).maybeSingle();
    if (srv.error) { toast('No se pudo guardar: ' + srv.error.message); return 'error'; }
    if (!srv.data) { anotarVersion(col, obj.id, null); return 'borrado'; }
    let servidor = Object.assign({ id: srv.data.id }, srv.data.data || {});
    if (col === 'cars') servidor = normCar(servidor);
    if (alChocar && camposCambiados(antes, servidor).length && (await alChocar(antes, obj, servidor)) === 'suyo') {
      anotarVersion(col, obj.id, srv.data.updated_at); putLocal(col, servidor); render(); return 'suyo';
    }
    const nuevo = combinar(servidor, obj, antes);
    const row = rowOf(nuevo); anotarEco(col, obj.id, fechaMs(row.updated_at));
    const r = await sb.from(col).update({ data: row.data, updated_at: row.updated_at }).eq('id', obj.id).eq('updated_at', srv.data.updated_at).select('id,updated_at');
    if (r.error) { toast('No se pudo guardar: ' + r.error.message); return 'error'; }
    if (r.data && r.data.length) { anotarVersion(col, obj.id, r.data[0].updated_at); alLeer(servidor); return nuevo; }
  }
  toast('No se pudo guardar: muchos cambios al mismo tiempo. Probá de nuevo.'); return 'error';
}
// Guarda solo si nadie cambió el registro desde que lo cargamos. Devuelve el objeto guardado
// (puede ser la combinación con lo del otro), 'suyo' si se eligió lo de la otra persona, o 'error'.
// Si hubo que combinar, pasa por `alCombinar` lo que había en el servidor: el historial compara contra eso, así lo
// que cambió la otra persona no queda anotado a nombre del que guarda ahora.
async function guardarConVersion(col, obj, base, alCombinar) {
  const conocida = versiones.get(claveVer(col, obj.id));
  for (let intento = 0; intento < 3; intento++) {
    const row = rowOf(obj); anotarEco(col, obj.id, fechaMs(row.updated_at));
    const r = conocida || intento
      ? await sb.from(col).update({ data: row.data, updated_at: row.updated_at }).eq('id', obj.id).eq('updated_at', versiones.get(claveVer(col, obj.id))).select('id,updated_at')
      : await sb.from(col).upsert(row).select('id,updated_at');
    if (r.error) { toast('No se pudo guardar: ' + r.error.message); return 'error'; }
    if (r.data && r.data.length) { anotarVersion(col, obj.id, r.data[0].updated_at); return obj; }
    // Nadie con esa versión: o lo borraron, o alguien guardó en el medio.
    const srv = await sb.from(col).select('id,data,updated_at').eq('id', obj.id).maybeSingle();
    if (srv.error) { toast('No se pudo guardar: ' + srv.error.message); return 'error'; }
    if (!srv.data) { anotarVersion(col, obj.id, null); const u = await sb.from(col).upsert(row).select('id,updated_at'); if (u.error) { toast('No se pudo guardar: ' + u.error.message); return 'error'; } anotarVersion(col, obj.id, u.data && u.data[0] && u.data[0].updated_at); return obj; }
    let servidor = Object.assign({ id: srv.data.id }, srv.data.data || {});
    if (col === 'cars') servidor = normCar(servidor);
    anotarVersion(col, obj.id, srv.data.updated_at);
    const mios = camposCambiados(base, obj), suyos = camposCambiados(base, servidor);
    const choque = base ? mios.filter(k => suyos.includes(k)) : mios.filter(k => JSON.stringify(obj[k]) !== JSON.stringify(servidor[k]));
    if (choque.length) {
      const eleccion = await preguntarConflicto(choque);
      if (eleccion === 'suyo') { putLocal(col, servidor); render(); toast('Quedó lo de la otra persona'); return 'suyo'; }
    }
    obj = combinar(servidor, obj, base || servidor);
    base = servidor; alCombinar(servidor);
  }
  toast('No se pudo guardar: muchos cambios al mismo tiempo. Probá de nuevo.'); return 'error';
}
/* Guardado para importaciones. A diferencia de save():
   - devuelve un resultado explícito { estado: 'ok' | 'error' | 'sin_conexion', motivo, pasajero };
   - nunca da por guardado algo que solo quedó en la cola offline;
   - no abre el diálogo de conflicto: si un registro existente cambió en el servidor, falla y se reintenta
     después con los datos nuevos (la importación vuelve a armar el plan).
   No dibuja la pantalla: la importación dibuja una sola vez al final. */
const esPasajero = e => {
  const st = +(e && e.status) || (e && /^\d{3}$/.test(String(e.code || '')) ? +e.code : 0);
  const m = String((e && (e.message || e.details)) || '').toLowerCase();
  return st === 429 || st >= 500 || /timeout|timed out|fetch|network|rate limit|too many|jwt|token|temporar|unavailable|econn|socket|aborted/.test(m);
};
export async function guardarImportacion(col, obj) {
  if (modoConsultaActivo()) return { estado: 'error', motivo: 'tu usuario no puede cargar datos' };
  const base = todasDe(col).find(x => x.id === obj.id);
  const cerrado = mesCerrado(col, obj) || mesCerrado(col, base);
  if (cerrado && !isAdmin()) return { estado: 'error', motivo: nombreMes(cerrado) + ' está cerrado' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { estado: 'sin_conexion', motivo: 'sin conexión a internet' };
  try {
    const row = rowOf(obj); anotarEco(col, obj.id, fechaMs(row.updated_at));
    const conocida = base ? versiones.get(claveVer(col, obj.id)) : null;
    const r = conocida
      ? await sb.from(col).update({ data: row.data, updated_at: row.updated_at }).eq('id', obj.id).eq('updated_at', conocida).select('id,updated_at')
      : await sb.from(col).upsert(row).select('id,updated_at');
    if (r.error) return { estado: 'error', motivo: r.error.message || 'error del servidor', pasajero: esPasajero(r.error) };
    let ver = r.data && r.data.length ? r.data[0].updated_at : null;
    if (!ver) {
      // Puede ser un reintento de algo que ya entró (el primer intento llegó pero la respuesta no): si en el
      // servidor está justo esto, está bien; si no, alguien lo cambió en el medio.
      const srv = await sb.from(col).select('id,data,updated_at').eq('id', obj.id).maybeSingle();
      if (srv.error) return { estado: 'error', motivo: srv.error.message || 'error del servidor', pasajero: esPasajero(srv.error) };
      if (!srv.data || JSON.stringify(srv.data.data) !== JSON.stringify(row.data)) return { estado: 'error', motivo: 'el registro cambió en el servidor mientras se importaba; volvé a elegir la planilla' };
      ver = srv.data.updated_at;
    }
    anotarVersion(col, obj.id, ver);
    putLocal(col, obj);
    anotarCambios(col, base, obj, 'importacion');
    return { estado: 'ok' };
  } catch (e) {
    if (isNetworkError(e) && typeof navigator !== 'undefined' && navigator.onLine === false) return { estado: 'sin_conexion', motivo: 'se perdió la conexión' };
    return { estado: 'error', motivo: (e && e.message) || 'error al guardar', pasajero: true };
  }
}
// Anota en la auditoría el resultado de una importación (fecha, usuario, archivo y totales).
export function auditarImportacion(texto, tipo = 'importacion') { logAudit(tipo + ':' + String(texto).slice(0, 480), tipo, null); }

// Alta en lote (importaciones): manda de a 200 filas nuevas, anota sus versiones y dibuja una sola vez.
// Devuelve cuántas se guardaron. Solo para registros nuevos: los cambios a existentes van por save().
export async function guardarLote(col, arr, accion) {
  if (modoConsultaActivo()) { toast('Tu usuario no puede cargar datos', 'error'); return 0; }
  let n = 0;
  for (let i = 0; i < arr.length; i += 200) {
    const parte = arr.slice(i, i + 200);
    const r = await sb.from(col).upsert(parte.map(rowOf)).select('id,updated_at');
    if (r.error) { toast('Se cortó la importación después de ' + n + ': ' + r.error.message, 'error'); break; }
    (r.data || []).forEach(x => anotarVersion(col, x.id, x.updated_at));
    anotarLote(col, parte.map(o => [todasDe(col).find(x => x.id === o.id), o]), 'importacion');
    parte.forEach(o => putLocal(col, o));
    n += parte.length;
  }
  if (n) { render(); logAudit((accion || 'alta_en_lote') + '(' + n + ')', col, null); }
  return n;
}
export async function saveMany(col, arr) {
  for (let i = 0; i < arr.length; i += 200) {
    const parte = arr.slice(i, i + 200);
    const r = await sb.from(col).upsert(parte.map(rowOf));
    if (r.error) { toast('No se pudo restaurar: ' + r.error.message); return false; }
    // Por tanda: si se corta a la mitad, lo que ya entró queda anotado igual.
    anotarLote(col, parte.map(o => [todasDe(col).find(x => x.id === o.id), o]), 'restauracion');
    parte.forEach(o => putLocal(col, o));
  }
  if (arr.length) logAudit('restauracion_masiva(' + arr.length + ')', col, null);
  return true;
}
export async function remove(col, id) {
  if (modoConsultaActivo()) { toast(rolSoloLectura() ? 'Tu usuario es de solo lectura: no puede borrar' : 'No se puede eliminar: modo solo consulta activado', 'error'); return false; }
  const previo = (S[col] || []).find(x => x.id === id) || ((S.pendientes || {})[col] || []).find(x => x.id === id);
  const cerrado = mesCerrado(col, previo);
  if (cerrado && !isAdmin()) { toast(nombreMes(cerrado) + ' está cerrado: solo un administrador puede borrar sus cobros y gastos.', 'error'); return false; }
  alPapelera(col, previo);
  if (!navigator.onLine) {
    quitarLocal(col, id); render(); queueOp({ type: 'remove', col, id, antes: previo || null });
    toast('Eliminado sin conexión, se sincroniza solo cuando vuelva internet'); return true;
  }
  try {
    anotarEco(col, id, 'borrado');
    const r = await sb.from(col).delete().eq('id', id);
    if (r.error) { toast('No se pudo eliminar: ' + r.error.message); return false; }
  } catch (e) {
    quitarLocal(col, id); render(); queueOp({ type: 'remove', col, id, antes: previo || null });
    toast('Eliminado sin conexión, se sincroniza solo cuando vuelva internet'); return true;
  }
  quitarLocal(col, id); render(); logAudit('eliminado', col, id);
  anotarCambios(col, previo, null, 'manual');
  anotarVersion(col, id, null);
  if (previo) cambiosSensibles(col, previo, null, true).forEach(t => logAudit('sensible:' + t, col, id));
  return true;
}

export async function flushQueue() {
  const q = getQueue();
  if (!q.length || !navigator.onLine) return;
  const remaining = [];
  let done = 0;
  for (const op of q) {
    try {
      if (op.type === 'save' && op.soloSiFalta) {
        // Si además se corrigió sin conexión, vale esa corrección (viene después en la cola): no traer lo del servidor.
        const sigue = q.slice(q.indexOf(op) + 1).some(o => o.col === op.col && (o.obj ? o.obj.id : o.id) === op.obj.id);
        const r = await insertarSiFalta(op.col, op.obj, !sigue);
        if (r === 'error') { remaining.push(op); continue; }
        if (r !== 'suyo') { logAudit('guardado', op.col, op.obj.id); anotarCambios(op.col, null, op.obj, 'sin_conexion'); }
      } else if (op.type === 'save' && op.soloCambios && op.antes) {
        let previo = op.antes;
        const r = await guardarSoloCambios(op.col, op.obj, op.antes, servidor => { previo = servidor; });
        if (r === 'error') { remaining.push(op); continue; }
        if (r === 'borrado') quitarLocal(op.col, op.obj.id);
        else { putLocal(op.col, r); logAudit('guardado', op.col, op.obj.id); anotarCambios(op.col, previo, r, 'sin_conexion'); }
      } else if (op.type === 'save') {
        const r = await sb.from(op.col).upsert(rowOf(op.obj));
        if (r.error) { remaining.push(op); continue; }
        logAudit('guardado', op.col, op.obj.id);
        // Sin `antes` (cola de una versión vieja de la app) no se sabe si era nuevo: no se inventa.
        if (op.antes !== undefined) anotarCambios(op.col, op.antes, op.obj, 'sin_conexion');
      } else if (op.type === 'remove') {
        const r = await sb.from(op.col).delete().eq('id', op.id);
        if (r.error) { remaining.push(op); continue; }
        logAudit('eliminado', op.col, op.id);
        if (op.antes) anotarCambios(op.col, op.antes, null, 'sin_conexion');
      }
      done++;
    } catch (e) { remaining.push(op); }
  }
  setQueue(remaining);
  if (done) toast('Sincronizado: ' + done + ' cambio' + (done === 1 ? '' : 's') + ' pendiente' + (done === 1 ? '' : 's'));
  render();
}
