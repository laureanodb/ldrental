// Pesos y dólares sin mezclar, y la rentabilidad en dólares con el dólar del día de cada movimiento. Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { setQueue } from '../src/offline.js';
import { save } from '../src/data.js';
import { cargarSerieDolar, conCotizacion, cotizar, releerSerieDolar } from '../src/dolar.js';
import { mejorPeorMesAuto, rankingRoiAutos, rentabilidadAuto, tableroSemanal } from '../src/calc.js';
import { desgloseCobradoPorChofer } from '../src/asignaciones.js';
import { listTablero, viewTablero } from '../src/views/tablero.js';
import { patrimonio, patrimonioView } from '../src/forms/patrimonio.js';
import { simuladorFinanciacionForm } from '../src/forms/simulador.js';
import { carForm, editarFichaAuto, saveCar } from '../src/forms/car.js';
import { precioMinimoVenta } from '../src/forms/compras.js';
import { altaRapidaAutoForm, guardarAltaRapidaAuto } from '../src/forms/alta-rapida.js';
import { restaurarPapelera } from '../src/forms/papelera.js';
import { INCOMPLETO, prepararRentabilidad } from '../supabase/functions/_shared/rentabilidad.js';
import { compraDe, cotizacionGuardada, cotizador, leerSerie, sumarPorMoneda, textoSinCotizar } from '../supabase/functions/_shared/dolar.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-22'; // martes
const copia = x => JSON.parse(JSON.stringify(x));
const COLS = ['cars', 'drivers', 'payments', 'gastos', 'mantenimientos', 'repuestos', 'siniestros', 'multas', 'depositos'];
// Como la manda argentinadatos. El 18/12 es viernes.
const SERIE = [['2025-12-22', 1000], ['2026-06-10', 1200], ['2026-11-10', 1250], ['2026-12-01', 1280], ['2026-12-18', 1300], ['2026-12-21', 1400]]
  .map(([fecha, venta]) => ({ casa: 'blue', moneda: 'USD', fecha, compra: venta - 20, venta }));
const cot = cotizador(leerSerie(SERIE), 'venta');
const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2025-12-22', monto: 100, costoCompra: 10000000, costoCompraMoneda: 'ARS', fechaCompra: '2025-12-22', ...o });
const datos = (o = {}) => ({ ...Object.fromEntries(COLS.map(k => [k, []])), cars: [auto()], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }], hoy: HOY, cotizar: cot, ...o });
const cuenta = o => { const D = datos(o); return prepararRentabilidad(D).auto(D.cars[0]); };
let n = 0;
const cobro = (monto, o) => ({ id: 'p' + (++n), carId: 'a1', choferId: 'ana', fecha: '2026-11-10', tipo: 'alquiler', metodo: 'efectivo', monto, ...o });
const gasto = (costo, o) => ({ id: 'g' + (++n), carId: 'a1', categoria: 'repuestos', fecha: '2026-12-18', costo, ...o });

describe('el dólar del día del movimiento', () => {
  it('fin de semana: usa el último día hábil anterior, nunca el siguiente', () => {
    expect(cot('2026-12-18')).toEqual({ valor: 1300, fecha: '2026-12-18', firme: true });
    expect(cot('2026-12-19')).toEqual({ valor: 1300, fecha: '2026-12-18', firme: true });
    expect(cot('2026-12-20')).toMatchObject({ valor: 1300 });
    expect(cuenta({ payments: [cobro(130000, { fecha: '2026-12-19' })] }).enUSD.ingresos).toBe(100);
  });
  it('sin una cotización cercana no inventa: ni la de hoy ni una de meses antes', () => {
    expect(cot('2026-08-15')).toBeNull();
    expect(cot('2024-01-01')).toBeNull();
    expect(cot('')).toBeNull();
    expect(cot('2026-12-22')).toMatchObject({ valor: 1400, firme: false }); // la de ayer: sirve para leer, no para guardar
  });
  it('compra o venta, según Ajustes; una respuesta rara no rompe nada', () => {
    expect(cotizador(leerSerie(SERIE), 'compra')('2026-12-18').valor).toBe(1280);
    expect(leerSerie({ error: 'x' })).toEqual([]);
    expect(leerSerie([{ fecha: 'mal', venta: 5 }, null, { fecha: '2026-01-02', venta: 0 }])).toEqual([]);
  });
  it('manda la cotización guardada en el registro', () => {
    expect(cotizacionGuardada({ monto: 100, tipo: 'cuota', pesos: 150000, cotizacion: 1500 })).toBe(1500);
    expect(cuenta({ payments: [cobro(100000, { cotizacionDia: 1000 })] }).enUSD.ingresos).toBe(100);
  });
  it('un movimiento sin cotización: "incompleto en dólares" y ningún ROI falso', () => {
    const r = cuenta({ payments: [cobro(1250000), cobro(500000, { fecha: '2026-08-15' })] });
    expect(r.neto).toBe(1750000); expect(r.roi).toBe(17.5);
    expect(r.enUSD).toMatchObject({ neto: null, roi: null, falta: null, promedio: null, sinCotizacion: 1, incompleto: 'incompleto en dólares: 1 movimiento sin cotización' });
    expect(textoSinCotizar(3)).toBe('incompleto en dólares: 3 movimientos sin cotización');
  });
});

describe('la compra en cada moneda', () => {
  const mov = { payments: [cobro(1250000)], gastos: [gasto(130000)] }; // US$ 1.000 − US$ 100
  it('en pesos: al dólar de la fecha de compra', () => {
    const r = cuenta(mov);
    expect(r).toMatchObject({ invertido: 10000000, neto: 1120000, roi: 11.2, monedaSinConfirmar: false });
    expect(r.enUSD).toMatchObject({ invertido: 10000, neto: 900, roi: 9, falta: 9100, incompleto: '' });
  });
  it('en dólares: ese es el valor, y los pesos salen del mismo día', () => {
    const r = cuenta({ ...mov, cars: [auto({ costoCompra: 8000, costoCompraMoneda: 'USD', gastosPatentamiento: 500000, gastosPatentamientoMoneda: 'ARS' })] });
    expect(r.enUSD).toMatchObject({ compra: 8000, patentamiento: 500, invertido: 8500 });
    expect(r.invertido).toBe(8500000);
  });
  it('con costoCompraUSD, manda ese', () => {
    expect(compraDe(auto({ costoCompraUSD: 9000 }), cot).compra).toEqual({ usd: 9000, ars: 10000000 });
  });
  it('auto viejo sin moneda: se toma en pesos como siempre y pide confirmarla', () => {
    const viejo = auto(); delete viejo.costoCompraMoneda;
    const r = cuenta({ ...mov, cars: [viejo] });
    expect(r).toMatchObject({ invertido: 10000000, monedaSinConfirmar: true }); expect(r.enUSD.invertido).toBe(10000);
    expect(r.revisar.find(x => x.tipo === 'moneda-compra').texto).toContain('Confirmá la moneda');
  });
  it('en dólares y sin el dólar de ese día: hay resultado en dólares, no en pesos', () => {
    const r = cuenta({ ...mov, cars: [auto({ costoCompra: 9000, costoCompraMoneda: 'USD', fechaCompra: '2024-05-05' })] });
    expect(r.enUSD.roi).toBe(10); expect(r).toMatchObject({ roi: null, invertido: null, neto: 1120000 });
  });
});

/* ---------- Con la app andando ---------- */
const CONVERTIDO = auto({ tipo: 'financiado', choferId: 'caro', inicio: '2026-12-01', monto: 60, cuotas: 100, registrarPagosEnApp: true, historialChoferes: [{ id: 't1', choferId: 'ana', desde: '2025-12-22', hasta: '2026-11-30', tipoContrato: 'alquiler' }, { id: 't2', choferId: 'caro', desde: '2026-12-01', hasta: null, tipoContrato: 'financiado' }] });
const FLOTA = {
  cars: [CONVERTIDO, auto({ id: 'a2', patente: 'BB222BB', choferId: 'beto' })],
  drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Ensayo' }, { id: 'caro', nombre: 'Caro Muestra' }],
  payments: [
    { id: 'q1', carId: 'a1', choferId: 'ana', fecha: '2026-11-10', tipo: 'alquiler', monto: 250000 },
    { id: 'q2', carId: 'a1', choferId: 'caro', fecha: '2026-12-19', tipo: 'cuota', monto: 60 },
    { id: 'q3', carId: 'a2', choferId: 'beto', fecha: '2026-12-19', tipo: 'alquiler', monto: 1300000 },
    { id: 'q4', carId: 'a2', choferId: 'beto', fecha: '2026-06-10', tipo: 'alquiler', monto: 1200000 },
  ],
  gastos: [{ id: 'h1', carId: 'a1', categoria: 'repuestos', fecha: '2026-12-18', costo: 26000 }, { id: 'h2', carId: 'a2', categoria: 'repuestos', fecha: '2026-12-18', costo: 130000 }],
  mantenimientos: [], repuestos: [], siniestros: [], multas: [], depositos: [],
};
const conSerie = () => { localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: leerSerie(SERIE) })); releerSerieDolar(); tocarDatos(); };
const uno = id => S.cars.find(c => c.id === id);
const texto = html => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent.replace(/\u00a0/g, ' '); };
const modal = () => document.getElementById('modal').textContent.replace(/\u00a0/g, ' ');
const poner = (id, v) => { document.getElementById(id).value = v; };
let base, enLinea;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); setQueue([]); releerSerieDolar();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  Object.assign(settings, { mesesCerrados: [], papelera: [], tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0 });
  window.render = () => {}; window.carForm = () => {};
  Object.assign(S, copia(FLOTA), { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {} });
  tocarDatos(); base = usarBaseFalsa(copia(FLOTA));
  enLinea = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; settings.dolarManual = 0; settings.papelera = []; localStorage.clear(); releerSerieDolar(); });

describe('la serie en el dispositivo', () => {
  const internet = f => { const antes = globalThis.fetch; globalThis.fetch = vi.fn(f); return { fetch: globalThis.fetch, fin: () => { globalThis.fetch = antes; } }; };
  it('se pide una vez por día, se guarda y sirve sin internet', async () => {
    const red = internet(async () => ({ ok: true, json: async () => copia(SERIE) }));
    try {
      expect(await cargarSerieDolar()).toBe(true); expect(await cargarSerieDolar()).toBe(false);
      expect(red.fetch).toHaveBeenCalledTimes(1);
      expect(red.fetch.mock.calls[0][0]).toBe('https://api.argentinadatos.com/v1/cotizaciones/dolares/blue');
      releerSerieDolar(); expect(cotizar('2026-12-19').valor).toBe(1300); // sale de lo guardado
      vi.setSystemTime(new Date('2026-12-23T15:00:00Z')); enLinea.mockReturnValue(false);
      expect(await cargarSerieDolar()).toBe(false); expect(red.fetch).toHaveBeenCalledTimes(1);
      enLinea.mockReturnValue(true); await cargarSerieDolar(); expect(red.fetch).toHaveBeenCalledTimes(2);
    } finally { red.fin(); }
  });
  it('si el pedido falla, queda lo guardado y no insiste hasta mañana', async () => {
    localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: '2026-12-21', datos: leerSerie(SERIE) })); releerSerieDolar();
    const red = internet(async () => { throw new Error('sin internet'); });
    try { await cargarSerieDolar(); await cargarSerieDolar(); expect(red.fetch).toHaveBeenCalledTimes(1); expect(cotizar('2026-12-18').valor).toBe(1300); } finally { red.fin(); }
  });
});

describe('la cotización que se guarda', () => {
  const guardado = (t, id) => base.filas(t).find(x => x.id === id);
  const dato = r => (r.data || r).cotizacionDia;
  it('los registros nuevos la llevan si corresponde a su fecha', async () => {
    conSerie();
    await save('gastos', gasto(5000, { id: 'n1', fecha: '2026-12-19' })); await save('payments', cobro(100, { id: 'n2', fecha: '2026-12-18' }));
    await save('mantenimientos', { id: 'n3', carId: 'a1', fecha: '2026-12-01', costo: 10 }); await save('gastos', gasto(5000, { id: 'n4', fecha: '2026-08-15' }));
    expect([dato(guardado('gastos', 'n1')), dato(guardado('payments', 'n2')), dato(guardado('mantenimientos', 'n3'))]).toEqual([1300, 1300, 1280]);
    expect(dato(guardado('gastos', 'n4'))).toBeUndefined();
  });
  it('un registro viejo editado no se completa, y si cambia la fecha de uno nuevo se recalcula', () => {
    conSerie();
    const viejo = gasto(10); expect(conCotizacion({ ...viejo, costo: 20 }, viejo)).not.toHaveProperty('cotizacionDia');
    const nuevo = { ...gasto(10), cotizacionDia: 1300, cotizacionDiaNombre: 'x' };
    expect(conCotizacion({ ...nuevo, fecha: '2026-12-01' }, nuevo).cotizacionDia).toBe(1280);
    expect(conCotizacion({ ...nuevo, fecha: '2026-08-15' }, nuevo)).not.toHaveProperty('cotizacionDia');
  });
  it('el dólar fijado a mano es solo para lo de hoy', () => {
    settings.dolarManual = 2000;
    expect(conCotizacion(gasto(10, { fecha: HOY })).cotizacionDia).toBe(2000);
    expect(conCotizacion(gasto(10, { fecha: '2026-08-15' }))).not.toHaveProperty('cotizacionDia');
  });
  it('lo que vuelve de la papelera vuelve como estaba', async () => {
    conSerie();
    settings.papelera = [{ id: 'z1', col: 'gastos', obj: gasto(10, { id: 'z1' }), borrado: HOY + 'T10:00:00Z' }];
    await restaurarPapelera('z1');
    const r = guardado('gastos', 'z1'); expect(r).toBeTruthy(); expect(dato(r)).toBeUndefined();
  });
});

describe('un auto que pasó de alquilado a financiado', () => {
  it('cada parte queda en su moneda', () => {
    conSerie();
    const r = rentabilidadAuto(uno('a1'));
    expect(r).toMatchObject({ ingresos: 250000, ingresosUSD: 60, gastos: 26000, neto: null, incompleto: INCOMPLETO }); expect(r.enUSD.neto).toBeNull();
    const D = desgloseCobradoPorChofer(uno('a1'));
    expect(D.find(x => x.choferId === 'ana')).toMatchObject({ cobrado: 250000, neto: 250000, netoUSD: 200 });
    expect(D.find(x => x.choferId === 'caro')).toMatchObject({ cobrado: 0, cobradoUSD: 60, neto: null });
    expect(sumarPorMoneda(S.payments.filter(p => p.carId === 'a1'))).toEqual({ ars: 250000, usd: 60 });
  });
  it('la ficha muestra los dos totales', () => {
    conSerie(); carForm('a1');
    expect(modal()).toContain('Total cobrado en este auto (alquiler, cuotas y anticipos): $ 250.000 y US$ 60');
  });
  it('mejor y peor mes: en dólares si se puede, en pesos si no', () => {
    expect(mejorPeorMesAuto(uno('a2'))).toMatchObject({ moneda: 'ARS', mejor: ['2026-06', 1200000] });
    conSerie();
    expect(mejorPeorMesAuto(uno('a2'))).toEqual({ moneda: 'USD', mejor: ['2026-06', 1000], peor: ['2026-12', 900] });
  });
});

describe('el tablero semanal', () => {
  it('los gastos del financiado van en pesos y no se restan de las cuotas', () => {
    conSerie();
    const T = tableroSemanal();
    expect(T.find(x => x.c.id === 'a1')).toMatchObject({ cobrado: 60, gasto: 26000, neto: null });
    expect(T.find(x => x.c.id === 'a2').enUSD.neto).toBe(900);
    const lista = texto(listTablero()), cabeza = texto(viewTablero());
    expect(lista).toContain('$ 26.000'); expect(lista).not.toContain('US$ 26.000'); expect(lista).toContain('US$ 900');
    expect(cabeza).toContain('Cuotas US$ 60 · Gastos $ 26.000'); expect(cabeza).toContain('US$ 900');
  });
});

describe('patrimonio, simulador y precio mínimo', () => {
  const soloAuto = o => { S.cars = [auto({ tipo: 'disponible', choferId: '', ...o })]; S.payments = []; S.gastos = []; tocarDatos(); };
  it('el patrimonio no suma dólares como pesos', () => {
    soloAuto({ costoCompra: 8000, costoCompraMoneda: 'USD' });
    expect(patrimonio()).toMatchObject({ valorAutos: 0, sinDolar: 1 });
    settings.dolarManual = 1500;
    expect(patrimonio()).toMatchObject({ valorAutos: 12000000, porCosto: 1, porCostoUSD: 1, sinDolar: 0 });
    patrimonioView(); expect(modal()).toContain('al dólar de hoy');
  });
  it('un auto viejo sin moneda sigue en pesos, con el aviso', () => {
    soloAuto({ costoCompraMoneda: undefined });
    expect(patrimonio()).toMatchObject({ valorAutos: 10000000, sinConfirmar: 1 });
  });
  it('el simulador ya no toma pesos como dólares', () => {
    soloAuto({ valorMercado: 15000000 });
    simuladorFinanciacionForm('a1'); // sin dólar de hoy: usa lo que costó o queda vacío
    expect(document.getElementById('sf_precio').value).toBe(''); expect(modal()).toContain('poné el precio en dólares');
    settings.dolarManual = 1500; simuladorFinanciacionForm('a1');
    expect(document.getElementById('sf_precio').value).toBe('10000'); expect(modal()).toContain('al dólar de hoy');
    soloAuto({ costoCompra: 7000, costoCompraMoneda: 'USD' }); simuladorFinanciacionForm('a1');
    expect(document.getElementById('sf_precio').value).toBe('7000');
  });
  it('precio mínimo de venta y ranking, en dólares', () => {
    conSerie();
    expect(precioMinimoVenta(uno('a2')).enUSD).toMatchObject({ costo: 10000, rendido: 1900, sinPerder: 8100 });
    expect(rankingRoiAutos()).toEqual([expect.objectContaining({ roi: 19 })]);
  });
});

describe('la moneda en los formularios', () => {
  // happy-dom no respeta el chofer que viene elegido en la lista; un navegador, sí.
  const guardarFicha = () => { poner('c_chofer', 'beto'); return saveCar(document.querySelector('#modal .stickysave .btn'), 'a2'); };
  const enBase = () => { const r = base.filas('cars').find(x => x.id === 'a2'); return r.data || r; };
  beforeEach(() => { delete uno('a2').costoCompraMoneda; uno('a2').monto = 250000; tocarDatos(); base = usarBaseFalsa(copia({ ...FLOTA, cars: S.cars })); });
  it('un auto viejo se guarda sin confirmar la moneda y no se le inventa', async () => {
    carForm('a2'); editarFichaAuto();
    expect(document.getElementById('c_costocompraMoneda').selectedOptions[0].textContent).toBe('Confirmá la moneda');
    poner('c_notas', 'una nota'); await guardarFicha();
    expect(uno('a2').notas).toBe('una nota'); expect(uno('a2')).not.toHaveProperty('costoCompraMoneda');
  });
  it('al confirmarla queda guardada; si se cambia el importe, hay que elegirla', async () => {
    carForm('a2'); editarFichaAuto(); poner('c_costocompra', '9000'); await guardarFicha();
    expect(uno('a2').costoCompra).toBe(10000000);
    poner('c_costocompraMoneda', 'USD'); await guardarFicha();
    expect(uno('a2')).toMatchObject({ costoCompra: 9000, costoCompraMoneda: 'USD' }); expect(enBase().costoCompraMoneda).toBe('USD');
  });
  it('el alta rápida pide la moneda del costo', async () => {
    altaRapidaAutoForm();
    Object.entries({ nr_patente: 'ZZ999ZZ', nr_marca: 'Fiat', nr_modelo: 'Cronos', nr_anio: '2022', nr_cilindrada: '1.3', nr_tipo: 'disponible', nr_costoCompra: '9.500', nr_fechaCompra: '2026-12-18' }).forEach(([k, v]) => poner(k, v));
    await guardarAltaRapidaAuto(); expect(S.cars.some(c => c.patente === 'ZZ999ZZ')).toBe(false);
    poner('nr_costoCompraMoneda', 'USD'); await guardarAltaRapidaAuto();
    expect(S.cars.find(c => c.patente === 'ZZ999ZZ')).toMatchObject({ costoCompra: 9500, costoCompraMoneda: 'USD', fechaCompra: '2026-12-18' });
  });
});

describe('el bot', () => {
  const plata = x => Math.round(x).toLocaleString('es-AR');
  const bot = (o = {}, db = {}) => cargarFuncion('whatsapp-webhook', { ...copia(FLOTA), ...db }, { dolar: () => copia(SERIE), ...o });
  it('da lo mismo que la app, en dólares y en pesos', async () => {
    conSerie();
    const f = bot(), r = rentabilidadAuto(uno('a2')), t = await whatsapp(f, { texto: 'rentabilidad BB222BB' });
    ['neto', 'invertido', 'falta', 'promedio', 'promedio6'].forEach(k => expect(t).toContain('US$ ' + plata(r.enUSD[k]) + ' ($ ' + plata(r[k]) + ')'));
    expect(t).toContain(String(r.enUSD.roi).replace('.', ',') + '% en dólares');
    const tab = await whatsapp(f, { texto: 'tablero' });
    expect(tab).toContain('cobrado US$ 60 · gastos $ 26.000'); expect(tab).toContain('neto US$ 900 ($ 1.170.000)');
    expect(await whatsapp(f, { texto: 'ranking rentabilidad' })).toContain('US$ ' + plata(r.enUSD.neto));
    expect(f.pedidosDolar).toEqual([{ url: 'https://api.argentinadatos.com/v1/cotizaciones/dolares/blue', conLimite: true }]); // uno solo, con límite de tiempo
  });
  it('usa el tipo de dólar de Ajustes', async () => {
    const f = bot({}, { app_settings: [{ id: 'main', tipoDolar: 'bolsa', dolarPrecio: 'compra' }] });
    await whatsapp(f, { texto: 'rentabilidad BB222BB' }); expect(f.pedidosDolar[0].url).toMatch(/\/bolsa$/);
  });
  it('si no puede traer el dólar responde igual en pesos y lo aclara', async () => {
    const f = bot({ dolar: null }), r = rentabilidadAuto(uno('a2')), t = await whatsapp(f, { texto: 'rentabilidad BB222BB' });
    expect(t).toContain('$ ' + plata(r.neto)); expect(t).toContain('No pude traer el dólar'); expect(t).toContain('ncompleto en dólares'); expect(t).not.toContain('US$');
  });
  it('un gasto nuevo guarda la cotización de su día; sin dólar, se guarda igual', async () => {
    const accion = { a: 'gasto', i: 'wa1', c: 'a2', k: 'repuestos', f: '2026-12-18', m: 5000 };
    const db = copia(FLOTA); await whatsapp(cargarFuncion('whatsapp-webhook', db, { dolar: () => copia(SERIE) }), { accion });
    expect(db.gastos.at(-1)).toMatchObject({ costo: 5000, cotizacionDia: 1300 });
    const sin = copia(FLOTA); await whatsapp(cargarFuncion('whatsapp-webhook', sin), { accion });
    expect(sin.gastos.at(-1).costo).toBe(5000); expect(sin.gastos.at(-1)).not.toHaveProperty('cotizacionDia');
  });
});
