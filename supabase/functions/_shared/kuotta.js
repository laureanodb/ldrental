// Totales de Kuotta de un auto financiado: los escribe una persona en la ficha del auto.
// Lo que Kuotta informa en vivo va aparte (kuotta-vivo.js): no pisa estos totales ni entra en estas cuentas.
// Puro: lo usan la app y el bot de WhatsApp. NO son cobros de LD: no entran en cobros, deudas, reportes ni en el neto del auto.
//
// Van juntos en un campo del auto: kuotta = { cobrado, falta, moneda: 'USD' | 'ARS', fecha, choferId }
// - `cobrado` y `falta` pueden faltar (null): no es lo mismo que cero.
// - `fecha`: hasta qué día vale el dato. La otra moneda se calcula con el dólar de ese día.
// - `choferId`: de qué comprador son. Si el auto cambia de comprador, los del anterior no se muestran como del nuevo.
import { enDosMonedas } from './dolar.js';
import { enPeriodo } from './rentabilidad.js';

export const ACLARACION_KUOTTA = 'cargado a mano desde Kuotta';
const cent = n => Math.round(n * 100) / 100;
const dmy = f => String(f).split('-').reverse().join('/');
export const esFinanciado = c => c.tipo === 'financiado' || (c.tipo === 'taller' && c.tipoPrevioTaller === 'financiado');

// Los totales del comprador actual: { cobrado, falta, moneda, fecha }, con cada importe como { usd, ars } o null. Sin datos, null.
export function totalesKuotta(c, cotizar) {
  const k = c && c.kuotta;
  if (!k || !k.fecha || !esFinanciado(c) || (k.choferId || '') !== (c.choferId || '') || (k.cobrado == null && k.falta == null)) return null;
  const valor = ((cotizar && cotizar(k.fecha)) || {}).valor || 0;
  const importe = n => (n == null ? null : enDosMonedas(n, k.moneda !== 'ARS', valor));
  return { cobrado: importe(k.cobrado), falta: importe(k.falta), moneda: k.moneda, fecha: k.fecha };
}
// En un renglón. `dos(usd, ars)` escribe un importe en las dos monedas.
export function textoKuotta(t, dos) {
  const partes = [t.cobrado ? 'cobrado ' + dos(t.cobrado.usd, t.cobrado.ars) : '', t.falta ? 'falta cobrar ' + dos(t.falta.usd, t.falta.ars) : ''].filter(Boolean);
  return 'Kuotta al ' + dmy(t.fecha) + ': ' + partes.join(' · ') + ' (' + ACLARACION_KUOTTA + ')';
}

// Un traspaso sigue el mismo contrato: los totales pasan a quien lo continúa.
export const kuottaAlTraspasar = (c, choferId) => (totalesKuotta(c) ? { kuotta: Object.assign({}, c.kuotta, { choferId }) } : {});

/* El resultado del auto contando lo cobrado en Kuotta, siempre aparte del neto. `r`: lo que da rentabilidad.js para ese auto.
   Todo hasta la fecha del dato: cobrado en Kuotta + lo demás que entró en LD − gastos. Las cuotas y los anticipos cargados en
   LD no se suman, porque pueden ser los mismos que ya están en Kuotta: `sinSumar` dice cuántos son.
   Devuelve null si no está lo cobrado. Con `motivo`, no se puede calcular. */
export function resultadoConKuotta(c, r, cotizar) {
  const t = totalesKuotta(c, cotizar);
  if (!t || !t.cobrado) return null;
  const otroContrato = (c.historialChoferes || []).some(h => h && h.hasta && h.tipoContrato === 'financiado');
  if (otroContrato) return { fecha: t.fecha, motivo: 'el auto ya tuvo otro contrato financiado y no se sabe cuánto se cobró de ese' };
  const hasta = r.movimientos.filter(x => x.fecha <= t.fecha);
  const puedeEstarEnKuotta = x => x.clase === 'usd' || (x.clase === 'ingreso' && (x.cat === 'cuota' || x.cat === 'anticipo'));
  const L = hasta.filter(x => !puedeEstarEnKuotta(x)), P = enPeriodo({ movimientos: L }), U = P.enUSD;
  const sinPesos = L.some(x => !x.monto); // un gasto en dólares sin cotización
  const neto = {
    usd: t.cobrado.usd == null || U.neto == null ? null : cent(t.cobrado.usd + U.neto),
    ars: t.cobrado.ars == null || sinPesos ? null : cent(t.cobrado.ars + P.neto),
  };
  return {
    fecha: t.fecha, cobrado: t.cobrado, neto, sinSumar: hasta.length - L.length,
    motivo: neto.usd == null && neto.ars == null ? 'falta la cotización de algún día' : '',
    ingresos: { usd: U.ingresos, ars: P.ingresos }, recuperos: { usd: U.recuperos, ars: P.recuperos }, gastos: { usd: U.gastos, ars: P.gastos },
  };
}
