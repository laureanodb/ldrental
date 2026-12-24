// Cobro a partir de la foto o el PDF de un comprobante mandado por WhatsApp: reglas puras, sin red ni base.
// Las usa whatsapp-webhook. JavaScript puro, sin dependencias, para poder testearlas.
import { fechaReal } from './gasto-foto.js';
import { esCobroConDeposito } from './depositos.js';

const sinAcentos = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const espacios = s => String(s || '').replace(/\s+/g, ' ').trim();
const digitos = s => String(s || '').replace(/\D/g, '');
const recortar = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const METODOS = { t: 'transferencia', m: 'mercadopago', e: 'efectivo', c: 'credito' };

/* ---------- De qué chofer es ---------- */

const CONECTORES = ['de', 'del', 'la', 'las', 'los', 'da', 'di'];
export const palabrasDeNombre = s => sinAcentos(s).split(/[^a-z]+/).filter(w => w.length > 1 && !CONECTORES.includes(w));

// Cantidad de letras cambiadas, de más o de menos entre dos palabras.
function distancia(a, b) {
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j++) nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    fila = nueva;
  }
  return fila[b.length];
}
// 1 si son iguales, 0,9 si difieren en una letra (dos en las largas), 0 si no se parecen.
function parecido(a, b) {
  if (a === b) return 1;
  const n = Math.min(a.length, b.length);
  return n >= 5 && distancia(a, b) <= (n >= 8 ? 2 : 1) ? 0.9 : 0;
}
// Coincidencias entre dos listas de palabras, sin importar el orden ni usar dos veces la misma: primero las iguales.
function comparar(A, B) {
  let faltan = A.slice(), puntos = 0, aciertos = 0;
  const libres = B.slice();
  for (const nivel of [1, 0.9]) {
    faltan = faltan.filter(a => {
      const i = libres.findIndex(b => parecido(a, b) === nivel);
      if (i < 0) return true;
      libres.splice(i, 1); puntos += nivel; aciertos++;
      return false;
    });
  }
  return { puntos, aciertos };
}
/* Es la misma persona si coinciden dos palabras o más y no queda ninguna sin par del lado más corto:
   "PEREZ JUAN CARLOS" es Juan Pérez, pero no Juan Carlos Gómez. */
function mismoNombre(A, B) {
  const { aciertos } = comparar(A, B);
  return aciertos >= 2 && aciertos === Math.min(A.length, B.length);
}
function mejores(choferes, palabras) {
  const L = choferes.map(d => ({ d, p: comparar(palabras, palabrasDeNombre(d.nombre)).puntos })).filter(x => x.p > 0);
  const max = Math.max(0, ...L.map(x => x.p));
  return { choferes: L.filter(x => x.p === max).map(x => x.d), puntos: max };
}
// Compara por CUIT, o por el DNI que lleva adentro.
function mismoDocumento(d, documento) {
  const c = digitos(documento), dni = digitos(d.dni), cuit = digitos(d.cuit);
  if (c.length === 11) return cuit === c || (dni.length >= 7 && c.slice(2, 10) === dni.padStart(8, '0'));
  return (c.length === 7 || c.length === 8) && (dni === c || (cuit.length === 11 && cuit.slice(2, 10) === c.padStart(8, '0')));
}
export function esElPagador(d, pago) {
  return mismoDocumento(d, pago.cuit) || mismoNombre(palabrasDeNombre(pago.pagador || pago.cuenta), palabrasDeNombre(d.nombre));
}
/* `palabras`: las del texto que acompaña al archivo que pueden ser un nombre; mandan sobre lo leído.
   Devuelve { chofer, posibles }: `chofer` si hay uno solo y es claro; si no, los `posibles` para elegir. */
export function elegirChofer({ choferes, palabras, pago }) {
  const porDocumento = choferes.filter(d => mismoDocumento(d, pago.cuit));
  const nombre = palabrasDeNombre(pago.pagador || pago.cuenta);
  const cercanos = mejores(choferes, nombre).choferes;
  const claros = porDocumento.length ? porDocumento : cercanos.filter(d => mismoNombre(nombre, palabrasDeNombre(d.nombre)));
  const leido = claros.length === 1 ? claros[0] : null;

  const t = mejores(choferes, palabras);
  if (t.choferes.length) {
    if (leido && t.choferes.includes(leido)) return { chofer: leido, posibles: [] };
    // Una sola palabra apenas parecida no alcanza para contradecir lo que dice el comprobante.
    if (t.choferes.length === 1 && (t.puntos >= 1 || !leido)) return { chofer: t.choferes[0], posibles: [] };
    return { chofer: null, posibles: leido ? [...t.choferes, leido] : t.choferes };
  }
  if (leido) return { chofer: leido, posibles: [] };
  return { chofer: null, posibles: claros.length ? claros : cercanos };
}
// WhatsApp admite 10 filas: si no entran todas, la última queda para seguir ("Más choferes").
export function paginaDeFilas(filas, desde = 0) {
  if (filas.length - desde <= 10) return { filas: filas.slice(desde), siguiente: 0 };
  return { filas: filas.slice(desde, desde + 9), siguiente: desde + 9 };
}

/* ---------- Armar el cobro ---------- */

// Un número pegado al verbo ("cobré 250 Juan") es el monto aunque sea chico; "cobré 2 semanas" no.
export const montoExplicito = t => /^(cobre|cobro|cobramos|me pago|me pagaron|pago|pagaron|a cuenta)\s+(seguro\s+)?(de\s+)?\$?\s*\d/.test(t) && !/\d\s*(semanas?|cuotas?|dias?|mes|meses)\b/.test(t);

/* `pago`: el `comprobante` de limpiarArchivo. `texto`: lo que escribió el usuario { monto, fecha, metodo }; pisa lo leído.
   `moneda` queda vacía si el monto lo escribió el usuario: va en la moneda del contrato, como en "cobré MONTO PATENTE". */
export function armarCobro(pago, texto, hoy) {
  const avisos = [];
  const monto = texto.monto > 0 ? texto.monto : pago.monto > 0 ? pago.monto : 0;
  if (texto.monto > 0 && pago.monto > 0 && Math.abs(texto.monto - pago.monto) >= 1) avisos.push({ tipo: 'monto', leido: pago.monto, moneda: pago.moneda });
  let fecha = '';
  if (texto.fecha) { if (fechaReal(texto.fecha) && texto.fecha <= hoy) fecha = texto.fecha; else avisos.push({ tipo: 'texto', texto: 'La fecha que escribiste es futura o no existe: no la usé.' }); }
  if (!fecha) {
    if (fechaReal(pago.fecha) && pago.fecha <= hoy) fecha = pago.fecha;
    else { fecha = hoy; avisos.push({ tipo: 'texto', texto: pago.fecha ? 'La fecha leída es futura o no existe: puse la de hoy.' : 'No se lee la fecha: puse la de hoy.' }); }
  }
  const dias = Math.round((Date.parse(hoy) - Date.parse(fecha)) / 86400e3);
  if (dias > 30) avisos.push({ tipo: 'texto', texto: 'El comprobante es de hace ' + dias + ' días.' });
  if (pago.observaciones) avisos.push({ tipo: 'texto', texto: recortar(espacios(pago.observaciones), 200) });
  return {
    cobro: {
      monto, fecha, moneda: texto.monto > 0 ? '' : pago.moneda,
      metodo: texto.metodo || (pago.metodo && pago.metodo !== 'otro' ? pago.metodo : 'transferencia'),
      ref: refLimpia(pago.referencia), pagador: espacios(String(pago.pagador || pago.cuenta || '').replace(/["\\]/g, ' ')),
    },
    avisos,
  };
}

/* ---------- Duplicados ---------- */

const refLimpia = r => String(r || '').replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 40);
const refComparable = r => refLimpia(r).toLowerCase().replace(/[^a-z0-9]/g, '');
// Los cobros que la app reparte en varios conceptos guardan el número solo en la nota ("Op. 123").
const refDePago = p => p.comprobanteRef || (String(p.nota || '').match(/\bOp\. (\S+)/) || [])[1];
// Mismo número de operación, o mismo monto + fecha + chofer. Devuelve { pago, porRef } o null.
export function buscarCobroDuplicado(pagos, x) {
  const ref = refComparable(x.ref);
  const porRef = ref.length >= 4 && pagos.find(p => refComparable(refDePago(p)) === ref);
  if (porRef) return { pago: porRef, porRef: true };
  const igual = pagos.find(p => !esCobroConDeposito(p) && p.choferId === x.choferId && String(p.fecha || '').slice(0, 10) === x.fecha && Math.abs((+p.monto || 0) - x.monto) < 0.01);
  return igual ? { pago: igual, porRef: false } : null;
}

/* ---------- La acción que viaja en cada fila de la lista ---------- */

// `paso`: 'cc' (eligió el chofer) o 'cl' (ver más choferes). Todo corto, porque la fila admite 200 caracteres.
export function accionCobro(paso, x, carId, mediaId) {
  const a = { a: paso, c: carId || '', m: x.monto, f: x.fecha, me: Object.keys(METODOS).find(k => METODOS[k] === x.metodo) || 't', md: mediaId };
  if (x.ref) a.r = x.ref;
  if (x.pagador) a.n = x.pagador;
  // Una letra por marca: moneda leída (P pesos, U dólares), s seguro, a a cuenta, p parcial.
  const marcas = (x.moneda ? (x.moneda === 'USD' ? 'U' : 'P') : '') + (x.seguro ? 's' : '') + (x.aCuenta ? 'a' : '') + (x.parcial ? 'p' : '');
  if (marcas) a.x = marcas;
  return a;
}
// Sirve para las filas de la lista y para el botón Registrar (que lleva el método entero y t, ac y p).
export function cobroDeAccion(a) {
  const hay = k => String(a.x || '').includes(k);
  return { monto: a.m, fecha: a.f, metodo: METODOS[a.me] || a.me || 'transferencia', ref: a.r || '', pagador: a.n || '', moneda: hay('U') ? 'USD' : hay('P') ? 'ARS' : '', seguro: hay('s') || a.t === 'seguro', aCuenta: hay('a') || Boolean(a.ac), parcial: hay('p') || Boolean(a.p) };
}
