// Fotos de entrega y devolución de un auto mandadas por WhatsApp: reglas puras, sin red ni base.
// Las usa whatsapp-webhook. JavaScript puro, sin dependencias, para poder testearlas.
//
// La sesión ("las próximas fotos son de la entrega de tal auto") es una fila de app_settings por número de
// teléfono: { sid, tipo, carId, ultima, cerrada, avisada }, con las horas en milisegundos.
// Las fotos se etiquetan en el nombre del archivo, igual que las de las inspecciones de la app
// ("entrega-2026-12-23-…"), y las de una misma sesión comparten el comienzo de la ruta en Storage.

const sinAcentos = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const slug = s => sinAcentos(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// La sesión se cierra sola a los 30 minutos de la última foto (o de haberla abierto).
export const MINUTOS_SESION = 30;
export const NOMBRE_TIPO = { entrega: 'entrega', devolucion: 'devolución' };
export const idSesion = tel => 'whatsapp-fotos-' + tel;

/* ---------- Qué pide el texto (sin acentos, en minúscula) ---------- */

const tipoEn = t => (/\bdevoluci(on|ones)\b/.test(t) ? 'devolucion' : /\bentregas?\b/.test(t) ? 'entrega' : '');
const hablaDePlata = t => /\b(deposito|garantia|plata|dinero|pago|pagos)\b/.test(t);

// "entrega AB123CD": abre la sesión. "devolución del depósito…" es otra cosa.
export function pideSesion(t) {
  return /^(la\s+)?(entrega|devolucion)\b/.test(t) && !hablaDePlata(t) ? tipoEn(t) : '';
}
// "fotos entrega AB123CD", "mandame las fotos de la devolución de AB123CD".
export function pideVerFotos(t) {
  return /^((ver|doc|docs|mandame|pasame|enviame|mostrame|dame)\s+)?(las?\s+)?(ultimas?\s+)?fotos?\b/.test(t) ? tipoEn(t) : '';
}
export const diceListo = t => /^(ya\s+)?(listo|termine|terminamos|fin)(\s+(gracias|(con\s+)?las\s+fotos))?[\s.,]*$/.test(t);
// Habla de una entrega o devolución en lenguaje libre: lo tiene que interpretar la IA.
export const hablaDeEntrega = t => /\b(entregas?|entregar(lo|le|selo)?|entregamos|entregue|entregando|devoluci(on|ones)|devuelven?|devolvio|devolvieron|devolver|devolviendo)\b/.test(t) && !hablaDePlata(t);
// Con la sesión abierta, un texto que empieza así manda la foto a su flujo de siempre.
export const esOtroComando = t => /^(gasto|gaste|gastamos|ticket|factura|pague|pagamos|compre|compramos|cobre|cobro|cobramos|me pago|me pagaron|pago|pagaron|a cuenta|comprobante|transferencia|recibo)\b/.test(t);

/* ---------- La sesión ---------- */

// 'abierta', 'cerrada' (dijo "listo") o 'vencida', en el momento en que se mandó el mensaje. Una foto mandada
// antes del "listo" que se procesa después sigue siendo de la sesión.
export function estadoSesion(s, momento) {
  if (!s || !s.sid || !s.carId || !NOMBRE_TIPO[s.tipo]) return '';
  if (s.cerrada && momento > s.cerrada) return 'cerrada';
  return momento - s.ultima > MINUTOS_SESION * 60000 ? 'vencida' : 'abierta';
}

/* ---------- Los archivos ---------- */

const prefijo = sesionId => 'whatsapp-fotos-' + sesionId + '-';
// Con el id del archivo de WhatsApp en la ruta, si Meta repite el mensaje la foto no se guarda dos veces.
export const rutaFoto = (sesionId, mediaId) => prefijo(sesionId) + slug(mediaId);
export const fotosDeSesion = (files, sesionId) => (files || []).filter(f => String(f.id || '').includes('/' + prefijo(sesionId)));
export function nombreFoto({ tipo, fecha, patente, chofer, numero, ext }) {
  return [tipo, fecha, slug(patente).toUpperCase(), slug(chofer) || 'sin-chofer', numero].filter(Boolean).join('-') + '.' + ext;
}
// Las fotos de ese tipo, de la más nueva a la más vieja (incluye las de las inspecciones de la app).
export function fotosDeTipo(files, tipo) {
  return (files || []).map((f, i) => ({ f, i })).filter(({ f }) => f.cat === 'fotos' && String(f.name || '').startsWith(tipo + '-'))
    .sort((a, b) => String(b.f.fecha || '').localeCompare(String(a.f.fecha || '')) || b.i - a.i).map(x => x.f);
}
