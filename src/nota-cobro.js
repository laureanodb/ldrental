// Concepto, medio y nota de un cobro, por separado y solo para mostrar: nunca se guarda lo que sale de acá.
// También detecta las notas que nombran otra cosa que el concepto (ver notaContradice). Sin DOM.
import { nombreMetodo } from './constants.js';
import { CONCEPTOS_COBRO } from './cobro-editar.js';

// "Alquiler", "Cuota de financiación", "Otras deudas"… sin la aclaración entre paréntesis que llevan en el formulario.
export const conceptoCobro = p => (CONCEPTOS_COBRO.find(x => x[0] === p.tipo) || [0, 'Otro'])[1].replace(/ \(.*/, '');

// "(medio: X)" o "… · medio: X · …". También "Medio:" y "Medio de pago:". El medio llega hasta el próximo separador.
const MEDIO = /\(\s*medio(?:\s+de\s+pago)?\s*:\s*([^()]+)\)|(^|[\s·|;,–-])medio(?:\s+de\s+pago)?\s*:\s*([^·|;\n]+)/gi;
// { medio, nota }: lo que la nota dice del medio y el resto del texto. Sin "medio:" la nota queda como está.
export function separarNota(texto) {
  const original = String(texto == null ? '' : texto).trim(), medios = [];
  const resto = original.replace(MEDIO, (todo, entreParentesis, antes, suelto) => {
    const v = (entreParentesis || suelto || '').trim();
    if (!v) return todo;
    medios.push(v);
    return antes || ' ';
  });
  if (!medios.length) return { medio: '', nota: original };
  const nota = resto.split('·').map(x => x.trim()).filter(Boolean).join(' · ').replace(/^[\s|;,–-]+|[\s|;,–-]+$/g, '');
  return { medio: [...new Set(medios)].join(' / '), nota };
}

// El método cargado y, entre paréntesis, lo que agrega la nota: "Transferencia (BNA+ Asociación)".
export function medioCobro(p) {
  const metodo = nombreMetodo(p.metodo) || p.metodo || '', { medio } = separarNota(p.nota);
  if (!medio || medio.toLowerCase() === metodo.toLowerCase()) return metodo || medio || 'Sin indicar';
  return metodo ? metodo + ' (' + medio + ')' : medio;
}

/* ---------- Notas que no coinciden con el concepto ---------- */
// Lo que nombra la nota. "Depositó" o "depósito en efectivo" hablan de cómo entró la plata, no del depósito de garantía.
const NOMBRA = [
  ['depósito', /\b(?:dep[oó]sitos?(?!\s+(?:bancario|(?:en|a|por)\s+(?:la\s+|el\s+)?(?:cuenta|efectivo|banco|cajero|caja|ventanilla)))|garant[ií]a)(?![a-záéíóú])/],
  ['multa', /\b(?:foto)?multas?(?![a-záéíóú])|\binfracci[oó]n/],
  ['seguro', /\bseguros?(?![a-záéíóú])(?!\s+que\b)/],
  ['alquiler', /\balquiler(?:es)?(?![a-záéíóú])/],
];
// Si la nota también nombra su propio concepto, habla de varias cosas y no se avisa.
const PROPIO = {
  alquiler: /\balquiler|\bsemana/, cuota: /\bcuotas?\b|\bfinanciaci/, seguro: /\bseguro/, multa: /multa|\binfracci/, adelanto: /\badelanto/,
};
// "Sin multas", "falta el depósito", "no estoy seguro": lo nombra, pero no dice que el pago sea eso.
const NIEGA = /(?:^|\s)(?:sin|menos|falta|debe|no|no es|no incluye|estoy|est[aá])\s+(?:(?:la|el|las|los|un|una)\s+)?$/;

/* Qué nombra la nota que no es el concepto del cobro ("multa", "depósito"…), o '' si no hay contradicción clara.
   No se miran "Otras deudas" ni "Otro" (pueden ser cualquier cosa), las partes de un cobro repartido (comparten la nota
   de toda la transferencia, igual que una liquidación) ni el depósito en un cobro con una parte imputada al depósito. */
export function notaContradice(p) {
  const propio = PROPIO[p.tipo];
  if (!propio || p.grupoCobro) return '';
  const t = separarNota(p.nota).nota.normalize('NFC').toLowerCase();
  if (!t || propio.test(t)) return '';
  const x = NOMBRA.find(([nombre, re]) => {
    const m = re.exec(t);
    return m && !NIEGA.test(t.slice(0, m.index)) && !(nombre === 'depósito' && p.imputacionDeposito);
  });
  return x ? x[0] : '';
}
