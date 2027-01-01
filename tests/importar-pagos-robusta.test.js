// Bug 1 del PR #14: la importación de pagos se cortaba a la mitad y quedaba a medias.
// Usa tests/fixtures/pagos-historial.csv: 94 filas con el mismo orden y cantidad por auto que el CSV real
// (PIB899 1, AF388HW 12, AF127DW 6, AA199WE 16, OOK915 2, LHD404 18, AE875XD 3, LNS037 21, AA137EV 15),
// la fila 11 igual a la 10 salvo el medio, y las tres filas reales de AE875XD.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { S, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { planificar, aplicarPlan, resumenImportacion, csvDetalleImportacion, planDeshacerLote, lotesDeImportacion, destinosDelPlan } from '../src/importar-asignaciones.js';
import { guardarImportacion } from '../src/data.js';
import { leerCSV } from '../supabase/functions/_shared/multas-csv.js';

const CSV = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pagos-historial.csv'), 'utf8');
const filas = () => leerCSV(CSV).filas;
let n = 0;
const ctx = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas, hoy: '2026-12-19', uid: () => 'id' + (++n) });
const enMemoria = (col, o) => { const L = S[col]; const i = L.findIndex(x => x.id === o.id); if (i >= 0) L[i] = o; else L.push(o); tocarDatos(); };
// Guardado simulado: falla en los guardados elegidos (contando desde 1) con lo que diga `falla`.
function guardado(falla = {}) {
  let k = 0;
  const g = async (col, o) => {
    k++;
    const f = falla[k];
    if (f === 'excepcion') throw new Error('Failed to fetch');
    if (f) return f;
    enMemoria(col, o); return { estado: 'ok' };
  };
  g.llamadas = () => k;
  return g;
}
const sinEspera = async () => {};
const cargados = () => S.payments.length + S.depositos.length;

describe('importación de pagos: no queda a medias', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 19, 12));
    n = 0;
    S.payments = []; S.depositos = []; S.multas = []; S.gastos = []; S.siniestros = [];
    const ch = [['alvis', 'Alvis Pérez'], ['marce', 'Marcelo Gómez'], ['ruben', 'Rubén Sosa'], ['aa', 'Chofer AA'], ['edwin', 'Edwin Alexander Yriarte'], ['jav', 'Javier Ioppolo'], ['dani', 'Daniel Alejandro Jimenez'], ['hugo', 'Hugo Benítez'], ['pablo', 'Pablo Ríos']];
    S.drivers = ch.map(([id, nombre]) => ({ id, nombre }));
    const autos = [['PIB899', 'alvis', '2026-10-21'], ['AF388HW', 'marce', '2026-10-08'], ['AF127DW', 'ruben', '2026-11-05'], ['AA199WE', 'aa', '2026-10-02'], ['OOK915', 'edwin', '2026-11-26'], ['LHD404', 'jav', '2026-08-11'], ['AE875XD', 'dani', '2026-11-29'], ['LNS037', 'hugo', '2026-07-23'], ['AA137EV', 'pablo', '2026-08-27']];
    S.cars = autos.map(([patente, choferId, inicio]) => ({ id: patente.toLowerCase(), patente, tipo: 'alquiler', choferId, inicio, monto: 300000, historialChoferes: [{ id: 't-' + patente, choferId, desde: inicio, hasta: null, estado: 'activa' }] }));
    tocarDatos();
  });
  afterEach(() => { vi.useRealTimers(); setSb(null); });

  it('vista previa: 93 para cargar, 0 errores, la fila 11 queda como posible duplicado; cuenta payments y depositos', () => {
    const p = planificar('pagos', filas(), ctx());
    expect(p.acciones).toHaveLength(93);
    expect(p.errores).toEqual([]);
    expect(p.posiblesDuplicados.map(d => d.fila)).toEqual([11]);
    // Las filas de AE875XD son válidas.
    expect(p.acciones.filter(a => a.datos.patente === 'AE875XD')).toHaveLength(3);
    const d = destinosDelPlan(p);
    expect(d.payments + d.depositos).toBe(93);
    expect(d.depositos).toBe(6);
    // Los depósitos importados guardan el auto y la asignación (para mostrarlos en su tramo).
    const dep = p.acciones.find(a => a.tipo === 'deposito' && a.datos.patente === 'AE875XD').deposito;
    expect(dep).toMatchObject({ carId: 'ae875xd', asignacionId: 't-AE875XD' });
  });

  it('CSV completo con guardado OK: 93 cargadas', async () => {
    const p = planificar('pagos', filas(), ctx());
    const r = await aplicarPlan(p, { guardar: guardado(), ctx: ctx(), crearChoferes: true, esperar: sinEspera });
    expect(r).toMatchObject({ ok: true, cargadas: 93, fallidas: 0, noIntentadas: 0 });
    expect(cargados()).toBe(93);
    expect(S.payments.every(x => x.importado && x.loteImportacion === r.lote)).toBe(true);
  });

  it('error del servidor en el guardado n.º 48: sigue con las demás, informa la fila y reintentar carga solo esa', async () => {
    const p = planificar('pagos', filas(), ctx());
    const g = guardado({ 48: { estado: 'error', motivo: 'new row violates row-level security policy', pasajero: false } });
    const r = await aplicarPlan(p, { guardar: g, ctx: ctx(), crearChoferes: true, esperar: sinEspera });
    expect(r.ok).toBe(false);
    expect(r.cargadas).toBe(92);
    expect(r.fallidas).toBe(1);
    const mal = r.resultados.find(x => x.resultado === 'fallida');
    // Acción 48 = fila 12 de LHD404 en el plan (37 filas antes en el archivo, una es el duplicado) = fila 50 del archivo.
    expect(mal.accion.datos.patente).toBe('LHD404');
    expect(mal.fila).toBe(50);
    expect(mal.motivo).toContain('row-level security');
    // AE875XD, LNS037 y AA137EV entraron igual.
    ['AE875XD', 'LNS037', 'AA137EV'].forEach(pat => expect(S.payments.concat(S.depositos).some(x => (x.carId || '') === pat.toLowerCase())).toBe(true));
    const s = resumenImportacion(p, r);
    expect(s).toMatchObject({ cargadas: 92, fallidas: 1, noIntentadas: 0 });
    // El CSV de detalle trae la fila con su motivo.
    const csv = csvDetalleImportacion(p, r);
    expect(csv.split('\r\n')[0]).toContain('fila,patente,chofer,fecha,monto,concepto,resultado,motivo');
    expect(csv).toMatch(/50,LHD404,Javier Ioppolo,[^\n]*fallida,new row violates/);
    // Reintentar: se vuelve a armar el plan (lo cargado se saltea) y queda solo la que falló.
    const p2 = planificar('pagos', filas(), ctx());
    expect(p2.acciones.map(a => a.fila)).toEqual([50]);
    const r2 = await aplicarPlan(p2, { guardar: guardado(), ctx: ctx(), crearChoferes: true, esperar: sinEspera, lote: r.lote });
    expect(r2).toMatchObject({ ok: true, cargadas: 1 });
    expect(cargados()).toBe(93);
  });

  it('error pasajero (timeout / 5xx / 429): se reintenta la fila y entra', async () => {
    const p = planificar('pagos', filas(), ctx());
    const g = guardado({ 48: { estado: 'error', motivo: 'canceling statement due to statement timeout', pasajero: true }, 49: { estado: 'error', motivo: '429 Too Many Requests', pasajero: true } });
    const esperas = [];
    const r = await aplicarPlan(p, { guardar: g, ctx: ctx(), crearChoferes: true, esperar: async ms => { esperas.push(ms); } });
    expect(r).toMatchObject({ ok: true, cargadas: 93 });
    expect(esperas).toEqual([400, 800]);
  });

  it('una excepción en un guardado no se informa como cargada', async () => {
    const p = planificar('pagos', filas(), ctx());
    // Falla los 3 intentos de la acción 48.
    const g = guardado({ 48: 'excepcion', 49: 'excepcion', 50: 'excepcion' });
    const r = await aplicarPlan(p, { guardar: g, ctx: ctx(), crearChoferes: true, esperar: sinEspera });
    expect(r.cargadas).toBe(92);
    expect(r.fallidas).toBe(1);
    expect(r.resultados.find(x => x.resultado === 'fallida').motivo).toContain('Failed to fetch');
    expect(cargados()).toBe(92);
  });

  it('sin conexión a mitad de la carga: corta y lo que falta queda "no intentada"', async () => {
    const p = planificar('pagos', filas(), ctx());
    const r = await aplicarPlan(p, { guardar: guardado({ 48: { estado: 'sin_conexion', motivo: 'se perdió la conexión' } }), ctx: ctx(), crearChoferes: true, esperar: sinEspera });
    expect(r).toMatchObject({ ok: false, cortado: true, cargadas: 47, noIntentadas: 46 });
  });

  it('guardarImportacion: una excepción o un error no quedan como guardados ni van a la cola offline', async () => {
    const tabla = () => ({ upsert: () => ({ select: async () => { throw new Error('canceling statement due to statement timeout'); } }) });
    setSb({ from: tabla });
    const r = await guardarImportacion('payments', { id: 'x1', carId: 'lhd404', monto: 1 });
    expect(r).toMatchObject({ estado: 'error', pasajero: true });
    expect(S.payments.some(x => x.id === 'x1')).toBe(false);
    setSb({ from: () => ({ upsert: () => ({ select: async () => ({ error: { message: 'duplicate key', code: '23505' } }) }) }) });
    expect(await guardarImportacion('payments', { id: 'x2', monto: 1 })).toMatchObject({ estado: 'error', pasajero: false });
    setSb({ from: () => ({ upsert: () => ({ select: async () => ({ data: [{ id: 'x3', updated_at: 'v1' }] }) }) }) });
    expect(await guardarImportacion('payments', { id: 'x3', monto: 1 })).toEqual({ estado: 'ok' });
    expect(S.payments.some(x => x.id === 'x3')).toBe(true);
  });

  it('reimportar después de una carga completa: 0 para cargar y sin duplicados', async () => {
    await aplicarPlan(planificar('pagos', filas(), ctx()), { guardar: guardado(), ctx: ctx(), crearChoferes: true, esperar: sinEspera });
    const p2 = planificar('pagos', filas(), ctx());
    expect(p2.acciones).toHaveLength(0);
    expect(p2.avisos.filter(a => a.ya)).toHaveLength(93);
    expect(cargados()).toBe(93);
  });

  it('posible duplicado elegido por el administrador: se cargan los dos depósitos y reimportar no duplica', async () => {
    const p = planificar('pagos', filas(), ctx());
    const r = await aplicarPlan(p, { guardar: guardado(), ctx: ctx(), crearChoferes: true, esperar: sinEspera, extra: p.posiblesDuplicados.map(d => d.accion) });
    expect(r.cargadas).toBe(94);
    expect(S.depositos.filter(d => d.carId === 'af388hw' && d.fecha === '2026-11-26').map(d => d.metodo).sort()).toEqual(['mercadopago', 'transferencia']);
    const p2 = planificar('pagos', filas(), ctx());
    expect(p2.acciones).toHaveLength(0);
    expect(p2.posiblesDuplicados).toHaveLength(0);
  });

  it('deshacer la importación: borra solo lo del lote', async () => {
    S.payments.push({ id: 'manual', carId: 'lhd404', choferId: 'jav', fecha: '2026-12-18', monto: 300000, tipo: 'alquiler' });
    const r = await aplicarPlan(planificar('pagos', filas(), ctx()), { guardar: guardado(), ctx: ctx(), crearChoferes: true, esperar: sinEspera });
    expect(lotesDeImportacion(S)[0]).toMatchObject({ lote: r.lote, pagos: 87, depositos: 6 });
    const d = planDeshacerLote(r.lote, S);
    expect(d.borrar).toHaveLength(93);
    expect(d.borrar.some(x => x.id === 'manual')).toBe(false);
  });
});

describe('doble clic en "Cargar": una sola carga', () => {
  it('el segundo clic mientras carga no hace nada', async () => {
    vi.resetModules();
    let llamadas = 0, soltar;
    const freno = new Promise(r => { soltar = r; });
    vi.doMock('../src/data.js', async orig => Object.assign({}, await orig(), {
      guardarImportacion: async (col, o) => { llamadas++; await freno; const { S: SS } = await import('../src/state.js'); SS[col].push(o); return { estado: 'ok' }; },
      auditarImportacion: () => {},
    }));
    const { S: S2 } = await import('../src/state.js');
    const { tocarDatos: tocar } = await import('../src/memo.js');
    S2.profilesEnabled = false; S2.perfilEstado = 'sin-tabla'; // copia nueva de la app: sin esto arranca sin permisos
    S2.payments = []; S2.depositos = []; S2.multas = [];
    S2.drivers = [{ id: 'jav', nombre: 'Javier Ioppolo' }];
    S2.cars = [{ id: 'lhd', patente: 'LHD404', tipo: 'alquiler', choferId: 'jav', inicio: '2026-08-11', monto: 300000 }];
    tocar();
    document.body.innerHTML = '<div id="modal"></div><div id="ia_prev"></div>';
    const ui = await import('../src/forms/importar-asignaciones-ui.js');
    ui.prepararPlan('pagos', [{ _fila: 2, patente: 'LHD404', chofer: 'Javier Ioppolo', fecha: '18/08/2026', monto: '300000', concepto: 'semana' }], 'pagos.csv');
    const a = ui.confirmarImportacionHistorial();
    const b = ui.confirmarImportacionHistorial();
    soltar();
    await Promise.all([a, b]);
    expect(llamadas).toBe(1);
    expect(S2.payments).toHaveLength(1);
    expect(document.getElementById('ia_resultado').textContent).toContain('Importación terminada');
    vi.doUnmock('../src/data.js');
  });
});
