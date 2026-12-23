// Depósito de garantía: la única definición de qué movimientos lo forman y cuánto queda. La usan la app
// (ficha, contrato, saldo final, cuenta corriente, Patrimonio, reportes), el portal del chofer y el bot.
// Es plata del chofer que la empresa guarda: una deuda de la empresa, nunca un ingreso.
// La semana adelantada vive en la misma tabla (`depositos`) pero es otra cosa: no entra acá.
const TIPOS_PAGO = new Set(['', 'garantia', 'cuota']); // sin tipo y 'cuota' son registros viejos
const NOMBRE_DESCUENTO = { descuento_multa: 'Descuento por multa', descuento_siniestro: 'Descuento por siniestro' };

const plata = n => Math.round((+n || 0) * 100) / 100;
const tipoDe = m => (m && m.tipo) || '';

// Pagos y devoluciones, sin los descuentos. Es lo único que miran los controles de duplicados: dos descuentos
// iguales el mismo día pueden ser dos multas distintas.
export const esPagoODevolucion = m => Boolean(m) && TIPOS_PAGO.has(tipoDe(m));
export const esDescuentoDeposito = m => Boolean(m) && Object.hasOwn(NOMBRE_DESCUENTO, tipoDe(m));
export const esMovimientoDeposito = m => esPagoODevolucion(m) || esDescuentoDeposito(m);

/* { recibido, descontado, devuelto, custodia } de una lista de movimientos (los que no son de depósito no cuentan).
   custodia = recibido − descontado − devuelto: lo que la empresa tiene hoy. Puede dar negativo.
   `aplicado` (en las liquidaciones nuevas) es la parte de una salida que cubrió deuda en vez de devolverse. */
export function desgloseDeposito(movimientos) {
  let recibido = 0, descontado = 0, devuelto = 0;
  (movimientos || []).forEach(m => {
    const n = +(m && m.monto) || 0;
    if (esDescuentoDeposito(m)) descontado -= n;
    else if (!esPagoODevolucion(m)) return;
    else if (n >= 0) recibido += n;
    else {
      const aplicado = Math.min(-n, Math.max(0, +m.aplicado || 0));
      descontado += aplicado; devuelto += -n - aplicado;
    }
  });
  return { recibido: plata(recibido), descontado: plata(descontado), devuelto: plata(devuelto), custodia: plata(recibido - descontado - devuelto) };
}
export const saldoDeDeposito = movimientos => desgloseDeposito(movimientos).custodia;

// Lo que hay para devolver o usar: un saldo negativo no es plata a favor ni resta de lo que se le debe a otros.
export const aFavorDeposito = saldo => Math.max(0, +saldo || 0);

// El saldo en palabras. `fmt` es el formato de plata de cada lado (app o bot).
export function textoSaldoDeposito(desglose, fmt) {
  const { custodia, devuelto } = desglose;
  if (custodia >= 0) return fmt(custodia);
  return (devuelto > 0 ? 'se devolvió de más ' : 'se descontó de más ') + fmt(-custodia) + ', para revisar';
}

export function nombreMovimientoDeposito(m) {
  if (esDescuentoDeposito(m)) return NOMBRE_DESCUENTO[tipoDe(m)];
  const n = +(m && m.monto) || 0;
  if (n >= 0) return 'Pago de depósito';
  // Las liquidaciones viejas no guardaban qué parte se devolvió y qué parte cubrió deuda.
  if (m.aplicado == null) return m.nota === 'Liquidación final' ? 'Devuelto o aplicado a la deuda' : 'Devolución';
  return !(+m.aplicado > 0) ? 'Devolución' : +m.aplicado >= -n ? 'Aplicado a la deuda' : 'Devuelto y aplicado a la deuda';
}
