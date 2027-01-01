// Avisos del historial de autos de un chofer: dos autos al mismo tiempo, dos períodos que se pisan en el mismo auto y
// fecha de ingreso posterior al primer auto. Solo lectura y sin DOM. Los usan la ficha del chofer y revisar-datos.js.
import { fdate } from './utils.js';
import { asignacionesDeAuto } from './asignaciones.js';
import { fechaValida } from './revisar-datos.js';

const FIN = '9999-12-31';
const rango = t => fdate(t.desde) + ' – ' + (t.hasta ? fdate(t.hasta) : 'actual');

// Map de choferId a sus períodos en todos los autos, del más viejo al más nuevo. `tramosDe`: los tramos de un auto.
// `compara` es false en los que no se miran para "dos autos al mismo tiempo", porque es normal o no se sabe:
// reemplazo temporal, financiado (lo está comprando), auto vendido y tramo de otro chofer que quedó abierto (ya se avisa).
export function periodosPorChofer(cars, tramosDe = asignacionesDeAuto) {
  const por = new Map();
  const temporales = new Set((cars || []).filter(c => c.reemplazoTemporalActivo && c.reemplazoTemporalCarId).map(c => c.reemplazoTemporalCarId));
  (cars || []).forEach(c => {
    const financiados = new Set((c.historialChoferes || []).map((h, i) => h && h.tipoContrato === 'financiado' && (h.id || c.id + ':h' + i)).filter(Boolean));
    tramosDe(c).forEach(a => {
      if (!fechaValida(a.desde) || (a.hasta && (!fechaValida(a.hasta) || a.hasta < a.desde))) return; // ya sale en "Fechas"
      const activa = a.estado === 'activa';
      const compara = activa ? c.tipo !== 'financiado' && !c.vendido && !c.esReemplazoTemporalDe && !temporales.has(c.id) : Boolean(a.hasta) && !financiados.has(a.id);
      const p = { carId: c.id, patente: c.patente || 'Auto', desde: a.desde, hasta: a.hasta || '', compara, alquilerActual: activa && c.tipo === 'alquiler' };
      por.set(a.choferId, (por.get(a.choferId) || []).concat([p]));
    });
  });
  por.forEach(L => L.sort((a, b) => a.desde.localeCompare(b.desde) || (a.hasta || FIN).localeCompare(b.hasta || FIN)));
  return por;
}

/* Avisos de un chofer, con sus períodos: [{ tipo, texto, dosActuales? }].
   tipo: 'autos' | 'mismoauto' | 'ingreso'. dosActuales: los dos son alquileres en curso.
   Devolver un auto y recibir otro el mismo día está bien. Un ingreso anterior al primer auto, también. */
export function avisosHistorial(d, periodos = []) {
  const out = [];
  periodos.forEach((a, i) => periodos.slice(i + 1).forEach(b => {
    const fin = [a.hasta || FIN, b.hasta || FIN].sort()[0];
    if (b.desde >= fin || a.desde >= (b.hasta || FIN)) return;
    if (a.carId === b.carId) out.push({ tipo: 'mismoauto', texto: 'Tiene dos períodos que se pisan en ' + a.patente + ': ' + rango(a) + ' y ' + rango(b) });
    else if (a.compara && b.compara) {
      out.push({ tipo: 'autos', dosActuales: a.alquilerActual && b.alquilerActual,
        texto: 'Tiene dos autos al mismo tiempo: ' + a.patente + ' y ' + b.patente + ' desde el ' + fdate(b.desde) + (fin === FIN ? '' : ' hasta el ' + fdate(fin)) });
    }
  }));
  const primero = periodos[0];
  if (primero && fechaValida(d.fechaIngreso) && d.fechaIngreso > primero.desde) {
    out.push({ tipo: 'ingreso', texto: 'La fecha de ingreso (' + fdate(d.fechaIngreso) + ') es posterior a su primer auto (' + fdate(primero.desde) + ')' });
  }
  return out;
}
