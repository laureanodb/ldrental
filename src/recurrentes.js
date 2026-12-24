import { S } from './state.js';
import { activeCars } from './calc.js';
import { save } from './data.js';
import { iso, today } from './utils.js';
import { toast } from './modal.js';
import { hayGastoDelMes, idEstimado, idRecurrente } from './gastos-vigentes.js';

const GATE_KEY = 'flota-recurrentes-fecha';

// También los que esperan aprobación: si no, se volvería a crear otro cada día.
const todos = () => S.gastos.concat((S.pendientes || {}).gastos || []);
// Los automáticos llevan id fijo y se guardan con soloSiFalta: si otro celular ya lo creó (y quizás alguien le
// corrigió el importe), queda el que está. Solo se crea el del mes en curso: los meses faltantes los avisa "Revisar datos".
async function generarSiFalta(c, categoria, monto) {
  if (!monto) return false;
  if (categoria === 'seguro' && (c.seguroPaga || 'empresa') === 'chofer') return false;
  const mes = iso(today()).slice(0, 7);
  if (hayGastoDelMes(todos(), c.id, categoria, mes)) return false;
  const g = { id: idEstimado(c.id, categoria, mes), carId: c.id, categoria, fecha: iso(today()), costo: monto, descripcion: 'Generado automáticamente', generadoAuto: true, mesCorresponde: mes };
  // Seguro que la empresa paga y le cobra al chofer: queda como cargo a su nombre.
  if (categoria === 'seguro' && c.seguroPaga === 'recupera' && c.choferId) { g.recuperaDe = c.choferId; g.descripcion = 'Generado automáticamente · a cobrar al chofer'; }
  return save('gastos', g, { soloSiFalta: true });
}
async function generarSiFaltaGeneral(r) {
  if (r.activo === false || !r.montoMensual) return false;
  const mes = iso(today()).slice(0, 7);
  const yaExiste = todos().some(g => !g.carId && g.recurrenteId === r.id && (g.fecha || '').slice(0, 7) === mes && g.generadoAuto);
  if (yaExiste) return false;
  return save('gastos', { id: idRecurrente(r.id, mes), carId: '', categoria: r.categoria, fecha: iso(today()), costo: +r.montoMensual, descripcion: r.nombre + ' (generado automáticamente)', generadoAuto: true, recurrenteId: r.id }, { soloSiFalta: true });
}
export async function generarGastosRecurrentes() {
  try { if (localStorage.getItem(GATE_KEY) === iso(today())) return; } catch (e) {}
  let n = 0;
  for (const c of activeCars()) {
    if (await generarSiFalta(c, 'seguro', +c.seguroMensual || 0)) n++;
    if (await generarSiFalta(c, 'patente', +c.patenteMensual || 0)) n++;
  }
  for (const r of S.gastosrecurrentes) {
    if (await generarSiFaltaGeneral(r)) n++;
  }
  try { localStorage.setItem(GATE_KEY, iso(today())); } catch (e) {}
  if (n) toast(n + ' gasto' + (n === 1 ? '' : 's') + ' recurrente' + (n === 1 ? '' : 's') + ' generado' + (n === 1 ? '' : 's') + ' automáticamente');
}
