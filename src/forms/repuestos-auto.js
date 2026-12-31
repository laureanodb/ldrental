// Repuestos usados en un auto: resumen de solo lectura para la ficha. Junta lo que ya está cargado y no guarda nada.
// Un repuesto puede estar anotado en tres lugares:
// - la salida del pañol con ese auto (a mano, con un kit, por WhatsApp, al cargar un service o al cerrar una orden);
// - la orden de trabajo cerrada, que además genera la salida del pañol;
// - el service con marca o especificación, que puede haber descontado del pañol.
// Manda la salida del pañol; los otros dos solo suman lo que no tiene su salida.
import { S } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { esc, money, moneyUSD, fdate, parse, days } from '../utils.js';
import { de } from '../memo.js';
import { canVerFinanzas } from '../roles.js';
import { unidades } from '../panol.js';
import { esSalidaAAuto } from '../../supabase/functions/_shared/rentabilidad.js';
import { esEnDolares, textoMonedas } from '../../supabase/functions/_shared/dolar.js';

// Así empieza la nota de la salida que genera un service (ver saveMantenimiento).
const NOTA_SERVICE = 'Usado en mantenimiento: ';
const A_LA_VISTA = 10;
const num = n => +n || 0;
const producto = m => [m.marca, m.especificacion].filter(Boolean).join(' · ');
const nombreService = m => m.label || m.item || 'Service';
const notaOT = o => 'OT ' + o.numero + ': ' + o.titulo;

// El service que generó una salida: mismo nombre y misma fecha o, si después le corrigieron la fecha, el más cercano hasta 7 días.
function serviceDeSalida(services, m) {
  const nombre = m.nota.slice(NOTA_SERVICE.length);
  const lejos = x => (x.fecha === m.fecha ? 0 : x.fecha && m.fecha ? Math.abs(days(parse(x.fecha), parse(m.fecha))) : Infinity);
  return services.filter(x => nombreService(x) === nombre && lejos(x) <= 7)
    .sort((a, b) => lejos(a) - lejos(b) || (producto(b) ? 1 : 0) - (producto(a) ? 1 : 0))[0];
}

/* Del más nuevo al más viejo: [{ nombre, cantidad, unidad, origen: 'service' | 'taller', detalle, fecha, costo, moneda, completo }].
   `cantidad` y `costo` van en null si no se registraron: nunca se completan con el precio de hoy.
   `completo`: el costo es el del service entero, porque el del repuesto solo no se anotó. */
export function repuestosDelAuto(c) {
  const services = de('mantenimientos', 'carId', c.id);
  const conSalida = new Set(), salidas = [], out = [];
  S.repuestos.forEach(r => (r.movimientos || []).forEach(m => {
    if (!esSalidaAAuto(m) || m.carId !== c.id || m.baja) return;
    const nota = String(m.nota || ''), esService = nota.startsWith(NOTA_SERVICE);
    const s = esService ? serviceDeSalida(services, m) : null;
    if (s) conSalida.add(s.id);
    const fila = {
      nombre: r.nombre || 'Repuesto', cantidad: num(m.cantidad), unidad: unidades(r, m.cantidad), origen: esService ? 'service' : 'taller',
      detalle: esService ? nota.slice(NOTA_SERVICE.length) + (s && producto(s) ? ' (' + producto(s) + ')' : '') : nota,
      fecha: m.fecha || '', costo: num(m.costoUnitario) > 0 ? num(m.cantidad) * num(m.costoUnitario) : null, moneda: esEnDolares(m) ? 'USD' : 'ARS', completo: false,
    };
    salidas.push({ rid: r.id, cantidad: num(m.cantidad), nota, fila });
    out.push(fila);
  }));

  // Órdenes cerradas: cada repuesto se empareja con su salida. Los de órdenes abiertas todavía no se usaron.
  (c.ordenes || []).filter(o => o.estado === 'cerrada').forEach(o => (o.repuestos || []).forEach(x => {
    const costo = num(x.costoUnit) > 0 ? num(x.cant) * num(x.costoUnit) : null;
    const i = salidas.findIndex(s => s.rid === x.rid && s.cantidad === num(x.cant) && s.nota === notaOT(o));
    if (i >= 0) {
      const { fila } = salidas.splice(i, 1)[0];
      if (fila.costo == null && costo != null) { fila.costo = costo; fila.moneda = 'ARS'; }
      return;
    }
    const r = de('repuestos', 'id', x.rid)[0];
    out.push({ nombre: x.nombre || (r && r.nombre) || 'Repuesto', cantidad: num(x.cant), unidad: r ? unidades(r, x.cant) : '', origen: 'taller', detalle: notaOT(o), fecha: o.fechaCierre || o.fecha || '', costo, moneda: 'ARS', completo: false });
  }));

  // Services que dicen qué producto se puso y no lo descontaron del pañol. El que genera una orden ya está en la orden.
  const conRepuestos = new Set((c.ordenes || []).filter(o => (o.repuestos || []).length).map(o => o.id));
  services.filter(m => producto(m) && !conSalida.has(m.id) && !conRepuestos.has(m.otId)).forEach(m => out.push({
    nombre: nombreService(m) + ': ' + producto(m), cantidad: null, unidad: '', origen: 'service', detalle: '',
    fecha: m.fecha || '', costo: num(m.costo) > 0 ? num(m.costo) : null, moneda: esEnDolares(m) ? 'USD' : 'ARS', completo: true,
  }));
  return out.sort((a, b) => b.fecha.localeCompare(a.fecha));
}

export function totalRepuestos(L) {
  const t = { ars: 0, usd: 0, sinCosto: 0, completos: 0 };
  L.forEach(x => {
    if (x.costo == null) { t.sinCosto++; return; }
    t[x.moneda === 'USD' ? 'usd' : 'ars'] += x.costo;
    if (x.completo) t.completos++;
  });
  return t;
}

const cantidadTexto = x => (x.cantidad == null ? 'cantidad sin anotar' : [x.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 }), x.unidad].filter(Boolean).join(' '));
function filaHtml(x, verCostos) {
  const costo = x.costo == null ? '<span class="small muted">Sin costo registrado</span>' :
    (x.moneda === 'USD' ? moneyUSD : money)(x.costo) + (x.completo ? '<div class="small muted">service completo</div>' : '');
  return '<div class="card row between"><div class="grow" style="min-width:0;overflow-wrap:anywhere"><div>' + esc(x.nombre) + '</div><div class="small muted">' +
    [x.fecha ? fdate(x.fecha) : 'Sin fecha', cantidadTexto(x), x.origen === 'service' ? 'Service' : 'Taller', x.detalle].filter(Boolean).map(esc).join(' · ') + '</div></div>' +
    (verCostos ? '<div style="text-align:right">' + costo + '</div>' : '') + '</div>';
}
// Los costos los ven administrador y supervisor, como el resto de las finanzas.
export function seccionRepuestosAuto(c) {
  const L = repuestosDelAuto(c), verCostos = canVerFinanzas(), t = totalRepuestos(L);
  const total = !verCostos || !L.length ? '' : t.sinCosto === L.length ? 'sin costos registrados' : textoMonedas(t, money, moneyUSD) + ' en total';
  let h = '<div id="repuestosAuto">' + conExplicacion('<div class="sec-t row between">Repuestos usados' + (total ? '<span class="small muted">' + total + '</span>' : '') + '</div>',
    'Lo que salió del pañol para este auto, los repuestos de las órdenes de trabajo cerradas y los services con marca o especificación. Si algo está anotado en dos lugares, aparece una sola vez. Es solo para mirar. Los gastos sueltos de repuestos están en la pestaña Gastos.');
  if (!L.length) return h + '<div class="small muted" style="margin-bottom:12px">Todavía no hay repuestos registrados en este auto.</div></div>';
  const notas = !verCostos ? [] : [
    t.sinCosto && t.sinCosto < L.length ? t.sinCosto + (t.sinCosto === 1 ? ' no tiene costo registrado y no suma.' : ' no tienen costo registrado y no suman.') : '',
    t.completos ? 'En ' + t.completos + (t.completos === 1 ? ' service' : ' services') + ' se suma el costo completo, que puede incluir mano de obra.' : '',
  ].filter(Boolean);
  if (notas.length) h += '<div class="small muted" style="margin-bottom:6px">' + notas.join(' ') + '</div>';
  h += L.slice(0, A_LA_VISTA).map(x => filaHtml(x, verCostos)).join('');
  const resto = L.slice(A_LA_VISTA);
  if (resto.length) h += '<details style="margin-bottom:8px"><summary class="small muted" style="cursor:pointer">' + (resto.length === 1 ? 'Ver el anterior' : 'Ver los ' + resto.length + ' anteriores') + '</summary>' + resto.map(x => filaHtml(x, verCostos)).join('') + '</details>';
  return h + '</div>';
}
