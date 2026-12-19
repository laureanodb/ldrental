// Tipo de persona: "chofer" (alquila un auto) o "comprador" (financia la compra de un auto).
// Las dos viven en la misma tabla `drivers` y con el mismo id: cobros, multas, depósitos,
// portal y WhatsApp siguen apuntando a la misma persona. Solo cambia cómo se la nombra.
// Si la ficha no tiene `tipoPersona`, es chofer (así todo lo que ya existía queda igual).
import { S } from './state.js';
import { de } from './memo.js';

export const TIPOS_PERSONA = [['chofer', 'Chofer'], ['comprador', 'Comprador']];

export function tipoPersona(d) {
  return d && d.tipoPersona === 'comprador' ? 'comprador' : 'chofer';
}
export const esComprador = d => tipoPersona(d) === 'comprador';
export const etiquetaTipoPersona = d => (esComprador(d) ? 'Comprador' : 'Chofer');

// Cómo se llama la persona de un auto: en un Financiado es "Comprador"; en el resto, "Chofer".
// Acepta el auto o directamente su tipo ('financiado', 'alquiler'…).
export function rolDeAuto(c) {
  const tipo = typeof c === 'string' ? c : c && c.tipo;
  return tipo === 'financiado' ? 'Comprador' : 'Chofer';
}
export const rolDeAutoMin = c => rolDeAuto(c).toLowerCase();
export const sinPersonaTexto = c => 'Sin ' + rolDeAutoMin(c);

// Pestañas del listado de personas.
export const FILTROS_TIPO_PERSONA = [['choferes', 'Choferes'], ['compradores', 'Compradores'], ['todos', 'Todos']];
export function pasaTipoPersona(d, f) {
  if (f === 'compradores') return esComprador(d);
  if (f === 'choferes') return !esComprador(d);
  return true;
}

/* ---------- Reclasificación de los datos existentes ----------
   Propone marcar como comprador a quien tiene un auto Financiado activo (no vendido).
   Si además tiene un auto de alquiler activo, no se toca: va aparte para decidir a mano.
   Quien ya es comprador no aparece. Solo se agrega `tipoPersona`; nada más cambia. */
export function vistaPreviaCompradores() {
  const activos = S.cars.filter(c => !c.vendido && c.choferId);
  const aMarcar = [], aRevisar = [];
  S.drivers.forEach(d => {
    if (esComprador(d)) return;
    const suyos = activos.filter(c => c.choferId === d.id);
    const financiados = suyos.filter(c => c.tipo === 'financiado');
    if (!financiados.length) return;
    const alquileres = suyos.filter(c => c.tipo === 'alquiler');
    (alquileres.length ? aRevisar : aMarcar).push({ d, financiados, alquileres });
  });
  const orden = (a, b) => String(a.d.nombre || '').localeCompare(String(b.d.nombre || ''));
  return { aMarcar: aMarcar.sort(orden), aRevisar: aRevisar.sort(orden) };
}

// Ficha de la persona con el tipo nuevo (copia: no toca el objeto original).
export const conTipoPersona = (d, tipo) => Object.assign({}, d, { tipoPersona: tipo === 'comprador' ? 'comprador' : 'chofer' });

// ¿Conviene proponer marcarla como comprador al asignarla a un auto de este tipo?
export function proponerComprador(driverId, tipoAuto) {
  if (tipoAuto !== 'financiado' || !driverId) return false;
  const d = de('drivers', 'id', driverId)[0];
  return Boolean(d) && !esComprador(d);
}
