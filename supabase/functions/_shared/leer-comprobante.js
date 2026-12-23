// Lectura de comprobantes de pago con IA: instrucciones, esquema y limpieza de la respuesta.
// Lo usan leer-documento (la app) y whatsapp-webhook (foto o PDF por WhatsApp). JavaScript puro, sin dependencias.
import { FACTURA, fechaOk, limpiarFactura, numOk, txtOk } from './leer-factura.js';

export const COMPROBANTE = {
  instruccion: 'Es un comprobante de pago (transferencia, Mercado Pago, depósito o recibo). Sacá el monto pagado, la fecha del pago, el medio, quién pagó, a quién y el número de operación. Si no es un comprobante de pago, poné es_comprobante en false.',
  maxTokens: 4000,
  schema: {
    type: 'object',
    properties: {
      es_comprobante: { type: 'boolean' },
      monto: { type: 'number' },
      moneda: { type: 'string', enum: ['ARS', 'USD'] },
      fecha: { type: 'string', description: 'AAAA-MM-DD o ""' },
      metodo: { type: 'string', enum: ['transferencia', 'mercadopago', 'efectivo', 'otro'] },
      pagador: { type: 'string', description: 'Nombre de quien paga' },
      destinatario: { type: 'string', description: 'Nombre de quien recibe' },
      referencia: { type: 'string', description: 'Número de operación o comprobante' },
      observaciones: { type: 'string', description: 'Algo raro que convenga revisar, o ""' },
    },
    required: ['es_comprobante', 'monto', 'moneda', 'fecha', 'metodo', 'pagador', 'destinatario', 'referencia', 'observaciones'],
    additionalProperties: false,
  },
};
export function limpiarComprobante(d) {
  return {
    esComprobante: Boolean(d.es_comprobante), monto: numOk(d.monto), moneda: d.moneda === 'USD' ? 'USD' : 'ARS', fecha: fechaOk(d.fecha),
    metodo: ['transferencia', 'mercadopago', 'efectivo'].includes(d.metodo) ? d.metodo : 'otro',
    pagador: txtOk(d.pagador), destinatario: txtOk(d.destinatario), referencia: txtOk(d.referencia, 80), observaciones: txtOk(d.observaciones, 300),
  };
}

/* ---------- Bot de WhatsApp: no se sabe de antemano si es un ticket o un comprobante ----------
   Un solo pedido a la IA: qué clase de archivo es, la factura de siempre y los datos del comprobante. */
export const ARCHIVO = {
  instruccion: 'El archivo puede ser un ticket o factura de un gasto, un comprobante de transferencia o ninguno de los dos. Primero decí cuál es en "clase":\n' +
    '- transferencia: comprobante de una transferencia bancaria o de Mercado Pago (envío de dinero de una persona o cuenta a otra), o de un depósito.\n' +
    '- gasto: factura, ticket o recibo de una compra o un trabajo (aunque se haya pagado con tarjeta, QR o Mercado Pago en un comercio), o un presupuesto.\n' +
    '- otro: cualquier otra cosa (foto de un auto, póliza, cédula, etc.).\n\n' +
    'Si es "gasto", completá los datos principales con estas indicaciones: ' + FACTURA.instruccion + '\n\n' +
    'Si es "transferencia", completá "comprobante" con estas indicaciones: ' + COMPROBANTE.instruccion + ' No confundas a quien paga (origen, "de") con quien recibe (destino, "para").\n\n' +
    'Los datos que no correspondan a la clase van vacíos, en 0 o en false.',
  maxTokens: FACTURA.maxTokens,
  schema: {
    ...FACTURA.schema,
    properties: {
      clase: { type: 'string', enum: ['gasto', 'transferencia', 'otro'] },
      ...FACTURA.schema.properties,
      comprobante: {
        ...COMPROBANTE.schema,
        properties: {
          ...COMPROBANTE.schema.properties,
          pagador_cuit: { type: 'string', description: 'CUIT, CUIL o DNI de quien paga, o ""' },
          pagador_cuenta: { type: 'string', description: 'Alias, CBU o CVU de quien paga, o ""' },
        },
        required: [...COMPROBANTE.schema.required, 'pagador_cuit', 'pagador_cuenta'],
      },
    },
    required: ['clase', ...FACTURA.schema.required, 'comprobante'],
  },
};
// La factura de siempre y, si es una transferencia, además `comprobante`.
export function limpiarArchivo(d) {
  const r = limpiarFactura(d), p = d.comprobante;
  if (d.clase === 'transferencia' && p) r.comprobante = { ...limpiarComprobante(p), cuit: txtOk(p.pagador_cuit, 20).replace(/\D/g, ''), cuenta: txtOk(p.pagador_cuenta, 60) };
  return r;
}
