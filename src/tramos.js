// Fechas y tarifas reales de un tramo de `historialChoferes`. Sin DOM, sin base y sin importar calc.js,
// para que todos los que buscan "quién tenía el auto ese día" usen la misma regla que el historial.
import { tarifasContrato, tarifaEnFecha } from '../supabase/functions/_shared/tarifas.js';

// El administrador fijó las fechas a mano en "Revisar tramos": valen esas.
const corregidoAMano = h => Boolean(h.desdeCorregido || (h.correccion && !h.revisado));
// Traspaso: el auto cambió de chofer sin cambiar el inicio del contrato. El tramo de otro chofer que
// terminó antes tiene ese mismo inicio de contrato, así que el inicio de este tramo es el guardado.
const vinoDeTraspaso = (c, h, inicio) => (c.historialChoferes || []).some(o => o && o !== h && o.choferId !== h.choferId && o.hasta && o.inicioContrato === inicio && o.hasta <= (h.desde || ''));

/* Desde cuándo tuvo el auto el chofer de ese tramo. El `desde` guardado puede ser el día en que se cargó o
   se preparó la asignación, y no el inicio del contrato:
   - tramo activo de alquiler: el inicio del contrato del auto (c.inicio), si es anterior;
   - tramo cerrado: el inicio que se guardó al cerrar (inicioContrato), si es anterior.
   Nunca se corre un inicio corregido a mano ni el de un tramo importado de una planilla. */
export function desdeReal(c, h) {
  if (!h) return '';
  const guardado = h.desde || '';
  const activa = !h.hasta && h.choferId === c.choferId;
  const inicio = activa ? (c.tipo === 'alquiler' ? c.inicio : '') : h.inicioContrato;
  if (!inicio || inicio >= (guardado || '9999')) return guardado;
  if (h.hasta && inicio > h.hasta) return guardado;
  if (!activa && (h.importada || corregidoAMano(h))) return guardado;
  return vinoDeTraspaso(c, h, inicio) ? guardado : inicio;
}
export const tramoContiene = (c, h, fecha) => { const d = desdeReal(c, h); return Boolean(d) && d <= fecha && (!h.hasta || fecha <= h.hasta); };

// Cambiar la fecha de inicio de un contrato no puede borrar sus cambios de tarifa: la lista vale solo
// mientras tarifasInicio sea igual a inicio. Devuelve los campos con la lista llevada al inicio nuevo.
export function reanclarTarifas(c, nuevoInicio) {
  if (!c || c.tipo !== 'alquiler' || !nuevoInicio || c.tarifasInicio !== c.inicio || !(c.tarifas || []).length) return {};
  const L = tarifasContrato(c);
  if (!L.length) return {};
  return { tarifas: [{ desde: nuevoInicio, monto: tarifaEnFecha(c, nuevoInicio) }].concat(L.slice(1).filter(t => t.desde > nuevoInicio)), tarifasInicio: nuevoInicio };
}

// Tarifas que tiene que conservar el tramo `h` al cerrarse. Normalmente, las del contrato. Si la lista del
// auto quedó con otro inicio (se corrigió la fecha del contrato), se rescata, salvo que sea de otro tramo.
export function tarifasAlCerrar(c, h) {
  if (!c || c.tipo !== 'alquiler') return (h && h.tarifas) || [];
  const f = c.tarifasInicio;
  if (f && f !== c.inicio && (c.tarifas || []).length) {
    const deOtro = (c.historialChoferes || []).some(o => o && o !== h && o.hasta && (o.inicioContrato === f || tramoContiene(c, o, f)));
    if (!deOtro) { const r = reanclarTarifas(Object.assign({}, c, { inicio: f }), c.inicio); if (r.tarifas) return r.tarifas; }
  }
  if (f !== c.inicio && h && (h.tarifas || []).length) return h.tarifas;
  return tarifasContrato(c);
}

// Campos comunes de cualquier cierre: inicio real (dejando anotado el guardado) y tarifas del contrato.
export function camposAlCerrar(c, h) {
  const real = desdeReal(c, h);
  return Object.assign({ desde: real }, real !== (h.desde || '') ? { desdeGuardado: h.desde || '' } : {},
    c.tipo === 'alquiler' && c.inicio ? { tarifas: tarifasAlCerrar(c, h), inicioContrato: c.inicio } : {});
}
