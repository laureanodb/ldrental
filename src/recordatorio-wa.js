// Recordatorio de pago por WhatsApp: arma el mensaje con lo que debe, las semanas de atraso y el
// link a su portal, y abre WhatsApp. Lo manda la persona: la app no envía nada sola.
import { money, moneyUSD, num1 } from './utils.js';
import { calc, isContract, deudaPorTipo } from './calc.js';
import { telWa } from './telefono.js';
import { urlPortal, linkVencido } from './forms/portal-ajustes.js';

// "Tenés pendiente $X (alquiler $A, multas $B…) (N semanas de atraso)."
function deudaTexto(d, c, i, mon) {
  const t = d ? deudaPorTipo(d.id) : null;
  const partes = t ? [['alquiler', t.alquiler], ['multas', t.multas], ['adelantos', t.adelantos], ['seguro', t.seguro], ['otras deudas', t.otras]].filter(x => x[1] > 0) : [];
  const atraso = i && i.late >= 1 ? ' (' + num1(i.late) + (i.late < 2 ? ' semana' : ' semanas') + ' de atraso)' : '';
  if (c && c.tipo === 'financiado') {
    const cuota = i && i.debt > 0 ? 'Tenés pendiente ' + mon(i.debt) + ' de cuotas' + atraso + '. ' : '';
    const resto = t && t.ars > 0 ? 'Además, en pesos: ' + money(t.ars) + (partes.length ? ' (' + partes.map(x => x[0] + ' ' + money(x[1])).join(', ') + ')' : '') + '. ' : '';
    return cuota + resto;
  }
  if (!t || t.ars <= 0) return i && i.debt > 0 ? 'Tenés pendiente ' + mon(i.debt) + atraso + '. ' : '';
  return 'Tenés pendiente ' + money(t.ars) + (partes.length > 1 || (partes[0] && partes[0][0] !== 'alquiler') ? ' (' + partes.map(x => x[0] + ' ' + money(x[1])).join(', ') + ')' : '') + atraso + '. ';
}
export function mensajeRecordatorio(d, c) {
  const i = c && isContract(c) ? calc(c) : null;
  const mon = c && c.tipo === 'financiado' ? moneyUSD : money;
  const nombre = String((d && d.nombre) || '').split(' ')[0];
  const portal = d && d.portalToken && !linkVencido(d) ? urlPortal(d) : '';
  const que = c && c.tipo === 'financiado' ? 'la cuota' : 'el alquiler';
  return 'Hola ' + nombre + ', te escribo por ' + que + (c && c.patente ? ' del auto ' + c.patente : '') + '. ' +
    deudaTexto(d, c, i, mon) +
    (portal ? 'En tu portal ves el detalle y los datos para pagar: ' + portal + ' ' : '') + '¿Cuándo podés pasar a abonarlo? Gracias.';
}
// Link wa.me listo para abrir (vacío si el chofer no tiene teléfono).
export function linkRecordatorio(d, c) {
  const tel = d && telWa(d.tel);
  return tel ? 'https://wa.me/' + tel + '?text=' + encodeURIComponent(mensajeRecordatorio(d, c)) : '';
}
