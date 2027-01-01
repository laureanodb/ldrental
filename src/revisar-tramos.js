// Revisar tramos del historial (solo administrador). Sin DOM ni base de datos: arma la lista de
// problemas y devuelve los objetos corregidos; la pantalla (forms/revisar-tramos-ui.js) los guarda.
// Nunca borra un tramo ni un cobro: corrige fechas, marca "revisado" o cambia la asignación de un
// cobro, y guarda lo que había antes para poder deshacer.
import { fdate } from './utils.js';
import { asignacionesDeAuto } from './asignaciones.js';
import { pagosSinImputar, imputarPagoExistente, deshacerImputacion } from './imputacion-cierre.js';
import { anotarDeudaDeTramo, cierresSinDeuda, deudasAnotadas } from './deuda-cierre-viejo.js';

const FIN = '9999-12-31';
const refTramo = (c, h, i) => h.id || (c.id + ':h' + i);
const solapan = (a, b) => Boolean(a.desde && b.desde && a.desde <= (b.hasta || FIN) && b.desde <= (a.hasta || FIN));
const contiene = (t, f) => Boolean(t.desde) && t.desde <= f && (!t.hasta || f <= t.hasta);
// Cómo se le cuenta al usuario cada motivo (Revisar tramos, Revisar datos y Para corregir). Los códigos no cambian.
const DE_ANTES = 'Se cargó cuando la app todavía no guardaba cada contrato por separado, así que las fechas pueden no ser exactas';
const TEXTO_MOTIVO = {
  'se superpone con otro chofer': 'En esas fechas el auto también figura con otro chofer',
  'quedó abierto y no es el chofer actual': 'Falta la fecha en que devolvió el auto: ya no es su chofer actual',
  'marcado para revisar': 'La app no pudo ordenar estas fechas sola y las dejó para revisar',
  'sin id': DE_ANTES,
  'viene del historial viejo': DE_ANTES,
};
export const textosDeMotivos = motivos => [...new Set(motivos.map(m => TEXTO_MOTIVO[m] || m))];
const nombreDe = (drivers, id) => ((drivers || []).find(d => d.id === id) || {}).nombre || 'chofer sin nombre';

/* Problemas de un auto:
   tramos: [{ ref, choferId, desde, hasta, motivos: [...], superponeCon: [...] }]
   inicioDistinto: { ref, guardado, contrato } | null
   iniciosCerrados: tramos ya cerrados guardados con otro inicio que el de su contrato (inicioContrato)
   sinImputar: cobros cargados después del cierre que no bajaron el saldo pasado a otras deudas
   cobros: [{ pago, motivo, tramoActual, tramoPropuesto }]
   sinDeuda: contratos cerrados sin anotar la deuda, con la cuenta (ver deuda-cierre-viejo.js)
   corregidos: tramos, cobros y deudas anotadas que se pueden deshacer */
export function revisarAuto(c, { payments, drivers, hoy }) {
  const raw = (c.historialChoferes || []).map((h, i) => ({ h, i, ref: h && refTramo(c, h, i) })).filter(x => x.h && x.h.choferId);
  const L = asignacionesDeAuto(c);
  const porRef = new Map(L.map(a => [a.id, a]));
  const tramos = [];
  raw.forEach(({ h, ref }) => {
    const a = porRef.get(ref) || { id: ref, choferId: h.choferId, desde: h.desde || '', hasta: h.hasta || '', estado: h.hasta ? 'cerrada' : 'activa' };
    const motivos = [];
    const superponeCon = a.estado === 'activa' ? [] : L.filter(b => b.id !== a.id && b.choferId !== a.choferId && solapan(a, b)).map(b => ({ ref: b.id, choferId: b.choferId, nombre: nombreDe(drivers, b.choferId), desde: b.desde, hasta: b.hasta }));
    if (superponeCon.length) motivos.push('se superpone con otro chofer');
    if (!h.hasta && h.choferId !== c.choferId) motivos.push('quedó abierto y no es el chofer actual');
    if (h.revisar) motivos.push('marcado para revisar');
    const viejo = h.origen === 'historial-viejo' || (!h.id && !h.importada);
    if (!h.id) motivos.push('sin id');
    if (viejo) motivos.push('viene del historial viejo');
    // Lo revisado ya lo aceptó el administrador; solo vuelve si sigue superpuesto y no se marcó.
    if (h.revisado || !motivos.length) return;
    // Un tramo viejo sin id que no choca con nada y está cerrado no molesta: se lista solo si hay algo más.
    if (!superponeCon.length && h.hasta && !h.revisar && motivos.every(m => m === 'sin id' || m === 'viene del historial viejo')) return;
    tramos.push({ ref, choferId: h.choferId, nombre: nombreDe(drivers, h.choferId), desde: h.desde || '', hasta: h.hasta || '', motivos, superponeCon });
  });
  // Tramo actual guardado con el día del cambio en vez del inicio del contrato.
  const act = raw.find(x => !x.h.hasta && x.h.choferId === c.choferId);
  const inicioDistinto = act && c.tipo === 'alquiler' && c.inicio && act.h.desde && act.h.desde !== c.inicio
    ? { ref: act.ref, choferId: act.h.choferId, nombre: nombreDe(drivers, act.h.choferId), guardado: act.h.desde, contrato: c.inicio } : null;
  // Lo mismo en los tramos ya cerrados. El historial ya los muestra bien; acá se puede dejar guardado.
  const iniciosCerrados = raw.filter(({ h }) => h.hasta && h.inicioContrato && h.desde && h.desde !== h.inicioContrato && h.inicioContrato <= h.hasta && !h.importada && !h.revisado && !h.correccion && !h.desdeCorregido)
    .filter(({ h, ref }) => h.inicioContrato > h.desde || (porRef.get(ref) || {}).desde === h.inicioContrato) // un traspaso empieza después que su contrato: está bien
    .map(({ h, ref }) => ({ ref, choferId: h.choferId, nombre: nombreDe(drivers, h.choferId), guardado: h.desde, contrato: h.inicioContrato, hasta: h.hasta }));
  const sinImputar = pagosSinImputar(c, { payments, drivers, hoy: hoy || new Date().toISOString().slice(0, 10) });
  // Cobros: atados a un tramo de otro chofer, o que caen (por las fechas guardadas) en el tramo de otro
  // chofer y en ninguno propio.
  const cobros = [];
  (payments || []).filter(p => p.carId === c.id && p.choferId).forEach(p => {
    const f = String(p.fecha || '');
    const propios = L.filter(t => t.choferId === p.choferId);
    const atado = p.asignacionId ? L.find(t => t.id === p.asignacionId) : null;
    const propuesto = propios.filter(t => raw.some(x => x.ref === t.id && x.h.id)).find(t => contiene(t, f)) || propios.filter(t => raw.some(x => x.ref === t.id && x.h.id)).find(t => t.estado === 'activa') || null;
    if (atado && atado.choferId !== p.choferId) { cobros.push({ pago: p, motivo: 'está anotado en el contrato de ' + nombreDe(drivers, atado.choferId), tramoActual: atado, tramoPropuesto: propuesto }); return; }
    if (atado) return; // atado a un tramo propio: está bien
    const ajeno = raw.find(x => x.h.choferId !== p.choferId && contiene({ desde: x.h.desde, hasta: x.h.hasta }, f));
    const propioGuardado = raw.some(x => x.h.choferId === p.choferId && contiene({ desde: x.h.desde, hasta: x.h.hasta }, f));
    if (ajeno && !propioGuardado) cobros.push({ pago: p, motivo: 'ese día el auto lo tenía ' + nombreDe(drivers, ajeno.h.choferId) + ' (' + fdate(ajeno.h.desde) + ' a ' + (ajeno.h.hasta ? fdate(ajeno.h.hasta) : 'hoy') + ')', tramoActual: porRef.get(ajeno.ref) || null, tramoPropuesto: propuesto });
  });
  const anotadas = deudasAnotadas(c, drivers);
  const corregidos = raw.filter(x => x.h.correccion || x.h.revisado).map(x => ({ tipo: 'tramo', ref: x.ref, nombre: nombreDe(drivers, x.h.choferId), desde: x.h.desde || '', hasta: x.h.hasta || '', revisado: Boolean(x.h.revisado), antes: x.h.correccion ? x.h.correccion.antes : null }))
    .concat((payments || []).filter(p => p.carId === c.id && p.reasignado).map(p => ({ tipo: 'cobro', pago: p })))
    .concat((payments || []).filter(p => p.carId === c.id && p.imputadoACargo && (p.imputadoACargo.manual || anotadas.some(x => x.cargo.id === p.imputadoACargo.cargoId))).map(p => ({ tipo: 'imputado', pago: p })))
    .concat(anotadas.map(x => ({ tipo: 'deuda', cargo: x.cargo, nombre: x.driver.nombre || 'chofer sin nombre' })));
  return { car: c, tramos, inicioDistinto, iniciosCerrados, sinImputar, cobros, sinDeuda: cierresSinDeuda(c, { payments, drivers }), corregidos };
}

export const hayPendientes = r => Boolean(r.tramos.length || r.inicioDistinto || r.iniciosCerrados.length || r.sinImputar.length || r.cobros.length);
export function revisarTramos({ cars, payments, drivers, hoy }) {
  return (cars || []).map(c => revisarAuto(c, { payments, drivers, hoy })).filter(r => hayPendientes(r) || r.sinDeuda.length || r.corregidos.length);
}

/* ---------- Correcciones (devuelven el objeto nuevo; no guardan) ---------- */
const marca = meta => ({ fecha: (meta && meta.fecha) || new Date().toISOString().slice(0, 10), usuario: (meta && meta.usuario) || '' });
const fotoTramo = h => ({ desde: h.desde || '', hasta: h.hasta || null, estado: h.estado || '', revisar: Boolean(h.revisar), id: h.id || null, desdeCorregido: Boolean(h.desdeCorregido || (h.correccion && !h.revisado)) });
function conTramo(c, ref, fn) {
  let hallado = false;
  const H = (c.historialChoferes || []).map((h, i) => { if (!h || refTramo(c, h, i) !== ref) return h; hallado = true; return fn(h, i); });
  if (!hallado) throw new Error('no se encontró el tramo');
  return Object.assign({}, c, { historialChoferes: H });
}
// Corrige las fechas de un tramo. Le deja como id su referencia (así no cambia de identidad).
export function corregirTramo(c, ref, { desde, hasta }, meta) {
  if (!desde) throw new Error('falta la fecha de inicio');
  if (hasta && hasta < desde) throw new Error('el fin es anterior al inicio');
  return conTramo(c, ref, h => {
    const o = Object.assign({}, h, { id: h.id || ref, desde, hasta: hasta || null, desdeCorregido: true, correccion: Object.assign(marca(meta), { antes: fotoTramo(h) }) });
    if (hasta) o.estado = 'cerrada';
    if (!hasta && h.choferId !== c.choferId) throw new Error('un tramo de otro chofer tiene que tener fecha de fin');
    delete o.revisar; delete o.revisado;
    return o;
  });
}
export function marcarTramoRevisado(c, ref, meta) {
  return conTramo(c, ref, h => { const o = Object.assign({}, h, { id: h.id || ref, revisado: marca(meta), correccion: Object.assign(marca(meta), { antes: fotoTramo(h) }) }); if (h.correccion && !h.revisado) o.desdeCorregido = true; delete o.revisar; return o; });
}
export function deshacerTramo(c, ref) {
  return conTramo(c, ref, h => {
    const a = h.correccion && h.correccion.antes;
    if (!a) throw new Error('ese tramo no tiene una corrección para deshacer');
    const o = Object.assign({}, h, { desde: a.desde, hasta: a.hasta, estado: a.estado });
    if (a.desdeCorregido) o.desdeCorregido = true; else delete o.desdeCorregido;
    if (a.revisar) o.revisar = true; else delete o.revisar;
    if (a.id) o.id = a.id; else delete o.id;
    delete o.correccion; delete o.revisado;
    return o;
  });
}
// Pone el inicio del tramo actual igual al del contrato.
export function corregirInicioActivo(c, meta) {
  const i = (c.historialChoferes || []).findIndex(h => h && !h.hasta && h.choferId === c.choferId);
  if (i < 0 || !c.inicio) throw new Error('no hay tramo actual o contrato con inicio');
  return corregirTramo(c, refTramo(c, c.historialChoferes[i], i), { desde: c.inicio, hasta: null }, meta);
}
// Pone el inicio de un tramo cerrado igual al del contrato que se guardó al cerrarlo.
export function corregirInicioCerrado(c, ref, meta) {
  const h = (c.historialChoferes || []).find((x, i) => x && refTramo(c, x, i) === ref);
  if (!h || !h.hasta || !h.inicioContrato) throw new Error('ese tramo no tiene guardado el inicio del contrato');
  return corregirTramo(c, ref, { desde: h.inicioContrato, hasta: h.hasta }, meta);
}
// Imputa al saldo pasado a otras deudas un cobro cargado después del cierre (y lo deshace).
export function imputarCobro(c, p, { payments, drivers, hoy }, meta) {
  const x = pagosSinImputar(c, { payments, drivers, hoy }).find(z => z.pago.id === (p && p.id));
  if (!x) throw new Error('ese cobro ya no está pendiente de imputar');
  return { obj: imputarPagoExistente(p, x, marca(meta)), plan: x.plan, duda: x.duda };
}
export const deshacerImputacionCobro = deshacerImputacion;
// Anota en el chofer la deuda de un contrato viejo cerrado sin anotarla (se deshace con deshacerDeudaAnotada).
export const anotarDeuda = (c, ref, datos, meta) => anotarDeudaDeTramo(c, ref, datos, marca(meta));
export { deshacerDeudaAnotada } from './deuda-cierre-viejo.js';
export function reasignarCobro(p, asignacionId, meta) {
  if (!asignacionId) throw new Error('no hay un tramo del chofer con id para atar el cobro (corré "Preparar asignaciones")');
  return Object.assign({}, p, { asignacionId, reasignado: Object.assign(marca(meta), { antes: p.asignacionId || null }) });
}
export function deshacerCobro(p) {
  if (!p.reasignado) throw new Error('ese cobro no fue reasignado');
  const o = Object.assign({}, p);
  if (p.reasignado.antes) o.asignacionId = p.reasignado.antes; else delete o.asignacionId;
  delete o.reasignado;
  return o;
}
