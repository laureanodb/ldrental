// Seguro y patente: un estimado por mes que el recibo real reemplaza, sin duplicar ni perder nada. La app, el bot y el
// portal con su código real. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { flushQueue, save } from '../src/data.js';
import { getQueue, setQueue } from '../src/offline.js';
import { costoTotalAuto, flujoCajaReal, gastosPorCategoria, historialGastosFijos, lineaDeTiempoAuto, mapaCalorGastos, rentabilidadAuto, resumenAnual, resumenGeneral, seguroCargado, seguroPendiente, tableroSemanal } from '../src/calc.js';
import { generarGastosRecurrentes } from '../src/recurrentes.js';
import { textoReemplazo, vigentes } from '../src/gastos-vigentes.js';
import { gastoForm, saveGasto } from '../src/forms/gasto.js';
import { onPeriodoGasto } from '../src/forms/periodo-gasto.js';
import { corregirSeguroForm, guardarCorreccionSeguro, pasarSeguroDelMesAlChofer, tarjetaSeguroRecupera } from '../src/forms/car-seguro.js';
import { movimientosCuenta } from '../src/forms/cuenta.js';
import { valorMeta } from '../src/forms/control.js';
import { revisarDatos } from '../src/revisar-datos.js';
import { revisarDatosView } from '../src/forms/revisar-datos-ui.js';
import { analizarGastos, camposPeriodo, cargosDeSeguro, choferDelSeguro, gastosVigentes, idEstimado, idRecurrente, mesesDelGasto, sumarMes } from '../supabase/functions/_shared/gastos-vigentes.js';
import { leerPeriodo } from '../supabase/functions/_shared/gasto-foto.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-22', MD = '1234567890123456', MES = '2026-12';
const copia = x => JSON.parse(JSON.stringify(x));
const est = (mes, o) => ({ id: 'e' + mes, carId: 'a1', categoria: 'seguro', fecha: mes + '-03', costo: 50000, generadoAuto: true, descripcion: 'Generado automáticamente', ...o });
const rec = (mes, o) => ({ id: 'r' + mes, carId: 'a1', categoria: 'seguro', fecha: mes + '-10', costo: 62000, descripcion: 'Cuota', ...o });
const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-10-07', monto: 100000, tarifas: [{ desde: '2026-10-07', monto: 100000 }], historialChoferes: [{ id: 't1', choferId: 'ana', desde: '2026-10-07', hasta: null, estado: 'activa' }], seguroMensual: 50000, ...o });
const COLS = ['cars', 'drivers', 'payments', 'gastos', 'mantenimientos', 'depositos', 'multas', 'gastosrecurrentes'];

let base;
function armar(o = {}) {
  const d = Object.fromEntries(COLS.map(k => [k, []]));
  Object.assign(d, { cars: [auto()], drivers: [{ id: 'ana', nombre: 'Ana Prueba', portalToken: 'tok' }, { id: 'beto', nombre: 'Beto Ensayo', portalToken: 'tok' }] }, o);
  Object.assign(S, d, { siniestros: [], inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], repuestos: [], proveedores: [], prospectos: [], pendientes: {} });
  tocarDatos();
  base = usarBaseFalsa(Object.fromEntries(COLS.map(k => [k, copia(d[k])])));
}
const otroDia = () => localStorage.removeItem('flota-recurrentes-fecha');
const ids = L => L.map(g => g.id).sort();
const texto = id => document.getElementById(id).textContent.replace(/\u00a0/g, ' ');
const poner = (id, v) => { document.getElementById(id).value = v; };
const suma = L => L.reduce((a, g) => a + g.costo, 0);
const deudaDe = (L, id) => suma(cargosDeSeguro(analizarGastos(L).porCargo, id));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear(); setQueue([]);
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  settings.mesesCerrados = []; settings.papelera = []; settings.aprobacionUmbral = 0;
  window.render = () => {}; window.onPeriodoGasto = onPeriodoGasto;
  armar();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; S.pendientes = {}; settings.mesesCerrados = []; settings.aprobacionUmbral = 0; });

describe('la regla', () => {
  it('meses: cruza el año, tope de 12 y registros viejos por su fecha', () => {
    expect(sumarMes('2026-11', 3)).toBe('2027-02');
    expect(sumarMes('2026-01', -1)).toBe('2025-12');
    expect(mesesDelGasto({ fecha: '2026-12-10' })).toEqual(['2026-12']);
    expect(mesesDelGasto({ fecha: '2026-12-10', mesCorresponde: '2026-11', mesesCubre: 3 })).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(mesesDelGasto({ fecha: '2026-12-10', mesesCubre: 99 })).toHaveLength(12);
    expect(mesesDelGasto({})).toEqual([]);
  });
  it('sin recibo cuenta el estimado; con recibo, antes o después, solo el recibo', () => {
    expect(ids(gastosVigentes([est(MES)]))).toEqual(['e' + MES]);
    [[est(MES), rec(MES)], [rec(MES), est(MES)]].forEach(L => expect(ids(gastosVigentes(L))).toEqual(['r' + MES]));
  });
  it('no toca los datos y no reemplaza otro auto, categoría ni mes', () => {
    const L = [est(MES), est(MES, { id: 'x1', carId: 'a2' }), est(MES, { id: 'x2', categoria: 'patente' }), est('2026-11'), rec(MES)], antes = copia(L);
    expect(ids(gastosVigentes(L))).toEqual(['e2026-11', 'r' + MES, 'x1', 'x2'].sort());
    expect(L).toEqual(antes);
  });
  it('un recibo de 2 meses reemplaza los dos estimados y suma una vez', () => {
    const L = [est('2026-11'), est(MES), rec(MES, { mesCorresponde: '2026-11', mesesCubre: 2, costo: 120000 })];
    expect(suma(gastosVigentes(L))).toBe(120000);
  });
  it('dos cuotas reales del mismo mes suman las dos', () => {
    expect(suma(gastosVigentes([est(MES), rec(MES), rec(MES, { id: 'r2' })]))).toBe(124000);
  });
  it('un recibo pendiente de aprobación ni suma ni reemplaza', () => {
    expect(ids(gastosVigentes([est(MES), rec(MES, { pendienteAprobacion: true })]))).toEqual(['e' + MES]);
  });
  it('dos estimados viejos del mismo mes: cuenta uno, siempre el mismo', () => {
    const a = est(MES, { id: 'zz', corregido: true, costo: 55000 }), b = est(MES, { id: 'aa' });
    expect(ids(gastosVigentes([a, b]))).toEqual(['zz']);
    expect(ids(gastosVigentes([b, a]))).toEqual(['zz']);
  });
  it('los gastos generales no se tocan', () => {
    const L = [{ id: 'g1', carId: '', categoria: 'seguro', fecha: MES + '-01', costo: 1, generadoAuto: true }, { id: 'g2', carId: '', categoria: 'seguro', fecha: MES + '-02', costo: 2 }];
    expect(gastosVigentes(L)).toHaveLength(2);
    expect(camposPeriodo(L[1], '2026-11', 2)).toEqual({});
  });
});

describe('seguro a cargo del chofer', () => {
  it('el recibo sin recuperaDe (bot) hereda el chofer del estimado', () => {
    const L = [est(MES, { recuperaDe: 'ana' }), rec(MES)];
    expect(deudaDe(L, 'ana')).toBe(62000);
    expect(L[1].recuperaDe).toBeUndefined();
  });
  it('sigue a cargo del mismo chofer aunque el recibo diga otro; nunca a los dos', () => {
    const L = [est(MES, { recuperaDe: 'ana' }), rec(MES, { recuperaDe: 'beto' })];
    expect([deudaDe(L, 'ana'), deudaDe(L, 'beto')]).toEqual([62000, 0]);
  });
  it('recibo de 2 meses con choferes distintos: se reparte sin perder un peso', () => {
    const L = [est('2026-11', { recuperaDe: 'ana' }), est(MES, { recuperaDe: 'beto' }), rec(MES, { mesCorresponde: '2026-11', mesesCubre: 2, costo: 100001 })];
    expect(deudaDe(L, 'ana') + deudaDe(L, 'beto')).toBeCloseTo(100001, 2);
    expect(Math.abs(deudaDe(L, 'ana') - deudaDe(L, 'beto'))).toBeLessThanOrEqual(0.02);
    expect(suma(gastosVigentes(L))).toBe(100001);
  });
  it('un mes a cargo de la empresa y otro del chofer: cada uno lo suyo', () => {
    const { porCargo } = analizarGastos([est('2026-11'), est(MES, { recuperaDe: 'ana' }), rec(MES, { mesCorresponde: '2026-11', mesesCubre: 2, costo: 100000 })]);
    expect(porCargo.map(g => [g.recuperaDe, g.costo])).toEqual([['', 50000], ['ana', 50000]]);
  });
  it('recibo nuevo de un mes viejo: a quien tenía el auto en ese mes', () => {
    const c = auto({ seguroPaga: 'recupera', choferId: 'beto', inicio: '2026-12-01', historialChoferes: [{ id: 't1', choferId: 'ana', desde: '2026-10-01', hasta: '2026-11-30' }, { id: 't2', choferId: 'beto', desde: '2026-12-01', hasta: null }] });
    expect(choferDelSeguro(c, rec('2026-11'), HOY)).toBe('ana');
    expect(choferDelSeguro(c, rec(MES), HOY)).toBe('beto');
    expect(choferDelSeguro(c, rec('2026-08'), HOY)).toBe('');
    expect(choferDelSeguro(auto(), rec(MES), HOY)).toBe('');
  });
});

describe('estimados automáticos', () => {
  const recurrentes = [{ id: 'r9', nombre: 'Contador', categoria: 'otro', montoMensual: 30000 }];
  it('id fijo por auto, categoría y mes, y por recurrente y mes', async () => {
    armar({ cars: [auto({ patenteMensual: 9000 })], gastosrecurrentes: recurrentes });
    await generarGastosRecurrentes();
    expect(ids(base.filas('gastos'))).toEqual([idEstimado('a1', 'patente', MES), idEstimado('a1', 'seguro', MES), idRecurrente('r9', MES)].sort());
  });
  it('dos celulares: el segundo no duplica ni pisa el importe corregido', async () => {
    armar({ gastosrecurrentes: recurrentes });
    await generarGastosRecurrentes();
    const id = idEstimado('a1', 'seguro', MES);
    await save('gastos', { ...S.gastos.find(g => g.id === id), costo: 57000, corregido: true });
    S.gastos = []; tocarDatos(); otroDia(); // el otro celular todavía no recibió nada
    await generarGastosRecurrentes();
    expect(base.filas('gastos')).toHaveLength(2);
    expect(base.filas('gastos').find(g => g.id === id).costo).toBe(57000);
    expect(S.gastos.find(g => g.id === id).costo).toBe(57000);
  });
  it('sin conexión: al sincronizar tampoco pisa lo que ya había', async () => {
    const id = idEstimado('a1', 'seguro', MES);
    armar(); await base.cliente.from('gastos').insert({ id, data: est(MES, { id: undefined, costo: 57000 }) });
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    await generarGastosRecurrentes();
    expect(getQueue()).toHaveLength(1);
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    await flushQueue();
    expect(getQueue()).toEqual([]);
    expect(base.filas('gastos').map(g => g.costo)).toEqual([57000]);
    expect(S.gastos.map(g => g.costo)).toEqual([57000]);
  });
  it.each([
    ['uno viejo con id al azar', { gastos: [est(MES, { id: 'azar1' })] }],
    ['un recibo de ese mes', { gastos: [rec(MES)] }],
    ['un recibo de varios meses que lo cubre', { gastos: [rec('2026-11', { mesesCubre: 2, mesCorresponde: '2026-11' })] }],
    ['auto vendido', { cars: [auto({ vendido: true })] }],
    ['auto de baja', { cars: [auto({ tipo: 'baja', choferId: '' })] }],
    ['seguro que paga el chofer', { cars: [auto({ seguroPaga: 'chofer' })] }],
  ])('no crea otro: %s', async (_n, datos) => {
    armar(datos); const antes = base.filas('gastos').length;
    await generarGastosRecurrentes();
    expect(base.filas('gastos')).toHaveLength(antes);
  });
  it('un recurrente viejo con id al azar tampoco se repite', async () => {
    armar({ cars: [], gastosrecurrentes: recurrentes, gastos: [{ id: 'azar2', carId: '', categoria: 'otro', fecha: MES + '-02', costo: 30000, generadoAuto: true, recurrenteId: 'r9' }] });
    await generarGastosRecurrentes();
    expect(base.filas('gastos')).toHaveLength(1);
  });
  it('el recibo del mes pasado no frena el de este mes, y no rellena meses viejos', async () => {
    armar({ gastos: [rec('2026-10')] });
    await generarGastosRecurrentes();
    expect(ids(base.filas('gastos'))).toEqual([idEstimado('a1', 'seguro', MES), 'r2026-10'].sort());
  });
});

describe('todas las sumas de la app', () => {
  it('cuentan el recibo y no el estimado', () => {
    armar({ gastos: [est(MES), rec(MES)] });
    const c = S.cars[0];
    expect(rentabilidadAuto(c).gastos).toBe(62000);
    expect(resumenAnual(2026).gastos).toBe(62000);
    expect(resumenGeneral().gastos).toBe(62000);
    expect(flujoCajaReal(1).at(-1).gastos).toBe(62000);
    expect(valorMeta('gastosMes')).toBe(62000);
    expect(historialGastosFijos(c).map(g => g.id)).toEqual(['r' + MES]);
    [costoTotalAuto(c), gastosPorCategoria(2), mapaCalorGastos(2)].forEach(x => { const s = JSON.stringify(x); expect(s).toContain('62000'); expect(s).not.toContain('112000'); });
    const linea = lineaDeTiempoAuto(c).map(x => x.texto).join('\n');
    expect(linea).toContain('Estimado reemplazado por el recibo');
    expect(textoReemplazo(S.gastos[0])).toContain('no suma');
    expect(textoReemplazo(S.gastos[1])).toBe('');
  });
  it('el tablero semanal cuenta el recibo y no el estimado de la misma semana', () => {
    armar({ gastos: [est(MES, { fecha: HOY }), rec(MES, { fecha: HOY })] });
    expect(tableroSemanal()[0].gasto).toBe(62000);
  });
  it('lo que se cobra al chofer no es gasto propio, aunque el recibo no lo diga', () => {
    armar({ gastos: [est(MES, { recuperaDe: 'ana' }), rec(MES)], payments: [{ id: 'p', carId: 'a1', choferId: 'ana', fecha: HOY, monto: 12000, tipo: 'seguro' }] });
    expect(rentabilidadAuto(S.cars[0]).gastos).toBe(0);
    expect(seguroCargado('ana')).toBe(62000);
    expect(seguroPendiente('ana')).toBe(50000);
    const M = movimientosCuenta('ana').filter(m => m.concepto === 'Seguro');
    expect(M).toHaveLength(1);
    expect(M[0]).toMatchObject({ cargo: 62000 });
    expect(M[0].detalle).toContain('según recibo');
  });
  it('se recalcula al guardar y al borrar el recibo', async () => {
    armar({ gastos: [est(MES)] });
    await save('gastos', rec(MES));
    expect(suma(vigentes())).toBe(62000);
    S.gastos = S.gastos.filter(g => g.generadoAuto); tocarDatos();
    expect(suma(vigentes())).toBe(50000);
  });
  it('no quedan sumas directas sobre S.gastos', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const malas = readdirSync('src', { recursive: true }).filter(f => f.endsWith('.js')).flatMap(f => readFileSync('src/' + f, 'utf8').split('\n')
      .filter(l => /(S\.gastos\b|de\('gastos')/.test(l) && /\.reduce\(/.test(l) && !/vigentes|cargosDeAuto/.test(l)).map(l => f + ': ' + l.trim()));
    expect(malas).toEqual([]);
  });
});

describe('formularios', () => {
  const abrir = (cat, o = {}) => { gastoForm('a1'); poner('g_cat', cat); poner('g_costo', '62000'); onPeriodoGasto('g_'); Object.entries(o).forEach(([k, v]) => poner('g_' + k, v)); };
  it('pide el mes solo en seguro y patente, y sigue a la fecha hasta que se lo toca', () => {
    abrir('service');
    const caja = document.getElementById('g_periodoBox'), mes = document.getElementById('g_mes');
    expect(caja.style.display).toBe('none');
    poner('g_cat', 'patente'); poner('g_fecha', '2026-11-05'); onPeriodoGasto('g_');
    expect(caja.style.display).toBe('');
    expect([mes.value, document.getElementById('g_meses').value]).toEqual(['2026-11', '1']);
    mes.value = '2026-09'; mes.dataset.tocado = 1; poner('g_fecha', HOY); onPeriodoGasto('g_');
    expect(mes.value).toBe('2026-09');
  });
  it('guarda el mes y cuántos cubre; en los demás gastos no', async () => {
    abrir('seguro', { mes: '2026-11', meses: '2' });
    await saveGasto('a1', {});
    abrir('service'); await saveGasto('a1', {});
    const [a, b] = base.filas('gastos');
    expect(a).toMatchObject({ mesCorresponde: '2026-11', mesesCubre: 2 });
    expect(b).not.toHaveProperty('mesCorresponde');
  });
  it('igual al estimado no avisa duplicado, y el estimado queda como estaba', async () => {
    armar({ gastos: [est(MES, { fecha: HOY, recuperaDe: 'ana' })] });
    abrir('seguro', { costo: '50000' });
    await saveGasto('a1', {});
    expect(base.filas('gastos')).toHaveLength(2);
    expect(base.filas('gastos')[0]).toEqual(est(MES, { fecha: HOY, recuperaDe: 'ana' }));
    expect(seguroCargado('ana')).toBe(50000);
  });
  it('corregir a mano un automático sigue valiendo', async () => {
    armar({ gastos: [est(MES)] });
    corregirSeguroForm('e' + MES); poner('cs_monto', '58000');
    await guardarCorreccionSeguro('e' + MES);
    expect(base.filas('gastos')[0]).toMatchObject({ costo: 58000, corregido: true, generadoAuto: true });
    expect(suma(vigentes())).toBe(58000);
  });
  it('pasar el seguro al chofer cambia el que cuenta y muestra ese', async () => {
    armar({ cars: [auto({ seguroPaga: 'recupera' })], gastos: [est(MES), rec(MES)] });
    await pasarSeguroDelMesAlChofer(S.cars[0]);
    expect(base.filas('gastos').map(g => g.recuperaDe)).toEqual([undefined, 'ana']);
    expect(seguroCargado('ana')).toBe(62000);
    expect(tarjetaSeguroRecupera(S.cars[0])).toContain('Seguro de este mes (recibo)');
  });
  it('un recibo que cubre un mes cerrado lo carga solo un administrador', async () => {
    settings.mesesCerrados = ['2026-11'];
    S.profilesEnabled = true; S.profile = { role: 'empleado', active: true };
    const g = rec(MES, { mesCorresponde: '2026-11', mesesCubre: 2 });
    expect(await save('gastos', g)).toBe(false);
    S.profilesEnabled = false;
    expect(await save('gastos', g)).toBe(true);
  });
});

describe('Revisar datos: meses sin cargar', () => {
  const filas = o => revisarDatos({ cars: S.cars, drivers: S.drivers, gastos: S.gastos, payments: S.payments, hoy: HOY, ...o }).filter(x => x.tipo === 'gastos');
  it('desde la compra, sin el mes en curso, con link a la ficha', () => {
    armar({ cars: [auto({ fechaCompra: '2026-07-15' })], gastos: [rec('2026-08', { mesCorresponde: '2026-08', mesesCubre: 2 }), est('2026-11')] });
    const s = filas().find(x => x.detalle.startsWith('Seguro'));
    expect(s).toMatchObject({ entidad: 'car', carId: 'a1', gravedad: 'media' });
    expect(s.detalle).toContain('faltan 2 meses: julio de 2026, octubre de 2026');
    expect(s.detalle).toContain('la compra');
  });
  it('sin fecha de compra, desde el primer movimiento', () => {
    armar({ payments: [{ id: 'p', carId: 'a1', choferId: 'ana', fecha: '2026-09-20', monto: 1, tipo: 'alquiler' }] });
    const s = filas().find(x => x.detalle.startsWith('Seguro'));
    expect(s.detalle).toContain('septiembre de 2026 a noviembre de 2026 (3 meses)');
    expect(s.detalle).toContain('primer movimiento');
  });
  it('ni vendidos, ni de baja, ni el seguro que paga el chofer', () => {
    expect(filas({ cars: [auto({ vendido: true, fechaCompra: '2026-01-01' }), auto({ id: 'a2', tipo: 'baja', choferId: '', fechaCompra: '2026-01-01' })] })).toEqual([]);
    expect(filas({ cars: [auto({ seguroPaga: 'chofer', fechaCompra: '2026-11-01' })] }).map(x => x.detalle.split(':')[0])).toEqual(['Patente']);
  });
  it('avisa los estimados repetidos', () => {
    expect(filas({ gastos: [est(MES), est(MES, { id: 'otro' })] }).some(x => /más de un estimado.*diciembre/.test(x.detalle))).toBe(true);
  });
  it('la pantalla no guarda nada', () => {
    armar({ cars: [auto({ fechaCompra: '2026-07-15' })] });
    revisarDatosView();
    expect(texto('modal')).toContain('Seguro y patente: meses sin cargar');
    expect(base.pedidos()).toEqual([]);
  });
});

describe('bot', () => {
  let db;
  const bot = o => cargarFuncion('whatsapp-webhook', db, o);
  const interactivo = f => { const i = JSON.parse(f.mensajes.at(-1)).interactive; return { texto: i.body.text.replace(/\u00a0/g, ' '), accion: JSON.parse(i.action.buttons[0].reply.id.slice(3)) }; };
  const registrar = async (f, m) => { await whatsapp(f, typeof m === 'string' ? { texto: m } : m); const i = interactivo(f); return { ...i, r: await whatsapp(f, { accion: i.accion }) }; };
  beforeEach(() => { db = copia({ cars: [auto({ seguroPaga: 'recupera' })], drivers: S.drivers, payments: [], gastos: [] }); });

  it.each([
    ['45000 seguro', '', 0], ['seguro de noviembre', '2026-11', 0], ['seguro noviembre y diciembre', '2026-11', 2],
    ['seguro noviembre a enero', '2026-11', 3], ['seguro enero', '2027-01', 0], ['patente setiembre 2025', '2025-09', 0],
    ['patente 11/2026', '2026-11', 0], ['seguro mes pasado', '2026-11', 0], ['seguro 2 meses', '', 2],
    ['Patente bimestre noviembre', '2026-11', 2], ['seguro diciembre y enero 2027', '2026-12', 2],
  ])('entiende "%s"', (t, mes, meses) => expect(leerPeriodo(t, HOY)).toMatchObject({ mes, meses }));

  it('sin decir el mes: no pregunta nada más, usa el de la fecha y hereda el chofer', async () => {
    db.gastos = [est(MES, { recuperaDe: 'beto' })];
    const { texto: t, accion, r } = await registrar(bot(), 'gasto 62000 seguro AA111AA');
    expect(t).toContain('Corresponde a diciembre de 2026');
    expect(accion).not.toHaveProperty('mc');
    expect(db.gastos).toHaveLength(2);
    expect(db.gastos[0]).toEqual(est(MES, { recuperaDe: 'beto' }));
    expect(db.gastos[1]).toMatchObject({ costo: 62000, mesCorresponde: MES, mesesCubre: 1 });
    expect(r).toContain('Reemplaza el estimado de diciembre de 2026');
    expect(r).toContain('Se le cobra a Beto Ensayo: $ 62.000');
    expect([deudaDe(db.gastos, 'ana'), deudaDe(db.gastos, 'beto')]).toEqual([0, 62000]);
  });
  it('con los meses escritos no los confunde con el monto', async () => {
    db.gastos = [est('2026-11', { recuperaDe: 'ana' }), est(MES, { recuperaDe: 'ana' })];
    const { accion } = await registrar(bot(), 'gasto seguro noviembre 2026 2 meses 120000 AA111AA');
    expect(accion).toMatchObject({ m: 120000, mc: '2026-11', mm: 2 });
    expect(deudaDe(db.gastos, 'ana')).toBe(120000);
  });
  it('foto del recibo con el mes escrito', async () => {
    const ia = async () => ({ es_factura: true, proveedor: 'Seguros Ejemplo', cuit: '', fecha: '2026-12-20', numero: '', total: 62000, concepto: 'cuota', categoria: 'seguro', patente: 'AA111AA', km: 0, tipo_comprobante: 'factura', observaciones: '' });
    const { texto: t } = await registrar(bot({ ia, medios: { [MD]: 'image/jpeg' } }), { foto: { image: { id: MD, caption: 'gasto noviembre' } } });
    expect(t).toContain('Corresponde a noviembre de 2026');
    expect(db.gastos[0]).toMatchObject({ costo: 62000, fecha: '2026-12-20', mesCorresponde: '2026-11', mesesCubre: 1, recuperaDe: 'ana' });
  });
  it('gastos y rentabilidad no suman el estimado reemplazado, y lo muestran', async () => {
    db.cars = [auto()]; db.gastos = [est(MES), rec(MES)];
    const g = await whatsapp(bot(), { texto: 'gastos AA111AA' });
    expect(g).toContain('Este mes: $ 62.000');
    expect(g).toContain('$ 50.000 (estimado reemplazado por el recibo, no suma)');
    expect(await whatsapp(bot(), { texto: 'gastos mes' })).toContain('$ 62.000');
    expect(await whatsapp(bot(), { texto: 'rentabilidad AA111AA' })).toContain('gastos $ 62.000');
  });
  it('un gasto común no cambia', async () => {
    const { accion } = await registrar(bot(), 'gasto 25000 aceite AA111AA');
    expect(accion).not.toHaveProperty('mc');
    expect(db.gastos[0]).not.toHaveProperty('mesCorresponde');
    expect(db.gastos[0]).not.toHaveProperty('recuperaDe');
  });
});

describe('portal', () => {
  const portal = (gastos, id = 'ana') => cargarFuncion('portal-chofer', copia({ cars: S.cars, drivers: S.drivers, payments: [], multas: [], gastos })).pedir('http://f/?id=' + id + '&t=tok');
  it('debe lo del recibo, una sola vez y con la misma cuenta que la app', async () => {
    const L = [est(MES, { recuperaDe: 'ana' }), rec(MES)];
    armar({ gastos: L });
    const r = await portal(L);
    expect(r.seguroPendiente).toBe(62000);
    expect(r.cuenta.desglose.seguro).toBe(seguroPendiente('ana'));
    expect((await portal(L, 'beto')).seguroPendiente).toBe(0);
  });
  it('sin recibo, debe el estimado', async () => expect((await portal([est(MES, { recuperaDe: 'ana' })])).seguroPendiente).toBe(50000));
});
