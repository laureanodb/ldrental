// Teléfonos para WhatsApp: siempre en formato internacional argentino (+549 + área + número,
// sin 0 ni 15), aunque estén guardados como 011 15…, 11 5555-1234, etc. Los de otro país quedan igual.
import { normalizarTelAR } from './validar.js';
export const telInternacional = tel => normalizarTelAR(tel);
// Para los links wa.me: solo números.
export const telWa = tel => telInternacional(tel).replace(/\D/g, '');
