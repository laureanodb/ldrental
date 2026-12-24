// Carga guiada de los datos de plata: a quién le pide, qué pide, la vista previa y que nada se guarde sin confirmar.
// Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { getQueue, setQueue } from '../src/offline.js';
import { load, putLocal } from '../src/data.js';
import { activarModoConsulta } from '../src/consulta.js';
import { releerSerieDolar } from '../src/dolar.js';
import { rentabilidadAuto } from '../src/calc.js';
import { dosMonedasHtml, netoHtml, textoRoi } from '../src/rentabilidad-ui.js';
import { autosParaCargar, cambiosDeCarga, faltantesDePlata } from '../src/carga-guiada.js';
import { cargaGuiadaForm, guardarCargaGuiada, previsualizarCarga, saltearCargaGuiada, salirCargaGuiada } from '../src/forms/carga-guiada-ui.js';
import { datosFaltantesView } from '../src/forms/ficha-completa.js';
import { viewParaCorregir } from '../src/forms/para-corregir-ui.js';
import { leerSerie } from '../supabase/functions/_shared/dolar.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-23';
const SERIE = [['2025-12-22', 1000], ['2026-11-10', 1250], ['2026-12-22', 1400]].map(([fecha, venta]) => ({ casa: 'blue', moneda: 'USD', fecha, compra: venta - 20, venta }));
const COLS = ['cars', 'drivers', 'payments', 'gastos', 'mantenimientos', 'repuestos', 'siniestros', 'multas', 'depositos'];
const copia = x => JSON.parse(JSON.stringify(x));
const completo = o => ({ id: 'ok', patente: 'AA000AA', tipo: 'disponible', choferId: '', costoCompra: 10000000, costoCompraMoneda: 'ARS', fechaCompra: '2025-12-22', yaTransferido: true, seguroMensual: 50000, patenteMensual: 20000, ...o });
const sin = (o, ...campos) => { const c = completo(o); campos.forEach(k => delete c[k]); return c; };
// Uno completo, uno viejo sin nada, uno sin confirmar la moneda, un financiado, uno de baja y uno vendido.
const flota = () => [
  completo(),
  { id: 'v', patente: 'VV111VV', tipo: 'disponible', vendido: true, precioVenta: 14000000, fechaVenta: '2026-12-22', costoCompra: 9000000, costoCompraMoneda: 'ARS', fechaCompra: '2025-12-22' },
  { id: 'b', patente: 'BB222BB', tipo: 'baja', yaTransferido: true },
  { id: 'f', patente: 'FF333FF', tipo: 'financiado', choferId: 'ana', inicio: '2026-01-07', monto: 60, cuotas: 100, costoCompraUSD: 8000, fechaCompra: '2025-12-22', seguroPaga: 'chofer', patenteMensual: 1000 },
  sin({ id: 'm', patente: 'MM444MM' }, 'costoCompraMoneda'),
  { id: 'n', patente: 'NN555NN', tipo: 'disponible', choferId: '', notas: 'viejo' },
];
const pagos = [{ id: 'p1', carId: 'n', choferId: 'ana', fecha: '2026-11-10', tipo: 'alquiler', metodo: 'efectivo', monto: 1250000 }, { id: 'p2', carId: 'v', choferId: 'ana', fecha: '2026-11-10', tipo: 'alquiler', metodo: 'efectivo', monto: 1250000 }];

let base;
const el = id => document.getElementById(id);
const limpio = s => s.replace(/\u00a0/g, ' ');
const texto = html => { const d = document.createElement('div'); d.innerHTML = html; return limpio(d.textContent); };
const auto = id => S.cars.find(c => c.id === id);
const enBase = id => base.filas('cars').find(c => c.id === id);
const pasoActual = () => (el('cg_auto') ? el('cg_auto').textContent : '');
const poner = (id, v) => { if (typeof v === 'boolean') el(id).checked = v; else el(id).value = v; previsualizarCarga(); };
const escrituras = () => base.pedidos().filter(p => p.op !== 'select');
const conRol = rol => { S.profilesEnabled = true; S.profile = { id: 'u', rol, activo: true }; };
const faltan = c => faltantesDePlata(c).map(x => x.campo);
async function abrir(cars = flota()) {
  const D = { ...Object.fromEntries(COLS.map(k => [k, []])), cars, drivers: [{ id: 'ana', nombre: 'Ana Prueba' }], payments: pagos };
  base = usarBaseFalsa(copia(D)); Object.assign(S, copia(D)); await load('cars'); tocarDatos();
  cargaGuiadaForm();
}
// Otra persona guarda desde otro celular y el aviso en vivo todavía no llegó a este.
const otroGuarda = (id, datos) => { const { id: _, ...d } = { ...enBase(id), ...datos }; return base.cliente.from('cars').update({ data: d, updated_at: '2026-12-23T10:00:00Z' }).eq('id', id); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(HOY + 'T15:00:00Z') });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); setQueue([]);
  localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: leerSerie(SERIE) })); releerSerieDolar();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  Object.assign(settings, { tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0, mesesCerrados: [], papelera: [] });
  Object.assign(S, { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {} });
  window.render = () => {};
});
afterEach(() => { closeModal(true); vi.advanceTimersByTime(9000); vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; localStorage.clear(); releerSerieDolar(); });

describe('a qué autos va y qué pide', () => {
  it('lista solo los que tienen datos de plata faltantes: primero la flota, después los de baja y al final los vendidos', async () => {
    await abrir();
    expect(autosParaCargar().map(c => c.id)).toEqual(['n', 'm', 'f', 'b', 'v']);
  });
  it('de cada auto pide solo lo que falta', async () => {
    await abrir();
    expect(faltan(auto('ok'))).toEqual([]);
    expect(faltan(auto('n'))).toEqual(['costo', 'fecha', 'transferencia', 'seguro', 'patente']);
    expect(faltan(auto('m'))).toEqual(['costo']);
    // El financiado tiene el costo en dólares y el seguro lo paga el chofer.
    expect(faltan(auto('f'))).toEqual(['transferencia']);
    // De baja y vendido: sin seguro ni patente mensuales.
    expect(faltan(auto('b'))).toEqual(['costo', 'fecha']);
    expect(faltan(auto('v'))).toEqual(['transferencia']);
  });
  it('también lo que no cierra: fechas imposibles, monedas sin confirmar y costos en dólares distintos', async () => {
    await abrir([completo({ id: 'n', fechaCompra: '2026-12-01' })]); expect(faltan(auto('n'))).toEqual(['fecha']); // hay un cobro de noviembre
    await abrir([completo({ id: 'x', fechaCompra: '2030-01-01' })]); expect(faltan(auto('x'))).toEqual(['fecha']);
    await abrir([completo({ id: 'x', gastosPatentamiento: 5, yaTransferido: false, costoTransferencia: 5 })]); expect(faltan(auto('x'))).toEqual(['patentamiento', 'transferencia']);
    await abrir([completo({ id: 'x', costoCompra: 9000, costoCompraMoneda: 'USD', costoCompraUSD: 8000 })]); expect(faltan(auto('x'))).toEqual(['costo']);
    el('c_costocompraMoneda').value = 'USD'; poner('c_costousd', ''); await guardarCargaGuiada();
    expect(enBase('x')).toMatchObject({ costoCompra: 9000, costoCompraUSD: 0 }); expect(el('cg_fin')).not.toBeNull();
  });
  it('el paso muestra solo los campos que faltan', async () => {
    await abrir();
    expect(pasoActual()).toBe('NN555NN'); expect(el('cg_falta').textContent).toContain('Fecha de compra');
    saltearCargaGuiada();
    expect(pasoActual()).toBe('MM444MM'); expect(el('c_costocompra').value).toBe('10000000');
    ['c_fechaCompra', 'c_yaTransferido', 'c_seguroMensual', 'c_patenteMensual', 'c_costousd'].forEach(id => expect(el(id)).toBeNull());
  });
  it('explica los vendidos y los financiados', async () => {
    await abrir(); saltearCargaGuiada(); saltearCargaGuiada();
    expect(pasoActual()).toBe('FF333FF'); expect(el('cg_falta').textContent).toContain('Kuotta'); expect(el('cg_previa').textContent).toContain('Kuotta');
    saltearCargaGuiada(); saltearCargaGuiada();
    expect(pasoActual()).toBe('VV111VV'); expect(el('cg_falta').textContent).toContain('Ya está vendido'); expect(el('cg_previa').textContent).toContain('Resultado con la venta');
  });
});

describe('vista previa y guardado', () => {
  const cargar = () => {
    poner('c_costocompra', '9000'); el('c_costocompraMoneda').value = 'USD'; poner('c_fechaCompra', '2025-12-22');
    poner('c_costoTransferencia', '300.000'); el('c_costoTransferenciaMoneda').value = 'ARS'; poner('c_seguroMensual', '60.000'); poner('c_patenteMensual', '15.000');
  };
  it('coincide con rentabilidadAuto después de guardar, y hasta ahí no cambia nada', async () => {
    await abrir(); const antes = copia(auto('n'));
    cargar();
    const previa = limpio(el('cg_previa').textContent);
    expect(auto('n')).toEqual(antes); expect(escrituras()).toEqual([]);
    await guardarCargaGuiada();
    const r = rentabilidadAuto(auto('n'));
    expect(r.enUSD).toMatchObject({ invertido: 9300, neto: 1000, falta: 8300 }); expect(r.invertido).toBe(9300000);
    [dosMonedasHtml(r.enUSD.invertido, r.invertido), netoHtml(r), dosMonedasHtml(r.enUSD.falta, r.falta), textoRoi(r)].forEach(x => expect(previa).toContain(texto(x)));
    expect(previa).toContain('Antes: '); expect(previa).toContain('No cambia el resultado de hoy');
    expect(enBase('n')).toEqual({ ...antes, costoCompra: 9000, costoCompraMoneda: 'USD', fechaCompra: '2025-12-22', yaTransferido: undefined, costoTransferencia: 300000, costoTransferenciaMoneda: 'ARS', seguroMensual: 60000, patenteMensual: 15000,
      gastoFijoHistorial: [{ fecha: HOY, campo: 'seguro', anterior: 0, nuevo: 60000 }, { fecha: HOY, campo: 'patente', anterior: 0, nuevo: 15000 }] });
    expect(enBase('n')).not.toHaveProperty('yaTransferido');
    expect(pasoActual()).toBe('MM444MM'); expect(el('cg_aviso').textContent).toContain('NN555NN guardado');
    // Solo se guardó ese auto: ni gastos ni nada más.
    expect(new Set(escrituras().map(p => p.tabla).filter(t => COLS.includes(t)))).toEqual(new Set(['cars'])); expect(base.filas('gastos')).toEqual([]);
  });
  it('se puede cargar solo una parte: lo demás no se agrega y el auto sigue pendiente', async () => {
    await abrir(); poner('c_yaTransferido', true); poner('cg_seguroChofer', true); await guardarCargaGuiada();
    expect(enBase('n')).toEqual({ id: 'n', patente: 'NN555NN', tipo: 'disponible', choferId: '', notas: 'viejo', yaTransferido: true, seguroPaga: 'chofer' });
    expect(faltan(auto('n'))).toEqual(['costo', 'fecha', 'patente']);
  });
  it('sin moneda, con una fecha futura o con un monto raro avisa y no guarda', async () => {
    await abrir();
    poner('c_costocompra', '9000'); expect(el('cg_previa').textContent).toContain('pesos o en dólares'); await guardarCargaGuiada();
    poner('c_costocompra', 'nueve mil'); expect(el('cg_previa').textContent).toContain('no se entiende'); await guardarCargaGuiada();
    poner('c_costocompra', ''); poner('c_fechaCompra', '2027-01-01'); await guardarCargaGuiada();
    poner('c_fechaCompra', ''); await guardarCargaGuiada(); // nada cargado
    expect(escrituras()).toEqual([]); expect(pasoActual()).toBe('NN555NN');
  });
  it('un seguro con ceros de más pide confirmar', async () => {
    await abrir(); poner('c_seguroMensual', '6000000'); await guardarCargaGuiada();
    expect(escrituras()).toEqual([]);
    await guardarCargaGuiada(); expect(enBase('n').seguroMensual).toBe(6000000);
  });
  it('no deja borrar un dato que ya estaba', () => {
    expect(cambiosDeCarga({ costoCompra: 5 }, { costoCompra: 0, costoCompraMoneda: '' }, HOY).error).toContain('ficha del auto');
    expect(cambiosDeCarga({ costoCompra: 5 }, { costoCompra: 5, costoCompraMoneda: '' }, HOY)).toEqual({ cambios: {}, error: '' });
  });
});

describe('sin confirmar no se guarda nada', () => {
  it('abrir, saltear todo y llegar al final', async () => {
    await abrir(); const antes = copia(S.cars), servidor = base.filas('cars');
    poner('c_costocompra', '9000'); poner('c_costocompraMoneda', 'USD');
    for (let i = 0; i < 5; i++) saltearCargaGuiada();
    expect(el('cg_fin').textContent).toContain('0 autos guardados · 5 salteados');
    expect(S.cars).toEqual(antes); expect(base.filas('cars')).toEqual(servidor); expect(escrituras()).toEqual([]); expect(getQueue()).toEqual([]);
  });
  it('salir a mitad de camino, con datos escritos', async () => {
    await abrir(); const antes = copia(S.cars);
    poner('c_costocompra', '9000'); poner('c_costocompraMoneda', 'USD'); salirCargaGuiada();
    expect(el('modal').classList.contains('open')).toBe(false); await guardarCargaGuiada();
    expect(S.cars).toEqual(antes); expect(escrituras()).toEqual([]);
  });
});

describe('quién lo ve', () => {
  const botones = () => { datosFaltantesView('autos'); return [viewParaCorregir(), el('modal').innerHTML].map(h => h.includes('cargaGuiadaForm()')); };
  it('administrador y supervisor, desde las dos pantallas', async () => {
    await abrir(); expect(botones()).toEqual([true, true]);
    conRol('supervisor'); expect(botones()).toEqual([true, true]);
  });
  it('operador, solo lectura y modo consulta no lo ven ni lo pueden abrir', async () => {
    await abrir(); salirCargaGuiada();
    const nada = () => { expect(botones()).toEqual([false, false]); closeModal(); cargaGuiadaForm(); expect(el('cg_form')).toBeNull(); };
    ['empleado', 'lectura'].forEach(rol => { conRol(rol); nada(); });
    conRol('admin'); activarModoConsulta(1); nada();
  });
  it('si se activa el modo consulta con el paso abierto, no guarda', async () => {
    await abrir(); poner('c_yaTransferido', true); activarModoConsulta(1); await guardarCargaGuiada();
    expect(escrituras()).toEqual([]); expect(auto('n')).not.toHaveProperty('yaTransferido');
  });
  it('al supervisor no le pide seguro ni patente, que son del administrador', async () => {
    conRol('supervisor'); await abrir([...flota(), sin({ id: 's' }, 'seguroMensual')]);
    expect(autosParaCargar().map(c => c.id)).not.toContain('s');
    expect(el('c_seguroMensual')).toBeNull(); expect(el('c_patenteMensual')).toBeNull(); expect(el('cg_falta').textContent).toContain('lo carga un administrador');
  });
  it('sin nada para completar no aparece el botón', async () => {
    await abrir([completo()]); expect(el('cg_fin').textContent).toContain('No quedan autos'); expect(botones()).toEqual([false, false]);
  });
});

describe('con otras personas y sin conexión', () => {
  it('conserva lo que otro guardó en otros datos del mismo auto', async () => {
    await abrir(); await otroGuarda('n', { notas: 'de otro', km: 5000 });
    poner('c_yaTransferido', true); await guardarCargaGuiada();
    expect(enBase('n')).toMatchObject({ notas: 'de otro', km: 5000, yaTransferido: true });
  });
  it('si los dos cargaron lo mismo pregunta, y se puede dejar lo del otro', async () => {
    await abrir(); await otroGuarda('n', { costoCompra: 7000, costoCompraMoneda: 'USD' });
    poner('c_costocompra', '9000'); poner('c_costocompraMoneda', 'USD');
    const guardando = guardarCargaGuiada();
    await vi.waitFor(() => { if (!el('cf_suyo')) throw new Error('todavía no preguntó'); });
    el('cf_suyo').onclick(); await guardando;
    expect(enBase('n').costoCompra).toBe(7000);
    // Sigue en el mismo auto, con lo que falta ahora.
    expect(pasoActual()).toBe('NN555NN'); expect(el('c_costocompra')).toBeNull(); expect(el('cg_aviso')).toBeNull();
  });
  it('si el cambio del otro llegó con el paso abierto, vuelve a mostrarlo antes de guardar', async () => {
    await abrir(); poner('c_costocompra', '9000'); poner('c_costocompraMoneda', 'USD');
    putLocal('cars', { ...auto('n'), fechaCompra: '2025-12-22' }); await guardarCargaGuiada();
    expect(escrituras()).toEqual([]); expect(pasoActual()).toBe('NN555NN'); expect(el('c_fechaCompra')).toBeNull();
  });
  it('sin conexión queda en la cola y sigue con el próximo', async () => {
    await abrir(); Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    poner('c_yaTransferido', true); await guardarCargaGuiada();
    expect(escrituras()).toEqual([]); expect(getQueue()).toHaveLength(1); expect(getQueue()[0].obj).toMatchObject({ id: 'n', yaTransferido: true });
    expect(pasoActual()).toBe('MM444MM');
  });
  it('si el servidor rechaza el guardado, no avanza ni pierde lo escrito', async () => {
    await abrir(); base.fallar('cars', 'sin permiso'); poner('c_yaTransferido', true); await guardarCargaGuiada();
    expect(pasoActual()).toBe('NN555NN'); expect(el('c_yaTransferido').checked).toBe(true); expect(auto('n')).not.toHaveProperty('yaTransferido');
  });
});
