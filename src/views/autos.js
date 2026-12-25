import { S, ui } from '../state.js';
import { esc, money, moneyUSD } from '../utils.js';
import { sinPersonaTexto } from '../personas.js';
import { isContract, calc, vs, driverName, plate, tipoBadge, badge, badgeDeuda, badgeEstadoPago, peorItemMantenimiento, estadoGeneralAuto, sinContratoRevisar, registraPagosEnApp } from '../calc.js';
import { VENC, MOTIVOS_REEMPLAZO, TIPOS, CUMPLIMIENTO_NORMATIVO_ITEMS } from '../constants.js';
import { de } from '../memo.js';
import { registrarExportable } from '../exportar.js';
import { lineaKuotta } from '../kuotta-ui.js';
import { icono } from '../iconos.js';
import { seccion, selectorOrden } from '../modulos.js';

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
// `clase`: 'parejos' los pone en una grilla de tres.
export function chipsFiltro(opciones, actual, onclick, contar, clase) {
  return '<div class="chips' + (clase ? ' ' + clase : '') + '">' + opciones.map(([k, l]) => {
    const n = contar(k);
    if (k && !n && actual !== k) return '';
    return '<button class="chip' + (actual === k ? ' on' : '') + '" onclick="' + onclick.replace('%', k) + '">' + esc(l) + ' <span class="n">' + n + '</span></button>';
  }).join('') + '</div>';
}
const ORDENES = [['patente', 'Patente (A-Z)'], ['deuda', 'Deuda (mayor primero)'], ['monto', 'Monto semanal (mayor primero)']];
export function viewAutos() {
  const nVendidos = S.cars.filter(c => c.vendido).length;
  const base = S.cars.filter(c => ui.showVendidos || !c.vendido);
  const sinLlave = S.cars.filter(c => !c.vendido && !c.llaveDuplicada).length;
  const enlace = (texto, accion) => ' · <a class="enlace" onclick="' + accion + '">' + texto + '</a>';
  const filtro = ui.filtroAutoTipo && ESTADOS_AUTO.find(x => x[0] === ui.filtroAutoTipo);
  return '<div class="titulo"><h1>Flota</h1><button class="btn sm" onclick="altaRapidaAutoForm()">Agregar</button></div>' +
  '<p class="sub">' + S.cars.filter(c => !c.vendido).length + ' en total' + (nVendidos ? enlace((ui.showVendidos ? 'Ocultar ' : 'Ver ') + nVendidos + (nVendidos === 1 ? ' vendido' : ' vendidos'), 'ui.showVendidos=!ui.showVendidos;render()') : '') + enlace('Ver mapa', 'mapaFlotaView()') +
    (sinLlave || ui.filtroSinLlave ? enlace(ui.filtroSinLlave ? 'Ver todos los autos' : sinLlave + ' sin segunda llave', 'ui.filtroSinLlave=!ui.filtroSinLlave;ui.autosLimite=30;render()') : '') + '</p>' +
  '<div class="buscador"><label class="campo-buscar"><span class="sr-only">Buscar en la flota</span>' + icono('buscar') + '<input type="search" placeholder="Buscar patente, marca o chofer" value="' + esc(ui.qCars) + '" oninput="ui.qCars=this.value;ui.autosLimite=30;renderList()"></label>' +
    '<button class="btn sec exp" onclick="exportarListaForm(\'autos\')" title="Bajar este listado en Excel o CSV" aria-label="Exportar">' + icono('bajar') + '<span class="t">Exportar</span></button></div>' +
  chipsFiltro(ESTADOS_AUTO, ui.filtroAutoTipo || '', "ui.filtroAutoTipo='%';ui.autosLimite=30;render()", k => base.filter(c => pasaEstado(c, k)).length, 'parejos') +
  seccion((filtro ? filtro[1] : 'Todos los autos') + (ui.filtroSinLlave ? (filtro ? ', sin' : ' sin') + ' segunda llave' : ''), '<div id="list"></div>', { der: selectorOrden(ORDENES, ui.ordenAutos, 'ui.ordenAutos=this.value;renderList()') });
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
    // Un solo chip de estado (arriba a la derecha). Lo demás: el aviso más importante
    // y el resto en "+N" (al pasar el mouse) o en la ficha.
    const estado = c.vendido ? badge('mute', 'Vendido') : sinContratoRevisar(c) ? badge('warn', 'Sin contrato / revisar') : isContract(c) ? badgeEstadoPago(c, i) : badge('mute', TIPOS[c.tipo] || c.tipo || '');
    const avisos = []; // [importante, texto, aclaración, vencido]
    if (!c.vendido && de('siniestros', 'carId', c.id).some(s => s.carId === c.id && s.estado !== 'cerrado')) avisos.push([true, 'Siniestro abierto']);
    if (!c.vendido && al && al.d <= 30) avisos.push([al.cls === 'bad' || al.cls === 'warn', al.d < 0 ? 'Doc. vencido' : al.dudosa ? 'Doc. con fecha dudosa' : 'Doc. ' + al.t.replace('Vence ', 'vence ').replace(/ d$/, al.d === 1 ? ' día' : ' días'), al.d < 0 || al.dudosa ? al.t : '', al.d < 0]);
    const serv = !c.vendido && peorItemMantenimiento(c);
    if (serv) avisos.push([serv.cls === 'bad' || serv.cls === 'warn', serv.t, '', serv.cls === 'bad']);
    if (!c.vendido && c.enPreparacion) avisos.push([true, 'En preparación']);
    if (!c.vendido && c.reservado) avisos.push([true, 'Reservado' + (c.reservadoPara ? ': ' + c.reservadoPara : '')]);
    if (c.aReemplazar) avisos.push([true, 'A reemplazar: ' + (MOTIVOS_REEMPLAZO.find(x => x[0] === c.motivoReemplazo) || [0, 'motivo'])[1]]);
    if (!c.vendido && !c.llaveDuplicada) avisos.push([false, 'Sin 2ª llave']);
    if (!c.vendido) { const falta = faltantesCumplimiento(c); if (falta.length) avisos.push([false, 'Cumplimiento ' + (CUMPLIMIENTO_NORMATIVO_ITEMS.length - falta.length) + '/' + CUMPLIMIENTO_NORMATIVO_ITEMS.length, 'Falta: ' + falta.join(', ')]); }
    (c.tags || []).forEach(tg => avisos.push([false, tg]));
    if (c.files && c.files.length) avisos.push([false, c.files.length + (c.files.length === 1 ? ' archivo' : ' archivos')]);
    const primero = avisos.find(x => x[0]);
    const resto = avisos.filter(x => x !== primero);
    const detalles = (primero ? primero[1] : '') + (resto.length ? (primero ? ' · +' + resto.length : (resto.length === 1 ? resto[0][1] : resto.length + ' detalles')) : '');
    const pieTitle = avisos.map(x => x[2] ? x[1] + ' (' + x[2] + ')' : x[1]).join(' · ');
    // El punto es el estado general del auto. El texto se pinta solo si lo primero que dice ya venció.
    const punto = !c.vendido ? { ok: 'bien', soft: 'bien', warn: 'ojo', bad: 'malo' }[estadoGeneralAuto(c)] : '';
    const tipo = isContract(c) ? TIPOS[c.tipo] || '' : '';
    const modelo = [c.marca, c.modelo, c.cilindrada && !String(c.modelo || '').includes(c.cilindrada) ? c.cilindrada : '', c.anio].filter(Boolean).join(' ') + (tipo && !estado.includes('>' + esc(tipo) + '<') ? ' · ' + tipo : '');
    const monto = sinContratoRevisar(c) ? '' : isContract(c) && +c.monto ? mon(c.monto) : +c.valorSemanal ? money(c.valorSemanal) : '';
    // Tres renglones fijos: patente y estado; chofer y monto; modelo y detalles.
    return '<div class="card tap auto" onclick="carForm(\'' + c.id + '\')">' +
      '<div class="auto-r"><span class="auto-p">' + plate(c.patente) + '<button type="button" class="fav' + (c.favorito ? ' on' : '') + '" aria-pressed="' + Boolean(c.favorito) + '" aria-label="Favorito" title="' + (c.favorito ? 'Sacar de favoritos' : 'Marcar como favorito') + '" onclick="event.stopPropagation();toggleFavoritoAuto(\'' + c.id + '\')">' + icono('estrella', 16) + '</button></span>' + estado + '</div>' +
      '<div class="auto-r auto-2"><span class="auto-n">' + (c.choferId ? '<b>' + esc(driverName(c.choferId)) + '</b>' + (c.tipo === 'financiado' ? ' <span class="small muted">(comprador)</span>' : '') : '<span class="muted">' + sinPersonaTexto(c) + '</span>') + '</span>' + (monto ? '<span class="auto-m small muted"><b>' + monto + '</b> por semana</span>' : '') + '</div>' +
      '<div class="auto-r auto-3"><span class="auto-n">' + esc(modelo) + '</span>' + (detalles || punto ? '<span class="auto-d' + (primero && primero[3] ? ' malo' : '') + '" title="' + esc(pieTitle) + '">' + (punto ? '<i class="' + punto + '" title="Estado general"></i>' : '') + '<span>' + esc(detalles) + '</span></span>' : '') + '</div>' +
      lineaKuotta(c) + '</div>';
  }).join('') + (restantes > 0 ? '<button class="btn sec block" style="margin-top:8px" onclick="ui.autosLimite=(ui.autosLimite||30)+30;renderList()">Cargar más (quedan ' + restantes + ')</button>' : '');
}

const TXT_CN = c => { const f = faltantesCumplimiento(c); return f.length ? 'Falta: ' + f.join(', ') : 'Completo'; };
registrarExportable('autos', () => ({
  titulo: 'autos', nombre: 'autos',
  columnas: ['Patente', 'Marca', 'Modelo', 'Año', 'Estado', 'Chofer', 'Monto semanal', 'Moneda', 'Deuda', 'Vendido', 'VTV', 'Seguro', 'Patente (impuesto)', 'Km', 'Cumplimiento', 'Etiquetas'],
  filas: autosFiltrados().map(c => [c.patente || '', c.marca || '', c.modelo || '', c.anio || '', TIPOS[c.tipo] || c.tipo || '', c.choferId ? driverName(c.choferId) : '',
    valorSem(c), c.tipo === 'financiado' ? 'USD' : 'ARS', isContract(c) && (c.tipo !== 'financiado' || registraPagosEnApp(c)) ? Math.round(calc(c).debt) : 0, c.vendido ? 'Sí' : 'No',
    c.vtv || '', c.seguro || '', c.impuesto || '', +c.km || '', TXT_CN(c), (c.tags || []).join(', ')]),
}));
