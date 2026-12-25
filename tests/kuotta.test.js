// Totales de Kuotta de un auto financiado: se cargan a mano, se muestran con su fecha y no se suman a nada. Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { setQueue } from '../src/offline.js';
import { releerSerieDolar } from '../src/dolar.js';
import { calc, cobrosDelMes, driverDebt, rentabilidadAuto, resultadoPorMes } from '../src/calc.js';
import { activarModoConsulta } from '../src/consulta.js';
import { combinar } from '../src/conflictos.js';
import { listAutos } from '../src/views/autos.js';
import { viewCobros } from '../src/views/cobros.js';
import { reportesCompleto as viewReportes } from './helpers/reportes.js';
import { carForm, editarFichaAuto, saveCar } from '../src/forms/car.js';
import { rankingFinanciacionesView } from '../src/forms/financiados-ui.js';
import { valorLegible } from '../src/forms/historial-cambios-ui.js';
import { saveTraspaso, traspasoForm } from '../src/forms/traspaso.js';
import { INCOMPLETO } from '../supabase/functions/_shared/rentabilidad.js';
import { resultadoConKuotta, totalesKuotta } from '../supabase/functions/_shared/kuotta.js';
import { leerSerie } from '../supabase/functions/_shared/dolar.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';
// Estas pruebas miran la vista en dólares; la de pesos (la de entrada) está en tests/moneda-vista.test.js.
vi.mock('../src/moneda-vista.js', async orig => ({ ...(await orig()), monedaVista: () => 'USD', verEnDolares: () => true }));

const HOY = '2026-12-22';
const SERIE = [['2025-12-22', 1000], ['2026-11-10', 1250], ['2026-12-10', 1300], ['2026-12-21', 1400]].map(([fecha, venta]) => ({ casa: 'blue', moneda: 'USD', fecha, compra: venta - 20, venta }));
const COLS = ['cars', 'drivers', 'payments', 'gastos', 'mantenimientos', 'repuestos', 'siniestros', 'multas', 'depositos'];
const KUOTTA = { cobrado: 2000, falta: 5000, moneda: 'USD', fecha: '2026-12-10', choferId: 'ana' };
const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'financiado', choferId: 'ana', inicio: '2026-01-05', monto: 70, cuotas: 100, total: 7000, costoCompra: 6000, costoCompraMoneda: 'USD', fechaCompra: '2025-12-22', ...o });
const alquilado = { id: 'a2', patente: 'BB222BB', tipo: 'alquiler', choferId: 'beto', inicio: '2026-11-02', monto: 300000, costoCompra: 10000000, costoCompraMoneda: 'ARS', fechaCompra: '2025-12-22' };
const PAGOS = [
  { id: 'p1', carId: 'a1', choferId: 'ana', fecha: '2026-11-10', tipo: 'cuota', monto: 70 },
  { id: 'p2', carId: 'a2', choferId: 'beto', fecha: '2026-12-10', tipo: 'alquiler', metodo: 'efectivo', monto: 300000 },
];
const GASTOS = [
  { id: 'g1', carId: 'a1', categoria: 'repuestos', fecha: '2026-11-10', costo: 125000 },
  { id: 'g2', carId: 'a1', categoria: 'repuestos', fecha: '2026-12-21', costo: 140000 }, // después de la fecha del dato
];
const copia = x => JSON.parse(JSON.stringify(x));
const limpio = s => s.replace(/\u00a0/g, ' ');
const el = id => document.getElementById(id);
const pestania = t => limpio(document.querySelector('#modal .tabpanel[data-tab="' + t + '"]').textContent);
const enBase = () => base.filas('cars').find(x => x.id === 'a1');
const toastTxt = () => document.body.textContent;
let base;
function cargar(o, extra = {}) {
  const D = { ...Object.fromEntries(COLS.map(k => [k, []])), cars: [auto(o), alquilado], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Prueba' }], payments: PAGOS, gastos: GASTOS, ...extra };
  Object.assign(S, copia(D)); tocarDatos(); base = usarBaseFalsa(copia(D));
  return D;
}
// happy-dom no respeta lo que viene elegido en las listas; un navegador, sí.
function abrir(o, extra) {
  cargar(o, extra); carForm('a1'); editarFichaAuto();
  const k = totalesKuotta(S.cars[0]); el('c_kuottaMoneda').value = k ? k.moneda : '';
}
function escribir({ cobrado, falta, moneda, fecha }) {
  if (cobrado != null) el('c_kuottaCobrado').value = cobrado;
  if (falta != null) el('c_kuottaFalta').value = falta;
  if (moneda != null) el('c_kuottaMoneda').value = moneda;
  if (fecha != null) el('c_kuottaFecha').value = fecha;
}
async function guardar(chofer) {
  el('c_tipo').value = S.cars[0].tipo; el('c_chofer').value = chofer || S.cars[0].choferId;
  const btn = document.querySelector('#modal .stickysave .btn');
  await saveCar(btn, 'a1');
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

describe('guardar', () => {
  it('guarda los totales con su moneda, su fecha y el comprador, y vuelve a mostrarlos en los campos', async () => {
    abrir(); escribir({ cobrado: '2.000', falta: '5000', moneda: 'USD', fecha: '2026-12-10' }); await guardar();
    expect(enBase().kuotta).toEqual(KUOTTA);
    carForm('a1');
    expect([el('c_kuottaCobrado').value, el('c_kuottaFalta').value, el('c_kuottaFecha').value]).toEqual(['2000', '5000', '2026-12-10']);
    expect(el('c_kuottaMoneda').innerHTML).toMatch(/value="USD" selected/);
  });
  it('un financiado viejo que se guarda sin tocarlos no gana el campo', async () => {
    abrir(); el('c_notas').value = 'una nota'; await guardar();
    expect(enBase().notas).toBe('una nota'); expect(enBase()).not.toHaveProperty('kuotta');
  });
  it.each([
    ['la moneda', { cobrado: '2000', fecha: '2026-12-10' }, 'pesos o en dólares'],
    ['la fecha', { cobrado: '2000', moneda: 'USD' }, 'poné la fecha del dato'],
    ['una fecha que no sea futura', { cobrado: '2000', moneda: 'USD', fecha: '2027-01-01' }, 'no puede ser futura'],
    ['un importe válido', { cobrado: '-5', moneda: 'USD', fecha: '2026-12-10' }, 'revisá los importes'],
    ['algún importe', { moneda: 'USD', fecha: '2026-12-10' }, 'poné cuánto se cobró'],
  ])('pide %s y no guarda', async (_, campos, aviso) => {
    abrir(); escribir(campos); await guardar();
    expect(toastTxt()).toContain(aviso); expect(enBase()).not.toHaveProperty('kuotta');
  });
  it('cero es un dato, y uno de los dos importes puede faltar', async () => {
    abrir(); escribir({ falta: '0', moneda: 'USD', fecha: '2026-12-10' }); await guardar();
    expect(enBase().kuotta).toMatchObject({ cobrado: null, falta: 0 });
    carForm('a1'); expect(el('c_kuottaFalta').value).toBe('0'); expect(pestania('contrato')).toContain('Falta cobrar en Kuotta (al 10/12/2026)');
  });
  it('vaciar los dos importes los saca', async () => {
    abrir({ kuotta: KUOTTA }); escribir({ cobrado: '', falta: '' }); await guardar();
    expect(enBase().kuotta).toBeNull(); expect(totalesKuotta(S.cars[0])).toBeNull();
  });
  it('con solo lectura o en modo consulta no se guarda', async () => {
    S.profilesEnabled = true; S.profile = { id: 'u', rol: 'lectura', activo: true };
    abrir(); escribir({ cobrado: '2000', moneda: 'USD', fecha: '2026-12-10' }); await guardar();
    expect(enBase()).not.toHaveProperty('kuotta');
    S.profilesEnabled = false; S.profile = null; activarModoConsulta(1);
    abrir(); escribir({ cobrado: '2000', moneda: 'USD', fecha: '2026-12-10' }); await guardar();
    expect(enBase()).not.toHaveProperty('kuotta');
  });
  it('si otra persona cambió otra cosa a la vez, se conservan los dos cambios', () => {
    const antes = auto(), suyo = auto({ notas: 'de otro' }), mio = auto({ kuotta: KUOTTA });
    expect(combinar(suyo, mio, antes)).toMatchObject({ notas: 'de otro', kuotta: KUOTTA });
  });
});

describe('de quién son', () => {
  it('al cambiar de comprador, los del anterior no pasan al nuevo', async () => {
    abrir({ kuotta: KUOTTA }); await guardar('beto'); await guardar('beto'); // por si pide confirmar
    expect(enBase().choferId).toBe('beto'); expect(enBase().kuotta).toEqual(KUOTTA);
    expect(totalesKuotta(S.cars[0])).toBeNull();
    carForm('a1'); expect(el('c_kuottaCobrado').value).toBe(''); expect(document.querySelector('#modal [data-kuotta]')).toBeNull();
  });
  it('en un traspaso sigue el mismo contrato: los totales pasan', async () => {
    cargar({ kuotta: KUOTTA }); traspasoForm('a1'); el('tr_entrante').value = 'beto'; await saveTraspaso('a1');
    expect(enBase()).toMatchObject({ choferId: 'beto', kuotta: { ...KUOTTA, choferId: 'beto' } });
  });
  it('un auto que ya no es financiado no los muestra', () => {
    expect(totalesKuotta(auto({ tipo: 'alquiler', kuotta: KUOTTA }))).toBeNull();
  });
});

describe('mostrar', () => {
  const TOTALES = 'US$ 2.000 $ 2.600.000';
  it('en la ficha y en Plata, en las dos monedas, con la fecha y la aclaración', () => {
    abrir({ kuotta: KUOTTA });
    ['contrato', 'plata'].forEach(t => {
      expect(pestania(t)).toContain('Cobrado en Kuotta (hasta el 10/12/2026)' + TOTALES);
      expect(pestania(t)).toContain('Falta cobrar en Kuotta (al 10/12/2026)US$ 5.000 $ 6.500.000');
      expect(pestania(t)).toContain('Dato del 10/12/2026, cargado a mano desde Kuotta');
    });
  });
  it('en la lista de Autos y en Rendimiento de las financiaciones', () => {
    cargar({ kuotta: KUOTTA });
    const renglon = 'Kuotta al 10/12/2026: cobrado US$ 2.000 ($ 2.600.000) · falta cobrar US$ 5.000 ($ 6.500.000) (cargado a mano desde Kuotta)';
    expect(limpio(listAutos()).split(renglon)).toHaveLength(2);
    rankingFinanciacionesView(); expect(limpio(el('modal').textContent)).toContain(renglon);
  });
  it('sin cotización de ese día muestra solo la moneda cargada', () => {
    localStorage.clear(); releerSerieDolar(); abrir({ kuotta: KUOTTA });
    expect(pestania('contrato')).toContain('(hasta el 10/12/2026)US$ 2.000Falta'); expect(pestania('plata')).not.toMatch(/undefined|NaN|null/);
  });
  it('un financiado sin esos datos se ve como hoy', () => {
    abrir(); const lista = listAutos();
    expect(document.querySelector('#modal [data-kuotta]')).toBeNull();
    expect(pestania('plata')).toContain('Resultado' + INCOMPLETO); expect(pestania('plata')).toContain('faltan los totales de Kuotta');
    expect(pestania('plata')).not.toContain('Resultado contando Kuotta'); expect(lista).not.toContain('Kuotta');
    rankingFinanciacionesView(); expect(document.querySelector('#modal [data-kuotta]')).toBeNull();
  });
  it('el historial de cambios los muestra legibles', () => {
    expect(limpio(valorLegible('kuotta', KUOTTA))).toBe('cobrado US$ 2.000 · falta cobrar US$ 5.000 · al 10/12/2026'); expect(valorLegible('kuotta', null)).toBe('—');
  });
  it('el bot los muestra en la lista de financiados y en la ficha, y sin datos responde como hoy', async () => {
    const renglon = 'Kuotta al 10/12/2026: cobrado US$ 2.000 ($ 2.600.000) · falta cobrar US$ 5.000 ($ 6.500.000)';
    const con = cargarFuncion('whatsapp-webhook', copia(cargar({ kuotta: KUOTTA })), { dolar: () => copia(SERIE) });
    for (const texto of ['financiados', 'AA111AA', 'rentabilidad AA111AA']) expect(limpio(await whatsapp(con, { texto }))).toContain(renglon);
    const sin = cargarFuncion('whatsapp-webhook', copia(cargar()), { dolar: () => copia(SERIE) });
    for (const texto of ['financiados', 'AA111AA']) expect(await whatsapp(sin, { texto })).not.toContain('Kuotta');
    expect(sin.pedidosDolar).toHaveLength(0);
  });
});

describe('no se suman a nada', () => {
  it('los cobros, la deuda, la rentabilidad, el mes y los reportes dan lo mismo con y sin los totales', () => {
    const foto = o => {
      cargar(o);
      const { revisar: _r, ...r1 } = rentabilidadAuto(S.cars[0]);
      const { paid, debt, due, saldo } = calc(S.cars[0]);
      return JSON.stringify({ r1, r2: rentabilidadAuto(S.cars[1]), paid, debt, due, saldo, deuda: driverDebt('ana'), cobros: cobrosDelMes('2026-12'), meses: [...Object.entries(resultadoPorMes())].map(([k, v]) => [k, v instanceof Map ? [...v] : v]), vistaCobros: viewCobros(), reportes: viewReportes() });
    };
    const sin = foto();
    // Lo único distinto es el texto de "Datos para revisar", que deja de decir que faltan los totales.
    const con = foto({ kuotta: KUOTTA }), aviso = 'Es o fue financiado: lo cobrado en Kuotta va aparte y no está sumado en este resultado';
    expect(con).toContain(aviso);
    expect(con.replaceAll(aviso, 'Es o fue financiado: faltan los totales de Kuotta')).toBe(sin); expect(sin).toContain('BB222BB');
    expect(S.payments).toHaveLength(2);
  });
});

describe('el resultado aparte, contando Kuotta', () => {
  it('hasta la fecha del dato, sin sumar las cuotas cargadas en LD, y sin cambiar el neto', () => {
    abrir({ kuotta: KUOTTA });
    const r = rentabilidadAuto(S.cars[0]), cotizar = f => ({ valor: { '2026-12-10': 1300 }[f] });
    const R = resultadoConKuotta(S.cars[0], r, cotizar);
    expect(R).toMatchObject({ fecha: '2026-12-10', motivo: '', sinSumar: 1, neto: { usd: 1900, ars: 2475000 }, gastos: { usd: 100, ars: 125000 } });
    expect(r.neto).toBeNull(); expect(r.enUSD.neto).toBeNull(); expect(r.incompleto).toBe(INCOMPLETO);
    const t = pestania('plata');
    expect(t).toContain('Resultado' + INCOMPLETO); expect(t).toContain('Resultado hasta el 10/12/2026US$ 1.900 $ 2.475.000');
    expect(t).toContain('No se sumó 1 cobro de cuota o anticipo cargado en LD'); expect(t).toContain('no cambia el resultado de arriba');
  });
  it('si ya hubo otro contrato financiado, no inventa un resultado', () => {
    abrir({ kuotta: KUOTTA, historialChoferes: [{ id: 'h1', choferId: 'beto', desde: '2025-12-22', hasta: '2026-01-04', tipoContrato: 'financiado' }, { id: 'h2', choferId: 'ana', desde: '2026-01-05', hasta: null }] });
    expect(pestania('plata')).toContain('No se puede calcular el resultado con Kuotta: el auto ya tuvo otro contrato financiado');
  });
  it('solo con lo que falta cobrar no hay resultado', () => {
    abrir({ kuotta: { ...KUOTTA, cobrado: null } });
    expect(pestania('plata')).toContain('Falta cobrar en Kuotta'); expect(pestania('plata')).not.toContain('Resultado contando Kuotta');
  });
  it('quien no ve finanzas ve los totales en Contrato, pero no el resultado', () => {
    S.profilesEnabled = true; S.profile = { id: 'u', rol: 'empleado', activo: true };
    abrir({ kuotta: KUOTTA });
    expect(pestania('contrato')).toContain('Cobrado en Kuotta'); expect(el('modal').textContent).not.toContain('Resultado contando Kuotta');
  });
});
