// Rentabilidad de cada auto: la única cuenta. La usan la app (rentabilidadAuto en src/calc.js) y el bot de WhatsApp.
// Puro: no lee la base ni guarda nada, recibe los datos. Lo dudoso no se inventa ni se corrige: va en `revisar`.
//
//   neto = ingresos + recuperos − gastos      invertido = compra + patentamiento + transferencia a LD + otros costos de la compra
//   ROI = neto / invertido                    falta = invertido − neto
//
// - Ingresos: alquiler (también el "Saldo de alquiler" pasado a otras deudas), cuotas y anticipos. NO son ingresos el
//   depósito, la semana adelantada, la devolución de adelantos ni lo que se vende en el pañol.
// - Recuperos: multas, daños y otros cargos cobrados al chofer o descontados del depósito.
// - Un cobro con metodo 'deposito' cuenta en su fecha, según la deuda que cubre (igual que cualquier cobro de ese tipo).
// - El seguro que se le cobra al chofer (recuperaDe) y sus cobros quedan los dos afuera.
// - Las cuotas del seguro de un financiado (seguro-financiado.js) que la aseguradora le debitó a Laureano son un gasto, y lo
//   que el chofer devolvió, un recupero. La cuota reemplaza al estimado de ese mes; si hay un recibo, vale el recibo.
// - Las cuotas en dólares nunca se suman con pesos: van en `ingresosUSD`. Con parte de la historia financiada no hay
//   neto, porque esos cobros se siguen en Kuotta.
// - La misma cuenta sale en las dos monedas: los campos sueltos son pesos y `enUSD` son dólares (el dato principal). Cada
//   movimiento se pasa al dólar de su día (ver dolar.js). Si a alguno le falta la cotización, `enUSD` no da un resultado:
//   `enUSD.incompleto` dice cuántos faltan.
import { analizarGastos, esCategoriaFija, esEstimado, esSeguroRecuperable, mesesDelGasto } from './gastos-vigentes.js';
import { cuotasPagadas, devuelta, fechaCuota, montoDevuelto } from './seguro-financiado.js';
import { CONCEPTO_SALDO } from './cierre-contrato.js';
import { desgloseDeposito, esMovimientoDeposito } from './depositos.js';
import { compraDe, cotizacionDe, enDosMonedas, esEnDolares, textoSinCotizar } from './dolar.js';

export const INCOMPLETO = 'cobros en Kuotta: resultado incompleto';
export const FALTA_COSTO = 'falta el costo de compra';
export const PAGO_MULTA = [['', 'No se sabe'], ['empresa', 'La empresa'], ['chofer', 'El chofer']]; // campo `pagadaPor` de la multa
export const NOMBRE_CATEGORIA = {
  alquiler: 'Alquiler', anticipo: 'Anticipos y otros', cuota: 'Cuotas', multa: 'Multas', danos: 'Daños', cargo: 'Otros cargos al chofer',
  mantenimiento: 'Mantenimiento', panol: 'Repuestos del pañol', siniestro: 'Siniestros', service: 'Service', combustible: 'Combustible',
  seguro: 'Seguro', patente: 'Patente', repuestos: 'Repuestos', otro: 'Otros gastos',
};

const DIA = 864e5, DIAS_MES = 30.4375;
const num = n => +n || 0;
const cent = n => Math.round(num(n) * 100) / 100;
const suma = (L, f) => cent(L.reduce((a, x) => a + num(f(x)), 0));
const igual = (a, b) => Math.abs(a - b) < 1;
const ms = f => Date.parse(f + 'T00:00:00Z');
const esMes = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const esFecha = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f || '')) && !Number.isNaN(ms(f));
const dmy = f => (esFecha(f) ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : 'sin fecha');
const plata = n => (n < 0 ? '-$ ' : '$ ') + String(Math.round(Math.abs(num(n)))).replace(/\B(?=(\d{3})+$)/g, '.');
const plano = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const soloLetras = s => plano(s).replace(/[^a-z0-9]/g, '');
// Suma meses sin pasarse de mes (31/08 menos 6 meses = 28/02).
function sumarMeses(f, n) {
  const [y, m, d] = f.split('-').map(Number), t = y * 12 + m - 1 + n;
  const ultimo = new Date(Date.UTC(Math.floor(t / 12), (t % 12) + 1, 0)).getUTCDate();
  return new Date(Date.UTC(Math.floor(t / 12), t % 12, Math.min(d, ultimo))).toISOString().slice(0, 10);
}
const agrupar = (L, clave) => {
  const m = new Map();
  (L || []).forEach(x => { const k = clave(x); if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); });
  return m;
};

const esOFueFinanciado = c => c.tipo === 'financiado' || (c.tipo === 'taller' && c.tipoPrevioTaller === 'financiado') || (c.historialChoferes || []).some(h => h && h.tipoContrato === 'financiado');

/* ---------- Pañol ---------- */
// Venta del pañol cobrada en el momento. Los registros viejos no tienen origen: se reconocen por la nota.
export const esVentaPanol = p => p.origen === 'panol' || (p.tipo === 'otro' && plano(p.nota).startsWith('compra en el panol'));
// Lo que costó una salida: el costo guardado ese día o, si no se guardó, el de hoy.
export const costoSalida = (r, m) => num(m.cantidad) * (num(m.costoUnitario) || num(r.costoUnitario));
export const esSalidaAAuto = m => m.tipo === 'salida' && Boolean(m.carId) && !m.venta;

/* ---------- Otras deudas ---------- */
const esSaldoAlquiler = x => plano(x.concepto) === plano(CONCEPTO_SALDO);
/* Qué cargo paga cada cobro de "otras deudas": Map cobro → [{ cargo, monto }]. Mismo orden que detalleOtras: primero lo
   imputado a un cargo y el resto cubre lo más viejo. Sin `cargo`: no hay ninguna deuda anotada que explique ese cobro. */
function repartirCargos(cargos, pagos) {
  const out = new Map(), queda = new Map((cargos || []).map(x => [x, num(x.monto)]));
  const orden = [...queda.keys()].sort((a, b) => String(a.vence || a.fecha || '').localeCompare(String(b.vence || b.fecha || '')));
  pagos.filter(p => p.imputadoACargo).forEach(p => {
    const i = p.imputadoACargo, cargo = orden.find(x => x.id === i.cargoId);
    if (cargo) queda.set(cargo, Math.max(0, queda.get(cargo) - Math.min(num(i.monto), num(p.monto))));
    // El excedente de un pago imputado sigue siendo del mismo concepto. Si el cargo se borró, manda lo que dice el cobro.
    out.set(p, [{ cargo: cargo || { id: i.cargoId, concepto: (i.tipoAntes || 'alquiler') === 'alquiler' ? CONCEPTO_SALDO : 'Otra' }, monto: num(p.monto) }]);
  });
  pagos.filter(p => !p.imputadoACargo).sort((a, b) => (String(a.fecha) + a.id).localeCompare(String(b.fecha) + b.id)).forEach(p => {
    let resto = num(p.monto);
    const partes = [];
    orden.forEach(cargo => {
      const x = cent(Math.min(resto, queda.get(cargo)));
      if (x > 0) { partes.push({ cargo, monto: x }); queda.set(cargo, cent(queda.get(cargo) - x)); resto = cent(resto - x); }
    });
    if (resto > 0) partes.push({ cargo: null, monto: resto });
    out.set(p, partes);
  });
  return out;
}

/* ---------- Descuentos del depósito ---------- */
/* Une cada multa o siniestro descontado con su movimiento del depósito. Los nuevos guardan el id; los viejos se
   reconocen por el chofer y el número que quedó en la nota o, si no, por el monto. Un movimiento vale para uno solo. */
function unirDescuentos(lista, movimientos, { campo, nombre, numero, monto }) {
  const libres = new Set(movimientos), out = new Map();
  const valor = m => Math.abs(num(m.monto));
  const nota = x => nombre + (x[numero] ? ' Nº ' + x[numero] : '');
  const reglas = [
    (x, m) => m[campo] === x.id,
    (x, m) => !m[campo] && m.driverId === x.choferId && Boolean(x[numero]) && m.nota === nota(x),
    (x, m) => !m[campo] && m.driverId === x.choferId && igual(valor(m), monto(x)),
  ];
  reglas.forEach(regla => lista.filter(x => !out.has(x)).forEach(x => {
    const m = [...libres].find(y => regla(x, y));
    if (m) { out.set(x, m); libres.delete(m); }
  }));
  return { de: out, sueltos: [...libres] };
}

/* ---------- Preparar los datos ---------- */
/* D: { cars, drivers, payments, gastos, mantenimientos, repuestos, siniestros, multas, depositos } con TODOS los registros
   (también los autos vendidos), `hoy` (AAAA-MM-DD) y, opcionales, `sinLeer`: las tablas que no se pudieron leer, y
   `cotizar`: la función de dolar.js con la serie histórica (sin ella solo se convierte lo que tiene cotización guardada).
   Devuelve { auto(c), generales, porMes() }. */
export function prepararRentabilidad(D) {
  const de = k => (D[k] || []).filter(Boolean);
  const hoy = D.hoy, cars = de('cars'), autos = new Map(cars.map(c => [c.id, c]));
  const movs = new Map(), dudas = new Map(), seguro = new Map();
  const anotar = (mapa, carId, x) => { if (mapa.has(carId)) mapa.get(carId).push(x); else mapa.set(carId, [x]); };
  // Movimiento: { fecha, monto, usd, clase: 'ingreso' | 'recupero' | 'gasto' | 'usd', cat, texto, choferId?, pago?, reg? }
  // `monto` va en pesos (en la clase 'usd', las cuotas, en dólares) y `usd` es lo mismo en dólares, o null sin cotización.
  // Las cuotas llevan además `pesos`: lo mismo al dólar de su día, o null sin cotización.
  const sumar = (carId, clase, cat, fecha, monto, extra) => {
    if (!num(monto)) return;
    const f = String(fecha || ''), reg = extra && (extra.pago || extra.reg), enUSD = Boolean(reg) && esEnDolares(reg);
    const x = enDosMonedas(monto, enUSD, cotizacionDe(reg, f, D.cotizar));
    if (x.ars == null && clase !== 'usd') dudar(carId, 'sin-cotizacion', 'Hay US$ ' + num(monto) + ' del ' + dmy(f) + ' sin cotización de ese día: no están en la suma en pesos', { id: reg.id });
    anotar(movs, carId, Object.assign({ fecha: f, monto: clase === 'usd' ? x.usd : x.ars || 0, usd: x.usd, clase, cat, texto: '' }, clase === 'usd' ? { pesos: x.ars } : null, extra));
  };
  const dudar = (carId, tipo, texto, extra) => anotar(dudas, carId, Object.assign({ tipo, texto }, extra));

  /* Multas: de qué auto es cada una (por id o, si ese auto ya no está, por la patente) */
  const porPatente = new Map(cars.filter(c => soloLetras(c.patente)).map(c => [soloLetras(c.patente), c.id]));
  const autoDeMulta = m => (autos.has(m.carId) ? m.carId : porPatente.get(soloLetras(m.patente || m.dominio)) || m.carId || '');
  const multas = de('multas'), multaPorId = new Map(multas.map(m => [m.id, m]));
  const multaDeCargo = new Map(multas.filter(m => m.pasadaACargo).map(m => [m.pasadaACargo, m]));
  const totalMulta = m => Math.abs(num(m.monto)) + num(m.recargo);

  /* Seguro de los financiados, cuota por cuota. Los meses que ya tienen un gasto cargado se anotan al recorrer los gastos. */
  const delSeguro = cars.map(c => ({ c, ...cuotasPagadas(c) })).filter(x => x.cuotas.length || x.sinDebito.length), delMes = (carId, mes) => carId + '|' + mes;
  const conCuota = new Set(delSeguro.flatMap(x => x.cuotas.map(({ q }) => delMes(x.c.id, q.mes)))), conRecibo = new Set(), conCargo = new Set();

  /* Gastos: cada uno una sola vez, con el recibo en lugar del estimado */
  const gastos = de('gastos'), gastosMulta = [], gastosSiniestro = [], generales = { total: 0, comprasPanol: 0 }, movsGenerales = [];
  analizarGastos(gastos).porCargo.forEach(g => {
    const mesesSeguro = g.carId && g.categoria === 'seguro' && !g.siniestroId ? (g.mesesDeLaParte || mesesDelGasto(g)).map(m => delMes(g.carId, m)) : [];
    if (esSeguroRecuperable(g)) { anotar(seguro, g.carId, { cargado: num(g.costo) }); mesesSeguro.forEach(m => conCargo.add(m)); return; }
    if (esEstimado(g) && mesesSeguro.some(m => conCuota.has(m))) return;
    mesesSeguro.forEach(m => conRecibo.add(m));
    if (!g.carId) {
      generales.total = cent(generales.total + num(g.costo));
      const panol = plano(g.descripcion).startsWith('compra panol');
      if (panol) generales.comprasPanol = cent(generales.comprasPanol + num(g.costo));
      if (num(g.costo)) {
        const f = String(g.fecha || ''), x = enDosMonedas(g.costo, esEnDolares(g), cotizacionDe(g, f, D.cotizar));
        movsGenerales.push({ fecha: f, monto: x.ars || 0, usd: x.usd, clase: 'gasto', cat: g.categoria || 'otro', texto: g.descripcion || '', reg: g, general: true, panol });
      }
      return;
    }
    const cat = g.siniestroId ? 'siniestro' : g.categoria || 'otro';
    sumar(g.carId, 'gasto', cat, g.fecha, g.costo, { texto: g.descripcion || '', reg: g });
    if (cat === 'multa') gastosMulta.push(g);
    if (cat === 'siniestro' && !g.siniestroId) gastosSiniestro.push(g);
    if (g.pagadoPorChofer) dudar(g.carId, 'gasto-chofer', 'Gasto de ' + plata(g.costo) + ' del ' + dmy(g.fecha) + ' que pagó el chofer: está sumado como gasto y además se le descontó del alquiler, así que el neto puede estar bajo por ese monto', { id: g.id });
  });
  delSeguro.forEach(({ c, cuotas, sinDebito }) => {
    const nombre = q => 'Cuota ' + q.nro + ' del seguro (' + q.mes.slice(5) + '/' + q.mes.slice(0, 4) + ')';
    cuotas.forEach(({ q, gasto, choferId }) => {
      const mes = delMes(c.id, q.mes), vence = fechaCuota(q), que = nombre(q);
      // Ya debitada aunque venza más adelante: cuenta hoy.
      if (!conRecibo.has(mes)) sumar(c.id, 'gasto', 'seguro', vence > hoy ? hoy : vence, gasto, { texto: que, choferId });
      else if (gasto) dudar(c.id, 'seguro', que + ': ese mes ya tiene cargado un gasto de seguro. Se suma ese gasto y no la cuota');
      if (choferId && conCargo.has(mes)) dudar(c.id, 'seguro', que + ': ese mes el seguro también está cargado como deuda del chofer en LD. Revisá que no lo pague dos veces');
      if (devuelta(q)) sumar(c.id, 'recupero', 'seguro', q.devueltoFecha, montoDevuelto(q), { texto: que + ', devuelta por el chofer', choferId: choferId || q.choferId || '' });
    });
    sinDebito.forEach(q => dudar(c.id, 'seguro', nombre(q) + ': el chofer ya la devolvió, pero la aseguradora figura sin debitarla. No se suma hasta que la debite'));
  });
  // Los que esperan aprobación todavía no cuentan (la app los guarda aparte; el bot los lee todos juntos).
  de('mantenimientos').filter(m => !m.pendienteAprobacion).forEach(m => sumar(m.carId, 'gasto', 'mantenimiento', m.fecha, m.costo, { texto: m.label || m.item || 'Mantenimiento', reg: m }));

  /* Pañol: lo que se usó en cada auto. El costo de una orden de trabajo ya viene sin los repuestos. */
  de('repuestos').forEach(r => (r.movimientos || []).filter(esSalidaAAuto).forEach(m => {
    const costo = costoSalida(r, m), que = num(m.cantidad) + ' de ' + (r.nombre || 'un repuesto');
    sumar(m.carId, 'gasto', 'panol', m.fecha, costo, { texto: 'Pañol: ' + que });
    if (!costo) dudar(m.carId, 'panol', 'Salida del pañol del ' + dmy(m.fecha) + ' (' + que + ') sin costo: no se suma', { id: r.id });
    else if (!num(m.costoUnitario)) dudar(m.carId, 'panol', 'Salida del pañol del ' + dmy(m.fecha) + ' (' + que + ') sin el costo de ese día: se usa el costo actual', { id: r.id });
  }));

  /* Siniestros */
  const conGasto = new Set(gastos.filter(g => g.siniestroId).map(g => g.siniestroId));
  const netoSiniestro = s => Math.max(0, num(s.costoTaller) - num(s.montoSeguro));
  const siniestros = de('siniestros'), depositos = de('depositos');
  const descSin = unirDescuentos(siniestros.filter(s => s.costoDescontadoDeposito), depositos.filter(m => m.tipo === 'descuento_siniestro'), { campo: 'siniestroId', nombre: 'Siniestro', numero: 'numeroSiniestro', monto: netoSiniestro });
  siniestros.forEach(s => {
    const neto = netoSiniestro(s), que = 'Siniestro del ' + dmy(s.fecha);
    if (!s.gastoGenerado && !conGasto.has(s.id)) {
      sumar(s.carId, 'gasto', 'siniestro', s.fecha, neto, { texto: que });
      if (neto && gastosSiniestro.some(g => g.carId === s.carId && igual(num(g.costo), neto))) dudar(s.carId, 'duplicado', que + ' por ' + plata(neto) + ': hay un gasto de siniestro por el mismo monto. Se sumaron los dos; si es el mismo, borrá uno', { id: s.id });
    } else if (s.gastoGenerado && !conGasto.has(s.id) && neto && !gastosSiniestro.some(g => g.carId === s.carId)) {
      dudar(s.carId, 'siniestro', que + ' por ' + plata(neto) + ': figura pasado a gasto, pero ese gasto no está. No se suma', { id: s.id });
    }
    if (!s.costoDescontadoDeposito) return;
    const m = descSin.de.get(s);
    sumar(s.carId, 'recupero', 'danos', m ? m.fecha : s.fecha, m ? Math.abs(num(m.monto)) : neto, { texto: que + ', descontado del depósito', choferId: s.choferId });
    if (!m) dudar(s.carId, 'deposito', que + ': figura descontado del depósito, pero no se encontró el movimiento', { id: s.id });
  });

  /* Cobros */
  const cobrosMulta = new Map(); // multa → fecha del primer cobro
  const deCargo = new Map([...agrupar(de('payments').filter(p => p.tipo === 'cargo'), p => p.choferId || '')]
    .flatMap(([ch, L]) => [...repartirCargos((de('drivers').find(d => d.id === ch) || {}).cargosOtros, L)]));
  const cobroDeMulta = (p, m, monto, extra) => {
    sumar(autoDeMulta(m) || p.carId, 'recupero', 'multa', p.fecha, monto, Object.assign({ texto: 'Multa cobrada al chofer' }, extra));
    if (!cobrosMulta.has(m.id) || p.fecha < cobrosMulta.get(m.id)) cobrosMulta.set(m.id, p.fecha);
  };
  const multasDelCobro = agrupar(multas.filter(m => m.pagadaConCobro), m => m.pagadaConCobro);
  const NO_ES_INGRESO = new Set(['adelanto', 'deposito', 'garantia', 'semana_adelantada']);
  de('payments').forEach(p => {
    const extra = { choferId: p.choferId || '', pago: p }, que = 'Cobro de ' + plata(p.monto) + ' del ' + dmy(p.fecha);
    if (NO_ES_INGRESO.has(p.tipo) || esVentaPanol(p)) return;
    if (p.tipo === 'seguro') anotar(seguro, p.carId, { cobrado: num(p.monto) });
    else if (p.tipo === 'cuota') sumar(p.carId, esEnDolares(p) ? 'usd' : 'ingreso', 'cuota', p.fecha, p.monto, extra);
    else if (p.tipo === 'alquiler') sumar(p.carId, 'ingreso', 'alquiler', p.fecha, p.monto, extra);
    else if (p.tipo === 'multa') {
      // Puede pagar varias multas, incluso de otro auto que tuvo ese chofer: cada una vuelve a su auto.
      const M = [...new Set((p.multaIds || []).map(id => multaPorId.get(id)).concat(multasDelCobro.get(p.id) || []).filter(Boolean))];
      let resto = num(p.monto);
      M.forEach((m, i) => { const x = i === M.length - 1 ? resto : Math.min(resto, Math.abs(num(m.monto))); resto = cent(resto - x); cobroDeMulta(p, m, x, extra); });
      if (M.length) return;
      sumar(p.carId, 'recupero', 'multa', p.fecha, p.monto, Object.assign({ texto: 'Multa cobrada al chofer' }, extra));
      dudar(p.carId, 'cobro-multa', que + ' por una multa que no está cargada: se suma lo cobrado, pero no hay costo para comparar', { id: p.id });
    } else if (p.tipo === 'cargo') {
      deCargo.get(p).forEach(({ cargo, monto }) => {
        const m = cargo && multaDeCargo.get(cargo.id), carId = cargo && autos.has(cargo.carId) ? cargo.carId : p.carId;
        if (m) cobroDeMulta(p, m, monto, extra);
        else if (cargo && esSaldoAlquiler(cargo)) sumar(carId, 'ingreso', 'alquiler', p.fecha, monto, Object.assign({ texto: CONCEPTO_SALDO }, extra));
        else sumar(carId, 'recupero', cargo && /dano|franquicia|siniestro|choque/.test(plano(cargo.concepto)) ? 'danos' : 'cargo', p.fecha, monto, Object.assign({ texto: (cargo && cargo.concepto) || 'Otras deudas' }, extra));
        if (!cargo) dudar(carId, 'cobro-cargo', que + ' de "otras deudas": ' + plata(monto) + ' no corresponden a ninguna deuda anotada', { id: p.id });
      });
    } else {
      sumar(p.carId, 'ingreso', 'anticipo', p.fecha, p.monto, extra);
      if (p.tipo !== 'otro') dudar(p.carId, 'cobro-tipo', que + ' sin un tipo conocido: se cuenta como ingreso', { id: p.id });
    }
  });

  /* Multas */
  const descMulta = unirDescuentos(multas.filter(m => m.descontadaDeposito), depositos.filter(m => m.tipo === 'descuento_multa'), { campo: 'multaId', nombre: 'Multa', numero: 'numeroActa', monto: totalMulta });
  const gastosLibres = new Set(gastosMulta);
  const tomarGasto = regla => { const g = [...gastosLibres].find(regla); if (g) gastosLibres.delete(g); return g || null; };
  const mismoMonto = (m, g) => igual(num(g.costo), totalMulta(m)) || igual(num(g.costo), Math.abs(num(m.monto)));
  // Vínculo seguro: el gasto guarda el id de la multa, o es del mismo auto y monto y nombra el número de acta.
  const conVinculo = new Map(multas.map(m => {
    const acta = soloLetras(m.numeroActa);
    return [m, tomarGasto(g => g.multaId === m.id || (!g.multaId && acta.length >= 4 && g.carId === autoDeMulta(m) && mismoMonto(m, g) && plano(g.descripcion).split(/[^a-z0-9./-]+/).some(x => soloLetras(x) === acta)))];
  }));
  multas.forEach(m => {
    const carId = autoDeMulta(m); if (!carId) return;
    const total = totalMulta(m), que = 'Multa' + (m.numeroActa ? ' ' + m.numeroActa : '') + ' del ' + dmy(m.fecha) + ' por ' + plata(total), ref = { id: m.id, multaId: m.id };
    const desc = descMulta.de.get(m), cobro = cobrosMulta.get(m.id), gasto = conVinculo.get(m);
    const alChofer = Boolean(cobro || m.descontada || m.descontadaDeposito || m.pasadaACargo), pagada = m.estado === 'pagada';
    const anulada = m.resultadoDescargo === 'aceptado' && !pagada;
    if (m.descontadaDeposito) {
      sumar(carId, 'recupero', 'multa', desc ? desc.fecha : m.fechaPago || m.fecha, desc ? Math.abs(num(desc.monto)) : total, { texto: que + ', descontada del depósito', choferId: m.choferId });
      if (!desc) dudar(carId, 'deposito', que + ': figura descontada del depósito, pero no se encontró el movimiento', ref);
    }
    if (anulada) { if (alChofer) dudar(carId, 'multa-anulada', que + ': está anulada por el descargo, pero se le cobró al chofer', ref); return; }
    // Sumada a la deuda del alquiler (`descontada`): lo que pague el chofer entra como alquiler, no se suma otra vez.
    const deLaEmpresa = pagada && (m.choferId ? m.pagadaPor === 'empresa' : m.pagadaPor !== 'chofer');
    if (alChofer && m.pagadaPor === 'chofer') dudar(carId, 'multa-pago', que + ': dice que la pagó el chofer, pero también se le cobró', ref);
    if (gasto) {
      if (m.pagadaPor === 'chofer') dudar(carId, 'multa-pago', que + ': dice que la pagó el chofer, pero hay un gasto cargado por esa multa', ref);
      return; // el costo ya está sumado como gasto
    }
    const cuenta = alChofer || deLaEmpresa, sinSaber = pagada && !cuenta && m.pagadaPor !== 'chofer';
    if (cuenta) sumar(carId, 'gasto', 'multa', m.fechaPago || cobro || (desc && desc.fecha) || m.fecha, total, { texto: que, choferId: alChofer ? m.choferId : '' });
    if (sinSaber) dudar(carId, 'multa-pagador', que + ': está pagada y tiene chofer, pero no dice quién la pagó. No se suma: completá "La pagó" en la multa', ref);
    const parecido = cuenta || sinSaber ? tomarGasto(g => !g.multaId && g.carId === carId && mismoMonto(m, g)) : null;
    if (parecido) dudar(carId, 'duplicado', 'Posible duplicado: ' + que + ' y un gasto de multa del ' + dmy(parecido.fecha) + ' por el mismo monto. ' + (cuenta ? 'Se sumaron los dos; si es la misma, borrá el gasto' : 'Se sumó solo el gasto'), ref);
  });

  /* Depósito: descuentos que no se sabe de qué son y liquidaciones viejas */
  const autoDelMov = m => m.carId || (cars.find(c => c.choferId && c.choferId === m.driverId) || {}).id || '';
  descMulta.sueltos.concat(descSin.sueltos).forEach(m => dudar(autoDelMov(m), 'deposito', 'Descuento del depósito de ' + plata(Math.abs(num(m.monto))) + ' del ' + dmy(m.fecha) + ' (' + (m.nota || 'sin nota') + ') que no corresponde a nada cargado: no se suma', { id: m.id }));
  depositos.filter(m => esMovimientoDeposito(m) && num(m.monto) < 0 && !m.paymentId && m.tipo !== 'devolucion' && (num(m.aplicado) > 0 || (m.aplicado == null && m.nota === 'Liquidación final')))
    .forEach(m => dudar(autoDelMov(m), 'deposito', 'Liquidación vieja del ' + dmy(m.fecha) + ': de ' + plata(-num(m.monto)) + ' del depósito no quedó anotado qué deuda cubrieron. No se suma', { id: m.id }));

  const depositosDe = agrupar(depositos.filter(esMovimientoDeposito), m => m.carId || '');
  const listos = new WeakMap();
  const auto = c => { if (!listos.has(c)) listos.set(c, resultado(c)); return listos.get(c); };
  let meses = null;
  return { auto, generales, porMes: () => meses || (meses = resultadoPorMes()) };

  /* ---------- El resultado del negocio, mes por mes ---------- */
  /* Los mismos movimientos que forman la rentabilidad de cada auto (también los de autos vendidos, borrados o sin auto) más
     los gastos generales. { meses: Map AAAA-MM → resultado, sinFecha }. En cada resultado, `entro`, `salio`, `generales` y
     `panol` son { ars, usd, movimientos } y `quedo` = entro − salio − generales, con la forma de enPeriodo.
     - Las cuotas en dólares cargadas en LD entran, con sus pesos al dólar de ese día. Lo que está solo en Kuotta no se conoce:
       `financiados` dice qué parte es de esos autos.
     - Las compras para el pañol (`panol`) no están en `generales`: se cuentan como gasto del auto cuando se usan, y si no,
       se restarían dos veces.
     - `sinPesos`: movimientos en dólares sin cotización, que faltan en las sumas en pesos. */
  function resultadoPorMes() {
    const deAutos = [...movs].flatMap(([carId, L]) => L.map(x => (x.clase === 'usd' ? { ...x, carId, clase: 'ingreso', monto: x.pesos || 0 } : { ...x, carId })));
    const mesDe = x => x.fecha.slice(0, 7), todos = deAutos.concat(movsGenerales), conMes = todos.filter(x => esMes(mesDe(x)));
    const financiados = new Set(cars.filter(esOFueFinanciado).map(c => c.id));
    const total = movimientos => ({ ars: suma(movimientos, x => x.monto), usd: movimientos.some(x => x.usd == null) ? null : suma(movimientos, x => x.usd), movimientos });
    const entra = x => x.clase !== 'gasto', sale = x => !entra(x) && !x.general;
    const armar = ([mes, L]) => {
      const cuentan = L.filter(x => !x.panol), suyos = cuentan.filter(x => financiados.has(x.carId));
      return [mes, {
        mes, entro: total(cuentan.filter(entra)), salio: total(cuentan.filter(sale)), generales: total(cuentan.filter(x => x.general)), panol: total(L.filter(x => x.panol)),
        quedo: enPeriodo({ movimientos: cuentan }), financiados: { entro: total(suyos.filter(entra)), salio: total(suyos.filter(sale)) },
        sinPesos: cuentan.filter(x => !x.monto).length,
      }];
    };
    return { meses: new Map([...agrupar(conMes, mesDe)].map(armar)), sinFecha: todos.length - conMes.length };
  }

  /* ---------- El resultado de un auto ---------- */
  function resultado(c) {
    const L = (movs.get(c.id) || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
    const revisar = [], avisar = (tipo, texto) => revisar.push({ tipo, texto });
    const total = clase => suma(L.filter(x => x.clase === clase), x => x.monto);
    const por = clase => { const o = {}; L.forEach(x => { if (x.clase === clase) o[x.cat] = cent((o[x.cat] || 0) + x.monto); }); return o; };
    const ingresos = total('ingreso'), recuperos = total('recupero'), gastosAuto = total('gasto'), ingresosUSD = total('usd');
    const fueFinanciado = esOFueFinanciado(c);
    const incompleto = fueFinanciado || ingresosUSD ? INCOMPLETO : '';
    // Los totales de Kuotta cargados a mano (kuotta.js) no entran acá: el neto sigue incompleto.
    const conTotales = c.kuotta && c.kuotta.cobrado != null && (c.kuotta.choferId || '') === (c.choferId || '');
    if (incompleto) avisar('kuotta', fueFinanciado ? (conTotales ? 'Es o fue financiado: lo cobrado en Kuotta va aparte y no está sumado en este resultado' : 'Es o fue financiado: faltan los totales de Kuotta') : 'Tiene cobros de cuotas en dólares: no se suman con los pesos. Si se cargaron por error, corregí el tipo del cobro');
    if ((D.sinLeer || []).length) avisar('lectura', 'No se pudo leer ' + D.sinLeer.join(', ') + ': la cuenta puede estar incompleta');

    const K = compraDe(c, D.cotizar), compra = K.compra.ars, patentamiento = K.patentamiento.ars, transferencia = K.transferencia.ars;
    const partes = [K.compra, K.patentamiento, K.transferencia, ...K.extras];
    const invertidoEn = k => (!K.hay || partes.some(x => x[k] == null) ? null : cent(partes.reduce((a, x) => a + x[k], 0)));
    if (!K.hay) avisar('compra', 'Falta el costo de compra: no se puede calcular el ROI ni cuándo se recupera');
    if (K.confirmar) avisar('moneda-compra', 'Confirmá la moneda (' + K.sinMoneda.join(', ') + '): no dice si son pesos o dólares y se toma en pesos');
    if (K.distintos) avisar('moneda-compra', 'El costo de compra en dólares y "Lo que pusiste en el auto, en dólares" son distintos: se usa el segundo');
    // La historia va desde la compra. Sin esa fecha, desde el primer movimiento.
    const primero = (L.find(x => esFecha(x.fecha)) || {}).fecha || '', compraOk = esFecha(c.fechaCompra) && c.fechaCompra <= hoy;
    const desde = compraOk ? c.fechaCompra : primero <= hoy ? primero : '';
    if (!compraOk) avisar('fecha-compra', (c.fechaCompra ? 'La fecha de compra no es válida' : 'Falta la fecha de compra') + (desde ? ': se cuenta desde el primer movimiento (' + dmy(desde) + ')' : ''));
    else if (primero && primero < desde) avisar('fecha-compra', 'Hay movimientos anteriores a la fecha de compra (el primero, del ' + dmy(primero) + '): están sumados, revisá las fechas');

    const hasta = c.vendido && esFecha(c.fechaVenta) && c.fechaVenta <= hoy ? c.fechaVenta : hoy;
    const meses = desde ? Math.max(0, Math.round((ms(hasta) - ms(desde)) / DIA / DIAS_MES * 10) / 10) : 0;
    const hace6 = sumarMeses(hasta, -6), ult6 = enPeriodo({ movimientos: L.filter(x => x.fecha > hace6) }, '', hasta);
    const precioVenta = c.vendido ? num(c.precioVenta) : 0;
    const cuandoSePaga = (falta, promedio6, motivo) => {
      if (incompleto) return { estado: 'incompleto', texto: INCOMPLETO };
      if (!K.hay) return { estado: 'sin-costo', texto: FALTA_COSTO };
      if (falta == null) return { estado: 'sin-cotizacion', texto: motivo };
      if (falta <= 0) return { estado: 'pago', texto: 'ya recuperó lo invertido' };
      if (c.vendido) return { estado: 'vendido', texto: 'se vendió antes de recuperar lo invertido' };
      if (!(promedio6 > 0)) return { estado: 'nunca', texto: 'a este ritmo no se paga' };
      const n = Math.ceil(falta / promedio6), fecha = n <= 1200 ? sumarMeses(hoy, n) : '';
      return { estado: 'falta', meses: n, fecha, texto: 'se paga en ' + n + (n === 1 ? ' mes' : ' meses') + (fecha ? ' (' + fecha.slice(5, 7) + '/' + fecha.slice(0, 4) + ')' : '') };
    };
    // El resultado en una moneda. `neto`, `invertido` y `venta` llegan en null si no se pueden calcular.
    const cerrar = ({ neto, invertido, neto6, venta, motivo }) => {
      // Con menos de un mes de historia se divide por uno, para no exagerar.
      const promedio = neto == null || !desde ? null : cent(neto / Math.max(1, meses));
      const promedio6 = promedio == null ? null : cent(neto6 / Math.max(1, Math.min(6, meses)));
      const falta = neto == null || invertido == null ? null : cent(invertido - neto);
      const roi = falta == null ? null : Math.round(neto / invertido * 1000) / 10;
      return { invertido, neto, roi, falta, promedio, promedio6, pago: cuandoSePaga(falta, promedio6, motivo), resultadoVenta: venta && falta != null ? cent(neto + venta - invertido) : null };
    };
    const enPesos = cerrar({ neto: incompleto ? null : cent(ingresos + recuperos - gastosAuto), invertido: invertidoEn('ars'), neto6: ult6.neto, venta: precioVenta, motivo: 'falta la cotización del día de la compra' });

    const T = enPeriodo({ movimientos: L, incompleto }).enUSD;
    const ventaUSD = precioVenta ? enDosMonedas(precioVenta, false, cotizacionDe(null, c.fechaVenta, D.cotizar)).usd : 0;
    const sinCotizacion = T.sinCotizacion + (K.hay ? partes.filter(x => x.usd == null).length : 0) + (ventaUSD == null ? 1 : 0);
    const enUSD = {
      ingresos: T.ingresos, recuperos: T.recuperos, gastos: T.gastos, compra: K.hay ? K.compra.usd : null, patentamiento: K.patentamiento.usd, transferencia: K.transferencia.usd,
      ...cerrar({ neto: T.neto, invertido: invertidoEn('usd'), neto6: ult6.enUSD.neto, venta: ventaUSD, motivo: textoSinCotizar(sinCotizacion) }),
      // `compraSinCotizar`: entre lo que falta está el dólar del día de la compra (o la fecha de compra).
      sinCotizacion, compraSinCotizar: K.hay && invertidoEn('usd') == null, incompleto: incompleto || textoSinCotizar(sinCotizacion),
    };
    // Los depósitos viejos sin auto son de este solo si es el único que tiene su chofer.
    const unico = c.choferId && cars.filter(x => x.choferId === c.choferId && !x.vendido).length <= 1;
    const custodia = (depositosDe.get(c.id) || []).concat(unico ? (depositosDe.get('') || []).filter(m => m.driverId === c.choferId) : []);
    const S = seguro.get(c.id) || [], seg = { cargado: suma(S, x => x.cargado), cobrado: suma(S, x => x.cobrado) };
    if (seg.cobrado > 0 && !seg.cargado) avisar('seguro', 'Se cobraron ' + plata(seg.cobrado) + ' de seguro al chofer, pero ningún gasto de seguro figura a su cargo: esos cobros no se suman');
    const gastosPor = por('gasto');
    return {
      incompleto, compra, patentamiento, transferencia, costosExtra: K.extras, monedaSinConfirmar: K.confirmar, ingresos, ingresosPor: por('ingreso'), ingresosUSD, recuperos, recuperosPor: por('recupero'),
      gastos: gastosAuto, gastosPor, gastosFijos: suma(Object.keys(gastosPor).filter(esCategoriaFija), k => gastosPor[k]),
      ...enPesos, enUSD, desde, hasta, meses, precioVenta,
      deposito: desgloseDeposito(custodia).custodia, seguroDelChofer: seg,
      movimientos: L, revisar: revisar.concat(dudas.get(c.id) || []),
    };
  }
}

// Lo de un período (los dos días incluidos) con la misma cuenta: para "este mes", el tablero y el mejor y peor mes.
// `cobrado` = ingresos + recuperos, en pesos. Las cuotas van aparte, en `usd`. `enUSD` es todo pasado a dólares, cuotas
// incluidas: una suma queda en null si a alguno de sus movimientos le falta la cotización. `movimientos`: los que se sumaron.
export function enPeriodo(r, desde = '', hasta = '9999-12-31') {
  const L = r.movimientos.filter(x => x.fecha >= desde && x.fecha <= hasta), t = clase => suma(L.filter(x => x.clase === clase), x => x.monto);
  const tUSD = (...clases) => { const M = L.filter(x => clases.includes(x.clase)); return M.some(x => x.usd == null) ? null : suma(M, x => x.usd); };
  const ingresos = t('ingreso'), recuperos = t('recupero'), gastos = t('gasto'), sinCotizacion = L.filter(x => x.usd == null).length;
  const enUSD = { ingresos: tUSD('ingreso', 'usd'), recuperos: tUSD('recupero'), gastos: tUSD('gasto'), sinCotizacion, incompleto: r.incompleto || textoSinCotizar(sinCotizacion) };
  enUSD.neto = enUSD.incompleto ? null : cent(enUSD.ingresos + enUSD.recuperos - enUSD.gastos);
  return { ingresos, recuperos, cobrado: cent(ingresos + recuperos), gastos, usd: t('usd'), neto: r.incompleto ? null : cent(ingresos + recuperos - gastos), enUSD, movimientos: L };
}

/* ---------- Para comparar y mostrar ---------- */
// Una fila del tablero semanal. Los gastos van siempre en pesos; a las cuotas en dólares no se les resta nada.
export function filaTablero(c, r, desde, hasta) {
  const p = enPeriodo(r, desde, hasta);
  return { c, cobrado: c.tipo === 'financiado' ? p.usd : p.cobrado, cobradoARS: p.cobrado, cobradoUSD: p.usd, gasto: p.gastos, neto: p.neto, enUSD: p.enUSD, incompleto: r.incompleto, periodo: p };
}
// El neto que manda: en dólares o, si no se pudo convertir, en pesos. Sirve para el signo, nunca para sumar.
export const netoPrincipal = r => (r.enUSD && r.enUSD.neto != null ? r.enUSD.neto : r.neto);
// De mayor a menor: primero los que tienen neto en dólares, después los que solo lo tienen en pesos y al final los que no tienen.
export function compararNetos(a, b) {
  const grupo = r => (r.enUSD && r.enUSD.neto != null ? 0 : r.neto != null ? 1 : 2);
  return grupo(a) - grupo(b) || (netoPrincipal(b) || 0) - (netoPrincipal(a) || 0);
}
// El orden del tablero: el peor primero. Los que no tienen neto van al final y los que solo lo tienen en pesos, antes que esos.
export const peorNetoPrimero = (a, b) => (a.neto == null) - (b.neto == null) || (a.neto == null ? 0 : (a.enUSD.neto == null) - (b.enUSD.neto == null) || compararNetos(b, a));
// Cuándo se paga, en la moneda que manda.
export const textoPago = r => (r.enUSD.pago.estado === 'sin-cotizacion' && r.pago.estado !== 'sin-cotizacion' ? 'en pesos, ' + r.pago.texto : r.enUSD.pago.texto);
// Suma de varios netos. En dólares queda en null si a alguno le falta la cotización. `sumados`: los que entraron.
export function sumarNetos(L) {
  const con = L.filter(r => r.neto != null), sinUSD = con.filter(r => !r.enUSD || r.enUSD.neto == null);
  const sinCotizacion = sinUSD.reduce((a, r) => a + ((r.enUSD || {}).sinCotizacion || 0), 0), motivo = con.length ? textoSinCotizar(sinCotizacion) : INCOMPLETO;
  return { n: con.length, sumados: con, neto: con.length ? suma(con, r => r.neto) : null, incompleto: con.length ? '' : INCOMPLETO, enUSD: { neto: con.length && !sinUSD.length ? suma(con, r => r.enUSD.neto) : null, sinCotizacion, incompleto: motivo } };
}
