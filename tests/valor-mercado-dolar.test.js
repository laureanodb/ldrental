// Valor de mercado con el dólar del día, y cuánto pierde cada auto por año en dólares. Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { setQueue } from '../src/offline.js';
import { releerSerieDolar } from '../src/dolar.js';
import { activarModoConsulta } from '../src/consulta.js';
import { campoDolar, cargaHtml, conValorDeHoy, perdidaAnual, textoPerdidaAnual } from '../src/valor-mercado.js';
import { guardarValoresMercado, valoresMercadoView } from '../src/forms/auto-extra.js';
import { carForm, editarFichaAuto, saveCar } from '../src/forms/car.js';
import { completarDato, guardarDatoFaltante } from '../src/forms/completar-dato.js';
import { elegirMonedaVista } from '../src/moneda-vista.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-22'; // martes
const copia = x => JSON.parse(JSON.stringify(x));
// [fecha, compra, venta]. No tiene el dólar de hoy: el último es de ayer y no es seguro para guardar.
const SERIE = [['2024-12-20', 980, 1000], ['2025-12-22', 1180, 1200], ['2026-06-10', 1230, 1250], ['2026-12-18', 1280, 1300], ['2026-12-21', 1380, 1400]];
const VIEJA = { fecha: '2026-06-10', valor: 12500000 };
const auto = o => ({ id: 'a1', patente: 'AA111AA', marca: 'Fiat', modelo: 'Cronos', tipo: 'disponible', choferId: '', costoCompra: 12000, costoCompraMoneda: 'USD', fechaCompra: '2024-12-20', ...o });
const el = id => document.getElementById(id);
const limpio = t => t.replace(/\u00a0/g, ' ');
const modal = () => limpio(el('modal').textContent);
const texto = html => { const d = document.createElement('div'); d.innerHTML = html; return limpio(d.textContent); };
const guardado = (id = 'a1') => base.filas('cars').find(c => c.id === id);
const hist = id => guardado(id).valorMercadoHist;
let base;
const cargar = (...L) => { S.cars = copia(L); base = usarBaseFalsa({ cars: copia(L) }); tocarDatos(); };
const conDolarDeHoy = () => { settings.dolarManual = 1500; }; // fijado en Ajustes: es una de las fuentes de la app
const cargarValores = async (valores, dolar) => {
  valoresMercadoView();
  document.querySelectorAll('.vm-valor').forEach(i => { if (valores[i.dataset.id] != null) i.value = valores[i.dataset.id]; });
  if (dolar != null) el('vm_dolar').value = dolar;
  await guardarValoresMercado();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); setQueue([]);
  localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: SERIE })); releerSerieDolar();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  Object.assign(settings, { mesesCerrados: [], papelera: [], tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0 });
  window.render = () => {};
  ['drivers', 'payments', 'gastos', 'mantenimientos', 'repuestos', 'siniestros', 'multas', 'depositos', 'inspecciones', 'recordatorios', 'sanciones', 'encuestas', 'proveedores', 'prospectos', 'gastosrecurrentes'].forEach(k => { S[k] = []; });
  S.pendientes = {}; cargar(auto());
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); delete window.render; setSb(null); S.user = null; S.cars = []; S.profilesEnabled = false; S.profile = null; settings.dolarManual = 0; localStorage.clear(); releerSerieDolar(); });

describe('guardar el valor con el dólar del día', () => {
  it('con el dólar de la app lo guarda solo y no pide nada; las entradas viejas quedan igual', async () => {
    conDolarDeHoy(); cargar(auto({ valorMercado: 12500000, valorMercadoHist: [VIEJA] }));
    valoresMercadoView(); expect(el('vm_dolar')).toBeNull();
    await cargarValores({ a1: '15.000.000' });
    expect(guardado().valorMercado).toBe(15000000);
    expect(hist()).toEqual([VIEJA, { fecha: HOY, valor: 15000000, dolar: 1500, dolarNombre: expect.stringContaining('fijado a mano') }]);
  });
  it('sin el dólar de hoy no usa el de ayer: queda sin dólar y avisa', async () => {
    await cargarValores({ a1: '14000000' });
    expect(hist()).toEqual([{ fecha: HOY, valor: 14000000 }]);
    expect(document.body.textContent).toContain('1 valor actualizado, sin el dólar de hoy');
  });
  it('el dólar escrito a mano se guarda y no se pierde al corregir el valor, aunque después la app tenga el suyo', async () => {
    await cargarValores({ a1: '14000000' }, '1.400');
    const manual = { dolar: 1400, dolarManual: true, dolarNombre: expect.stringContaining('a mano') };
    expect(hist()).toEqual([{ fecha: HOY, valor: 14000000, ...manual }]);
    await cargarValores({ a1: '13000000' }); expect(hist()).toEqual([{ fecha: HOY, valor: 13000000, ...manual }]);
    conDolarDeHoy(); await cargarValores({ a1: '12000000' }); expect(hist()).toEqual([{ fecha: HOY, valor: 12000000, ...manual }]);
  });
  it('se puede agregar o corregir el dólar de hoy sin cambiar el valor', async () => {
    await cargarValores({ a1: '14000000' }); await cargarValores({}, '1400');
    expect(hist()).toEqual([expect.objectContaining({ valor: 14000000, dolar: 1400 })]);
    await cargarValores({}, '1410,5'); expect(hist()).toEqual([expect.objectContaining({ dolar: 1410.5 })]);
  });
  it('un dólar mal escrito no guarda nada', async () => {
    await cargarValores({ a1: '14000000' }, 'mil'); expect(guardado()).not.toHaveProperty('valorMercado');
  });
  it('el que puso la app ese día no se pierde si después no está, ni lo pisa uno escrito para otro auto', () => {
    const c = { valorMercado: 100, valorMercadoHist: [{ fecha: HOY, valor: 100, dolar: 1450, dolarNombre: 'Dólar Blue' }] };
    expect(conValorDeHoy(c, 200, 0).valorMercadoHist).toEqual([{ fecha: HOY, valor: 200, dolar: 1450, dolarNombre: 'Dólar Blue' }]);
    expect(conValorDeHoy(c, 100, 1300)).toBeNull(); expect(conValorDeHoy(c, 100, 0)).toBeNull(); expect(campoDolar('x', c)).toBe('');
  });
  it('abrir las pantallas no guarda nada', () => {
    conDolarDeHoy(); cargar(auto({ valorMercado: 12500000, valorMercadoHist: [VIEJA] }));
    valoresMercadoView(); carForm('a1');
    expect(guardado().valorMercadoHist).toEqual([VIEJA]); expect(base.pedidos().filter(p => p.tabla === 'cars' && p.op !== 'select')).toEqual([]);
  });
  it('solo lectura y modo consulta no guardan ni ven el campo', async () => {
    const intento = async () => { valoresMercadoView(); expect(el('vm_dolar')).toBeNull(); document.querySelector('.vm-valor').value = '14000000'; await guardarValoresMercado(); expect(guardado()).not.toHaveProperty('valorMercado'); };
    S.profilesEnabled = true; S.profile = { rol: 'lectura', activo: true }; await intento();
    S.profile = { rol: 'admin', activo: true }; activarModoConsulta(1); await intento();
  });
});

describe('desde la ficha y desde los datos que faltan', () => {
  const ficha = async cambios => { carForm('a1'); editarFichaAuto(); Object.entries({ c_tipo: 'disponible', ...cambios }).forEach(([k, v]) => { el(k).value = v; }); await saveCar(null, 'a1'); };
  it('la ficha guarda el dólar escrito y no lo pierde al corregir el valor', async () => {
    await ficha({ c_valormercado: '14000000', c_dolarMercado: '1400' });    expect(hist()).toEqual([expect.objectContaining({ fecha: HOY, valor: 14000000, dolar: 1400, dolarManual: true })]);
    await ficha({ c_valormercado: '13000000' }); expect(hist()).toEqual([expect.objectContaining({ valor: 13000000, dolar: 1400, dolarManual: true })]);
  });
  it('guardar la ficha por otra cosa no toca el historial del valor', async () => {
    cargar(auto({ valorMercado: 12500000, valorMercadoHist: [VIEJA] }));
    await ficha({ c_color: 'Rojo' }); expect(guardado().color).toBe('Rojo'); expect(hist()).toEqual([VIEJA]);
  });
  it('un dólar mal escrito en la ficha no guarda', async () => {
    await ficha({ c_valormercado: '14000000', c_dolarMercado: 'x' }); expect(guardado()).not.toHaveProperty('valorMercadoHist');
  });
  it('"+ Valor de mercado" también deja la fecha y el dólar', async () => {
    window.carForm = () => {};
    completarDato('car', 'a1', 'Valor de mercado', 'ficha'); el('cd_v').value = '14.000.000'; el('cd_dolar').value = '1400'; await guardarDatoFaltante();
    expect(guardado().valorMercado).toBe(14000000); expect(hist()).toEqual([expect.objectContaining({ fecha: HOY, valor: 14000000, dolar: 1400 })]);
    delete window.carForm;
  });
});

describe('las entradas viejas', () => {
  it('usa el dólar de esa fecha si es seguro; si no, dice que falta', () => {
    expect(texto(cargaHtml(VIEJA))).toBe('$ 12.500.000 US$ 10.000');
    expect(texto(cargaHtml({ fecha: '2026-08-15', valor: 1000 }))).toContain('falta el dólar de ese día');
    expect(texto(cargaHtml({ fecha: '2026-12-22', valor: 1000 }))).toContain('falta el dólar'); // el de ayer no es seguro
  });
  it('la ficha las lista, con el texto guardado escapado', () => {
    cargar(auto({ valorMercado: 100, valorMercadoHist: [{ fecha: '2026-08-15', valor: 90 }, { fecha: '2026-12-18', valor: 100, dolar: 1300, dolarNombre: '<b id=malo>' }] }));
    carForm('a1');
    expect(modal()).toContain('Últimos valores cargados (2)'); expect(modal()).toContain('falta el dólar de ese día'); expect(el('malo')).toBeNull();
  });
});

describe('cuánto pierde por año, en dólares', () => {
  const con = (valor, dolar, fecha, o) => auto({ valorMercado: valor, valorMercadoHist: [{ fecha, valor, dolar }], ...o });
  it('costo en dólares: dos años justos', () => {
    const p = perdidaAnual(con(14000000, 1400, '2026-12-20'));
    expect(p).toMatchObject({ falta: [], anios: 2, perdida: 2000, porAnio: 1000, dolar: 1400, confirmar: false });
    const t = texto(textoPerdidaAnual(con(14000000, 1400, '2026-12-20')));
    expect(t).toContain('Pierde ~$ 1.400.000 US$ 1.000 por año'); expect(t).toContain('20/12/2024'); expect(t).toContain('20/12/2026');
    elegirMonedaVista('USD'); expect(texto(textoPerdidaAnual(con(14000000, 1400, '2026-12-20')))).toContain('Pierde ~US$ 1.000 $ 1.400.000');
  });
  it('costo en pesos: al dólar de la fecha de compra, no al de hoy', () => {
    expect(perdidaAnual(con(14000000, 1400, '2026-12-20', { costoCompra: 12000000, costoCompraMoneda: 'ARS' })).porAnio).toBe(1000);
  });
  it('un costo viejo sin moneda se toma en pesos y pide confirmarla; con costoCompraUSD manda ese', () => {
    const c = con(14000000, 1400, '2026-12-20', { costoCompra: 12000000, costoCompraMoneda: undefined });
    expect(perdidaAnual(c)).toMatchObject({ porAnio: 1000, confirmar: true }); expect(textoPerdidaAnual(c)).toContain('confirmá la moneda');
    expect(perdidaAnual({ ...c, costoCompraUSD: 14000 })).toMatchObject({ porAnio: 2000, confirmar: false });
  });
  it('si vale más de lo que costó, dice que sube', () => {
    expect(texto(textoPerdidaAnual(con(19600000, 1400, '2026-12-20')))).toMatch(/^Sube ~.*US\$ 1\.000 por año/);
  });
  it('menos de un año: la pérdida del período, con las fechas y sin llamarla anual', () => {
    const c = con(14000000, 1400, '2026-12-18', { fechaCompra: '2025-12-22' });
    expect(perdidaAnual(c)).toMatchObject({ perdida: 2000, porAnio: null });
    const t = texto(textoPerdidaAnual(c));
    expect(t).toMatch(/^Perdió .*US\$ 2\.000 en total entre la compra \(22\/12\/2025\) y el 18\/12\/2026 \(menos de un año/); expect(t).not.toContain('por año');
  });
  it('dice qué falta y no inventa', () => {
    const falta = o => perdidaAnual({ ...con(14000000, 1400, '2026-12-20'), ...o }).falta.join('|');
    expect(falta({ costoCompra: 0 })).toBe('el costo de compra');
    expect(falta({ fechaCompra: '' })).toBe('la fecha de compra');
    expect(falta({ costoCompraMoneda: 'ARS', fechaCompra: '2023-01-10' })).toBe('el dólar del día de la compra');
    expect(falta({ valorMercado: 0 })).toBe('el valor de mercado');
    expect(falta({ valorMercadoHist: [] })).toContain('de qué día es el valor');
    expect(falta({ valorMercadoHist: [{ fecha: '2026-08-15', valor: 14000000 }] })).toBe('el dólar del día en que se cargó el valor');
    expect(falta({ fechaCompra: '2026-12-20' })).toBe('un valor de mercado posterior a la compra');
    expect(perdidaAnual({ id: 'x' }).falta).toEqual(['el costo de compra', 'la fecha de compra', 'el valor de mercado']);
    expect(texto(textoPerdidaAnual({ id: 'x' }))).toContain('falta: el costo de compra, la fecha de compra, el valor de mercado.');
  });
  it('se ve en Valores de mercado y en la ficha, sin sacar la pérdida cada 10.000 km ni el aviso de la guía de precios', () => {
    cargar(auto({ valorMercado: 14000000, km: 30000, kmHistorial: [{ fecha: '2026-06-10', km: 20000 }, { fecha: '2026-12-20', km: 30000 }], valorMercadoHist: [{ fecha: '2026-06-10', valor: 15000000 }, { fecha: '2026-12-20', valor: 14000000, dolar: 1400 }] }));
    valoresMercadoView();
    expect(modal()).toMatch(/Pierde ~\$ 1\.000\.000 \([\d,]+%\) cada 10\.000 km/); expect(modal()).toContain('US$ 1.000 por año'); expect(modal()).toContain('InfoAuto');
    carForm('a1'); expect(modal()).toContain('US$ 1.000 por año');
  });
});
