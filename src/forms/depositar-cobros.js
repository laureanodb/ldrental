// Marcar varios cobros como depositados de una vez. Es la misma marca (`depositado`) y los mismos permisos que el botón
// "Depositado" de cada cobro (toggleDepositado, en payment.js). La marca "✓ Banco" (`conciliado`) es otra: la pone el cruce.
import { S } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { esc, money, moneyUSD, fdate } from '../utils.js';
import { carById, driverName } from '../calc.js';
import { nombreMetodo } from '../constants.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { modoConsultaActivo } from '../consulta.js';
import { canVerFinanzas, isAdmin, puedeEditarCobro } from '../roles.js';
import { settings } from '../settings.js';
import { conceptoCobro, medioCobro, separarNota } from '../nota-cobro.js';
import { esCobroConDeposito } from '../../supabase/functions/_shared/depositos.js';
import { esEnDolares, sumarPorMoneda, textoMonedas } from '../../supabase/functions/_shared/dolar.js';
import { mesCerradoDe } from '../../supabase/functions/_shared/mes-cerrado.js';

// Lo pagado con el depósito que ya estaba guardado no es plata para depositar.
export const sinDepositar = () => S.payments.filter(p => !p.depositado && !esCobroConDeposito(p));
const deMesCerrado = p => Boolean(mesCerradoDe(settings.mesesCerrados, 'payments', p));
const puedeMarcar = p => !modoConsultaActivo() && canVerFinanzas() && puedeEditarCobro(p) && (isAdmin() || !deMesCerrado(p));
export const paraMarcar = () => sinDepositar().filter(puedeMarcar).sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));

const plata = L => textoMonedas(sumarPorMoneda(L), money, moneyUSD);
const nCobros = n => n + (n === 1 ? ' cobro' : ' cobros');
let elegidos = new Set(), filtro = '', guardando = false;
const metodoDe = p => p.metodo || 'sin';
const losElegidos = () => paraMarcar().filter(p => elegidos.has(p.id));

export function depositarCobrosForm() {
  if (guardando) { toast('Todavía se están marcando los cobros anteriores', 'error'); return; }
  elegidos = new Set(); filtro = '';
  dibujarLista();
}
function fila(p) {
  const c = carById(p.carId), { nota } = separarNota(p.nota), chofer = driverName(p.choferId);
  return '<label class="chk"><input type="checkbox" class="dc-sel" data-id="' + esc(p.id) + '"' + (elegidos.has(p.id) ? ' checked' : '') + ' onchange="contarDepositar()">' +
    '<span style="overflow-wrap:anywhere"><b>' + (esEnDolares(p) ? moneyUSD : money)(p.monto) + '</b> <span class="small muted">' + fdate(p.fecha) + ' · ' + esc(c ? c.patente : 'auto eliminado') + (chofer ? ' · ' + esc(chofer) : '') +
    '<br>' + esc(conceptoCobro(p)) + ' · ' + esc(medioCobro(p)) + (nota ? '<br>Nota: ' + esc(nota) : '') + '</span></span></label>';
}
function dibujarLista() {
  const todos = paraMarcar(), afuera = sinDepositar().length - todos.length;
  if (!todos.length) { toast('No hay cobros que puedas marcar como depositados', 'error'); return; }
  const L = todos.filter(p => !filtro || metodoDe(p) === filtro), metodos = [...new Set(todos.map(metodoDe))];
  const opcion = m => '<option value="' + esc(m) + '"' + (m === filtro ? ' selected' : '') + '>' + esc(nombreMetodo(m) || (m === 'sin' ? 'Sin indicar' : m)) + ' (' + todos.filter(p => metodoDe(p) === m).length + ')</option>';
  openModal('<h3>Marcar como depositados</h3>' +
    conExplicacion('<span class="small muted">Qué hace</span>', 'Lo mismo que el botón "Depositado" de cada cobro, pero en varios a la vez. No cambia la deuda de nadie, no le avisa a ningún chofer y no pone la marca "✓ Banco".') +
    (metodos.length > 1 ? '<label class="f"><span>Medio</span><select id="dc_medio" onchange="filtrarDepositar(this.value)"><option value="">Todos (' + todos.length + ')</option>' + metodos.map(opcion).join('') + '</select></label>' : '') +
    '<div class="card selbar"><label class="chk" style="margin:0;border:0"><input type="checkbox" id="dc_todos" onchange="elegirTodosDepositar(this.checked)"><span>Elegir todos (' + L.length + ')</span></label>' +
    '<span id="dc_n" class="small muted grow"></span><button class="btn sm" onclick="confirmarDepositar()">Continuar</button></div>' +
    L.map(fila).join('') +
    (afuera ? '<div class="small muted" style="margin-top:8px">' + nCobros(afuera) + ' sin depositar no ' + (afuera === 1 ? 'aparece' : 'aparecen') + ' acá: por la fecha o por ser de un mes cerrado, solo los marca un administrador.</div>' : '') +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cancelar</button>');
  contarDepositar();
}
export function contarDepositar() {
  const casillas = [...document.querySelectorAll('.dc-sel')], el = document.getElementById('dc_n'), todos = document.getElementById('dc_todos');
  elegidos = new Set(casillas.filter(x => x.checked).map(x => x.dataset.id));
  const L = losElegidos();
  if (el) el.textContent = L.length ? nCobros(L.length) + ' · ' + plata(L) : 'Ninguno elegido';
  if (todos) todos.checked = casillas.length > 0 && casillas.every(x => x.checked);
}
export function elegirTodosDepositar(on) { document.querySelectorAll('.dc-sel').forEach(x => { x.checked = on; }); contarDepositar(); }
// Al cambiar el filtro se empieza de nuevo: nunca queda elegido algo que no se ve.
export function filtrarDepositar(m) { filtro = m; elegidos = new Set(); dibujarLista(); }
export function volverDepositar() { if (!guardando) dibujarLista(); }

let confirmados = []; // los cobros que se mostraron en la confirmación: se guardan esos y ningún otro
export function confirmarDepositar() {
  const L = losElegidos(), n = L.length;
  if (!n) { toast('Tildá los cobros que ya depositaste', 'error'); return; }
  confirmados = L.map(p => p.id);
  const cerrados = L.filter(deMesCerrado).length, fechas = L.map(p => p.fecha).filter(Boolean).sort(), desde = fechas[0], hasta = fechas[fechas.length - 1];
  const depositado = n === 1 ? 'depositado' : 'depositados', linea = (t, v) => '<div class="row between"><span class="muted">' + t + '</span><b>' + v + '</b></div>';
  openModal('<h3>¿Marcar ' + nCobros(n) + ' como ' + depositado + '?</h3>' +
    '<div class="card">' + linea('Cantidad', nCobros(n)) + linea('Total', plata(L)) + (desde ? linea('Fechas', fdate(desde) + (desde === hasta ? '' : ' al ' + fdate(hasta))) : '') + '</div>' +
    (cerrados ? '<div class="small" style="color:var(--warn);margin-bottom:10px">' + nCobros(cerrados) + (cerrados === 1 ? ' es' : ' son') + ' de un mes cerrado: el cambio queda anotado en la auditoría.</div>' : '') +
    '<div class="row"><button class="btn grow" id="dc_ok" onclick="guardarDepositar()">Sí, marcar como ' + depositado + '</button><button class="btn sec" onclick="volverDepositar()">Volver</button></div>');
}
export async function guardarDepositar() {
  if (guardando || !confirmados.length) return;
  const ids = confirmados, btn = document.getElementById('dc_ok');
  let ok = 0, fallaron = 0;
  guardando = true; confirmados = [];
  if (btn) btn.disabled = true;
  try {
    for (const [i, id] of ids.entries()) {
      if (btn) btn.textContent = 'Guardando ' + (i + 1) + ' de ' + ids.length + '…';
      // Se mira cómo está ahora: otra persona lo pudo marcar o borrar mientras tanto.
      const p = de('payments', 'id', id)[0];
      if (!p || p.depositado) continue;
      // soloCambios: escribe solo esta marca sobre lo que haya en el servidor, también desde la cola sin conexión.
      if (puedeMarcar(p) && await save('payments', Object.assign({}, p, { depositado: true }), { soloCambios: true })) ok++; else fallaron++;
    }
  } finally { guardando = false; elegidos = new Set(); }
  if (btn && btn.isConnected) closeModal();
  toast(nCobros(ok) + (ok === 1 ? ' marcado como depositado' : ' marcados como depositados') +
    (fallaron ? '. ' + nCobros(fallaron) + ' no se ' + (fallaron === 1 ? 'pudo' : 'pudieron') + ' marcar: revisá la lista' : '') +
    (ok && !navigator.onLine ? '. Sin conexión: se sincroniza solo cuando vuelva internet' : ''), fallaron ? 'error' : 'ok');
}
