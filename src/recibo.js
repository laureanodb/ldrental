import { S } from './state.js';
import { carById, driverName, calc, isContract, saldoAdelantos, seguroPendiente } from './calc.js';
import { money, moneyUSD, fdate, iso, today } from './utils.js';
import { settings } from './settings.js';
import { toast } from './modal.js';
import { METODOS_PAGO } from './constants.js';
import { de } from './memo.js';
import { save } from './data.js';
import { esImputado } from './imputacion-cierre.js';
import { membrete, pies, proximoNumero } from './membrete.js';

const conceptoCobro = (t, p) => esImputado(p) ? 'Alquiler (saldo del contrato)' : ({ alquiler: 'Alquiler semanal', cuota: 'Cuota de financiación', seguro: 'Seguro del auto', multa: 'Multas', adelanto: 'Devolución de adelanto', cargo: 'Otras deudas' })[t] || 'Otro';
const metodoLabel = m => ((METODOS_PAGO.find(x => x[0] === m) || [])[1]) || '';

async function construirRecibo(paymentId) {
  const p = de('payments', 'id', paymentId)[0];
  if (!p) { toast('Cobro no encontrado'); return null; }
  const c = carById(p.carId);
  const chofer = driverName(p.choferId);
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  const numero = p.reciboNumero || proximoNumero('recibo');
  let y = membrete(doc, { titulo: 'Recibo de cobro', numero, fecha: p.fecha });
  const linea = (label, val) => { doc.text(label, 12, y); doc.text(String(val), 60, y); y += 7; };
  linea('Fecha:', fdate(p.fecha));
  linea('Auto:', c ? c.patente : '—');
  linea('Chofer:', chofer || '—');
  // Un cobro repartido (multas, adelanto, otras deudas…) sale en un solo recibo con el desglose.
  const grupo = p.grupoCobro ? S.payments.filter(x => x.grupoCobro === p.grupoCobro) : [p];
  if (grupo.length > 1) {
    linea('Concepto:', 'Cobro aplicado a:');
    grupo.forEach(x => linea('   ' + conceptoCobro(x.tipo, x) + (x.multaIds && x.multaIds.length ? ' (' + x.multaIds.length + ')' : ''), money(x.monto)));
  } else linea('Concepto:', conceptoCobro(p.tipo, p));
  if (metodoLabel(p.metodo)) linea('Método de pago:', metodoLabel(p.metodo));
  if (p.parcial) linea('Tipo:', 'Pago parcial');
  if (p.nota) linea('Nota:', p.nota);
  if (p.pesos) linea('Pagado en pesos:', money(p.pesos) + (p.cotizacion ? ' (dólar a ' + money(p.cotizacion) + ')' : ''));
  y += 4;
  const totalGrupo = grupo.reduce((a, x) => a + (+x.monto || 0), 0);
  doc.setFontSize(13); doc.text('Monto: ' + (p.tipo === 'cuota' ? moneyUSD(p.monto) : money(grupo.length > 1 ? totalGrupo : p.monto)), 12, y);
  y += 14;
  pies(doc, numero);
  const filename = 'recibo-' + numero + '-' + (c ? c.patente : 'auto').replace(/\s/g, '') + '.pdf';
  return { doc, filename, numero, p };
}

// El número queda guardado en el cobro, así el mismo recibo sale siempre con el mismo número.
async function recordarNumero(r) {
  if (!r || !r.p || r.p.reciboNumero) return;
  if ((settings.mesesCerrados || []).includes(String(r.p.fecha || '').slice(0, 7))) return;
  try { await save('payments', Object.assign({}, r.p, { reciboNumero: r.numero })); } catch (e) { /* sin número guardado: no pasa nada */ }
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
        const concepto = p.tipo === 'alquiler' ? 'Alquiler' : p.tipo === 'cuota' ? 'Cuota' : p.tipo === 'seguro' ? 'Seguro' : esImputado(p) ? 'Alquiler (saldo)' : 'Otro';
        const metodo = (METODOS_PAGO.find(x => x[0] === p.metodo) || [0, ''])[1];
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
