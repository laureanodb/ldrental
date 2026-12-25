// Rentabilidad por auto: una sola cuenta (_shared/rentabilidad.js) para la app y el bot. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { setQueue } from '../src/offline.js';
import { money } from '../src/utils.js';
import { autosSinRoiEnDolares, costoTotalAuto, gastosRepuestosPorAuto, gastosSinAuto, mejorPeorMesAuto, porcentajePerdidaGanancia, rankingRoiAutos, rentabilidadAuto, repartoSocios, tableroSemanal } from '../src/calc.js';
import { desgloseCobradoPorChofer } from '../src/asignaciones.js';
import { reportesCompleto as viewReportes } from './helpers/reportes.js';
import { listTablero } from '../src/views/tablero.js';
import { multaForm, saveMulta, descontarMultaDeDeposito } from '../src/forms/multa.js';
import { precioMinimoVenta } from '../src/forms/compras.js';
import { rankingFinanciaciones } from '../src/forms/financiados-ui.js';
import { FALTA_COSTO, INCOMPLETO, enPeriodo, prepararRentabilidad } from '../supabase/functions/_shared/rentabilidad.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-22';
const copia = x => JSON.parse(JSON.stringify(x));
const COLS = ['cars', 'drivers', 'payments', 'gastos', 'mantenimientos', 'repuestos', 'siniestros', 'multas', 'depositos'];
const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2025-12-22', monto: 100, costoCompra: 1000, costoCompraMoneda: 'ARS', gastosPatentamientoMoneda: 'ARS', fechaCompra: '2025-12-22', ...o });
const datos = (o = {}) => ({ ...Object.fromEntries(COLS.map(k => [k, []])), cars: [auto()], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }], hoy: HOY, ...o });
const cuenta = (o, id = 'a1') => { const D = datos(o); return prepararRentabilidad(D).auto(D.cars.find(c => c.id === id)); };
let n = 0;
const cobro = (monto, o) => ({ id: 'p' + (++n), carId: 'a1', choferId: 'ana', fecha: '2026-11-10', tipo: 'alquiler', metodo: 'efectivo', monto, ...o });
const gasto = (costo, o) => ({ id: 'g' + (++n), carId: 'a1', categoria: 'repuestos', fecha: '2026-11-11', costo, ...o });
const multa = o => ({ id: 'm1', carId: 'a1', choferId: 'ana', fecha: '2026-10-01', monto: 300, estado: 'pagada', fechaPago: '2026-10-20', numeroActa: 'ACT-5521', ...o });
const tipos = r => r.revisar.map(x => x.tipo);

describe('la cuenta', () => {
  it('neto, ROI, lo que falta y los promedios (antes, con 1000 cobrados decía "ya recuperado")', () => {
    const r = cuenta({ payments: [cobro(1000)], gastos: [gasto(800)] });
    expect(r).toMatchObject({ invertido: 1000, ingresos: 1000, recuperos: 0, gastos: 800, neto: 200, roi: 20, falta: 800, desde: '2025-12-22', meses: 12, revisar: [] });
    expect(r.promedio).toBeCloseTo(200 / 12, 1);
    expect(r.promedio6).toBeCloseTo(200 / 6, 1);
    expect(r.pago).toMatchObject({ estado: 'falta', meses: 25 });
  });
  it('lo invertido suma el patentamiento', () => {
    expect(cuenta({ cars: [auto({ gastosPatentamiento: 250 })], payments: [cobro(500)] })).toMatchObject({ compra: 1000, patentamiento: 250, invertido: 1250, roi: 40, falta: 750 });
  });
  it('cuándo se paga: usa los últimos 6 meses; en cero o negativo no se paga', () => {
    expect(cuenta({ payments: [cobro(500, { fecha: '2026-01-10' })] }).pago).toEqual({ estado: 'nunca', texto: 'a este ritmo no se paga' });
    expect(cuenta({ payments: [cobro(500, { fecha: '2026-01-10' })], gastos: [gasto(10)] }).pago.estado).toBe('nunca');
    expect(cuenta({ payments: [cobro(1000)] }).pago).toMatchObject({ estado: 'pago' });
  });
  it('sin costo de compra no hay ROI ni recupero, pero sí neto', () => {
    const r = cuenta({ cars: [auto({ costoCompra: 0, gastosPatentamiento: 50 })], payments: [cobro(500)] });
    expect(r).toMatchObject({ invertido: null, roi: null, falta: null, neto: 500, pago: { texto: FALTA_COSTO } });
    expect(tipos(r)).toContain('compra');
  });
  it('sin fecha de compra arranca en el primer movimiento y lo marca', () => {
    const r = cuenta({ cars: [auto({ fechaCompra: '' })], payments: [cobro(500, { fecha: '2026-06-22' })] });
    expect(r).toMatchObject({ desde: '2026-06-22', meses: 6 });
    expect(tipos(r)).toEqual(['fecha-compra']);
    expect(tipos(cuenta({ payments: [cobro(5, { fecha: '2024-01-01' })] }))).toEqual(['fecha-compra']); // movimientos antes de la compra
  });
  it('venta: neto + precio − invertido', () => {
    const vendido = auto({ tipo: 'disponible', choferId: '', vendido: true, precioVenta: 700, fechaVenta: '2026-12-01' });
    expect(cuenta({ cars: [vendido], payments: [cobro(1000)], gastos: [gasto(800)] })).toMatchObject({ precioVenta: 700, resultadoVenta: -100, hasta: '2026-12-01' });
    expect(cuenta({ cars: [{ ...vendido, costoCompra: 0 }] }).resultadoVenta).toBeNull();
  });
  it('un auto sin nada cargado no se rompe', () => {
    expect(cuenta({ cars: [{ id: 'a1', patente: 'X' }], drivers: [] })).toMatchObject({ neto: 0, promedio: null, meses: 0, invertido: null });
  });
});

describe('ingresos', () => {
  it('no son ingresos: depósito, semana adelantada, devolución de adelantos ni ventas del pañol', () => {
    const r = cuenta({
      payments: [cobro(100), cobro(7, { tipo: 'otro' }), cobro(20, { tipo: 'adelanto' }), cobro(30, { tipo: 'otro', nota: 'Compra en el pañol: 2 lámparas' }), cobro(40, { tipo: 'otro', origen: 'panol' })],
      depositos: [{ id: 'd1', driverId: 'ana', carId: 'a1', fecha: '2026-01-01', monto: 500 }, { id: 'd2', driverId: 'ana', carId: 'a1', fecha: '2026-01-01', monto: 90, tipo: 'semana_adelantada' }],
    });
    expect(r).toMatchObject({ ingresos: 107, ingresosPor: { alquiler: 100, anticipo: 7 }, recuperos: 0, neto: 107, deposito: 500 });
  });
  it('las otras deudas: el saldo de alquiler es ingreso; daños y otros bajan el gasto', () => {
    const cargosOtros = [{ id: 'k1', fecha: '2026-01-01', concepto: 'Saldo de alquiler', monto: 100 }, { id: 'k2', fecha: '2026-02-01', concepto: 'Daños en la puerta', monto: 60 }, { id: 'k3', fecha: '2026-03-01', concepto: 'Lavado', monto: 10 }];
    const r = cuenta({ drivers: [{ id: 'ana', cargosOtros }], payments: [cobro(165, { tipo: 'cargo' })] });
    expect(r).toMatchObject({ ingresosPor: { alquiler: 100 }, recuperosPor: { danos: 60, cargo: 5 }, neto: 165, revisar: [] });
  });
  it('un cobro imputado a un saldo de alquiler es ingreso; uno sin deuda anotada se avisa', () => {
    const drivers = [{ id: 'ana', cargosOtros: [{ id: 'k0', fecha: '2026-01-01', concepto: 'Lavado', monto: 50 }, { id: 'k1', fecha: '2026-02-01', concepto: 'Saldo de alquiler', monto: 50 }] }];
    expect(cuenta({ drivers, payments: [cobro(50, { tipo: 'cargo', imputadoACargo: { cargoId: 'k1', monto: 50, tipoAntes: 'alquiler' } })] })).toMatchObject({ ingresos: 50, recuperos: 0 });
    const r = cuenta({ payments: [cobro(80, { tipo: 'cargo' })] });
    expect(r.recuperos).toBe(80); expect(tipos(r)).toEqual(['cobro-cargo']);
  });
  it('el depósito aplicado cuenta cuando se aplica y según la deuda que cubre, una sola vez', () => {
    const r = cuenta({
      drivers: [{ id: 'ana', cargosOtros: [{ id: 'k2', fecha: '2026-02-01', concepto: 'Daños', monto: 60 }] }],
      payments: [cobro(200, { id: 'x1', metodo: 'deposito', fecha: '2026-12-05' }), cobro(60, { id: 'x2', tipo: 'cargo', metodo: 'deposito', fecha: '2026-12-05' })],
      depositos: [{ id: 'd1', driverId: 'ana', carId: 'a1', fecha: '2026-01-01', monto: 500 }, { id: 'd2', driverId: 'ana', carId: 'a1', fecha: '2026-12-05', monto: -200, tipo: 'aplicacion', paymentId: 'x1' }, { id: 'd3', driverId: 'ana', carId: 'a1', fecha: '2026-12-05', monto: -60, tipo: 'aplicacion', paymentId: 'x2' }],
    });
    expect(r).toMatchObject({ ingresos: 200, recuperos: 60, deposito: 240, revisar: [] });
    expect(enPeriodo(r, '2026-12-01', HOY)).toMatchObject({ cobrado: 260 });
    expect(enPeriodo(r, '2026-01-01', '2026-11-30')).toMatchObject({ cobrado: 0 });
  });
});

describe('gastos: cada uno una sola vez', () => {
  it('gastos vigentes, mantenimientos y pañol; lo pendiente de aprobación no', () => {
    const r = cuenta({
      gastos: [gasto(50, { categoria: 'seguro', generadoAuto: true, fecha: '2026-11-03' }), gasto(62, { categoria: 'seguro' }), gasto(999, { pendienteAprobacion: true })],
      mantenimientos: [{ id: 't1', carId: 'a1', fecha: '2026-11-01', costo: 30, label: 'Aceite' }, { id: 't2', carId: 'a1', fecha: '2026-11-01', costo: 888, pendienteAprobacion: true }],
      repuestos: [{ id: 'r1', nombre: 'Filtro', costoUnitario: 9, movimientos: [
        { id: 'v1', tipo: 'salida', carId: 'a1', cantidad: 2, costoUnitario: 5, fecha: '2026-11-02' }, { id: 'v2', tipo: 'salida', carId: 'a1', cantidad: 1, fecha: '2026-11-02' },
        { id: 'v3', tipo: 'salida', carId: 'a2', cantidad: 4, costoUnitario: 5, fecha: '2026-11-02' }, { id: 'v4', tipo: 'entrada', carId: 'a1', cantidad: 4, costoUnitario: 5, fecha: '2026-11-02' }, { id: 'v5', tipo: 'salida', cantidad: 1, costoUnitario: 5, fecha: '2026-11-02', venta: { choferId: 'ana' } }] }],
    });
    expect(r).toMatchObject({ gastos: 111, gastosPor: { seguro: 62, mantenimiento: 30, panol: 19 }, gastosFijos: 62, neto: -111 });
    expect(tipos(r)).toEqual(['panol']); // la salida sin el costo de ese día
  });
  it('siniestro: el neto si no se pasó a gasto; si se pasó, solo el gasto', () => {
    const s = { id: 's1', carId: 'a1', choferId: 'ana', fecha: '2026-11-05', costoTaller: 500, montoSeguro: 200 };
    expect(cuenta({ siniestros: [s] })).toMatchObject({ gastos: 300, gastosPor: { siniestro: 300 }, revisar: [] });
    expect(cuenta({ siniestros: [{ ...s, gastoGenerado: true }], gastos: [gasto(300, { categoria: 'siniestro', siniestroId: 's1' })] })).toMatchObject({ gastos: 300, revisar: [] });
    expect(cuenta({ siniestros: [s], gastos: [gasto(300, { categoria: 'siniestro', siniestroId: 's1' })] }).gastos).toBe(300); // el vínculo alcanza
    const perdido = cuenta({ siniestros: [{ ...s, gastoGenerado: true }] });
    expect(perdido.gastos).toBe(0); expect(tipos(perdido)).toEqual(['siniestro']);
    // El depósito descontado baja el gasto.
    expect(cuenta({ siniestros: [{ ...s, costoDescontadoDeposito: true }], depositos: [{ id: 'd', driverId: 'ana', fecha: '2026-11-20', monto: -300, tipo: 'descuento_siniestro', nota: 'Siniestro' }] })).toMatchObject({ gastos: 300, recuperos: 300, neto: 0, revisar: [] });
  });
  it('el seguro a cargo del chofer queda neutro, con sus cobros', () => {
    const r = cuenta({ gastos: [gasto(90, { categoria: 'seguro', recuperaDe: 'ana' })], payments: [cobro(70, { tipo: 'seguro' })] });
    expect(r).toMatchObject({ ingresos: 0, recuperos: 0, gastos: 0, neto: 0, seguroDelChofer: { cargado: 90, cobrado: 70 }, revisar: [] });
  });
  it('los gastos sin auto van aparte y no tocan a ningún auto', () => {
    const D = datos({ gastos: [gasto(400, { carId: '' }), gasto(100, { carId: '', descripcion: 'Compra pañol: aceite' })] }), R = prepararRentabilidad(D);
    expect(R.generales).toEqual({ total: 500, comprasPanol: 100 });
    expect(R.auto(D.cars[0]).gastos).toBe(0);
  });
});

describe('multas', () => {
  it('cobrada al chofer: el costo y su recupero, y vuelve a su auto aunque la pague teniendo otro', () => {
    expect(cuenta({ multas: [multa({ pagadaConCobro: 'x' })], payments: [cobro(300, { id: 'x', tipo: 'multa', multaIds: ['m1'] })] })).toMatchObject({ gastos: 300, recuperos: 300, neto: 0, revisar: [] });
    const o = { cars: [auto(), auto({ id: 'a2', patente: 'BB222BB' })], multas: [multa()], payments: [cobro(300, { carId: 'a2', tipo: 'multa', multaIds: ['m1'] })] };
    expect(cuenta(o)).toMatchObject({ gastos: 300, recuperos: 300 });
    expect(cuenta(o, 'a2')).toMatchObject({ gastos: 0, recuperos: 0 });
  });
  it('descontada del depósito: movimiento nuevo (con id) o viejo (por la nota)', () => {
    [{ multaId: 'm1' }, { nota: 'Multa Nº ACT-5521' }].forEach(x => expect(cuenta({ multas: [multa({ estado: 'pendiente', descontadaDeposito: true })], depositos: [{ id: 'd', driverId: 'ana', fecha: '2026-11-20', monto: -300, tipo: 'descuento_multa', ...x }] })).toMatchObject({ gastos: 300, recuperos: 300, revisar: [] }));
    const suelto = cuenta({ depositos: [{ id: 'd', driverId: 'ana', carId: 'a1', fecha: '2026-11-20', monto: -300, tipo: 'descuento_multa', nota: 'Multa' }] });
    expect(suelto.recuperos).toBe(0); expect(tipos(suelto)).toEqual(['deposito']);
  });
  it('sumada a la deuda: el costo cuenta y lo que paga el chofer entra por el alquiler, sin repetirse', () => {
    expect(cuenta({ multas: [multa({ descontada: true })], payments: [cobro(400)] })).toMatchObject({ ingresos: 400, recuperos: 0, gastos: 300, neto: 100 });
  });
  it('pasada a otras deudas: lo que se cobra es recupero de la multa', () => {
    expect(cuenta({ multas: [multa({ pasadaACargo: 'k' })], drivers: [{ id: 'ana', cargosOtros: [{ id: 'k', fecha: '2026-10-01', concepto: 'Multa', monto: 300 }] }], payments: [cobro(120, { tipo: 'cargo' })] })).toMatchObject({ gastos: 300, recuperosPor: { multa: 120 } });
  });
  it('quién la pagó: sin chofer, la empresa; con chofer y sin saberlo, no se suma y se lista', () => {
    expect(cuenta({ multas: [multa({ choferId: '' })] })).toMatchObject({ gastos: 300, revisar: [] });
    const r = cuenta({ multas: [multa()] });
    expect(r.gastos).toBe(0); expect(tipos(r)).toEqual(['multa-pagador']);
    expect(cuenta({ multas: [multa({ pagadaPor: 'empresa' })] })).toMatchObject({ gastos: 300, revisar: [] });
    expect(cuenta({ multas: [multa({ pagadaPor: 'chofer' })] })).toMatchObject({ gastos: 0, revisar: [] });
    expect(cuenta({ multas: [multa({ estado: 'pendiente' })] })).toMatchObject({ gastos: 0, revisar: [] });
  });
  it('un gasto de la misma multa: una vez si el vínculo es seguro; si no, avisa', () => {
    [{ multaId: 'm1' }, { descripcion: 'Multa acta ACT-5521' }].forEach(x => expect(cuenta({ multas: [multa({ choferId: '' })], gastos: [gasto(300, { categoria: 'multa', ...x })] })).toMatchObject({ gastos: 300, revisar: [] }));
    const r = cuenta({ multas: [multa({ choferId: '' })], gastos: [gasto(300, { categoria: 'multa' })] });
    expect(r.gastos).toBe(600); expect(tipos(r)).toEqual(['duplicado']);
  });
});

describe('financiados', () => {
  it('nunca un neto falso, y las cuotas en dólares no se suman con pesos', () => {
    const r = cuenta({ cars: [auto({ tipo: 'financiado' })], payments: [cobro(500, { tipo: 'cuota' }), cobro(1000)], gastos: [gasto(80)] });
    expect(r).toMatchObject({ incompleto: INCOMPLETO, ingresosUSD: 500, ingresos: 1000, gastos: 80, neto: null, roi: null, falta: null, promedio: null, promedio6: null, resultadoVenta: null, pago: { texto: INCOMPLETO } });
    expect(enPeriodo(r)).toMatchObject({ usd: 500, cobrado: 1000, neto: null });
    expect(tipos(r)).toEqual(['kuotta']);
  });
  it('también si lo fue antes', () => {
    [{ tipo: 'taller', tipoPrevioTaller: 'financiado' }, { historialChoferes: [{ id: 't', choferId: 'ana', desde: '2025-01-01', tipoContrato: 'financiado' }] }].forEach(o => expect(cuenta({ cars: [auto(o)] }).neto).toBeNull());
    expect(cuenta({ payments: [cobro(10, { tipo: 'cuota' })] }).neto).toBeNull();
  });
});

/* ---------- La app y el bot con los mismos datos ---------- */
const FLOTA = {
  cars: [
    auto({ costoCompra: 10000, gastosPatentamiento: 500, socios: [{ id: 'so', nombre: 'Socio', pct: 50 }] }),
    auto({ id: 'a2', patente: 'BB222BB', choferId: 'beto', costoCompra: 0, fechaCompra: '' }),
    auto({ id: 'a3', patente: 'CC333CC', choferId: 'caro', tipo: 'financiado', costoCompraUSD: 5000, cuotas: 100 }),
    auto({ id: 'a4', patente: 'DD444DD', choferId: '', tipo: 'disponible', vendido: true, precioVenta: 9000, fechaVenta: '2026-11-30' }),
  ],
  drivers: [{ id: 'ana', nombre: 'Ana Prueba', cargosOtros: [{ id: 'k1', fecha: '2026-05-01', concepto: 'Saldo de alquiler', monto: 100 }, { id: 'k2', fecha: '2026-06-01', concepto: 'Daños', monto: 200 }] }, { id: 'beto', nombre: 'Beto Ensayo' }, { id: 'caro', nombre: 'Caro Muestra' }],
  payments: [
    { id: 'q1', carId: 'a1', choferId: 'ana', fecha: '2026-12-20', tipo: 'alquiler', monto: 5000, metodo: 'efectivo' },
    { id: 'q2', carId: 'a1', choferId: 'ana', fecha: '2026-12-01', tipo: 'cargo', monto: 250, metodo: 'deposito' },
    { id: 'q3', carId: 'a1', choferId: 'ana', fecha: '2026-10-01', tipo: 'multa', monto: 300, multaIds: ['m1'] },
    { id: 'q4', carId: 'a1', choferId: 'ana', fecha: '2026-10-01', tipo: 'otro', monto: 77, nota: 'Compra en el pañol: 1 lámpara' },
    { id: 'q5', carId: 'a2', choferId: 'beto', fecha: '2026-08-01', tipo: 'alquiler', monto: 700 },
    { id: 'q6', carId: 'a3', choferId: 'caro', fecha: '2026-12-19', tipo: 'cuota', monto: 60 },
    { id: 'q7', carId: 'a1', choferId: 'ana', fecha: '2026-07-01', tipo: 'seguro', monto: 40 },
  ],
  gastos: [
    { id: 'h1', carId: 'a1', categoria: 'seguro', fecha: '2026-12-03', costo: 90, generadoAuto: true }, { id: 'h2', carId: 'a1', categoria: 'seguro', fecha: '2026-12-10', costo: 110 },
    { id: 'h3', carId: 'a1', categoria: 'siniestro', fecha: '2026-09-01', costo: 400, siniestroId: 's1' }, { id: 'h4', carId: 'a1', categoria: 'seguro', fecha: '2026-07-01', costo: 40, recuperaDe: 'ana' },
    { id: 'h5', carId: '', categoria: 'otro', fecha: '2026-12-01', costo: 1000 }, { id: 'h6', carId: 'a3', categoria: 'repuestos', fecha: '2026-12-18', costo: 30 },
  ],
  mantenimientos: [{ id: 't1', carId: 'a1', fecha: '2026-12-18', costo: 60, item: 'aceite', label: 'Aceite' }],
  repuestos: [{ id: 'r1', nombre: 'Filtro', stockActual: 5, movimientos: [{ id: 'v1', tipo: 'salida', carId: 'a1', cantidad: 2, costoUnitario: 25, fecha: '2026-12-17' }] }],
  siniestros: [{ id: 's1', carId: 'a1', fecha: '2026-09-01', costoTaller: 400, gastoGenerado: true }, { id: 's2', carId: 'a2', fecha: '2026-09-01', costoTaller: 150, montoSeguro: 50 }],
  multas: [multa(), multa({ id: 'm2', carId: 'a2', choferId: 'beto', numeroActa: 'Z-9' })],
  depositos: [{ id: 'd1', driverId: 'ana', carId: 'a1', fecha: '2026-01-01', monto: 500 }, { id: 'd2', driverId: 'ana', carId: 'a1', fecha: '2026-12-01', monto: -250, tipo: 'aplicacion', paymentId: 'q2' }],
};

describe('la app y el bot', () => {
  let base;
  const auto1 = id => S.cars.find(c => c.id === id);
  // El número como lo escribe el bot.
  const plata = x => Math.round(x).toLocaleString('es-AR');
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
    localStorage.clear(); setQueue([]);
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
    settings.mesesCerrados = []; settings.papelera = []; window.render = () => {};
    Object.assign(S, copia(FLOTA), { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {} });
    tocarDatos();
    base = usarBaseFalsa(copia(FLOTA));
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; });

  it('dan el mismo resultado para el mismo auto', async () => {
    const r = rentabilidadAuto(auto1('a1'));
    expect(r).toMatchObject({ invertido: 10500, ingresos: 5100, recuperos: 450, gastos: 920, neto: 4630, deposito: 250, revisar: [] });
    const f = cargarFuncion('whatsapp-webhook', copia(FLOTA)), t = await whatsapp(f, { texto: 'rentabilidad AA111AA' });
    const mes = enPeriodo(r, '2026-12-01', HOY);
    [r.ingresos, r.recuperos, r.gastos, r.neto, r.promedio, r.promedio6, r.invertido, r.falta, mes.neto, r.deposito].forEach(x => expect(t).toContain(plata(x)));
    expect(t).toContain(String(r.roi).replace('.', ',') + '%');
    expect(t).toContain(r.pago.texto);
  });
  it('los mismos avisos y el mismo motivo cuando falta algo', async () => {
    const f = cargarFuncion('whatsapp-webhook', copia(FLOTA));
    const b = rentabilidadAuto(auto1('a2')), t = await whatsapp(f, { texto: 'rentabilidad BB222BB' });
    expect(tipos(b).sort()).toEqual(['compra', 'fecha-compra', 'multa-pagador']);
    b.revisar.forEach(x => expect(JSON.parse('"' + t.match(/"body":"((?:[^"\\]|\\.)*)"/)[1] + '"')).toContain(x.texto));
    expect(t).toContain(FALTA_COSTO);
    const fin = await whatsapp(f, { texto: 'rentabilidad CC333CC' });
    expect(fin).toContain(INCOMPLETO); expect(fin).not.toMatch(/\*neto/);
  });
  it('el ranking y el tablero del bot usan la misma cuenta', async () => {
    const f = cargarFuncion('whatsapp-webhook', copia(FLOTA));
    const rank = await whatsapp(f, { texto: 'ranking rentabilidad' });
    expect(rank).toContain(plata(rentabilidadAuto(auto1('a1')).neto)); expect(rank).toContain(plata(rentabilidadAuto(auto1('a2')).neto));
    expect(rank).toContain('CC333CC: ' + INCOMPLETO);
    const tab = tableroSemanal(), t = await whatsapp(f, { texto: 'tablero' });
    expect(tab.find(x => x.c.id === 'a1')).toMatchObject({ cobrado: 5000, gasto: 110, neto: 4890 });
    expect(tab.find(x => x.c.id === 'a3')).toMatchObject({ cobrado: 60, gasto: 30, neto: null });
    expect(t).toContain(plata(4890)); expect(t).toContain(INCOMPLETO);
  });
  it('si el bot no puede leer una tabla, lo avisa', async () => {
    const f = cargarFuncion('whatsapp-webhook', copia(FLOTA), { errorAlLeer: t => (t === 'siniestros' ? { message: 'se cortó' } : null) });
    expect(await whatsapp(f, { texto: 'rentabilidad AA111AA' })).toContain('No se pudo leer siniestros');
  });
  it('en la app, todas las cuentas del auto salen de ahí', () => {
    const c = auto1('a1'), r = rentabilidadAuto(c);
    expect(costoTotalAuto(c)).toMatchObject({ invertido: 10500, gastos: 920, total: 11420 }); // el siniestro pasado a gasto, una vez
    // El ranking es en dólares: sin cotizaciones no hay ROI en dólares y el auto va aparte, con el motivo.
    expect(rankingRoiAutos()).toEqual([]);
    expect(autosSinRoiEnDolares()).toEqual([{ c, roiPesos: r.roi, incompleto: r.enUSD.incompleto }]);
    expect(r.enUSD).toMatchObject({ roi: null, neto: null, incompleto: expect.stringMatching(/^incompleto en dólares: \d+ movimientos sin cotización$/) });
    expect(porcentajePerdidaGanancia()).toMatchObject({ total: 2, ganancia: 2 });
    expect(repartoSocios(c).socios[0].monto).toBe(r.neto / 2);
    expect(precioMinimoVenta(c)).toMatchObject({ costo: 10500, rendido: 4630, sinPerder: 5870 });
    expect(precioMinimoVenta(auto1('a3'))).toBeNull();
    expect(mejorPeorMesAuto(c).mejor).toEqual(['2026-12', enPeriodo(r, '2026-12-01', '2026-12-31').neto]);
    expect(gastosRepuestosPorAuto('a1')).toBe(r.gastosPor.panol);
    expect(gastosSinAuto().total).toBe(1000);
    expect(rankingFinanciaciones()[0].recuperado).toBeNull();
  });
  it('por chofer: lo cobrado y los gastos suman lo mismo que el auto', () => {
    S.cars[0].historialChoferes = [{ id: 't1', choferId: 'ana', desde: '2025-12-22', hasta: null, estado: 'activa' }]; tocarDatos();
    expect(desgloseCobradoPorChofer(S.cars[0])).toEqual([{ choferId: 'ana', cobrado: 5550, gastos: 920, neto: 4630 }]);
  });
  it('Reportes y el tablero muestran el neto, los avisos y el motivo del financiado', () => {
    ui.tableroOrden = 'neto';
    const h = viewReportes();
    [money(4630), INCOMPLETO, FALTA_COSTO, 'Datos para revisar', 'Gastos generales (sin auto)', 'Falta recuperar'].forEach(x => expect(h).toContain(x));
    expect(h).not.toMatch(/ya recuperado|undefined|NaN/);
    expect(listTablero()).toContain(INCOMPLETO);
  });
  it('un cambio en los datos rehace la cuenta', () => {
    expect(rentabilidadAuto(auto1('a1')).neto).toBe(4630);
    S.gastos = S.gastos.concat([gasto(30)]);
    expect(rentabilidadAuto(auto1('a1')).neto).toBe(4600);
  });
  it('la multa guarda "La pagó" sin perder lo que no está en el formulario, y el descuento queda unido por id', async () => {
    S.multas[1] = Object.assign({}, S.multas[1], { pasadaACargo: 'zz' }); tocarDatos();
    multaForm('a2', 'm2');
    document.getElementById('mu_pagadaPor').value = 'empresa';
    await saveMulta('m2');
    expect(base.filas('multas').find(m => m.id === 'm2')).toMatchObject({ pagadaPor: 'empresa', pasadaACargo: 'zz' });
    await descontarMultaDeDeposito('m2');
    expect(base.filas('depositos').find(m => m.tipo === 'descuento_multa')).toMatchObject({ multaId: 'm2', monto: -300 });
  });
});
