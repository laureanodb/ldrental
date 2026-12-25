// Secciones plegables de las fichas largas (auto, chofer). Se acuerdan abiertas/cerradas
// mientras la app está abierta, así al volver a la ficha queda como la dejaste.
const abiertos = {};
export function grupo(ambito, clave, titulo, resumen, contenido, abiertoPorDefecto) {
  const k = ambito + ':' + clave;
  const abierto = k in abiertos ? abiertos[k] : Boolean(abiertoPorDefecto);
  return '<details class="grupo" data-grupo="' + k + '"' + (abierto ? ' open' : '') + ' ontoggle="recordarGrupo(this)">' +
    '<summary><b>' + titulo + '</b>' + (resumen ? '<span class="small muted">' + resumen + '</span>' : '') + '</summary>' +
    '<div class="grupo-c">' + contenido + '</div></details>';
}
export function recordarGrupo(el) { if (el && el.dataset.grupo) abiertos[el.dataset.grupo] = el.open; }
export const grupoAbierto = k => Boolean(abiertos[k]);
export function abrirGrupos(ambito, abrir) {
  document.querySelectorAll('#modal details.grupo[data-grupo^="' + ambito + ':"]').forEach(d => { d.open = abrir; abiertos[d.dataset.grupo] = abrir; });
}
export const botonesGrupos = ambito => '<div class="small" style="text-align:right;margin:4px 0 6px"><a class="tap" style="text-decoration:underline" onclick="abrirGrupos(\'' + ambito + '\',true)">Abrir todo</a> · <a class="tap" style="text-decoration:underline" onclick="abrirGrupos(\'' + ambito + '\',false)">Cerrar todo</a></div>';
// Si un campo que hay que corregir está en una sección cerrada, se abre antes de marcarlo.
export function abrirGrupoDe(el) {
  for (let d = el && el.closest && el.closest('details.grupo'); d; d = d.parentElement && d.parentElement.closest('details.grupo')) { d.open = true; recordarGrupo(d); }
}
