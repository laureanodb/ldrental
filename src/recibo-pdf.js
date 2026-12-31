// Dibuja el recibo de cobro. Lo usan la app (recibo.js) y el portal del chofer (portal.js), así sale el mismo PDF.
// No lee el estado de la app ni la base: recibe todo lo que imprime.
import { money, moneyUSD, fdate } from './utils.js';
import { membrete, pies } from './membrete.js';

const concepto = x => x.saldoContrato ? 'Alquiler (saldo del contrato)' : ({ alquiler: 'Alquiler semanal', cuota: 'Cuota de financiación', seguro: 'Seguro del auto', multa: 'Multas', adelanto: 'Devolución de adelanto', cargo: 'Otras deudas' })[x.tipo] || 'Otro';

/* r: { numero, fecha, patente, chofer, tipo, monto, saldoContrato, metodo (ya escrito), parcial, nota, pesos, cotizacion, partes }.
   `partes` ([{ tipo, monto, saldoContrato, multas }]): las de un cobro repartido (multas, adelanto, otras deudas…), que sale
   en un solo recibo con el desglose. Sin número, el recibo sale igual pero sin él.
   `empresa`: los datos del membrete; sin esto, los de los ajustes. */
export function dibujarRecibo(jsPDF, r, empresa) {
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  let y = membrete(doc, { titulo: 'Recibo de cobro', numero: r.numero, fecha: r.fecha }, empresa);
  const linea = (label, val) => { doc.text(label, 12, y); doc.text(String(val), 60, y); y += 7; };
  linea('Fecha:', fdate(r.fecha));
  linea('Auto:', r.patente || '—');
  linea('Chofer:', r.chofer || '—');
  const partes = r.partes || [];
  if (partes.length > 1) {
    linea('Concepto:', 'Cobro aplicado a:');
    partes.forEach(x => linea('   ' + concepto(x) + (x.multas ? ' (' + x.multas + ')' : ''), money(x.monto)));
  } else linea('Concepto:', concepto(r));
  if (r.metodo) linea('Método de pago:', r.metodo);
  if (r.parcial) linea('Tipo:', 'Pago parcial');
  if (r.nota) linea('Nota:', r.nota);
  if (r.pesos) linea('Pagado en pesos:', money(r.pesos) + (r.cotizacion ? ' (dólar a ' + money(r.cotizacion) + ')' : ''));
  y += 4;
  const total = partes.reduce((a, x) => a + (+x.monto || 0), 0);
  doc.setFontSize(13); doc.text('Monto: ' + (r.tipo === 'cuota' ? moneyUSD(r.monto) : money(partes.length > 1 ? total : r.monto)), 12, y);
  pies(doc, r.numero, empresa);
  const auto = (r.patente || 'auto').replace(/\s/g, '');
  return { doc, filename: 'recibo-' + (r.numero ? r.numero + '-' + auto : auto + '-' + r.fecha) + '.pdf' };
}
