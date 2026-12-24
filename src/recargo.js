// Recargo por pago tardío del alquiler: un concepto, no algo automático. Se carga solo cuando se
// decide cobrarlo (si el atraso es corto, muchas veces no se cobra). Queda como una "otra deuda"
// del chofer con su concepto, aparte del alquiler: no cambia la deuda de las semanas.
import { uid } from './utils.js';
import { settings } from './settings.js';

export const RECARGO_CONCEPTO = 'Recargo por pago tardío';
// Monto que se propone (Ajustes → Recargo por pago tardío). Se puede cambiar cada vez.
export const recargoSugerido = () => (+settings.recargoAtrasoSugerido > 0 ? +settings.recargoAtrasoSugerido : 15000);
export const cargoRecargo = (fecha, monto, nota) => ({ id: uid(), fecha, monto: +monto, concepto: RECARGO_CONCEPTO, nota: nota || '', recargo: true });
export const esRecargo = x => Boolean(x && (x.recargo || x.concepto === RECARGO_CONCEPTO));
