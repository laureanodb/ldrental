// Poner las deudas en cero ("corte"): para empezar a cargar los cobros desde una fecha sin
// arrastrar lo anterior. No borra nada: en cada contrato guarda la fecha de corte y lo que se
// esperaba cobrar hasta ese día. Desde el corte la deuda arranca en $0 y se suma semana a semana.
// Se deshace sacando el corte (vuelve todo como estaba).
import { S } from '../state.js';
import { esc, iso, today, fdate, money, moneyUSD } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { save } from '../data.js';
import { calc, isContract, driverName, esperadoSinCorte } from '../calc.js';
import { isAdmin } from '../roles.js';

const contratos = () => S.cars.filter(c => !c.vendido && isContract(c) && c.inicio && (c.tipo !== 'financiado' || c.registrarPagosEnApp)).sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
const mon = c => (c.tipo === 'financiado' ? moneyUSD : money);

export function deudasCeroView() {
  if (!isAdmin()) { toast('Solo un administrador puede hacer esto', 'error'); return; }
  const C = contratos();
  const conCorte = C.filter(c => calc(c).corte);
  openModal('<h3>Poner las deudas en cero</h3>' +
    '<div class="small muted" style="margin-bottom:10px">Para empezar a cargar los cobros desde una fecha sin arrastrar lo anterior. <b>No se borra nada</b>: lo esperado hasta esa fecha deja de contarse y la deuda de cada auto arranca en $ 0. Desde ahí se suma cada semana el alquiler (o la cuota) y se restan los cobros que cargues con fecha desde el corte. Se puede deshacer.</div>' +
    '<div class="card small" style="margin-bottom:10px">El corte es <b>hoy, ' + fdate(iso(today())) + '</b>: la deuda queda en $ 0 y cuando empieza la próxima semana de cada contrato se suma un alquiler (o cuota). Los cobros que cargues con fecha de hoy en adelante se descuentan.</div>' +
    (C.length ? '<div style="overflow-x:auto"><table class="small" style="width:100%;border-collapse:collapse"><tr class="muted"><td>Auto</td><td>Chofer</td><td style="text-align:right">Deuda hoy</td><td>Corte</td></tr>' +
      C.map(c => { const r = calc(c); return '<tr style="border-top:1px solid var(--line)"><td><b>' + esc(c.patente) + '</b></td><td>' + esc(driverName(c.choferId) || '—') + '</td><td style="text-align:right">' + mon(c)(r.debt) + '</td><td>' + (r.corte ? 'desde ' + fdate(r.corte.fecha) : '—') + '</td></tr>'; }).join('') + '</table></div>'
      : '<div class="card muted">No hay autos alquilados ni financiados.</div>') +
    (C.length ? '<button class="btn danger block" style="margin-top:12px" onclick="confirmDel(this,()=>aplicarDeudasCero())">Poner en cero las ' + C.length + ' deudas</button>' : '') +
    (conCorte.length ? '<button class="btn sec block" style="margin-top:8px" onclick="confirmDel(this,()=>deshacerDeudasCero())">Deshacer el corte (' + conCorte.length + ' autos)</button>' : '') +
    '<button class="btn sec block" style="margin-top:8px" onclick="closeModal()">Cerrar</button>');
}
export async function aplicarDeudasCero() {
  const fecha = iso(today());
  let n = 0;
  for (const c of contratos()) {
    const corteDeuda = { fecha, inicio: c.inicio, esperado: esperadoSinCorte(c), por: (S.user && S.user.email) || '', hecho: new Date().toISOString() };
    if (await save('cars', Object.assign({}, c, { corteDeuda }))) n++;
  }
  toast(n + ' deudas puestas en cero desde hoy');
  deudasCeroView();
}
export async function deshacerDeudasCero() {
  let n = 0;
  for (const c of contratos().filter(x => x.corteDeuda)) {
    const o = Object.assign({}, c); delete o.corteDeuda;
    if (await save('cars', o)) n++;
  }
  toast('Corte deshecho en ' + n + ' autos: la deuda vuelve a contarse desde el inicio de cada contrato');
  deudasCeroView();
}
