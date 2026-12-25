// Aviso y confirmación cuando un cobro ya está cargado. La regla está en supabase/functions/_shared/cobro-duplicado.js
// (la misma del bot y la importación); acá solo está lo que se muestra en Registrar cobro y Cobro repartido.
import { S } from '../state.js';
import { esc, money, moneyUSD, fdate } from '../utils.js';
import { driverName, carById } from '../calc.js';
import { isAdmin } from '../roles.js';
import { settings } from '../settings.js';
import { modoConsultaActivo } from '../consulta.js';
import { alerta } from '../modulos.js';
import { buscarCobroDuplicado, cobrosCargados } from '../../supabase/functions/_shared/cobro-duplicado.js';

const buscar = x => buscarCobroDuplicado(cobrosCargados(S.payments, S.depositos), x);
function cobroEnTexto(p) {
  const auto = carById(p.carId), chofer = driverName(p.choferId);
  return (p.tipo === 'cuota' ? moneyUSD : money)(p.monto) + ' del ' + fdate(String(p.fecha || '').slice(0, 10)) + (chofer ? ' de ' + chofer : '') + (auto ? ' (' + auto.patente + ')' : '') + (p.partes ? ', repartido en ' + p.partes + ' partes' : '');
}
// Aviso dentro del formulario, mientras se completa. No frena nada.
export function pintarDuplicado(prefijo, x) {
  const el = document.getElementById(prefijo + '_duplicado'); if (!el) return;
  const dup = buscar(x);
  el.style.display = dup ? '' : 'none';
  // Uno igual tiene el mismo monto, fecha y chofer que ya se ven en el formulario: no se repiten. Una misma transferencia
  // puede estar cargada con otros datos: ahí sí se dice cuál es.
  el.innerHTML = !dup ? '' : dup.porRef ? alerta('Esta transferencia ya está cargada', esc(cobroEnTexto(dup.pago)) + '.')
    : alerta('Ya hay un cobro igual en esta fecha', (dup.pago.partes ? 'Está repartido en ' + dup.pago.partes + ' partes. ' : '') + 'Si es otro pago, guardalo igual.');
}
/* Antes de guardar: si es la misma transferencia (número de operación o archivo), pregunta. Devuelve si se guarda.
   Si el guardado se va a rechazar igual (modo consulta, mes cerrado), no pregunta: lo explica save(). */
export function confirmarDuplicado(x) {
  const rechazado = modoConsultaActivo() || (!isAdmin() && (settings.mesesCerrados || []).includes(String(x.fecha).slice(0, 7)));
  const dup = rechazado ? null : buscar(x);
  if (!dup || !dup.porRef) return Promise.resolve(true);
  return new Promise(resolve => {
    const m = document.getElementById('modal2');
    if (!m) { resolve(false); return; }
    m.innerHTML = '<div class="scrim"></div><div class="sheet" role="alertdialog" aria-modal="true"><h3>Esta transferencia ya está cargada</h3>' +
      '<div style="margin-bottom:10px">Ya hay un cobro con ese mismo comprobante o número de operación:<br><b>' + esc(cobroEnTexto(dup.pago)) + '</b></div>' +
      '<div class="small muted" style="margin-bottom:12px">Si es la misma, no la cargues otra vez: la deuda bajaría dos veces.</div>' +
      '<button class="btn block" id="dup_no" style="margin-bottom:8px">No guardar</button>' +
      '<button class="btn sec block" id="dup_si">Es otro pago: guardar igual</button></div>';
    m.classList.add('open');
    const fin = r => { m.classList.remove('open'); m.innerHTML = ''; resolve(r); };
    m.querySelector('#dup_no').onclick = () => fin(false);
    m.querySelector('#dup_si').onclick = () => fin(true);
  });
}
