import { S, ui } from '../state.js';
import { esc, money, fdate, iso, today } from '../utils.js';
import { carById, driverName, estadoMultaCls, badge, responsableMulta, multasSinChoferAsignado, esMultaPendiente } from '../calc.js';
import { MULTA_ESTADOS, TIPOS_INFRACCION } from '../constants.js';
import { de } from '../memo.js';
import { save } from '../data.js';
import { openModal, closeModal, toast } from '../modal.js';
import { render } from '../nav.js';
import { modoConsultaActivo } from '../consulta.js';
import { registrarExportable } from '../exportar.js';
import { linkActaValido } from '../../supabase/functions/_shared/multas-csv.js';
import { PAGO_MULTA } from '../../supabase/functions/_shared/rentabilidad.js';
import { pendientes, activas } from '../forms/consulta-multas.js';
import { settings } from '../settings.js';
import { canDelete, isAdmin } from '../roles.js';

// Multas cuyo auto ya no existe (se borró el auto antes de que se borraran sus multas solas).
export function multasHuerfanas() {
  if (!S.cars.length) return [];
  const ids = new Set(S.cars.map(c => c.id));
  return S.multas.filter(m => m.carId && !ids.has(m.carId));
}
// Patentes de los autos borrados, según la papelera (si todavía están ahí).
function patentesBorradas(L) {
  const P = {};
  (settings.papelera || []).filter(x => x.col === 'cars' && x.obj).forEach(x => { P[x.obj.id] = x.obj.patente; });
  return [...new Set(L.map(m => P[m.carId] || 'auto ya borrado'))];
}
function avisoHuerfanas() {
  const L = multasHuerfanas(); if (!L.length) return '';
  return '<div class="card" style="border-color:var(--warn);margin-bottom:12px"><b>' + L.length + (L.length === 1 ? ' multa es' : ' multas son') + ' de autos que ya borraste</b>' +
    '<div class="small muted" style="margin:4px 0 8px">' + esc(patentesBorradas(L).join(', ')) + '. Al borrar un auto ahora se borran también sus multas; estas quedaron de antes.</div>' +
    (canDelete() ? '<button class="btn danger sm" onclick="confirmDel(this,()=>borrarMultasHuerfanas())">Borrar ' + (L.length === 1 ? 'esa multa' : 'esas ' + L.length + ' multas') + '</button>' : '<div class="small muted">Pedile a un administrador que las borre.</div>') + '</div>';
}

const PAGABLE = m => m.estado !== 'pagada';
const PENDIENTE = m => m.estado === 'pendiente' || m.estado === 'vencida';
// Multa vieja: sigue pendiente y la infracción es de hace más de un año.
export function esMultaVieja(m) {
  if (!PENDIENTE(m) || !m.fecha) return false;
  const d = today(); d.setFullYear(d.getFullYear() - 1);
  return m.fecha < iso(d);
}
const tipoLabel = t => t ? (TIPOS_INFRACCION.find(x => x[0] === t) || [0, t])[1] : '';
// Quién se hace cargo: el chofer asignado, o el que tenía el auto ese día (sugerido), o la empresa.
export function textoResponsable(m) {
  const r = responsableMulta(m);
  if (!r) return 'Sin asignar (empresa)';
  return driverName(r.choferId) + (r.porFecha ? ' (tenía el auto ese día, sin asignar)' : '');
}
const sinEspacios = x => String(x || '').toLowerCase().replace(/[\s.-]/g, '');
export function multasFiltradas() {
  let L = S.multas.slice();
  if (ui.muAuto) L = L.filter(m => m.carId === ui.muAuto);
  if (ui.muEstado) L = L.filter(m => m.estado === ui.muEstado);
  if (ui.muVieja) L = L.filter(esMultaVieja);
  const q = String(ui.muQ || '').trim().toLowerCase();
  if (q) {
    const qn = sinEspacios(q);
    L = L.filter(m => {
      const c = carById(m.carId); const r = responsableMulta(m);
      return (qn && (sinEspacios(c && c.patente).includes(qn) || sinEspacios(m.numeroActa).includes(qn))) ||
        [r ? driverName(r.choferId) : '', tipoLabel(m.tipoInfraccion), m.organismo].join(' ').toLowerCase().includes(q);
    });
  }
  L.sort((a, b) => ui.muOrden === 'monto' ? (+b.monto || 0) - (+a.monto || 0) : String(b.fecha || '').localeCompare(String(a.fecha || '')));
  return L;
}
function seccionResumen(L) {
  const total = L.reduce((a, m) => a + (+m.monto || 0), 0);
  const pend = L.filter(PENDIENTE).length;
  return '<div class="grid" style="margin-bottom:14px">' +
    '<div class="kpi ' + (pend ? 'warn' : '') + '"><div class="n">' + pend + '</div><div class="l">Pendientes</div></div>' +
    '<div class="kpi"><div class="n">' + money(total) + '</div><div class="l">Total de lo que se ve</div></div>' +
  '</div>';
}
const botonesArriba = extra => '<div class="row" style="margin-bottom:14px;flex-wrap:wrap"><button class="btn grow" onclick="multaForm()">+ Registrar multa</button><button class="btn sec" onclick="consultaMultasView()">Consultar multas' + extra + '</button><button class="btn sec" onclick="importarMultasForm()">Importar CSV</button></div>';
export function viewMultas() {
  if (!S.multas.length) {
    return '<h1>Multas</h1><p class="sub">Todas las infracciones de la flota</p>' + botonesArriba('') +
    '<div class="card empty">Todavía no hay multas registradas.</div>';
  }
  const L = multasFiltradas();
  const cars = S.cars.filter(c => !c.vendido).slice().sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  let h = '<h1>Multas</h1><p class="sub">Todas las infracciones de la flota</p>' +
    botonesArriba(activas().length && pendientes().length ? ' (' + pendientes().length + (pendientes().length === 1 ? ' consulta' : ' consultas') + ')' : '');
  h += avisoHuerfanas();
  const sinChofer = multasSinChoferAsignado();
  const sinPend = sinChofer.filter(esMultaPendiente).length;
  if (sinChofer.length && isAdmin()) h += '<div class="card row between" style="margin-bottom:12px;align-items:center"><span><b>' + sinPend + (sinPend === 1 ? ' pendiente sin chofer asignado' : ' pendientes sin chofer asignado') + '</b> <span class="small muted">de ' + sinChofer.length + (sinChofer.length === 1 ? ' multa' : ' multas') + ' sin chofer (incluye pagadas y otros estados). La app puede asignar las pendientes según quién tenía el auto ese día. El número del menú cuenta todas las pendientes de pago.</span></span><button class="btn sec sm" onclick="asignarMultasView()">Asignar</button></div>';
  const nViejas = S.multas.filter(esMultaVieja).length;
  if (nViejas || ui.muVieja) {
    h += '<div class="card vieja row between" style="margin-bottom:12px;align-items:center"><span><b>' + nViejas + (nViejas === 1 ? ' multa sigue pendiente' : ' multas siguen pendientes') + '</b> <span class="small muted">con más de un año desde la infracción</span></span>' +
      '<button class="btn sec sm" onclick="ui.muVieja=!ui.muVieja;render()">' + (ui.muVieja ? 'Ver todas' : 'Ver solo esas') + '</button></div>';
  }
  h += seccionResumen(L);
  h += '<div class="bar"><input type="search" placeholder="Buscar patente, N° de acta o chofer" value="' + esc(ui.muQ || '') + '" oninput="ui.muQ=this.value;ui.multasLimite=50;renderList()"><button class="btn sec exp" onclick="exportarListaForm(\'multas\')" title="Bajar este listado en Excel o CSV" aria-label="Exportar">⤓<span class="t"> Exportar</span></button></div>';
  h += '<div class="two" style="margin:10px 0"><label class="f"><span>Auto</span><select onchange="ui.muAuto=this.value;render()"><option value="">Todos los autos</option>' + cars.map(c => '<option value="' + c.id + '"' + (ui.muAuto === c.id ? ' selected' : '') + '>' + esc(c.patente) + '</option>').join('') + '</select></label>' +
  '<label class="f"><span>Estado</span><select onchange="ui.muEstado=this.value;render()"><option value="">Todos</option>' + MULTA_ESTADOS.map(x => '<option value="' + x[0] + '"' + (ui.muEstado === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div>';
  h += '<label class="f" style="margin-bottom:10px"><span>Ordenar por</span><select onchange="ui.muOrden=this.value;render()"><option value="fecha"' + (ui.muOrden === 'fecha' ? ' selected' : '') + '>Fecha (más reciente primero)</option><option value="monto"' + (ui.muOrden === 'monto' ? ' selected' : '') + '>Monto (mayor primero)</option></select></label>';
  if (!modoConsultaActivo() && L.some(PAGABLE)) {
    h += '<div class="card selbar"><label class="chk" style="margin:0;border:0"><input type="checkbox" id="mu_todas" onchange="elegirTodasMultas(this.checked)"><span>Elegir todas las sin pagar</span></label><span id="mu_n" class="small muted grow">Ninguna elegida</span>' +
      '<button class="btn sm" onclick="pagarMultasForm()">Marcar como pagadas</button></div>';
  }
  h += '<div id="list"></div>';
  return h;
}
export function listMultas() {
  const L = multasFiltradas();
  if (!L.length) return '<div class="card empty">Ninguna multa coincide con la búsqueda o el filtro.</div>';
  const estLabel = e => (MULTA_ESTADOS.find(x => x[0] === e) || [0, e])[1];
  const limite = ui.multasLimite || 50;
  const visibles = L.slice(0, limite), restantes = L.length - visibles.length;
  const conCasilla = !modoConsultaActivo();
  return visibles.map(m => {
    const c = carById(m.carId);
    const vieja = esMultaVieja(m);
    const casilla = conCasilla && PAGABLE(m) ? '<input type="checkbox" class="mu-sel" data-id="' + m.id + '" style="width:20px;height:20px;min-height:0;margin-right:8px;vertical-align:-4px" onclick="event.stopPropagation()" onchange="contarMultasSel()">' : '';
    return '<div class="card tap' + (vieja ? ' vieja' : '') + '" onclick="multaForm(\'' + m.carId + '\',\'' + m.id + '\')"><div class="row between"><div>' + casilla + money(m.monto) + (m.recargo ? ' <span class="small" style="color:var(--bad)">+' + money(m.recargo) + ' recargo</span>' : '') + ' <span class="small muted">' + fdate(m.fecha) + '</span></div><div>' + (vieja ? badge('bad', 'Más de un año') + ' ' : '') + badge(estadoMultaCls(m.estado), estLabel(m.estado)) + '</div></div>' +
    '<div class="small" style="margin-top:4px"><b>' + esc(c ? c.patente : 'Auto eliminado') + '</b>' + (m.tipoInfraccion ? ' · ' + esc(tipoLabel(m.tipoInfraccion)) : '') + (m.numeroActa ? ' <span class="muted">· Acta ' + esc(m.numeroActa) + '</span>' : '') + (linkActaValido(m.linkActa) ? ' <a class="tap" style="text-decoration:underline" href="' + esc(m.linkActa) + '" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">Ver acta</a>' : '') + (m.puntos ? ' <span class="muted">· ' + m.puntos + ' pts</span>' : '') + '</div>' +
    '<div class="small muted" style="margin-top:2px">Responsable: ' + esc(textoResponsable(m)) + '</div></div>';
  }).join('') + (restantes > 0 ? '<button class="btn sec block" style="margin-top:8px" onclick="ui.multasLimite=(ui.multasLimite||50)+50;renderList()">Cargar más (quedan ' + restantes + ')</button>' : '');
}

// ---------- Marcar como pagadas en bloque ----------
const multasElegidas = () => [...document.querySelectorAll('.mu-sel:checked')].map(x => de('multas', 'id', x.dataset.id)[0]).filter(Boolean);
export function contarMultasSel() {
  const n = multasElegidas().length, el = document.getElementById('mu_n');
  if (el) el.textContent = n ? n + (n === 1 ? ' elegida' : ' elegidas') : 'Ninguna elegida';
}
export function elegirTodasMultas(on) { document.querySelectorAll('.mu-sel').forEach(x => { x.checked = on; }); contarMultasSel(); }
let aPagar = [];
// Igual que en el formulario de la multa: si se paga después de la fecha límite, se suma el recargo configurado.
export function recargoMulta(m, fechaPago) {
  return fechaPago && m.fechaLimitePago && fechaPago > m.fechaLimitePago ? Math.round((+m.monto || 0) * settings.multaRecargoPct / 100) : 0;
}
export function pagarMultasForm() {
  aPagar = multasElegidas().filter(PAGABLE);
  if (!aPagar.length) { toast('Tildá las multas que ya se pagaron', 'error'); return; }
  const total = aPagar.reduce((a, m) => a + (+m.monto || 0), 0);
  openModal('<h3>Marcar ' + aPagar.length + (aPagar.length === 1 ? ' multa' : ' multas') + ' como pagada' + (aPagar.length === 1 ? '' : 's') + '</h3>' +
    '<div class="small muted" style="margin-bottom:10px">Total: ' + money(total) + '. Quedan en estado "Pagada" con la fecha de pago que pongas. No cambia la deuda de ningún chofer.</div>' +
    '<label class="f"><span>Fecha de pago</span><input id="mp_fecha" type="date" value="' + iso(today()) + '" onchange="infoRecargoMultas()"></label>' +
    '<label class="f"><span>Las pagó <small>opcional: si las pagaste vos, cuentan como gasto del auto</small></span><select id="mp_pagadaPor">' + PAGO_MULTA.map(x => '<option value="' + x[0] + '">' + x[1] + '</option>').join('') + '</select></label>' +
    '<label class="chk"><input type="checkbox" id="mp_recargo" checked onchange="infoRecargoMultas()"><span>Sumar el recargo (' + settings.multaRecargoPct + '%) a las que se pagaron después de la fecha límite</span></label>' +
    '<div id="mp_info" class="small muted" style="margin:6px 0 12px"></div>' +
    '<div class="row"><button class="btn grow" onclick="pagarMultasEnBloque()">Marcar como pagadas</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>');
  infoRecargoMultas();
}
export function infoRecargoMultas() {
  const el = document.getElementById('mp_info'); if (!el) return;
  const f = (document.getElementById('mp_fecha') || {}).value;
  const con = (document.getElementById('mp_recargo') || {}).checked;
  const n = aPagar.filter(m => recargoMulta(m, f) > 0).length;
  el.textContent = !n ? 'Ninguna se pagó después de su fecha límite.' : con ? n + (n === 1 ? ' se pagó después de la fecha límite: se le suma el recargo.' : ' se pagaron después de la fecha límite: se les suma el recargo.') : n + (n === 1 ? ' se pagó después de la fecha límite, pero no se le suma recargo.' : ' se pagaron después de la fecha límite, pero no se les suma recargo.');
}
export async function pagarMultasEnBloque() {
  const fechaPago = (document.getElementById('mp_fecha') || {}).value;
  if (!fechaPago) { toast('Poné la fecha de pago', 'error'); return; }
  const conRecargo = (document.getElementById('mp_recargo') || {}).checked;
  const pagadaPor = (document.getElementById('mp_pagadaPor') || {}).value || '';
  let ok = 0;
  for (const m of aPagar) {
    const actual = de('multas', 'id', m.id)[0]; if (!actual || actual.estado === 'pagada') continue;
    const recargo = conRecargo ? recargoMulta(actual, fechaPago) : 0;
    if (await save('multas', Object.assign({}, actual, { estado: 'pagada', fechaPago, recargo }, pagadaPor ? { pagadaPor } : {}))) ok++;
  }
  aPagar = [];
  closeModal();
  render();
  toast(ok + (ok === 1 ? ' multa marcada como pagada' : ' multas marcadas como pagadas'));
}

registrarExportable('multas', () => ({
  titulo: 'multas', nombre: 'multas',
  columnas: ['Fecha', 'Patente', 'N° de acta', 'Link al acta', 'Tipo de infracción', 'Organismo', 'Monto', 'Recargo', 'Estado', 'Fecha límite de pago', 'Fecha de pago', 'Responsable', 'Puntos', 'Más de un año pendiente', 'Notas'],
  filas: multasFiltradas().map(m => { const c = carById(m.carId); return [m.fecha || '', c ? c.patente : 'Auto eliminado', m.numeroActa || '', m.linkActa || '', tipoLabel(m.tipoInfraccion), m.organismo || '', +m.monto || 0, +m.recargo || 0,
    (MULTA_ESTADOS.find(x => x[0] === m.estado) || [0, m.estado || ''])[1], m.fechaLimitePago || '', m.fechaPago || '', textoResponsable(m), +m.puntos || 0, esMultaVieja(m) ? 'Sí' : 'No', m.notas || '']; }),
}));
