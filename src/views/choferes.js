import { icono } from '../iconos.js';
import { rachaSinAtraso } from '../forms/choferes-extra.js';
import { conExplicacion } from '../explicacion.js';
import { S, ui } from '../state.js';
import { pasaTipoPersona, FILTROS_TIPO_PERSONA, esComprador } from '../personas.js';
import { esc } from '../utils.js';
import { vs, driverDebt, deudaPorTipo, textoDeudaChofer, plate, badge, isContract, driverScore, driverEnRiesgo, driverCalificaBono, claseAtraso, driverWeeksInfo, registraPagosEnApp, siguePagosEnApp } from '../calc.js';
import { avatarChofer } from '../avatar.js';
import { DOCS, RATINGS, ETAPAS_PROSPECTO, ONBOARDING_ITEMS } from '../constants.js';
import { copiarLinkPortal } from '../forms/driver.js';
import { tiene } from '../forms/ficha-completa.js';
import { de } from '../memo.js';
import { registrarExportable } from '../exportar.js';
import { chipsFiltro } from './autos.js';

function linkPostulacion() { return location.origin + '/#/postulacion'; }
function tarjetaPostulacion() {
  const url = linkPostulacion();
  return '<div class="card" style="margin-bottom:10px">' + conExplicacion('<div class="sec-t" style="margin-top:0">Link para postulantes</div>', 'Link público para que alguien interesado se postule solo (sin loguearse). Se crea como prospecto.') +
  '<div class="row"><button class="btn sec sm" onclick="copiarLinkPortal(\'' + esc(url) + '\')">Copiar formulario</button>' +
  '<a class="btn sec sm" target="_blank" href="https://wa.me/?text=' + encodeURIComponent('¿Te interesa manejar con nosotros? Postulate acá: ' + url) + '">WhatsApp</a></div></div>';
}

export function imprimirContactosChoferes() {
  const activos = S.drivers.filter(d => !d.inactivo && !d.prospecto).slice().sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  const filas = activos.map(d => '<tr><td>' + esc(d.nombre) + '</td><td>' + esc(d.tel || '') + '</td></tr>').join('');
  const w = window.open('', '_blank');
  if (!w) { return; }
  w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Contactos de choferes</title>' +
    '<style>body{font-family:Arial,sans-serif;padding:24px;color:#111}h1{font-size:20px}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{border:1px solid #ccc;padding:8px 10px;text-align:left;font-size:14px}th{background:#f2f2f2}</style>' +
    '</head><body><h1>Contactos de choferes</h1><div>' + activos.length + ' choferes activos</div>' +
    '<table><thead><tr><th>Nombre</th><th>Teléfono</th></tr></thead><tbody>' + filas + '</tbody></table></body></html>');
  w.document.close();
  w.focus();
  w.print();
}
function embudoResumen() {
  const P = S.drivers.filter(d => d.prospecto);
  if (!P.length) return '';
  return '<div class="card" style="margin-bottom:10px"><div class="small muted" style="margin-bottom:6px">Embudo de prospectos</div>' +
  ETAPAS_PROSPECTO.map(([k, l]) => { const n = P.filter(d => (d.etapaProspecto || 'contacto') === k).length; return n ? '<div class="row between small" style="padding:2px 0"><span>' + l + '</span><b>' + n + '</b></div>' : ''; }).join('') + '</div>';
}
// Chips de estado del listado de choferes. '' = activos (lo de siempre).
const ESTADOS_CHOFER = [['', 'Activos'], ['deuda', 'Con deuda'], ['riesgo', 'En riesgo'], ['aldia', 'Al día'], ['sinauto', 'Sin auto'], ['papeles', 'Papeles incompletos'], ['inactivos', 'Inactivos'], ['prospectos', 'Prospectos']];
const autosDe = d => de('cars', 'choferId', d.id).filter(c => c.choferId === d.id);
function pasaEstadoChofer(d, f) {
  const activo = !d.inactivo && !d.prospecto;
  if (f === 'inactivos') return d.inactivo && !d.prospecto;
  if (f === 'prospectos') return Boolean(d.prospecto);
  if (!activo) return false;
  if (f === 'deuda') return driverDebt(d.id) > 0;
  if (f === 'riesgo') return driverEnRiesgo(d.id);
  if (f === 'aldia') return autosDe(d).some(isContract) && driverDebt(d.id) <= 0;
  if (f === 'sinauto') return !autosDe(d).length;
  if (f === 'papeles') return DOCS.some(x => !(d.docs && d.docs[x[0]]));
  return true;
}
// Pestañas Choferes / Compradores / Todos (la persona es la misma ficha; solo cambia el tipo).
function pestanasTipoPersona() {
  const tp = ui.tipoPersona || 'todos';
  return '<div class="row" role="tablist" style="gap:6px;flex-wrap:wrap;margin-bottom:10px">' + FILTROS_TIPO_PERSONA.map(([k, l]) => {
    const n = S.drivers.filter(d => !d.inactivo && !d.prospecto && pasaTipoPersona(d, k)).length;
    return '<button role="tab" aria-selected="' + (tp === k) + '" class="btn sm ' + (tp === k ? '' : 'sec') + '" onclick="ui.tipoPersona=\'' + k + '\';ui.choferesLimite=30;render()">' + l + ' (' + n + ')</button>';
  }).join('') + '</div>';
}
export function viewChoferes() {
  const f = ui.filtroChofer || '';
  const tp = ui.tipoPersona || 'todos';
  const titulo = tp === 'compradores' ? 'Compradores' : tp === 'choferes' ? 'Choferes' : 'Choferes y compradores';
  return '<h1>' + titulo + '</h1><p class="sub">' + S.drivers.filter(d => !d.inactivo && !d.prospecto && pasaTipoPersona(d, tp)).length + ' en total · <span class="tap" style="text-decoration:underline" onclick="imprimirContactosChoferes()">imprimir contactos</span></p>' +
  tarjetaPostulacion() +
  pestanasTipoPersona() +
  chipsFiltro(ESTADOS_CHOFER, f, "ui.filtroChofer='%';ui.choferesLimite=30;render()", k => S.drivers.filter(d => pasaTipoPersona(d, ui.tipoPersona || 'todos') && pasaEstadoChofer(d, k)).length) +
  (f === 'prospectos' ? embudoResumen() : '') +
  '<div class="bar"><input type="search" placeholder="Buscar por nombre, DNI o teléfono" value="' + esc(ui.qDrivers) + '" oninput="ui.qDrivers=this.value;ui.choferesLimite=30;renderList()"><button class="btn sec exp" onclick="exportarListaForm(\'choferes\')" title="Bajar este listado en Excel o CSV" aria-label="Exportar">' + icono('bajar') + '<span class="t">Exportar</span></button><button class="btn" onclick="altaRapidaChoferForm()">Agregar</button></div>' +
  '<label class="f" style="margin-bottom:10px"><span>Ordenar por</span><select onchange="ui.ordenChoferes=this.value;renderList()">' +
  '<option value="nombre"' + (ui.ordenChoferes === 'nombre' ? ' selected' : '') + '>Nombre (A-Z)</option>' +
  '<option value="deuda"' + (ui.ordenChoferes === 'deuda' ? ' selected' : '') + '>Deuda (mayor primero)</option>' +
  '<option value="puntualidad"' + (ui.ordenChoferes === 'puntualidad' ? ' selected' : '') + '>Puntualidad (peor primero)</option></select></label>' +
  '<div id="list"></div>';
}
export function choferesFiltrados() {
  const q = ui.qDrivers.trim().toLowerCase();
  return S.drivers.filter(d => pasaTipoPersona(d, ui.tipoPersona || 'todos') && pasaEstadoChofer(d, ui.filtroChofer || '') && (!q || [d.nombre, d.dni, d.tel].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => {
      const fav = Boolean(b.favorito) - Boolean(a.favorito); if (fav) return fav;
      if (ui.ordenChoferes === 'deuda') return driverDebt(b.id) - driverDebt(a.id);
      if (ui.ordenChoferes === 'puntualidad') return (driverScore(a.id) == null ? 101 : driverScore(a.id)) - (driverScore(b.id) == null ? 101 : driverScore(b.id));
      return String(a.nombre).localeCompare(String(b.nombre));
    });
}
// Todas las etiquetas posibles de un chofer, de la más importante a la menos. En la lista se ve solo la primera.
export function etiquetasChofer(d) {
  const cars = autosDe(d);
  const debt = driverDebt(d.id);
  const E = [];
  if (d.prospecto) {
    const etapaLabel = (ETAPAS_PROSPECTO.find(x => x[0] === d.etapaProspecto) || [0, 'Contacto inicial'])[1];
    E.push([d.etapaProspecto === 'rechazado' ? 'bad' : d.etapaProspecto === 'aprobado' ? 'ok' : 'info', etapaLabel]);
  }
  if (d.inactivo && !d.prospecto) E.push(['mute', 'Inactivo']);
  const activo = !d.prospecto && !d.inactivo;
  const lic = vs(d.licVenc);
  if (activo && driverEnRiesgo(d.id)) E.push(['bad', 'En riesgo' + (debt > 0 ? ' · debe ' + textoDeudaChofer(d.id) : '')]);
  else if (debt > 0) E.push([claseAtraso(driverWeeksInfo(d.id).lateWeeks), 'Debe ' + textoDeudaChofer(d.id)]);
  if (lic && lic.cls === 'bad') E.push(['bad', 'Licencia: ' + lic.t.replace('Vence ', 'vence ')]);
  else if (lic && lic.d <= 30) E.push([lic.cls, 'Licencia: ' + lic.t.replace('Vence ', 'vence ')]);
  // Después de los problemas, lo bueno (al día, bono) y recién después lo que falta cargar (papeles, onboarding).
  if (activo) {
    if (driverCalificaBono(d.id)) E.push(['ok', 'Bono puntualidad']);
    const rc = rachaSinAtraso(d.id); if (rc >= 4) E.push(['ok', '🔥 ' + rc + ' sem. al día']);
    if (debt <= 0 && cars.some(c => isContract(c) && siguePagosEnApp(c))) E.push(['ok', 'Al día']);
  }
  const got = DOCS.filter(x => d.docs && d.docs[x[0]]).length;
  if (got < DOCS.length) E.push(['soft', 'Papeles ' + got + '/' + DOCS.length]);
  if (activo) {
    const gotOb = ONBOARDING_ITEMS.filter(x => d.onboarding && d.onboarding[x[0]]).length;
    if (gotOb < ONBOARDING_ITEMS.length) E.push(['soft', 'Onboarding ' + gotOb + '/' + ONBOARDING_ITEMS.length]);
  }
  const score = driverScore(d.id);
  if (score != null) E.push([score >= 90 ? 'ok' : score >= 70 ? 'soft' : 'bad', score + '% puntual']);
  const ratingLabel = (RATINGS.find(x => x[0] === d.rating) || [])[1];
  if (ratingLabel) E.push([d.rating === 'malo' ? 'bad' : d.rating === 'regular' ? 'soft' : 'ok', ratingLabel]);
  return E;
}
export function listChoferes() {
  const L = choferesFiltrados();
  if (!L.length) return '<div class="card empty">' + (S.drivers.length ? 'Nadie coincide con la búsqueda o el filtro.' : '<b>Todavía no cargaste choferes</b>Tocá "Agregar" para empezar.') + '</div>';
  const limite = ui.choferesLimite || 30;
  const visibles = L.slice(0, limite);
  const restantes = L.length - visibles.length;
  return visibles.map(d => {
    const cars = autosDe(d);
    const E = etiquetasChofer(d);
    const resto = E.slice(1);
    const b = (E[0] ? badge(E[0][0], E[0][1]) : '') + (resto.length ? '<span class="mas-badges" title="' + esc(resto.map(x => x[1]).join(' · ')) + '">+' + resto.length + ' más</span>' : '');
    const avatar = avatarChofer(d);
    return '<div class="card tap" onclick="fichaChoferView(\'' + d.id + '\')"><div class="row between"><b><span class="tap" style="margin-right:4px" onclick="event.stopPropagation();toggleFavoritoChofer(\'' + d.id + '\')">' + (d.favorito ? '★' : '☆') + '</span>' + avatar + esc(d.nombre) + '</b><div>' + cars.map(c => plate(c.patente)).join(' ') + '</div></div>' +
    '<div class="small muted">' + (esComprador(d) ? '<span class="badge b-info" style="margin-right:6px">Comprador</span>' : '') + (tiene(d.tel) ? esc(d.tel) : badge('mute', 'Sin teléfono')) + '</div>' + (b ? '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">' + b + '</div>' : '') + '</div>';
  }).join('') + (restantes > 0 ? '<button class="btn sec block" style="margin-top:8px" onclick="ui.choferesLimite=(ui.choferesLimite||30)+30;renderList()">Cargar más (quedan ' + restantes + ')</button>' : '');
}

registrarExportable('choferes', () => ({
  titulo: 'choferes', nombre: 'choferes',
  columnas: ['Nombre', 'DNI', 'Teléfono', 'Estado', 'Autos', 'Deuda', 'Moneda', 'Puntualidad %', 'Licencia vence', 'Papeles', 'Onboarding', 'Etiquetas', 'Deuda en dólares'],
  filas: choferesFiltrados().map(d => {
    const cars = autosDe(d);
    const estado = d.prospecto ? 'Prospecto' : d.inactivo ? 'Inactivo' : 'Activo';
    const score = driverScore(d.id);
    // Pesos y dólares no se suman: "Deuda" va en la moneda que dice al lado y lo que debe en dólares, aparte.
    const deuda = deudaPorTipo(d.id), soloUSD = !deuda.ars && (deuda.cuotas > 0 || cars.some(c => registraPagosEnApp(c)));
    return [d.nombre || '', d.dni || '', d.tel || '', estado, cars.map(c => c.patente).join(', '), Math.round(soloUSD ? deuda.cuotas : deuda.ars), soloUSD ? 'USD' : 'ARS', score == null ? '' : score, d.licVenc || '',
      DOCS.filter(x => d.docs && d.docs[x[0]]).length + '/' + DOCS.length, ONBOARDING_ITEMS.filter(x => d.onboarding && d.onboarding[x[0]]).length + '/' + ONBOARDING_ITEMS.length,
      etiquetasChofer(d).map(x => x[1]).join(' · '), Math.round(deuda.cuotas) || ''];
  }),
}));
