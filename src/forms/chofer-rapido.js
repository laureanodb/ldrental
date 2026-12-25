// "+ Crear chofer nuevo…" dentro de los desplegables de chofer (ficha del auto, alta rápida y asignar).
// Abre un mini formulario encima (#modal2), así no se pierde lo cargado en el formulario de abajo, y al
// crearlo queda elegido en el desplegable.
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { uid } from '../utils.js';
import { save } from '../data.js';
import { toast } from '../modal.js';
import { normalizarTelAR, mismoTel } from '../validar.js';
import { rolDeAuto } from '../personas.js';

export const OPCION_NUEVO_CHOFER = '<option value="__nuevo">+ Crear persona nueva…</option>';
// Si el desplegable está en un formulario con el auto como Financiado, la persona nace como comprador.
// El tipo se busca en el mismo formulario: c_chofer → c_tipo, ac_chofer → ac_tipo, nr_chofer → nr_tipo.
export function tipoAutoDelFormulario(selId) {
  const t = document.getElementById(String(selId || '').replace(/chofer$/, 'tipo'));
  return t ? t.value : '';
}
// Valida nombre y teléfono como el alta rápida: teléfono en +549 y sin repetir. Devuelve { o } o { error, campo }.
export function validarChoferNuevo(nombre, telTxt) {
  nombre = String(nombre || '').trim();
  if (!nombre) return { error: 'Escribí el nombre y apellido', campo: 'nombre' };
  const tel = normalizarTelAR(telTxt);
  if (tel && !/^\+?[\d\s()-]{6,}$/.test(tel)) return { error: 'El teléfono no parece válido: usá solo números, espacios, +, - o paréntesis', campo: 'tel' };
  const rep = tel && S.drivers.find(x => mismoTel(x.tel, tel));
  if (rep) return { error: 'Ya existe una persona con ese teléfono: ' + rep.nombre + (rep.inactivo ? ' (inactivo)' : ''), campo: 'tel' };
  return { o: { id: uid(), nombre, tel, docs: {} } };
}
let destino = null;
// Para el onchange del desplegable: true si eligió "Crear chofer nuevo" (y abre el mini formulario).
export function nuevoChoferDesde(sel) {
  if (!sel || sel.value !== '__nuevo') return false;
  destino = sel.id;
  sel.value = sel.dataset.prev || '';
  const rol = rolDeAuto(tipoAutoDelFormulario(sel.id));
  const m = document.getElementById('modal2');
  m.innerHTML = '<div class="scrim" onclick="cerrarChoferRapido()"></div><div class="sheet" role="dialog" aria-modal="true"><h3>Nuevo ' + rol.toLowerCase() + '</h3>' +
    explicacion('Lo básico para asignarlo ahora. El resto (DNI, licencia…) lo completás después en su ficha.') +
    '<label class="f"><span>Nombre y apellido *</span><input id="crq_nombre" autocomplete="off"></label><div id="crq_err_nombre" class="err-campo"></div>' +
    '<label class="f"><span>Teléfono <small>ej: 11 5555-1234 (se guarda como +549…)</small></span><input id="crq_tel" type="tel"></label><div id="crq_err_tel" class="err-campo"></div>' +
    '<div class="row"><button class="btn grow" onclick="crearChoferRapido()">Crear y elegir</button><button class="btn sec" onclick="cerrarChoferRapido()">Cancelar</button></div></div>';
  m.classList.add('open');
  setTimeout(() => { const i = document.getElementById('crq_nombre'); if (i) i.focus(); }, 50);
  return true;
}
export function cerrarChoferRapido() { const m = document.getElementById('modal2'); m.classList.remove('open'); m.innerHTML = ''; }
export async function crearChoferRapido() {
  ['nombre', 'tel'].forEach(k => { const e = document.getElementById('crq_err_' + k); if (e) e.textContent = ''; });
  const r = validarChoferNuevo((document.getElementById('crq_nombre') || {}).value, (document.getElementById('crq_tel') || {}).value);
  if (r.error) {
    const e = document.getElementById('crq_err_' + r.campo); if (e) e.textContent = r.error;
    const i = document.getElementById('crq_' + r.campo); if (i) i.focus();
    return;
  }
  if (tipoAutoDelFormulario(destino) === 'financiado') r.o.tipoPersona = 'comprador';
  if (!(await save('drivers', r.o))) return;
  cerrarChoferRapido();
  const sel = destino && document.getElementById(destino);
  if (sel) {
    const op = document.createElement('option'); op.value = r.o.id; op.textContent = r.o.nombre;
    const nuevo = sel.querySelector('option[value="__nuevo"]');
    sel.insertBefore(op, nuevo ? nuevo.nextSibling : null);
    sel.value = r.o.id; sel.dataset.prev = r.o.id;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  toast((r.o.tipoPersona === 'comprador' ? 'Comprador' : 'Chofer') + ' creado y elegido: ' + r.o.nombre, 'ok');
}
