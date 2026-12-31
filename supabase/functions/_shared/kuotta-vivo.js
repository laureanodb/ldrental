// Lo que Kuotta informa en vivo de cada auto (solo lectura). Puro: lo usan la función kuotta-autos y la app.
// Es aparte de los totales cargados a mano (kuotta.js): no se guarda, no los pisa y no entra en ninguna cuenta.
// Una patente puede venir más de una vez (por ejemplo, en dos monedas): cada entrada va por separado y nunca se suman.
import { normPatente } from './multas-csv.js';

const numero = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
const texto = (v, n) => (v == null ? '' : String(v).slice(0, n));
const fecha = v => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : '');

// Deja solo los campos conocidos. Lo que no vino queda en null ("no se sabe"), que no es lo mismo que cero.
export function limpiarAutoKuotta(x) {
  const a = x || {}, p = a.proximaCuota;
  return {
    id: texto(a.id, 80), patente: texto(a.patente, 20), moneda: texto(a.moneda, 10).trim().toUpperCase(),
    totalFinanciado: numero(a.totalFinanciado), cobrado: numero(a.cobrado), saldo: numero(a.saldo),
    cuotasPagas: numero(a.cuotasPagas), cuotasTotal: numero(a.cuotasTotal),
    proximaCuota: p && (fecha(p.fecha) || numero(p.monto) != null) ? { fecha: fecha(p.fecha), monto: numero(p.monto) } : null,
    atrasado: a.atrasado === true, diasAtraso: numero(a.diasAtraso), actualizadoEn: texto(a.actualizadoEn, 40),
  };
}

// Las entradas de una patente, sin importar mayúsculas, espacios ni guiones. Sin patente no hay cruce posible.
export function entradasDePatente(autos, patente) {
  const p = normPatente(patente || '');
  return p ? (autos || []).filter(x => normPatente(x.patente || '') === p) : [];
}
