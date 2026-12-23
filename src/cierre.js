// Guardar el cierre de un contrato en la app. La cuenta y la forma del cierre están en _shared/cierre-contrato.js
// (las mismas que usa el bot); acá solo se guarda, en orden, y se avisa qué quedó hecho si algo falla.
import { S } from './state.js';
import { iso, today, money } from './utils.js';
import { de } from './memo.js';
import { save } from './data.js';
import { toast } from './toast.js';
import { driverName } from './calc.js';
import { saldoFinalSalida } from './asignaciones.js';
import { cerrarContrato, refTramoAbierto, sigueAbierto, esAlquilerVigente } from '../supabase/functions/_shared/cierre-contrato.js';

export const usuarioActual = () => (S.user && S.user.email) || '';

// Mientras una operación de varios guardados está en curso, un segundo toque del botón no la empieza de nuevo.
const enCurso = new Set();
export async function unaALaVez(clave, fn) {
  if (enCurso.has(clave)) return undefined;
  enCurso.add(clave);
  try { return await fn(); } finally { enCurso.delete(clave); }
}

/* Cierra el contrato del auto `c`: primero anota el saldo en el chofer que se va, después guarda el auto.
   `armar(auto)`: recibe el auto ya cerrado y limpio, y devuelve el que se guarda (para abrir otro contrato, marcarlo
   vendido…). Devuelve lo que se guardó, o null si falló (ya avisó). Se puede repetir: no duplica el saldo. */
export async function cerrarYGuardar(c, { fin, inicioNuevo, pasar = true, saldo, armar = a => a } = {}) {
  const saliente = c.choferId, ref = refTramoAbierto(c), driver = de('drivers', 'id', saliente)[0] || null;
  const r = cerrarContrato(c, { driver, pagos: de('payments', 'carId', c.id), saldo: saldo || saldoFinalSalida(c), hoy: iso(today()), fin, inicioNuevo, pasar, usuario: usuarioActual() });
  if (r.driver) {
    if (!(await save('drivers', r.driver))) return null;
    // Si hubo un choque de versiones y se dejó lo de la otra persona, el saldo no quedó anotado: no se sigue.
    const cargos = (de('drivers', 'id', saliente)[0] || {}).cargosOtros || [];
    if (r.cargo && !cargos.some(x => x.id === r.cargo.id && +x.monto === r.cargo.monto)) { toast('No se cerró el contrato: el saldo de ' + driverName(saliente) + ' no quedó anotado. No cambió nada, probá de nuevo.', 'error'); return null; }
  }
  const ok = await save('cars', armar(r.auto)), auto = de('cars', 'id', c.id)[0];
  if (!ok || sigueAbierto(auto, ref, saliente)) {
    if (r.cargo) toast('Quedó a medias: el alquiler adeudado de ' + driverName(saliente) + ' (' + money(r.cargo.monto) + ') ya está anotado en su ficha, pero ' + (c.patente || 'el auto') + ' no se pudo cerrar. Repetí la operación: no se duplica.', 'error');
    return null;
  }
  return Object.assign({}, r, { auto });
}

// Qué pasó con el alquiler adeudado, para sumar al aviso de "listo".
export const textoSaldoPasado = r => (r && r.cargo ? ' El alquiler adeudado (' + money(r.cargo.monto) + ') quedó como deuda de ' + driverName(r.driver.id) + '.' : '');
// Lo que se va a anotar, para mostrar antes de confirmar.
export function avisoSaldoAPasar(c) {
  const debe = esAlquilerVigente(c) ? saldoFinalSalida(c).alquiler : 0;
  return debe > 0 ? driverName(c.choferId) + ' debe ' + money(debe) + ' de alquiler: queda anotado como deuda suya.' : '';
}
