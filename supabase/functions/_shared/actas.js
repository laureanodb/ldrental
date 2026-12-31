// Actas de entrega y devolución: estados de la firma a distancia, qué actas ve cada chofer y lados de las fotos.
// Reglas puras, sin red ni base. Las usan la app (src/forms/acta.js) y la función portal-chofer.
//
// Todo vive en el JSON del auto:
// - c.actas: las actas. Las que se mandan a firmar llevan además `pedidoFirma` (cuándo se pidió), `contenido` (el
//   texto exacto que lee y firma el chofer), `fotos` y `firmaEmpresa`; y `cancelada` si se anuló el pedido.
// - c.firmasActas[idDelActa]: la firma del chofer. La escribe solo la función portal-chofer y va en un campo aparte
//   para que un acta nueva cargada en la app a la vez no la pueda pisar.
// Las actas firmadas por los dos en el mismo celular (todas las viejas) no tienen nada de esto.

export const LADOS = [['frente', 'Frente'], ['atras', 'Atrás'], ['izquierdo', 'Lateral izquierdo'], ['derecho', 'Lateral derecho'], ['interior', 'Interior'], ['tablero', 'Tablero']];
export const nombreLado = k => (LADOS.find(x => x[0] === k) || [0, ''])[1];
export const nombreTipoActa = t => (t === 'entrega' ? 'entrega' : 'devolución');

export const firmaDeActa = (c, a) => ((c && c.firmasActas) || {})[a.id] || null;
// 'comun' (firmada en el mismo celular), 'pendiente', 'firmada' (desde el portal) o 'cancelada'.
// Si el chofer firmó justo antes de que se cancelara, vale la firma.
export function estadoActa(c, a) {
  if (!a.pedidoFirma) return 'comun';
  return firmaDeActa(c, a) ? 'firmada' : a.cancelada ? 'cancelada' : 'pendiente';
}
// La última entrega, para comparar en la devolución. Una cancelada no cuenta.
export function ultimaEntrega(c) {
  return (c.actas || []).filter(a => a.tipo === 'entrega' && estadoActa(c, a) !== 'cancelada').sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
}
// Las actas donde ese chofer es el del acta, de cualquier auto, la más nueva primero. Las de otros choferes del mismo
// auto no aparecen nunca, y las canceladas tampoco.
export function actasDelChofer(cars, choferId) {
  if (!choferId) return [];
  return (cars || []).flatMap(c => (c.actas || []).filter(a => a && a.choferId === choferId).map(a => ({ c, a, estado: estadoActa(c, a) })))
    .filter(x => x.estado !== 'cancelada').reverse().sort((x, y) => String(y.a.fecha || '').localeCompare(String(x.a.fecha || '')));
}
// Por qué ese chofer no puede firmar esa acta, o null si puede.
export function impedimentoFirmaActa(c, actaId, choferId) {
  const a = ((c && c.actas) || []).find(x => x && x.id === actaId);
  if (!a || !choferId || a.choferId !== choferId) return { error: 'Esta acta no es tuya', status: 403 };
  const e = estadoActa(c, a);
  if (e === 'firmada') return { error: 'Esta acta ya fue firmada', status: 409 };
  return e === 'pendiente' ? null : { error: 'Esta acta ya no está para firmar', status: 409 };
}
