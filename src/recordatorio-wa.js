// Recordatorio de pago por WhatsApp: arma el mensaje con lo que debe, las semanas de atraso y el
// link a su portal, y abre WhatsApp. Lo manda la persona: la app no envía nada sola.
import { money, moneyUSD, num1 } from './utils.js';
import { calc, isContract, deudaPorTipo } from './calc.js';
import { telWa } from './telefono.js';
import { urlPortal, linkVencido } from './forms/portal-ajustes.js';
import { textoRecordatorio } from '../supabase/functions/_shared/recordatorio.js';

// El texto es el mismo que usa el bot de WhatsApp en "atrasados".
export function mensajeRecordatorio(d, c) {
  return textoRecordatorio({
    nombre: d && d.nombre, patente: c && c.patente,
    financiado: Boolean(c && c.tipo === 'financiado'), registraPagos: Boolean(c && c.registrarPagosEnApp),
    t: d ? deudaPorTipo(d.id) : null, cuota: c && isContract(c) ? calc(c) : null,
    portal: d && d.portalToken && !linkVencido(d) ? urlPortal(d) : '',
  }, { money, moneyUSD, num1 });
}
// Link wa.me listo para abrir (vacío si el chofer no tiene teléfono).
export function linkRecordatorio(d, c) {
  const tel = d && telWa(d.tel);
  return tel ? 'https://wa.me/' + tel + '?text=' + encodeURIComponent(mensajeRecordatorio(d, c)) : '';
}
