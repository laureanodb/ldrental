import { S, sb } from './state.js';
import { carById, driverName, calc, isContract, saldoAdelantos, seguroPendiente } from './calc.js';
import { money, moneyUSD, fdate, iso, today } from './utils.js';
import { settings } from './settings.js';
import { toast } from './modal.js';
import { nombreMetodo } from './constants.js';
import { de } from './memo.js';
import { save, putLocal } from './data.js';
import { pagaSaldoAlquiler } from './imputacion-cierre.js';
import { membrete, pies, proximoNumero } from './membrete.js';
import { dibujarRecibo } from './recibo-pdf.js';

const ESPERA_BASE = 3000; // con mala señal no se demora el recibo: sale como sin conexión

// El número que tiene la base para ese cobro, o '' si no tiene o no se pudo leer (ver sql/fase_recibos_numeracion.sql).
async function numeroEnLaBase(id) {
  if (!sb || navigator.onLine === false) return '';
  let reloj;
  try {
    const r = await Promise.race([
      sb.from('payments').select('id,data').eq('id', id).maybeSingle(),
      new Promise(ok => { reloj = setTimeout(() => ok(null), ESPERA_BASE); }),
    ]);
    return (r && !r.error && r.data && r.data.data && r.data.data.reciboNumero) || '';
  } catch (e) { return ''; } finally { clearTimeout(reloj); }
}
// Lo anota solo en este celular: en la base ya está.
function anotarEnEsteCelular(id, numero) {
  const p = de('payments', 'id', id)[0];
  if (p && p.reciboNumero !== numero) putLocal('payments', Object.assign({}, p, { reciboNumero: numero }));
}
/* El número del recibo: el guardado en el cobro; si no está, el que asignó la base; y si tampoco (falta aplicar la
   migración, no hay conexión o el cobro todavía no subió), el del contador de los ajustes, que después hay que guardar. */
async function numeroDelRecibo(p) {
  if (p.reciboNumero) return { numero: p.reciboNumero };
  const numero = await numeroEnLaBase(p.id);
  if (numero) { anotarEnEsteCelular(p.id, numero); return { numero }; }
  return { numero: proximoNumero('recibo'), guardar: true };
}

async function construirRecibo(paymentId) {
  const p = de('payments', 'id', paymentId)[0];
  if (!p) { toast('Cobro no encontrado'); return null; }
  const c = carById(p.carId);
  const { jsPDF } = await import('jspdf');
  const { numero, guardar } = await numeroDelRecibo(p);
  const parte = x => ({ tipo: x.tipo, monto: x.monto, saldoContrato: pagaSaldoAlquiler(x), multas: (x.multaIds || []).length });
  const { doc, filename } = dibujarRecibo(jsPDF, Object.assign(parte(p), {
    numero, fecha: p.fecha, patente: c ? c.patente : '', chofer: driverName(p.choferId), metodo: nombreMetodo(p.metodo),
    parcial: p.parcial, nota: p.nota, pesos: p.pesos, cotizacion: p.cotizacion,
    partes: p.grupoCobro ? S.payments.filter(x => x.grupoCobro === p.grupoCobro).map(parte) : [],
  }));
  return { doc, filename, numero, guardar, p };
}

// El número queda guardado en el cobro, así el mismo recibo sale siempre con el mismo número.
async function recordarNumero(r) {
  if (!r || !r.p || !r.guardar) return;
  if ((settings.mesesCerrados || []).includes(String(r.p.fecha || '').slice(0, 7))) return;
  try {
    if (!(await save('payments', Object.assign({}, r.p, { reciboNumero: r.numero })))) return;
    // Si la base le puso otro (el recibo salió sin poder leerla), vale el de la base.
    const numero = await numeroEnLaBase(r.p.id);
    if (!numero || numero === r.numero) return;
    anotarEnEsteCelular(r.p.id, numero);
    toast('El recibo quedó con el número ' + numero + ': volvé a generarlo antes de entregarlo.', 'error');
  } catch (e) { /* sin número guardado: no pasa nada */ }
}
export async function reciboPDF(paymentId) {
  try {
    const r = await construirRecibo(paymentId);
    if (!r) return;
    r.doc.save(r.filename);
    recordarNumero(r);
    toast('Recibo generado');
  } catch (e) {
    toast('No se pudo generar el recibo: ' + ((e && e.message) || 'error'));
  }
}
export async function estadoCuentaPDF(driverId) {
  try {
    const d = de('drivers', 'id', driverId)[0];
    if (!d) { toast('Chofer no encontrado'); return; }
    const t0 = today();
    const desde = iso(new Date(t0.getFullYear(), t0.getMonth(), 1));
    const hasta = iso(t0);
    const pagos = de('payments', 'choferId', driverId).filter(p => p.choferId === driverId && p.fecha >= desde && p.fecha <= hasta).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const margin = 15, width = 210 - margin * 2;
    const numero = proximoNumero('estado');
    let y = membrete(doc, { titulo: 'Estado de cuenta', numero });
    doc.setFontSize(12); doc.text('Estado de cuenta — ' + d.nombre, margin, y); y += 7;
    doc.setFontSize(9); doc.setTextColor(120); doc.text('Período: ' + fdate(desde) + ' al ' + fdate(hasta), margin, y); doc.setTextColor(0); y += 9;
    doc.setFontSize(10);
    if (!pagos.length) { doc.text('Sin pagos registrados en el período.', margin, y); y += 8; }
    else {
      doc.text('Fecha', margin, y); doc.text('Concepto', margin + 30, y); doc.text('Método', margin + 100, y); doc.text('Monto', margin + width - 25, y); y += 5;
      doc.setDrawColor(200); doc.line(margin, y, margin + width, y); y += 5;
      let totalARS = 0, totalUSD = 0;
      pagos.forEach(p => {
        if (y > 270) { doc.addPage(); y = 20; }
        const concepto = p.tipo === 'alquiler' ? 'Alquiler' : p.tipo === 'cuota' ? 'Cuota' : p.tipo === 'seguro' ? 'Seguro' : pagaSaldoAlquiler(p) ? 'Alquiler (saldo)' : 'Otro';
        const metodo = nombreMetodo(p.metodo);
        const monto = p.tipo === 'cuota' ? moneyUSD(p.monto) : money(p.monto);
        if (p.tipo === 'cuota') totalUSD += (+p.monto || 0); else totalARS += (+p.monto || 0);
        doc.text(fdate(p.fecha), margin, y); doc.text(concepto, margin + 30, y); doc.text(metodo, margin + 100, y); doc.text(monto, margin + width - 25, y); y += 6;
      });
      y += 3; doc.line(margin, y, margin + width, y); y += 7;
      doc.setFontSize(11); doc.text('Total pagado en el período: ' + money(totalARS) + (totalUSD ? ' + ' + moneyUSD(totalUSD) : ''), margin, y); y += 8;
    }
    // Deuda separada por moneda: alquiler en pesos, cuotas de financiación en dólares y seguro en pesos.
    const autos = de('cars', 'choferId', driverId).filter(c => c.choferId === driverId && isContract(c));
    const debtUSD = autos.filter(c => c.tipo === 'financiado').reduce((a, c) => a + calc(c).debt, 0);
    const debtARS = autos.filter(c => c.tipo !== 'financiado').reduce((a, c) => a + calc(c).debt, 0) + saldoAdelantos(driverId);
    const seguro = seguroPendiente(driverId);
    doc.setFontSize(11);
    if (debtUSD) { doc.text('Deuda de cuotas: ' + moneyUSD(debtUSD), margin, y); y += 7; }
    if (debtARS || !debtUSD) { doc.text((debtUSD ? 'Otras deudas: ' : 'Deuda actual: ') + money(debtARS), margin, y); y += 7; }
    if (seguro) { doc.text('Seguro a pagar: ' + money(seguro), margin, y); y += 7; }
    y += 3;
    doc.setFontSize(8); doc.setTextColor(140); doc.text('Comprobante generado por ' + (settings.companyName || 'LD Rental'), margin, y);
    pies(doc, numero);
    doc.save('estado-cuenta-' + d.nombre.replace(/\s+/g, '-').toLowerCase() + '-' + hasta + '.pdf');
    toast('Estado de cuenta generado');
  } catch (e) {
    toast('No se pudo generar el estado de cuenta: ' + ((e && e.message) || 'error'));
  }
}
export async function reciboCompartir(paymentId) {
  try {
    const r = await construirRecibo(paymentId);
    if (!r) return;
    recordarNumero(r);
    if (navigator.share && navigator.canShare) {
      const blob = r.doc.output('blob');
      const file = new File([blob], r.filename, { type: 'application/pdf' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Recibo de cobro', text: r.filename });
        return;
      }
    }
    r.doc.save(r.filename);
    toast('Tu navegador no permite compartir directo: se descargó el recibo, adjuntalo desde WhatsApp.');
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    toast('No se pudo compartir el recibo: ' + ((e && e.message) || 'error'));
  }
}
