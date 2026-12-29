import { icono } from '../iconos.js';
import { S, ui } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { esc, money, fdate, iso, today } from '../utils.js';
import { alerts, carById, driverName, estadoMultaCls, badge, responsableMulta, multasSinChoferAsignado, esMultaPendiente, isContract, vs } from '../calc.js';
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
import { avatarChofer } from '../avatar.js';
import { alertRow } from './shared.js';
import { pestanaDeAviso } from '../vencimientos.js';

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
    '<div style="margin:4px 0 8px">' + conExplicacion('<span class="small muted">' + esc(patentesBorradas(L).join(', ')) + '</span>', 'Al borrar un auto ahora se borran también sus multas; estas quedaron de antes.') + '</div>' +
    (canDelete() ? '<button class="btn danger sm" onclick="confirmDel(this,()=>borrarMultasHuerfanas())">Borrar ' + (L.length === 1 ? 'esa multa' : 'esas ' + L.length + ' multas') + '</button>' : '<div class="small muted">Pedile a un administrador que las borre.</div>') + '</div>';
}

const PAGABLE = m => m.estado !== 'pagada';
const PENDIENTE = m => esMultaPendiente(m);
// Filtro por estado. Se arma con los estados guardados (MULTA_ESTADOS) sin cambiar ningún dato: "Pendientes" junta las
// pendientes y las vencidas (las dos se deben), y "A cargo del chofer" son las que tienen un chofer asignado, en cualquier estado.
export const FILTROS_MULTA = [['pendiente', 'Pendientes de pago'], ['vencida', 'Solo las vencidas'], ['pagada', 'Pagadas'], ['chofer', 'A cargo del chofer'], ['apelada', 'En descargo / apeladas']];
export const pasaFiltroMulta = (m, k) => (!k ? true : k === 'pendiente' ? PENDIENTE(m) : k === 'chofer' ? Boolean(m.choferId) : m.estado === k);
// Lo que se debe: pendientes y vencidas. Las pagadas y las que están en descargo no suman.
export function resumenMultas(L) {
  const suma = X => X.reduce((a, m) => a + (+m.monto || 0), 0);
  const P = L.filter(PENDIENTE), D = L.filter(m => m.estado === 'apelada');
  return { adeudado: suma(P), pendientes: P.length, deChofer: suma(P.filter(m => m.choferId)), sinChofer: suma(P.filter(m => !m.choferId)), enDescargo: suma(D), total: suma(L) };
}
// Un grupo por auto, primero el que más debe. Adentro queda el orden elegido.
export function multasPorAuto(L) {
  const M = new Map();
  L.forEach(m => { const k = m.carId || ''; if (!M.has(k)) M.set(k, []); M.get(k).push(m); });
  return [...M].map(([carId, multas]) => Object.assign({ carId, patente: (carById(carId) || {}).patente || 'Auto eliminado', multas }, resumenMultas(multas)))
    .sort((a, b) => b.adeudado - a.adeudado || b.total - a.total || a.patente.localeCompare(b.patente));
}
// Multas asignadas a un chofer, sin pagar, que vencen ante el organismo entre hoy y 7 días.
export function multasPorVencer() {
  const hoy = iso(today()), lim = new Date(today()); lim.setDate(lim.getDate() + 7);
  const hasta = iso(lim);
  return S.multas.filter(m => m.choferId && PENDIENTE(m) && !m.descontada && !m.descontadaDeposito && m.fechaLimitePago && m.fechaLimitePago >= hoy && m.fechaLimitePago <= hasta)
    .map(m => ({ m, d: de('drivers', 'id', m.choferId)[0], c: de('cars', 'choferId', m.choferId).find(x => x.choferId === m.choferId && isContract(x)) || null, dias: Math.round((new Date(m.fechaLimitePago + 'T12:00:00') - new Date(hoy + 'T12:00:00')) / 864e5) }))
    .filter(x => x.d).sort((a, b) => a.m.fechaLimitePago.localeCompare(b.m.fechaLimitePago));
}
// Lo que antes avisaban Inicio y Vencimientos: a quién cobrarle antes del recargo y quién pasó el límite de multas.
function avisosMultas() {
  const cobrar = multasPorVencer().map(({ m, d, c, dias }) => '<div class="hoy-fila">' + avatarChofer(d) + '<div class="hoy-t"><div class="hoy-n">' + esc(d.nombre) + '</div>' +
    '<div class="hoy-s small muted">Multa' + (m.numeroActa ? ' acta ' + esc(m.numeroActa) : '') + ' vence ' + (dias === 0 ? 'hoy' : dias === 1 ? 'mañana' : 'el ' + fdate(m.fechaLimitePago)) + '</div>' +
    '<div class="hoy-d"><span class="badge b-warn">' + money(m.monto) + '</span></div></div>' +
    '<button class="btn sm hoy-cobrar" onclick="cobrarMulta(' + (c ? '\'' + c.id + '\'' : 'null') + ',' + (+m.monto || 0) + ')">Cobrar</button><span class="hoy-mas" aria-hidden="true"></span></div>').join('');
  return (cobrar ? '<div class="card" style="margin-bottom:12px"><b>Cobráselas al chofer antes del recargo</b>' + cobrar + '</div>' : '') +
    alerts().filter(a => a.kind === 'driver' && pestanaDeAviso(a) === 'multas').map(a => alertRow(a)).join('');
}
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
  if (ui.muEstado) L = L.filter(m => pasaFiltroMulta(m, ui.muEstado));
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
// El total de toda la flota, sin importar los filtros.
function seccionResumen() {
  const r = resumenMultas(S.multas);
  return '<div class="kpi ' + (r.adeudado > 0 ? 'bad' : '') + '" style="margin-bottom:12px"><div class="l" style="margin:0 0 6px">Total adeudado</div><div class="n" id="mu_total">' + money(r.adeudado) + '</div>' +
    '<div class="small muted" style="margin-top:6px">' + r.pendientes + (r.pendientes === 1 ? ' multa pendiente' : ' multas pendientes') + (r.pendientes ? ' · con chofer asignado ' + money(r.deChofer) + ' · sin asignar ' + money(r.sinChofer) : '') + '</div>' +
    (r.enDescargo ? '<div class="small muted">Aparte, en descargo ' + money(r.enDescargo) + '</div>' : '') + '</div>';
}
const botonesArriba = extra => '<div class="botones-pie" style="margin-bottom:14px"><button class="btn" onclick="multaForm()">+ Registrar multa</button><button class="btn sec" onclick="consultaMultasView()">Consultar multas' + extra + '</button><button class="btn sec" onclick="importarMultasForm()">Importar CSV</button></div>';
export function viewMultas() {
  if (!S.multas.length) {
    return '<h1>Multas</h1><p class="sub">Todas las infracciones de la flota</p>' + botonesArriba('') +
    '<div class="card empty">Todavía no hay multas registradas.</div>';
  }
  const L = multasFiltradas();
  // Los autos de la flota y los vendidos que tengan multas.
  const conMultas = new Set(S.multas.map(m => m.carId));
  const cars = S.cars.filter(c => !c.vendido || conMultas.has(c.id)).slice().sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  let h = '<h1>Multas</h1><p class="sub">Todas las infracciones de la flota</p>' + seccionResumen() +
    botonesArriba(activas().length && pendientes().length ? ' (' + pendientes().length + ')' : '');
  h += avisosMultas() + avisoHuerfanas();
  const sinChofer = multasSinChoferAsignado();
  const sinPend = sinChofer.filter(esMultaPendiente).length;
  if (sinChofer.length && isAdmin()) h += '<div class="card row between" style="margin-bottom:12px;align-items:center">' + conExplicacion('<span><b>' + sinPend + (sinPend === 1 ? ' pendiente sin chofer asignado' : ' pendientes sin chofer asignado') + '</b> <span class="small muted">de ' + sinChofer.length + (sinChofer.length === 1 ? ' multa' : ' multas') + ' sin chofer (incluye pagadas y otros estados)</span></span>',
    'La app puede asignar las pendientes según quién tenía el auto ese día. El número del menú cuenta todas las pendientes de pago.') + '<button class="btn sec sm" onclick="asignarMultasView()">Asignar</button></div>';
  const nViejas = S.multas.filter(esMultaVieja).length;
  if (nViejas || ui.muVieja) {
    h += '<div class="card vieja row between" style="margin-bottom:12px;align-items:center"><span><b>' + nViejas + (nViejas === 1 ? ' multa sigue pendiente' : ' multas siguen pendientes') + '</b> <span class="small muted">con más de un año desde la infracción</span></span>' +
      '<button class="btn sec sm" onclick="ui.muVieja=!ui.muVieja;render()">' + (ui.muVieja ? 'Ver todas' : 'Ver solo esas') + '</button></div>';
  }
  h += '<div class="bar"><input type="search" placeholder="Patente, acta o chofer" value="' + esc(ui.muQ || '') + '" oninput="ui.muQ=this.value;ui.multasLimite=50;renderList()"><button class="btn sec exp" onclick="exportarListaForm(\'multas\')" title="Bajar este listado en Excel o CSV" aria-label="Exportar">' + icono('bajar') + '<span class="t">Exportar</span></button></div>';
  h += '<div class="filtros" style="margin:10px 0"><label class="f"><span>Auto</span><select onchange="ui.muAuto=this.value;render()"><option value="">Todos los autos</option>' + cars.map(c => '<option value="' + c.id + '"' + (ui.muAuto === c.id ? ' selected' : '') + '>' + esc(c.patente) + '</option>').join('') + '</select></label>' +
  '<label class="f"><span>Estado</span><select onchange="ui.muEstado=this.value;render()"><option value="">Todos</option>' + FILTROS_MULTA.map(x => '<option value="' + x[0] + '"' + (ui.muEstado === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div>';
  h += '<label class="f" style="margin-bottom:10px"><span>Ordenar por</span><select onchange="ui.muOrden=this.value;render()"><option value="fecha"' + (ui.muOrden === 'fecha' ? ' selected' : '') + '>Fecha (más reciente primero)</option><option value="monto"' + (ui.muOrden === 'monto' ? ' selected' : '') + '>Monto (mayor primero)</option></select></label>';
  if (!modoConsultaActivo() && L.some(PAGABLE)) {
    h += '<div class="card selbar"><label class="chk" style="margin:0;border:0"><input type="checkbox" id="mu_todas" onchange="elegirTodasMultas(this.checked)"><span>Elegir todas las sin pagar</span></label><span id="mu_n" class="small muted grow" style="flex:1 0 auto">Ninguna elegida</span>' +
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
  // Se muestran autos enteros hasta llegar al límite, para que cada subtotal tenga todas sus multas abajo.
  const grupos = []; let vistas = 0;
  for (const g of multasPorAuto(L)) { if (vistas >= limite) break; grupos.push(g); vistas += g.multas.length; }
  const restantes = L.length - vistas;
  const conCasilla = !modoConsultaActivo();
  const tarjeta = m => {
    const c = carById(m.carId);
    const limitePago = PENDIENTE(m) ? vs(m.fechaLimitePago) : null;
    const vieja = esMultaVieja(m);
    const casilla = conCasilla && PAGABLE(m) ? '<input type="checkbox" class="mu-sel" data-id="' + m.id + '" style="width:20px;height:20px;min-height:0;margin-right:8px;vertical-align:-4px" onclick="event.stopPropagation()" onchange="contarMultasSel()">' : '';
    return '<div class="card tap' + (vieja ? ' vieja' : '') + '" onclick="multaForm(\'' + m.carId + '\',\'' + m.id + '\')"><div class="row between"><div>' + casilla + money(m.monto) + (m.recargo ? ' <span class="small" style="color:var(--bad)">+' + money(m.recargo) + ' recargo</span>' : '') + ' <span class="small muted">' + fdate(m.fecha) + '</span></div><div>' + (vieja ? badge('bad', 'Más de un año') + ' ' : '') + badge(estadoMultaCls(m.estado), estLabel(m.estado)) + '</div></div>' +
    '<div class="small" style="margin-top:4px"><b>' + esc(c ? c.patente : 'Auto eliminado') + '</b>' + (m.tipoInfraccion ? ' · ' + esc(tipoLabel(m.tipoInfraccion)) : '') + (m.numeroActa ? ' <span class="muted">· Acta ' + esc(m.numeroActa) + '</span>' : '') + (linkActaValido(m.linkActa) ? ' <a class="tap" style="text-decoration:underline" href="' + esc(m.linkActa) + '" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">Ver acta</a>' : '') + (m.puntos ? ' <span class="muted">· ' + m.puntos + ' pts</span>' : '') + '</div>' +
    '<div class="small muted" style="margin-top:2px">Responsable: ' + esc(textoResponsable(m)) + (limitePago ? ' · Pago: ' + esc(limitePago.t.charAt(0).toLowerCase() + limitePago.t.slice(1)) : '') + '</div></div>';
  };
  return grupos.map(g => '<details class="grupo" open data-auto="' + esc(g.carId) + '"><summary><span class="row between"><span><b>' + esc(g.patente) + '</b> <span class="small muted">' + g.multas.length + (g.multas.length === 1 ? ' multa' : ' multas') + '</span></span>' +
    '<span class="mu-subtotal"' + (g.adeudado > 0 ? ' style="color:var(--debt)"' : '') + '>' + (g.adeudado > 0 ? 'Debe <b>' + money(g.adeudado) + '</b>' : '<span class="small muted">Nada pendiente · total ' + money(g.total) + '</span>') + '</span></span></summary><div class="grupo-c">' + g.multas.map(tarjeta).join('') + '</div></details>').join('') + (restantes > 0 ? '<button class="btn sec block" style="margin-top:8px" onclick="ui.multasLimite=' + (vistas + 50) + ';renderList()">Cargar más (quedan ' + restantes + ')</button>' : '');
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
    '<div style="margin-bottom:10px">' + conExplicacion('<span>Total: ' + money(total) + '</span>', 'Quedan en estado "Pagada" con la fecha de pago que pongas. No cambia la deuda de ningún chofer.') + '</div>' +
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
