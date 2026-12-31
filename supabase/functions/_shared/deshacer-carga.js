// Deshacer la última carga hecha por WhatsApp: reglas puras, sin red ni base. Las usa whatsapp-webhook.
//
// Después de cada carga, el bot anota qué cambió en una fila de app_settings por número de teléfono:
//   { cargas: [{ id, ts, partes, deshecha }], pide: { i, ts } }
// `pide` es la pregunta "¿la deshago?" que espera un sí o un no escrito. No alcanza con historial_cambios: no guarda
// gastos, arreglos, stock ni recordatorios, y las listas largas (km, archivos) quedan resumidas.
// Cada parte es un registro tocado:
//   { col, id, nuevo }   lo creó (nuevo: cómo lo dejó)
//   { col, id, campos }  lo modificó: [{ k, antes, despues }], o [{ k, sumo }] si solo agregó elementos a una lista
//   { col, id, sinAntes: true }  no se pudo leer cómo estaba: no se puede deshacer
import { diferencias, igual } from './historial-cambios.js';

export const HORAS_DESHACER = 24;
const MINUTOS_PREGUNTA = 10; // cuánto vale un "sí" escrito; el botón vence como los demás
const MAX_CARGAS = 10;
export const idCargas = tel => 'whatsapp-cargas-' + tel;

/* ---------- Qué dice el texto (sin acentos, en minúscula) ---------- */

export const pideDeshacer = t => /^(quiero\s+|podes\s+)?(deshacer(lo|la)?|deshace(lo|la|me)?|deshaz(lo|la)?)\b/.test(t);
export const diceSi = t => /^(si|confirmo|confirmar)([\s,]+deshace(r|lo|la|rlo|rla)?)?[\s.,]*$/.test(t);
export const diceNo = t => /^(no|cancelar|cancela)([\s,]+gracias)?[\s.,]*$/.test(t);

/* ---------- La lista de cargas de un número ---------- */

const reciente = (c, ahora) => ahora - c.ts <= HORAS_DESHACER * 3600e3;
export const ultimaCarga = (cargas, ahora) => (cargas || []).filter(c => !c.deshecha && reciente(c, ahora)).pop() || null;
export function sumarCarga(x, carga, ahora) {
  return Object.assign({}, x, { pide: null, cargas: (x.cargas || []).filter(c => reciente(c, ahora)).concat([carga]).slice(-MAX_CARGAS) });
}
// De una deshecha queda solo la marca, para contestar bien si se toca el botón otra vez.
export const marcarDeshecha = (x, id, ahora) => Object.assign({}, x, { pide: null, cargas: (x.cargas || []).map(c => (c.id === id ? { id, ts: c.ts, deshecha: ahora } : c)) });
export const preguntaVigente = (x, ahora) => (x.pide && ahora - x.pide.ts <= MINUTOS_PREGUNTA * 60e3 ? x.pide.i : '');

/* ---------- Qué cambió ---------- */

function campoCambiado(k, a, d) {
  const antes = Array.isArray(a) ? a : a == null ? [] : null;
  if (antes && Array.isArray(d) && d.length > antes.length && antes.every((x, i) => igual(x, d[i]))) return { k, sumo: d.slice(antes.length) };
  return { k, antes: a, despues: d };
}
// `antes` null: no existía. undefined: no se pudo leer. Devuelve null si no cambió nada.
export function parteDeCambio({ col, id, antes, despues }) {
  if (antes === undefined) return { col, id, sinAntes: true };
  if (antes === null) return { col, id, nuevo: despues };
  const claves = [...new Set(Object.keys(antes).concat(Object.keys(despues)))].filter(k => k !== 'id' && !igual(antes[k], despues[k]));
  if (!claves.length) return null;
  const parte = { col, id, campos: claves.map(k => campoCambiado(k, antes[k], despues[k])) };
  // Un monto es de un contrato: si después el auto pasó a otro, el valor anterior ya no corresponde.
  if (claves.includes('monto')) parte.contrato = { choferId: despues.choferId || '', inicio: despues.inicio || '' };
  return parte;
}

/* ---------- Cómo está ahora ---------- */

// 'pendiente' (sigue como lo dejó la carga), 'hecha' (ya está como antes) o 'cambiada' (alguien lo cambió después).
export function estadoCampo(c, valor) {
  if (!c.sumo) return igual(valor, c.despues) ? 'pendiente' : igual(valor, c.antes) ? 'hecha' : 'cambiada';
  const L = Array.isArray(valor) ? valor : [], esta = x => L.some(y => igual(x, y));
  if (c.sumo.some(x => !esta(x) && x && x.id && L.some(y => y && y.id === x.id))) return 'cambiada';
  return c.sumo.some(esta) ? 'pendiente' : 'hecha';
}
export function estadoParte(p, actual) {
  // El número de recibo lo agrega la base sola al guardar un cobro: no es un cambio de otra persona.
  if (p.nuevo) return !actual ? 'hecha' : diferencias(p.nuevo, actual).some(x => x.campo !== 'reciboNumero' || x.anterior) ? 'cambiada' : 'pendiente';
  if (!actual) return 'cambiada';
  const E = p.campos.map(c => estadoCampo(c, actual[c.k]));
  if (E.includes('cambiada')) return 'cambiada';
  if (!E.includes('pendiente')) return 'hecha';
  return p.contrato && Object.keys(p.contrato).some(k => !igual(actual[k], p.contrato[k])) && E.some((e, i) => e === 'pendiente' && p.campos[i].k === 'monto') ? 'cambiada' : 'pendiente';
}
// El registro con los campos de la carga como estaban antes; lo demás queda como está ahora.
export function revertir(p, actual) {
  const out = Object.assign({}, actual);
  for (const c of p.campos) {
    if (c.sumo) {
      const L = (Array.isArray(actual[c.k]) ? actual[c.k] : []).slice();
      for (const x of c.sumo.slice().reverse()) { const i = L.findLastIndex(y => igual(x, y)); if (i >= 0) L.splice(i, 1); }
      out[c.k] = L;
    } else if (c.antes === undefined) delete out[c.k];
    else out[c.k] = c.antes;
  }
  return out;
}
