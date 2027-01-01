// La nota de los depósitos huérfanos: plata guardada de un chofer que ya no está en la app, o sin chofer. No está en el total de
// depósitos en custodia (depositosEnCustodia, src/calc.js): se avisa aparte, con el mismo texto en todas las pantallas.
import { puedeRevisarDatos } from './roles.js';
import { money } from './utils.js';

const PARA_CORREGIR = 'Para corregir';
// `h`: el `huerfanos` de depositosEnCustodia. Sin plata guardada no hay nota. Al supervisor, Para corregir no le lista los depósitos.
export function textoHuerfanos(h) {
  if (!(h.custodia > 0)) return '';
  const n = h.conSaldo.filter(Boolean).length;
  const quien = [n === 1 ? 'de un chofer que ya no está en la app' : n ? 'de ' + n + ' choferes que ya no están en la app' : '', h.conSaldo.includes('') ? 'sin chofer' : ''].filter(Boolean).join(' y ');
  return 'Además hay ' + money(h.custodia) + ' de depósitos ' + quien + ' (' + (puedeRevisarDatos() ? 'ver ' + PARA_CORREGIR : 'lo revisa un administrador') + ').';
}
// El mismo texto, con "Para corregir" para tocar. Cierra antes la ventana abierta (Patrimonio).
export const notaHuerfanos = h => textoHuerfanos(h).replace(PARA_CORREGIR, '<a class="enlace" onclick="event.stopPropagation();closeModal(true);goMas(\'paracorregir\')">' + PARA_CORREGIR + '</a>');
