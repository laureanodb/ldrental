// Cuánto falta cobrar de cada auto financiado y de dónde sale el dato. Lo usa Patrimonio. Solo lee: no guarda nada.
// Un auto usa una sola fuente, así nada se cuenta dos veces:
// 1. 'ld': si tiene "Registrar pagos en esta app", el saldo de calc(). Lo de Kuotta no se mira.
// 2. 'vivo': lo que informa Kuotta ahora, por patente. Puede traer varias financiaciones y en dos monedas.
// 3. 'manual': lo que falta cobrar, cargado a mano desde Kuotta en la ficha (kuotta.js).
// Si no hay ninguna, `fuente` queda vacía: es "sin dato", que no es lo mismo que cero. Una financiación terminada sí vale cero.
import { calc, registraPagosEnApp } from './calc.js';
import { totalesKuotta } from '../supabase/functions/_shared/kuotta.js';
import { entradasDePatente } from '../supabase/functions/_shared/kuotta-vivo.js';
import { normPatente } from '../supabase/functions/_shared/multas-csv.js';

const sinDato = motivo => ({ fuente: '', usd: 0, ars: 0, motivo });
const unaVez = L => L.filter((x, i) => !x.id || L.findIndex(y => y.id === x.id) === i);

// Lo de Kuotta en vivo de una patente, o null si no está. Si a una financiación le falta el saldo o la moneda no se usa
// ninguna: sumar las otras daría una parte como si fuera todo.
function deKuottaVivo(c, autosKuotta) {
  const L = unaVez(entradasDePatente(autosKuotta, c.patente));
  if (!L.length) return null;
  if (L.some(x => x.saldo == null || !['USD', 'ARS'].includes(x.moneda))) return sinDato('Kuotta no informó el saldo o la moneda de una financiación');
  const suma = m => L.filter(x => x.moneda === m).reduce((s, x) => s + Math.max(0, x.saldo), 0);
  return { fuente: 'vivo', usd: suma('USD'), ars: suma('ARS'), n: L.length, actualizadoEn: L.map(x => x.actualizadoEn || '').sort()[0] };
}
function deUnAuto(c, autosKuotta) {
  if (registraPagosEnApp(c)) {
    const s = calc(c).saldo;
    return s == null ? sinDato('faltan datos del contrato o todavía no empezó') : { fuente: 'ld', usd: s, ars: 0 };
  }
  const vivo = deKuottaVivo(c, autosKuotta);
  if (vivo && vivo.fuente) return vivo;
  const t = totalesKuotta(c);
  if (t && t.falta) return { fuente: 'manual', usd: t.falta.usd || 0, ars: t.falta.ars || 0, fecha: t.fecha };
  if (vivo) return vivo;
  return sinDato(t ? 'a mano se cargó lo cobrado, pero no lo que falta cobrar' : 'no hay saldo de Kuotta en vivo ni cargado a mano');
}
/* `autos`: los financiados. `autosKuotta`: lo que informó Kuotta, o null si no se sabe. Las dos monedas van siempre aparte.
   Devuelve { filas: [{ c, fuente, usd, ars, … }], usd, ars, sinDato, fuentes: { ld, vivo, manual } con { n, usd, ars, filas } }. */
export function saldosFinanciados(autos, autosKuotta) {
  const enVivo = new Set();
  const filas = autos.map(c => {
    const r = deUnAuto(c, autosKuotta), p = normPatente(c.patente || '');
    // Dos fichas con la misma patente: Kuotta informa por patente, así que su saldo va una sola vez.
    if (!registraPagosEnApp(c) && enVivo.has(p)) return { c, ...sinDato('otra ficha tiene la misma patente y su saldo ya está sumado') };
    if (r.fuente === 'vivo') enVivo.add(p);
    return { c, ...r };
  });
  const juntar = L => ({ n: L.length, usd: L.reduce((s, x) => s + x.usd, 0), ars: L.reduce((s, x) => s + x.ars, 0), filas: L });
  const de = f => juntar(filas.filter(x => x.fuente === f)), todo = juntar(filas);
  return { filas, usd: todo.usd, ars: todo.ars, sinDato: de('').n, fuentes: { ld: de('ld'), vivo: de('vivo'), manual: de('manual') } };
}
