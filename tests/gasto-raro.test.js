// Aviso de gasto fuera de lo normal: la regla, los formularios de la app y la confirmación del bot. Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { getQueue, setQueue } from '../src/offline.js';
import { releerSerieDolar } from '../src/dolar.js';
import { gastoForm, saveGasto } from '../src/forms/gasto.js';
import { onPeriodoGasto } from '../src/forms/periodo-gasto.js';
import { cajaChicaView, cargarCajaChica, guardarCajaChica } from '../src/forms/caja-chica.js';
import { aprobarGastoChofer } from '../src/forms/pedidos-chofer.js';
import { gastoFueraDeLoNormal } from '../supabase/functions/_shared/gasto-raro.js';
import { cotizador } from '../supabase/functions/_shared/dolar.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-22';
// [fecha, compra, venta]: el dólar se duplica entre septiembre y diciembre.
const SERIE = [['2026-09-10', 690, 700], ['2026-10-09', 990, 1000], ['2026-11-10', 1190, 1200], ['2026-12-10', 1390, 1400], ['2026-12-21', 1390, 1400], ['2026-12-22', 1390, 1400]];
const cot = cotizador(SERIE, 'venta');
const copia = x => JSON.parse(JSON.stringify(x));
let n = 0;
const gasto = (costo, fecha, o) => ({ id: 'g' + (++n), carId: 'a1', categoria: 'service', fecha, costo, ...o });
// US$ 50, US$ 50 y US$ 60: lo habitual es US$ 50 ($ 70.000 al dólar de hoy).
const previos = o => [gasto(50000, '2026-10-09', o), gasto(60000, '2026-11-10', o), gasto(84000, '2026-12-10', o)];
const nuevo = (costo, o) => ({ id: 'nuevo', carId: 'a1', categoria: 'service', fecha: HOY, costo, ...o });

describe('la regla', () => {
  const mirar = (L, g) => gastoFueraDeLoNormal(L, g, cot);
  it('avisa solo si es más del doble de lo habitual', () => {
    expect(mirar(previos(), nuevo(80000))).toBeNull();
    expect(mirar(previos(), nuevo(140000))).toBeNull(); // justo el doble
    expect(mirar(previos(), nuevo(141000))).toEqual({ usd: 50, ars: 70000, porMes: false, cuantos: 3 });
  });
  it('con menos de 3 anteriores, sin auto, sin categoría o en "Otro gasto" no avisa', () => {
    expect(mirar(previos().slice(1), nuevo(9e6))).toBeNull();
    expect(mirar([], nuevo(9e6))).toBeNull();
    expect(mirar(previos({ carId: '' }), nuevo(9e6, { carId: '' }))).toBeNull();
    ['', undefined, 'otro'].forEach(categoria => expect(mirar(previos({ categoria }), nuevo(9e6, { categoria }))).toBeNull());
  });
  it('no mezcla otro auto ni otra categoría, ni cuenta gastos posteriores a la fecha', () => {
    expect(mirar(previos({ carId: 'a2' }), nuevo(9e6))).toBeNull();
    expect(mirar(previos({ categoria: 'combustible' }), nuevo(9e6))).toBeNull();
    expect(mirar(previos(), nuevo(9e6, { fecha: '2026-11-10' }))).toBeNull();
    // Los de otro auto, mucho más caros, no tapan el aviso.
    expect(mirar(previos().concat(previos({ carId: 'a2' }).map(g => ({ ...g, costo: 9e6 }))), nuevo(200000))).toMatchObject({ usd: 50, cuantos: 3 });
  });
  it('compara pesos y dólares en la misma moneda', () => {
    const enDolares = [gasto(50, '2026-10-09', { moneda: 'USD' }), gasto(60000, '2026-11-10'), gasto(60, '2026-12-10', { moneda: 'USD' })];
    expect(mirar(enDolares, nuevo(80000))).toBeNull();
    expect(mirar(enDolares, nuevo(200000))).toMatchObject({ usd: 50, ars: 70000 });
    expect(mirar(previos(), nuevo(60, { moneda: 'USD' }))).toBeNull();
    expect(mirar(previos(), nuevo(150, { moneda: 'USD' }))).toMatchObject({ usd: 50, ars: 70000 });
  });
  it('cada gasto va con el dólar de su día: que suba el dólar no es un gasto raro', () => {
    const viejos = [1, 2, 3].map(() => gasto(35000, '2026-09-10')); // US$ 50
    expect(mirar(viejos, nuevo(80000))).toBeNull(); // más del doble en pesos, US$ 57
  });
  it('sin cotización no compara; los anteriores sin cotización no cuentan', () => {
    expect(gastoFueraDeLoNormal(previos(), nuevo(9e6), () => null)).toBeNull();
    expect(mirar(previos().slice(1).concat(gasto(1000, '2020-01-01')), nuevo(9e6))).toBeNull();
    expect(mirar([1, 2, 3].map(() => gasto(1000, '2020-01-01', { cotizacionDia: 100 })), nuevo(140000))).toMatchObject({ usd: 10 });
  });
  it('un anterior muy grande no corre lo habitual, y mira solo los últimos 10', () => {
    expect(mirar(previos().concat(gasto(9e6, '2026-12-10')), nuevo(200000))).toMatchObject({ usd: 55, cuantos: 4 });
    const muchos = Array.from({ length: 12 }, (_, i) => gasto(i < 6 ? 1000 : 140000, i < 6 ? '2026-10-09' : '2026-12-10'));
    expect(mirar(muchos, nuevo(150000))).toBeNull();
  });
  it('seguro y patente se comparan por mes', () => {
    const L = previos({ categoria: 'seguro' });
    expect(mirar(L, nuevo(210000, { categoria: 'seguro', mesCorresponde: '2026-12', mesesCubre: 3 }))).toBeNull();
    expect(mirar(L, nuevo(210000, { categoria: 'seguro', mesCorresponde: '2026-12', mesesCubre: 1 }))).toMatchObject({ usd: 50, porMes: true });
  });
});

/* ---------- La app ---------- */
const COLS = ['cars', 'drivers', 'payments', 'gastos', 'mantenimientos', 'depositos', 'multas'];
const el = id => document.getElementById(id);
const poner = (id, v) => { el(id).value = v; };
const pregunta = () => el('modal2').textContent.replace(/\u00a0/g, ' ');
const espera = () => new Promise(r => setTimeout(r, 0));
let base;
function armar(o = {}) {
  const d = Object.fromEntries(COLS.map(k => [k, []]));
  Object.assign(d, {
    cars: [{ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-12-01', monto: 100000 }, { id: 'a2', patente: 'BB222BB', tipo: 'disponible' }],
    drivers: [{ id: 'ana', nombre: 'Ana Prueba' }], gastos: previos(),
  }, o);
  Object.assign(S, d, { siniestros: [], inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], repuestos: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {} });
  tocarDatos();
  base = usarBaseFalsa(Object.fromEntries(COLS.map(k => [k, copia(d[k])])));
}
const nuevos = () => base.filas('gastos').filter(g => !/^g\d+$/.test(g.id));
function cargar(costo, o = {}) {
  gastoForm(o.auto || 'a1'); poner('g_cat', o.cat || 'service'); poner('g_costo', String(costo)); poner('g_desc', 'Cambio de aceite');
  return saveGasto(o.auto || 'a1', {});
}

describe('la app', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
    localStorage.clear(); setQueue([]);
    localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: SERIE })); releerSerieDolar();
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
    settings.mesesCerrados = []; settings.papelera = []; settings.cajaChica = []; settings.aprobacionUmbral = 0; settings.dolarManual = 0;
    window.render = () => {}; window.onPeriodoGasto = onPeriodoGasto; window.driverForm = () => {};
    armar();
  });
  afterEach(() => {
    vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); setQueue([]); localStorage.clear(); releerSerieDolar();
    S.user = null; S.profilesEnabled = false; S.profile = null; S.pendientes = {}; settings.mesesCerrados = []; settings.cajaChica = [];
  });

  it('un gasto normal se guarda sin preguntar', async () => {
    await cargar(80000);
    expect(pregunta()).toBe(''); expect(nuevos()).toHaveLength(1);
  });
  it('uno mucho más alto pregunta; "Guardar igual" lo guarda como siempre', async () => {
    const fin = cargar(900000); await espera();
    expect(pregunta()).toContain('Vas a cargar $ 900.000.');
    expect(pregunta()).toContain('Este gasto es mucho más alto que los anteriores de este auto en esta categoría (normalmente alrededor de US$ 50 ($ 70.000)). ¿Guardarlo igual?');
    expect(nuevos()).toEqual([]);
    el('gr_si').click(); await fin;
    expect(nuevos()).toHaveLength(1);
    const { id, ...guardado } = nuevos()[0];
    expect(id).toBeTruthy();
    expect(guardado).toMatchObject({ carId: 'a1', categoria: 'service', fecha: HOY, costo: 900000, descripcion: 'Cambio de aceite', cotizacionDia: 1400 });
    expect(Object.keys(guardado).filter(k => /raro|aviso/i.test(k))).toEqual([]);
    expect(pregunta()).toBe(''); expect(el('modal').classList.contains('open')).toBe(false);
  });
  it('"Revisar" no guarda y deja el formulario como estaba', async () => {
    const fin = cargar(900000); await espera();
    el('gr_no').click(); await fin;
    expect(nuevos()).toEqual([]); expect(el('g_costo').value).toBe('900000'); expect(el('g_desc').value).toBe('Cambio de aceite');
    poner('g_costo', '90000'); await saveGasto('a1', {});
    expect(nuevos().map(g => g.costo)).toEqual([90000]);
  });
  it('con pocos anteriores, otro auto u otra categoría no pregunta', async () => {
    await cargar(900000, { auto: 'a2' }); await cargar(900000, { cat: 'combustible' });
    expect(nuevos()).toHaveLength(2);
    armar({ gastos: previos().slice(1) }); await cargar(900000);
    expect(nuevos()).toHaveLength(1);
  });
  it('sin conexión avisa igual y queda en la cola', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fin = cargar(900000); await espera(); el('gr_si').click(); await fin;
    expect(getQueue()).toHaveLength(1); expect(getQueue()[0].obj.costo).toBe(900000);
  });
  it('sin conexión y sin cotizaciones guardadas no puede comparar: guarda como siempre', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    localStorage.removeItem('flota-dolar-hist-blue'); releerSerieDolar();
    await cargar(900000);
    expect(pregunta()).toBe(''); expect(getQueue()).toHaveLength(1);
  });
  it('si la comparación falla, guarda igual', async () => {
    settings.mesesCerrados = []; S.gastos.push(null); // un dato roto
    const { confirmarGastoRaro } = await import('../src/forms/gasto-raro.js');
    tocarDatos();
    expect(await confirmarGastoRaro(nuevo(900000))).toBe(true);
  });
  it('mes cerrado para un empleado: no pregunta, explica que no se puede', async () => {
    S.profilesEnabled = true; S.profile = { rol: 'empleado' }; settings.mesesCerrados = ['2026-12'];
    await cargar(900000);
    expect(pregunta()).toBe(''); expect(nuevos()).toEqual([]);
  });
  it('caja chica también pregunta, y "Revisar" no anota nada', async () => {
    base.faltan('cajachica'); await cargarCajaChica();
    const llenar = () => { cajaChicaView('pepe'); poner('cc_gasto_monto', '900000'); poner('cc_gasto_concepto', 'Embrague'); poner('cc_gasto_cat', 'service'); poner('cc_gasto_auto', 'a1'); };
    llenar(); let fin = guardarCajaChica('gasto'); await espera();
    el('gr_no').click(); await fin;
    expect(nuevos()).toEqual([]); expect(settings.cajaChica).toEqual([]); expect(el('cc_gasto_btn').disabled).toBe(false);
    fin = guardarCajaChica('gasto'); await espera(); el('gr_si').click(); await fin;
    expect(nuevos()[0]).toMatchObject({ costo: 900000, cajaChica: 'pepe', sinFactura: true });
    expect(settings.cajaChica).toHaveLength(1);
  });
  it('al aprobar un gasto que pagó el chofer: "Revisar" no descuenta nada', async () => {
    armar({ drivers: [{ id: 'ana', nombre: 'Ana Prueba', gastosChofer: [{ id: 'x1', carId: 'a1', categoria: 'service', concepto: 'Embrague', fecha: HOY, monto: 900000, estado: 'pendiente' }] }] });
    let fin = aprobarGastoChofer('ana', 'x1'); await espera();
    el('gr_no').click(); await fin;
    expect(nuevos()).toEqual([]); expect(base.filas('cars')[0].ajustesDeuda).toBeUndefined();
    fin = aprobarGastoChofer('ana', 'x1'); await espera(); el('gr_si').click(); await fin;
    expect(nuevos()).toEqual([expect.objectContaining({ costo: 900000, pagadoPorChofer: 'ana' })]);
    expect(base.filas('cars')[0].ajustesDeuda).toHaveLength(1);
    await aprobarGastoChofer('ana', 'x1'); // ya aprobado: no se descuenta dos veces
    expect(nuevos()).toHaveLength(1);
  });
});

/* ---------- El bot ---------- */
describe('el bot de WhatsApp', () => {
  const MD = '1234567890123456';
  const dolar = () => SERIE.map(([fecha, compra, venta]) => ({ casa: 'blue', moneda: 'USD', fecha, compra, venta }));
  let db;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db = { cars: [{ id: 'a1', patente: 'AB123CD', tipo: 'disponible' }], drivers: [], payments: [], gastos: previos() };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('suma la advertencia a la misma confirmación, sin mensajes de más, y se registra igual', async () => {
    const f = cargarFuncion('whatsapp-webhook', db, { dolar });
    const t = await whatsapp(f, { texto: 'gasto 900000 service AB123CD' });
    expect(t).toContain('¿Registro este gasto?');
    expect(t).toContain('mucho más alto que los anteriores de este auto en esta categoría (normalmente alrededor de US$ 50 ($ 70.000))');
    const m = f.mensajes.map(x => { try { return JSON.parse(x); } catch (e) { return {}; } }).filter(x => x.interactive);
    expect(m).toHaveLength(1);
    await whatsapp(f, { accion: JSON.parse(m[0].interactive.action.buttons[0].reply.id.slice(3)) });
    expect(db.gastos.at(-1)).toMatchObject({ costo: 900000, carId: 'a1', categoria: 'service' });
  });
  it('un gasto normal, con pocos anteriores, sin auto o sin dólar: la confirmación de siempre', async () => {
    const decir = async (texto, o = { dolar }) => whatsapp(cargarFuncion('whatsapp-webhook', db, o), { texto });
    for (const t of [await decir('gasto 80000 service AB123CD'), await decir('gasto 900000 service'), await decir('gasto 900000 service AB123CD', {})]) {
      expect(t).toContain('¿Registro este gasto?'); expect(t).not.toContain('mucho más alto');
    }
    db.gastos.pop();
    expect(await decir('gasto 900000 service AB123CD')).not.toContain('mucho más alto');
  });
  it('con la foto del ticket también', async () => {
    const ia = async () => ({ es_factura: true, proveedor: 'Taller Sur', cuit: '', fecha: HOY, numero: '', total: 900000, concepto: 'embrague', categoria: 'service', patente: 'AB123CD', km: 0, tipo_comprobante: 'ticket', observaciones: '' });
    const f = cargarFuncion('whatsapp-webhook', db, { dolar, ia, medios: { [MD]: 'image/jpeg' } });
    expect(await whatsapp(f, { foto: { image: { id: MD } } })).toContain('⚠️ Este gasto es mucho más alto');
  });
});
