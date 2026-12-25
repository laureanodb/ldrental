// Importar el seguro de los autos financiados (una lista de autos y una de cuotas, en JSON o CSV). El formato exacto está en
// docs/FORMATO-SEGUROS.md. Puro: `planSeguros` dice qué cambiaría y no guarda nada; la pantalla es forms/importar-seguros-ui.js.
// - Cada cuota se reconoce por patente + cuota_nro: importar dos veces lo mismo no cambia nada.
// - Una celda vacía no borra lo que ya está, y una devolución ya anotada en LD no vuelve a pendiente.
import { esFechaISO, fechaAmbigua, fechaDMA, leerFechaTexto, revisarOrdenFechas } from './fechas.js';
import { normalizarNumero } from './numeros.js';
import { money } from './utils.js';
import { esFinanciado } from '../supabase/functions/_shared/kuotta.js';
import { igual } from '../supabase/functions/_shared/historial-cambios.js';
import { filasDesdeJSON, leerCSV, normPatente, normTexto } from '../supabase/functions/_shared/multas-csv.js';
import { antesDelInicio, cuotaEntera, cuotasSeguro, devuelta, errorDeCuota, errorDeSeguro, esProporcional, normCuota, sellarCuotas } from '../supabase/functions/_shared/seguro-financiado.js';

export const COLUMNAS_AUTOS = ['patente', 'aseguradora', 'poliza', 'titular', 'medio_pago', 'quien_paga', 'cobrar_al_chofer', 'inicio_financiacion', 'anulaciones'];
export const COLUMNAS_CUOTAS = ['patente', 'cuota_nro', 'mes', 'vencimiento', 'valor', 'estado', 'cobrar', 'devolucion', 'devuelto_fecha', 'devuelto_medio', 'devuelto_monto', 'comprobante', 'nota'];

/* ---------- Leer ---------- */
// Un número de JSON ya viene en su formato: 1234.567 no es "un millón doscientos…".
const sinNumeros = L => (Array.isArray(L) ? L : []).map(o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(2) : v])));
// El texto de un archivo → { autos, cuotas, avisos } o { error }.
export function leerSeguros(texto) {
  const t = String(texto || '').replace(/^\uFEFF/, '').trim();
  if (!t) return { error: 'está vacío' };
  let autos = [], cuotas = [];
  if (/^[{[]/.test(t)) {
    let j;
    try { j = JSON.parse(t); } catch (e) { return { error: 'no es un JSON válido' }; }
    if (Array.isArray(j)) j = j.some(x => x && 'cuota_nro' in x) ? { cuotas: j } : { autos: j };
    autos = filasDesdeJSON(sinNumeros(j.autos)); cuotas = filasDesdeJSON(sinNumeros(j.cuotas));
  } else {
    const { cabeceras, filas } = leerCSV(t);
    if (cabeceras.includes('cuota_nro')) cuotas = filas;
    else if (cabeceras.includes('quien_paga')) autos = filas;
    else return { error: 'no se reconoce: el CSV de autos tiene que tener la columna quien_paga y el de cuotas, cuota_nro' };
  }
  if (!autos.length && !cuotas.length) return { error: 'no tiene autos ni cuotas' };
  const extra = (L, C) => [...new Set(L.flatMap(Object.keys))].filter(k => k && k !== '_fila' && !C.includes(k));
  const sobran = extra(autos, COLUMNAS_AUTOS).concat(extra(cuotas, COLUMNAS_CUOTAS));
  return { autos, cuotas, avisos: sobran.length ? ['Columnas que no se usan: ' + sobran.join(', ')] : [] };
}

/* ---------- Cada valor ---------- */
const malo = m => { throw new Error(m); };
function leerSiNo(s, que) {
  const t = normTexto(s);
  if (/^(si|s|true|1|x)$/.test(t)) return true;
  return /^(no|n|false|0)$/.test(t) ? false : malo(que + ' tiene que ser sí o no');
}
function leerQuienPaga(s) {
  const t = normTexto(s);
  if (/^laureano/.test(t)) return 'laureano';
  return /^(chofer|exceptuado)/.test(t) ? 'chofer' : malo('quien_paga tiene que ser "Laureano" o "Chofer (exceptuado)"');
}
const leerImporte = (s, que) => { const n = Number(normalizarNumero(String(s).trim())); return n > 0 && Number.isFinite(n) ? Math.round(n * 100) / 100 : malo(que + ' no es un importe válido'); };
function leerMesTexto(s) {
  const a = /^(\d{4})-(\d{1,2})$/.exec(s), b = /^(\d{1,2})[/-](\d{4})$/.exec(s), m = a ? a[1] + '-' + a[2].padStart(2, '0') : b ? b[2] + '-' + b[1].padStart(2, '0') : '';
  return /-(0[1-9]|1[0-2])$/.test(m) ? m : malo('mes inválido: usá AAAA-MM');
}

/* ---------- El plan ---------- */
const NOMBRE_AUTO = { aseguradora: 'aseguradora', polizaNumero: 'póliza', paga: 'quién paga', cobrar: 'se le cobra', inicio: 'inicio', titular: 'titular', medioPago: 'medio de pago', anulaciones: 'anulaciones' };
const NOMBRE_CUOTA = { mes: 'mes', vencimiento: 'vencimiento', valor: 'valor', estado: 'estado', cobrar: 'se le cobra', devolucion: 'devolución', devueltoFecha: 'fecha de devolución', devueltoMedio: 'medio', devueltoMonto: 'monto cobrado', comprobante: 'comprobante', nota: 'nota' };
const mostrar = (k, v) => {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '—';
  if (Array.isArray(v)) return v.map(x => mostrar('', x)).join(', ');
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  if (k === 'valor' || k === 'devueltoMonto') return money(v);
  if (k === 'paga') return v === 'chofer' ? 'chofer (exceptuado)' : 'Laureano';
  return esFechaISO(v) ? fechaDMA(v) : String(v);
};
const cambiosDe = (antes, despues, nombres) => Object.keys(nombres).filter(k => !igual(antes[k], despues[k])).map(k => nombres[k] + ': ' + mostrar(k, antes[k]) + ' → ' + mostrar(k, despues[k]));

/* D: { autos, cuotas } de leerSeguros. `cars`: todos los autos; `hoy`: AAAA-MM-DD; `quien`: el usuario.
   { filas: [{ tipo: 'auto' | 'cuota', fila, patente, nro?, estado: 'nuevo' | 'cambia' | 'igual' | 'error', texto, avisos }],
     autos: [los autos como quedarían, solo los que cambian], avisos, firma } */
export function planSeguros(D, { cars, hoy, quien = '' }) {
  const filas = [], trabajo = new Map(), bloqueadas = new Set(), vistas = new Map();
  const fechas = (D.autos || []).flatMap(f => [f.inicio_financiacion].concat(String(f.anulaciones || '').split(/[,;|]/))).concat((D.cuotas || []).flatMap(f => [f.vencimiento, f.devuelto_fecha])).map(x => String(x || '').trim()).filter(Boolean);
  const orden = revisarOrdenFechas(fechas);
  const leerFecha = (s, que) => {
    if (orden.error && fechaAmbigua(s)) malo(que + ': ' + orden.error(s));
    const r = leerFechaTexto(s);
    return r.error ? malo(que + ': ' + r.error) : r.valor;
  };
  // El auto con lo que ya le cambiaron los renglones anteriores.
  const autoDe = patente => {
    const p = normPatente(patente); if (!p) malo('falta la patente');
    const todos = cars.filter(c => normPatente(c.patente) === p), L = todos.some(c => !c.vendido) ? todos.filter(c => !c.vendido) : todos;
    if (!L.length) malo('no hay ningún auto con esa patente');
    if (L.length > 1) malo('hay más de un auto con esa patente');
    if (!esFinanciado(L[0])) malo('el auto no está como financiado');
    if (!trabajo.has(p)) trabajo.set(p, { c: L[0], campos: {}, cfg: L[0].seguroFinanciado || null, cuotas: cuotasSeguro(L[0]).slice() });
    return trabajo.get(p);
  };
  // Un renglón: si algo está mal, se informa y no se carga nada de ese renglón.
  const renglon = (tipo, f, nro, fn) => {
    const base = { tipo, fila: f._fila, patente: String(f.patente || '').toUpperCase() || '—', nro, avisos: [] };
    const clave = [tipo, normPatente(f.patente), nro || ''].join('|'), contenido = JSON.stringify(Object.assign({}, f, { _fila: 0 }));
    try {
      if (vistas.has(clave)) {
        if (vistas.get(clave) !== contenido) malo('está repetido en el archivo con otros datos: se toma solo el primero');
        filas.push(Object.assign(base, { estado: 'igual', texto: 'repetido en el archivo' })); return;
      }
      vistas.set(clave, contenido);
      filas.push(Object.assign(base, fn(base.avisos)));
    } catch (e) {
      if (tipo === 'auto') bloqueadas.add(normPatente(f.patente));
      filas.push(Object.assign(base, { estado: 'error', texto: e.message }));
    }
  };
  // Solo se guardan los autos con algún renglón que cambia algo: nada se toca sin que se vea en la vista previa.
  const resultado = (w, esNuevo, L) => { if (esNuevo || L.length) w.cambia = true; return textoDe(esNuevo, L); };
  const textoDe = (esNuevo, L) => (esNuevo ? { estado: 'nuevo', texto: L.map(x => x.replace(/: — → /, ': ')).join(' · ') } : L.length ? { estado: 'cambia', texto: L.join(' · ') } : { estado: 'igual', texto: 'ya estaba igual' });

  (D.autos || []).forEach(f => renglon('auto', f, '', avisos => {
    const w = autoDe(f.patente), antes = Object.assign({}, w.cfg, { aseguradora: w.c.aseguradora, polizaNumero: w.c.polizaNumero }), campos = {};
    if (f.aseguradora) campos.aseguradora = f.aseguradora;
    if (f.poliza) {
      const otro = cars.find(x => x.id !== w.c.id && String(x.polizaNumero || '').trim() === f.poliza);
      if (otro) avisos.push('la póliza ' + f.poliza + ' ya está en ' + (otro.patente || 'otro auto') + ': el número no se carga'); else campos.polizaNumero = f.poliza;
    }
    const cfg = Object.assign({ cobrar: true, inicio: '', titular: '', medioPago: '', anulaciones: [] }, w.cfg);
    if (f.quien_paga) cfg.paga = leerQuienPaga(f.quien_paga);
    if (f.cobrar_al_chofer) cfg.cobrar = leerSiNo(f.cobrar_al_chofer, 'cobrar_al_chofer');
    if (f.inicio_financiacion) cfg.inicio = leerFecha(f.inicio_financiacion, 'inicio_financiacion');
    if (f.titular) cfg.titular = f.titular;
    if (f.medio_pago) cfg.medioPago = f.medio_pago;
    if (f.anulaciones) cfg.anulaciones = [...new Set((cfg.anulaciones || []).concat(String(f.anulaciones).split(/[,;|]/).map(x => x.trim()).filter(Boolean).map(x => leerFecha(x, 'anulaciones'))))].sort();
    const error = errorDeSeguro(cfg); if (error) malo(error);
    const L = cambiosDe(antes, Object.assign({}, antes, cfg, campos), NOMBRE_AUTO), nuevo = !w.cfg;
    w.cfg = cfg; Object.assign(w.campos, campos);
    return resultado(w, nuevo, L);
  }));

  (D.cuotas || []).forEach(f => renglon('cuota', f, normCuota(f.cuota_nro), avisos => {
    if (bloqueadas.has(normPatente(f.patente))) malo('el renglón de este auto tiene un error: corregilo y volvé a importar');
    const w = autoDe(f.patente), nro = normCuota(f.cuota_nro), i = w.cuotas.findIndex(x => x.nro === nro), ex = w.cuotas[i];
    if (!w.cfg) malo('el auto no tiene cargado quién paga el seguro: agregalo en la lista de autos');
    if (!nro) malo('falta cuota_nro');
    const q = Object.assign({ nro, mes: '', vencimiento: '', valor: 0, estado: 'pendiente', devolucion: 'pendiente', nota: '' }, ex);
    if (f.vencimiento) q.vencimiento = leerFecha(f.vencimiento, 'vencimiento');
    if (f.mes) q.mes = leerMesTexto(f.mes); else if (!q.mes) q.mes = q.vencimiento.slice(0, 7);
    if (ex && q.mes !== ex.mes) malo('ya hay una cuota ' + nro + ' de ' + ex.mes + '. Si esta es de otra póliza, usá otro número, por ejemplo ' + q.mes.slice(0, 4) + '-' + nro);
    if (f.valor) q.valor = leerImporte(f.valor, 'valor'); else if (!ex) malo('falta el valor');
    if (f.estado) q.estado = normTexto(f.estado);
    const anterior = !esProporcional(q) && antesDelInicio(w.cfg, q);
    if (f.cobrar) q.cobrar = leerSiNo(f.cobrar, 'cobrar'); else if (!ex) q.cobrar = !anterior;
    if (q.cobrar && anterior && (!ex || !ex.choferId || ex.choferId === w.c.choferId)) { q.cobrar = false; avisos.push('es anterior al inicio de la financiación: no se le cobra al chofer'); }

    const dev = normTexto(f.devolucion), datosDev = f.devuelto_fecha || f.devuelto_medio || f.devuelto_monto || f.comprobante;
    if (dev && dev !== 'pendiente' && dev !== 'devuelto') malo('devolucion tiene que ser pendiente o devuelto');
    if (dev === 'pendiente' && ex && devuelta(ex)) avisos.push('en LD ya figura devuelta: queda como está');
    else if (dev === 'devuelto' || (!dev && datosDev && devuelta(q))) {
      q.devolucion = 'devuelto';
      if (f.devuelto_fecha) q.devueltoFecha = leerFecha(f.devuelto_fecha, 'devuelto_fecha');
      if (f.devuelto_medio) q.devueltoMedio = f.devuelto_medio;
      if (f.comprobante) q.comprobante = f.comprobante;
      if (f.devuelto_monto) q.devueltoMonto = leerImporte(f.devuelto_monto, 'devuelto_monto');
      else if (q.devueltoMonto == null) { q.devueltoMonto = q.valor; avisos.push('no dice cuánto se cobró: se toma el valor de la cuota'); }
      if (!q.cobrar) avisos.push('figura devuelta, pero no se le cobra al chofer: no entra en lo que tiene que devolver');
    } else if (datosDev) malo('trae datos de una devolución, pero devolucion no dice "devuelto"');
    if (f.nota) q.nota = f.nota;
    const error = errorDeCuota(q, hoy); if (error) malo(error);

    const L = cambiosDe(ex || {}, q, NOMBRE_CUOTA);
    if (!ex) w.cuotas.push(Object.assign(q, { cargadoPor: quien, cargadoEl: hoy }));
    else if (L.length) w.cuotas[i] = Object.assign(q, { editadoPor: quien, editadoEl: hoy });
    // Un débito entero y su parte proporcional no se le cobran los dos.
    const par = w.cuotas.find(x => x !== w.cuotas[i] && x !== q && x.cobrar && q.cobrar && (x.nro === cuotaEntera(q) || cuotaEntera(x) === q.nro));
    if (par) avisos.push('la cuota ' + par.nro + ' también se le cobra al chofer: revisá que no sea dos veces lo mismo');
    return resultado(w, !ex, L);
  }));

  const autos = [...trabajo.values()].filter(w => w.cambia).map(w => {
    const cuotas = sellarCuotas(w.c, w.cfg, w.cuotas);
    return Object.assign({}, w.c, w.campos, { seguroFinanciado: w.cfg }, cuotas.length || w.c.seguroCuotas ? { seguroCuotas: cuotas } : {});
  });
  const firma = JSON.stringify([filas, autos.map(a => [a.id, a.aseguradora, a.polizaNumero, a.seguroFinanciado, a.seguroCuotas])]);
  return { filas, autos, avisos: (D.avisos || []).concat(orden.aviso ? ['Fechas: ' + orden.aviso] : []), firma };
}
