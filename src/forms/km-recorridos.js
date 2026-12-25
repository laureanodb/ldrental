// Registro de km recorridos de cada auto (GPS o a mano), aparte del odómetro: la sección de la ficha, el formulario
// para agregar, editar y anular filas, y la carga de una misma semana para toda la flota. Las cuentas están en
// supabase/functions/_shared/km-recorridos.js. Las filas van dentro del auto, en `kmRecorridos`; nunca se borran.
import { S } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { esc, val, uid, iso, today, fdate } from '../utils.js';
import { openModal, closeModal, volverDeForm, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { puedeRevisarDatos } from '../roles.js';
import { modoConsultaActivo } from '../consulta.js';
import { normalizarNumero } from '../numeros.js';
import { driverName } from '../calc.js';
import { FUENTES_KM, avisosDeFila, errorDeFila, kmPorMes, kmPorSemana, lunesDe, promedioDiario, sumarDiasKm, superpuestas } from '../../supabase/functions/_shared/km-recorridos.js';

const miles = n => Math.round(n).toLocaleString('es-AR');
const autoDe = id => de('cars', 'id', id)[0];
const quien = () => (S.user && S.user.email) || '';
// Cargan administrador y operador; los demás solo miran.
export const puedeCargarKm = () => puedeRevisarDatos() && !modoConsultaActivo();
const sinPermiso = () => { if (puedeCargarKm()) return false; toast('Tu usuario puede ver los km recorridos, pero no cargarlos', 'error'); return true; };
const leerKm = id => +normalizarNumero(val(id));
const periodo = r => fdate(r.desde) + (r.hasta === r.desde ? '' : ' al ' + fdate(r.hasta));
const opcionesFuente = f => FUENTES_KM.map(x => '<option value="' + x + '"' + (x === f ? ' selected' : '') + '>' + (x === 'manual' ? 'Manual' : x) + '</option>').join('');

/* ---------- En la ficha del auto ---------- */
// De dónde sale la cuenta de un service y cuándo tocaría. `k`: serviceKm() de una tarea que ya tiene un service cargado.
export function detalleServiceKm(k, fechaService) {
  if (!k) return '';
  const partes = [];
  if (k.porRegistro != null) {
    const de_ = { registro: 'registro de km', odometro: 'odómetro', 'odometro+registro': 'odómetro y, desde la última lectura, registro' }[k.fuente];
    partes.push(miles(k.recorridos) + ' km desde el service del ' + fdate(fechaService) + ' (' + de_ + ')');
  }
  if (k.restanteKm > 0 && (k.porRegistro != null || k.fechaEstimada)) partes.push('faltan ' + miles(k.restanteKm) + ' km');
  if (k.restanteKm <= 0 && k.porRegistro != null) partes.push(k.restanteKm ? 'se pasó por ' + miles(-k.restanteKm) + ' km' : 'le toca justo ahora');
  if (k.fechaEstimada) partes.push('tocaría cerca del ' + fdate(k.fechaEstimada) + ' (a ' + miles(k.promedio) + ' km por día)');
  let h = partes.length ? '<div class="small muted">' + partes.join(' · ') + '</div>' : '';
  if (k.difieren) h += '<div class="small" style="color:var(--warn)">No coinciden: ' + miles(k.porOdometro) + ' km por odómetro y ' + miles(k.porRegistro) + ' km por registro. Se usa el odómetro.</div>';
  if (k.fuente === 'registro' && k.diasSinCargar > 7) h += '<div class="small" style="color:var(--warn)">Hay ' + k.diasSinCargar + ' días sin km cargados desde ese service: puede haber hecho más.</div>';
  return h;
}
const nombreMes = m => { const t = new Date(m + '-02T12:00:00').toLocaleDateString('es-AR', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
function filaHtml(c, r, editable) {
  const pie = [r.fuente === 'manual' ? 'Manual' : r.fuente, r.nota, r.cargadoPor && 'cargó ' + r.cargadoPor, r.cargadoEl && 'el ' + fdate(r.cargadoEl), r.editadoPor && 'editó ' + r.editadoPor + (r.editadoEl ? ' el ' + fdate(r.editadoEl) : ''),
    r.anulada && 'anulada' + (r.anuladaPor ? ' por ' + r.anuladaPor : '') + (r.anuladaEl ? ' el ' + fdate(r.anuladaEl) : '')].filter(Boolean).map(esc).join(' · ');
  const texto = '<b>' + miles(r.km) + ' km</b> <span class="small muted">' + periodo(r) + '</span>';
  return '<div class="card row"><div class="grow"><div>' + (r.anulada ? '<s>' + texto + '</s>' : texto) + '</div><div class="small muted" style="overflow-wrap:anywhere">' + pie + '</div></div>' +
    (editable && !r.anulada ? '<button class="btn sec sm" onclick="kmRecorridoForm(\'' + c.id + '\',\'' + esc(r.id) + '\')">Editar</button><button class="btn danger sm" onclick="confirmDel(this,()=>anularKmRecorrido(\'' + c.id + '\',\'' + esc(r.id) + '\'))">Anular</button>' : '') + '</div>';
}
export function seccionKmRecorridos(c) {
  const L = (c.kmRecorridos || []).filter(r => r && r.desde && r.hasta).sort((a, b) => b.desde.localeCompare(a.desde)), editable = puedeCargarKm();
  const linea = (l, v) => '<div class="row between small" style="padding:2px 0"><span class="muted">' + l + '</span><span>' + v + '</span></div>';
  const plegado = (titulo, cuerpo) => '<details style="margin-bottom:8px"><summary class="small muted" style="cursor:pointer">' + titulo + '</summary>' + cuerpo + '</details>';
  let h = conExplicacion('<div class="sec-t">Km recorridos</div>', 'Lo que anduvo el auto según el GPS o cargado a mano. No cambia el kilometraje del tablero.');
  const P = promedioDiario(c, iso(today()));
  const prom = x => (x ? '<b>' + miles(x.promedio) + ' km</b> <span class="muted">(' + miles(x.km) + ' km en ' + x.dias + (x.dias === 1 ? ' día cargado)' : ' días cargados)') + '</span>' : 'sin datos');
  if (P.inicio) h += '<div class="card">' + linea('Promedio por día, últimos 30 días', prom(P.ultimos30)) + linea('Promedio por día desde el ' + fdate(P.inicio.desde), prom(P.inicio)) + '</div>';
  const sem = kmPorSemana(c), mes = kmPorMes(c);
  if (sem.length) h += plegado('Total por semana (lunes a domingo)', sem.map(x => linea(periodo({ desde: x.clave, hasta: sumarDiasKm(x.clave, 6) }), miles(x.km) + ' km')).join('')) +
    plegado('Total por mes', mes.map(x => linea(nombreMes(x.clave), miles(x.km) + ' km')).join(''));
  h += L.slice(0, 5).map(r => filaHtml(c, r, editable)).join('');
  if (L.length > 5) h += plegado('Ver las ' + (L.length - 5) + ' cargas anteriores', L.slice(5).map(r => filaHtml(c, r, editable)).join(''));
  if (!L.length) h += '<div class="small muted" style="margin-bottom:8px">Todavía no hay km cargados.</div>';
  if (editable) h += '<button class="btn sec block" style="margin:8px 0 20px" onclick="kmRecorridoForm(\'' + c.id + '\')">+ Agregar km recorridos</button>';
  return h;
}

/* ---------- Confirmar lo raro ---------- */
// Lo raro se muestra en el formulario y se guarda recién al tocar Guardar otra vez, sin haber cambiado nada.
let visto = '', guardando = false;
function confirmado(firma, avisos) {
  const box = document.getElementById('kr_avisos');
  if (!avisos.length || visto === firma) { visto = ''; if (box) box.innerHTML = ''; return true; }
  visto = firma;
  if (box) box.innerHTML = '<div class="card" role="alert" style="color:var(--warn)"><b>Revisá antes de guardar:</b>' + avisos.map(a => '<div class="small">• ' + esc(a) + '</div>').join('') + '<div class="small" style="margin-top:6px">Si está bien, tocá Guardar otra vez.</div></div>';
  toast('Hay algo para revisar. Si está bien, tocá Guardar otra vez.', 'error');
  return false;
}
// Un doble toque no carga la fila dos veces.
async function unaVez(fn) {
  if (guardando) return;
  guardando = true;
  try { await fn(); } finally { guardando = false; }
}

/* ---------- Agregar, editar y anular ---------- */
// La semana de lunes a domingo que ya terminó.
const semanaPasada = () => { const lunes = sumarDiasKm(lunesDe(iso(today())), -7); return { desde: lunes, hasta: sumarDiasKm(lunes, 6) }; };
export function kmRecorridoForm(carId, filaId) {
  if (sinPermiso()) return;
  const c = autoDe(carId); if (!c) { toast('Auto no encontrado'); return; }
  const ex = filaId ? (c.kmRecorridos || []).find(r => r.id === filaId) : null;
  if (filaId && (!ex || ex.anulada)) { toast('Esa carga ya no se puede editar'); return; }
  const f = ex || Object.assign({ km: '', fuente: FUENTES_KM[0], nota: '' }, semanaPasada());
  visto = '';
  openModal('<h3>' + (ex ? 'Editar km recorridos' : 'Km recorridos') + ' · ' + esc(c.patente || '') + '</h3>' +
    '<div class="two"><label class="f"><span>Desde</span><input id="kr_desde" type="date" value="' + esc(f.desde) + '"></label>' +
    '<label class="f"><span>Hasta <small>incluido</small></span><input id="kr_hasta" type="date" value="' + esc(f.hasta) + '"></label></div>' +
    '<div class="two"><label class="f"><span>Km recorridos <small>en esos días</small></span><input id="kr_km" inputmode="decimal" value="' + esc(f.km) + '"></label>' +
    '<label class="f"><span>Fuente</span><select id="kr_fuente">' + opcionesFuente(f.fuente) + '</select></label></div>' +
    '<label class="f"><span>Nota <small>opcional</small></span><input id="kr_nota" value="' + esc(f.nota || '') + '"></label><div id="kr_avisos"></div>' +
    '<div class="row"><button class="btn grow" onclick="guardarKmRecorrido(\'' + c.id + '\',\'' + esc(filaId || '') + '\')">Guardar</button><button class="btn sec" onclick="volverDeForm(\'mant\')">Cancelar</button></div>');
}
export function guardarKmRecorrido(carId, filaId) {
  return unaVez(async () => {
    if (sinPermiso()) return;
    const c = autoDe(carId); if (!c) return;
    const L = c.kmRecorridos || [], ex = filaId ? L.find(r => r.id === filaId) : null;
    if (filaId && (!ex || ex.anulada)) { toast('Esa carga ya no se puede editar', 'error'); return; }
    const datos = { desde: val('kr_desde'), hasta: val('kr_hasta'), km: leerKm('kr_km'), fuente: val('kr_fuente'), nota: val('kr_nota') };
    const error = errorDeFila(datos); if (error) { toast(error, 'error'); return; }
    const hoy = iso(today());
    const fila = ex ? Object.assign({}, ex, datos, { editadoPor: quien(), editadoEl: hoy }) : Object.assign({ id: uid() }, datos, { cargadoPor: quien(), cargadoEl: hoy });
    if (!confirmado(JSON.stringify([carId, filaId || '', datos.desde, datos.hasta, datos.km]), avisosDeFila(c, fila, hoy))) return;
    if (!(await save('cars', Object.assign({}, c, { kmRecorridos: ex ? L.map(r => (r.id === filaId ? fila : r)) : L.concat([fila]) })))) return;
    volverDeForm('mant'); toast('Km recorridos guardados');
  });
}
export function anularKmRecorrido(carId, filaId) {
  return unaVez(async () => {
    if (sinPermiso()) return;
    const c = autoDe(carId); if (!c) return;
    const kmRecorridos = (c.kmRecorridos || []).map(r => (r.id === filaId && !r.anulada ? Object.assign({}, r, { anulada: true, anuladaPor: quien(), anuladaEl: iso(today()) }) : r));
    if (!(await save('cars', Object.assign({}, c, { kmRecorridos })))) return;
    volverDeForm('mant'); toast('Carga anulada: queda en el historial, pero ya no suma');
  });
}

/* ---------- La misma semana para todos los autos ---------- */
const autosParaCargar = () => S.cars.filter(c => !c.vendido).sort((a, b) => String(a.patente).localeCompare(String(b.patente)));
export function kmSemanaForm() {
  if (sinPermiso()) return;
  const s = semanaPasada(), L = autosParaCargar();
  visto = '';
  openModal('<h3>Carga semanal de km</h3>' +
    '<div class="small muted" style="margin-bottom:10px">Poné los km que hizo cada auto en esos días. Los que dejes vacíos no se cargan.</div>' +
    '<div class="two"><label class="f"><span>Desde</span><input id="ks_desde" type="date" value="' + s.desde + '" onchange="yaCargadosKmSemana()"></label>' +
    '<label class="f"><span>Hasta <small>incluido</small></span><input id="ks_hasta" type="date" value="' + s.hasta + '" onchange="yaCargadosKmSemana()"></label></div>' +
    '<label class="f"><span>Fuente</span><select id="ks_fuente">' + opcionesFuente(FUENTES_KM[0]) + '</select></label>' +
    (L.length ? L.map(c => '<div class="row between" style="padding:5px 0;border-top:1px solid var(--line)"><label class="grow" for="ks_' + c.id + '"><b>' + esc(c.patente || 'Sin patente') + '</b> <span class="small muted">' + esc(c.choferId ? driverName(c.choferId) : '') + '</span>' +
      '<div class="small" style="color:var(--warn)" id="ksya_' + c.id + '"></div></label><input id="ks_' + c.id + '" inputmode="decimal" placeholder="km" style="width:110px"></div>').join('') : '<div class="card empty">No hay autos cargados.</div>') +
    '<div id="kr_avisos" style="margin-top:10px"></div>' +
    '<div class="row" style="margin-top:14px"><button class="btn grow" onclick="guardarKmSemana()">Guardar</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>');
  yaCargadosKmSemana();
}
// Debajo de cada auto, lo que ya tiene cargado en esos días.
export function yaCargadosKmSemana() {
  const desde = val('ks_desde'), hasta = val('ks_hasta'), ok = !errorDeFila({ desde, hasta, km: 1 });
  autosParaCargar().forEach(c => {
    const el = document.getElementById('ksya_' + c.id); if (!el) return;
    const Y = ok ? superpuestas(c, { desde, hasta }) : [];
    el.textContent = Y.length ? 'Ya tiene ' + Y.map(r => miles(r.km) + ' km del ' + periodo(r)).join(', ') : '';
  });
}
export function guardarKmSemana() {
  return unaVez(async () => {
    if (sinPermiso()) return;
    const desde = val('ks_desde'), hasta = val('ks_hasta'), fuente = val('ks_fuente'), hoy = iso(today());
    const cargas = [], avisos = [];
    for (const c of autosParaCargar()) {
      const el = document.getElementById('ks_' + c.id); if (!el || !el.value.trim()) continue;
      const fila = { id: uid(), desde, hasta, km: leerKm('ks_' + c.id), fuente, nota: '', cargadoPor: quien(), cargadoEl: hoy };
      const error = errorDeFila(fila); if (error) { toast((c.patente || 'Auto') + ': ' + error, 'error'); return; }
      avisosDeFila(c, fila, hoy).forEach(a => avisos.push((c.patente || 'Auto') + ': ' + a));
      cargas.push([c.id, fila]);
    }
    if (!cargas.length) { toast('Poné los km de al menos un auto', 'error'); return; }
    if (!confirmado(JSON.stringify([desde, hasta, cargas.map(([id, f]) => [id, f.km])]), avisos)) return;
    let n = 0;
    for (const [id, fila] of cargas) {
      const c = autoDe(id); if (!c) continue;
      if (!(await save('cars', Object.assign({}, c, { kmRecorridos: (c.kmRecorridos || []).concat([fila]) })))) {
        // Lo que ya entró se saca del formulario: así, al reintentar, no se carga dos veces.
        yaCargadosKmSemana();
        toast('Se guardaron ' + n + ' de ' + cargas.length + ' autos. Los que quedaron escritos no se guardaron: probá de nuevo.', 'error');
        return;
      }
      n++;
      const el = document.getElementById('ks_' + id); if (el) el.value = '';
    }
    closeModal(); toast('Km cargados en ' + n + (n === 1 ? ' auto' : ' autos'));
  });
}
