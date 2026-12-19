// Recordatorio de pago por WhatsApp: arma el mensaje con lo que debe, las semanas de atraso y el
// link a su portal, y abre WhatsApp. Lo manda la persona: la app no envía nada sola.
import { money, moneyUSD, num1 } from './utils.js';
import { calc, isContract, deudaPorTipo } from './calc.js';
import { telWa } from './telefono.js';
import { urlPortal, linkVencido } from './forms/portal-ajustes.js';

// "Tenés pendiente $X: alquiler $A (2 semanas de atraso), multas $B (5 semanas de atraso)."
const sem = w => (w >= 1 ? ' (' + num1(w) + (w < 2 ? ' semana' : ' semanas') + ' de atraso)' : '');
function deudaTexto(d, c, i, mon) {
  const t = d ? deudaPorTipo(d.id) : null;
  const nombres = { alquiler: 'alquiler', multas: 'multas', adelantos: 'adelantos', seguro: 'seguro', otras: 'otras deudas' };
  const partes = t ? Object.keys(nombres).filter(k => t[k] > 0).map(k => nombres[k] + ' ' + money(t[k]) + sem(t.atraso[k])) : [];
  if (c && c.tipo === 'financiado') {
    if (!c.registrarPagosEnApp) return t && t.ars > 0 ? 'Tenés pendiente ' + money(t.ars) + ' (' + partes.join(', ') + '). ' : '';
    const cuota = i && i.debt > 0 ? 'Tenés pendiente ' + mon(i.debt) + ' de cuotas' + sem(i.late) + '. ' : '';
    return cuota + (t && t.ars > 0 ? 'Además, en pesos: ' + money(t.ars) + ' (' + partes.join(', ') + '). ' : '');
  }
  if (!t || t.ars <= 0) return i && i.debt > 0 ? 'Tenés pendiente ' + mon(i.debt) + sem(i.late) + '. ' : '';
  return 'Tenés pendiente ' + money(t.ars) + (partes.length > 1 ? ': ' + partes.join(', ') : sem(t.late)) + '. ';
}
export function mensajeRecordatorio(d, c) {
  const i = c && isContract(c) ? calc(c) : null;
  const mon = c && c.tipo === 'financiado' ? moneyUSD : money;
  const nombre = String((d && d.nombre) || '').split(' ')[0];
  const portal = d && d.portalToken && !linkVencido(d) ? urlPortal(d) : '';
  const t = d ? deudaPorTipo(d.id) : null;
  const que = c && c.tipo === 'financiado' && c.registrarPagosEnApp ? 'la cuota' : !t || t.alquiler > 0 ? 'el alquiler' : 'lo que tenés pendiente';
  return 'Hola ' + nombre + ', te escribo por ' + que + (c && c.patente ? (que === 'lo que tenés pendiente' ? ' con el auto ' : ' del auto ') + c.patente : '') + '. ' +
    deudaTexto(d, c, i, mon) +
    (portal ? 'En tu portal ves el detalle y los datos para pagar: ' + portal + ' ' : '') + '¿Cuándo podés pasar a abonarlo? Gracias.';
}
// Link wa.me listo para abrir (vacío si el chofer no tiene teléfono).
export function linkRecordatorio(d, c) {
  const tel = d && telWa(d.tel);
  return tel ? 'https://wa.me/' + tel + '?text=' + encodeURIComponent(mensajeRecordatorio(d, c)) : '';
}
