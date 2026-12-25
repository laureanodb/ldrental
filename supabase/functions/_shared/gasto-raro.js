// Cuándo un gasto que se está por cargar es mucho más alto que lo habitual: la única regla. La usan la app y el bot, y
// solo sirve para avisar: nunca frena ni cambia el gasto. JavaScript puro, sin dependencias.
//   Se compara con los últimos gastos del mismo auto y la misma categoría, hasta la fecha del gasto. Lo habitual es el
//   valor del medio (la mediana): un gasto viejo muy grande no lo corre, como pasaría con el promedio.
//   Avisa si es más de VECES veces lo habitual. Se compara en dólares, cada gasto con el dólar de su día, para que la
//   inflación no parezca un gasto raro. El seguro y la patente se comparan por mes: un recibo puede cubrir varios.
import { cotizacionDe, enDosMonedas, esEnDolares } from './dolar.js';
import { esCategoriaFija, mesesDelGasto } from './gastos-vigentes.js';

export const VECES = 2;
export const MINIMO_ANTERIORES = 3;
export const MAXIMO_ANTERIORES = 10;

const dia = g => String(g.fecha || '').slice(0, 10);
// "Otro gasto" es no tener categoría: junta cosas que no se parecen (y es lo que pone el bot si no reconoce ninguna).
const conCategoria = g => Boolean(g.categoria) && g.categoria !== 'otro';

/* `gastos`: los que cuentan (gastosVigentes). `g`: el nuevo, como se va a guardar. `cotizar`: la función de dolar.js.
   Devuelve null (no hay nada que avisar o no se puede comparar) o { usd, ars, porMes, cuantos }: lo habitual, en dólares
   y en pesos al dólar del día del gasto nuevo. */
export function gastoFueraDeLoNormal(gastos, g, cotizar) {
  if (!g.carId || !conCategoria(g) || !(+g.costo > 0)) return null;
  const porMes = esCategoriaFija(g.categoria);
  const enUSD = x => enDosMonedas((+x.costo || 0) / (porMes ? mesesDelGasto(x).length || 1 : 1), esEnDolares(x), cotizacionDe(x, dia(x), cotizar)).usd;
  const nuevo = enUSD(g);
  if (nuevo == null) return null;
  const previos = (gastos || [])
    .filter(x => x.carId === g.carId && x.categoria === g.categoria && x.id !== g.id && +x.costo > 0 && dia(x) && dia(x) <= dia(g))
    .sort((a, b) => dia(b).localeCompare(dia(a)))
    .map(enUSD).filter(v => v != null).slice(0, MAXIMO_ANTERIORES)
    .sort((a, b) => a - b);
  if (previos.length < MINIMO_ANTERIORES) return null;
  const medio = previos.length >> 1;
  const usd = previos.length % 2 ? previos[medio] : (previos[medio - 1] + previos[medio]) / 2;
  if (!(nuevo > usd * VECES)) return null;
  return { usd, ars: enDosMonedas(usd, true, cotizacionDe(g, dia(g), cotizar)).ars, porMes, cuantos: previos.length };
}
// `habitual`: el importe ya escrito, en dólares con los pesos al lado.
export const textoGastoRaro = (r, habitual) => 'Este gasto es mucho más alto que los anteriores de este auto en esta categoría (normalmente alrededor de ' +
  habitual + (r.porMes ? ' por mes' : '') + ').';
