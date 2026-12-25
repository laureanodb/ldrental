// Seguro de los autos financiados: quién lo paga, qué devolvió el chofer, la rentabilidad y la importación. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { anotarVersion } from '../src/data.js';
import { getQueue, setQueue } from '../src/offline.js';
import { releerSerieDolar } from '../src/dolar.js';
import { activarModoConsulta } from '../src/consulta.js';
import { driverDebt, rentabilidadAuto, resultadoPorMes } from '../src/calc.js';
import { carForm } from '../src/forms/car.js';
import { cuotaSeguroForm, guardarCuotaSeguro, guardarSeguroFinanciado, onDevolucionSeguro, seguroFinanciadoForm } from '../src/forms/seguro-financiado.js';
import { confirmarImportacionSeguros, importarSegurosForm, previsualizarSeguros } from '../src/forms/importar-seguros-ui.js';
import { valorLegible } from '../src/forms/historial-cambios-ui.js';
import { saveTraspaso, traspasoForm } from '../src/forms/traspaso.js';
import { leerSeguros, planSeguros } from '../src/importar-seguros.js';
import { errorDeSeguro, normCuota, resumenSeguro, sellarCuotas, tieneTarjeta } from '../supabase/functions/_shared/seguro-financiado.js';
import { leerSerie } from '../supabase/functions/_shared/dolar.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-22';
const COLS = ['cars', 'drivers', 'payments', 'gastos', 'mantenimientos', 'repuestos', 'siniestros', 'multas', 'depositos'];
const CFG = { paga: 'laureano', cobrar: true, inicio: '2026-10-01', titular: 'Titular Prueba', medioPago: 'VISA 1234', anulaciones: [] };
const cuota = (nro, mes, o = {}) => ({ nro: String(nro), mes, vencimiento: mes + '-05', valor: 50000, estado: 'pagada', cobrar: true, devolucion: 'pendiente', ...o });
const devuelta = (fecha, monto) => ({ devolucion: 'devuelto', devueltoFecha: fecha, devueltoMedio: 'transferencia', devueltoMonto: monto });
const CUOTAS = [cuota(9, '2026-09'), cuota(10, '2026-10', devuelta('2026-10-08', 50000)), cuota(11, '2026-11'), cuota(12, '2026-12', { estado: 'cobrada', valor: 60000 }), cuota(13, '2027-01', { estado: 'pendiente' })];
const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'financiado', choferId: 'ana', inicio: '2026-10-01', monto: 70, cuotas: 100, total: 7000, fechaCompra: '2026-01-05', costoCompra: 6000, costoCompraMoneda: 'USD', ...o });
const conSeguro = (cuotas = CUOTAS, cfg = {}, o = {}) => auto({ seguroFinanciado: { ...CFG, ...cfg }, seguroCuotas: cuotas, ...o });
const copia = x => JSON.parse(JSON.stringify(x));
const limpio = s => s.replace(/\u00a0/g, ' ');
const el = id => document.getElementById(id);
const pestania = t => limpio(document.querySelector('#modal .tabpanel[data-tab="' + t + '"]').textContent);
const enBase = (id = 'a1') => base.filas('cars').find(x => x.id === id);
const toastTxt = () => document.body.textContent;
let base;
function cargar(cars, extra = {}) {
  const D = { ...Object.fromEntries(COLS.map(k => [k, []])), cars: [].concat(cars), drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Prueba' }], ...extra };
  Object.assign(S, copia(D)); tocarDatos(); base = usarBaseFalsa(copia(D));
  D.cars.forEach(c => anotarVersion('cars', c.id, null)); // la base es nueva: no vale la versión que dejó otro test
}
const rol = r => { S.profilesEnabled = true; S.profile = { id: 'u', rol: r, activo: true }; };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(HOY + 'T15:00:00Z') });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); setQueue([]);
  const serie = ['2026-09-04', '2026-10-05', '2026-10-08', '2026-11-05', '2026-12-04', '2026-12-21'].map(fecha => ({ casa: 'blue', moneda: 'USD', fecha, compra: 990, venta: 1000 }));
  localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: leerSerie(serie) })); releerSerieDolar();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  Object.assign(settings, { tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0, mesesCerrados: [], papelera: [] });
  Object.assign(S, { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {} });
  window.render = () => {}; window.carForm = carForm;
});
afterEach(() => { closeModal(true); vi.advanceTimersByTime(400); vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; localStorage.clear(); releerSerieDolar(); });

describe('lo que tiene que devolver el chofer', () => {
  it('total, devuelto y pendiente: solo lo debitado desde el inicio de la financiación', () => {
    const r = resumenSeguro(conSeguro());
    expect(r).toMatchObject({ total: 160000, devuelto: 50000, pendiente: 110000, nPendientes: 2, diferencia: 0, sinDebitar: { n: 1, monto: 50000 } });
    expect(r.primera.nro).toBe('10');
  });
  it('una cuota anterior al inicio no cuenta, aunque diga que se cobra', () => {
    expect(resumenSeguro(conSeguro([cuota(9, '2026-09')]))).toMatchObject({ total: 0, pendiente: 0, primera: null });
    expect(resumenSeguro(conSeguro([cuota(9, '2026-09', { vencimiento: '' })]))).toMatchObject({ pendiente: 0 });
    expect(resumenSeguro(conSeguro([cuota(10, '2026-10', { vencimiento: '2026-10-01' })])).pendiente).toBe(50000); // el mismo día sí
  });
  it('la proporcional cuenta por su parte y la entera que no se cobra, no', () => {
    const L = [cuota(9, '2026-09', { cobrar: false }), cuota('9-prop', '2026-09', { valor: 20000 })];
    expect(resumenSeguro(conSeguro(L))).toMatchObject({ pendiente: 20000, primera: { nro: '9-prop' } });
  });
  it('un exceptuado no genera deuda ni gasto; si no se le cobra, tampoco hay deuda', () => {
    expect(resumenSeguro(conSeguro(CUOTAS, { paga: 'chofer' }))).toMatchObject({ exceptuado: true, total: 0, pendiente: 0, primera: null });
    expect(resumenSeguro(conSeguro(CUOTAS, { cobrar: false }))).toMatchObject({ seCobra: false, total: 0, pendiente: 0 });
    cargar(conSeguro(CUOTAS, { paga: 'chofer' }));
    expect(rentabilidadAuto(S.cars[0])).toMatchObject({ gastos: 0, recuperos: 0 });
  });
  it('lo cobrado puede ser distinto del valor: la cuota queda saldada y se muestra la diferencia', () => {
    expect(resumenSeguro(conSeguro([cuota(10, '2026-10', devuelta('2026-10-08', 45000))]))).toMatchObject({ total: 50000, devuelto: 45000, pendiente: 0, diferencia: -5000 });
  });
  it('un auto viejo sin estos datos no tiene resumen', () => expect(resumenSeguro(auto())).toBeNull());
  it('no cambia la deuda del chofer en LD', () => {
    cargar(auto()); const antes = driverDebt('ana');
    cargar(conSeguro()); expect(driverDebt('ana')).toEqual(antes);
  });
  it('si cambia el comprador, el nuevo no hereda la deuda y queda dicho quién la debe', () => {
    const c = conSeguro(); c.seguroCuotas = sellarCuotas(c, c.seguroFinanciado, c.seguroCuotas);
    const nuevo = { ...c, choferId: 'beto', seguroFinanciado: { ...CFG, paga: 'chofer', inicio: '2026-12-20' } };
    expect(resumenSeguro(nuevo)).toMatchObject({ pendiente: 0, anteriores: [{ choferId: 'ana', pendiente: 110000 }] });
    cargar(nuevo); expect(rentabilidadAuto(S.cars[0])).toMatchObject({ gastos: 210000, recuperos: 50000 }); // lo que pagó Laureano sigue contando
  });
  it('en un traspaso sigue el mismo contrato: la deuda pasa', async () => {
    const c = conSeguro(); c.seguroCuotas = sellarCuotas(c, c.seguroFinanciado, c.seguroCuotas);
    cargar(c); traspasoForm('a1'); el('tr_entrante').value = 'beto'; await saveTraspaso('a1');
    expect(enBase().choferId).toBe('beto'); expect(resumenSeguro(enBase())).toMatchObject({ pendiente: 110000, anteriores: [] });
  });
});

describe('rentabilidad', () => {
  const R = (cuotas, extra) => { cargar(conSeguro(cuotas), extra); return rentabilidadAuto(S.cars[0]); };
  it('lo pagado y no devuelto es gasto, y lo devuelto lo compensa', () => {
    expect(R(CUOTAS)).toMatchObject({ gastos: 210000, gastosPor: { seguro: 210000 }, recuperos: 50000, recuperosPor: { seguro: 50000 }, enUSD: { gastos: 210, recuperos: 50 } });
    expect(R([cuota(10, '2026-10', devuelta('2026-11-02', 50000))]).movimientos.map(x => [x.clase, x.fecha, x.monto])).toEqual([['gasto', '2026-10-05', 50000], ['recupero', '2026-11-02', 50000]]);
    expect(resultadoPorMes().meses.get('2026-10').salio.ars).toBe(50000);
  });
  it('la cuota reemplaza al estimado de ese mes, y el de otro mes sigue contando', () => {
    const est = mes => ({ id: 'auto-a1-seguro-' + mes, carId: 'a1', categoria: 'seguro', fecha: mes + '-01', costo: 30000, generadoAuto: true });
    expect(R([cuota(11, '2026-11'), cuota(12, '2026-12', { estado: 'pendiente' })], { gastos: [est('2026-11'), est('2026-12')] }).gastos).toBe(80000);
  });
  it('con un recibo cargado de ese mes no se suma dos veces, y avisa', () => {
    const r = R([cuota(11, '2026-11')], { gastos: [{ id: 'g', carId: 'a1', categoria: 'seguro', fecha: '2026-11-06', costo: 52000 }] });
    expect(r.gastos).toBe(52000); expect(r.revisar.some(x => x.tipo === 'seguro' && /Cuota 11/.test(x.texto))).toBe(true);
  });
  it('la entera y su proporcional son un solo débito', () => {
    expect(R([cuota(9, '2026-09', { cobrar: false }), cuota('9-prop', '2026-09', { valor: 20000, ...devuelta('2026-10-08', 20000) })])).toMatchObject({ gastos: 50000, recuperos: 20000 });
    expect(R([cuota('9-prop', '2026-09', { valor: 20000 })]).gastos).toBe(20000);
  });
  it('devuelta antes de que la debiten: no suma y avisa', () => {
    const r = R([cuota(12, '2026-12', { estado: 'pendiente', ...devuelta('2026-12-10', 50000) })]);
    expect(r).toMatchObject({ gastos: 0, recuperos: 0 }); expect(r.revisar.some(x => /sin debitarla/.test(x.texto))).toBe(true);
  });
  it('ya debitada con vencimiento futuro: cuenta hoy', () => expect(R([cuota(13, '2027-01')]).movimientos[0].fecha).toBe(HOY));
});

describe('ficha', () => {
  it('muestra los totales y las cuotas en Seguro, y lo pendiente aparte en Contrato', () => {
    cargar(conSeguro()); carForm('a1');
    const t = pestania('seguro');
    ['Lo pagaLaureano', 'Primera cuota del choferCuota 10 · 10/2026', 'Total que tiene que devolver$ 160.000', 'Devuelto$ 50.000', 'Pendiente$ 110.000', 'devuelta el 08/10/2026', 'Inicio de la financiación01/10/2026'].forEach(x => expect(t).toContain(x));
    expect(pestania('contrato')).toContain('Además debe del seguro$ 110.000');
  });
  it('los demás roles la ven sin botones y no pueden guardar', async () => {
    for (const r of ['supervisor', 'empleado', 'lectura']) {
      rol(r); cargar(conSeguro()); carForm('a1');
      expect(pestania('seguro')).toContain('Pendiente$ 110.000');
      expect(document.querySelector('#modal [onclick^="seguroFinanciadoForm"], #modal [onclick^="cuotaSeguroForm"]')).toBeNull();
      closeModal(true); seguroFinanciadoForm('a1'); cuotaSeguroForm('a1', '11');
      expect(el('modal').innerHTML).toBe('');
      await guardarCuotaSeguro('a1', '11'); expect(base.pedidos().some(p => p.op !== 'select' && p.tabla === 'cars')).toBe(false);
    }
  });
  it('en modo consulta tampoco se edita', () => { cargar(conSeguro()); activarModoConsulta(1); cuotaSeguroForm('a1', '11'); expect(el('modal').innerHTML).toBe(''); });
  it('no aparece en un alquilado, y en un financiado viejo solo ofrece cargarlo', () => {
    cargar(auto({ tipo: 'alquiler' })); carForm('a1'); expect(document.querySelector('[data-seguro-financiado]')).toBeNull();
    cargar(auto()); carForm('a1'); expect(pestania('seguro')).toContain('Todavía no se cargó quién paga el seguro'); expect(S.cars[0]).not.toHaveProperty('seguroFinanciado');
  });
  it('avisa si además está elegido "se lo cobro al chofer"', () => {
    cargar(conSeguro(CUOTAS, {}, { seguroPaga: 'recupera' })); carForm('a1'); expect(pestania('seguro')).toContain('Para no cobrarlo dos veces');
  });
  it('se carga quién paga, una cuota y su devolución', async () => {
    cargar(auto()); seguroFinanciadoForm('a1');
    expect(el('sf_inicio').value).toBe('2026-10-01');
    el('sf_paga').value = 'laureano'; el('sf_medio').value = 'VISA 1234'; el('sf_anulaciones').value = '05/12/2026, 01/11/2026'; await guardarSeguroFinanciado('a1');
    expect(enBase().seguroFinanciado).toMatchObject({ paga: 'laureano', cobrar: true, inicio: '2026-10-01', medioPago: 'VISA 1234', anulaciones: ['2026-11-01', '2026-12-05'] });
    cuotaSeguroForm('a1'); el('sc_nro').value = '011'; el('sc_mes').value = '11/2026'; el('sc_vencimiento').value = '2026-11-05'; el('sc_valor').value = '50.000'; el('sc_estado').value = 'pagada'; el('sc_devolucion').value = 'pendiente';
    await guardarCuotaSeguro('a1', '');
    expect(enBase().seguroCuotas).toMatchObject([{ nro: '11', mes: '2026-11', valor: 50000, choferId: 'ana', aCargo: true, cargadoPor: 'admin@ejemplo.com' }]);
    cuotaSeguroForm('a1', '11'); el('sc_estado').value = 'pagada'; el('sc_devolucion').value = 'devuelto'; onDevolucionSeguro();
    expect([el('sc_devFecha').value, el('sc_devMonto').value]).toEqual([HOY, '50000']);
    el('sc_devMonto').value = '48000'; await guardarCuotaSeguro('a1', '11');
    expect(enBase().seguroCuotas).toHaveLength(1); expect(resumenSeguro(enBase())).toMatchObject({ devuelto: 48000, pendiente: 0 });
  });
  it('no deja repetir una cuota, y una anterior al inicio queda sin cobrar', async () => {
    cargar(conSeguro());
    const nueva = (nro, mes) => { cuotaSeguroForm('a1'); el('sc_nro').value = nro; el('sc_mes').value = mes; el('sc_valor').value = '100'; el('sc_estado').value = 'pagada'; el('sc_devolucion').value = 'pendiente'; };
    nueva('11', '01/2027'); await guardarCuotaSeguro('a1', ''); expect(toastTxt()).toContain('ya tiene la cuota 11'); expect(enBase().seguroCuotas).toHaveLength(5);
    nueva('8', '08/2026'); await guardarCuotaSeguro('a1', ''); expect(enBase().seguroCuotas.find(q => q.nro === '8').cobrar).toBe(false);
  });
  it('nunca guarda el número completo de una tarjeta', async () => {
    expect(errorDeSeguro({ ...CFG, medioPago: 'VISA 4111 1111 1111 1111' })).toContain('últimos 4');
    expect(tieneTarjeta('pagó con 4111-1111-1111-1111')).toBe(true); expect(tieneTarjeta('Op. 123456789012')).toBe(false);
    cargar(auto()); seguroFinanciadoForm('a1'); el('sf_paga').value = 'laureano'; el('sf_medio').value = '4111111111111111'; await guardarSeguroFinanciado('a1');
    expect(enBase()).not.toHaveProperty('seguroFinanciado');
  });
  it('sin conexión queda en la cola', async () => {
    cargar(conSeguro()); vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    seguroFinanciadoForm('a1'); el('sf_paga').value = 'chofer'; await guardarSeguroFinanciado('a1');
    expect(getQueue()).toHaveLength(1); expect(S.cars[0].seguroFinanciado.paga).toBe('chofer');
  });
  it('el historial lo muestra legible', () => {
    expect(valorLegible('seguroFinanciado', CFG)).toBe('lo paga Laureano · se le cobra al chofer · desde el 01/10/2026 · titular Titular Prueba · VISA 1234');
    expect(limpio(valorLegible('seguroCuotas', [cuota(10, '2026-10')]))).toContain('cuota 10 de $ 50.000');
  });
});

describe('importación', () => {
  const FILA_AUTO = { patente: 'aa 111 aa', aseguradora: 'Aseguradora Ejemplo', poliza: '100200', medio_pago: 'VISA 1234', quien_paga: 'Laureano', cobrar_al_chofer: true, inicio_financiacion: '2026-10-01', anulaciones: ['2026-12-05'] };
  const FILAS = [
    { patente: 'AA111AA', cuota_nro: 9, mes: '2026-09', vencimiento: '2026-09-05', valor: 50000, estado: 'pagada' },
    { patente: 'AA111AA', cuota_nro: '10', mes: '2026-10', vencimiento: '2026-10-05', valor: 50000.5, estado: 'cobrada', cobrar: true, devolucion: 'devuelto', devuelto_fecha: '2026-10-08', devuelto_medio: 'transferencia', devuelto_monto: 50000, comprobante: 'A-1' },
    { patente: 'AA111AA', cuota_nro: '11', mes: '2026-11', vencimiento: '2026-11-05', valor: 50000, estado: 'pagada', cobrar: true, devolucion: 'pendiente' },
  ];
  const plan = (autos, cuotas, cars = S.cars) => planSeguros(leerSeguros(JSON.stringify({ autos, cuotas })), { cars, hoy: HOY, quien: 'x' });
  const estados = p => p.filas.map(f => f.estado);
  const pegar = async (autos, cuotas) => { importarSegurosForm(); el('is_texto').value = JSON.stringify({ autos, cuotas }); await previsualizarSeguros(); };

  it('muestra la vista previa sin guardar, guarda al confirmar y la segunda vez no cambia nada', async () => {
    cargar(auto()); await pegar([FILA_AUTO], FILAS);
    expect(limpio(el('is_prev').textContent)).toContain('todavía no se guardó nada'); expect(enBase()).not.toHaveProperty('seguroCuotas');
    await confirmarImportacionSeguros();
    expect(enBase()).toMatchObject({ aseguradora: 'Aseguradora Ejemplo', polizaNumero: '100200', choferId: 'ana', monto: 70, seguroFinanciado: { paga: 'laureano', anulaciones: ['2026-12-05'] } });
    expect(enBase().seguroCuotas.map(q => [q.nro, q.cobrar, q.valor])).toEqual([['9', false, 50000], ['10', true, 50000.5], ['11', true, 50000]]);
    expect(resumenSeguro(enBase()).pendiente).toBe(50000);
    const antes = JSON.stringify(enBase());
    await pegar([FILA_AUTO], FILAS);
    expect(el('is_prev').textContent).toContain('No hay nada para guardar'); expect(el('is_cargar')).toBeNull();
    await confirmarImportacionSeguros(); expect(JSON.stringify(enBase())).toBe(antes);
  });
  it('idempotente por patente y cuota: "06" y 6 son la misma, y un dato distinto la actualiza sin duplicar', () => {
    expect(['06', 6, '6 PROP', '6-proporcional', '2027-1'].map(normCuota)).toEqual(['6', '6', '6-prop', '6-prop', '2027-1']);
    cargar(conSeguro());
    const p = plan([], [{ patente: 'AA-111-AA', cuota_nro: '011', valor: 55000 }]);
    expect(estados(p)).toEqual(['cambia']); expect(limpio(p.filas[0].texto)).toBe('valor: $ 50.000 → $ 55.000');
    expect(p.autos[0].seguroCuotas).toHaveLength(5); expect(p.autos[0].seguroCuotas.find(q => q.nro === '11')).toMatchObject({ valor: 55000, vencimiento: '2026-11-05' });
  });
  it('una devolución ya anotada no vuelve a pendiente', () => {
    cargar(conSeguro()); const p = plan([], [{ patente: 'AA111AA', cuota_nro: '10', devolucion: 'pendiente' }]);
    expect(p.filas[0]).toMatchObject({ estado: 'igual' }); expect(p.filas[0].avisos[0]).toContain('ya figura devuelta'); expect(resumenSeguro(S.cars[0]).devuelto).toBe(50000);
  });
  it('la misma cuota de otro mes se rechaza en vez de pisar la anterior', () => {
    cargar(conSeguro()); const p = plan([], [{ patente: 'AA111AA', cuota_nro: '9', mes: '2027-09', valor: 1 }]);
    expect(p.filas[0].texto).toContain('2027-9'); expect(p.autos).toEqual([]);
  });
  it('una cuota anterior al inicio no se cobra aunque el archivo diga que sí', () => {
    cargar(auto()); const p = plan([FILA_AUTO], [{ ...FILAS[0], cobrar: true }]);
    expect(p.autos[0].seguroCuotas[0].cobrar).toBe(false); expect(p.filas[1].avisos[0]).toContain('anterior al inicio');
  });
  it('lo que está mal no se carga y dice por qué', () => {
    cargar([auto(), auto({ id: 'a2', patente: 'BB222BB', tipo: 'alquiler', choferId: 'beto' }), auto({ id: 'a3', patente: 'CC333CC', choferId: '' })]);
    const p = plan([{ ...FILA_AUTO, medio_pago: '4111 1111 1111 1111' }, { patente: 'BB222BB', quien_paga: 'Laureano' }, { patente: 'ZZ999ZZ', quien_paga: 'Laureano' }],
      [FILAS[1], { patente: 'CC333CC', cuota_nro: 1, mes: '2026-10', valor: 10 }]);
    expect(estados(p)).toEqual(['error', 'error', 'error', 'error', 'error']); expect(p.autos).toEqual([]);
    ['últimos 4', 'no está como financiado', 'no hay ningún auto', 'tiene un error', 'quién paga'].forEach((t, i) => expect(p.filas[i].texto).toContain(t));
    expect(JSON.stringify(p)).not.toContain('4111');
  });
  it('rechaza una devolución sin fecha y toma una sola vez los renglones repetidos', () => {
    cargar(conSeguro([]));
    const p = plan([], [{ ...FILAS[2], devolucion: 'devuelto' }, FILAS[1], FILAS[1], { ...FILAS[1], valor: 1 }]);
    expect(estados(p)).toEqual(['error', 'nuevo', 'igual', 'error']); expect(p.autos[0].seguroCuotas).toHaveLength(1);
  });
  it('lee los CSV, con punto y coma, importes y fechas argentinos', () => {
    cargar(auto());
    const a = leerSeguros('patente;quien_paga;inicio_financiacion;anulaciones\nAA111AA;Laureano;01/10/2026;25/11/2026|26/11/2026'), q = leerSeguros('patente;cuota_nro;mes;vencimiento;valor;estado\nAA111AA;10;2026-10;15/10/2026;45.300,50;Pagada');
    const p = planSeguros({ autos: a.autos, cuotas: q.cuotas }, { cars: S.cars, hoy: HOY });
    expect(p.autos[0]).toMatchObject({ seguroFinanciado: { inicio: '2026-10-01', anulaciones: ['2026-11-25', '2026-11-26'] }, seguroCuotas: [{ vencimiento: '2026-10-15', valor: 45300.5, estado: 'pagada' }] });
    expect(leerSeguros('una;cosa\n1;2').error).toBeTruthy(); expect(leerSeguros('{mal').error).toBeTruthy();
  });
  it('el ejemplo de docs/FORMATO-SEGUROS.md se importa tal cual', () => {
    const doc = readFileSync('docs/FORMATO-SEGUROS.md', 'utf8'), D = leerSeguros(/```json\n([\s\S]*?)```/.exec(doc)[1]);
    cargar([auto(), auto({ id: 'a2', patente: 'BB222BB', choferId: 'beto' })]);
    const p = planSeguros(D, { cars: S.cars, hoy: HOY });
    expect(D.avisos).toEqual([]); expect(estados(p)).toEqual(['nuevo', 'nuevo', 'nuevo', 'nuevo', 'nuevo']); expect(p.filas.flatMap(f => f.avisos)).toEqual([]);
    expect(resumenSeguro(p.autos.find(c => c.id === 'a1'))).toMatchObject({ total: 102000, devuelto: 62000, pendiente: 40000 });
  });
  it('si los datos cambiaron desde la vista previa, la vuelve a mostrar en vez de guardar', async () => {
    cargar(conSeguro()); await pegar([], [{ patente: 'AA111AA', cuota_nro: '11', valor: 55000 }]);
    S.cars[0].seguroCuotas[2].valor = 53000; tocarDatos(); await confirmarImportacionSeguros();
    expect(el('is_prev').textContent).toContain('Los datos cambiaron'); expect(enBase().seguroCuotas[2].valor).toBe(50000);
  });
  it('si el servidor falla, lo dice y no lo da por guardado', async () => {
    cargar(auto()); await pegar([FILA_AUTO], FILAS); base.fallar('cars', 'sin permiso'); await confirmarImportacionSeguros();
    expect(el('is_prev').textContent).toContain('sin permiso'); expect(S.cars[0]).not.toHaveProperty('seguroCuotas');
  });
  it('solo la abre un administrador', () => { rol('supervisor'); cargar(auto()); importarSegurosForm(); expect(el('modal').innerHTML).toBe(''); });
});
