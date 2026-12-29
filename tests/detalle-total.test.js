// Tocar un total y ver de dónde sale: la lista suma lo mismo que el número, en las dos monedas. Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb, ui } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { releerSerieDolar } from '../src/dolar.js';
import { cobrosDelMes, rentabilidadAuto, tableroSemanal, totalesTablero } from '../src/calc.js';
import { metaSemanal, metaSemanalView } from '../src/forms/meta-semanal.js';
import { detalleTotal, verDetalleTotal } from '../src/forms/detalle-total.js';
import { fichaActual, instalarRutas } from '../src/rutas.js';
import { viewPanel } from '../src/views/panel.js';
import { reportesCompleto as viewReportes } from './helpers/reportes.js';
import { listTablero, viewTablero } from '../src/views/tablero.js';
import { money, moneyUSD } from '../src/utils.js';
import { leerSerie } from '../supabase/functions/_shared/dolar.js';
// Estas pruebas miran la vista en dólares; la de pesos (la de entrada) está en tests/moneda-vista.test.js.
vi.mock('../src/moneda-vista.js', async orig => ({ ...(await orig()), monedaVista: () => 'USD', verEnDolares: () => true }));

const HOY = '2026-12-22'; // martes
const SERIE = [['2025-12-22', 1000], ['2026-11-10', 1250], ['2026-12-18', 1300], ['2026-12-21', 1400]].map(([fecha, venta]) => ({ fecha, compra: venta - 20, venta }));
const auto = (id, patente, choferId, o) => ({ id, patente, tipo: 'alquiler', choferId, inicio: '2025-12-22', monto: 100000, costoCompra: 10000000, costoCompraMoneda: 'ARS', fechaCompra: '2025-12-22', ...o });
const cobro = (id, carId, choferId, fecha, monto, o) => ({ id, carId, choferId, fecha, monto, tipo: 'alquiler', metodo: 'efectivo', ...o });
const DATOS = () => ({
  cars: [auto('a1', 'AA111AA', 'ana'), auto('a2', 'BB222BB', 'beto'), auto('a3', 'CC333CC', 'caro', { tipo: 'financiado', monto: 60, cuotas: 100 })],
  drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto <i>Prueba</i>' }, { id: 'caro', nombre: 'Caro Prueba' }],
  payments: [
    cobro('p1', 'a1', 'ana', '2026-11-10', 1250000), cobro('p2', 'a1', 'ana', '2026-12-18', 260000), cobro('p3', 'a1', 'ana', '2026-12-21', 140000),
    cobro('p4', 'a1', 'ana', '2026-12-18', 130000, { tipo: 'multa', multaIds: ['m1'] }), cobro('p5', 'a2', 'beto', '2026-12-21', 280000),
    cobro('p6', 'a3', 'caro', '2026-12-21', 60, { tipo: 'cuota' }), cobro('p7', 'a3', 'caro', '2026-12-18', 60, { tipo: 'cuota' }), cobro('p8', 'a3', 'caro', '2026-11-10', 250000),
  ],
  gastos: [
    { id: 'g1', carId: 'a1', categoria: 'repuestos', fecha: '2026-12-18', costo: 26000, descripcion: 'Pastillas' },
    { id: 'g2', carId: 'a1', categoria: 'otro', fecha: '2026-12-18', costo: 50, moneda: 'USD' },
    { id: 'g3', carId: 'a3', categoria: 'repuestos', fecha: '2026-12-21', costo: 14000 },
  ],
  multas: [{ id: 'm1', carId: 'a1', choferId: 'ana', fecha: '2026-11-10', monto: 130000, estado: 'pagada', fechaPago: '2026-12-18' }],
});
const limpio = s => s.replace(/\u00a0/g, ' ');
const modal = () => document.getElementById('modal');
const abierta = () => modal().classList.contains('open');
const pie = () => limpio(document.getElementById('detalle_total').textContent);
const rol = r => { S.profilesEnabled = true; S.profile = { id: 'u', rol: r, activo: true }; };
const conSerie = () => { localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: leerSerie(SERIE) })); releerSerieDolar(); };
const cargar = (o = {}) => { Object.assign(S, DATOS(), o); tocarDatos(); };
const pantalla = html => { document.getElementById('app').innerHTML = html; };
const tocables = () => [...document.querySelectorAll('#app .ver-total')];
const boton = (que, id) => tocables().find(b => b.getAttribute('onclick').includes("verDetalleTotal('" + que + "','" + id + "')"));
// Lo que hace el navegador al tocarlo.
function tocar(que, id) {
  const b = boton(que, id); expect(b, que + ' ' + id).toBeTruthy();
  const event = { stopPropagation: vi.fn() };
  new Function('event', 'verDetalleTotal', b.getAttribute('onclick'))(event, verDetalleTotal);
  expect(event.stopPropagation).toHaveBeenCalled(); expect(abierta()).toBe(true);
  return limpio(b.textContent);
}
// Suma lo que se lee en cada fila de la lista: { ars, usd }.
function sumaDeFilas() {
  const t = { ars: 0, usd: 0 };
  modal().querySelectorAll('[data-mov]').forEach(f => {
    for (const [, menos, moneda, n] of limpio(f.lastElementChild.textContent).matchAll(/(-?)(US\$|\$) ([\d.]+)/g)) t[moneda === '$' ? 'ars' : 'usd'] += (menos ? -1 : 1) * +n.replace(/\./g, '');
  });
  return t;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(HOY + 'T15:00:00Z') });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); releerSerieDolar();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  Object.assign(settings, { tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0, featuresMostradas: ['herramientasAvanzadas'], featuresOcultas: [], panelKpis: [] });
  Object.assign(S, { mantenimientos: [], repuestos: [], siniestros: [], depositos: [], inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {} });
  Object.assign(window, { closeModal, render: vi.fn() });
  Object.assign(ui, { tab: 'mas', masView: 'reportes', desdeMas: 0, showDesgloseCobrado: false });
  cargar();
});
afterEach(() => { closeModal(true); vi.advanceTimersByTime(400); vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; settings.featuresMostradas = []; localStorage.clear(); releerSerieDolar(); });

describe('Rentabilidad por auto', () => {
  it.each([['ingresos', 'ingresos', 3], ['recuperos', 'recuperos', 1], ['gastos', 'gastos', 3], ['neto', 'neto', 7]])('%s: la lista suma lo mismo que el total, en pesos y en dólares', (parte, campo, cuantos) => {
    conSerie(); pantalla(viewReportes());
    const r = rentabilidadAuto(S.cars[0]), numero = tocar('auto-' + parte, 'a1');
    expect(numero).toContain(limpio(money(r[campo])));
    expect(modal().querySelectorAll('[data-mov]')).toHaveLength(cuantos);
    expect(sumaDeFilas()).toEqual({ ars: r[campo], usd: r.enUSD[campo] });
    expect(pie()).toContain(limpio(money(r[campo]))); expect(pie()).toContain(limpio(moneyUSD(r.enUSD[campo])));
  });
  it('cada fila dice la fecha, el chofer y el monto, con lo más nuevo arriba y los gastos restando', () => {
    conSerie(); pantalla(viewReportes()); tocar('auto-neto', 'a1');
    const filas = [...modal().querySelectorAll('[data-mov]')].map(f => limpio(f.textContent));
    expect(filas[0]).toBe('Alquiler21/12/2026 · Ana PruebaUS$ 100 $ 140.000');
    expect(filas.find(f => f.startsWith('Repuestos'))).toBe('Repuestos18/12/2026 · Pastillas-US$ 20 -$ 26.000');
    expect(limpio(modal().textContent)).toContain('Resultado · AA111AA');
  });
  it('un financiado: las cuotas en dólares y los pesos quedan separados, y el resultado no se abre', () => {
    conSerie(); pantalla(viewReportes());
    expect(tocar('auto-ingresos', 'a3')).toBe('Ingresos $ 250.000 y US$ 120');
    expect(pie()).toBe('Total$ 250.000 y US$ 120');
    expect(sumaDeFilas()).toEqual({ ars: 250000, usd: 120 });
    expect(boton('auto-neto', 'a3')).toBeUndefined();
  });
  it('sin cotización: quedan los pesos, y dice qué falta', () => {
    pantalla(viewReportes()); tocar('auto-gastos', 'a1');
    const r = rentabilidadAuto(S.cars[0]);
    expect(r).toMatchObject({ gastos: 156000 }); expect(sumaDeFilas().ars).toBe(156000);
    expect(pie()).toBe('Total$ 156.000');
    expect(limpio(modal().textContent)).toContain('incompleto en dólares: 2 movimientos sin cotización');
    expect(limpio(modal().textContent)).toContain('no está sumado en los pesos'); // el gasto de US$ 50
  });
  it('un auto sin movimientos no tiene nada para tocar', () => {
    cargar({ payments: [], gastos: [], multas: [] }); pantalla(viewReportes());
    expect(tocables()).toHaveLength(0);
  });
});

describe('Panel', () => {
  it('cobrado del mes: todos los cobros del mes, con el auto y cada uno en su moneda', () => {
    ui.tab = 'panel'; ui.masView = ''; pantalla(viewPanel());
    const C = cobrosDelMes(0), numero = tocar('panel', 'cobrado'); // sin cotizaciones: cada parte en su moneda
    expect(C).toMatchObject({ ars: 810000, usd: 120 });
    expect(numero).toBe('$ 810.000 y US$ 120');
    expect(sumaDeFilas()).toEqual({ ars: C.ars, usd: C.usd }); expect(pie()).toBe('Total$ 810.000 y US$ 120');
    expect(modal().querySelectorAll('[data-mov]')).toHaveLength(C.cobros.length);
    const t = limpio(modal().textContent);
    expect(t).toContain('Cobrado en diciembre'); expect(t).toContain('BB222BB'); expect(t).toContain('Beto <i>Prueba</i>');
  });
  it('cobrado esta semana: solo alquileres y cuotas', () => {
    ui.tab = 'panel'; ui.masView = ''; pantalla(viewPanel());
    const m = metaSemanal();
    // Se llega desde la tarjeta de la semana del Panel → "Ver los cobros de la semana".
    expect(document.querySelector('#app .semana-cobro').getAttribute('onclick')).toBe('metaSemanalView()');
    metaSemanalView();
    const boton = [...modal().querySelectorAll('button')].find(b => b.textContent === 'Ver los cobros de la semana');
    expect(boton.getAttribute('onclick')).toBe("verDetalleTotal('semana','')");
    verDetalleTotal('semana', '');
    expect(sumaDeFilas()).toEqual({ ars: m.cobrado, usd: m.cobradoUSD }); expect(pie()).toBe('Total$ 420.000 y US$ 60');
  });
  it('el mes anterior, desde Reportes', () => {
    pantalla(viewReportes()); expect(tocar('mes', '1')).toBe('$ 1.500.000');
    expect(sumaDeFilas()).toEqual({ ars: 1500000, usd: 0 });
  });
});

describe('Tablero', () => {
  const ver = () => { ui.masView = 'tablero'; pantalla(viewTablero()); document.getElementById('list').innerHTML = listTablero(); };
  it('la ganancia de todos: suma igual y dice de qué auto es cada uno', () => {
    conSerie(); ver(); tocar('tablero', 'neto');
    const T = totalesTablero().neto;
    expect(sumaDeFilas()).toEqual({ ars: T.neto, usd: T.enUSD.neto });
    expect(modal().textContent).toContain('BB222BB'); expect(modal().textContent).not.toContain('CC333CC');
  });
  it('los financiados, aparte', () => {
    conSerie(); ver();
    expect(tocar('tablero', 'cuotas')).toBe('Cuotas US$ 120'); expect(sumaDeFilas()).toEqual({ ars: 0, usd: 120 }); closeModal(true);
    expect(tocar('tablero', 'gastos')).toBe('Gastos $ 14.000'); expect(sumaDeFilas()).toEqual({ ars: 14000, usd: 0 });
  });
  it('cada auto: cobrado, gasto y neto de los 7 días', () => {
    conSerie(); ver();
    const x = tableroSemanal().find(f => f.c.id === 'a1');
    tocar('tablero-cobrado', 'a1'); expect(sumaDeFilas()).toEqual({ ars: x.cobradoARS, usd: 0 }); closeModal(true);
    tocar('tablero-gastos', 'a1'); expect(sumaDeFilas()).toEqual({ ars: x.gasto, usd: x.enUSD.gastos }); closeModal(true);
    tocar('tablero-neto', 'a1'); expect(sumaDeFilas()).toEqual({ ars: x.neto, usd: x.enUSD.neto });
    expect(modal().textContent).not.toContain('1.250.000'); // el cobro de noviembre, fuera de los 7 días
  });
});

describe('quién lo ve', () => {
  it.each(['admin', 'supervisor'])('%s puede tocar los totales', r => {
    rol(r); pantalla(viewReportes()); expect(boton('auto-neto', 'a1')).toBeTruthy();
  });
  it.each(['empleado', 'lectura'])('%s no ve la rentabilidad ni puede abrir ninguna lista', r => {
    rol(r); pantalla(viewReportes());
    expect(document.getElementById('app').textContent).not.toContain('Rentabilidad por auto'); expect(tocables()).toHaveLength(0);
    pantalla(viewPanel()); expect(tocables()).toHaveLength(0);
    pantalla(viewTablero() + listTablero()); expect(tocables()).toHaveLength(0);
    verDetalleTotal('auto-neto', 'a1'); verDetalleTotal('mes', '0');
    expect(abierta()).toBe(false); expect(modal().innerHTML).toBe('');
  });
});

describe('solo lectura y volver', () => {
  it('no tiene campos, no cambia ningún dato y solo se puede cerrar', () => {
    const antes = JSON.stringify([S.cars, S.payments, S.gastos, S.multas]);
    pantalla(viewReportes()); tocar('auto-neto', 'a1');
    expect(modal().querySelectorAll('input,select,textarea')).toHaveLength(0);
    expect([...modal().querySelectorAll('button')].map(b => b.textContent)).toEqual(['Cerrar']);
    expect(JSON.stringify([S.cars, S.payments, S.gastos, S.multas])).toBe(antes);
  });
  it('Cerrar deja la pantalla como estaba, sin redibujarla', () => {
    instalarRutas(); pantalla(viewReportes()); const h = document.getElementById('app').innerHTML;
    tocar('auto-gastos', 'a1'); expect(fichaActual()).toMatchObject({ tipo: 'lista' });
    closeModal(); window.dispatchEvent(new Event('popstate')); // el Atrás que dispara el cierre
    expect(abierta()).toBe(false); expect(fichaActual()).toBeNull(); expect(document.body.style.overflow).toBe('');
    expect(window.render).not.toHaveBeenCalled(); expect(ui).toMatchObject({ tab: 'mas', masView: 'reportes' });
    expect(document.getElementById('app').innerHTML).toBe(h);
  });
  it('el botón Atrás del celular también cierra la lista y no cambia de pantalla', () => {
    instalarRutas(); pantalla(viewReportes()); tocar('auto-gastos', 'a1');
    window.dispatchEvent(new Event('popstate'));
    expect(abierta()).toBe(false); expect(window.render).not.toHaveBeenCalled(); expect(ui.masView).toBe('reportes');
  });
  it('si el auto ya no está, avisa y no abre nada', () => {
    expect(detalleTotal('auto-neto', 'no-existe')).toBeNull();
    verDetalleTotal('tablero-neto', 'no-existe'); expect(abierta()).toBe(false);
  });
});
