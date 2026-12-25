// Más → Revisar y ordenar datos → "Importar el seguro de los autos financiados" (solo administrador): elegir los archivos o pegar el JSON, ver
// qué cambiaría y recién ahí guardar. Las reglas están en ../importar-seguros.js y el formato en docs/FORMATO-SEGUROS.md.
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { esc, iso, today, val } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { auditarImportacion, guardarImportacion } from '../data.js';
import { modoConsultaActivo } from '../consulta.js';
import { isAdmin } from '../roles.js';
import { leerSeguros, planSeguros } from '../importar-seguros.js';

let datos = null, visto = null, cargando = false;
const puede = () => { if (isAdmin() && !modoConsultaActivo()) return true; toast('Solo un administrador puede importar el seguro', 'error'); return false; };
const planificar = () => planSeguros(datos, { cars: S.cars, hoy: iso(today()), quien: (S.user && S.user.email) || '' });
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);

export function importarSegurosForm() {
  if (!puede()) return;
  datos = null; visto = null;
  openModal('<h3>Importar el seguro de los autos financiados</h3>' +
    explicacion('Elegí el JSON (con los autos y las cuotas) o los dos CSV, o pegá el JSON abajo. Primero ves qué cambiaría: no se guarda nada hasta que confirmes. Si importás dos veces lo mismo, no se duplica.') +
    '<label class="btn sec sm filebtn">Elegir archivos (JSON o CSV)<input id="is_file" type="file" multiple accept=".json,.csv,application/json,text/csv" onchange="previsualizarSeguros(true)"></label>' +
    '<label class="f" style="margin-top:10px"><span>O pegá el JSON</span><textarea id="is_texto" rows="4" autocomplete="off"></textarea></label>' +
    '<button class="btn sec block" onclick="previsualizarSeguros()">Ver qué cambiaría</button><div id="is_prev" style="margin-top:12px"></div>' +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>');
}
const mostrar = html => { const el = document.getElementById('is_prev'); if (el) el.innerHTML = html; };
const enRojo = t => '<div class="card small" style="color:var(--bad)">' + esc(t) + '</div>';

export async function previsualizarSeguros(deArchivos) {
  if (!puede() || cargando) return;
  const input = document.getElementById('is_file');
  const partes = deArchivos ? await Promise.all([...input.files].map(async f => ({ nombre: f.name, texto: await f.text() }))) : [{ nombre: 'El texto pegado', texto: val('is_texto') }];
  if (deArchivos) input.value = ''; // para poder elegir otra vez el mismo archivo corregido
  if (!partes.length) return;
  datos = { autos: [], cuotas: [], avisos: [] }; visto = null;
  for (const p of partes) {
    const r = leerSeguros(p.texto);
    if (r.error) { mostrar(enRojo(p.nombre + ': ' + r.error + '. No se guardó nada.')); return; }
    Object.keys(datos).forEach(k => { datos[k] = datos[k].concat(r[k]); });
  }
  visto = planificar(); mostrar(vistaPrevia(visto));
}
const ESTADO = { nuevo: ['Nuevo', 'var(--ok)'], cambia: ['Cambia', 'var(--warn)'], igual: ['Igual', 'var(--muted)'], error: ['Error', 'var(--bad)'] };
function vistaPrevia(p, aviso = '') {
  const n = e => p.filas.filter(f => f.estado === e).length, orden = ['error', 'cambia', 'nuevo', 'igual'];
  const L = p.filas.slice().sort((a, b) => orden.indexOf(a.estado) - orden.indexOf(b.estado));
  return (aviso ? enRojo(aviso) : '') + '<div class="card"><b>Vista previa: todavía no se guardó nada</b>' +
    '<div class="small" style="margin:6px 0">' + [plural(n('nuevo'), 'nuevo', 'nuevos'), plural(n('cambia'), 'cambia', 'cambian'), plural(n('igual'), 'igual', 'iguales'), plural(n('error'), 'con error', 'con error')].join(' · ') + '</div>' +
    p.avisos.map(a => '<div class="small" style="color:var(--warn)">⚠ ' + esc(a) + '</div>').join('') +
    '<div class="small" style="max-height:320px;overflow:auto">' + L.map(f => '<div style="padding:6px 0;border-top:1px solid var(--line);overflow-wrap:anywhere"><b style="color:' + ESTADO[f.estado][1] + '">' + ESTADO[f.estado][0] + '</b> · ' +
      esc(f.patente) + ' · ' + (f.tipo === 'auto' ? 'datos del seguro' : 'cuota ' + esc(f.nro || '—')) + ' <span class="muted">(renglón ' + esc(f.fila) + ')</span><div class="muted">' + esc(f.texto) + '</div>' +
      f.avisos.map(a => '<div style="color:var(--warn)">⚠ ' + esc(a) + '</div>').join('') + '</div>').join('') + '</div>' +
    (n('error') ? '<div class="small" style="color:var(--bad);margin-top:6px">Los renglones con error no se cargan.</div>' : '') +
    (p.autos.length ? '<button id="is_cargar" class="btn block" style="margin-top:10px" onclick="confirmarImportacionSeguros()">Guardar en ' + plural(p.autos.length, 'auto', 'autos') + '</button>'
      : '<div class="small" style="margin-top:8px">No hay nada para guardar.</div>') + '</div>';
}
export async function confirmarImportacionSeguros() {
  if (!puede() || !visto || cargando) return;
  cargando = true;
  try {
    // La misma cuenta otra vez, contra los datos de ahora.
    const p = planificar();
    if (p.firma !== visto.firma) { visto = p; mostrar(vistaPrevia(p, 'Los datos cambiaron desde la vista previa. Revisala de nuevo y volvé a confirmar.')); return; }
    const btn = document.getElementById('is_cargar'); if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
    let ok = 0; const fallas = [];
    for (const c of p.autos) {
      const r = await guardarImportacion('cars', c);
      if (r.estado === 'ok') { ok++; continue; }
      fallas.push((c.patente || 'Auto') + ': ' + r.motivo);
      if (r.estado === 'sin_conexion') break;
    }
    const errores = p.filas.filter(f => f.estado === 'error').length;
    auditarImportacion('seguro de financiados · autos guardados ' + ok + ' de ' + p.autos.length + ', renglones con error ' + errores);
    if (window.render) window.render();
    visto = fallas.length ? planificar() : null;
    mostrar('<div class="card" id="is_resultado"><b>' + (fallas.length ? 'Quedaron autos sin guardar' : 'Importación terminada') + '</b><div class="small">Guardado en ' + plural(ok, 'auto', 'autos') + ' de ' + p.autos.length +
      (errores ? '. ' + plural(errores, 'renglón con error no se cargó', 'renglones con error no se cargaron') : '') + '.</div>' + fallas.map(x => '<div class="small" style="color:var(--bad)">' + esc(x) + '</div>').join('') + '</div>' + (visto ? vistaPrevia(visto) : ''));
  } finally { cargando = false; }
}
