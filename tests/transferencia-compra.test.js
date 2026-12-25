// Transferencia a nombre de LD al comprar el auto: se suma a lo invertido, en la app y en el bot. Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { setQueue } from '../src/offline.js';
import { releerSerieDolar } from '../src/dolar.js';
import { costoTotalAuto, rentabilidadAuto } from '../src/calc.js';
import { dosMonedas } from '../src/rentabilidad-ui.js';
import { money, moneyUSD } from '../src/utils.js';
import { precioMinimoVenta } from '../src/forms/compras.js';
import { carForm, editarFichaAuto, saveCar } from '../src/forms/car.js';
import { prepararRentabilidad } from '../supabase/functions/_shared/rentabilidad.js';
import { cotizador, leerSerie } from '../supabase/functions/_shared/dolar.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';
// Estas pruebas miran la vista en dólares; la de pesos (la de entrada) está en tests/moneda-vista.test.js.
vi.mock('../src/moneda-vista.js', async orig => ({ ...(await orig()), monedaVista: () => 'USD', verEnDolares: () => true }));

const HOY = '2026-12-22';
const copia = x => JSON.parse(JSON.stringify(x));
const SERIE = [['2025-12-22', 1000], ['2026-11-10', 1250], ['2026-12-21', 1400]].map(([fecha, venta]) => ({ casa: 'blue', moneda: 'USD', fecha, compra: venta - 20, venta }));
const COLS = ['cars', 'drivers', 'payments', 'gastos', 'mantenimientos', 'repuestos', 'siniestros', 'multas', 'depositos'];
// Un auto viejo: sin ninguno de los campos nuevos.
const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'disponible', choferId: '', costoCompra: 10000000, costoCompraMoneda: 'ARS', gastosPatentamiento: 500000, gastosPatentamientoMoneda: 'ARS', fechaCompra: '2025-12-22', ...o });
const datos = car => ({ ...Object.fromEntries(COLS.map(k => [k, []])), cars: [car], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }], payments: [{ id: 'p1', carId: 'a1', choferId: 'ana', fecha: '2026-11-10', tipo: 'alquiler', metodo: 'efectivo', monto: 1250000 }] });
const cuenta = (o, serie = SERIE) => { const D = { ...datos(auto(o)), hoy: HOY, cotizar: cotizador(leerSerie(serie), 'venta') }; return prepararRentabilidad(D).auto(D.cars[0]); };

describe('la cuenta', () => {
  it('un auto viejo da lo mismo que antes', () => {
    const r = cuenta();
    expect(r).toMatchObject({ compra: 10000000, patentamiento: 500000, transferencia: 0, invertido: 10500000, neto: 1250000, falta: 9250000, roi: 11.9, monedaSinConfirmar: false, revisar: [] });
    expect(r.enUSD).toMatchObject({ compra: 10000, patentamiento: 500, transferencia: 0, invertido: 10500, neto: 1000, falta: 9500, roi: 9.5, sinCotizacion: 0, incompleto: '' });
  });
  it('un auto viejo en dólares y sin cotización sigue teniendo resultado en dólares', () => {
    const r = cuenta({ costoCompra: 9000, costoCompraMoneda: 'USD', gastosPatentamiento: 0, fechaCompra: '2024-05-05' });
    expect(r.invertido).toBeNull(); expect(r.enUSD).toMatchObject({ invertido: 9000, sinCotizacion: 0 });
  });
  it('suma la transferencia en la misma moneda', () => {
    const r = cuenta({ costoTransferencia: 300000, costoTransferenciaMoneda: 'ARS' });
    expect(r).toMatchObject({ transferencia: 300000, invertido: 10800000, falta: 9550000, revisar: [] });
    expect(r.enUSD).toMatchObject({ transferencia: 300, invertido: 10800, falta: 9800 });
  });
  it('suma la transferencia en otra moneda, con el dólar de la fecha de compra', () => {
    const r = cuenta({ costoTransferencia: 400, costoTransferenciaMoneda: 'USD' });
    expect(r).toMatchObject({ transferencia: 400000, invertido: 10900000 }); expect(r.enUSD).toMatchObject({ transferencia: 400, invertido: 10900 });
  });
  it('en otra moneda y sin cotización no inventa: queda incompleto', () => {
    const r = cuenta({ costoCompra: 9000, costoCompraMoneda: 'USD', gastosPatentamiento: 0, costoTransferencia: 300000, costoTransferenciaMoneda: 'ARS' }, []);
    expect(r.enUSD.transferencia).toBeNull(); expect(r.enUSD.invertido).toBeNull(); expect(r.invertido).toBeNull();
  });
  it('"ya vino transferido" no suma nada, aunque haya quedado un monto', () => {
    expect(cuenta({ yaTransferido: true })).toEqual(cuenta());
    expect(cuenta({ yaTransferido: true, costoTransferencia: 300000 })).toEqual(cuenta());
  });
  it('sin moneda: se toma en pesos y queda para revisar', () => {
    const r = cuenta({ costoTransferencia: 300000 });
    expect(r).toMatchObject({ invertido: 10800000, monedaSinConfirmar: true });
    expect(r.revisar).toHaveLength(1); expect(r.revisar[0].tipo).toBe('moneda-compra');
    expect(r.revisar[0].texto).toContain('Confirmá la moneda (transferencia)');
  });
  it('el título transferido al chofer no cambia la cuenta', () => {
    expect(cuenta({ tituloTransferido: true, tituloTransferidoFecha: '2026-12-01' })).toEqual(cuenta());
  });
});

describe('en la app y en el bot', () => {
  let base;
  const limpio = s => s.replace(/\u00a0/g, ' ');
  const el = id => document.getElementById(id);
  const plata = () => limpio(document.querySelector('#modal .tabpanel[data-tab="plata"]').textContent);
  const enBase = () => { const r = base.filas('cars').find(x => x.id === 'a1'); return r.data || r; };
  // happy-dom no respeta lo que viene elegido en las listas; un navegador, sí.
  const guardar = () => { el('c_tipo').value = S.cars[0].tipo; if (S.cars[0].choferId) el('c_chofer').value = S.cars[0].choferId; return saveCar(document.querySelector('#modal .stickysave .btn'), 'a1'); };
  function abrir(o, extra = {}) {
    const D = { ...datos(auto(o)), ...extra };
    Object.assign(S, copia(D)); tocarDatos(); base = usarBaseFalsa(copia(D)); carForm('a1'); editarFichaAuto();
  }
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(HOY + 'T15:00:00Z') });
    vi.spyOn(history, 'back').mockImplementation(() => {}); vi.spyOn(console, 'log').mockImplementation(() => {});
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
    localStorage.clear(); setQueue([]);
    localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: leerSerie(SERIE) })); releerSerieDolar();
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
    Object.assign(settings, { tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 0, mesesCerrados: [], papelera: [] });
    Object.assign(S, { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {} });
    window.render = () => {};
  });
  afterEach(() => { closeModal(true); vi.advanceTimersByTime(400); vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; localStorage.clear(); releerSerieDolar(); });

  it('guardar un auto viejo sin tocar la transferencia no le agrega los campos', async () => {
    abrir(); el('c_notas').value = 'una nota'; await guardar();
    expect(enBase().notas).toBe('una nota');
    ['costoTransferencia', 'costoTransferenciaMoneda', 'yaTransferido'].forEach(k => expect(enBase()).not.toHaveProperty(k));
  });
  it('pide la moneda y después guarda el costo', async () => {
    abrir(); el('c_costoTransferencia').value = '400'; await guardar();
    expect(enBase()).not.toHaveProperty('costoTransferencia'); expect(document.body.textContent).toContain('Elegí si la transferencia está en pesos o en dólares');
    el('c_costoTransferenciaMoneda').value = 'USD'; await guardar();
    expect(enBase()).toMatchObject({ costoTransferencia: 400, costoTransferenciaMoneda: 'USD', costoCompra: 10000000, tituloTransferido: false });
    expect(rentabilidadAuto(S.cars[0]).enUSD.invertido).toBe(10900);
  });
  it('"Ya vino transferido" se guarda, sin costo ni moneda, y se puede desmarcar', async () => {
    abrir({ costoTransferencia: 300000, costoTransferenciaMoneda: 'ARS' });
    el('c_yaTransferido').checked = true; await guardar();
    expect(enBase()).toMatchObject({ yaTransferido: true, costoTransferencia: 0, costoTransferenciaMoneda: '' });
    carForm('a1'); expect(el('c_yaTransferido').checked).toBe(true); expect(el('transferenciaBox').style.display).toBe('none');
    editarFichaAuto(); el('c_yaTransferido').checked = false; await guardar();
    expect(enBase().yaTransferido).toBe(false);
  });
  it('con el rol de solo lectura no se guarda', async () => {
    S.profilesEnabled = true; S.profile = { id: 'u', rol: 'lectura', activo: true };
    abrir(); el('c_yaTransferido').checked = true; await guardar();
    expect(enBase()).not.toHaveProperty('yaTransferido'); expect(S.cars[0]).not.toHaveProperty('yaTransferido');
  });
  it('la pestaña Plata la muestra en dólares con los pesos al lado', () => {
    abrir({ costoTransferencia: 400, costoTransferenciaMoneda: 'USD' });
    expect(plata()).toContain('Transferencia a nombre de LDcargado en dólares' + limpio(moneyUSD(400) + ' ' + money(400000)));
    expect(plata()).toContain('Total' + limpio(moneyUSD(10900) + ' ' + money(10900000)));
    abrir({ yaTransferido: true }); expect(plata()).toContain('Transferencia a nombre de LDya vino transferido');
    abrir(); expect(plata()).toContain('Transferencia a nombre de LDsin cargar');
    abrir({ costoTransferencia: 400 }); expect(plata()).toContain('Transferencia a nombre de LDConfirmá la moneda');
  });
  it('el costo total, el precio mínimo y el bot usan el mismo invertido', async () => {
    abrir({ costoTransferencia: 400, costoTransferenciaMoneda: 'USD' });
    const c = S.cars[0], r = rentabilidadAuto(c);
    expect(costoTotalAuto(c)).toMatchObject({ invertido: 10900000, invertidoUSD: 10900 });
    expect(precioMinimoVenta(c).enUSD.costo).toBe(10900);
    const f = cargarFuncion('whatsapp-webhook', copia(datos(c)), { dolar: () => copia(SERIE) });
    expect(limpio(await whatsapp(f, { texto: 'rentabilidad AA111AA' }))).toContain('Invertiste ' + limpio(dosMonedas(r.enUSD.invertido, r.invertido)));
  });
  it('la casilla "Título transferido al chofer" sigue igual y es independiente', async () => {
    const financiado = { tipo: 'financiado', choferId: 'ana', inicio: '2026-11-02', monto: 60, cuotas: 1, total: 60, registrarPagosEnApp: true };
    abrir(financiado, { payments: [{ id: 'q1', carId: 'a1', choferId: 'ana', fecha: '2026-11-10', tipo: 'cuota', monto: 60 }] });
    const casilla = el('c_tituloTransferido');
    expect(casilla.checked).toBe(false); expect(casilla.closest('label').textContent).toBe('Título transferido al chofer');
    casilla.checked = true; el('c_tituloTransferidoFecha').value = '2026-12-01'; await guardar();
    expect(enBase()).toMatchObject({ tituloTransferido: true, tituloTransferidoFecha: '2026-12-01' }); expect(enBase()).not.toHaveProperty('yaTransferido');
  });
});
