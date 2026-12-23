// Un cobro pagado con el depósito y su movimiento 'aplicacion' son la misma operación: se borran juntos o no se borra
// ninguno. Si quedara uno solo, la deuda bajaría sin que baje el depósito (o al revés).
import { S } from './state.js';
import { de } from './memo.js';
import { remove } from './data.js';
import { toast } from './toast.js';
import { money } from './utils.js';
import { canDelete, puedeEditarCobro } from './roles.js';
import { deshacerAplicacion } from './cobro-aplicar.js';
import { esCobroConDeposito } from '../supabase/functions/_shared/depositos.js';

// Las partes de una aplicación a partir de cualquiera de ellas: { pago, movimientos }, o null si no es una aplicación.
export function aplicacionDe(col, o) {
  if (!o) return null;
  if (col === 'payments') return esCobroConDeposito(o) ? { pago: o, movimientos: S.depositos.filter(m => m.paymentId === o.id) } : null;
  if (col !== 'depositos' || !o.paymentId) return null;
  return { pago: de('payments', 'id', o.paymentId)[0] || null, movimientos: S.depositos.filter(m => m.paymentId === o.paymentId) };
}

// Borra el cobro y sus movimientos: la plata vuelve al depósito y la deuda vuelve a estar pendiente. true si terminó.
export async function borrarAplicacion({ pago, movimientos }) {
  if (pago ? !puedeEditarCobro(pago) : !canDelete()) { toast('No se puede borrar: tu usuario no puede cambiar ese cobro hecho con el depósito.', 'error'); return false; }
  const monto = money(pago ? pago.monto : movimientos.reduce((a, m) => a - m.monto, 0));
  let hechos = 0;
  const cortar = () => { if (hechos) toast('Quedó a medias: parte de los ' + monto + ' ya volvió al depósito, pero falta borrar el resto. Tocá Borrar de nuevo para terminar.', 'error'); return false; };
  // El cobro va último: mientras exista, se puede volver a tocar Borrar y terminar.
  for (const m of movimientos) { if (!(await remove('depositos', m.id))) return cortar(); hechos++; }
  if (pago) {
    await deshacerAplicacion(pago);
    const quedo = S.multas.some(m => m.pagadaConCobro === pago.id) || ((de('drivers', 'id', pago.choferId)[0] || {}).adelantos || []).some(x => x.paymentId === pago.id);
    if (quedo || !(await remove('payments', pago.id))) return cortar();
  }
  toast('Se deshizo el depósito aplicado: ' + monto + ' volvieron al saldo del chofer y esa deuda vuelve a estar pendiente.', 'ok');
  return true;
}
