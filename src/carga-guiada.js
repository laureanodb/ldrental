// Carga guiada: qué datos de plata le faltan a cada auto (o no cierran) y qué cambia con lo que se carga. Solo lee, sin DOM.
// Pide lo que usa la rentabilidad: la compra sale de compraDe y rentabilidadAuto, y los montos mensuales siguen la regla de
// Salud de los datos. La pantalla está en forms/carga-guiada-ui.js.
import { S } from './state.js';
import { activeCars, rentabilidadAuto, seguroPaga } from './calc.js';
import { compraDelAuto } from './moneda-ui.js';
import { canVerFinanzas, isAdmin } from './roles.js';
import { modoConsultaActivo } from './consulta.js';

export const puedeCargaGuiada = () => canVerFinanzas() && !modoConsultaActivo();

// Los campos del auto que puede tocar el recorrido.
export const CAMPOS_CARGA = ['costoCompra', 'costoCompraMoneda', 'costoCompraUSD', 'fechaCompra', 'gastosPatentamiento', 'gastosPatentamientoMoneda',
  'costoTransferencia', 'costoTransferenciaMoneda', 'yaTransferido', 'seguroPaga', 'seguroMensual', 'patenteMensual'];

/* Lo que le falta a un auto: [{ campo, texto }]. Los montos mensuales no se piden en los vendidos ni en los de baja (ya no
   generan gastos). Con `soloAdmin` van los que el usuario no puede cargar: en la ficha los edita solo un administrador. */
export function faltantesDePlata(c) {
  const L = [], falta = (campo, texto, extra) => L.push({ campo, texto, ...extra }), k = compraDelAuto(c), confirmar = n => k.sinMoneda.includes(n);
  if (!k.hay) falta('costo', 'Costo de compra y su moneda');
  else if (confirmar('costo de compra')) falta('costo', 'Confirmar la moneda del costo de compra');
  else if (k.distintos) falta('costo', 'El costo de compra en dólares está cargado dos veces, con montos distintos', { distintos: true });
  const fecha = rentabilidadAuto(c).revisar.find(x => x.tipo === 'fecha-compra');
  if (fecha) falta('fecha', c.fechaCompra ? fecha.texto : 'Fecha de compra');
  if (confirmar('patentamiento')) falta('patentamiento', 'Confirmar la moneda del patentamiento');
  if (confirmar('transferencia')) falta('transferencia', 'Confirmar la moneda de la transferencia');
  else if (!c.yaTransferido && !(+c.costoTransferencia > 0)) falta('transferencia', 'Costo de la transferencia, o si ya vino transferido');
  if (activeCars().some(x => x.id === c.id)) {
    const soloAdmin = isAdmin() ? {} : { soloAdmin: true };
    if (seguroPaga(c) !== 'chofer' && !(+c.seguroMensual > 0)) falta('seguro', 'Monto mensual del seguro', soloAdmin);
    if (!(+c.patenteMensual > 0)) falta('patente', 'Monto mensual de la patente', soloAdmin);
  }
  return L;
}
export const paraCargar = c => faltantesDePlata(c).filter(x => !x.soloAdmin);

// Los autos con algo para cargar: primero la flota, después los de baja y al final los vendidos. En cada grupo, primero los
// que tienen mal o sin cargar el costo y los que más datos deben.
export function autosParaCargar() {
  if (!puedeCargaGuiada()) return [];
  const grupo = c => (c.vendido ? 2 : c.tipo === 'baja' ? 1 : 0), sinCosto = F => (F.some(x => x.campo === 'costo') ? 0 : 1);
  return S.cars.map(c => ({ c, F: paraCargar(c) })).filter(x => x.F.length)
    .sort((a, b) => grupo(a.c) - grupo(b.c) || sinCosto(a.F) - sinCosto(b.F) || b.F.length - a.F.length || String(a.c.patente || '').localeCompare(String(b.c.patente || '')))
    .map(x => x.c);
}

const igualCampo = (a, b) => (typeof b === 'number' ? (+a || 0) === b : typeof b === 'boolean' ? Boolean(a) === b : (a || '') === b);
const IMPORTES = [['costoCompra', 'costoCompraMoneda', 'el costo de compra'], ['gastosPatentamiento', 'gastosPatentamientoMoneda', 'el patentamiento'], ['costoTransferencia', 'costoTransferenciaMoneda', 'la transferencia']];

/* Lo cargado en el paso (`v`, solo los campos que se mostraron) contra el auto como está: { cambios, error }.
   `cambios` trae solo lo distinto: lo que no se tocó no se agrega al registro. */
export function cambiosDeCarga(c, v, hoy) {
  if (Object.values(v).some(x => typeof x === 'number' && !(x >= 0))) return { cambios: {}, error: 'Hay un monto que no se entiende: escribí solo números' };
  const cambios = Object.fromEntries(Object.entries(v).filter(([k, x]) => !igualCampo(c[k], x)));
  const quita = 'Para borrar un dato que ya estaba cargado, usá la ficha del auto';
  for (const [monto, moneda, nombre] of IMPORTES) {
    if (!(monto in v) || (monto === 'costoTransferencia' && v.yaTransferido)) continue;
    if (!v[monto] && +c[monto] > 0) return { cambios, error: quita };
    if (v[monto] > 0 && !v[moneda] && (monto in cambios || moneda in cambios)) return { cambios, error: 'Elegí si ' + nombre + ' está en pesos o en dólares' };
    if (!v[monto]) delete cambios[moneda]; // la moneda sola, sin monto, no dice nada
  }
  if (cambios.fechaCompra === '') return { cambios, error: quita };
  if (cambios.fechaCompra > hoy) return { cambios, error: 'La fecha de compra no puede ser futura' };
  return { cambios, error: '' };
}
