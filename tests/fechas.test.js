import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { fdate, parse, iso, val } from '../src/utils.js';
import { esFechaISO, fechaDMA, leerFechaTexto, fechaAmbigua, revisarOrdenFechas, textoConFechasDMA } from '../src/fechas.js';
import { instalarCamposFecha } from '../src/campos-fecha.js';
import { carForm } from '../src/forms/car.js';
import { payForm } from '../src/forms/payment.js';
import { planificar } from '../src/importar-asignaciones.js';
import { filasDeArchivo, leerPlanillaHistorial } from '../src/forms/importar-asignaciones-ui.js';
import { leerFecha as leerFechaCruce, movimientosDeFilas, detectarColumnas, problemasFechaHtml } from '../src/forms/cruce.js';
import { planificarImportacion } from '../supabase/functions/_shared/multas-csv.js';

const tic = () => new Promise(r => setTimeout(r, 0)); // deja correr al MutationObserver

describe('helpers de fechas', () => {
  it('muestra dd/mm/aaaa y es compatible con fdate, parse e iso', () => {
    expect(fechaDMA('2024-10-04')).toBe('04/10/2024');
    expect(fechaDMA('2024-10-04')).toBe(fdate('2024-10-04'));
    expect(iso(parse('2024-10-04'))).toBe('2024-10-04');
    ['', null, undefined, '2024-02-30', '2024-10-04T00:00:00', '04/10/2024'].forEach(s => expect(fechaDMA(s)).toBe(''));
    expect(textoConFechasDMA('desde 2024-10-04 al 2024-13-45')).toBe('desde 04/10/2024 al 2024-13-45');
  });
  it('lee los formatos aceptados con el día siempre primero', () => {
    ['04/10/2024', '4/10/2024', '04-10-2024', '04.10.2024', '4/10/24', '2024-10-04', '2024-10-04T00:00:00', '04/10/2024 13:45', ' 04/10/2024 '].forEach(s => expect(leerFechaTexto(s)).toEqual({ valor: '2024-10-04' }));
    expect(leerFechaTexto('')).toEqual({ valor: '' });
    expect(leerFechaTexto(null)).toEqual({ valor: '' });
  });
  it('rechaza las imposibles y señala las que parecen mes/día', () => {
    ['31/02/2026', '2026-02-30', '29/02/2025', '2026-13-05', '00/10/2026', '04/10/1999', '4 de octubre', '04/10/202'].forEach(s => { expect(leerFechaTexto(s).error).toBeTruthy(); expect(leerFechaTexto(s).mesPrimero).toBeFalsy(); });
    expect(leerFechaTexto('29/02/2024').valor).toBe('2024-02-29');
    expect(leerFechaTexto('10/25/2024')).toMatchObject({ mesPrimero: true, error: expect.stringContaining('mes/día') });
    expect(esFechaISO('2026-02-30')).toBe(false);
    expect(esFechaISO('2026-02-28')).toBe(true);
  });
  it('sabe cuáles son ambiguas y lo resuelve con el resto del archivo', () => {
    expect(['04/10/2024', '4-10-24'].every(fechaAmbigua)).toBe(true);
    expect(['25/10/2024', '10/25/2024', '05/05/2024', '2024-10-04', '', null].some(fechaAmbigua)).toBe(false);
    expect(revisarOrdenFechas(['04/10/2024', '25/10/2024'])).toEqual({});
    expect(revisarOrdenFechas(['2024-10-04', '05/05/2024'])).toEqual({});
    expect(revisarOrdenFechas(['04/10/2024']).aviso).toContain('4 de octubre de 2024');
    expect(revisarOrdenFechas(['04/10/2024', '10/25/2024']).error('04/10/2024')).toContain('mes/día/año');
  });
});

describe('campos de fecha en pantalla', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 19, 12));
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
    Object.assign(S, { payments: [], depositos: [], gastos: [], multas: [], siniestros: [], mantenimientos: [], inspecciones: [], recordatorios: [], drivers: [{ id: 'd1', nombre: 'Comprador' }] });
    S.cars = [{ id: 'af407', patente: 'AF407KK', marca: 'Toyota', modelo: 'Etios', tipo: 'financiado', choferId: 'd1', monto: 180, cuotas: 157, total: 28260, inicio: '2024-10-04' }];
    tocarDatos();
    instalarCamposFecha();
  });
  afterEach(() => { vi.useRealTimers(); S.user = null; });
  const al = id => document.getElementById(id).nextElementSibling;

  it('AF407KK: el resumen y el campo de edición muestran 04/10/2024 y se guarda AAAA-MM-DD', async () => {
    carForm('af407'); await tic();
    const fila = [...document.querySelectorAll('#modal .row.between')].find(x => x.firstElementChild && x.firstElementChild.textContent === 'Inicio');
    expect(fila.querySelector('b').textContent).toBe('04/10/2024');
    expect(al('c_inicio').className).toBe('fecha-dma');
    expect(al('c_inicio').textContent).toBe('04/10/2024 (día/mes/año)');
    expect(val('c_inicio')).toBe('2024-10-04');
  });
  it('todos los campos de fecha de la ficha y del cobro lo tienen, una sola vez', async () => {
    for (const abrir of [() => carForm('af407'), () => payForm('af407')]) {
      abrir(); await tic();
      const campos = [...document.querySelectorAll('#modal input[type="date"]')];
      expect(campos.length).toBeGreaterThan(0);
      campos.forEach(c => expect(c.nextElementSibling.className).toBe('fecha-dma'));
      expect(document.querySelectorAll('#modal .fecha-dma')).toHaveLength(campos.length);
    }
  });
  it('en Registrar cobro la fecha se ve una sola vez, sin aclaración, y el valor sigue en AAAA-MM-DD', async () => {
    payForm('af407'); await tic();
    expect([al('p_fecha').textContent, val('p_fecha')]).toEqual(['19/12/2026', '2026-12-19']);
    document.getElementById('p_fecha').value = '2026-10-04';
    expect([al('p_fecha').textContent, val('p_fecha')]).toEqual(['04/10/2026', '2026-10-04']);
  });
  it('se actualiza al elegir otra fecha, al cambiarla por código y al vaciarla', async () => {
    document.getElementById('app').innerHTML = '<label class="f"><input id="f" type="date"></label>'; await tic();
    const f = document.getElementById('f');
    expect(al('f').textContent).toBe('');
    f.value = '2026-12-01';
    expect(al('f').textContent).toContain('01/12/2026');
    f.setAttribute('value', '2026-01-02'); // como el calendario: cambia sin pasar por f.value = …
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(f), 'value').set.call(f, '2026-02-03');
    f.dispatchEvent(new Event('change', { bubbles: true }));
    expect(al('f').textContent).toContain('03/02/2026');
    f.value = '';
    expect(al('f').textContent).toBe('');
    expect(val('f')).toBe('');
  });
});

describe('importaciones con fechas dudosas', () => {
  const ctx = () => { let n = 0; return { cars: [{ id: 'a', patente: 'AA111AA', tipo: 'alquiler', choferId: 'x', inicio: '2026-01-01', monto: 100, historialChoferes: [{ id: 'h', choferId: 'x', desde: '2026-01-01', hasta: null }] }], drivers: [{ id: 'x', nombre: 'Ana' }], payments: [], depositos: [], multas: [], hoy: '2026-12-20', uid: () => 'id' + (++n) }; };
  const pagos = fechas => planificar('pagos', fechas.map((fecha, i) => ({ _fila: i + 2, patente: 'AA111AA', chofer: 'Ana', fecha, monto: '100', concepto: 'semana' })), ctx());

  it('pagos: un archivo en mes/día no carga ni las imposibles ni las ambiguas', () => {
    const p = pagos(['10/04/2026', '10/25/2026', '2026-10-05']);
    expect(p.errores.map(e => e.fila)).toEqual([2, 3]);
    expect(p.errores[0].msg).toContain('dudosa');
    expect(p.acciones.map(a => a.pago.fecha)).toEqual(['2026-10-05']);
  });
  it('pagos: si nada aclara el orden avisa una vez; si otra fecha lo aclara, no', () => {
    const p = pagos(['04/10/2026', '11/10/2026']);
    expect(p.acciones.map(a => a.pago.fecha)).toEqual(['2026-10-04', '2026-10-11']);
    expect(p.avisoFechas).toContain('04/10/2026 = 4 de octubre de 2026');
    expect(pagos(['04/10/2026', '18/10/2026']).avisoFechas).toBe('');
  });
  it('la vista previa muestra el aviso y las fechas en día/mes/año', async () => {
    document.body.innerHTML = '<input id="ia_file"><div id="ia_prev"></div>';
    const c = ctx(); Object.assign(S, { cars: c.cars, drivers: c.drivers, payments: [], depositos: [], multas: [] }); tocarDatos();
    const texto = 'patente,chofer,fecha,monto,concepto\nAA111AA,Ana,04/10/2026,100,semana\n';
    Object.defineProperty(document.getElementById('ia_file'), 'files', { value: [new File([texto], 'pagos.csv')] });
    await leerPlanillaHistorial('pagos');
    expect(document.getElementById('ia_fechas').textContent).toContain('día/mes');
    expect(document.getElementById('ia_prev').textContent).toContain('✓ AA111AA · Ana 04/10/2026');
  });
  it('Excel: una celda de fecha con formato mm/dd se lee por su valor', async () => {
    const hoja = XLSX.utils.aoa_to_sheet([['patente', 'fecha', 'monto'], ['AA111AA', 0, 100], ['AA111AA', 0, 200]]);
    // 45569 = 4/10/2024
    hoja.B2 = { t: 'n', v: 45569, z: 'mm/dd/yyyy' }; hoja.B3 = { t: 'n', v: 45569, z: 'm/d/yy' };
    const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, hoja, 'h');
    const datos = XLSX.write(libro, { type: 'array', bookType: 'xlsx' });
    const filas = await filasDeArchivo({ name: 'pagos.xlsx', arrayBuffer: async () => datos });
    expect(filas.map(f => f.fecha)).toEqual(['04/10/2024', '04/10/2024']);
    expect(filas.map(f => f.monto)).toEqual(['100', '200']);
  });
  it('cruce con el banco: no inventa fechas y muestra lo que quedó afuera', () => {
    expect(leerFechaCruce('10/25/2024')).toBe('');
    expect(leerFechaCruce('04/10/2024 10:30')).toBe('2024-10-04');
    expect(leerFechaCruce(45569)).toBe('2024-10-04');
    expect(leerFechaCruce(new Date(2024, 9, 4))).toBe('2024-10-04');
    const correr = L => { const filas = [['Fecha', 'Importe']].concat(L), pr = {}; return { mov: movimientosDeFilas(filas, detectarColumnas(filas), pr), pr }; };
    const mal = correr([['10/04/2024', 100], ['10/25/2024', 200], ['', 300], ['2024-10-05', 400]]);
    expect(mal.mov.map(m => m.fecha)).toEqual(['2024-10-05']);
    expect(mal.pr.fechas.map(x => x.fila)).toEqual([2, 3]);
    expect(problemasFechaHtml(mal.pr)).toContain('2 movimientos quedaron afuera');
    const sinSaber = correr([['04/10/2024', 100]]);
    expect(sinSaber.mov[0].fecha).toBe('2024-10-04');
    expect(problemasFechaHtml(sinSaber.pr)).toContain('día/mes o mes/día');
    expect(problemasFechaHtml(correr([['25/10/2024', 100]]).pr)).toBe('');
  });
  it('multas: solo AAAA-MM-DD; con barras da error en la vista previa', () => {
    const p = planificarImportacion([{ _fila: 2, patente: 'AA111AA', numero_acta: 'Q1', fecha: '10/04/2026', monto: '100' }], Object.assign(ctx(), { nuevoId: () => 'm' }));
    expect(p.crear).toHaveLength(0);
    expect(p.errores[0].motivo).toContain('AAAA-MM-DD');
  });
});
