// Formato de los teléfonos: mismo archivo para la app (src/validar.js lo reexporta) y para el bot de WhatsApp.
const digitos = s => String(s || '').replace(/\D/g, '');

// Teléfono argentino al formato de WhatsApp: +54 9 + código de área sin 0 + número sin 15.
// Si no se puede interpretar con seguridad, devuelve el texto como estaba.
export function normalizarTelAR(s) {
  const original = String(s || '').trim();
  if (!original) return '';
  let d = digitos(original);
  if (original.startsWith('+') && !d.startsWith('54')) return original; // número de otro país
  if (d.startsWith('54')) d = d.slice(2);
  if (d.startsWith('9') && d.length === 11) d = d.slice(1);
  if (d.startsWith('0')) d = d.slice(1);
  // Código de área de 2, 3 o 4 cifras seguido de 15: se saca el 15.
  if (d.length === 12) {
    for (const largo of [2, 3, 4]) if (d.slice(largo, largo + 2) === '15') { d = d.slice(0, largo) + d.slice(largo + 2); break; }
  }
  if (d.length !== 10) return original;
  return '+549' + d;
}
