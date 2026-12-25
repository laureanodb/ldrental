// Multas al chofer: a cada multa sin chofer se le asigna el que tenía el auto el día de la infracción
// (historial de choferes del auto). Las pendientes pasan a la cuenta corriente del chofer (línea Multas);
// no se suman al alquiler, así no se cuentan dos veces. Antes de aplicar se hace una copia de seguridad,
// y se puede deshacer: solo se tocan las multas que asignó esta herramienta (marca asignadaPorFecha).
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { esc, money, fdate, iso, today } from '../utils.js';
import { carById, driverName, responsableMulta } from '../calc.js';
import { MULTA_ESTADOS } from '../constants.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { isAdmin } from '../roles.js';
import { copiaDeSeguridadAhora } from './prueba-copia.js';

const estadoTxt = e => (MULTA_ESTADOS.find(x => x[0] === e) || [0, e || ''])[1];
export function propuestaAsignacion() {
  const sin = S.multas.filter(m => !m.choferId && m.carId);
  const det = [], nodet = [];
  sin.forEach(m => { const r = responsableMulta(m); (r ? det : nodet).push({ m, choferId: r ? r.choferId : '' }); });
  return { sin, det, nodet, asignadas: S.multas.filter(m => m.asignadaPorFecha && m.choferId) };
}
export function asignarMultasView() {
  if (!isAdmin()) { toast('Solo un administrador puede hacer esto', 'error'); return; }
  const { sin, det, nodet, asignadas } = propuestaAsignacion();
  const pend = det.filter(x => x.m.estado === 'pendiente' || x.m.estado === 'vencida');
  const porChofer = {};
  pend.forEach(x => { porChofer[x.choferId] = (porChofer[x.choferId] || 0) + (+x.m.monto || 0); });
  const fila = x => { const c = carById(x.m.carId); return '<tr><td>' + fdate(x.m.fecha) + '</td><td>' + esc(c ? c.patente : '') + '</td><td class="num">' + money(x.m.monto) + '</td><td>' + esc(estadoTxt(x.m.estado)) + '</td><td>' + (x.choferId ? esc(driverName(x.choferId)) : '<a class="tap" onclick="multaForm(\'' + x.m.carId + '\',\'' + x.m.id + '\')">asignar a mano</a>') + '</td></tr>'; };
  openModal('<h3>Asignar multas a los choferes</h3>' +
    explicacion('A cada multa sin chofer se le asigna el que tenía el auto el día de la infracción, según el historial del auto. Las que siguen sin pagar aparecen en la <b>cuenta corriente</b> de ese chofer (línea Multas). No se suman al alquiler, así no se cuentan dos veces.') +
    '<div class="card"><div><b>' + sin.length + '</b>' + (sin.length === 1 ? ' multa sin chofer' : ' multas sin chofer') + '</div>' +
    '<div class="small" style="margin-top:4px">' + det.length + (det.length === 1 ? ' se puede asignar' : ' se pueden asignar') + (pend.length ? ' (' + pend.length + ' sin pagar, ' + money(pend.reduce((a, x) => a + (+x.m.monto || 0), 0)) + ')' : '') + ' · ' + nodet.length + (nodet.length === 1 ? ' sin saber quién tenía el auto: queda' : ' sin saber quién tenía el auto: quedan') + ' para asignar a mano</div>' +
    (Object.keys(porChofer).length ? '<div class="small muted" style="margin-top:6px">Pasan a la cuenta de: ' + Object.entries(porChofer).sort((a, b) => b[1] - a[1]).map(([id, t]) => esc(driverName(id)) + ' ' + money(t)).join(' · ') + '</div>' : '') + '</div>' +
    (det.length ? '<div class="row" style="margin:10px 0"><button class="btn grow" onclick="aplicarAsignacionMultas(this)">Hacer copia de seguridad y asignar ' + det.length + (det.length === 1 ? ' multa' : ' multas') + '</button></div>' : '') +
    (asignadas.length ? '<button class="btn sec block" style="margin-bottom:10px" onclick="confirmDel(this,()=>deshacerAsignacionMultas())">Deshacer la asignación automática (' + asignadas.length + ')</button>' : '') +
    (det.length ? '<details' + (det.length <= 10 ? ' open' : '') + '><summary class="small" style="cursor:pointer;padding:6px 0">' + (det.length === 1 ? 'Ver la que se asigna' : 'Ver las ' + det.length + ' que se asignan') + '</summary><div style="overflow-x:auto"><table class="tabla small"><thead><tr><th>Fecha</th><th>Patente</th><th class="num">Monto</th><th>Estado</th><th>Chofer</th></tr></thead><tbody>' + det.map(fila).join('') + '</tbody></table></div></details>' : '') +
    (nodet.length ? '<details><summary class="small" style="cursor:pointer;padding:6px 0">' + (nodet.length === 1 ? 'Ver la que hay que asignar a mano' : 'Ver las ' + nodet.length + ' para asignar a mano') + '</summary><div style="overflow-x:auto"><table class="tabla small"><thead><tr><th>Fecha</th><th>Patente</th><th class="num">Monto</th><th>Estado</th><th></th></tr></thead><tbody>' + nodet.map(fila).join('') + '</tbody></table></div></details>' : '') +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>');
}
export async function aplicarAsignacionMultas(btn) {
  const { det } = propuestaAsignacion();
  if (!det.length) { toast('No hay multas para asignar'); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Haciendo la copia de seguridad…'; }
  const copia = await copiaDeSeguridadAhora();
  if (!copia.ok) { toast('No se asignó nada: no se pudo hacer la copia de seguridad (' + copia.error + ')', 'error'); if (btn) { btn.disabled = false; btn.textContent = 'Reintentar'; } return; }
  if (btn) btn.textContent = 'Asignando…';
  let n = 0;
  for (const x of det) {
    const m = S.multas.find(y => y.id === x.m.id); if (!m || m.choferId) continue;
    if (await save('multas', Object.assign({}, m, { choferId: x.choferId, asignadaPorFecha: iso(today()) }))) n++;
  }
  closeModal();
  toast(n + (n === 1 ? ' multa asignada' : ' multas asignadas') + (copia.practica ? '' : ' (antes se hizo una copia de seguridad)'));
  window.render();
}
export async function deshacerAsignacionMultas() {
  let n = 0;
  for (const m of S.multas.filter(y => y.asignadaPorFecha && y.choferId)) {
    const o = Object.assign({}, m, { choferId: '' }); delete o.asignadaPorFecha;
    if (await save('multas', o)) n++;
  }
  closeModal();
  toast(n + (n === 1 ? ' multa volvió' : ' multas volvieron') + ' a quedar sin chofer');
  window.render();
}
