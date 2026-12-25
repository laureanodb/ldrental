// Lecturas del odómetro. Mismo archivo para la app (src/km.js lo reexporta) y para las funciones de Supabase.
// Historial de kilometraje "limpio" para calcular km recorridos.
// Una lectura marcada como corrección (se arregló un km mal cargado) no cuenta como km
// recorridos: las lecturas anteriores se corren para que el salto de la corrección dé 0.
// El km real del tablero sigue siendo el guardado; esto es solo para medir lo recorrido.
export function kmHistorialAjustado(c) {
  const H = (c.kmHistorial || []).filter(h => h && h.fecha && +h.km > 0)
    .map((h, i) => ({ h, i })).sort((a, b) => a.h.fecha.localeCompare(b.h.fecha) || a.i - b.i).map(x => x.h);
  const out = new Array(H.length);
  let corrimiento = 0;
  for (let i = H.length - 1; i >= 0; i--) {
    out[i] = Object.assign({}, H[i], { km: +H[i].km + corrimiento, kmReal: +H[i].km });
    if (H[i].correccion && i > 0) corrimiento = +H[i].km + corrimiento - +H[i - 1].km;
  }
  return out;
}
// Última lectura (para comparar con un km nuevo).
export function ultimaLecturaKm(c) {
  const H = (c.kmHistorial || []).filter(h => h && h.fecha && +h.km > 0).slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  const u = H[H.length - 1];
  if (u) return { fecha: u.fecha, km: +u.km };
  return +c.km > 0 ? { fecha: '', km: +c.km } : null;
}
// ¿El km nuevo es raro respecto de la última lectura? Devuelve el motivo o ''.
export const KM_POR_DIA_MAX = 1000;
export function motivoKmRaro(previa, kmNuevo, fechaNueva) {
  if (!previa || !(kmNuevo > 0) || kmNuevo === previa.km) return '';
  const f = n => Math.round(n).toLocaleString('es-AR');
  if (kmNuevo < previa.km) return 'el km baja de ' + f(previa.km) + ' a ' + f(kmNuevo);
  const dias = previa.fecha ? Math.max(1, Math.round((new Date(fechaNueva + 'T12:00:00') - new Date(previa.fecha + 'T12:00:00')) / 864e5)) : null;
  const dif = kmNuevo - previa.km;
  if (dias != null && dif / dias > KM_POR_DIA_MAX) return 'serían ' + f(dif) + ' km en ' + dias + ' día' + (dias === 1 ? '' : 's') + ' (' + f(dif / dias) + ' por día)';
  if (dias == null && dif > 30000) return 'el km sube ' + f(dif) + ' de golpe';
  return '';
}
