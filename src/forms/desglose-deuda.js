// Lo que debe un chofer, por tipo, con el atraso de lo más viejo sin pagar de cada uno.
import { esc, money, moneyUSD, num1 } from '../utils.js';
import { conExplicacion } from '../explicacion.js';
import { deudaPorTipo, TIPOS_DEUDA, claseAtraso, badge, isContract } from '../calc.js';
import { openModal } from '../modal.js';
import { de } from '../memo.js';
import { canVerFinanzas } from '../roles.js';
import { linkRecordatorio } from '../recordatorio-wa.js';

export function desgloseDeudaView(driverId) {
  const d = de('drivers', 'id', driverId)[0]; if (!d) return;
  const t = deudaPorTipo(driverId);
  const c = de('cars', 'choferId', driverId).find(x => x.choferId === driverId && isContract(x));
  const fila = (l, monto, w, usd) => '<div class="row between" style="padding:10px 0;border-top:1px solid var(--line)"><span>' + l + '</span><span class="row" style="gap:8px">' +
    (w >= 1 ? badge(claseAtraso(w), num1(w) + ' sem. de atraso') : '<span class="small muted">al día</span>') + '<b style="min-width:110px;text-align:right">' + (usd ? moneyUSD(monto) : money(monto)) + '</b></span></div>';
  const filas = TIPOS_DEUDA.filter(([k]) => t[k] > 0).map(([k, l]) => fila(l, t[k], t.atraso[k])).join('') + (t.cuotas > 0 ? fila('Cuotas (dólares)', t.cuotas, t.atraso.cuotas, true) : '');
  const wa = linkRecordatorio(d, c);
  openModal('<h3>Lo que debe ' + esc(d.nombre) + '</h3>' +
    '<div class="card"><div class="row between"><span class="muted">Total en pesos</span><b style="font-size:20px;color:' + (t.ars > 0 ? 'var(--debt)' : 'inherit') + '">' + money(t.ars) + '</b></div>' + (filas || '<div class="small muted" style="padding-top:8px">No debe nada.</div>') + '</div>' +
    conExplicacion('<span class="small muted">Cómo se cuenta el atraso</span>', 'El atraso cuenta desde la deuda más vieja sin pagar de cada tipo. Multas: desde que se le asignaron (o desde su vencimiento). Adelantos y otras deudas: desde la fecha para devolver, si se cargó.') +
    '<div class="row" style="flex-wrap:wrap">' + (c ? '<button class="btn grow" onclick="payForm(\'' + c.id + '\')">Cobrar</button>' : '') +
    (wa ? '<a class="btn sec grow" target="_blank" rel="noopener" href="' + wa + '">WhatsApp</a>' : '') +
    (canVerFinanzas() ? '<button class="btn sec grow" onclick="cuentaCorrienteView(\'' + d.id + '\')">Cuenta corriente</button>' : '') +
    '<button class="btn sec" onclick="closeModal()">Cerrar</button></div>');
}
