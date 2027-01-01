// La revisión diaria de "Para corregir": qué se guarda de cada día y qué avisos son nuevos. No calcula avisos propios ni
// toca los datos de la app: el resultado queda solo en este celular (localStorage). La corre y la muestra
// forms/para-corregir-ui.js. Queda { fecha, anterior, cuentas, claves, nuevas, textos }; `anterior` es '' en la primera.
import { iso, today } from './utils.js';

export const CLAVE_REVISION = 'ld-revision-diaria';

// Los datos sueltos que faltan en las fichas se cuentan aparte: casi siempre falta alguno y taparían lo demás.
const cuenta = x => x.tipo !== 'fichas';
export function contarAvisos(L) {
  const n = nivel => L.filter(x => x.nivel === nivel).length;
  return { corregir: L.filter(cuenta).length, plata: n('plata'), revisar: n('revisar'), completar: n('completar'), fichas: L.filter(x => !cuenta(x)).length };
}

// Con qué se reconoce un aviso de un día para el otro. Va sin lo que cambia aunque el problema sea el mismo (montos,
// cuántas multas recientes hay, qué meses faltan). Si faltan varios datos en una ficha, cada dato cuenta por separado:
// completar uno no hace nuevo al aviso.
export function clavesDeAviso(x) {
  const base = [x.tipo, x.entidad, x.id].join('|') + '|';
  if (x.tipo === 'faltaplata' || x.tipo === 'gnc' || x.tipo === 'licencia') return x.detalle.replace(/^Falta: /, '').split(' · ').map(d => base + d);
  if (x.tipo === 'gastos') return [base + x.detalle.split(':')[0]];
  return [base + x.detalle.replace(/(una multa|\d+ multas) recientes? \([^)]*\)/, 'multas').replace(/\$\s?-?[\d.,]+/g, '$')];
}

// TEXTOS se sube cuando se reescriben los avisos. Una revisión guardada con los textos de antes se compara por tema y
// registro, sin el texto: si no, el día de la actualización todos los avisos de siempre figurarían como nuevos.
const TEXTOS = 2, REESCRITOS = ['sindeuda', 'cierre', 'pagos', 'depositos', 'contratos', 'tramos', 'fechas'];
function buscador(claves, r) {
  const corta = k => (r.textos === TEXTOS || !REESCRITOS.includes(k.split('|')[0]) ? k : k.split('|').slice(0, 3).join('|'));
  const todas = new Set(claves.map(corta));
  return k => todas.has(corta(k));
}

export function leerRevision() {
  try {
    const r = JSON.parse(localStorage.getItem(CLAVE_REVISION) || 'null');
    return r && r.fecha && r.cuentas && Array.isArray(r.claves) && Array.isArray(r.nuevas) ? r : null;
  } catch (e) { return null; }
}
export const revisadoHoy = () => (leerRevision() || {}).fecha === iso(today());

// Guarda el resultado de hoy, comparado con la última revisión hecha (que puede no ser la de ayer).
export function guardarRevision(L) {
  const previa = leerRevision(), claves = [...new Set(L.filter(cuenta).flatMap(clavesDeAviso))], vista = previa ? buscador(previa.claves, previa) : () => true;
  const r = { fecha: iso(today()), anterior: previa ? previa.fecha : '', cuentas: contarAvisos(L), claves, nuevas: claves.filter(k => !vista(k)), textos: TEXTOS };
  try { localStorage.setItem(CLAVE_REVISION, JSON.stringify(r)); } catch (e) { /* sin lugar: se vuelve a revisar la próxima vez */ }
  return r;
}
/* Los avisos de la lista de ahora que son nuevos: los que la última revisión marcó como nuevos y los que aparecieron después
   de ella, porque cambió un dato o porque la app empezó a revisar un tema más. Los ya corregidos no están en la lista. */
export function avisosNuevos(L, r) {
  if (!r) return new Set();
  const nueva = buscador(r.nuevas, r), vista = buscador(r.claves, r);
  return new Set(L.filter(x => cuenta(x) && clavesDeAviso(x).some(k => nueva(k) || !vista(k))));
}
// Desde qué revisión son nuevos: la anterior o, si hubo una sola, esa.
export const nuevosDesde = r => r.anterior || r.fecha;
// Por qué la cantidad de ahora no es la de la última revisión: cuántos avisos se sumaron y cuántos ya no están.
export function cambiosDesdeRevision(L, r) {
  const vista = buscador(r.claves, r), ahora = L.filter(cuenta);
  const sumados = ahora.filter(x => clavesDeAviso(x).every(k => !vista(k))).length;
  return { sumados, yaNoEstan: Math.max(0, r.cuentas.corregir + sumados - ahora.length) };
}
