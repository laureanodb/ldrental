// Pestaña "Plata" de la ficha del auto: quién la ve y que muestre lo mismo que rentabilidadAuto. Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { releerSerieDolar } from '../src/dolar.js';
import { rentabilidadAuto } from '../src/calc.js';
import { dosMonedas } from '../src/rentabilidad-ui.js';
import { money, moneyUSD } from '../src/utils.js';
import { carForm, editarFichaAuto, setTabAuto } from '../src/forms/car.js';
import { FALTA_COSTO, INCOMPLETO } from '../supabase/functions/_shared/rentabilidad.js';
import { leerSerie } from '../supabase/functions/_shared/dolar.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
// Estas pruebas miran la vista en dólares; la de pesos (la de entrada) está en tests/moneda-vista.test.js.
vi.mock('../src/moneda-vista.js', async orig => ({ ...(await orig()), monedaVista: () => 'USD', verEnDolares: () => true }));

const HOY = '2026-12-22';
const SERIE = [['2025-12-22', 1000], ['2026-06-10', 1200], ['2026-11-10', 1250], ['2026-12-18', 1300], ['2026-12-21', 1400]].map(([fecha, venta]) => ({ fecha, compra: venta - 20, venta }));
const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2025-12-22', monto: 100000, costoCompra: 10000000, costoCompraMoneda: 'ARS', gastosPatentamiento: 500000, gastosPatentamientoMoneda: 'ARS', fechaCompra: '2025-12-22', ...o });
const cobro = (id, monto, o) => ({ id, carId: 'a1', choferId: 'ana', fecha: '2026-11-10', tipo: 'alquiler', metodo: 'efectivo', monto, ...o });
const gasto = (id, costo, o) => ({ id, carId: 'a1', categoria: 'repuestos', fecha: '2026-12-18', costo, ...o });
const limpio = s => s.replace(/\u00a0/g, ' ');
const el = q => document.querySelector('#modal ' + q);
const panel = () => el('.tabpanel[data-tab="plata"]');
const texto = () => limpio(panel().textContent);
const grupoDe = k => panel().querySelector('[data-grupo="plata:' + k + '"]');
const solapas = () => [...document.querySelectorAll('#modal .tabs[data-scope="auto"] .tab')].map(b => b.textContent);
const rol = r => { S.profilesEnabled = true; S.profile = { id: 'u', rol: r, activo: true }; };
const conSerie = () => { localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: leerSerie(SERIE) })); releerSerieDolar(); };
let base;
function abrir(o = {}) {
  const D = { cars: [auto()], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }], payments: [], gastos: [], mantenimientos: [], repuestos: [], siniestros: [], multas: [], depositos: [], ...o };
  Object.assign(S, D); tocarDatos(); base = usarBaseFalsa(JSON.parse(JSON.stringify(D)));
  carForm('a1');
  return rentabilidadAuto(S.cars[0]);
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(HOY + 'T15:00:00Z') });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); releerSerieDolar();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  Object.assign(settings, { tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0 });
  Object.assign(S, { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {} });
  Object.assign(window, { render: () => {}, setTabAuto });
});
afterEach(() => { closeModal(true); vi.advanceTimersByTime(400); vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; localStorage.clear(); releerSerieDolar(); });

const MOVIMIENTOS = {
  payments: [cobro('p1', 1250000), cobro('p2', 1000000, { fecha: '2025-12-22' }), cobro('p3', 130000, { fecha: '2026-12-18', tipo: 'multa', multaIds: ['m1'] })],
  gastos: [gasto('g1', 260000, { descripcion: 'Pastillas <b>freno</b>' })],
  multas: [{ id: 'm1', carId: 'a1', choferId: 'ana', fecha: '2026-11-10', monto: 130000, estado: 'pagada', fechaPago: '2026-12-18', numeroActa: 'ACT-5521' }],
  depositos: [{ id: 'd1', driverId: 'ana', carId: 'a1', fecha: '2025-12-22', monto: 777000 }],
};

describe('quién la ve', () => {
  it.each(['admin', 'supervisor'])('%s la ve, y las demás pestañas siguen igual', r => {
    rol(r); abrir(MOVIMIENTOS);
    expect(solapas()).toEqual(['Datos', 'Contrato', 'Seguro', 'Mantenimiento', 'Gastos', 'Plata', 'Historial']);
    expect(panel()).toBeTruthy();
  });
  it.each(['empleado', 'lectura'])('%s no la ve, ni queda escondida en la página', r => {
    rol(r); abrir(MOVIMIENTOS);
    expect(solapas()).toEqual(['Datos', 'Contrato', 'Seguro', 'Mantenimiento', 'Gastos', 'Historial']);
    expect(panel()).toBeNull();
  });
  it('un auto nuevo no la tiene', () => { abrir(); carForm(); expect(panel()).toBeNull(); });
});

describe('lo que muestra', () => {
  it('los totales son los de rentabilidadAuto, en dólares con los pesos al lado', () => {
    conSerie(); const r = abrir(MOVIMIENTOS), U = r.enUSD, t = texto();
    expect(r).toMatchObject({ ingresos: 2250000, recuperos: 130000, gastos: 390000, neto: 1990000, invertido: 10500000, deposito: 777000 });
    expect(U.neto).toBe(1800);
    expect(t).toContain('Cobrado' + limpio(dosMonedas(U.ingresos, r.ingresos)));
    expect(t).toContain('Recuperado del chofer' + limpio(dosMonedas(U.recuperos, r.recuperos)));
    expect(t).toContain('Gastos' + limpio(dosMonedas(U.gastos, r.gastos)));
    expect(t).toContain('Resultado' + limpio(moneyUSD(U.neto) + ' ' + money(r.neto)));
    expect(t).toContain('Falta recuperar' + limpio(moneyUSD(U.falta) + ' ' + money(r.falta)));
    expect(t).toContain('Total' + limpio(moneyUSD(U.invertido) + ' ' + money(r.invertido)));
    expect(t).toContain('Depósito en custodia' + limpio(money(r.deposito))); expect(t).toContain('no es un ingreso');
  });
  it('está cada movimiento una vez, plegado, del más nuevo al más viejo y por año', () => {
    conSerie(); const r = abrir(MOVIMIENTOS);
    expect(panel().querySelectorAll('[data-mov]')).toHaveLength(r.movimientos.length);
    const cobros = grupoDe('cobros'); expect(cobros.open).toBe(false);
    expect([...cobros.querySelectorAll('.grupo-c summary')].map(x => limpio(x.textContent))).toEqual(['2026 (1) · US$ 1.000 ($ 1.250.000)', '2025 (1) · US$ 1.000 ($ 1.000.000)']);
    expect(limpio(cobros.querySelector('[data-mov]').textContent)).toBe('Alquiler10/11/2026 · Ana PruebaUS$ 1.000 $ 1.250.000');
    expect(limpio(grupoDe('recuperos').textContent)).toContain('Multa cobrada al chofer');
    const g = grupoDe('gastos'); expect(g.querySelectorAll('[data-mov]')).toHaveLength(2);
    expect(g.textContent).toContain('Pastillas <b>freno</b>'); // lo que escribió la persona va como texto
  });
  it('sin cotizaciones muestra los pesos y dice qué falta', () => {
    const r = abrir(MOVIMIENTOS);
    expect(r.enUSD.neto).toBeNull();
    expect(texto()).toContain('Resultado' + limpio(money(r.neto)) + 'incompleto en dólares');
  });
  it('un gasto en dólares sin cotización no aparece como $ 0', () => {
    abrir({ gastos: [gasto('g1', 80, { moneda: 'USD' })] });
    expect(limpio(grupoDe('gastos').querySelector('[data-mov]').textContent)).toMatch(/US\$ 80$/);
  });
  it('moneda sin confirmar: lo dice en el importe que corresponde y en los datos para revisar', () => {
    const viejo = auto(); delete viejo.costoCompraMoneda;
    const r = abrir({ cars: [viejo] });
    expect(texto()).toContain('Compra · 22/12/2025Confirmá la moneda'); expect(texto()).toContain('Patentamientocargado en pesos');
    r.revisar.forEach(x => expect(texto()).toContain(x.texto));
  });
  it('sin costo de compra: lo avisa y muestra igual el resultado', () => {
    const r = abrir({ cars: [auto({ costoCompra: 0, costoCompraMoneda: '', gastosPatentamiento: 0 })], payments: [cobro('p1', 500000)] });
    expect(r).toMatchObject({ invertido: null, neto: 500000 });
    const t = texto();
    expect(t).toContain(FALTA_COSTO); expect(t).toContain('Resultado' + limpio(money(500000))); expect(t).not.toContain('Falta recuperar');
    expect(t).not.toMatch(/undefined|NaN|null/);
  });
  it('financiado: resultado incompleto, con las cuotas en dólares sin sumarlas a los pesos', () => {
    const r = abrir({ cars: [auto({ tipo: 'financiado', monto: 60, cuotas: 100 })], payments: [cobro('p1', 60, { tipo: 'cuota' }), cobro('p2', 250000, { fecha: '2026-06-10' })] });
    expect(r.neto).toBeNull();
    const t = texto();
    expect(t).toContain('Resultado' + INCOMPLETO); expect(t).toContain('CobradoUS$ 60 y $ 250.000');
    expect(limpio(grupoDe('cobros').querySelector('[data-mov="usd"]').textContent)).toMatch(/US\$ 60$/);
    expect(t).not.toMatch(/undefined|NaN|null/);
  });
  it('vendido: suma el resultado de la venta, igual que en Historial', () => {
    conSerie(); const r = abrir({ ...MOVIMIENTOS, cars: [auto({ tipo: 'disponible', choferId: '', vendido: true, precioVenta: 13000000, fechaVenta: '2026-12-18' })] });
    const esperado = limpio(moneyUSD(r.enUSD.resultadoVenta) + ' ' + money(r.resultadoVenta));
    expect(r.resultadoVenta).toBe(4490000);
    expect(texto()).toContain('Resultado con la venta' + esperado);
    expect(limpio(el('.tabpanel[data-tab="hist"]').textContent)).toContain('Resultado' + esperado);
  });
  it('un auto sin nada cargado no se rompe', () => {
    abrir({ cars: [{ id: 'a1', patente: 'X', tipo: 'disponible' }], drivers: [] });
    expect(texto()).toContain('Sin movimientos'); expect(texto()).not.toMatch(/undefined|NaN|null/);
  });
});

describe('solo lectura y navegación', () => {
  it('no tiene campos ni botones, y abrirla no guarda nada', () => {
    const antes = JSON.stringify(MOVIMIENTOS); abrir(MOVIMIENTOS); const guardado = JSON.stringify(base.filas('cars'));
    setTabAuto('plata');
    expect(panel().style.display).toBe(''); expect(el('.tab.on').textContent).toBe('Plata');
    expect(panel().querySelectorAll('input,select,textarea,button:not(.ayuda-btn)')).toHaveLength(0); // el "?" solo despliega la explicación
    expect(JSON.stringify(MOVIMIENTOS)).toBe(antes); expect(JSON.stringify(base.filas('cars'))).toBe(guardado);
  });
  it('Editar desde Plata lleva a Datos y Cerrar cierra la ficha', () => {
    abrir(MOVIMIENTOS); setTabAuto('plata'); editarFichaAuto();
    expect(el('.tab.on').textContent).toBe('Datos'); expect(panel().style.display).toBe('none');
    setTabAuto('plata'); closeModal();
    expect(document.getElementById('modal').classList.contains('open')).toBe(false);
  });
});

describe('otros costos de la compra', () => {
  it('se ven en "Lo que pagaste" y suman al total', () => {
    conSerie();
    const r = abrir({ cars: [auto({ costosExtra: [{ id: 'x1', nombre: 'Equipo de GNC', monto: 1000000, moneda: 'ARS' }, { id: 'x2', nombre: 'Gestoría', monto: 100, moneda: 'USD' }] })] });
    expect(r.invertido).toBe(10500000 + 1000000 + 100000);
    expect(r.enUSD.invertido).toBe(10500 + 1000 + 100);
    expect(texto()).toContain('Equipo de GNC');
    expect(texto()).toContain('Gestoría');
  });
});
