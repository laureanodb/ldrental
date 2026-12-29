import { telWa } from '../telefono.js';
import { $, esc, money, moneyUSD, fdate } from '../utils.js';
import { S } from '../state.js';
import { openModal } from '../modal.js';
import { plate, driverName, carById, alertaService, driverDebt, textoDeudaChofer, kmUltimaSemana } from '../calc.js';
import { TIPOS_INFRACCION, TIPOS_SINIESTRO, STOCK_CATEGORIAS } from '../constants.js';
import { settings } from '../settings.js';

const FILTROS_INTELIGENTES = [
  { re: /sin service|service vencido|necesitan? service/, label: 'Autos con service vencido', run: () => S.cars.filter(c => !c.vendido && alertaService(c) && alertaService(c).cls === 'bad') },
  { re: /con deuda|deben|deudor/, label: 'Choferes con deuda', run: () => S.drivers.filter(d => !d.prospecto && driverDebt(d.id) > 0) },
  { re: /sin chofer|disponible/, label: 'Autos sin chofer asignado', run: () => S.cars.filter(c => !c.vendido && !c.choferId) },
  { re: /en taller/, label: 'Autos en el taller', run: () => S.cars.filter(c => !c.vendido && c.tipo === 'taller') },
  { re: /sobrekilometraje|exceso de km|mucho km/, label: 'Autos con sobrekilometraje', run: () => S.cars.filter(c => !c.vendido && (kmUltimaSemana(c) || 0) > settings.kmSemanaEsperado) },
];
function filtroInteligente(q) {
  const f = FILTROS_INTELIGENTES.find(x => x.re.test(q));
  if (!f) return null;
  return { label: f.label, items: f.run() };
}
const RECIENTES_KEY = 'flota-search-recientes';
function leerRecientesFiltros() {
  try { return JSON.parse(localStorage.getItem(RECIENTES_KEY)) || []; } catch (e) { return []; }
}
function guardarRecienteFiltro(q, label) {
  let r = leerRecientesFiltros().filter(x => x.label !== label);
  r.unshift({ q, label });
  try { localStorage.setItem(RECIENTES_KEY, JSON.stringify(r.slice(0, 5))); } catch (e) {}
}

export function searchView() {
  const recientes = leerRecientesFiltros();
  const h = '<h3>Buscar</h3><input id="sr_q" type="search" placeholder="Patente, chofer, DNI…" aria-describedby="sr_ej" oninput="doSearch()"><div id="sr_ej" class="small muted" style="margin-top:4px">También: sin service, con deuda, en taller</div>' +
  (recientes.length ? '<div class="row" style="flex-wrap:wrap;gap:6px;margin-top:8px">' + recientes.map((r, i) => '<button class="btn sec sm" onclick="usarFiltroReciente(' + i + ')">' + esc(r.label) + '</button>').join('') + '</div>' : '') +
  '<div id="sr_results" style="margin-top:12px"></div>';
  openModal(h);
  setTimeout(() => { const el = $('#sr_q'); if (el) el.focus(); }, 50);
}
export function usarFiltroReciente(i) {
  const r = leerRecientesFiltros()[i];
  const input = $('#sr_q');
  if (r && input) { input.value = r.q; doSearch(); }
}
export function doSearch() {
  const input = $('#sr_q'), el = $('#sr_results');
  if (!input || !el) return;
  const q = input.value.trim().toLowerCase();
  if (!q) { el.innerHTML = ''; return; }
  const smart = filtroInteligente(q);
  if (smart) {
    guardarRecienteFiltro(q, smart.label);
    const rows = smart.items;
    const esChofer = rows.length && rows[0].nombre !== undefined;
    el.innerHTML = '<div class="sec-t">' + smart.label + ' (' + rows.length + ')</div>' +
      (rows.length ? rows.map(x => esChofer ?
        '<div class="card tap" onclick="driverForm(\'' + x.id + '\')">' + esc(x.nombre) + (driverDebt(x.id) ? ' <span class="small" style="color:var(--bad)">' + esc(textoDeudaChofer(x.id)) + '</span>' : '') + '</div>' :
        '<div class="card tap" onclick="carForm(\'' + x.id + '\')">' + plate(x.patente) + ' <span class="small muted">' + esc([x.marca, x.modelo].filter(Boolean).join(' ')) + '</span></div>'
      ).join('') : '<div class="small muted">Nada coincide con este filtro ahora.</div>');
    return;
  }
  const qDigits = q.replace(/\D/g, '');
  const autos = S.cars.filter(c => [c.patente, c.marca, c.modelo, driverName(c.choferId)].join(' ').toLowerCase().includes(q)).slice(0, 8);
  const choferes = S.drivers.filter(d => [d.nombre, d.dni, d.tel].join(' ').toLowerCase().includes(q) ||
    (qDigits && String(d.tel || '').replace(/\D/g, '').includes(qDigits))).slice(0, 8);
  const cobros = S.payments.filter(p => { const c = carById(p.carId); return c && [c.patente, driverName(p.choferId), p.nota].join(' ').toLowerCase().includes(q); }).slice(0, 8);
  const tipoLabel = k => (TIPOS_INFRACCION.find(x => x[0] === k) || [0, ''])[1];
  const multas = S.multas.filter(m => { const c = carById(m.carId); return [c && c.patente, driverName(m.choferId), m.numeroActa, tipoLabel(m.tipoInfraccion), m.organismo].join(' ').toLowerCase().includes(q); }).slice(0, 8);
  const tipoSinLabel = k => (TIPOS_SINIESTRO.find(x => x[0] === k) || [0, ''])[1];
  const siniestros = S.siniestros.filter(s => { const c = carById(s.carId); return [c && c.patente, driverName(s.choferId), tipoSinLabel(s.tipo), s.lugar, s.descripcion].join(' ').toLowerCase().includes(q); }).slice(0, 8);
  const stockCatLabel = k => (STOCK_CATEGORIAS.find(x => x[0] === k) || [0, ''])[1];
  const repuestos = S.repuestos.filter(r => [r.nombre, stockCatLabel(r.categoria), r.notas].join(' ').toLowerCase().includes(q)).slice(0, 8);
  let h = '';
  if (autos.length) h += '<div class="sec-t">Autos</div>' + autos.map(c => '<div class="card row between"><div class="grow tap" onclick="carForm(\'' + c.id + '\')">' + plate(c.patente) + ' <span class="small muted">' + esc([c.marca, c.modelo].filter(Boolean).join(' ')) + '</span></div>' + (c.choferId ? '<button class="btn sec sm" onclick="closeModal();payForm(\'' + c.id + '\')">Cobrar</button>' : '') + '</div>').join('');
  if (choferes.length) h += '<div class="sec-t">Choferes</div>' + choferes.map(d => '<div class="card row between"><div class="grow tap" onclick="driverForm(\'' + d.id + '\')">' + esc(d.nombre) + '</div>' + (d.tel ? '<a class="btn sec sm" target="_blank" href="https://wa.me/' + telWa(d.tel) + '">WhatsApp</a>' : '') + '</div>').join('');
  if (cobros.length) h += '<div class="sec-t">Cobros</div>' + cobros.map(p => { const c = carById(p.carId); return '<div class="card tap" onclick="carForm(\'' + c.id + '\')">' + (p.tipo === 'cuota' ? moneyUSD(p.monto) : money(p.monto)) + ' <span class="small muted">' + fdate(p.fecha) + ' · ' + esc(c.patente) + '</span></div>'; }).join('');
  if (multas.length) h += '<div class="sec-t">Multas</div>' + multas.map(m => { const c = carById(m.carId); return '<div class="card tap" onclick="multaForm(\'' + m.carId + '\',\'' + m.id + '\')">' + money(m.monto) + ' <span class="small muted">' + fdate(m.fecha) + ' · ' + esc(c ? c.patente : '') + '</span></div>'; }).join('');
  if (siniestros.length) h += '<div class="sec-t">Siniestros</div>' + siniestros.map(s => { const c = carById(s.carId); return '<div class="card tap" onclick="siniestroForm(\'' + s.carId + '\',\'' + s.id + '\')">' + esc(tipoSinLabel(s.tipo)) + ' <span class="small muted">' + fdate(s.fecha) + ' · ' + esc(c ? c.patente : '') + '</span></div>'; }).join('');
  if (repuestos.length) h += '<div class="sec-t">Pañol</div>' + repuestos.map(r => '<div class="card tap" onclick="repuestoForm(\'' + r.id + '\')">' + esc(r.nombre) + ' <span class="small muted">' + (r.stockActual || 0) + ' en stock</span></div>').join('');
  el.innerHTML = h || '<div class="small muted">Sin resultados.</div>';
}
