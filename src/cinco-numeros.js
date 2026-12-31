// Los cinco números clave de Inicio. La ocupación es ocupacionFlota (calc.js); acá están los otros cuatro, armados con las
// cuentas que ya usa la app. Los usan Inicio (views/panel.js) y el detalle de cada número (forms/detalle-total.js).
import { S } from './state.js';
import { settings } from './settings.js';
import { iso, today } from './utils.js';
import { activeCars, activeDrivers, deudaDeChoferes, ocupacionFlota, resultadoPorMes } from './calc.js';
import { asignacionesDeChofer } from './asignaciones.js';
import { cajaChicaLeida, saldosAFavor, totalCajaChica } from './forms/caja-chica.js';

const mesActual = () => iso(today()).slice(0, 7);
const porNombre = (a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''));

// Choferes activos con auto y cuáles deben, con el mismo "atrasado" que Inicio y Cobros (deudaDeChoferes).
// `otros`: los que también deben pero no entran en el porcentaje (sin auto o inactivos).
export function choferesAtrasados() {
  const conAuto = new Set(activeCars().map(c => c.choferId).filter(Boolean));
  const activos = activeDrivers().filter(d => !d.prospecto && conAuto.has(d.id)), ids = new Set(activos.map(d => d.id));
  const { deudores } = deudaDeChoferes(), atrasados = deudores.filter(x => ids.has(x.d.id)), deben = new Set(atrasados.map(x => x.d.id));
  return { activos, atrasados, alDia: activos.filter(d => !deben.has(d.id)).sort(porNombre), otros: deudores.length - atrasados.length,
    pct: activos.length ? Math.round(atrasados.length / activos.length * 100) : null };
}

// Lo que quedó en el mes (el mismo Resultado de Inicio y de Resultado por mes) dividido por los autos activos, trabajen o no.
// `promedio` tiene la forma de un resultado (netoHtml), o es null si no hay autos activos.
export function gananciaPorAuto() {
  const mes = mesActual(), R = resultadoPorMes().meses.get(mes) || null, autos = ocupacionFlota().flota.length;
  const quedo = R ? R.quedo : { neto: 0, incompleto: '', enUSD: { neto: 0, incompleto: '' } };
  const entre = n => (n == null ? null : n / autos);
  return { mes, R, autos, quedo, promedio: autos ? { neto: entre(quedo.neto), incompleto: quedo.incompleto, enUSD: { neto: entre(quedo.enUSD.neto), incompleto: quedo.enUSD.incompleto } } : null };
}

// Cuándo se fue un chofer inactivo: el día de su liquidación final, lo único que guarda la fecha. '' si no se sabe: se marcó
// inactivo a mano, o la liquidación es de una etapa anterior (después volvió a tener un auto).
export function fechaBaja(d) {
  const L = d.liquidacion;
  if (!d.inactivo || !L || L.estado !== 'cerrada' || !/^\d{4}-\d{2}-\d{2}$/.test(L.fecha || '')) return '';
  return asignacionesDeChofer(d.id).some(a => a.desde > L.fecha) ? '' : L.fecha;
}
export function choferesQueSeFueron() {
  const mes = mesActual(), bajas = S.drivers.filter(d => d.inactivo && !d.prospecto).map(d => ({ d, fecha: fechaBaja(d) }));
  return { delMes: bajas.filter(x => x.fecha.startsWith(mes)).sort((a, b) => b.fecha.localeCompare(a.fecha)), sinFecha: bajas.filter(x => !x.fecha).map(x => x.d).sort(porNombre) };
}

// Plata disponible (la que se anota en Patrimonio) + caja chica. Si la plata disponible nunca se cargó, `disponible` y `total`
// son null: no se muestra una caja a medias. `leida`: false si los movimientos de la caja chica no se pudieron leer.
export function cajaTotal() {
  const v = settings.patrimonioCaja, disponible = v == null || v === '' ? null : +v || 0, chica = totalCajaChica();
  return { disponible, chica, personas: saldosAFavor(), leida: cajaChicaLeida(), total: disponible == null ? null : disponible + chica };
}
