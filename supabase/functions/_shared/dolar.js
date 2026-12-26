// Pesos y dólares: en qué moneda está cada importe y a qué dólar se pasa. Lo usan la app y el bot de WhatsApp.
// Puro: no pide nada a internet ni guarda; recibe la serie histórica ya leída.
//
// Moneda: los cobros 'cuota' y costoCompraUSD son dólares. El resto, pesos, salvo que el registro diga `moneda`.
// Cotización: siempre la del día del movimiento. Primero la guardada en el registro; si no, la serie histórica
// (el último día hábil anterior). Si no hay ninguna, el importe queda sin convertir: nunca se usa el dólar de hoy.

export const CASAS_DOLAR = [['blue', 'Blue'], ['oficial', 'Oficial'], ['bolsa', 'MEP (bolsa)'], ['contadoconliqui', 'Contado con liqui'], ['mayorista', 'Mayorista'], ['tarjeta', 'Tarjeta']];
// Lo que queda escrito en el registro junto a la cotización: "Dólar Blue venta del 05/12/2026: $ 1.400".
export const nombreCotizacion = (casa, precio, c) => 'Dólar ' + (CASAS_DOLAR.find(x => x[0] === casa) || [0, casa])[1] + ' ' + (precio === 'compra' ? 'compra' : 'venta') +
  ' del ' + String(c.fecha).split('-').reverse().join('/') + ': $ ' + Math.round(c.valor).toLocaleString('es-AR');
export const urlSerieDolar = casa => 'https://api.argentinadatos.com/v1/cotizaciones/dolares/' + encodeURIComponent(casa || 'blue');
// El hueco más largo que puede dejar un feriado pegado a un fin de semana. Más que eso es una serie sin actualizar.
export const MAX_DIAS_ATRAS = 5;

const DIA = 864e5;
const num = n => +n || 0;
const cent = n => Math.round(num(n) * 100) / 100;
const ms = f => Date.parse(f + 'T00:00:00Z');
const esFecha = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f || '')) && !Number.isNaN(ms(f));

// Lo que manda argentinadatos → [[fecha, compra, venta]] ordenado. Vacío si la respuesta no sirve.
export function leerSerie(datos) {
  if (!Array.isArray(datos)) return [];
  return datos.filter(x => x && esFecha(x.fecha) && (num(x.compra) > 0 || num(x.venta) > 0))
    .map(x => [x.fecha, num(x.compra), num(x.venta)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/* Devuelve la función cotizar(fecha) → { valor, fecha, firme } o null. `fecha` es el día de esa cotización.
   `firme`: seguro que es la que corresponde (es la del día, o entre medio no hubo ninguna). Solo las firmes se
   guardan en un registro; las otras pueden cambiar cuando la serie se actualice. */
export function cotizador(serie, precio) {
  const S = serie || [], col = precio === 'compra' ? 1 : 2;
  return fecha => {
    if (!S.length || !esFecha(fecha)) return null;
    let a = 0, b = S.length; // al terminar, a es la primera posterior a `fecha`
    while (a < b) { const m = (a + b) >> 1; if (S[m][0] <= fecha) a = m + 1; else b = m; }
    for (let i = a - 1; i >= 0; i--) {
      const dias = Math.round((ms(fecha) - ms(S[i][0])) / DIA);
      if (dias > MAX_DIAS_ATRAS) return null;
      if (!(S[i][col] > 0)) continue;
      const soloFinde = Array.from({ length: dias }, (_, k) => new Date(ms(fecha) - k * DIA).getUTCDay()).every(d => d === 0 || d === 6);
      return { valor: S[i][col], fecha: S[i][0], firme: soloFinde || a < S.length };
    }
    return null;
  };
}

// ¿El importe de este cobro, gasto o mantenimiento está en dólares?
export function esEnDolares(r) {
  const m = String((r && r.moneda) || '').toUpperCase();
  return m === 'USD' || (m !== 'ARS' && Boolean(r) && r.tipo === 'cuota');
}
// Suma cobros sin mezclar: { ars, usd }.
export function sumarPorMoneda(L) {
  const t = { ars: 0, usd: 0 };
  (L || []).forEach(p => { t[esEnDolares(p) ? 'usd' : 'ars'] += num(p.monto); });
  return { ars: cent(t.ars), usd: cent(t.usd) };
}
// "$ 5.000 y US$ 60": cada parte en su moneda, los pesos primero.
export const textoMonedas = ({ ars, usd }, enPesos, enUSD) => [ars || !usd ? enPesos(ars) : '', usd ? enUSD(usd) : ''].filter(Boolean).join(' y ');

// La cotización que quedó guardada en el registro (0 si no tiene). Una cuota pagada en pesos vale al dólar que se acordó.
export function cotizacionGuardada(r) {
  if (!r) return 0;
  if (num(r.pesos) > 0) {
    if (num(r.cotizacion) > 0) return num(r.cotizacion);
    if (esEnDolares(r) && num(r.monto) > 0) return num(r.pesos) / num(r.monto);
  }
  return Math.max(0, num(r.cotizacionDia));
}
export const cotizacionDe = (r, fecha, cotizar) => cotizacionGuardada(r) || ((cotizar && cotizar(fecha)) || {}).valor || 0;
// Un importe en las dos monedas. La que no se puede calcular queda en null.
export function enDosMonedas(monto, enUSD, valor) {
  const m = cent(monto);
  return enUSD ? { usd: m, ars: valor > 0 ? cent(m * valor) : null } : { ars: m, usd: valor > 0 ? cent(m / valor) : null };
}

/* Lo que costó el auto, con el dólar de la fecha de compra. `costoCompraMoneda`, `gastosPatentamientoMoneda` y
   `costoTransferenciaMoneda`: 'ARS' o 'USD'. Los autos viejos no lo tienen: se toman en pesos, `sinMoneda` dice cuáles y
   `confirmar` queda en true. Si hay costoCompraUSD, ese es el valor en dólares.
   `costoTransferencia` es ponerlo a nombre de LD; con `yaTransferido` no hubo costo. `tituloTransferido` es otra cosa: la
   transferencia al chofer que termina de pagar un financiado.
   `costosExtra`: renglones con nombre libre (GNC, gestoría…), cada uno en su moneda ('ARS' si no dice). Van en `extras`. */
const MONEDAS = ['ARS', 'USD'];
export function compraDe(c, cotizar) {
  const costo = Math.max(0, num(c.costoCompra)), fijo = Math.max(0, num(c.costoCompraUSD)), otros = Math.max(0, num(c.gastosPatentamiento));
  const transf = c.yaTransferido ? 0 : Math.max(0, num(c.costoTransferencia));
  const valor = ((cotizar && cotizar(c.fechaCompra)) || {}).valor || 0, costoUSD = c.costoCompraMoneda === 'USD';
  const compra = enDosMonedas(fijo || costo, Boolean(fijo) || costoUSD, valor);
  if (fijo && costo && !costoUSD) compra.ars = cent(costo);
  const sinMoneda = [['costo de compra', costo, c.costoCompraMoneda], ['patentamiento', otros, c.gastosPatentamientoMoneda], ['transferencia', transf, c.costoTransferenciaMoneda]]
    .filter(x => x[1] > 0 && !MONEDAS.includes(x[2])).map(x => x[0]);
  const extras = (Array.isArray(c.costosExtra) ? c.costosExtra : []).filter(x => x && num(x.monto) > 0)
    .map(x => ({ id: x.id || '', nombre: String(x.nombre || '').trim() || 'Otro costo', moneda: x.moneda === 'USD' ? 'USD' : 'ARS', ...enDosMonedas(num(x.monto), x.moneda === 'USD', valor) }));
  return {
    extras, hay: Boolean(costo || fijo), compra, patentamiento: enDosMonedas(otros, c.gastosPatentamientoMoneda === 'USD', otros ? valor : 1),
    transferencia: enDosMonedas(transf, c.costoTransferenciaMoneda === 'USD', transf ? valor : 1),
    sinMoneda, confirmar: sinMoneda.length > 0,
    distintos: Boolean(fijo && costo && costoUSD && Math.abs(fijo - costo) >= 1),
  };
}

export const textoSinCotizar = n => (n ? 'incompleto en dólares: ' + n + (n === 1 ? ' movimiento' : ' movimientos') + ' sin cotización' : '');
