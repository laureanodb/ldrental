// Más → "Historial de choferes: preparar e importar" (solo administrador).
// 1) Preparar las asignaciones actuales (vista previa y confirmar).
// 2) Importar planillas (CSV o Excel) de tramos, cambios de tarifa, otras deudas y pagos.
import { S, ui } from '../state.js';
import { esc, uid, iso, today, money, fdate } from '../utils.js';
import { textoConFechasDMA } from '../fechas.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save, guardarImportacion, auditarImportacion, remove } from '../data.js';
import { isAdmin } from '../roles.js';
import { calc, driverName } from '../calc.js';
import { planPrepararAsignaciones, autoPreparado } from '../asignaciones.js';
import { PLANILLAS, PLANTILLAS, planificar, aplicarPlan, csvDe, destinosDelPlan, firmaPlan, nuevoLote, resumenImportacion, csvDetalleImportacion, lotesDeImportacion, planDeshacerLote } from '../importar-asignaciones.js';
import { leerCSV } from '../../supabase/functions/_shared/multas-csv.js';

let planActual = null;
// Estado de la importación en curso: filas del archivo (para volver a validar justo antes de guardar),
// si está cargando (un solo clic), y el último resultado (para el resumen, el CSV y reintentar).
let filasActuales = null, tipoActual = '', archivoActual = '', cargando = false, ultimo = null;
const soloAdmin = () => { if (isAdmin()) return true; toast('Solo un administrador puede hacer esto', 'error'); return false; };

export function historialImportarView() {
  if (!soloAdmin()) return;
  const prep = planPrepararAsignaciones();
  const tipo = ui.importarTipo || 'tramos';
  openModal('<h3>Historial de choferes: preparar e importar</h3>' +
    '<div class="sec-t" style="margin-top:0">1. Preparar las asignaciones actuales</div>' +
    '<div class="small muted" style="margin-bottom:8px">Cada auto alquilado con chofer queda con su asignación activa (para atar los cobros) y la tarifa actual como primera tarifa. La deuda no cambia.</div>' +
    (prep.length ? '<div class="card" style="margin-bottom:8px;max-height:220px;overflow:auto">' + prep.map(x => '<div class="row between small" style="padding:3px 0"><span><b>' + esc(x.c.patente) + '</b> · ' + esc(driverName(x.c.choferId)) + ' · desde ' + fdate(x.c.inicio) + '</span><span class="muted">' + money(x.c.monto) + ' · deuda ' + money(calc(x.c).debt) + ' (igual)</span></div>').join('') + '</div>' +
      '<button class="btn block" onclick="confirmarPrepararAsignaciones()">Preparar ' + prep.length + (prep.length === 1 ? ' auto' : ' autos') + '</button>'
      : '<div class="small" style="color:var(--ok);margin-bottom:8px">✓ Todos los autos alquilados con chofer ya tienen su asignación preparada.</div>') +
    '<div class="sec-t">2. Importar desde una planilla</div>' +
    '<label class="f"><span>¿Qué planilla?</span><select id="ia_tipo" onchange="ui.importarTipo=this.value;historialImportarView()">' + Object.entries(PLANILLAS).map(([k, p]) => '<option value="' + k + '"' + (k === tipo ? ' selected' : '') + '>' + p.titulo + '</option>').join('') + '</select></label>' +
    '<div class="small muted" style="margin-bottom:8px">Columnas: ' + PLANILLAS[tipo].columnas.map(c => c.replace(/_/g, ' ')).join(', ') + '. Obligatorias: ' + PLANILLAS[tipo].obligatorias.map(c => c.replace(/_/g, ' ')).join(', ') + '. Fechas DD/MM/AAAA; montos con o sin puntos.</div>' +
    '<div class="row" style="gap:8px;margin-bottom:10px"><button class="btn sec sm" onclick="bajarPlantillaHistorial(\'' + tipo + '\')">Bajar plantilla de ejemplo</button>' +
    '<label class="btn sec sm filebtn">Elegir archivo (CSV o Excel)<input id="ia_file" type="file" accept=".csv,.xlsx,.xls,text/csv" onchange="leerPlanillaHistorial(\'' + tipo + '\')"></label></div>' +
    '<div id="ia_prev"></div>' +
    '<div class="sec-t">3. Revisar</div>' +
    '<button class="btn sec block" style="margin-bottom:8px" onclick="revisarTramosView()">Revisar tramos del historial</button>' +
    '<button class="btn sec block" style="margin-bottom:8px" onclick="revisarDepositosView()">Revisar depósitos</button>' +
    seccionLotes() +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>');
}

export async function confirmarPrepararAsignaciones() {
  if (!soloAdmin()) return;
  const L = planPrepararAsignaciones();
  let ok = 0;
  for (const x of L) if (await save('cars', autoPreparado(x.c, uid()))) ok++;
  toast(ok + (ok === 1 ? ' auto preparado' : ' autos preparados') + (ok < L.length ? '; ' + (L.length - ok) + ' no se pudieron guardar' : ''), ok === L.length ? 'ok' : 'error');
  historialImportarView();
}

export function bajarPlantillaHistorial(tipo) {
  const blob = new Blob([csvDe(PLANTILLAS[tipo])], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'plantilla-' + tipo + '.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Lee CSV o Excel y devuelve filas { encabezado: valor, _fila }.
export async function filasDeArchivo(file) {
  if (/\.xlsx?$/i.test(file.name)) {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const hoja = wb.Sheets[wb.SheetNames[0]];
    const M = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: false, dateNF: 'dd/mm/yyyy', defval: '' });
    // Las celdas de fecha se toman por su valor: el texto sale con el formato de la celda, que puede ser mes/día.
    XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: '' }).forEach((f, i) => f.forEach((v, j) => { if (v instanceof Date && !isNaN(v) && M[i]) M[i][j] = fdate(iso(v)); }));
    const cab = (M[0] || []).map(String);
    return M.slice(1).filter(f => f.some(v => String(v).trim())).map((f, i) => Object.assign({ _fila: i + 2 }, Object.fromEntries(cab.map((h, j) => [h, f[j] == null ? '' : String(f[j])]))));
  }
  return leerCSV(await file.text()).filas;
}
const ctxActual = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos || [], multas: S.multas, hoy: iso(today()), uid });

// Arma la vista previa de unas filas (también la usan los tests).
export function prepararPlan(tipo, filas, archivo) {
  filasActuales = filas; tipoActual = tipo; archivoActual = archivo || ''; ultimo = null;
  planActual = planificar(tipo, filas, ctxActual());
  return planActual;
}
export async function leerPlanillaHistorial(tipo) {
  const inp = document.getElementById('ia_file'); const file = inp && inp.files[0]; if (!file) return;
  let filas;
  try { filas = await filasDeArchivo(file); } catch (e) { toast('No se pudo leer el archivo: ' + e.message, 'error'); return; }
  prepararPlan(tipo, filas, file.name);
  mostrarPlan();
}
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
function mostrarPlan(aviso) {
  const p = planActual, el = document.getElementById('ia_prev'); if (!el || !p) return;
  const dest = destinosDelPlan(p), dup = p.posiblesDuplicados || [];
  const destTxt = [dest.payments ? plural(dest.payments, 'cobro', 'cobros') + ' (payments)' : '', dest.depositos ? plural(dest.depositos, 'depósito o adelanto', 'depósitos o adelantos') + ' (depositos)' : '', dest.autos ? plural(dest.autos, 'cambio en autos', 'cambios en autos') : '', dest.deudas ? plural(dest.deudas, 'deuda', 'deudas') : ''].filter(Boolean).join(' · ');
  el.innerHTML = '<div class="card">' +
    (aviso ? '<div class="small" style="color:var(--warn);margin-bottom:6px"><b>' + esc(aviso) + '</b></div>' : '') +
    (p.avisoFechas ? '<div class="small" id="ia_fechas" style="color:var(--warn);margin-bottom:6px"><b>Fechas:</b> ' + esc(p.avisoFechas) + '</div>' : '') +
    '<div class="row between"><b>Vista previa</b><span class="small muted">' + p.acciones.length + ' para cargar · ' + p.avisos.length + ' avisos · ' + p.errores.length + ' con error' + (dup.length ? ' · ' + dup.length + ' posible' + (dup.length === 1 ? '' : 's') + ' duplicado' + (dup.length === 1 ? '' : 's') : '') + '</span></div>' +
    (destTxt ? '<div class="small" style="margin-top:4px">Se guardan: ' + esc(destTxt) + '</div>' : '') +
    (p.acciones.length ? '<div class="small" style="margin-top:6px;max-height:200px;overflow:auto">' + p.acciones.map(a => '<div style="padding:2px 0">✓ ' + esc(textoConFechasDMA(a.texto)) + '</div>').join('') + '</div>' : '') +
    (dup.length ? '<div class="small" style="margin-top:8px"><b>Posibles duplicados</b> (iguales a otra fila del archivo: mismo auto, chofer, fecha, monto y concepto). No se cargan salvo que los tildes:' + dup.map(d => '<label class="chk"><input type="checkbox" class="ia_dup" value="' + esc(String(d.fila)) + '"><span>Fila ' + esc(String(d.fila)) + ': ' + esc(textoConFechasDMA(d.msg)) + '</span></label>').join('') + '</div>' : '') +
    (p.choferesNuevos.length ? '<div class="small" style="margin-top:8px"><b>Choferes que no existen:</b> ' + p.choferesNuevos.map(d => esc(d.nombre)).join(', ') + '</div><label class="chk"><input type="checkbox" id="ia_crear" checked><span>Crearlos (sin teléfono; se completan después). Si lo destildás, sus filas no se cargan.</span></label>' : '') +
    (p.avisos.length ? '<div class="small" style="margin-top:8px;color:var(--warn);max-height:180px;overflow:auto">' + p.avisos.map(a => '<div>Fila ' + a.fila + ': ' + esc(textoConFechasDMA(a.msg)) + '</div>').join('') + '</div>' : '') +
    (p.errores.length ? '<div class="small" style="margin-top:8px;color:var(--bad)">' + p.errores.map(a => '<div>Fila ' + a.fila + ': ' + esc(a.msg) + '</div>').join('') + '<div class="muted" style="margin-top:4px">Las filas con error no se cargan. Corregilas en la planilla y volvé a elegirla.</div></div>' : '') +
    (p.acciones.length || dup.length ? '<button id="ia_cargar" class="btn block" style="margin-top:10px" onclick="confirmarImportacionHistorial()">Cargar ' + plural(p.acciones.length, 'fila', 'filas') + '</button><div id="ia_progreso" class="small muted" style="margin-top:6px"></div>' : '') +
    '</div>';
}
const duplicadosElegidos = plan => {
  const filas = new Set([...document.querySelectorAll('.ia_dup:checked')].map(x => x.value));
  return (plan.posiblesDuplicados || []).filter(d => filas.has(String(d.fila))).map(d => d.accion);
};
async function correrCarga(plan, { crear, extra, lote }) {
  const btn = document.getElementById('ia_cargar'), prog = document.getElementById('ia_progreso');
  if (btn) { btn.disabled = true; btn.textContent = 'Cargando…'; }
  const total = plan.acciones.length + extra.length;
  if (prog) prog.textContent = 'Cargando 0 de ' + total + '…';
  try {
    return await aplicarPlan(plan, { guardar: guardarImportacion, ctx: ctxActual(), crearChoferes: crear, extra, lote, onProgreso: (n, t) => { if (prog) prog.textContent = 'Cargando ' + n + ' de ' + t + '…'; } });
  } catch (e) {
    return { lote, cortado: true, motivoCorte: (e && e.message) || 'error inesperado', resultados: [], cargadas: 0, fallidas: 0, noIntentadas: total, salteadas: 0, ok: false };
  }
}
export async function confirmarImportacionHistorial() {
  if (!soloAdmin() || !planActual || cargando) return;
  cargando = true;
  try {
    // La misma validación que la vista previa, otra vez, contra los datos de ahora.
    const fresco = planificar(tipoActual, filasActuales || [], ctxActual());
    if (firmaPlan(fresco) !== firmaPlan(planActual)) {
      planActual = fresco;
      mostrarPlan('Los datos cambiaron desde la vista previa (alguien cargó o cambió algo). Revisá la vista previa nueva y volvé a tocar "Cargar".');
      return;
    }
    const crearEl = document.getElementById('ia_crear');
    const crear = !crearEl || crearEl.checked;
    const elegidos = new Set(duplicadosElegidos(planActual).map(a => a.fila));
    const extra = (fresco.posiblesDuplicados || []).filter(d => elegidos.has(d.fila)).map(d => d.accion);
    const lote = nuevoLote();
    const r = await correrCarga(fresco, { crear, extra, lote });
    ultimo = { plan: fresco, resultado: r, crear, extra };
    auditar(fresco, r, 'importación');
    planActual = null;
    mostrarResultado();
    if (window.render) window.render();
  } finally { cargando = false; }
}
function auditar(plan, r, que) {
  const s = resumenImportacion(plan, r);
  auditarImportacion(que + ' ' + (PLANILLAS[plan.tipo] || {}).titulo + ' · archivo ' + (archivoActual || 'sin nombre') + ' · lote ' + r.lote + ' · cargadas ' + s.cargadas + ', ya estaban ' + s.yaEstaban + ', fallidas ' + s.fallidas + ', no intentadas ' + s.noIntentadas + ', con error ' + s.conError + (r.cortado ? ' · cortada: ' + r.motivoCorte : ''));
}
const ETQ = { cargada: ['✓', 'var(--ok)', 'cargada'], ya: ['=', 'var(--muted)', 'ya estaba'], fallida: ['✗', 'var(--bad)', 'fallida'], no_intentada: ['…', 'var(--warn)', 'no intentada'], salteada: ['–', 'var(--muted)', 'salteada'], error: ['!', 'var(--bad)', 'con error'], duplicado: ['?', 'var(--warn)', 'posible duplicado, no cargado'] };
// Resumen que queda en pantalla (no un aviso de pocos segundos).
function mostrarResultado() {
  const el = document.getElementById('ia_prev'); if (!el || !ultimo) return;
  const { plan, resultado: r } = ultimo, s = resumenImportacion(plan, r);
  const pendientes = s.fallidas + s.noIntentadas;
  el.innerHTML = '<div class="card" id="ia_resultado">' +
    '<b>' + (pendientes ? 'La importación terminó con problemas' : 'Importación terminada') + '</b>' +
    (r.cortado ? '<div class="small" style="color:var(--bad);margin-top:4px">Se cortó: ' + esc(r.motivoCorte) + '. Lo que falta quedó como "no intentada".</div>' : '') +
    '<div class="grid small" style="grid-template-columns:repeat(2,1fr);gap:4px 12px;margin:8px 0">' +
      [['Cargadas', s.cargadas, 'var(--ok)'], ['Ya estaban', s.yaEstaban, ''], ['Fallidas', s.fallidas, s.fallidas ? 'var(--bad)' : ''], ['No intentadas', s.noIntentadas, s.noIntentadas ? 'var(--warn)' : ''], ['Con error en la planilla', s.conError, s.conError ? 'var(--bad)' : ''], ['Posibles duplicados sin cargar', s.posiblesDuplicados, '']]
        .map(([t, n, col]) => '<div class="row between small"><span>' + t + '</span><b' + (col ? ' style="color:' + col + '"' : '') + '>' + n + '</b></div>').join('') + '</div>' +
    '<div class="small" style="max-height:240px;overflow:auto;border-top:1px solid var(--line);padding-top:6px">' + s.detalle.map(x => { const e = ETQ[x.resultado] || ['·', '', x.resultado]; return '<div style="padding:2px 0"><span style="color:' + e[1] + '">' + e[0] + '</span> Fila ' + esc(String(x.fila)) + ' · ' + esc([x.datos.patente, x.datos.chofer, x.datos.fecha, x.datos.monto, x.datos.concepto].filter(Boolean).join(' · ')) + ' — <b>' + e[2] + '</b>' + (x.motivo && x.resultado !== 'ya' ? ': ' + esc(x.motivo) : '') + '</div>'; }).join('') + '</div>' +
    '<div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">' +
      '<button class="btn sec sm" onclick="bajarDetalleImportacion()">Descargar detalle (CSV)</button>' +
      (pendientes ? '<button id="ia_reintentar" class="btn sm" onclick="reintentarFallidasHistorial()">Reintentar las ' + pendientes + ' que faltan</button>' : '') +
      (r.cargadas ? '<button class="btn sec sm" onclick="deshacerImportacionView(\'' + esc(r.lote) + '\')">Deshacer esta importación</button>' : '') +
    '</div><div id="ia_progreso" class="small muted" style="margin-top:6px"></div></div>';
}
export function bajarDetalleImportacion() {
  if (!ultimo) return;
  const blob = new Blob([csvDetalleImportacion(ultimo.plan, ultimo.resultado)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'detalle-importacion-' + ultimo.resultado.lote + '.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
// Reintentar: se vuelve a armar el plan con las mismas filas (lo que ya entró se saltea solo) y se guarda
// con el mismo lote, así "Deshacer" abarca todo.
export async function reintentarFallidasHistorial() {
  if (!soloAdmin() || !ultimo || cargando) return;
  cargando = true;
  try {
    const prev = ultimo;
    const plan = planificar(tipoActual, filasActuales || [], ctxActual());
    const filasDup = new Set(prev.extra.map(a => a.fila));
    const extra = (plan.posiblesDuplicados || []).filter(d => filasDup.has(d.fila)).map(d => d.accion);
    const btn = document.getElementById('ia_reintentar'); if (btn) btn.id = 'ia_cargar';
    const r = await correrCarga(plan, { crear: prev.crear, extra, lote: prev.resultado.lote });
    ultimo = { plan, resultado: r, crear: prev.crear, extra };
    auditar(plan, r, 'reintento de importación');
    mostrarResultado();
    if (window.render) window.render();
  } finally { cargando = false; }
}

// Importaciones anteriores (por lote), con su botón para deshacer.
function seccionLotes() {
  const L = lotesDeImportacion({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos || [] });
  if (!L.length) return '';
  return '<div class="card" style="margin-bottom:8px"><div class="small muted" style="margin-bottom:4px">Importaciones hechas</div>' + L.slice(0, 10).map(x => '<div class="row between small" style="padding:3px 0"><span>' + esc(x.fecha || x.lote) + ' · ' + [x.pagos && plural(x.pagos, 'cobro', 'cobros'), x.depositos && plural(x.depositos, 'depósito', 'depósitos'), x.tramos && plural(x.tramos, 'tramo', 'tramos'), x.deudas && plural(x.deudas, 'deuda', 'deudas'), x.choferes && plural(x.choferes, 'chofer', 'choferes')].filter(Boolean).join(', ') + '</span><button class="btn sec sm" onclick="deshacerImportacionView(\'' + esc(x.lote) + '\')">Deshacer</button></div>').join('') + '</div>';
}
const datosActuales = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos || [], multas: S.multas || [] });
// Vista previa de lo que se deshace; nada se borra hasta confirmar.
export function deshacerImportacionView(lote) {
  if (!soloAdmin()) return;
  const p = planDeshacerLote(lote, datosActuales());
  const n = p.borrar.length + p.guardar.length;
  openModal('<h3>Deshacer importación</h3><div class="small muted" style="margin-bottom:8px">Lote ' + esc(lote) + '. Solo se toca lo que creó esta importación. Lo borrado va a la papelera.</div>' +
    (n ? '<div class="card small" style="max-height:300px;overflow:auto">' + p.borrar.map(x => '<div>🗑 ' + esc(x.texto) + '</div>').join('') + p.guardar.map(x => '<div>↺ ' + esc(x.texto) + '</div>').join('') + '</div>' +
      '<div class="small muted" style="margin:8px 0">No se deshacen solos los cambios en la asignación actual ni en las tarifas: si hace falta, corregilos desde la ficha del auto.</div>' +
      '<button class="btn block" style="background:var(--bad)" onclick="confirmarDeshacerImportacion(\'' + esc(lote) + '\')">Sí, deshacer (' + plural(n, 'cambio', 'cambios') + ')</button>'
      : '<div class="small">No queda nada de esa importación.</div>') +
    '<button class="btn sec block" style="margin-top:8px" onclick="historialImportarView()">Volver</button>');
}
export async function confirmarDeshacerImportacion(lote) {
  if (!soloAdmin() || cargando) return;
  cargando = true;
  try {
    const p = planDeshacerLote(lote, datosActuales());
    let ok = 0, mal = 0;
    for (const x of p.guardar.filter(g => g.col === 'multas')) (await save(x.col, x.obj)) ? ok++ : mal++;
    for (const x of p.borrar) (await remove(x.col, x.id)) ? ok++ : mal++;
    for (const x of p.guardar.filter(g => g.col !== 'multas')) (await save(x.col, x.obj)) ? ok++ : mal++;
    auditarImportacion('deshacer importación · lote ' + lote + ' · ' + ok + ' cambios hechos' + (mal ? ', ' + mal + ' no se pudieron' : ''));
    toast(mal ? ok + ' cambios hechos; ' + mal + ' no se pudieron. Volvé a intentar.' : 'Importación deshecha (' + ok + ' cambios)', mal ? 'error' : 'ok');
    historialImportarView();
  } finally { cargando = false; }
}
