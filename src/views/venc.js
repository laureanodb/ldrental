import { S, ui } from '../state.js';
import { sugerenciasAnticipacionVenc, carById, multasPendientesCount } from '../calc.js';
import { alertRow, snoozeAlert, toggleEnTramite, esSeguroVencido } from './shared.js';
import { today, esc } from '../utils.js';
import { toast } from '../modal.js';
import { isEnTramite } from '../tramite.js';
import { puedeVer } from '../roles.js';
import { PESTANAS_VENC, pestanaValida, avisosPorPestana, contarVenc, resumenVenc, semaforo, conFecha } from '../vencimientos.js';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS_SEMANA = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const BAJADAS = { docs: 'VTV, seguro, patente, licencias, contratos y demás papeles', pagos: 'Cuotas y alquileres vencidos o por vencer', otros: 'Mantenimiento, choferes, portal, tareas y datos que faltan' };
const VACIO = { docs: 'Cargá VTV, seguro, patente y licencias en cada auto y chofer para que la app te avise.', pagos: 'Acá aparecen las cuotas y los alquileres de los autos con chofer.', otros: 'No hay otros avisos.' };
const TITULOS = [['bad', 'Vencido'], ['warn', 'Vence en 30 días o menos'], ['ok', 'Más adelante']];
const TITULOS_OTROS = [['bad', 'Urgente'], ['warn', 'Para atender'], ['ok', 'Más adelante']];
export const TIPOS_AVISO = [['cobros', 'Cobros y choferes'], ['mantenimiento', 'Mantenimiento y km'], ['datos', 'Datos faltantes y portal'], ['otros', 'Otros']];

// Tipo de aviso, para filtrar en "Otros avisos" (los papeles, los pagos y las multas tienen su lugar aparte).
export function tipoAviso(a) {
  const sub = String(a.sub || '');
  if (/:mant:|^kmraro/.test(a.key) || a.kind === 'repuesto' || /fotos de control|rotura|kilometraje|km |stock|service|orden/i.test(sub)) return 'mantenimiento';
  if (/^grupo:gastofijo/.test(a.key) || /dato faltante|subido desde el portal|portal/i.test(sub)) return 'datos';
  if (/^grupo:chofer/.test(a.key) || /atras|inactivo|cobro|depósito|parado|rentabilidad/i.test(sub)) return 'cobros';
  return 'otros';
}
// Auto y chofer de un aviso (para los filtros).
function autoDe(a) { return a.kind === 'car' ? a.id : a.kind === 'driver' ? ((S.cars.find(c => c.choferId === a.id && !c.vendido) || {}).id || '') : ''; }
function choferDe(a) { if (a.kind === 'driver') return a.id; const c = carById(autoDe(a)); return (c && c.choferId) || ''; }

function filtrados(A) {
  return A.filter(a => (ui.vencTab !== 'otros' || !ui.vTipo || tipoAviso(a) === ui.vTipo) && (!ui.vAuto || autoDe(a) === ui.vAuto) && (!ui.vChofer || choferDe(a) === ui.vChofer));
}

function calendarioVenc(A) {
  const t = today();
  const year = t.getFullYear(), month = t.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const byDay = {};
  A.filter(conFecha).forEach(a => {
    const d = new Date(t); d.setDate(t.getDate() + a.d);
    if (d.getFullYear() === year && d.getMonth() === month) {
      (byDay[d.getDate()] = byDay[d.getDate()] || []).push(a);
    }
  });
  const peorClase = L => ['bad', 'warn'].find(k => L.some(a => semaforo(a) === k)) || 'ok';
  let cells = '';
  for (let i = 0; i < startWeekday; i++) cells += '<div></div>';
  for (let day = 1; day <= daysInMonth; day++) {
    const L = byDay[day];
    const esHoy = day === t.getDate();
    cells += '<div class="daycell' + (esHoy ? ' hoy' : '') + (L ? ' b-' + peorClase(L) : '') + '"><span>' + day + '</span>' + (L ? '<b>' + L.length + '</b>' : '') + '</div>';
  }
  return '<details style="margin:6px 0 4px"><summary class="small" style="cursor:pointer">Calendario de ' + MESES[month] + '</summary><div class="monthgrid" style="margin-top:6px">' + DIAS_SEMANA.map(d => '<div class="small muted" style="text-align:center">' + d + '</div>').join('') + cells + '</div></details>';
}

export function viewVenc() {
  const tab = ui.vencTab = pestanaValida(ui.vencTab);
  const P = avisosPorPestana(), todos = P[tab];
  let h = '<h1>Vencimientos</h1><p class="sub">' + BAJADAS[tab] + '</p>' +
    '<div class="tabs venc-tabs" role="tablist">' + PESTANAS_VENC.map(([k, l]) => '<button class="tab' + (k === tab ? ' on' : '') + '" role="tab" aria-selected="' + (k === tab) + '" data-tab="' + k + '" onclick="go(\'venc\',\'' + k + '\')">' + l + ' <span class="n">' + contarVenc(P[k]).atender + '</span></button>').join('') + '</div>' +
    // Las multas tienen su sección: acá queda solo el acceso.
    '<div class="card row between" style="margin-bottom:10px"><b id="venc_resumen">' + resumenVenc(todos, tab) + '</b>' +
    (puedeVer('multas') ? '<button class="btn sec sm" id="venc_multas" onclick="goMas(\'multas\')">Ver multas (' + multasPendientesCount() + ')</button>' : '') + '</div>';
  if (tab === 'docs') h += '<button class="btn sec sm" style="margin-bottom:10px" onclick="vencimientosAlCalendario()">Pasar los próximos 90 días al calendario del celular</button>';
  if (!todos.length) return h + '<div class="card empty"><b>No hay nada pendiente</b>' + VACIO[tab] + '</div>';
  const sug = tab === 'docs' ? sugerenciasAnticipacionVenc() : [];
  if (sug.length) {
    h += '<div class="card" style="margin-bottom:10px"><div class="small muted" style="margin-bottom:6px">Según lo que tardaste en renovarlos antes</div>' +
    sug.map(s => '<div class="row between small" style="padding:2px 0"><span>' + esc(s.label) + '</span><span class="muted">' + (s.dias >= 0 ? 'se renueva ' + s.dias + ' d después del vencimiento anterior' : 'se renueva ' + (-s.dias) + ' d antes') + '</span></div>').join('') + '</div>';
  }
  // Filtros
  const autos = S.cars.filter(c => !c.vendido).slice().sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
  const choferes = S.drivers.filter(d => !d.inactivo && !d.prospecto).slice().sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  const sel = (id, campo, opciones, todosTxt) => '<select id="' + id + '" aria-label="' + todosTxt + '" onchange="ui.' + campo + '=this.value;render()"><option value="">' + todosTxt + '</option>' + opciones.map(([v, l]) => '<option value="' + esc(v) + '"' + (ui[campo] === v ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
  if (tab === 'otros') h += '<div style="margin-bottom:6px">' + sel('vf_tipo', 'vTipo', TIPOS_AVISO, 'Todos los tipos') + '</div>';
  h += '<div class="filtros" style="margin-bottom:8px">' + sel('vf_auto', 'vAuto', autos.map(c => [c.id, c.patente]), 'Todos los autos') + sel('vf_chofer', 'vChofer', choferes.map(d => [d.id, d.nombre]), 'Todos los choferes') + '</div>';
  const A = filtrados(todos);
  const hayFiltro = (tab === 'otros' && ui.vTipo) || ui.vAuto || ui.vChofer;
  if (hayFiltro) h += '<div class="small muted" style="margin-bottom:6px">' + A.length + ' de ' + todos.length + ' avisos · <a class="tap" style="text-decoration:underline" onclick="ui.vTipo=ui.vAuto=ui.vChofer=\'\';render()">Sacar filtros</a></div>';
  h += calendarioVenc(A);
  // Acciones en bloque
  h += '<div class="card row" style="gap:6px;flex-wrap:wrap;align-items:center;position:sticky;top:env(safe-area-inset-top,0px);z-index:2"><label class="chk" style="margin:0"><input type="checkbox" id="al_todos" onchange="elegirTodosAvisos(this.checked)"><span>Elegir todos</span></label><span id="al_n" class="small muted grow">Ninguno elegido</span>' +
    '<button class="btn sec sm" id="al_resuelto" onclick="avisosEnBloque(\'resuelto\')">Resuelto (ocultar 30 días)</button><button class="btn sec sm" id="al_posponer" onclick="avisosEnBloque(\'posponer\')">Posponer 7 días</button><button class="btn sec sm" onclick="avisosEnBloque(\'tramite\')">En trámite</button></div>';
  if (!A.length) return h + '<div class="card empty">No hay avisos con estos filtros.</div>';
  const hayParaAtender = A.some(a => semaforo(a) !== 'ok');
  (tab === 'otros' ? TITULOS_OTROS : TITULOS).forEach(([color, titulo]) => {
    const L = A.filter(a => semaforo(a) === color); if (!L.length) return;
    const cuerpo = L.map(a => alertRow(a, true, color)).join('');
    // Lo verde queda plegado si hay algo más urgente arriba.
    h += color === 'ok'
      ? '<details style="margin-top:14px"' + (hayParaAtender ? '' : ' open') + '><summary style="cursor:pointer"><b>' + titulo + '</b> <span class="small muted">(' + L.length + ')</span></summary>' + cuerpo + '</details>'
      : '<h2>' + titulo + ' <span class="small muted">(' + L.length + ')</span></h2>' + cuerpo;
  });
  return h;
}

// ---------- Acciones en bloque ----------
const elegidos = () => [...document.querySelectorAll('.al-sel:checked')].map(x => x.dataset.key);
export function contarAvisosSel() {
  const K = elegidos(), n = K.length, el = document.getElementById('al_n');
  const seg = K.filter(esSeguroVencido);
  const soloSeguro = n > 0 && seg.length === n;
  if (el) el.textContent = (n ? n + (n === 1 ? ' elegido' : ' elegidos') : 'Ninguno elegido') + (seg.length ? ' · el seguro vencido no se marca resuelto' : '');
  const bRes = document.getElementById('al_resuelto'), bPos = document.getElementById('al_posponer');
  // Con un seguro vencido elegido, las mismas dos acciones que el aviso suelto: En trámite o posponer 1 día.
  if (bRes) bRes.style.display = seg.length ? 'none' : '';
  if (bPos) bPos.textContent = soloSeguro ? 'Posponer 1 día' : (seg.length ? 'Posponer' : 'Posponer 7 días');
}
export function elegirTodosAvisos(on) { document.querySelectorAll('.al-sel').forEach(x => { x.checked = on; }); contarAvisosSel(); }
export function avisosEnBloque(accion) {
  const K = elegidos();
  if (!K.length) { toast('Elegí al menos un aviso', 'error'); return; }
  if (accion === 'tramite') {
    K.forEach(k => { if (!isEnTramite(k)) toggleEnTramite(k); });
    toast(K.length + (K.length === 1 ? ' aviso marcado en trámite' : ' avisos marcados en trámite'));
    return;
  }
  const seguros = K.filter(esSeguroVencido);
  const resto = K.filter(k => !esSeguroVencido(k));
  if (accion === 'resuelto' && !resto.length) {
    toast('Un seguro vencido no se puede marcar resuelto. Posponelo 1 día o marcalo En trámite', 'error');
    return;
  }
  resto.forEach(k => snoozeAlert(k, accion === 'resuelto' ? 30 : 7, true));
  if (accion === 'posponer') seguros.forEach(k => snoozeAlert(k, 1, true));
  if (!resto.length) toast((seguros.length === 1 ? 'Seguro vencido pospuesto 1 día' : seguros.length + ' seguros vencidos pospuestos 1 día') + '. Actualizá la póliza.', 'error');
  else toast(resto.length + (resto.length === 1 ? ' aviso ' : ' avisos ') + (accion === 'resuelto' ? (resto.length === 1 ? 'marcado como resuelto (se oculta 30 días)' : 'marcados como resueltos (se ocultan 30 días)') : (resto.length === 1 ? 'pospuesto 7 días' : 'pospuestos 7 días')) + (seguros.length ? '. ' + (seguros.length === 1 ? 'El seguro vencido se pospuso' : 'Los ' + seguros.length + ' seguros vencidos se pospusieron') + ' solo 1 día.' : ''));
}
