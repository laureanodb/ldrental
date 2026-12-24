// Los gastos que cuentan (S.gastos sin los estimados de seguro y patente que ya reemplazó un recibo real). La regla
// está en _shared/gastos-vigentes.js. Toda suma de gastos de la app sale de acá, nunca de S.gastos directo.
import { derivado } from './memo.js';
import { analizarGastos } from '../supabase/functions/_shared/gastos-vigentes.js';
import { fdate, money } from './utils.js';

export * from '../supabase/functions/_shared/gastos-vigentes.js';

const agrupar = (L, campo) => {
  const m = new Map();
  L.forEach(x => { const k = x[campo]; if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); });
  return m;
};
const cuenta = () => derivado('gastos', L => {
  const r = analizarGastos(L);
  return Object.assign(r, { deAuto: agrupar(r.vigentes, 'carId'), cargosAuto: agrupar(r.porCargo, 'carId'), cargosChofer: agrupar(r.porCargo, 'recuperaDe') });
});
const VACIO = Object.freeze([]);
// No modificar los arrays devueltos.
export const vigentes = () => cuenta().vigentes;
export const vigentesDeAuto = carId => cuenta().deAuto.get(carId) || VACIO;
// Con cada seguro a cargo de quien corresponde: para separar lo que es costo propio de lo que paga el chofer.
export const cargosDeAuto = carId => cuenta().cargosAuto.get(carId) || VACIO;
export const segurosACargoDe = driverId => (cuenta().cargosChofer.get(driverId) || VACIO).filter(g => g.categoria === 'seguro');
// Por qué no suma ese gasto ('' si suma), para las listas.
export function textoReemplazo(g) {
  const r = cuenta().reemplazos.get(g);
  if (!r) return '';
  return r.duplicado ? 'Estimado repetido del mismo mes · no suma' : 'Estimado reemplazado por el recibo del ' + fdate(r.por.fecha) + ' de ' + money(r.por.costo) + ' · no suma';
}
// Estimados que dejó sin efecto ese recibo.
export const reemplazadosPor = g => [...cuenta().reemplazos].filter(([, r]) => r.por === g && !r.duplicado).map(([e]) => e);
