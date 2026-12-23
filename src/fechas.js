// Fechas: un solo lugar para mostrarlas, leerlas y validarlas. Siempre día/mes/año.
// Se guardan como AAAA-MM-DD y se muestran como DD/MM/AAAA. Sin DOM ni base de datos.
// `iso` (Date → AAAA-MM-DD), `parse` y `fdate` siguen en utils.js, con el comportamiento de siempre.
import { fdate } from './utils.js';

export function fechaExiste(a, m, d) {
  const f = new Date(+a, +m - 1, +d);
  return f.getFullYear() === +a && f.getMonth() === +m - 1 && f.getDate() === +d;
}
// AAAA-MM-DD exacto (sin hora) y que exista en el calendario.
export function esFechaISO(s) {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? '' : s));
  return Boolean(r && fechaExiste(r[1], r[2], r[3]));
}
// AAAA-MM-DD → DD/MM/AAAA. Si no es una fecha guardada válida, vacío (fdate no controla nada).
export const fechaDMA = s => (esFechaISO(s) ? fdate(s) : '');
// Las fechas AAAA-MM-DD que haya dentro de un texto pasan a DD/MM/AAAA (para las vistas previas).
export const textoConFechasDMA = t => String(t == null ? '' : t).replace(/\b\d{4}-\d{2}-\d{2}\b/g, f => fechaDMA(f) || f);

const CON_BARRAS = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:[T ,].*)?$/;
const partes = s => { const r = CON_BARRAS.exec(String(s == null ? '' : s).trim()); return r ? { d: +r[1], m: +r[2], a: r[3].length === 2 ? '20' + r[3] : r[3] } : null; };
const enRango = a => +a >= 2000 && +a <= 2100;

/* Texto → { valor: 'AAAA-MM-DD' }, { valor: '' } si está vacío, o { error }.
   Acepta AAAA-MM-DD, DD/MM/AAAA, DD-MM-AAAA y DD.MM.AAAA (también con año de 2 cifras y con hora atrás).
   El día va siempre primero: 10/25/2024 no se da vuelta solo, da error con `mesPrimero: true`. */
export function leerFechaTexto(s) {
  const t = String(s == null ? '' : s).trim();
  if (!t) return { valor: '' };
  let a, m, d;
  const r = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(t), p = partes(t);
  if (r) [, a, m, d] = r;
  else if (p) ({ a, m, d } = p);
  else return { error: 'fecha inválida ("' + t + '"): usá DD/MM/AAAA' };
  if (!enRango(a)) return { error: 'fecha inválida ("' + t + '")' };
  if (!fechaExiste(a, m, d)) {
    if (p && fechaExiste(a, d, m)) return { error: 'fecha inválida ("' + t + '"): parece mes/día/año; usá DD/MM/AAAA', mesPrimero: true };
    return { error: 'fecha inválida ("' + t + '")' };
  }
  return { valor: a + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') };
}
// 04/10/2024 puede ser 4 de octubre o 10 de abril; 25/10/2024, 05/05/2024 y 2024-10-04 no tienen dudas.
export function fechaAmbigua(s) {
  const p = partes(s);
  return Boolean(p && p.d !== p.m && p.d >= 1 && p.d <= 12 && p.m >= 1 && p.m <= 12);
}

/* Una fecha ambigua suelta no dice en qué orden está escrita: lo dicen las demás del mismo archivo.
   - Alguna solo existe como mes/día → las ambiguas no son confiables (`error`: esas filas no se cargan).
   - Alguna solo existe como día/mes → el archivo está bien.
   - Ninguna lo aclara → se leen día/mes y se avisa una vez (`aviso`), con un ejemplo para comparar. */
export function revisarOrdenFechas(textos) {
  const ambiguas = textos.filter(fechaAmbigua);
  if (!ambiguas.length) return {};
  const alReves = textos.find(t => leerFechaTexto(t).mesPrimero);
  if (alReves != null) return { error: t => 'fecha dudosa ("' + t + '"): el archivo tiene fechas en mes/día/año (ej. ' + alReves + '); pasalas todas a DD/MM/AAAA' };
  if (textos.some(t => { const p = partes(t); return p && p.d > 12 && leerFechaTexto(t).valor; })) return {};
  const ej = String(ambiguas[0]).trim(), [a, m, d] = leerFechaTexto(ej).valor ? leerFechaTexto(ej).valor.split('-') : [];
  if (!a) return {};
  const largo = new Date(+a, +m - 1, +d).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
  return { aviso: 'no se puede saber si las fechas del archivo están en día/mes o mes/día; se leen como día/mes (ej. ' + ej + ' = ' + largo + '). Revisalas antes de cargar.' };
}
