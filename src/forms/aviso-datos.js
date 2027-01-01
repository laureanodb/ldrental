// Lo que comparten "Revisar datos" y "Para corregir": qué datos se miran, qué ficha abre cada aviso y dónde se arregla.
import { S } from '../state.js';
import { esc, iso, today } from '../utils.js';
import { puedeVer } from '../roles.js';

export const GRAVEDAD = { alta: ['b-bad', 'Corregir'], media: ['b-warn', 'Revisar'], baja: ['b-mute', 'Confirmar'] };
// Dónde se arregla lo que trae `corrige` (son pantallas de administrador).
export const PANTALLAS = { tramos: ['Revisar tramos', 'revisarTramosView()'], depositos: ['Revisar depósitos', 'revisarDepositosView()'], salud: ['Salud de los datos', "goMas('saluddatos')"] };
export const MAXIMO = 200; // filas por grupo; si hay más, se avisa cuántas faltan
export const NOTAS = {
  fechas: 'Acá las fechas van día/mes/año. En la ficha, el campo de fecha usa el formato del navegador: si está en inglés, muestra mes/día/año aunque el dato esté bien.',
  gastos: 'Estos meses no tienen ni estimado ni recibo, así que no están en la rentabilidad. La app no los completa sola: cargá el recibo desde la ficha del auto, eligiendo el mes.',
  gnc: 'Sin la fecha, la app no puede avisar cuando vence.',
  notas: 'Puede estar bien: la app solo compara palabras y no cambia nada. Si el concepto está mal, corregilo en el cobro; si era una multa o un depósito, borralo y volvé a cargarlo con ese tipo.',
  licencia: 'Sin la fecha, la app no puede avisar cuando vence.',
};

export const datosParaRevisar = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas,
  gastos: S.gastos.concat((S.pendientes || {}).gastos || []), mantenimientos: S.mantenimientos, hoy: iso(today()) });

// Qué ficha abre cada aviso ('' si el auto y el chofer ya no existen).
export function abrirAviso(x) {
  const auto = x.carId ? "carForm('" + esc(x.carId) + "')" : '', chofer = x.driverId ? "driverForm('" + esc(x.driverId) + "')" : '';
  if (x.entidad === 'multa' && x.carId && puedeVer('multas')) return "multaForm('" + esc(x.carId) + "','" + esc(x.id) + "')";
  // El saldo pasado a otras deudas y los movimientos de depósito están en la ficha del chofer.
  return x.entidad === 'deposito' || x.entidad === 'driver' || x.tipo === 'cierre' ? chofer || auto : auto || chofer;
}
