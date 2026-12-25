// "Resultado por mes": lo que entró, lo que salió, los gastos generales y lo que quedó, con las reglas de la rentabilidad.
// Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { releerSerieDolar } from '../src/dolar.js';
import { gastosSinAuto, rentabilidadAuto, resultadoPorMes } from '../src/calc.js';
import { verDetalleTotal } from '../src/forms/detalle-total.js';
import { aplicarRuta, rutaDePantalla } from '../src/rutas.js';
import { goMas, viewMas } from '../src/views/mas.js';
import { viewReportes } from '../src/views/reportes.js';
import { viewResultadoMes } from '../src/views/resultado-mes.js';
import { enPeriodo } from '../supabase/functions/_shared/rentabilidad.js';
import { leerSerie } from '../supabase/functions/_shared/dolar.js';
// Estas pruebas miran la vista en dólares; la de pesos (la de entrada) está en tests/moneda-vista.test.js.
vi.mock('../src/moneda-vista.js', async orig => ({ ...(await orig()), monedaVista: () => 'USD', verEnDolares: () => true }));

const HOY = '2026-12-22';
const SERIE = [['2026-11-10', 1250], ['2026-12-18', 1300], ['2026-12-21', 1400]].map(([fecha, venta]) => ({ fecha, compra: venta - 20, venta }));
const auto = (id, patente, choferId, o) => ({ id, patente, tipo: 'alquiler', choferId, inicio: '2026-11-01', monto: 100000, costoCompra: 10000000, costoCompraMoneda: 'ARS', fechaCompra: '2026-12-18', ...o });
const cobro = (id, fecha, monto, o) => ({ id, carId: 'a1', choferId: 'ana', fecha, monto, tipo: 'alquiler', metodo: 'efectivo', ...o });
const gasto = (id, fecha, costo, o) => ({ id, carId: 'a1', categoria: 'repuestos', fecha, costo, ...o });
const DATOS = () => ({
  cars: [auto('a1', 'AA111AA', 'ana'), auto('a3', 'CC333CC', 'caro', { tipo: 'financiado', monto: 60, cuotas: 100 })],
  drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'caro', nombre: 'Caro Prueba' }],
  payments: [cobro('p1', '2026-11-10', 1250000), cobro('p2', '2026-12-18', 260000), cobro('p3', '2026-12-21', 140000, { metodo: 'deposito' })],
  gastos: [gasto('g1', '2026-12-18', 26000), gasto('g2', '2026-12-21', 70000, { carId: '', categoria: 'otro', descripcion: 'Contador' })],
  mantenimientos: [{ id: 'm1', carId: 'a1', fecha: '2026-12-18', costo: 13000, label: 'Aceite' }],
  depositos: [{ id: 'd1', driverId: 'ana', carId: 'a1', fecha: '2026-12-18', monto: 500000, tipo: 'garantia' }, { id: 'd2', driverId: 'ana', carId: 'a1', fecha: '2026-12-21', monto: -140000, tipo: 'aplicacion', paymentId: 'p3' }],
  repuestos: [], multas: [], siniestros: [],
});
const limpio = s => s.replace(/\u00a0/g, ' ');
// Los datos de siempre más los de `o`.
const poner = (o = {}) => { const D = DATOS(); Object.keys(o).forEach(k => { D[k] = D[k].concat(o[k]); }); Object.assign(S, D); tocarDatos(); };
const pantalla = () => { document.getElementById('app').innerHTML = viewResultadoMes(); };
const meses = () => [...document.querySelectorAll('#app [data-mes]')].map(x => x.dataset.mes);
const texto = m => limpio(document.querySelector('#app [data-mes="' + m + '"]').textContent);
const abierta = () => document.getElementById('modal').classList.contains('open');
const rol = r => { S.profilesEnabled = true; S.profile = { id: 'u', rol: r, activo: true }; };
const conSerie = () => { localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: leerSerie(SERIE) })); releerSerieDolar(); };
const sinSerie = () => { localStorage.clear(); releerSerieDolar(); };
const diciembre = () => resultadoPorMes().meses.get('2026-12');
// Toca un número y devuelve lo que decía, la suma de lo que se lee en las filas y el total de la lista.
function tocar(parte, mes = '2026-12') {
  const b = [...document.querySelectorAll('#app .ver-total')].find(x => x.getAttribute('onclick').includes("('resultado-" + parte + "','" + mes + "')"));
  expect(b, parte + ' ' + mes).toBeTruthy();
  new Function('event', 'verDetalleTotal', b.getAttribute('onclick'))({ stopPropagation() {} }, verDetalleTotal);
  const suma = { ars: 0, usd: 0 }, filas = [...document.querySelectorAll('#modal [data-mov]')];
  filas.forEach(f => {
    for (const [, menos, moneda, n] of limpio(f.lastElementChild.textContent).matchAll(/(-?)(US\$|\$) ([\d.]+)/g)) suma[moneda === '$' ? 'ars' : 'usd'] += (menos ? -1 : 1) * +n.replace(/\./g, '');
  });
  return { numero: limpio(b.textContent), suma, total: limpio(document.getElementById('detalle_total').textContent), filas: filas.map(f => limpio(f.textContent)) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(HOY + 'T15:00:00Z') });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); conSerie();
  Object.assign(S, { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {}, user: { id: 'u', email: 'admin@ejemplo.com' }, profilesEnabled: false, profile: null });
  Object.assign(settings, { tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0, featuresMostradas: [], featuresOcultas: [], permisosSecciones: {} });
  Object.assign(ui, { tab: 'mas', masView: 'resultadomes', desdeMas: 0, resultadoMes: '6' });
  Object.assign(window, { closeModal, render: vi.fn(), toast: vi.fn(), scrollTo: vi.fn() });
  poner();
});
afterEach(() => {
  closeModal(true); vi.useRealTimers(); vi.restoreAllMocks();
  S.user = null; S.profilesEnabled = false; S.profile = null; ui.masView = ''; ui.resultadoMes = '6'; settings.permisosSecciones = {}; sinSerie();
});

describe('los números de un mes', () => {
  it('entró, salió, generales y quedó, en dólares con los pesos al lado', () => {
    pantalla();
    expect(texto('2026-12')).toBe('Diciembre de 2026EntróUS$ 300 $ 400.000Salió en gastos de autosUS$ 30 $ 39.000Gastos generalesUS$ 50 $ 70.000QuedóUS$ 220 $ 291.000');
    expect(texto('2026-11')).toContain('QuedóUS$ 1.000 $ 1.250.000');
  });
  it.each([['entro', 2, 400000, 300], ['salio', 2, 39000, 30], ['generales', 1, 70000, 50], ['quedo', 5, 291000, 220]])('tocar "%s" abre su lista y la suma coincide', (parte, cuantos, ars, usd) => {
    pantalla(); const t = tocar(parte);
    expect(t.filas).toHaveLength(cuantos); expect(t.suma).toEqual({ ars, usd });
    expect(t.total).toBe('Total' + t.numero);
  });
  it('es la misma cuenta que la rentabilidad del auto y los gastos generales de Reportes', () => {
    const R = diciembre(), P = enPeriodo(rentabilidadAuto(S.cars[0]), '2026-12-01', '2026-12-31');
    expect([R.entro.ars, R.salio.ars, R.salio.usd]).toEqual([P.cobrado, P.gastos, P.enUSD.gastos]);
    expect(R.generales.ars).toBe(gastosSinAuto().total);
  });
  it('el depósito aplicado entra; el que está en custodia y la compra del auto, no', () => {
    pantalla(); const t = tocar('entro');
    expect(t.filas.find(f => f.includes('$ 140.000'))).toContain('Depósito aplicado');
    expect(t.filas.join()).not.toContain('500.000'); expect(tocar('quedo').filas.join()).not.toContain('10.000.000');
  });
  it('la semana adelantada, la devolución de adelantos, las ventas del pañol y el seguro a cargo del chofer quedan afuera, como en la rentabilidad', () => {
    poner({
      payments: [cobro('x1', '2026-12-18', 1000, { tipo: 'semana_adelantada' }), cobro('x2', '2026-12-18', 1000, { tipo: 'adelanto' }), cobro('x3', '2026-12-18', 1000, { tipo: 'otro', origen: 'panol' }), cobro('x4', '2026-12-18', 1000, { tipo: 'seguro' })],
      gastos: [gasto('x5', '2026-12-18', 1000, { categoria: 'seguro', recuperaDe: 'ana' })],
    });
    const R = diciembre();
    expect([R.entro.ars, R.salio.ars, R.quedo.neto]).toEqual([400000, 39000, 291000]);
  });
  it('lo recuperado del chofer entra y la multa sale', () => {
    poner({ payments: [cobro('x1', '2026-12-18', 13000, { tipo: 'multa', multaIds: ['mu'] })], multas: [{ id: 'mu', carId: 'a1', choferId: 'ana', fecha: '2026-11-10', monto: 13000, estado: 'pagada', fechaPago: '2026-12-18' }] });
    const R = diciembre();
    expect([R.entro.ars, R.salio.ars, R.quedo.neto]).toEqual([413000, 52000, 291000]);
  });
  it('un repuesto comprado para el pañol y usado en un auto resta una sola vez', () => {
    poner({
      gastos: [gasto('x1', '2026-12-18', 26000, { carId: '', descripcion: 'Compra pañol: Filtro (2 u.)' })],
      repuestos: [{ id: 'r1', nombre: 'Filtro', costoUnitario: 14000, movimientos: [{ id: 'v1', tipo: 'salida', carId: 'a1', cantidad: 1, costoUnitario: 14000, fecha: '2026-12-21' }] }],
    });
    pantalla(); const R = diciembre();
    expect([R.salio.ars, R.generales.ars, R.panol.ars, R.quedo.neto]).toEqual([53000, 70000, 26000, 277000]);
    expect(texto('2026-12')).toContain('Compras para el pañol (no restan acá)US$ 20 $ 26.000');
    expect(tocar('panol').suma).toEqual({ ars: 26000, usd: 20 });
  });
  it('los cobros de un auto que ya no está también son del mes', () => {
    poner({ payments: [cobro('x1', '2026-12-18', 1300, { carId: 'borrado' })] });
    expect(diciembre().entro.ars).toBe(401300);
  });
});

describe('dólares', () => {
  it('una cuota cargada en LD entra en dólares, con sus pesos de ese día, y se aclara lo de Kuotta', () => {
    poner({ payments: [cobro('c1', '2026-12-21', 60, { tipo: 'cuota', carId: 'a3', choferId: 'caro' })] }); pantalla();
    const t = tocar('entro');
    expect(t.numero).toBe('US$ 360 $ 484.000'); expect(t.suma).toEqual({ ars: 484000, usd: 360 });
    expect(texto('2026-12')).toContain('De esto, autos que son o fueron financiados: entró US$ 60 $ 84.000. Lo que está solo en Kuotta no está sumado.');
    expect(rentabilidadAuto(S.cars[1])).toMatchObject({ neto: null, ingresosUSD: 60 }); // la del auto no cambia
  });
  it('sin cotización quedan los pesos y dice qué falta', () => {
    sinSerie(); pantalla();
    expect(texto('2026-12')).toContain('Entró$ 400.000'); expect(texto('2026-12')).toContain('incompleto en dólares: 5 movimientos sin cotización');
    expect(tocar('salio').suma).toEqual({ ars: 39000, usd: 0 });
  });
  it('una cuota sin cotización avisa que los pesos están incompletos', () => {
    sinSerie(); poner({ payments: [cobro('c1', '2026-12-21', 60, { tipo: 'cuota', carId: 'a3' })] }); pantalla();
    expect(texto('2026-12')).toContain('Los pesos están incompletos: 1 movimiento en dólares sin cotización');
  });
});

describe('Quedó = Entró − Salió − Gastos generales, también en pesos', () => {
  const cierra = R => {
    expect(R.quedo.neto).toBeCloseTo(R.entro.ars - R.salio.ars - R.generales.ars, 2);
    expect(R.quedo.enUSD.neto).toBeCloseTo(R.entro.usd - R.salio.usd - R.generales.usd, 2);
  };
  it('con todas las clases de movimiento juntas: cuotas en dólares, depósito aplicado, recuperos, saldo de alquiler, gastos en dólares y pañol', () => {
    poner({
      drivers: [{ id: 'dani', nombre: 'Dani Prueba', cargosOtros: [{ id: 'k1', concepto: 'Saldo de alquiler', monto: 28000, fecha: '2026-12-01' }, { id: 'k2', concepto: 'Daños', monto: 14000, fecha: '2026-12-02' }] }],
      payments: [
        cobro('x1', '2026-12-21', 60, { tipo: 'cuota', carId: 'a3', choferId: 'caro' }),
        cobro('x2', '2026-12-21', 40, { tipo: 'cuota', carId: 'a3', choferId: 'caro', pesos: 50000, cotizacion: 1250 }), // pagada en pesos, a otro dólar
        cobro('x3', '2026-12-21', 42000, { tipo: 'cargo', choferId: 'dani' }),
        cobro('x4', '2026-12-18', 13000, { tipo: 'multa', multaIds: ['mu'] }),
        cobro('x5', '2026-12-18', 26000, { tipo: 'otro' }),
      ],
      multas: [{ id: 'mu', carId: 'a1', choferId: 'ana', fecha: '2026-11-10', monto: 13000, estado: 'pagada', fechaPago: '2026-12-18' }],
      siniestros: [{ id: 's1', carId: 'a1', choferId: 'ana', fecha: '2026-12-18', costoTaller: 39000, montoSeguro: 0, costoDescontadoDeposito: true }],
      depositos: [{ id: 'd3', driverId: 'ana', carId: 'a1', fecha: '2026-12-21', monto: -39000, tipo: 'descuento_siniestro', siniestroId: 's1' }],
      gastos: [gasto('x6', '2026-12-21', 10, { moneda: 'USD' }), gasto('x7', '2026-12-21', 5, { moneda: 'USD', carId: '', categoria: 'otro' }), gasto('x8', '2026-12-18', 26000, { carId: '', descripcion: 'Compra pañol: Filtro' })],
    });
    const R = diciembre(); cierra(R);
    // 400.000 + cuotas 84.000 y 50.000 + otras deudas 42.000 + multa 13.000 + otro 26.000 + siniestro descontado 39.000
    expect([R.entro.ars, R.salio.ars, R.generales.ars, R.quedo.neto]).toEqual([654000, 105000, 77000, 472000]);
    pantalla(); expect(tocar('quedo').suma.ars).toBe(472000);
  });
  it('con los pesos de diciembre que se vieron en producción', () => {
    Object.assign(S, { payments: [cobro('p1', '2026-12-18', 11395000), cobro('p2', '2026-12-21', 50000, { metodo: 'deposito' })], gastos: [gasto('g1', '2026-12-18', 225572)], mantenimientos: [] }); tocarDatos();
    cierra(diciembre()); pantalla();
    for (const n of ['$ 11.445.000', '$ 225.572', '$ 11.219.428']) expect(texto('2026-12')).toContain(n);
  });
});

describe('qué meses se ven', () => {
  it('los últimos, desde el primero con datos, y un mes sin movimientos lo dice', () => {
    poner({ payments: [cobro('x1', '2026-09-10', 1000)] }); pantalla();
    expect(meses()).toEqual(['2026-12', '2026-11', '2026-10', '2026-09']); expect(texto('2026-10')).toContain('Sin cobros ni gastos');
  });
  it('6 o 12 meses, o uno solo', () => {
    poner({ payments: [cobro('x1', '2025-03-10', 1000)] }); pantalla(); expect(meses()).toHaveLength(6);
    ui.resultadoMes = '12'; pantalla(); expect(meses()).toHaveLength(12);
    ui.resultadoMes = '2025-03'; pantalla(); expect(meses()).toEqual(['2025-03']);
    expect([...document.querySelectorAll('#resultado_mes option[selected]')].map(o => o.getAttribute('value'))).toEqual(['2025-03']);
  });
  it('un movimiento sin fecha no se pierde en silencio', () => {
    poner({ payments: [cobro('x1', '', 1000)] }); pantalla();
    expect(document.getElementById('app').textContent).toContain('Hay 1 movimiento sin una fecha válida');
  });
  it('sin datos no se rompe', () => {
    Object.assign(S, { cars: [], drivers: [], payments: [], gastos: [], mantenimientos: [], depositos: [] }); tocarDatos(); pantalla();
    expect(meses()).toEqual(['2026-12']);
  });
});

describe('quién lo ve', () => {
  it.each(['admin', 'supervisor'])('%s lo ve en Más y desde Reportes', r => {
    rol(r); expect(viewMas()).toContain('data-mes="2026-12"'); expect(viewReportes()).toContain("goMas('resultadomes')");
    ui.masView = ''; expect(viewMas()).toContain("goMas('resultadomes')");
  });
  it.each(['empleado', 'lectura'])('%s no lo ve ni puede abrir sus números', r => {
    rol(r);
    expect(viewResultadoMes()).toBe(''); expect(viewMas()).not.toContain('data-mes'); expect(viewReportes()).not.toContain("goMas('resultadomes')");
    ui.masView = ''; expect(viewMas()).not.toContain("goMas('resultadomes')");
    verDetalleTotal('resultado-quedo', '2026-12'); expect(abierta()).toBe(false);
  });
  it('si al supervisor le sacaron Reportes, tampoco entra', () => {
    rol('supervisor'); settings.permisosSecciones = { supervisor: { reportes: false } }; ui.masView = '';
    goMas('resultadomes'); expect(ui.masView).toBe('');
  });
  it('tiene su dirección', () => {
    expect(rutaDePantalla()).toBe('/mas/resultado-por-mes');
    ui.masView = ''; history.replaceState(null, '', '/mas/resultado-por-mes'); aplicarRuta();
    expect(ui.masView).toBe('resultadomes'); history.replaceState(null, '', '/');
  });
  it('es solo lectura: no cambia ningún dato', () => {
    const foto = () => JSON.stringify([S.cars, S.payments, S.gastos, S.mantenimientos, S.depositos]), antes = foto();
    pantalla(); tocar('quedo');
    expect(document.querySelectorAll('#modal input,#modal select,#modal textarea')).toHaveLength(0); expect(foto()).toBe(antes);
  });
});
