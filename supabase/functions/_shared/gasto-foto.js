// Gasto a partir de la foto de un ticket mandada por WhatsApp: reglas puras, sin red ni base.
// Las usa whatsapp-webhook. JavaScript puro, para poder testearlas.
import { MAX_MESES, esCategoriaFija, sumarMes } from './gastos-vigentes.js';

const sinAcentos = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const plano = s => sinAcentos(s).replace(/[^a-z0-9]/g, '');
const espacios = s => String(s || '').replace(/\s+/g, ' ').trim();
const capital = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const recortar = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const CATEGORIAS = ['service', 'siniestro', 'multa', 'combustible', 'seguro', 'patente', 'repuestos', 'otro'];

export function fechaReal(f) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f || '')) return false;
  const ms = Date.parse(f + 'T00:00:00Z');
  return !isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === f;
}

/* ---------- Qué quiso decir el texto que acompaña a la foto (sin acentos, en minúscula) ---------- */

export function diceGasto(t) {
  if (/^(cobre|cobro|cobramos|me pago|me pagaron|pagaron)\b/.test(t)) return false;
  return /\b(gastos?|gaste|gastamos|tickets?|tiquets?|facturas?|compras?|compre|compramos|pague|pagamos|nafta|combustible|gasoil|diesel)\b/.test(t);
}
// Una patente escrita (AB123CD o ABC123), esté o no en la flota.
export function patenteEscrita(t) {
  return (sinAcentos(t).match(/\b([a-z]{2}-?\d{3}-?[a-z]{2}|[a-z]{3}-?\d{3})\b/) || [''])[0].toUpperCase();
}
// Los números chicos suelen ser cantidades ("4 cubiertas", "aceite 10w40"): solo valen como monto
// si el ticket no trae total.
export function montoDeTexto(numeros, totalLeido) {
  const n = numeros.find(x => x >= 1000);
  if (n) return n;
  return totalLeido > 0 ? 0 : numeros.find(x => x > 0) || 0;
}
// Lo que queda del texto (ya sin patente ni fecha) sacando verbos, montos y palabras de relleno.
export function descripcionDeTexto(texto) {
  let s = ' ' + String(texto || '') + ' ';
  s = s.replace(/\b\d{4,5}-\d{6,8}\b/g, ' ')
    .replace(/\bkms?\.?\s*\d[\d.]*|\b\d[\d.]*\s*(kms?|kil[oó]metros)\b/gi, ' ')
    .replace(/\$\s*\d[\d.,]*\s*(k|mil|millones|mill[oó]n|palos?)?(?![a-z0-9])/gi, ' ')
    .replace(/(^|\s)\d[\d.,]*\s*(k|mil|millones|mill[oó]n|palos?)(?![a-z0-9])/gi, ' ')
    .replace(/(^|\s)(\d{1,3}(\.\d{3})+|\d{4,})(,\d+)?(?=[\s,;.]|$)/g, ' ')
    .replace(/(^|[\s,.:;])(gasto general|sin auto|gastos?|gast[eé]|gastamos|tickets?|tiquets?|facturas?|fotos?|compr[eé]|compramos|pagu[eé]|pagamos|pesos)(?=[\s,.:;]|$)/gi, '$1 ')
    .replace(/[\s,.:;]+/g, ' ');
  const borde = '(de|del|en|por|para|la|el|los|las|un|una|al|a|y|con|este|esta|es|te|paso|mando|va|ahi|ahí|aca|acá)';
  const ini = new RegExp('^\\s*' + borde + '\\s+', 'i'), fin = new RegExp('\\s+' + borde + '\\s*$', 'i');
  for (let antes = ''; antes !== s;) { antes = s; s = s.replace(ini, ' ').replace(fin, ' '); }
  s = espacios(s);
  return /[a-z]{3}/i.test(sinAcentos(s)) ? capital(s) : '';
}

/* ---------- A qué mes corresponde un seguro o una patente ---------- */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const UN_MES = '(' + MESES.join('|') + '|setiembre)(?:\\s+(?:del?\\s+)?(20\\d{2}))?';
const NOMBRES_MES = new RegExp('\\b(?:del?\\s+)?' + UN_MES + '(?:(?:\\s*[,-]\\s*|\\s+(?:y|a|al|hasta)\\s+)(?:de\\s+)?' + UN_MES + ')*(?![a-z0-9])', 'i');
const CANTIDADES = { un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, doce: 12, bimestr: 2, trimestr: 3, cuatrimestr: 4, semestr: 6, anual: 12 };
const nroMes = s => (s.toLowerCase() === 'setiembre' ? 9 : MESES.indexOf(s.toLowerCase()) + 1);
const aMes = (y, m) => y + '-' + String(m).padStart(2, '0');

/* "de noviembre", "noviembre y diciembre", "11/2026", "mes pasado", "2 meses", "bimestre"… Va con el texto ya sin la
   fecha. Un mes sin año es el más cercano a `base` (AAAA-MM-DD). Devuelve { mes, meses, resto }: '' y 0 si no lo
   dice; `resto` es el texto sin esas palabras, para que sus números no se confundan con el monto. */
export function leerPeriodo(texto, base) {
  let resto = String(texto || ''), mes = '', meses = 0;
  const actual = base.slice(0, 7);
  const sacar = re => { const m = resto.match(re); if (m) resto = resto.replace(m[0], ' '); return m; };
  let m = sacar(NOMBRES_MES);
  if (m) {
    const L = [...m[0].matchAll(new RegExp('\\b' + UN_MES, 'gi'))], a = L[0], z = L[L.length - 1];
    const ma = nroMes(a[1]), n = (nroMes(z[1]) - ma + 12) % 12 + 1;
    if (a[2]) mes = aMes(a[2], ma);
    else if (z[2]) mes = sumarMes(aMes(z[2], nroMes(z[1])), 1 - n);
    else mes = sumarMes(actual, (ma - +actual.slice(5) + 18) % 12 - 6);
    if (n > 1) meses = n;
  } else if ((m = sacar(/\b(?:del?\s+)?(0?[1-9]|1[0-2])[/-](20\d{2})\b/i))) mes = aMes(m[2], +m[1]);
  else if (sacar(/\b(?:del?\s+)?mes\s+pasado\b/i)) mes = sumarMes(actual, -1);
  else if (sacar(/\b(?:del?\s+)?(?:mes\s+que\s+viene|pr[oó]ximo\s+mes)\b/i)) mes = sumarMes(actual, 1);
  if ((m = sacar(/\b(?:(?:por|de)\s+)?(\d{1,2}|un|dos|tres|cuatro|cinco|seis|doce)\s+mes(?:es)?\b/i) || sacar(/\b(?:del?\s+)?(bimestr|trimestr|cuatrimestr|semestr)(?:e|al)\b/i) || sacar(/\b(anual)\b/i))) {
    const n = CANTIDADES[m[1].toLowerCase()] || +m[1];
    if (n >= 1 && n <= MAX_MESES) meses = n;
  }
  return { mes, meses, resto };
}

/* ---------- De qué auto es ---------- */

// Orden: lo que dice el texto, la patente leída del ticket y, si no hay ninguna, se pregunta ('lista').
export function elegirAuto({ autos, autoTexto, general, patenteTexto, patenteTicket }) {
  if (autoTexto) return { auto: autoTexto, origen: 'texto' };
  if (general) return { auto: null, origen: 'general' };
  // Escribió una patente que no está en la flota: no se la cambia por la del ticket sin preguntar.
  if (patenteTexto) return { auto: null, origen: 'lista', desconocida: patenteTexto };
  const p = plano(patenteTicket);
  const auto = p.length >= 6 ? autos.find(c => plano(c.patente) === p) : null;
  if (auto) return { auto, origen: 'ticket' };
  return { auto: null, origen: autos.length ? 'lista' : 'general', desconocida: p ? String(patenteTicket).toUpperCase() : '' };
}
// Página de la lista de autos. WhatsApp admite 10 filas: siempre queda lugar para "Gasto general"
// y, si no entran todos, para "Más autos".
export function paginaDeAutos(autos, desde = 0) {
  const L = autos.slice().sort((a, b) => String(a.patente || '').localeCompare(String(b.patente || '')));
  if (L.length <= 9) return { autos: L, siguiente: 0 };
  const hasta = desde + 8;
  return { autos: L.slice(desde, hasta), siguiente: hasta < L.length ? hasta : 0 };
}

/* ---------- Armar el gasto ---------- */

// El mes y la cantidad de meses, solo si los escribió (si no, vale el mes de la fecha).
const periodoEscrito = (mes, meses) => Object.assign({}, mes ? { mes } : {}, meses ? { meses } : {});

/* `leido`: lo que devuelve limpiarFactura (o null si no se pudo leer).
   `texto`: lo que escribió el usuario { monto, km, fecha, categoria, descripcion }; pisa lo leído.
   Devuelve { gasto, avisos }: avisos son los datos dudosos para mostrar antes de confirmar. */
export function armarGasto(leido, texto, hoy) {
  const d = leido || {}, t = texto || {}, avisos = [];
  const total = d.total > 0 ? d.total : 0;
  const monto = t.monto > 0 ? t.monto : total;
  if (t.monto > 0 && total && Math.abs(t.monto - total) >= 1) avisos.push({ tipo: 'monto', leido: total });

  let fecha = '';
  if (t.fecha) { if (fechaReal(t.fecha) && t.fecha <= hoy) fecha = t.fecha; else avisos.push({ tipo: 'texto', texto: 'La fecha que escribiste es futura o no existe: no la usé.' }); }
  if (!fecha) {
    if (fechaReal(d.fecha) && d.fecha <= hoy) {
      fecha = d.fecha;
      if (Date.parse(hoy) - Date.parse(fecha) > 180 * 86400e3) avisos.push({ tipo: 'texto', texto: 'El ticket es de hace más de 6 meses: revisá la fecha.' });
    } else {
      fecha = hoy;
      if (leido) avisos.push({ tipo: 'texto', texto: d.fecha ? 'La fecha leída es futura o no existe: puse la de hoy.' : 'No se lee la fecha: puse la de hoy.' });
    }
  }
  if (!leido) avisos.push({ tipo: 'texto', texto: 'No pude leer el ticket: usé solo lo que escribiste.' });
  else {
    if (!d.esFactura) avisos.push({ tipo: 'texto', texto: 'El archivo no parece un ticket ni una factura.' });
    if (d.tipoComprobante === 'presupuesto') avisos.push({ tipo: 'texto', texto: 'Parece un presupuesto, no un comprobante de pago.' });
    if (d.observaciones) avisos.push({ tipo: 'texto', texto: recortar(espacios(d.observaciones), 200) });
  }
  const categoria = [t.categoria, d.categoria].find(c => CATEGORIAS.includes(c)) || 'otro';
  return {
    gasto: Object.assign({
      monto, fecha, categoria,
      descripcion: recortar(capital(espacios(t.descripcion || d.concepto)), 90),
      proveedor: recortar(espacios(d.proveedor), 60),
      km: Math.round(t.km > 0 ? t.km : d.km > 0 ? d.km : 0),
    }, esCategoriaFija(categoria) ? periodoEscrito(t.mes, t.meses) : {}),
    avisos,
  };
}

// Mismo monto y fecha, y además el mismo auto (o los dos generales) o el mismo proveedor.
export function buscarDuplicado(gastos, g) {
  const p = plano(g.proveedor);
  const mismoProveedor = x => {
    const q = plano(x.proveedor);
    return p.length >= 3 && q.length >= 3 && (p.includes(q) || q.includes(p));
  };
  return gastos.find(x => String(x.fecha || '').slice(0, 10) === g.fecha && Math.abs((+x.costo || 0) - g.monto) < 0.01 &&
    ((x.carId || '') === (g.carId || '') || mismoProveedor(x))) || null;
}

/* ---------- La acción que viaja en el botón ---------- */

// Arma el id 'ok:{…}' sin pasar de `max` caracteres. Si no entra, acorta la nota (n, hasta 12) y, en los
// gastos con foto (los que llevan `md` y proveedor `p`), también el proveedor, siempre el más largo de los dos.
export function armarIdAccion(a, max, ts) {
  const x = Object.assign({}, a, { ts });
  const conFoto = Boolean(x.md) && typeof x.p === 'string';
  const campos = conFoto ? ['n', 'p'] : ['n'], minimo = conFoto ? 0 : 12;
  let s = 'ok:' + JSON.stringify(x);
  while (s.length > max) {
    const k = campos.filter(c => typeof x[c] === 'string' && x[c].length > minimo).sort((b, c) => x[c].length - x[b].length)[0];
    if (!k) throw new Error('Acción demasiado larga para un botón');
    x[k] = x[k].slice(0, -1).replace(/[\ud800-\udbff]$/, '');
    s = 'ok:' + JSON.stringify(x);
  }
  return s;
}
// `paso`: 'gasto' (registrar), 'ga' (eligió el auto en la lista) o 'gl' (ver más autos). Son cortos a propósito:
// lo que se ahorra acá queda para el proveedor y la descripción.
// No lleva id propio: sale del archivo (idDeGasto), así la misma foto no se registra dos veces.
export function accionGasto(paso, g, carId, mediaId) {
  const a = { a: paso, c: carId || '', m: g.monto, f: g.fecha, k: g.categoria, n: g.descripcion, p: g.proveedor, md: mediaId };
  if (g.km) a.q = g.km;
  if (g.mes) a.mc = g.mes;
  if (g.meses) a.mm = g.meses;
  return a;
}
export function gastoDeAccion(a) {
  return Object.assign({ monto: a.m, fecha: a.f, categoria: a.k || 'otro', descripcion: a.n || '', proveedor: a.p || '', km: a.q || 0 }, periodoEscrito(a.mc, a.mm));
}
export const idDeGasto = a => a.i || 'wa' + a.md;
