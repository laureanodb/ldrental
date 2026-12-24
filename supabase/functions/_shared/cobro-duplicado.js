// Cuándo un pago ya está cargado: la única regla. La usan Registrar cobro, el comprobante del portal, el cobro repartido,
// la importación de pagos, el cruce con el banco y el bot. JavaScript puro, sin dependencias.
//   1) Mismo número de operación (sin distinguir mayúsculas ni signos) o el mismo archivo: es la misma transferencia.
//   2) Mismo monto, fecha y chofer: puede ser un pago real repetido, así que solo se avisa.
import { esCobroConDeposito, esPagoODevolucion } from './depositos.js';

export const refLimpia = r => String(r || '').replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 40);
const refComparable = r => refLimpia(r).toLowerCase().replace(/[^a-z0-9]/g, '');
const sirve = r => r.length >= 4 && !/^0+$/.test(r);

/* ---------- El número de operación escrito en la nota ----------
   Los cobros viejos y los repartidos lo tienen solo ahí: "Op. 123", "operación nro 123", "comprobante: 123"… */
const NOMBRADA = /(?:^|[^a-z0-9])(?:op|operacion|comprobante|transaccion)[\s.:#]+(?:(?:n|nro|num|numero)[\s.:#°º]+)?(?=([^·,;|\n]+))/g;
const esFechaOMonto = w => /^\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?$/.test(w) || /^\d{1,3}(\.\d{3})+$/.test(w) || w.startsWith('$');
const cifras = s => s.replace(/\D/g, '').length;
function refsDeNota(nota) {
  const original = String(nota || '').trim();
  if (!original) return [];
  const out = [];
  const suelta = (original.match(/\bOp\. (\S+)/) || [])[1];
  if (/^\S*\d{8,}\S*$/.test(original)) out.push(original); // la nota es solo el número
  let conEspacios = false;
  for (const m of original.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().matchAll(NOMBRADA)) {
    const palabras = m[1].trim().split(/\s+/);
    const corte = palabras.findIndex(w => !/\d/.test(w) || esFechaOMonto(w));
    const numeros = corte < 0 ? palabras : palabras.slice(0, corte);
    if (numeros.length && cifras(numeros.join('')) >= 4) {
      out.push(numeros.join('')); // "1234 5678" es un solo número…
      if (refComparable(numeros[0]).length >= 6) out.push(numeros[0]); // …pero "123456 2 cuotas" no
      else if (numeros.length > 1) conEspacios = true;
    } else if (corte === 0 && palabras.length === 2 && cifras(palabras[1]) >= 4 && palabras[0].length <= 4 && !esFechaOMonto(palabras[0]) && !esFechaOMonto(palabras[1])) out.push(palabras.join('')); // "AB 1234"
  }
  if (suelta && !conEspacios) out.push(suelta);
  return out.map(refComparable).filter(sirve);
}
// Todos los números de operación de un cobro, o de lo que se está por cargar ({ ref, nota }).
const memoria = new WeakMap();
export function refsDeCobro(p) {
  const ref = p.comprobanteRef || p.ref || '', m = memoria.get(p);
  if (m && m.ref === ref && m.nota === p.nota) return m.refs;
  const refs = [...new Set([refComparable(ref)].filter(sirve).concat(refsDeNota(p.nota)))];
  memoria.set(p, { ref, nota: p.nota, refs });
  return refs;
}
export const mismaOperacion = (a, b) => { const B = refsDeCobro(b); return B.length > 0 && refsDeCobro(a).some(r => B.includes(r)); };

/* ---------- Qué hay cargado ---------- */

// Los cobros más la plata que entró como depósito o semana adelantada (una transferencia puede estar cargada ahí).
export function cobrosCargados(payments, depositos) {
  return (payments || []).concat((depositos || []).filter(d => +d.monto > 0 && !d.paymentId && (esPagoODevolucion(d) || d.tipo === 'semana_adelantada'))
    .map(d => Object.assign({}, d, { choferId: d.driverId, deDeposito: true })));
}
const delMismoDia = (p, x) => p.choferId === x.choferId && String(p.fecha || '').slice(0, 10) === x.fecha;
const mismoMontoFechaChofer = (p, x) => !esCobroConDeposito(p) && delMismoDia(p, x) && Math.abs((+p.monto || 0) - (+x.monto || 0)) < 0.01;
// Un cobro repartido son varios registros de una sola transferencia: se mira (y se muestra) por el total.
function conTotal(pagos, p) {
  const G = p.grupoCobro ? pagos.filter(q => q.grupoCobro === p.grupoCobro && !esCobroConDeposito(q)) : [];
  if (G.length < 2 || new Set(G.map(q => q.tipo === 'cuota')).size > 1) return p; // no se suman dólares con pesos
  return Object.assign({}, p, { monto: G.reduce((a, q) => a + (+q.monto || 0), 0), partes: G.length });
}

/* `pagos`: de cobrosCargados. `x`: { monto, fecha, choferId, ref, nota, archivo } de lo que se quiere cargar.
   Devuelve null o { pago, porRef }: porRef = es la misma transferencia (por el número o por el archivo). */
export function buscarCobroDuplicado(pagos, x) {
  const mismo = (refsDeCobro(x).length > 0 && pagos.find(p => mismaOperacion(p, x))) ||
    (x.archivo && pagos.find(p => (p.files || []).some(f => f && f.id === x.archivo)));
  if (mismo) return { pago: conTotal(pagos, mismo), porRef: true };
  const igual = pagos.find(p => mismoMontoFechaChofer(p, x)) ||
    pagos.filter(p => p.grupoCobro && delMismoDia(p, x)).map(p => conTotal(pagos, p)).find(p => p.partes && mismoMontoFechaChofer(p, x));
  return igual ? { pago: igual, porRef: false } : null;
}
