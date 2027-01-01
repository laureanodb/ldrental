// Agenda semanal del equipo: de lunes a domingo, solo entregas, devoluciones, services y turnos de VTV.
// La ven todos los roles y es igual para todos. No muestra plata: cada evento se arma con campos elegidos uno por
// uno (patente, chofer, hora, responsable) y nunca con textos libres (motivos, notas, lugar), que pueden traer montos.
//
// De dónde sale cada uno:
// - Entregas: inicio de cada tramo del auto, actas de entrega e inspecciones de entrega.
// - Devoluciones: fin de cada tramo, actas de devolución, inspecciones de recepción y el aviso del chofer en el portal.
// - Services: c.turnosService. VTV: c.vtvTurno y c.vtvHistorial.
// La hora y el responsable van en el JSON de siempre: en el turno (service y VTV) o, para entregas y devoluciones, en
// `agendaSemanal` del auto: { 'entrega:AAAA-MM-DD:idChofer': { hora, responsable } }. Va aparte de los tramos y las
// actas para no tocar datos del contrato.
import { S } from '../state.js';
import { esc, val, iso, today, parse, fdate, days } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { save } from '../data.js';
import { de } from '../memo.js';
import { badge, driverName, choferEnFecha, alerts } from '../calc.js';
import { pestanaDeAviso, conFecha } from '../vencimientos.js';
import { desdeReal } from '../tramos.js';
import { modoConsultaActivo } from '../consulta.js';
import { estadoActa } from '../../supabase/functions/_shared/actas.js';
import { cargarUsuarios, nombreUsuario } from './recordatorio.js';

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const TIPOS = { entrega: ['Entrega', 'ok'], devolucion: ['Devolución', 'warn'], service: ['Service', 'info'], vtv: ['VTV', 'mute'], vencimiento: ['Vencimiento', 'bad'] };
const ORDEN = Object.keys(TIPOS);

/* ---------- La semana ---------- */
export const sumarDias = (f, n) => { const d = parse(f); d.setDate(d.getDate() + n); return iso(d); };
export const lunesDe = f => sumarDias(f, -((parse(f).getDay() + 6) % 7));
export const diasDeSemana = lunes => DIAS.map((_, i) => sumarDias(lunes, i));

/* ---------- Los eventos ---------- */
// Solo horas de verdad (HH:MM); cualquier otra cosa cuenta como sin hora.
export function horaValida(h) {
  const m = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(String(h || '').trim());
  return m && +m[1] < 24 && +m[2] < 60 ? m[1].padStart(2, '0') + ':' + m[2] : '';
}
const claveMov = m => m.tipo + ':' + m.fecha + ':' + (m.choferId || '');
const pegados = (a, b) => Boolean(a && b) && Math.abs(days(parse(a), parse(b))) <= 1;

// Entregas y devoluciones de un auto, sin repetir. El tramo, el acta y la inspección del mismo chofer con un día o
// menos de diferencia son el mismo movimiento (al cambiar de chofer, el tramo anterior se cierra el día antes): vale
// la fecha del acta, después la de la inspección y después la del tramo.
function movimientosDe(c) {
  const L = [];
  const add = (tipo, fecha, choferId, peso) => { if (fecha) L.push({ tipo, fecha: String(fecha).slice(0, 10), choferId: choferId || '', peso }); };
  const H = (c.historialChoferes || []).filter(h => h && h.choferId);
  (c.actas || []).filter(a => a && estadoActa(c, a) !== 'cancelada').forEach(a => add(a.tipo === 'entrega' ? 'entrega' : 'devolucion', a.fecha, a.choferId, 0));
  de('inspecciones', 'carId', c.id).filter(x => x.carId === c.id).forEach(x => add(x.tipo === 'entrega' ? 'entrega' : 'devolucion', x.fecha, x.driverId, 1));
  H.forEach(h => {
    const desde = desdeReal(c, h), mismo = H.filter(o => o !== h && o.choferId === h.choferId);
    // Si un tramo sigue al otro con el mismo chofer (renovó), el auto no se movió.
    if (!mismo.some(o => o.hasta && o.hasta <= desde && pegados(o.hasta, desde))) add('entrega', desde, h.choferId, 2);
    // Los tramos viejos que cerró la app con una fecha calculada, o que hay que revisar, no dicen cuándo volvió el auto.
    if (h.hasta && !h.cerradoAuto && !h.revisar && !mismo.some(o => desdeReal(c, o) >= h.hasta && pegados(h.hasta, desdeReal(c, o)))) add('devolucion', h.hasta, h.choferId, 2);
  });
  // Autos viejos: con chofer, pero sin su tramo en el historial.
  if (c.choferId && !H.some(h => !h.hasta && h.choferId === c.choferId)) add('entrega', c.inicio, c.choferId, 2);
  const out = [];
  L.sort((a, b) => a.peso - b.peso).forEach(m => {
    const ya = out.find(x => x.tipo === m.tipo && (x.choferId === m.choferId || !x.choferId || !m.choferId) && pegados(x.fecha, m.fecha));
    if (!ya) { out.push({ tipo: m.tipo, fecha: m.fecha, choferId: m.choferId, claves: [claveMov(m)] }); return; }
    ya.claves.push(claveMov(m));
    if (!ya.choferId) ya.choferId = m.choferId;
  });
  return out;
}

// Un movimiento como evento. `col` y `duenio`: el registro donde se guardan su hora y su responsable.
function eventoMov(m, col, duenio, c, detalle) {
  const guardados = duenio.agendaSemanal || {}, dato = m.claves.map(k => guardados[k]).find(Boolean) || {};
  return {
    id: col + ':' + duenio.id + ':' + m.claves[0], tipo: m.tipo, fecha: m.fecha, hora: horaValida(dato.hora), responsable: String(dato.responsable || ''),
    patente: (c && c.patente) || '', chofer: driverName(m.choferId) || '', carId: c ? c.id : '', detalle,
    guardarEn: { col, id: duenio.id, clave: m.claves[0] },
  };
}
// Un turno (service o VTV) como evento. `x`: el turno; `donde`: cuál es adentro del auto.
const eventoTurno = (c, tipo, x, fecha, hora, detalle, donde) => ({
  id: tipo + ':' + c.id + ':' + (donde.turno || donde.vtv) + ':' + fecha, tipo, fecha, hora: horaValida(hora), responsable: String(x.responsable || ''),
  patente: c.patente || '', chofer: driverName(choferEnFecha(c, fecha)) || '', carId: c.id, detalle,
  guardarEn: Object.assign({ col: 'cars', id: c.id }, donde),
});

function todos() {
  const out = [], movs = new Map();
  S.cars.filter(c => !c.vendido).forEach(c => {
    movs.set(c.id, movimientosDe(c));
    (c.turnosService || []).forEach(t => {
      const fecha = t && (t.fechaConfirmada || t.fecha), pedido = Boolean(t) && t.estado === 'pedido';
      if (!fecha || t.estado === 'rechazado' || t.estado === 'cancelado') return;
      out.push(eventoTurno(c, 'service', t, fecha, t.horaConfirmada || t.hora, pedido ? 'Lo pidió el chofer, sin confirmar' : '', { turno: t.id, pedido }));
    });
    const v = c.vtvTurno && c.vtvTurno.fecha ? c.vtvTurno : null;
    if (v) out.push(eventoTurno(c, 'vtv', v, v.fecha, v.hora, '', { vtv: 'turno' }));
    (c.vtvHistorial || []).filter(x => x && x.fecha && !x.cancelado && !(v && v.fecha === x.fecha))
      .forEach(x => out.push(eventoTurno(c, 'vtv', x, x.fecha, x.hora, '', { vtv: x.id })));
  });
  // El aviso del portal vale hasta que el auto vuelve de verdad: si ya está la devolución de ese chofer, no se repite.
  S.drivers.forEach(d => {
    const dv = d.devolucion;
    if (!dv || !dv.fechaDevolucion || !(dv.estado === 'recibida' || (dv.estado === 'avisada' && !d.inactivo && !d.prospecto))) return;
    const c = de('cars', 'id', dv.carId)[0] || null;
    const m = { tipo: 'devolucion', fecha: dv.fechaDevolucion, choferId: d.id }, clave = claveMov(m);
    const hecha = c && (movs.get(c.id) || []).find(x => x.tipo === 'devolucion' && x.choferId === d.id && x.fecha >= (dv.fecha || dv.fechaDevolucion));
    if (hecha) { hecha.claves.push(clave); return; } // la hora cargada sobre el aviso sigue valiendo
    out.push(eventoMov(Object.assign(m, { claves: [clave] }), c ? 'cars' : 'drivers', c || d, c, dv.estado === 'avisada' ? 'La avisó el chofer' : ''));
  });
  movs.forEach((M, id) => { const c = de('cars', 'id', id)[0]; M.forEach(m => out.push(eventoMov(m, 'cars', c, c, ''))); });
  return out;
}
// Vencimientos de papeles (seguro, VTV, licencia, oblea GNC, contrato…) que ya están en los avisos de Vencimientos.
// Solo documentación: no muestra plata. Los vencidos antes de esta semana van arriba, en "Vencimientos atrasados", para
// que no queden escondidos en una semana que ya pasó.
export function vencimientosDeSemana(lunes, anteriores = false) {
  const fin = sumarDias(lunes, 6), hoy = iso(today()), out = [];
  alerts().forEach(a => {
    // La deuda de patente es plata y el turno de VTV ya sale como turno: no van como vencimientos.
    if (pestanaDeAviso(a) !== 'docs' || !conFecha(a) || typeof a.d !== 'number' || /^(patente:|car:[^:]+:vtvturno)/.test(String(a.key))) return;
    const fecha = sumarDias(hoy, a.d);
    // `anteriores`: solo los vencidos antes del lunes (cuadro "Vencimientos atrasados"). Si no, solo los de la semana.
    if (anteriores ? !(fecha < lunes && a.d < 0) : (fecha < lunes || fecha > fin)) return;
    const dia = fecha;
    const vencido = a.d < 0;
    out.push({ id: 'venc:' + a.key, tipo: 'vencimiento', fecha: dia, fechaVence: fecha, hora: '', responsable: '',
      patente: a.kind === 'car' ? a.who : '', chofer: a.kind === 'driver' ? a.who : '', carId: a.kind === 'car' ? a.id : '', driverId: a.kind === 'driver' ? a.id : '',
      detalle: (a.sub || 'Vencimiento') + ': ' + (vencido ? 'venció el ' + fdate(fecha) + ' (hace ' + (-a.d) + (a.d === -1 ? ' día)' : ' días)') : a.d === 0 ? 'vence hoy' : 'vence el ' + fdate(fecha)),
      vencido, soloLectura: true });
  });
  return out;
}

// Los de la semana que empieza en `lunes`: por día, después por hora (los que no tienen, al final) y por tipo.
export function eventosDeSemana(lunes) {
  const fin = sumarDias(lunes, 6);
  return todos().filter(e => e.fecha >= lunes && e.fecha <= fin).concat(vencimientosDeSemana(lunes))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.hora || '99').localeCompare(b.hora || '99') || ORDEN.indexOf(a.tipo) - ORDEN.indexOf(b.tipo) || a.patente.localeCompare(b.patente));
}

/* ---------- La pantalla ---------- */
let lunesActual = '';
// En la semana actual, los vencidos de antes van arriba, juntos.
function vencidosAntes(lunes) {
  if (lunes !== lunesDe(iso(today()))) return '';
  const V = vencimientosDeSemana(lunes, true);
  if (!V.length) return '';
  return '<div class="card" id="agsem_vencidos" style="margin-top:8px"><b>' + (V.length === 1 ? '1 vencimiento atrasado' : V.length + ' vencimientos atrasados') + '</b>' +
    V.map(e => '<div class="small' + (e.carId || e.driverId ? ' tap' : '') + '" style="padding:3px 0;color:var(--bad)"' +
      (e.carId ? ' data-id="' + esc(e.carId) + '" onclick="carForm(this.dataset.id)"' : e.driverId ? ' data-id="' + esc(e.driverId) + '" onclick="driverForm(this.dataset.id)"' : '') + '>' +
      esc([e.patente || e.chofer, e.detalle].filter(Boolean).join(' · ')) + '</div>').join('') + '</div>';
}
function filaEvento(e, edita) {
  const [nombre, cls] = TIPOS[e.tipo];
  return '<div class="card row agsem-ev"><b class="agsem-h' + (e.hora ? '' : ' muted') + '">' + (e.hora || 'Sin hora') + '</b>' +
    '<div class="grow' + (e.carId ? ' tap" data-id="' + esc(e.carId) + '" onclick="carForm(this.dataset.id)"' : '"') + '>' + badge(cls, nombre) + ' <b>' + esc(e.patente || 'Sin auto') + '</b>' +
    '<div class="small muted">' + [e.chofer || 'Sin chofer', e.detalle].filter(Boolean).map(esc).join(' · ') + '</div>' +
    '<div class="small' + (e.responsable ? '' : ' muted') + '">' + (e.responsable ? 'Responsable: ' + esc(e.responsable) : 'Sin responsable') + '</div></div>' +
    (edita && !e.soloLectura ? '<button class="btn sec sm" data-ev="' + esc(e.id) + '" aria-label="Hora y responsable: ' + esc(nombre + ' ' + e.patente) + '" onclick="agendaSemanalForm(this.dataset.ev)">' + (e.hora && e.responsable ? 'Editar' : 'Completar') + '</button>' : '') + '</div>';
}
// Sin fecha: la semana actual. Con una fecha: la semana de ese día.
export function agendaSemanalView(f) {
  const hoy = iso(today()), actual = lunesDe(hoy);
  lunesActual = f ? lunesDe(f) : actual;
  const E = eventosDeSemana(lunesActual), edita = !modoConsultaActivo();
  const ir = (d, t) => '<button class="btn sec sm grow" onclick="agendaSemanalView(\'' + d + '\')">' + t + '</button>';
  openModal('<h3>Agenda semanal</h3>' +
    '<div class="row" style="gap:8px;margin-bottom:10px">' + ir(sumarDias(lunesActual, -7), '‹ Anterior') +
    '<button class="btn sm grow' + (lunesActual === actual ? '' : ' sec') + '" onclick="agendaSemanalView()">Esta semana</button>' + ir(sumarDias(lunesActual, 7), 'Siguiente ›') + '</div>' +
    '<div><b>Del ' + fdate(lunesActual) + ' al ' + fdate(sumarDias(lunesActual, 6)) + '</b></div>' +
    '<div class="small muted">Entregas, devoluciones, services, turnos de VTV y vencimientos de papeles.</div>' +
    vencidosAntes(lunesActual) +
    diasDeSemana(lunesActual).map((d, i) => {
      const L = E.filter(e => e.fecha === d);
      return '<section class="agsem-dia" data-dia="' + d + '"><div class="sec-t">' + DIAS[i] + ' ' + d.slice(8, 10) + '/' + d.slice(5, 7) + (d === hoy ? ' ' + badge('info', 'Hoy') : '') + '</div><div class="agsem-l">' +
        (L.length ? L.map(e => filaEvento(e, edita)).join('') : '<div class="small muted">Nada agendado.</div>') + '</div></section>';
    }).join('') +
    '<div class="row" style="margin-top:16px;gap:8px"><button class="btn sec grow" onclick="agendaView()">Agenda de hoy y mañana</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>');
}

/* ---------- Cargar la hora y el responsable ---------- */
let editando = '';
export const volverAgendaSemanal = () => agendaSemanalView(lunesActual);
const puedeGuardar = () => { if (!modoConsultaActivo()) return true; toast('Estás en modo solo consulta: no se puede cambiar', 'error'); return false; };
// El evento como está ahora: mientras la ventana estaba abierta lo pudo cambiar otra persona.
function buscarEvento(id) {
  const e = todos().find(x => x.id === id);
  if (!e) { toast('Ese evento cambió. Fijate de nuevo en la semana', 'error'); volverAgendaSemanal(); }
  return e;
}

export function agendaSemanalForm(id) {
  if (!puedeGuardar()) return;
  if (String(id).startsWith('venc:')) return; // un vencimiento solo se mira: se corrige en la ficha
  const e = buscarEvento(id); if (!e) return;
  editando = id;
  const g = e.guardarEn;
  openModal('<h3>' + TIPOS[e.tipo][0] + ' · ' + esc(e.patente || e.chofer) + '</h3>' +
    '<div class="small muted" style="margin-bottom:10px">' + fdate(e.fecha) + ' · ' + esc(e.chofer || 'Sin chofer') + '</div>' +
    (g.pedido ? '<div class="card small">' + (e.hora ? 'El chofer pidió las ' + e.hora + '. ' : 'El chofer no pidió una hora. ') + 'El día y la hora se confirman al responder el pedido.' +
        '<div class="row" style="margin-top:8px"><button class="btn sec sm" data-car="' + esc(g.id) + '" data-t="' + esc(g.turno) + '" onclick="turnoServiceForm(this.dataset.car,this.dataset.t)">Responder el pedido</button></div></div>'
      : '<label class="f"><span>Hora</span><input id="ags_hora" type="time" value="' + e.hora + '"></label>') +
    '<label class="f"><span>Responsable</span><input id="ags_resp" list="ags_equipo" maxlength="60" autocomplete="off" value="' + esc(e.responsable) + '" placeholder="Quién del equipo se ocupa"></label><datalist id="ags_equipo"></datalist>' +
    '<div class="small muted" style="margin:-4px 0 10px">El responsable lo ve solo el equipo.' + (e.tipo === 'service' && !g.pedido ? ' La hora del service también la ve el chofer en su portal.' : '') + '</div>' +
    '<div class="row"><button class="btn grow" id="ags_btn" onclick="guardarAgendaSemanal()">Guardar</button><button class="btn sec" onclick="volverAgendaSemanal()">Cancelar</button></div>');
  // Sugerencias: el equipo y los responsables ya usados. Llegan después, para no demorar la ventana.
  return cargarUsuarios().then(U => {
    const dl = document.getElementById('ags_equipo'); if (!dl) return;
    dl.innerHTML = [...new Set(todos().map(x => x.responsable).concat(U.map(nombreUsuario)).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map(n => '<option value="' + esc(n) + '"></option>').join('');
  });
}

// El registro con la hora y el responsable puestos en su lugar, sin tocar nada más.
function conDatos(e, hora, responsable) {
  const g = e.guardarEn, o = de(g.col, 'id', g.id)[0], cambiaHora = hora !== e.hora;
  const poner = (x, campos) => Object.assign({}, x, campos, { responsable });
  if (g.turno) {
    // En uno agendado por la empresa, la hora pedida y la confirmada son la misma. La que pidió el chofer no se toca.
    const campos = t => (!cambiaHora ? {} : Object.assign({ horaConfirmada: hora }, t.origen === 'empresa' ? { hora } : {}));
    return Object.assign({}, o, { turnosService: o.turnosService.map(t => (t.id === g.turno ? poner(t, campos(t)) : t)) });
  }
  if (g.vtv === 'turno') return Object.assign({}, o, { vtvTurno: poner(o.vtvTurno, { hora }) });
  if (g.vtv) return Object.assign({}, o, { vtvHistorial: o.vtvHistorial.map(x => (x.id === g.vtv ? poner(x, { hora }) : x)) });
  return Object.assign({}, o, { agendaSemanal: Object.assign({}, o.agendaSemanal, { [g.clave]: { hora, responsable } }) });
}
export async function guardarAgendaSemanal() {
  if (!puedeGuardar()) return;
  const e = buscarEvento(editando); if (!e) return;
  const campo = document.getElementById('ags_hora');
  const hora = campo && !e.guardarEn.pedido ? horaValida(campo.value) : e.hora, responsable = val('ags_resp').slice(0, 60);
  if (hora === e.hora && responsable === e.responsable) { volverAgendaSemanal(); return; }
  const btn = document.getElementById('ags_btn'); if (btn) btn.disabled = true;
  try {
    if (await save(e.guardarEn.col, conDatos(e, hora, responsable))) { toast('Guardado en la agenda'); volverAgendaSemanal(); }
  } finally { if (btn) btn.disabled = false; }
}
