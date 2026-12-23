// Lectura de facturas y tickets con IA: instrucciones, esquema y limpieza de la respuesta.
// Lo usan leer-documento (la app) y whatsapp-webhook (foto del ticket por WhatsApp), así las dos
// leen exactamente igual. JavaScript puro, sin dependencias.

export const MAX_BYTES = 15 * 1024 * 1024;
export const IMAGENES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export const fechaOk = f => (typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : '');
export const numOk = n => (typeof n === 'number' && isFinite(n) ? Math.round(n * 100) / 100 : 0);
export const txtOk = (t, max = 200) => (typeof t === 'string' ? t.trim().slice(0, max) : '');

export function aBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
// El archivo tal como lo recibe Claude: los PDF van como documento y el resto como imagen.
export function adjuntoIA(mediaType, datos) {
  return mediaType === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: datos } }
    : { type: 'image', source: { type: 'base64', media_type: mediaType, data: datos } };
}

export const REGLAS = `Sos un asistente de una empresa argentina que alquila y financia autos a choferes de aplicaciones.
Leés documentos (fotos o PDF) y devolvés solo lo que se ve en el documento, sin inventar.
- Fechas en formato AAAA-MM-DD. En Argentina las fechas se escriben día/mes/año (05/03/2026 es 5 de marzo).
- Montos como número, sin símbolos ni separadores de miles: "$ 150.000,50" es 150000.5.
- Si un dato no aparece o no se lee bien, dejá "" en los textos y 0 en los números.`;

export const FACTURA = {
  instruccion: 'Es una factura, ticket o recibo de un gasto de un auto (taller, repuestos, combustible, gomería, seguro, patente, etc.). Sacá el proveedor, su CUIT, la fecha, el número de comprobante, el total pagado, un concepto corto (qué se compró o qué trabajo se hizo, en pocas palabras), la categoría del gasto, la patente y el kilometraje si figuran, y el tipo de comprobante. Categorías: service (mano de obra, service, alineación, gomería, chapa y pintura), repuestos (repuestos, lubricantes, cubiertas, baterías), combustible, seguro, patente (patente o impuesto automotor), multa, siniestro, otro. Si no es un comprobante de un gasto, poné es_factura en false.',
  maxTokens: 4000,
  schema: {
    type: 'object',
    properties: {
      es_factura: { type: 'boolean' },
      proveedor: { type: 'string' },
      cuit: { type: 'string' },
      fecha: { type: 'string', description: 'AAAA-MM-DD o ""' },
      numero: { type: 'string' },
      total: { type: 'number' },
      concepto: { type: 'string' },
      categoria: { type: 'string', enum: ['service', 'repuestos', 'combustible', 'seguro', 'patente', 'multa', 'siniestro', 'otro'] },
      patente: { type: 'string' },
      km: { type: 'number' },
      tipo_comprobante: { type: 'string', enum: ['factura_a', 'factura_b', 'factura_c', 'ticket', 'recibo', 'presupuesto', 'otro'] },
      observaciones: { type: 'string', description: 'Algo que convenga revisar, o ""' },
    },
    required: ['es_factura', 'proveedor', 'cuit', 'fecha', 'numero', 'total', 'concepto', 'categoria', 'patente', 'km', 'tipo_comprobante', 'observaciones'],
    additionalProperties: false,
  },
};

export function limpiarFactura(d) {
  return {
    esFactura: Boolean(d.es_factura), proveedor: txtOk(d.proveedor, 80), cuit: txtOk(d.cuit, 20).replace(/\D/g, ''), fecha: fechaOk(d.fecha), numero: txtOk(d.numero, 40),
    total: numOk(d.total), concepto: txtOk(d.concepto, 120), categoria: ['service', 'repuestos', 'combustible', 'seguro', 'patente', 'multa', 'siniestro'].includes(d.categoria) ? d.categoria : 'otro',
    patente: txtOk(d.patente, 12).toUpperCase().replace(/[\s-]/g, ''), km: Math.round(numOk(d.km)), tipoComprobante: txtOk(d.tipo_comprobante, 20), observaciones: txtOk(d.observaciones, 300),
  };
}
