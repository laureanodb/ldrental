// Importar multas en lote desde un CSV (Multas → Importar CSV).
// Paso 1: elegir el archivo. Paso 2: vista previa (cuántas se crean, se actualizan y cuáles
// tienen error, con el motivo). Paso 3: confirmar. Paso 4: resumen y descarga de los errores.
// Las reglas están en supabase/functions/_shared/multas-csv.js (las mismas que usa la API).
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { esc, uid, iso, today, fdate, money } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { save, guardarLote } from '../data.js';
import { settings } from '../settings.js';
import { de } from '../memo.js';
import { modoConsultaActivo } from '../consulta.js';
import { saveFile } from '../backup.js';
import { descontarMultaDeDeuda, descontarMultaDeDeposito } from './multa.js';
import { leerCSV, faltanColumnas, planificarImportacion, csvDeErrores, COLUMNAS, COLUMNAS_EXTRA, TIPOS, ESTADOS } from '../../supabase/functions/_shared/multas-csv.js';

let plan = null, nombreArchivo = '', ultimosErrores = [];
const patenteDe = id => (de('cars', 'id', id)[0] || {}).patente || '';
const tipoTxt = k => (TIPOS.find(x => x[0] === k) || [0, k])[1];
const estadoTxt = k => (ESTADOS.find(x => x[0] === k) || [0, k])[1];
const CAMPO = { carId: 'auto', numeroActa: 'acta', linkActa: 'link al acta', fecha: 'fecha', hora: 'hora', lugar: 'lugar', tipoInfraccion: 'tipo', organismo: 'jurisdicción', puntos: 'puntos', fechaPago: 'fecha de pago', choferId: 'chofer', notas: 'notas', recargo: 'recargo' };

export function importarMultasForm() {
  if (modoConsultaActivo()) { toast('Modo solo consulta: no se puede importar', 'error'); return; }
  plan = null;
  openModal('<h3>Importar multas desde un CSV</h3>' +
    explicacion('Un archivo con encabezado y una multa por fila. Antes de guardar vas a ver qué se crea, qué se actualiza y qué tiene errores. Si un número de acta ya existe, se actualiza esa multa en vez de crear otra.') +
    '<details class="small" style="margin-bottom:10px"><summary style="cursor:pointer">Columnas del archivo</summary>' +
    '<div style="margin-top:6px"><b>Obligatorias:</b> patente, numero_acta. Para multas nuevas también fecha (AAAA-MM-DD) y monto (sin $ ni puntos de miles, con punto decimal: 120000 o 1500.50).</div>' +
    '<div><b>Opcionales:</b> hora (HH:MM), tipo_infraccion, jurisdiccion, lugar, descripcion, fecha_limite_pago, estado, puntos, notas.</div>' +
    '<div><b>Extra:</b> chofer (nombre, DNI o teléfono), descontar (no, deuda o deposito), fecha_pago, link_acta (link al acta original, que empiece con http:// o https://). Sin estas columnas, las multas quedan sin chofer y sin descontar.</div>' +
    '<div style="margin-top:4px"><b>Tipos:</b> ' + TIPOS.map(x => esc(x[1])).join(', ') + '. <b>Estados:</b> ' + ESTADOS.map(x => esc(x[1])).join(', ') + ' (vacío = Pendiente de pago).</div></details>' +
    '<button class="btn sec block" style="margin-bottom:8px" onclick="bajarModeloMultasCSV()">Bajar un archivo de ejemplo</button>' +
    '<label class="btn block filebtn">Elegir el archivo CSV<input id="im_file" type="file" accept=".csv,text/csv,text/plain" onchange="leerArchivoMultas(this)"></label>' +
    '<div id="im_res" style="margin-top:12px"></div>' +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cancelar</button>');
}

export async function bajarModeloMultasCSV() {
  const c = S.cars.find(x => !x.vendido) || { patente: 'AA199WE' };
  const txt = COLUMNAS.concat(['link_acta']).join(',') + '\r\n' +
    [String(c.patente).replace(/\s/g, ''), 'Q12345678', iso(today()), '14:35', 'Exceso de velocidad', 'CABA', 'Av. Lugones y Pampa', 'Radar 98 km/h en zona de 70', '120000', '', 'Pendiente de pago', '', '', 'https://ejemplo.com/acta-Q12345678.pdf'].map(v => (/,/.test(v) ? '"' + v + '"' : v)).join(',') + '\r\n';
  try { await saveFile('modelo-multas.csv', '﻿' + txt, 'text/csv'); } catch (e) { if (!e || e.code !== 'declined') toast('No se pudo bajar el archivo'); }
}

export async function leerArchivoMultas(inp) {
  const f = inp.files && inp.files[0]; inp.value = '';
  const el = document.getElementById('im_res'); if (!f || !el) return;
  nombreArchivo = f.name || 'multas.csv';
  let texto;
  try { texto = await f.text(); } catch (e) { el.innerHTML = '<div class="small" style="color:var(--bad)">No se pudo leer el archivo.</div>'; return; }
  if (/�/.test(texto.slice(0, 2000))) {
    // No vino en UTF-8 (típico de Excel en Windows): se relee como Latin-1 para no romper los acentos.
    try { texto = new TextDecoder('windows-1252').decode(await f.arrayBuffer()); } catch (e) {}
  }
  const { cabeceras, filas } = leerCSV(texto);
  const faltan = faltanColumnas(cabeceras);
  if (!cabeceras.length || !filas.length) { el.innerHTML = '<div class="small" style="color:var(--bad)">El archivo está vacío o no tiene filas debajo del encabezado.</div>'; return; }
  if (faltan.length) { el.innerHTML = '<div class="small" style="color:var(--bad)">Al archivo le faltan las columnas: <b>' + faltan.join(', ') + '</b>. Revisá que la primera fila tenga los nombres de las columnas.</div>'; return; }
  if (filas.length > 2000) { el.innerHTML = '<div class="small" style="color:var(--bad)">Son ' + filas.length + ' filas: el máximo es 2000 por archivo. Partilo en varios.</div>'; return; }
  plan = planificarImportacion(filas, { cars: S.cars, drivers: S.drivers, multas: S.multas, hoy: iso(today()), nuevoId: uid, recargoPct: settings.multaRecargoPct });
  pintarVistaPrevia(el, filas.length, cabeceras);
}

function pintarVistaPrevia(el, total, cabeceras) {
  const p = plan;
  const desconocidas = cabeceras.filter(c => c && !COLUMNAS.includes(c) && !COLUMNAS_EXTRA.includes(c));
  const kpi = (n, t, color) => '<div class="kpi"><div class="n" style="color:' + color + '">' + n + '</div><div class="l">' + t + '</div></div>';
  const filaMulta = m => '<tr><td>' + esc(patenteDe(m.carId)) + '</td><td>' + esc(m.numeroActa) + '</td><td>' + fdate(m.fecha) + '</td><td>' + esc(tipoTxt(m.tipoInfraccion)) + '</td><td style="text-align:right">' + money(m.monto) + '</td><td>' + esc(estadoTxt(m.estado)) + '</td></tr>';
  const tabla = (cab, filas) => '<div style="overflow-x:auto"><table class="small" style="width:100%;border-collapse:collapse"><tr class="muted">' + cab.map(c => '<td style="padding:3px 6px 3px 0">' + c + '</td>').join('') + '</tr>' + filas + '</table></div>';
  const N = 50;
  el.innerHTML = '<div class="small muted" style="margin-bottom:6px">' + esc(nombreArchivo) + ' · ' + total + ' fila(s)</div>' +
    '<div class="grid" style="margin-bottom:10px">' + kpi(p.crear.length, 'Se crean', 'var(--ok)') + kpi(p.actualizar.length, 'Se actualizan', 'var(--ink)') + kpi(p.errores.length, 'Con error (se saltean)', p.errores.length ? 'var(--bad)' : 'var(--muted)') + '</div>' +
    (desconocidas.length ? '<div class="small muted" style="margin-bottom:8px">Columnas que no se usan: ' + desconocidas.map(esc).join(', ') + '.</div>' : '') +
    (p.errores.length ? '<details open style="margin-bottom:8px"><summary class="small" style="cursor:pointer;color:var(--bad)"><b>Filas con error</b></summary>' +
      tabla(['Fila', 'Patente', 'Acta', 'Motivo'], p.errores.slice(0, N).map(e => '<tr style="border-top:1px solid var(--line)"><td>' + e.fila + '</td><td>' + esc(e.patente) + '</td><td>' + esc(e.acta) + '</td><td>' + esc(e.motivo) + '</td></tr>').join('')) +
      (p.errores.length > N ? '<div class="small muted">… y ' + (p.errores.length - N) + ' más (van en el archivo de errores).</div>' : '') + '</details>' : '') +
    (p.avisos.length ? '<details style="margin-bottom:8px"><summary class="small" style="cursor:pointer;color:var(--warn)"><b>Avisos (' + p.avisos.length + ')</b>: se importan igual</summary><ul class="small" style="margin:6px 0 0 18px;padding:0">' + p.avisos.slice(0, N).map(a => '<li>Fila ' + a.fila + ': ' + esc(a.texto) + '</li>').join('') + '</ul></details>' : '') +
    (p.crear.length ? '<details style="margin-bottom:8px"><summary class="small" style="cursor:pointer"><b>Multas nuevas</b></summary>' + tabla(['Patente', 'Acta', 'Fecha', 'Tipo', 'Monto', 'Estado'], p.crear.slice(0, N).map(filaMulta).join('')) + '</details>' : '') +
    (p.actualizar.length ? '<details style="margin-bottom:8px"><summary class="small" style="cursor:pointer"><b>Multas que ya estaban (se actualizan)</b></summary>' +
      tabla(['Patente', 'Acta', 'Cambia'], p.actualizar.slice(0, N).map(u => '<tr style="border-top:1px solid var(--line)"><td>' + esc(patenteDe(u.despues.carId)) + '</td><td>' + esc(u.despues.numeroActa) + '</td><td>' +
        (u.cambios.length ? u.cambios.map(k => k === 'monto' ? 'monto ' + money(u.antes.monto) + ' → ' + money(u.despues.monto) : k === 'estado' ? 'estado ' + esc(estadoTxt(u.antes.estado)) + ' → ' + esc(estadoTxt(u.despues.estado)) : k === 'fechaLimitePago' ? 'vence ' + (fdate(u.antes.fechaLimitePago) || '—') + ' → ' + fdate(u.despues.fechaLimitePago) : k === 'tipoInfraccion' ? 'tipo → ' + esc(tipoTxt(u.despues.tipoInfraccion)) : k === 'carId' ? 'auto → ' + esc(patenteDe(u.despues.carId)) : esc(CAMPO[k] || k)).join(', ') : 'nada (ya estaba igual)') + '</td></tr>').join('')) + '</details>' : '') +
    (p.descuentos.length ? '<div class="small" style="margin-bottom:8px">Además se van a descontar ' + p.descuentos.length + ' multa(s) al chofer, como pide el archivo.</div>' : '') +
    (p.crear.length || p.actualizar.length
      ? '<button class="btn block" id="im_ok" onclick="confirmarImportacionMultas()">Importar ' + (p.crear.length + p.actualizar.length) + ' multa(s)' + (p.errores.length ? ' y saltear ' + p.errores.length : '') + '</button>'
      : '<div class="small" style="color:var(--bad)">No hay ninguna fila para importar. Corregí el archivo y volvé a elegirlo.</div>') +
    (p.errores.length ? '<button class="btn sec block" style="margin-top:8px" onclick="bajarErroresMultas()">Bajar las filas con error</button>' : '');
  ultimosErrores = p.errores;
}

export async function confirmarImportacionMultas() {
  const p = plan; if (!p) return;
  if (!navigator.onLine) { toast('Sin conexión: la importación necesita internet', 'error'); return; }
  const btn = document.getElementById('im_ok'); if (btn) { btn.disabled = true; btn.textContent = 'Importando…'; }
  plan = null;
  const creadas = p.crear.length ? await guardarLote('multas', p.crear, 'importacion_csv_multas') : 0;
  let actualizadas = 0; const fallidas = [];
  for (const u of p.actualizar) {
    // Se parte de lo que hay ahora (por si cambió mientras se revisaba) y se aplican los datos del archivo.
    const ahora = de('multas', 'id', u.despues.id)[0] || u.antes;
    const cambios = {}; u.cambios.forEach(k => { cambios[k] = u.despues[k]; });
    if (await save('multas', Object.assign({}, ahora, cambios, { actualizadaPorImportacion: u.despues.actualizadaPorImportacion }), { origen: 'importacion' })) actualizadas++;
    else fallidas.push({ fila: u.fila, patente: patenteDe(u.despues.carId), acta: u.despues.numeroActa, motivo: 'no se pudo guardar la actualización', datos: { patente: patenteDe(u.despues.carId), numero_acta: u.despues.numeroActa } });
  }
  let descontadas = 0;
  for (const d of p.descuentos) {
    const m = de('multas', 'id', d.multaId)[0]; if (!m) continue;
    if (d.tipo === 'deuda') await descontarMultaDeDeuda(d.multaId); else await descontarMultaDeDeposito(d.multaId);
    const m2 = de('multas', 'id', d.multaId)[0];
    if (m2 && (d.tipo === 'deuda' ? m2.descontada : m2.descontadaDeposito)) descontadas++;
  }
  const noCreadas = p.crear.slice(creadas).map(m => ({ fila: '', patente: patenteDe(m.carId), acta: m.numeroActa, motivo: 'no se pudo guardar (se cortó la importación)', datos: { patente: patenteDe(m.carId), numero_acta: m.numeroActa, fecha: m.fecha, monto: m.monto } }));
  ultimosErrores = p.errores.concat(fallidas, noCreadas);
  openModal('<h3>Importación terminada</h3>' +
    '<div class="grid" style="margin-bottom:10px">' +
    '<div class="kpi"><div class="n" style="color:var(--ok)">' + creadas + '</div><div class="l">Creadas</div></div>' +
    '<div class="kpi"><div class="n">' + actualizadas + '</div><div class="l">Actualizadas</div></div>' +
    '<div class="kpi"><div class="n" style="color:' + (ultimosErrores.length ? 'var(--bad)' : 'var(--muted)') + '">' + ultimosErrores.length + '</div><div class="l">Salteadas</div></div></div>' +
    (p.descuentos.length ? '<div class="small" style="margin-bottom:8px">Descontadas al chofer: ' + descontadas + ' de ' + p.descuentos.length + '.</div>' : '') +
    (ultimosErrores.length ? '<ul class="small" style="margin:0 0 10px 18px;padding:0">' + ultimosErrores.slice(0, 30).map(e => '<li>' + (e.fila ? 'Fila ' + e.fila + ' · ' : '') + esc(e.patente || '—') + ' · ' + esc(e.acta || '—') + ': ' + esc(e.motivo) + '</li>').join('') + '</ul>' +
      '<button class="btn sec block" style="margin-bottom:8px" onclick="bajarErroresMultas()">Bajar las filas con error (CSV)</button>' : '') +
    '<button class="btn block" onclick="closeModal()">Listo</button>');
  toast(creadas + ' creadas, ' + actualizadas + ' actualizadas' + (ultimosErrores.length ? ', ' + ultimosErrores.length + ' salteadas' : ''));
}

export async function bajarErroresMultas() {
  if (!ultimosErrores.length) return;
  try { await saveFile('multas-con-error-' + iso(today()) + '.csv', csvDeErrores(ultimosErrores), 'text/csv'); }
  catch (e) { if (!e || e.code !== 'declined') toast('No se pudo bajar el archivo'); }
}
