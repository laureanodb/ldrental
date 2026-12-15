import { S, ui } from '../state.js';
import { esc, money, moneyUSD } from '../utils.js';
import { isContract, calc, vs, driverName, plate, tipoBadge, badge, peorItemMantenimiento, estadoGeneralAuto } from '../calc.js';
import { VENC, MOTIVOS_REEMPLAZO, TIPOS, CUMPLIMIENTO_NORMATIVO_ITEMS } from '../constants.js';
import { de } from '../memo.js';
import { registrarExportable } from '../exportar.js';

// Chips de estado del listado de autos. 'deuda' y 'sinChofer' no son tipos, pero son los filtros que más se usan.
const ESTADOS_AUTO = [['', 'Todos'], ['alquiler', 'Alquilado'], ['financiado', 'Financiado'], ['disponible', 'Disponible'], ['taller', 'En taller'], ['deuda', 'Con deuda'], ['preparacion', 'En preparación'], ['reservado', 'Reservado']];
function pasaEstado(c, f) {
  if (!f) return true;
  if (TIPOS[f]) return c.tipo === f;
  if (f === 'deuda') return isContract(c) && calc(c).debt > 0;
  if (f === 'preparacion') return Boolean(c.enPreparacion);
  if (f === 'reservado') return Boolean(c.reservado);
  return true;
}
export function chipsFiltro(opciones, actual, onclick, contar) {
  return '<div class="chips">' + opciones.map(([k, l]) => {
    const n = contar(k);
    if (k && !n && actual !== k) return '';
    return '<button class="chip' + (actual === k ? ' on' : '') + '" onclick="' + onclick.replace('%', k) + '">' + esc(l) + ' <span class="n">' + n + '</span></button>';
  }).join('') + '</div>';
}
export function viewAutos() {
  const nVendidos = S.cars.filter(c => c.vendido).length;
  const base = S.cars.filter(c => ui.showVendidos || !c.vendido);
  return '<h1>Autos</h1><p class="sub">' + S.cars.filter(c => !c.vendido).length + ' en total' + (nVendidos ? ' · <span class="tap" style="text-decoration:underline" onclick="ui.showVendidos=!ui.showVendidos;render()">' + (ui.showVendidos ? 'ocultar' : 'ver') + ' ' + nVendidos + ' vendidos</span>' : '') + ' · <span class="tap" style="text-decoration:underline" onclick="mapaFlotaView()">ver mapa</span></p>' +
  (() => { const n = S.cars.filter(c => !c.vendido && !c.llaveDuplicada).length; return n || ui.filtroSinLlave ? '<div class="small" style="margin:-4px 0 10px"><span class="tap" style="text-decoration:underline" onclick="ui.filtroSinLlave=!ui.filtroSinLlave;ui.autosLimite=30;render()">' + (ui.filtroSinLlave ? 'Ver todos los autos' : n === 1 ? 'Ver el auto sin segunda llave' : 'Ver los ' + n + ' autos sin segunda llave') + '</span></div>' : ''; })() +
  chipsFiltro(ESTADOS_AUTO, ui.filtroAutoTipo || '', "ui.filtroAutoTipo='%';ui.autosLimite=30;render()", k => base.filter(c => pasaEstado(c, k)).length) +
  '<div class="bar"><input type="search" placeholder="Buscar patente, marca o chofer" value="' + esc(ui.qCars) + '" oninput="ui.qCars=this.value;ui.autosLimite=30;renderList()"><button class="btn sec exp" onclick="exportarListaForm(\'autos\')" title="Bajar este listado en Excel o CSV" aria-label="Exportar">⤓<span class="t"> Exportar</span></button><button class="btn" onclick="altaRapidaAutoForm()">Agregar</button></div>' +
  '<label class="f" style="margin-bottom:10px"><span>Ordenar por</span><select onchange="ui.ordenAutos=this.value;renderList()">' +
  '<option value="patente"' + (ui.ordenAutos === 'patente' ? ' selected' : '') + '>Patente (A-Z)</option>' +
  '<option value="deuda"' + (ui.ordenAutos === 'deuda' ? ' selected' : '') + '>Deuda (mayor primero)</option>' +
  '<option value="monto"' + (ui.ordenAutos === 'monto' ? ' selected' : '') + '>Monto semanal (mayor primero)</option></select></label>' +
  '<div id="list"></div>';
}
const valorSem = c => isContract(c) ? +c.monto || 0 : +c.valorSemanal || 0;
export function autosFiltrados() {
  const q = ui.qCars.trim().toLowerCase();
  const qPatente = q.replace(/[\s-]/g, '');
  return S.cars.filter(c => (ui.showVendidos || !c.vendido) && pasaEstado(c, ui.filtroAutoTipo) && (!ui.filtroSinLlave || (!c.vendido && !c.llaveDuplicada)) &&
    (!q || [c.patente, c.marca, c.modelo, driverName(c.choferId), (c.tags || []).join(' ')].join(' ').toLowerCase().includes(q) ||
    (qPatente && String(c.patente || '').toLowerCase().replace(/[\s-]/g, '').includes(qPatente))))
    .sort((a, b) => (Boolean(b.favorito) - Boolean(a.favorito)) || (ui.ordenAutos === 'deuda' ? calc(b).debt - calc(a).debt : ui.ordenAutos === 'monto' ? valorSem(b) - valorSem(a) : String(a.patente).localeCompare(String(b.patente))));
}
// Qué falta del cumplimiento normativo. Lo que se puede saber por las fechas (VTV, seguro, habilitación, cédula vigentes) cuenta aunque no esté tildado.
const CAMPO_FECHA_CN = { vtv: 'vtv', seguro: 'seguro', habilitacion: 'habilitacion', cedula: 'cedula' };
export function faltantesCumplimiento(c) {
  return CUMPLIMIENTO_NORMATIVO_ITEMS.filter(([k]) => {
    if (c.cumplimientoNormativo && c.cumplimientoNormativo[k]) return false;
    const f = CAMPO_FECHA_CN[k] && c[CAMPO_FECHA_CN[k]];
    const v = f ? vs(f) : null;
    return !(v && !v.dudosa && v.d >= 0);
  }).map(x => x[1]);
}
export function listAutos() {
  const L = autosFiltrados();
  if (!L.length) return '<div class="card empty">' + (S.cars.length ? 'Ningún auto coincide con la búsqueda o el filtro.' : '<b>Todavía no cargaste autos</b>Tocá "Agregar" para empezar.') + '</div>';
  const limite = ui.autosLimite || 30;
  const visibles = L.slice(0, limite);
  const restantes = L.length - visibles.length;
  return visibles.map(c => {
    const i = calc(c); const al = [...VENC.map(v => vs(c[v[0]])), null].filter(Boolean).sort((a, b) => a.d - b.d)[0];
    const mon = c.tipo === 'financiado' ? moneyUSD : money;
    let b = '';
    if (c.vendido) b += badge('mute', 'Vendido');
    else if (isContract(c) && i.debt > 0) b += badge('bad', 'Debe ' + mon(i.debt));
    else if (isContract(c)) b += badge('ok', 'Al día');
    if (!c.vendido && c.enPreparacion) b += ' ' + badge('warn', 'En preparación');
    if (!c.vendido && c.reservado) b += ' ' + badge('info', 'Reservado' + (c.reservadoPara ? ': ' + c.reservadoPara : ''));
    if (!c.vendido && al && al.d <= 30) b += ' ' + badge(al.cls, 'Doc: ' + al.t.replace('Vence ', 'vence '));
    const serv = !c.vendido && peorItemMantenimiento(c);
    if (serv) b += ' ' + badge(serv.cls, serv.t);
    if (!c.vendido && !c.llaveDuplicada) b += ' ' + badge('warn', 'Sin 2ª llave');
    if (c.aReemplazar) b += ' ' + badge('warn', 'A reemplazar: ' + (MOTIVOS_REEMPLAZO.find(x => x[0] === c.motivoReemplazo) || [0, 'motivo'])[1]);
    if (!c.vendido && de('siniestros', 'carId', c.id).some(s => s.carId === c.id && s.estado !== 'cerrado')) b += ' ' + badge('bad', 'Siniestro abierto');
    if (c.files && c.files.length) b += ' ' + badge('mute', c.files.length + (c.files.length === 1 ? ' archivo' : ' archivos'));
    if (!c.vendido) {
      const falta = faltantesCumplimiento(c);
      if (falta.length) b += ' <span class="badge b-soft" style="cursor:help" title="' + esc('Falta: ' + falta.join(', ')) + '">Cumplimiento ' + (CUMPLIMIENTO_NORMATIVO_ITEMS.length - falta.length) + '/' + CUMPLIMIENTO_NORMATIVO_ITEMS.length + '</span>';
    }
    (c.tags || []).forEach(tg => b += ' ' + badge('mute', tg));
    const estGen = !c.vendido ? estadoGeneralAuto(c) : null;
    const dotColor = { ok: 'var(--ok)', soft: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)' }[estGen];
    return '<div class="card tap" onclick="carForm(\'' + c.id + '\')"><div class="row between"><div>' + (dotColor ? '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + dotColor + ';margin-right:6px" title="Estado general"></span>' : '') + '<span class="tap" style="margin-right:4px" onclick="event.stopPropagation();toggleFavoritoAuto(\'' + c.id + '\')">' + (c.favorito ? '★' : '☆') + '</span>' + plate(c.patente) + '</div>' + tipoBadge(c.tipo) + '</div>' +
    '<div class="small muted" style="margin-top:6px">' + esc([c.marca, c.modelo, c.cilindrada && !String(c.modelo || '').includes(c.cilindrada) ? c.cilindrada : '', c.anio].filter(Boolean).join(' ')) + '</div>' +
    '<div class="row between" style="margin-top:4px"><div>' + (c.choferId ? esc(driverName(c.choferId)) : '<span class="muted">Sin chofer</span>') + '</div><div class="small muted">' + (isContract(c) ? mon(c.monto) + ' por semana' : +c.valorSemanal ? money(c.valorSemanal) + ' por semana' : '') + '</div></div>' +
    (b ? '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">' + b + '</div>' : '') + '</div>';
  }).join('') + (restantes > 0 ? '<button class="btn sec block" style="margin-top:8px" onclick="ui.autosLimite=(ui.autosLimite||30)+30;renderList()">Cargar más (quedan ' + restantes + ')</button>' : '');
}

const TXT_CN = c => { const f = faltantesCumplimiento(c); return f.length ? 'Falta: ' + f.join(', ') : 'Completo'; };
registrarExportable('autos', () => ({
  titulo: 'autos', nombre: 'autos',
  columnas: ['Patente', 'Marca', 'Modelo', 'Año', 'Estado', 'Chofer', 'Monto semanal', 'Moneda', 'Deuda', 'Vendido', 'VTV', 'Seguro', 'Patente (impuesto)', 'Km', 'Cumplimiento', 'Etiquetas'],
  filas: autosFiltrados().map(c => [c.patente || '', c.marca || '', c.modelo || '', c.anio || '', TIPOS[c.tipo] || c.tipo || '', c.choferId ? driverName(c.choferId) : '',
    valorSem(c), c.tipo === 'financiado' ? 'USD' : 'ARS', isContract(c) ? Math.round(calc(c).debt) : 0, c.vendido ? 'Sí' : 'No',
    c.vtv || '', c.seguro || '', c.impuesto || '', +c.km || '', TXT_CN(c), (c.tags || []).join(', ')]),
}));
