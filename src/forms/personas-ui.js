// Pantallas del tipo de persona (chofer / comprador): cambiarlo a mano desde la ficha,
// proponerlo al asignar un auto Financiado y reclasificar los datos que ya existen.
import { esc } from '../utils.js';
import { save } from '../data.js';
import { openModal, closeModal, toast } from '../modal.js';
import { isAdmin } from '../roles.js';
import { de } from '../memo.js';
import { TIPOS_PERSONA, tipoPersona, etiquetaTipoPersona, vistaPreviaCompradores, conTipoPersona, proponerComprador } from '../personas.js';

// Selector del tipo en la ficha de la persona.
export function selectorTipoPersona(d) {
  return '<label class="f" style="margin:0"><span>Tipo de persona <small>chofer alquila; comprador financia la compra del auto</small></span>' +
    '<select id="d_tipoPersona" onchange="cambiarTipoPersona(\'' + d.id + '\',this.value)">' +
    TIPOS_PERSONA.map(([k, l]) => '<option value="' + k + '"' + (tipoPersona(d) === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>';
}
export async function cambiarTipoPersona(id, tipo) {
  const d = de('drivers', 'id', id)[0]; if (!d) return;
  if (tipoPersona(d) === tipo) return;
  if (await save('drivers', conTipoPersona(d, tipo))) {
    toast(d.nombre + ' ahora figura como ' + etiquetaTipoPersona({ tipoPersona: tipo }).toLowerCase() + '. Su historial (cobros, multas, depósitos, portal) sigue igual.', 'ok');
    if (window.driverForm) window.driverForm(id);
  }
}

// Casilla "Marcar como comprador" en los formularios donde se asigna una persona a un auto.
// Se ve solo con el tipo Financiado. `prefix` es el del formulario: 'c' (ficha del auto), 'ac' (asignar).
export function casillaComprador(prefix, tipo) {
  return '<label class="chk" id="' + prefix + '_compwrap" style="' + (tipo === 'financiado' ? '' : 'display:none') + '"><input type="checkbox" id="' + prefix + '_marcarComprador" checked>' +
    '<span>Marcar a la persona como <b>comprador</b> (financia el auto). Si ya lo es, no cambia nada.</span></label>';
}
export function mostrarCasillaComprador(prefix, tipo) {
  const w = document.getElementById(prefix + '_compwrap'); if (w) w.style.display = tipo === 'financiado' ? '' : 'none';
}
// Después de guardar la asignación: si corresponde y la casilla está marcada, la marca como comprador.
export async function aplicarCasillaComprador(prefix, driverId, tipoAuto) {
  const cb = document.getElementById(prefix + '_marcarComprador');
  if (!cb || !cb.checked || !proponerComprador(driverId, tipoAuto)) return false;
  const d = de('drivers', 'id', driverId)[0];
  return save('drivers', conTipoPersona(d, 'comprador'));
}

/* ---------- Reclasificación (solo administrador) ---------- */
const autosTxt = L => L.map(c => esc(c.patente || 'sin patente')).join(', ');
export function reclasificarCompradoresView() {
  if (!isAdmin()) { toast('Solo un administrador puede reclasificar personas', 'error'); return; }
  const { aMarcar, aRevisar } = vistaPreviaCompradores();
  let h = '<h3>Marcar compradores de autos financiados</h3>' +
    '<div class="small muted" style="margin-bottom:10px">Vista previa: nada cambia hasta que confirmes. Solo se agrega el dato "comprador" a cada ficha; los cobros, cuotas, multas, depósitos y el portal siguen igual.</div>';
  if (!aMarcar.length && !aRevisar.length) {
    h += '<div class="card empty">No hay nadie para reclasificar: todas las personas con un auto financiado activo ya figuran como comprador.</div>' +
      '<button class="btn sec block" style="margin-top:12px" onclick="closeModal()">Cerrar</button>';
    openModal(h); return;
  }
  if (aMarcar.length) {
    h += '<div class="sec-t">Se marcarían como comprador (' + aMarcar.length + ')</div><div class="card">' +
      aMarcar.map(x => '<label class="chk" style="padding:4px 0"><input type="checkbox" class="rc_sel" value="' + esc(x.d.id) + '" checked><span>' + esc(x.d.nombre || 'Sin nombre') + ' <span class="small muted">· financia ' + autosTxt(x.financiados) + '</span></span></label>').join('') + '</div>';
  }
  if (aRevisar.length) {
    h += '<div class="sec-t">Para decidir a mano (' + aRevisar.length + ')</div><div class="small muted" style="margin-bottom:6px">Tienen un auto financiado y además uno de alquiler activo. No se tocan: abrí la ficha y elegí el tipo.</div><div class="card">' +
      aRevisar.map(x => '<div class="row between" style="padding:4px 0;gap:8px"><span>' + esc(x.d.nombre || 'Sin nombre') + ' <span class="small muted">· financia ' + autosTxt(x.financiados) + ' · alquila ' + autosTxt(x.alquileres) + '</span></span><button class="btn sec sm" onclick="closeModal();driverForm(\'' + x.d.id + '\')">Abrir ficha</button></div>').join('') + '</div>';
  }
  h += '<div class="row" style="margin-top:14px">' + (aMarcar.length ? '<button class="btn grow" onclick="aplicarReclasificacionCompradores()">Marcar los elegidos como comprador</button>' : '') + '<button class="btn sec" onclick="closeModal()">Cancelar</button></div>';
  openModal(h);
}
export async function aplicarReclasificacionCompradores() {
  if (!isAdmin()) { toast('Solo un administrador puede reclasificar personas', 'error'); return; }
  const elegidos = new Set([...document.querySelectorAll('.rc_sel:checked')].map(x => x.value));
  if (!elegidos.size) { toast('No elegiste a nadie'); return; }
  // Se vuelve a calcular al confirmar, por si algo cambió mientras se miraba la vista previa.
  const L = vistaPreviaCompradores().aMarcar.filter(x => elegidos.has(x.d.id));
  let ok = 0;
  for (const x of L) if (await save('drivers', conTipoPersona(x.d, 'comprador'))) ok++;
  closeModal();
  toast(ok + (ok === 1 ? ' persona marcada' : ' personas marcadas') + ' como comprador' + (ok < L.length ? '; ' + (L.length - ok) + ' no se pudieron guardar' : '') + '.', ok === L.length ? 'ok' : 'error');
}
