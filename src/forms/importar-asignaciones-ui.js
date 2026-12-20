// Más → "Historial de choferes: preparar e importar" (solo administrador).
// 1) Preparar las asignaciones actuales (vista previa y confirmar).
// 2) Importar planillas (CSV o Excel) de tramos, cambios de tarifa, otras deudas y pagos.
import { S, ui } from '../state.js';
import { esc, uid, iso, today, money, fdate } from '../utils.js';
import { openModal, closeModal, toast } from '../modal.js';
import { save } from '../data.js';
import { isAdmin } from '../roles.js';
import { calc, driverName } from '../calc.js';
import { planPrepararAsignaciones, autoPreparado } from '../asignaciones.js';
import { PLANILLAS, PLANTILLAS, planificar, aplicarPlan, csvDe } from '../importar-asignaciones.js';
import { leerCSV } from '../../supabase/functions/_shared/multas-csv.js';

let planActual = null;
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
    const M = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, dateNF: 'dd/mm/yyyy', defval: '' });
    const cab = (M[0] || []).map(String);
    return M.slice(1).filter(f => f.some(v => String(v).trim())).map((f, i) => Object.assign({ _fila: i + 2 }, Object.fromEntries(cab.map((h, j) => [h, f[j] == null ? '' : String(f[j])]))));
  }
  return leerCSV(await file.text()).filas;
}
const ctxActual = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos || [], multas: S.multas, hoy: iso(today()), uid });

export async function leerPlanillaHistorial(tipo) {
  const inp = document.getElementById('ia_file'); const file = inp && inp.files[0]; if (!file) return;
  let filas;
  try { filas = await filasDeArchivo(file); } catch (e) { toast('No se pudo leer el archivo: ' + e.message, 'error'); return; }
  planActual = planificar(tipo, filas, ctxActual());
  mostrarPlan();
}
function mostrarPlan() {
  const p = planActual, el = document.getElementById('ia_prev'); if (!el || !p) return;
  el.innerHTML = '<div class="card">' +
    '<div class="row between"><b>Vista previa</b><span class="small muted">' + p.acciones.length + ' para cargar · ' + p.avisos.length + ' avisos · ' + p.errores.length + ' con error</span></div>' +
    (p.acciones.length ? '<div class="small" style="margin-top:6px;max-height:200px;overflow:auto">' + p.acciones.map(a => '<div style="padding:2px 0">✓ ' + esc(a.texto) + '</div>').join('') + '</div>' : '') +
    (p.choferesNuevos.length ? '<div class="small" style="margin-top:8px"><b>Choferes que no existen:</b> ' + p.choferesNuevos.map(d => esc(d.nombre)).join(', ') + '</div><label class="chk"><input type="checkbox" id="ia_crear" checked><span>Crearlos (sin teléfono; se completan después). Si lo destildás, sus filas no se cargan.</span></label>' : '') +
    (p.avisos.length ? '<div class="small" style="margin-top:8px;color:var(--warn)">' + p.avisos.map(a => '<div>Fila ' + a.fila + ': ' + esc(a.msg) + '</div>').join('') + '</div>' : '') +
    (p.errores.length ? '<div class="small" style="margin-top:8px;color:var(--bad)">' + p.errores.map(a => '<div>Fila ' + a.fila + ': ' + esc(a.msg) + '</div>').join('') + '<div class="muted" style="margin-top:4px">Las filas con error no se cargan. Corregilas en la planilla y volvé a elegirla.</div></div>' : '') +
    (p.acciones.length ? '<button class="btn block" style="margin-top:10px" onclick="confirmarImportacionHistorial()">Cargar ' + p.acciones.length + (p.acciones.length === 1 ? ' fila' : ' filas') + '</button>' : '') +
    '</div>';
}
export async function confirmarImportacionHistorial() {
  if (!soloAdmin() || !planActual) return;
  const crear = document.getElementById('ia_crear');
  const r = await aplicarPlan(planActual, { guardar: save, ctx: ctxActual(), crearChoferes: !crear || crear.checked });
  planActual = null;
  if (!r.ok) { toast('Se cortó la carga después de ' + r.hechos + ' filas. Volvé a elegir la planilla: lo ya cargado se saltea.', 'error'); return; }
  closeModal();
  toast(r.hechos + (r.hechos === 1 ? ' fila cargada' : ' filas cargadas') + (r.salteados ? '; ' + r.salteados + ' de choferes nuevos no se cargaron' : ''), 'ok');
  if (window.render) window.render();
}
