// Días parado de cada auto y su motivo. Sin DOM y sin guardar nada: solo lee los tramos de chofer, el historial de
// taller, los siniestros y los vencimientos que ya existen.
//
// Cada día de un auto en la flota es uno de tres:
// - trabajado: tenía chofer asignado y no estaba en el taller;
// - parado: sin chofer, o en el taller (aunque conserve el chofer, igual que en "Autos parados");
// - sin datos: no hay forma de saberlo con lo cargado. No se adivina.
//
// El motivo elegido a mano se guarda en el auto: motivosParada: [{ desde, motivo, nota, tramo, cargado }].
// `desde`: desde qué día rige. `tramo`: el último contrato que tenía el auto al elegirlo. Vale mientras dure esa
// parada: si después trabajó aunque sea un día, o tuvo otro contrato, no se usa para la parada siguiente.
import { S } from './state.js';
import { iso, today, days, parse, fdate } from './utils.js';
import { esFechaISO } from './fechas.js';
import { de } from './memo.js';
import { asignacionesDeAuto } from './asignaciones.js';
import { MOTIVOS_PARADA, VENC, TIPOS_SINIESTRO } from './constants.js';
import { sumarMes } from '../supabase/functions/_shared/gastos-vigentes.js';
import { sumarDiasKm as sumarDias } from '../supabase/functions/_shared/km-recorridos.js';

// Si entre la compra y el primer dato del auto pasa más que esto, lo más probable es que el historial esté
// incompleto (autos anteriores a la app): esos días van sin datos y no como parados.
export const DIAS_COMPRA_A_PRIMER_DATO = 60;
// Papeles sin los que el auto no puede salir a trabajar. El impuesto vencido no lo frena.
const PAPELES_QUE_FRENAN = ['vtv', 'seguro', 'cedula', 'gncOblea', 'gncHidraulica', 'habilitacion'];

const fecha = f => { const s = String(f || '').slice(0, 10); return esFechaISO(s) ? s : ''; };
const fueraDeFlota = c => Boolean(c.vendido || c.tipo === 'baja');
export const nombreMotivo = k => (MOTIVOS_PARADA.find(x => x[0] === k) || [0, 'Otro'])[1];

/* ---------- Qué pasó cada día ---------- */
// Lo que hace falta del auto para mirar sus días, ya ordenado.
export function lineaDeTiempo(c) {
  const hoy = iso(today());
  const tramos = asignacionesDeAuto(c).map(a => ({ id: a.id, desde: fecha(a.desde), hasta: fecha(a.hasta), activa: a.estado === 'activa' }));
  const H = (c.historialTaller || []).filter(h => h && fecha(h.desde)), abierta = H.filter(h => !fecha(h.hasta)).pop();
  const taller = H.map(h => {
    const desde = fecha(h.desde), hasta = fecha(h.hasta);
    if (hasta || (h === abierta && c.tipo === 'taller')) return { desde, hasta, vieja: false };
    // Quedó abierta, pero el auto ya no figura en taller: termina, a más tardar, cuando empieza el contrato siguiente.
    const sig = tramos.map(t => t.desde).filter(d => d > desde).sort()[0];
    return { desde, hasta: sig ? sumarDias(sig, -1) : '', vieja: true };
  });
  return { c, hoy, tramos, taller };
}
const conChofer = (L, d) => L.tramos.some(t => t.desde && t.desde <= d && (t.hasta ? d <= t.hasta : t.activa));
// Con chofer, el día que sale del taller ya cuenta como trabajado.
const enTaller = (L, d, chofer) => (d === L.hoy && L.c.tipo === 'taller') ||
  L.taller.some(t => t.desde <= d && !(chofer && t.vieja) && (!t.hasta || (chofer ? d < t.hasta : d <= t.hasta)));
// Tramos sin fecha de inicio, o viejos que quedaron abiertos: no se sabe qué días tuvo el auto ese chofer.
const dudoso = (L, d) => L.tramos.some(t => (!t.desde ? d <= (t.hasta || L.hoy)
  : !t.hasta && !t.activa && t.desde <= d && !L.tramos.some(o => o.desde > t.desde && o.desde <= d)));
export function estadoDelDia(L, d) {
  const chofer = conChofer(L, d);
  if (enTaller(L, d, chofer)) return 'parado';
  return chofer ? 'trabajado' : dudoso(L, d) ? 'sindatos' : 'parado';
}

/* ---------- El motivo ---------- */
// El vencimiento que tenía cargado ese día: si se renovó después, vale el anterior.
function vencimientoEn(c, k, d) {
  const cambio = (c.vencHistorial || []).filter(h => h && h.tipo === k && fecha(h.cambiado) > d).sort((a, b) => a.cambiado.localeCompare(b.cambiado))[0];
  return fecha(cambio ? cambio.fechaAnterior : c[k]);
}
const papelesVencidos = (c, d) => VENC.filter(([k]) => PAPELES_QUE_FRENAN.includes(k) && (!k.startsWith('gnc') || c.combustible === 'gnc'))
  .map(([k, nombre]) => ({ nombre, vence: vencimientoEn(c, k, d) })).filter(x => x.vence && x.vence < d);
// Siniestro sin cerrar. Si después de ese día el auto empezó otro contrato, ya no es lo que lo tiene parado.
const siniestroAbierto = (L, d) => de('siniestros', 'carId', L.c.id).filter(s => s.estado !== 'cerrado' && fecha(s.fecha) && fecha(s.fecha) <= d &&
  !L.tramos.some(t => t.desde > fecha(s.fecha) && t.desde <= d)).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];

// El motivo que se deduce de los datos, con el porqué. Es solo una sugerencia.
export function motivoSugerido(L, d = L.hoy) {
  const { c } = L, s = siniestroAbierto(L, d);
  if (c.tipo === 'baja' && d === L.hoy) return { motivo: 'otro', porque: 'está dado de baja' };
  if (enTaller(L, d, false)) return { motivo: 'taller', porque: 'está en el taller' + (s ? ' (también tiene un siniestro abierto)' : '') };
  if (s) return { motivo: 'choque', porque: 'tiene un siniestro abierto (' + (TIPOS_SINIESTRO.find(x => x[0] === s.tipo) || [0, 'Siniestro'])[1] + ', ' + fdate(fecha(s.fecha)) + ')' };
  const P = papelesVencidos(c, d);
  if (P.length) return { motivo: 'papeles', porque: 'tiene vencido: ' + P.map(x => x.nombre).join(', ') };
  return { motivo: 'sin_chofer', porque: 'no tiene chofer asignado' };
}

// ¿El motivo elegido a mano `e` vale para el día `d`? Solo si el auto siguió parado desde entonces.
function vigente(L, e, d) {
  if (!fecha(e.desde) || e.desde > d) return false;
  if (L.tramos.some(t => t.desde >= e.desde && t.desde <= d && t.id !== e.tramo)) return false;
  for (let x = sumarDias(e.desde, 1); x <= d; x = sumarDias(x, 1)) if (estadoDelDia(L, x) === 'trabajado') return false;
  return true;
}
export function motivoManual(L, d = L.hoy) {
  const e = (L.c.motivosParada || []).filter(x => x && x.motivo && fecha(x.desde) && x.desde <= d).reduce((a, x) => (!a || x.desde >= a.desde ? x : a), null);
  return e && vigente(L, e, d) ? e : null;
}
// El motivo de ese día: el elegido a mano o, si no hay, el sugerido.
export function motivoParada(L, d = L.hoy) {
  const e = motivoManual(L, d);
  if (e) return { motivo: e.motivo, nota: String(e.nota || ''), desde: e.desde, manual: true, porque: '' };
  return Object.assign({ nota: '', desde: '', manual: false }, motivoSugerido(L, d));
}

// El auto con el motivo elegido (no guarda). null si la fecha es futura o anterior a esta parada.
export function autoConMotivo(c, { motivo, nota = '', desde }) {
  const L = lineaDeTiempo(c), ultimo = L.tramos.filter(t => t.desde && t.desde <= L.hoy).pop();
  const nuevo = { desde: fecha(desde), motivo, nota, tramo: ultimo ? ultimo.id : '', cargado: L.hoy };
  if (!vigente(L, nuevo, L.hoy)) return null;
  // Reemplaza lo elegido para esta misma parada desde esa fecha. Lo de antes, y lo de otras paradas, queda.
  const quedan = (c.motivosParada || []).filter(e => !(e && e.desde >= nuevo.desde && vigente(L, e, L.hoy)));
  return Object.assign({}, c, { motivosParada: quedan.concat([nuevo]) });
}
// El auto sin lo elegido a mano para la parada actual (vuelve al sugerido).
export function autoSinMotivo(c) {
  const L = lineaDeTiempo(c);
  return Object.assign({}, c, { motivosParada: (c.motivosParada || []).filter(e => !(e && vigente(L, e, L.hoy))) });
}

/* ---------- El mes ---------- */
// Desde qué día se sabe algo del auto ('' si no hay ningún dato).
function primerDato(L) {
  const { c } = L, compra = fecha(c.fechaCompra);
  const dato = L.tramos.map(t => t.desde).concat(L.taller.map(t => t.desde), fecha(c.disponibleDesde)).filter(Boolean).sort()[0] || '';
  if (!compra) return dato;
  if (dato && compra >= dato) return compra;
  const ref = dato || (fueraDeFlota(c) ? '' : L.hoy);
  if (!ref || days(parse(compra), parse(ref)) > DIAS_COMPRA_A_PRIMER_DATO) return dato;
  // Cobros bastante antes del primer contrato: trabajaba, pero ese contrato no está cargado.
  const limite = sumarDias(ref, -7);
  return de('payments', 'carId', c.id).some(p => fecha(p.fecha) >= compra && fecha(p.fecha) < limite) ? dato : compra;
}
const ultimoDato = L => L.tramos.concat(L.taller).map(t => t.hasta || t.desde).concat(fecha(L.c.disponibleDesde)).filter(Boolean).sort().pop() || '';
export const finDeMes = mes => sumarDias(sumarMes(mes, 1) + '-01', -1);

/* Los días de un auto en `mes` (AAAA-MM). Devuelve null si ese mes no estaba en la flota, { c, sinSalida: true } si se
   vendió o se dio de baja sin fecha y no se sabe si seguía, o { c, desde, hasta, trabajados, parados, sinDatos,
   tallerConChofer, motivos: { clave: { dias, sugeridos } } }. */
export function mesDeAuto(c, mes) {
  const L = lineaDeTiempo(c), compra = fecha(c.fechaCompra), venta = c.vendido ? fecha(c.fechaVenta) : '';
  const salidaIncierta = fueraDeFlota(c) && !venta;
  const tope = [finDeMes(mes), L.hoy].sort()[0], desde = [mes + '-01', compra].sort().pop();
  if (desde > tope) return null;
  const salida = venta || (salidaIncierta ? ultimoDato(L) : L.hoy), hasta = [tope, salida].sort()[0];
  if (desde > hasta) return salidaIncierta ? { c, sinSalida: true } : null;
  const R = { c, desde, hasta, trabajados: 0, parados: 0, sinDatos: 0, tallerConChofer: 0, motivos: {} }, conocido = primerDato(L);
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) {
    const estado = !conocido || d < conocido ? 'sindatos' : estadoDelDia(L, d);
    if (estado === 'sindatos') { R.sinDatos++; continue; }
    if (estado === 'trabajado') { R.trabajados++; continue; }
    const m = motivoParada(L, d), x = R.motivos[m.motivo] || (R.motivos[m.motivo] = { dias: 0, sugeridos: 0 });
    R.parados++; x.dias++;
    if (!m.manual) x.sugeridos++;
    if (conChofer(L, d)) R.tallerConChofer++;
  }
  return R;
}
// El mes de toda la flota: una fila por auto (los más parados primero, los sin datos al final) y los totales.
export function mesDeFlota(mes) {
  const todas = S.cars.map(c => mesDeAuto(c, mes)).filter(Boolean), filas = todas.filter(r => !r.sinSalida);
  const conDatos = r => (r.trabajados + r.parados ? 1 : 0);
  filas.sort((a, b) => conDatos(b) - conDatos(a) || b.parados - a.parados || String(a.c.patente || '').localeCompare(String(b.c.patente || '')));
  const total = { trabajados: 0, parados: 0, sinDatos: 0, tallerConChofer: 0, motivos: {} };
  filas.forEach(r => {
    ['trabajados', 'parados', 'sinDatos', 'tallerConChofer'].forEach(k => { total[k] += r[k]; });
    Object.entries(r.motivos).forEach(([k, m]) => {
      const t = total.motivos[k] || (total.motivos[k] = { dias: 0, sugeridos: 0 });
      t.dias += m.dias; t.sugeridos += m.sugeridos;
    });
  });
  return { filas, total, sinSalida: todas.filter(r => r.sinSalida).map(r => r.c) };
}
// Los meses para elegir: desde el primer dato de la flota hasta el actual, del más nuevo al más viejo (hasta 5 años).
export function mesesConDatos() {
  const actual = iso(today()).slice(0, 7), primero = S.cars.map(c => primerDato(lineaDeTiempo(c))).filter(Boolean).sort()[0] || actual;
  return Array.from({ length: 60 }, (_, i) => sumarMes(actual, -i)).filter((m, i) => !i || m >= primero.slice(0, 7));
}
