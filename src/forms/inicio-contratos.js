// Revisar desde cuándo se cuenta la deuda de cada contrato (Más → Cobros → Inicio de los contratos).
// La deuda de cada auto se cuenta desde su fecha de inicio: semanas empezadas × alquiler,
// más la deuda inicial, menos lo cobrado desde esa fecha. Si al cargar los autos se dejó la
// fecha del día de la carga, todos arrancan juntos y deben lo mismo: acá se corrige en un solo lugar.
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { esc, fdate, money, moneyUSD, iso, today } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { save } from '../data.js';
import { calc, isContract, driverName } from '../calc.js';
import { canVerFinanzas } from '../roles.js';
import { reanclarTarifas } from '../tramos.js';
import { normalizarNumero } from '../numeros.js';

export function inicioContratosView() {
  if (!canVerFinanzas()) { toast('Tu usuario no tiene acceso a esto', 'error'); return; }
  const C = S.cars.filter(c => !c.vendido && isContract(c)).sort((a, b) => String(a.inicio || '').localeCompare(String(b.inicio || '')) || String(a.patente).localeCompare(String(b.patente)));
  const porFecha = {}; C.forEach(c => { if (c.inicio) porFecha[c.inicio] = (porFecha[c.inicio] || 0) + 1; });
  const repetida = Object.entries(porFecha).sort((a, b) => b[1] - a[1])[0];
  const mon = c => (c.tipo === 'financiado' ? moneyUSD : money);
  openModal('<h3>Inicio de los contratos</h3>' +
    explicacion('La deuda de cada auto se cuenta desde su fecha de inicio: cada semana empezada suma un alquiler, más la deuda inicial, menos lo cobrado desde esa fecha. Corregí acá la fecha real de inicio y, si el chofer ya debía algo antes, la deuda inicial.') +
    (repetida && repetida[1] >= 3 && repetida[1] >= C.length / 2 ? '<div class="card small" style="border-color:var(--warn);margin-bottom:10px"><b>' + repetida[1] + ' de ' + C.length + ' contratos empiezan el ' + fdate(repetida[0]) + '.</b> Si fue el día en que se cargaron los autos y no el inicio real, la deuda de todos está calculada desde ese día.</div>' : '') +
    (C.length ? '<div style="overflow-x:auto"><table class="small" style="width:100%;border-collapse:collapse;min-width:620px"><tr class="muted"><td>Auto</td><td>Chofer</td><td>Inicio</td><td style="text-align:right">Semanas</td><td style="text-align:right">Cobrado</td><td style="text-align:right">Deuda</td><td>Deuda inicial</td></tr>' +
      C.map(c => { const r = calc(c); return '<tr style="border-top:1px solid var(--line)"><td><b>' + esc(c.patente) + '</b></td><td>' + esc(driverName(c.choferId) || '—') + '</td>' +
        '<td><input type="date" class="ic_ini" data-id="' + c.id + '" value="' + esc(c.inicio || '') + '" max="' + iso(today()) + '" style="min-width:130px"></td>' +
        '<td style="text-align:right">' + r.weeks + '</td><td style="text-align:right">' + (c.tipo === 'financiado' && !c.registrarPagosEnApp ? '—' : mon(c)(r.paid)) + '</td><td style="text-align:right;color:' + (r.debt > 0 ? 'var(--bad)' : 'var(--ok)') + '">' + (c.tipo === 'financiado' && !c.registrarPagosEnApp ? '—' : mon(c)(r.debt)) + '</td>' +
        '<td><input class="ic_di" data-id="' + c.id + '" inputmode="numeric" value="' + esc(+c.deudaInicial ? String(c.deudaInicial) : '') + '" placeholder="0" style="width:110px"></td></tr>'; }).join('') + '</table></div>'
      : '<div class="card muted">No hay autos alquilados ni financiados.</div>') +
    '<div class="row" style="margin-top:12px"><button class="btn grow" onclick="guardarInicioContratos()">Guardar cambios</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>');
}
export async function guardarInicioContratos() {
  let n = 0;
  for (const el of document.querySelectorAll('.ic_ini')) {
    const c = S.cars.find(x => x.id === el.dataset.id); if (!c) continue;
    const di = document.querySelector('.ic_di[data-id="' + c.id + '"]');
    const inicio = el.value, deudaInicial = Math.max(0, +normalizarNumero(di ? di.value : '') || 0);
    if (!inicio) { toast('Falta la fecha de inicio de ' + c.patente, 'error'); return; }
    if (inicio > iso(today())) { toast('El inicio de ' + c.patente + ' es una fecha futura', 'error'); return; }
    if (inicio === c.inicio && deudaInicial === (+c.deudaInicial || 0)) continue;
    if (await save('cars', Object.assign({}, c, inicio !== c.inicio ? reanclarTarifas(c, inicio) : {}, { inicio, deudaInicial, deudaInicialNota: deudaInicial ? (c.deudaInicialNota || 'Cargada en Inicio de los contratos') : '' }))) n++;
  }
  toast(n ? n + ' contrato(s) actualizados' : 'No había cambios');
  inicioContratosView();
}
