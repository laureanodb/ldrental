// Registro de km recorridos de cada auto (c.kmRecorridos), cargado a mano y aparte del odómetro del tablero. Acá están
// las únicas cuentas: reparto por semana y por mes, promedio diario, superposiciones, km desde el último service y km
// por chofer. Las usan la app, el bot y el portal. JavaScript puro: no lee ni cambia nada.
//   Fila: { id, desde, hasta, km, fuente, nota, cargadoPor, cargadoEl } con fechas AAAA-MM-DD, las dos incluidas.
//   Una fila anulada queda guardada con `anulada: true` y no cuenta en ningún lado.
//   Una fila que cruza dos semanas, meses, services o choferes se reparte en proporción a los días.
import { KM_POR_DIA_MAX, kmHistorialAjustado, ultimaLecturaKm } from './km.js';
import { desdeReal, tramoContiene } from './tramos.js';

export const FUENTES_KM = ['GPS SmakeTracker', 'manual'];
export const PRONTO_KM = 1000;
export const PRONTO_DIAS = 15;
const DIAS_PROMEDIO = 30;
const MIN_DIAS_ODOMETRO = 7; // con lecturas más juntas el promedio no dice nada
const MAX_DIAS_ESTIMADOS = 730;

// Los días se cuentan como números enteros (días desde 1970), sin horas ni husos.
const numDia = f => Math.round(Date.parse(f + 'T00:00:00Z') / 864e5);
const fechaDe = n => new Date(n * 864e5).toISOString().slice(0, 10);
const esFecha = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f || '')) && !isNaN(numDia(f)) && fechaDe(numDia(f)) === f;
export const sumarDiasKm = (f, n) => fechaDe(numDia(f) + n);
export const lunesDe = f => { const n = numDia(f); return fechaDe(n - ((n + 3) % 7)); };
const dma = f => f.split('-').reverse().join('/');
const miles = n => Math.round(n).toLocaleString('es-AR');

const valida = r => Boolean(r && esFecha(r.desde) && esFecha(r.hasta) && r.hasta >= r.desde && +r.km > 0);
// Las filas que cuentan, con sus días ya calculados. Se recuerdan por lista: al guardar siempre se arma una lista nueva.
const preparadas = new WeakMap();
function filas(c) {
  const L = c && c.kmRecorridos;
  if (!Array.isArray(L) || !L.length) return [];
  let P = preparadas.get(L);
  if (!P) {
    P = L.filter(r => valida(r) && !r.anulada).map(r => { const d = numDia(r.desde), h = numDia(r.hasta); return { r, d, h, porDia: +r.km / (h - d + 1) }; }).sort((a, b) => a.d - b.d);
    preparadas.set(L, P);
  }
  return P;
}
const diasEn = (x, a, b) => Math.max(0, Math.min(x.h, b) - Math.max(x.d, a) + 1);
const kmEn = (P, a, b) => P.reduce((t, x) => t + diasEn(x, a, b) * x.porDia, 0);
// Días con km cargados entre a y b; un día que está en dos filas cuenta una vez.
function diasCargados(P, a, b) {
  let n = 0, hasta = a - 1;
  P.forEach(x => { const d = Math.max(x.d, hasta + 1), h = Math.min(x.h, b); if (h >= d) { n += h - d + 1; hasta = h; } });
  return n;
}
export const kmEntre = (c, desde, hasta) => kmEn(filas(c), numDia(desde), numDia(hasta));
export const hayRegistroEntre = (c, desde, hasta) => { const a = numDia(desde), b = numDia(hasta); return filas(c).some(x => diasEn(x, a, b) > 0); };

/* ---------- Totales y promedio ---------- */
function totales(c, claveDe) {
  const T = new Map();
  filas(c).forEach(x => {
    const cuenta = new Map();
    for (let n = x.d; n <= x.h; n++) { const k = claveDe(fechaDe(n)); cuenta.set(k, (cuenta.get(k) || 0) + 1); }
    cuenta.forEach((dias, k) => T.set(k, (T.get(k) || 0) + dias * +x.r.km / (x.h - x.d + 1)));
  });
  return [...T].map(([clave, km]) => ({ clave, km })).sort((a, b) => b.clave.localeCompare(a.clave));
}
// De la más nueva a la más vieja. Semana: `clave` es el lunes. Mes: `clave` es AAAA-MM.
export const kmPorSemana = c => totales(c, lunesDe);
export const kmPorMes = c => totales(c, f => f.slice(0, 7));

/* Promedio por día de los últimos 30 días (hoy incluido) y desde la primera fila. Se divide por los días que tienen km
   cargados: una semana sin cargar no baja el promedio. null si no hay nada cargado en ese período. */
export function promedioDiario(c, hoy) {
  const P = filas(c), h = numDia(hoy);
  const de = a => { const dias = diasCargados(P, a, h), km = kmEn(P, a, h); return dias ? { km, dias, promedio: km / dias } : null; };
  const inicio = P.length ? de(P[0].d) : null;
  return { ultimos30: de(h - DIAS_PROMEDIO + 1), inicio: inicio && Object.assign(inicio, { desde: P[0].r.desde }) };
}

/* ---------- Validación ---------- */
export function errorDeFila(f) {
  if (!esFecha(f.desde) || !esFecha(f.hasta)) return 'Completá las fechas desde y hasta';
  if (f.hasta < f.desde) return 'La fecha hasta no puede ser anterior a la fecha desde';
  if (!(+f.km > 0) || !isFinite(+f.km)) return 'Los km tienen que ser un número mayor que cero';
  return '';
}
// Filas vigentes del auto que comparten algún día con `f` (sin contarse a sí misma).
export function superpuestas(c, f) {
  const a = numDia(f.desde), b = numDia(f.hasta);
  return filas(c).filter(x => x.r.id !== f.id && diasEn(x, a, b) > 0).map(x => x.r);
}
// Lo raro que no impide guardar: textos para mostrar antes de confirmar.
export function avisosDeFila(c, f, hoy) {
  const out = [], dias = numDia(f.hasta) - numDia(f.desde) + 1, S = superpuestas(c, f);
  if (S.length) out.push('se superpone con ' + S.slice(0, 3).map(r => dma(r.desde) + ' al ' + dma(r.hasta) + ' (' + miles(r.km) + ' km)').join(', ') + (S.length > 3 ? ' y ' + (S.length - 3) + ' más' : '') + ': esos días se sumarían dos veces');
  if (+f.km / dias > KM_POR_DIA_MAX) out.push('serían ' + miles(+f.km / dias) + ' km por día (' + miles(f.km) + ' km en ' + dias + (dias === 1 ? ' día)' : ' días)'));
  if (hoy && f.hasta > hoy) out.push('la fecha hasta (' + dma(f.hasta) + ') todavía no llegó');
  return out;
}

/* ---------- Mantenimiento ---------- */
// Promedio por día según el odómetro, solo si la última lectura es de los últimos 30 días.
function promedioOdometro(c, hoy) {
  const H = kmHistorialAjustado(c).filter(h => esFecha(h.fecha)), u = H[H.length - 1];
  if (!u || numDia(hoy) - numDia(u.fecha) > DIAS_PROMEDIO) return 0;
  const limite = sumarDiasKm(u.fecha, -DIAS_PROMEDIO), a = H.slice().reverse().find(h => h.fecha <= limite) || H[0];
  const dias = numDia(u.fecha) - numDia(a.fecha);
  return dias >= MIN_DIAS_ODOMETRO ? Math.max(0, (u.km - a.km) / dias) : 0;
}
/* Km de una tarea del plan con intervalo en km. `recorridos`: desde el último service.
   - Sin filas del registro desde ese service: km del auto menos km del service, como siempre.
   - Con filas y sin una lectura del odómetro posterior al service: la suma del registro desde la fecha del service.
   - Con las dos: manda el odómetro hasta su última lectura, más lo que el registro tenga después de ese día.
   `difieren`: las dos cuentas se separan más de 500 km y más del 10%; la pantalla muestra las dos.
   `diasSinCargar`: días desde el service sin km en el registro (si la cuenta sale solo de ahí, puede quedar corta). */
export function serviceKm(c, p, hoy) {
  if (!+p.intervaloKm) return null;
  const P = filas(c), h = numDia(hoy), kmAuto = +c.km || 0, kmService = +p.ultimoKm || 0, lectura = ultimaLecturaKm(c);
  const s = esFecha(p.ultimaFecha) ? numDia(p.ultimaFecha) : null;
  const r = { recorridos: kmAuto - kmService, fuente: 'odometro', porOdometro: null, porRegistro: null, difieren: false, diasSinCargar: 0 };
  if (s != null && P.some(x => x.h >= s)) {
    r.porRegistro = kmEn(P, s, Infinity);
    r.diasSinCargar = Math.max(0, h - s + 1 - diasCargados(P, s, h));
    if (kmService > 0 && kmAuto > kmService && lectura && (!lectura.fecha || lectura.fecha > p.ultimaFecha)) {
      const despues = lectura.fecha ? kmEn(P, numDia(lectura.fecha) + 1, Infinity) : 0;
      r.porOdometro = kmAuto - kmService + despues;
      r.recorridos = r.porOdometro;
      if (despues) r.fuente = 'odometro+registro';
      const dif = Math.abs(r.porOdometro - r.porRegistro);
      r.difieren = dif > 500 && dif > Math.max(r.porOdometro, r.porRegistro) * 0.1;
    } else { r.recorridos = r.porRegistro; r.fuente = 'registro'; }
  }
  r.recorridos = Math.round(r.recorridos);
  r.restanteKm = +p.intervaloKm - r.recorridos;
  // Fecha estimada: desde el último día con datos, al ritmo de los últimos 30 días. Sin datos recientes no se estima.
  const reciente = promedioDiario(c, hoy).ultimos30;
  const promedio = reciente ? reciente.promedio : promedioOdometro(c, hoy);
  r.promedio = promedio || null; r.diasEstimados = null; r.fechaEstimada = '';
  if (promedio > 0 && r.restanteKm > 0) {
    const base = Math.min(h, Math.max(reciente ? Math.max(...P.map(x => x.h)) : 0, lectura && esFecha(lectura.fecha) ? numDia(lectura.fecha) : 0));
    const dias = Math.max(0, base + Math.ceil(r.restanteKm / promedio) - h);
    if (dias <= MAX_DIAS_ESTIMADOS) { r.diasEstimados = dias; r.fechaEstimada = fechaDe(h + dias); }
  }
  return r;
}
// 'bad' vencido, 'warn' toca pronto, 'soft' se acerca, 'ok'. `diasEstimados` nunca vence: es una estimación.
export function clasificarVencimiento(restanteKm, restanteDias, { warn = 15, soft = 30, diasEstimados = null } = {}) {
  if ((restanteKm != null && restanteKm <= 0) || (restanteDias != null && restanteDias <= 0)) return 'bad';
  if ((restanteKm != null && restanteKm <= PRONTO_KM) || (restanteDias != null && restanteDias <= warn) || (diasEstimados != null && diasEstimados <= PRONTO_DIAS)) return 'warn';
  if ((restanteKm != null && restanteKm <= 3000) || (restanteDias != null && restanteDias <= soft)) return 'soft';
  return 'ok';
}
// Estado de una tarea del plan, por km y por meses. `avisos`: { warn, soft }, los días de Ajustes.
export function estadoDelPlan(c, p, hoy, avisos) {
  const km = serviceKm(c, p, hoy), restanteKm = km ? km.restanteKm : null;
  let restanteDias = null;
  if (p.intervaloMeses && p.ultimaFecha) {
    const [a, m, d] = p.ultimaFecha.split('-').map(Number);
    restanteDias = Math.round(Date.UTC(a, m - 1 + +p.intervaloMeses, d) / 864e5) - numDia(hoy);
  }
  return { cls: clasificarVencimiento(restanteKm, restanteDias, Object.assign({}, avisos, { diasEstimados: km && km.diasEstimados })), restanteKm, restanteDias, km };
}

/* ---------- Km por chofer ---------- */
// Km del registro entre dos fechas según quién tenía el auto cada día: { choferId: km }. '' = nadie en el historial.
// Si dos tramos comparten un día (el del cambio), ese día es del que entró último.
export function kmPorChofer(cars, desde, hasta) {
  const out = {}, a = numDia(desde), b = numDia(hasta);
  cars.forEach(c => filas(c).forEach(x => {
    for (let n = Math.max(a, x.d); n <= Math.min(b, x.h); n++) {
      const f = fechaDe(n);
      const t = (c.historialChoferes || []).filter(h => h && tramoContiene(c, h, f)).sort((p, q) => desdeReal(c, q).localeCompare(desdeReal(c, p)))[0];
      const k = (t && t.choferId) || '';
      out[k] = (out[k] || 0) + x.porDia;
    }
  }));
  return out;
}
