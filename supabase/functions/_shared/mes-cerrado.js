// Meses cerrados (Más → Cobros → Cierre de mes): cobros, gastos, depósitos y arreglos de esos meses solo los cambia
// un administrador, y queda anotado. La misma regla para la app (src/data.js) y el bot de WhatsApp.
import { esRecibo, mesesDelGasto } from './gastos-vigentes.js';

const COLS_MES = ['payments', 'gastos', 'depositos', 'mantenimientos'];
// El mes cerrado (AAAA-MM) que toca ese registro, o '' si ninguno. `cerrados`: settings.mesesCerrados.
export function mesCerradoDe(cerrados, col, obj) {
  if (!COLS_MES.includes(col) || !obj || !obj.fecha) return '';
  // Un recibo de seguro o patente reemplaza el estimado de los meses que cubre: si uno está cerrado, también lo cambia.
  const meses = [String(obj.fecha).slice(0, 7)].concat(col === 'gastos' && esRecibo(obj) ? mesesDelGasto(obj) : []);
  return meses.find(m => (cerrados || []).includes(m)) || '';
}
