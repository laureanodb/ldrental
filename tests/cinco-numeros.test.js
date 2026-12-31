// Los cinco números clave de Inicio en una línea: cada cuenta, de dónde sale, y la elección de la vista por usuario. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb, ui } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { releerSerieDolar } from '../src/dolar.js';
import { deudaDeChoferes, resultadoPorMes } from '../src/calc.js';
import { cajaTotal, choferesAtrasados, choferesQueSeFueron, fechaBaja, gananciaPorAuto } from '../src/cinco-numeros.js';
import { elegirVistaInicio, vistaInicio } from '../src/inicio-vista.js';
import { verDetalleTotal } from '../src/forms/detalle-total.js';
import { cajaChicaLeida, cargarCajaChica } from '../src/forms/caja-chica.js';
import { patrimonio } from '../src/forms/patrimonio.js';
import { viewPanel } from '../src/views/panel.js';
import { leerSerie } from '../supabase/functions/_shared/dolar.js';

const HOY = '2026-12-22';
const SERIE = [['2026-12-18', 1300], ['2026-12-21', 1400]].map(([fecha, venta]) => ({ fecha, compra: venta - 20, venta }));
const auto = (id, patente, tipo, choferId, o) => ({ id, patente, tipo, choferId, ...(choferId ? { inicio: '2026-12-21', monto: 140000 } : {}), ...o });
const seFue = (id, fecha, o) => ({ id, nombre: 'Se fue ' + id, inactivo: true, liquidacion: { id: 'liq-' + id, fecha, estado: 'cerrada' }, ...o });
const DATOS = () => ({
  cars: [
    auto('a1', 'AA111AA', 'alquiler', 'ana'), auto('a2', 'BB222BB', 'alquiler', 'beto'), auto('a3', 'CC333CC', 'financiado', 'caro', { monto: 60, cuotas: 100 }),
    auto('a4', 'DD444DD', 'taller', ''), auto('a5', 'EE555EE', 'baja', ''), auto('a6', 'FF666FF', 'disponible', '', { vendido: true }),
  ],
  drivers: [
    { id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto <i>Prueba</i>' }, { id: 'caro', nombre: 'Caro Prueba' },
    { id: 'dani', nombre: 'Dani Sin Auto' }, { id: 'pros', nombre: 'Prospecto', prospecto: true, inactivo: true },
    seFue('x1', '2026-12-03'), seFue('x2', '2026-11-30'), { id: 'x3', nombre: 'Marcado <b>a mano</b>', inactivo: true },
  ],
  payments: [{ id: 'p1', carId: 'a1', choferId: 'ana', fecha: '2026-12-21', monto: 560000, tipo: 'alquiler', metodo: 'efectivo' }],
  gastos: [{ id: 'g1', carId: 'a1', categoria: 'repuestos', fecha: '2026-12-18', costo: 26000 }, { id: 'g2', carId: '', categoria: 'otro', fecha: '2026-12-21', costo: 14000 }],
  multas: [{ id: 'm1', carId: 'a2', choferId: 'beto', fecha: '2026-12-10', monto: 70000, estado: 'pendiente' }, { id: 'm2', carId: 'a4', choferId: 'dani', fecha: '2026-12-10', monto: 5000, estado: 'pendiente' }],
  depositos: [], mantenimientos: [], repuestos: [], siniestros: [],
});
const CAJA_CHICA = [
  { id: 'c1', persona: 'meca@ejemplo.com', tipo: 'entrega', monto: 50000, fecha: '2026-12-01' }, { id: 'c2', persona: 'meca@ejemplo.com', tipo: 'gasto', monto: 20000, fecha: '2026-12-02' },
  { id: 'c3', persona: '<i>Tito</i>', tipo: 'gasto', monto: 9000, fecha: '2026-12-02' }, // en contra: no resta
];
const NUMEROS = ['ocupacion', 'atrasados', 'promedio', 'bajas', 'caja'], DE_SIEMPRE = ['cobrado', 'gastos', 'resultado', 'atrasado', 'ocupacion', 'depositos'];
const limpio = s => s.replace(/\u00a0/g, ' ');
const app = () => document.getElementById('app'), modal = () => document.getElementById('modal');
const abierta = () => modal().classList.contains('open');
const pie = () => limpio(document.getElementById('detalle_total').textContent);
const rol = r => { S.profilesEnabled = true; S.profile = { id: 'u', rol: r, activo: true }; };
const poner = (o = {}) => { Object.assign(S, DATOS(), o); tocarDatos(); };
const pantalla = () => { app().innerHTML = viewPanel(); };
const claves = () => [...app().querySelectorAll('[data-numero]')].map(x => x.dataset.numero);
const tarjeta = k => app().querySelector('[data-numero="' + k + '"]');
const numero = k => limpio(tarjeta(k).querySelector('.n').textContent);
const filas = clave => [...modal().querySelectorAll('[data-grupo="' + clave + '"] [data-fila]')].map(f => limpio(f.textContent));
const enLinea = () => { elegirVistaInicio('cinco'); pantalla(); };
function tocar(k) {
  const b = tarjeta(k).querySelector('.ver-total'), event = { stopPropagation: vi.fn() }; expect(b, k).toBeTruthy();
  new Function('event', 'verDetalleTotal', b.getAttribute('onclick'))(event, verDetalleTotal);
  expect(abierta()).toBe(true);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(HOY + 'T15:00:00Z') });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: leerSerie(SERIE) })); releerSerieDolar();
  Object.assign(S, { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {}, user: { id: 'u', email: 'admin@ejemplo.com' } });
  Object.assign(settings, { tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 1000, featuresMostradas: [], featuresOcultas: [], panelKpis: [], permisosSecciones: {}, patrimonioCaja: 170000, cajaChica: CAJA_CHICA });
  Object.assign(ui, { tab: 'panel', masView: '', desdeMas: 0, showDesgloseCobrado: false });
  Object.assign(window, { closeModal, render: vi.fn() });
  rol('admin'); poner();
});
afterEach(() => {
  closeModal(true); vi.useRealTimers(); vi.restoreAllMocks(); setSb(null);
  S.user = null; S.profilesEnabled = false; S.profile = null;
  Object.assign(settings, { dolarManual: 0, featuresMostradas: [], permisosSecciones: {}, cajaChica: [] }); delete settings.patrimonioCaja;
  localStorage.clear(); releerSerieDolar();
});

describe('qué vista se ve', () => {
  it('sin elegir nada, los seis de siempre; el control marca cuál está', () => {
    pantalla(); expect(vistaInicio()).toBe('seis'); expect(claves()).toEqual(DE_SIEMPRE);
    expect([...app().querySelectorAll('.vista-inicio button')].map(b => b.textContent + ' ' + b.getAttribute('aria-pressed'))).toEqual(['Seis números true', 'En una línea false']);
  });
  it('al elegir la línea se ven los cinco, con lo de abajo igual, y se puede volver', () => {
    enLinea(); expect(window.render).toHaveBeenCalled(); expect(claves()).toEqual(NUMEROS); expect(app().querySelectorAll('.num-linea>.num-t')).toHaveLength(5);
    ['Esta semana', 'Para hacer hoy', 'Quién debe', '+ Registrar cobro'].forEach(x => expect(app().textContent, x).toContain(x));
    elegirVistaInicio('seis'); pantalla(); expect(claves()).toEqual(DE_SIEMPRE);
  });
  it('se recuerda para cada usuario, no para los demás', () => {
    elegirVistaInicio('cinco'); S.user = { id: 'v', email: 'otra@ejemplo.com' }; expect(vistaInicio()).toBe('seis');
    S.user = { id: 'u', email: 'Admin@ejemplo.com' }; expect(vistaInicio()).toBe('cinco');
  });
  it('un valor raro guardado, o sin almacenamiento: la de siempre', () => {
    localStorage.setItem('ld-inicio-vista:admin@ejemplo.com', 'xx'); expect(vistaInicio()).toBe('seis');
    vi.stubGlobal('localStorage', { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } });
    try { expect(vistaInicio()).toBe('seis'); expect(() => elegirVistaInicio('cinco')).not.toThrow(); } finally { vi.unstubAllGlobals(); }
  });
});

describe('los cinco números', () => {
  it('ocupación: la misma que la vista de siempre', () => {
    pantalla(); const antes = numero('ocupacion'); enLinea(); expect(numero('ocupacion')).toBe(antes); expect(antes).toBe('3 de 4');
    tocar('ocupacion'); expect(pie()).toBe('Total3 de 4');
  });
  it('atrasados: solo activos con auto, con la misma deuda que Atrasado; los otros que deben se dicen aparte', () => {
    const A = choferesAtrasados();
    expect(A.activos.map(d => d.id)).toEqual(['ana', 'beto', 'caro']); expect(A.atrasados.map(x => x.d.id)).toEqual(['beto']);
    expect(A.pct).toBe(33); expect(A.otros).toBe(1); expect(deudaDeChoferes().deudores).toHaveLength(2);
    enLinea(); expect(numero('atrasados')).toBe('33%'); expect(tarjeta('atrasados').textContent).toContain('1 de 3 choferes con auto'); tocar('atrasados');
    expect(filas('atrasados')).toHaveLength(1); expect(filas('atrasados')[0]).toContain('Beto <i>Prueba</i>'); expect(filas('atrasados')[0]).toContain('$ 70.000'); expect(filas('aldia')).toEqual(['Ana Prueba', 'Caro Prueba']);
    expect(pie()).toBe('Atrasados1 de 3 (33%)'); expect(modal().textContent).toContain('Hay 1 más que debe');
  });
  it('atrasados sin choferes con auto: no inventa un porcentaje', () => {
    poner({ cars: [auto('a4', 'DD444DD', 'disponible', '')] }); expect(choferesAtrasados().pct).toBeNull(); enLinea(); expect(numero('atrasados')).toBe('—');
  });
  it('ganancia por auto: el resultado del mes sobre los autos activos, también los parados', () => {
    const G = gananciaPorAuto(), Q = resultadoPorMes().meses.get('2026-12').quedo;
    expect([Q.neto, Q.enUSD.neto]).toEqual([520000, 370]); expect(G.autos).toBe(4); expect([G.promedio.neto, G.promedio.enUSD.neto]).toEqual([130000, 92.5]);
    enLinea(); expect(numero('promedio')).toContain('$ 130.000'); tocar('promedio');
    expect(modal().querySelectorAll('[data-mov]')).toHaveLength(3); const t = limpio(modal().textContent);
    expect(t).toContain('Quedó$ 520.000'); expect(t).toContain('Autos activos4'); expect(pie()).toContain('Promedio por auto$ 130.000');
  });
  it('ganancia por auto: con pérdida da negativo, sin movimientos da cero y sin autos no divide', () => {
    poner({ payments: [] }); expect(gananciaPorAuto().promedio.neto).toBe(-10000);
    poner({ payments: [], gastos: [], multas: [] }); expect(gananciaPorAuto().promedio.neto).toBe(0); enLinea(); tocar('promedio'); expect(modal().textContent).toContain('Sin movimientos.'); closeModal(true);
    poner({ cars: [] }); expect(gananciaPorAuto().promedio).toBeNull(); pantalla(); expect(numero('promedio')).toBe('—');
  });
  it('se fueron: los que tienen la liquidación final de este mes; sin fecha de baja, aparte y sin sumar', () => {
    const B = choferesQueSeFueron(); expect(B.delMes.map(x => x.d.id)).toEqual(['x1']); expect(B.sinFecha.map(d => d.id)).toEqual(['x3']);
    enLinea(); expect(numero('bajas')).toBe('1'); expect(tarjeta('bajas').textContent).toContain('1 sin fecha de baja'); tocar('bajas');
    expect(filas('delmes')).toEqual(['Se fue x1Liquidación final03/12/2026']); expect(filas('sinfecha')).toEqual(['Marcado <b>a mano</b>']); expect(pie()).toBe('Se fueron este mes1');
  });
  it('se fueron: no cuenta al reactivado, ni la liquidación sin terminar, ni una liquidación anterior a su último auto', () => {
    expect(fechaBaja(seFue('y', '2026-12-05', { inactivo: false }))).toBe('');
    expect(fechaBaja(seFue('y', '2026-12-05', { liquidacion: { fecha: '2026-12-05', estado: 'en_curso' } }))).toBe('');
    expect(fechaBaja(seFue('y', '2026-12-05'))).toBe('2026-12-05');
    poner({ cars: [auto('a4', 'DD444DD', 'disponible', '', { historialChoferes: [{ choferId: 'y', desde: '2026-12-08', hasta: '2026-12-20' }] })] });
    expect(fechaBaja(seFue('y', '2026-12-05'))).toBe('');
  });
  it('caja: plata disponible + la caja chica que suma Patrimonio', () => {
    const C = cajaTotal(), P = patrimonio(); expect(C).toMatchObject({ disponible: 170000, chica: 30000, total: 200000, leida: true }); expect(C.total).toBe(P.caja + P.cajaChica);
    enLinea(); expect(numero('caja')).toBe('$ 200.000 US$ 200'); tocar('caja');
    expect(filas('cajachica')).toEqual(['meca$ 30.000 US$ 30']); expect(limpio(modal().textContent)).toContain('Plata disponible$ 170.000 US$ 170'); expect(pie()).toBe('Caja$ 200.000 US$ 200');
  });
  it('caja sin plata disponible cargada: lo dice y no muestra un total a medias; un cero cargado sí vale', () => {
    delete settings.patrimonioCaja; expect(cajaTotal()).toMatchObject({ disponible: null, chica: 30000, total: null });
    enLinea(); expect(numero('caja')).toBe('Sin cargar'); expect(limpio(tarjeta('caja').textContent)).toContain('Caja chica: $ 30.000'); tocar('caja'); expect(pie()).toBe('CajaFalta cargar la plata disponible');
    settings.patrimonioCaja = 0; expect(cajaTotal().total).toBe(30000);
  });
  it('si la caja chica no se pudo leer, avisa que puede faltar', async () => {
    const falla = () => { throw new Error('sin conexión'); };
    setSb({ from: falla }); await cargarCajaChica(); expect(cajaChicaLeida()).toBe(false);
    enLinea(); expect(tarjeta('caja').textContent).toContain('Falta leer la caja chica'); tocar('caja'); expect(modal().textContent).toContain('puede faltar plata');
  });
  it('los nombres van escapados, mirar no cambia datos y la ventana solo se cierra', () => {
    settings.cajaChica = CAJA_CHICA.concat({ id: 'c4', persona: '<i>Tito</i>', tipo: 'entrega', monto: 10000, fecha: '2026-12-03' });
    const antes = JSON.stringify(DATOS()); enLinea();
    NUMEROS.forEach(k => { tocar(k); expect(modal().querySelectorAll('i,input,select')).toHaveLength(0); expect([...modal().querySelectorAll('button')].map(b => b.textContent)).toEqual(['Cerrar']); closeModal(true); });
    expect(JSON.stringify(Object.fromEntries(Object.keys(DATOS()).map(k => [k, S[k]])))).toBe(antes);
  });
});

describe('quién los ve', () => {
  it('administrador y supervisor, como los seis', () => { elegirVistaInicio('cinco'); ['admin', 'supervisor'].forEach(r => { rol(r); pantalla(); expect(claves(), r).toEqual(NUMEROS); }); });
  it.each(['empleado', 'lectura'])('%s: ni el control ni los números, aunque la vista haya quedado elegida', r => {
    elegirVistaInicio('cinco'); rol(r); pantalla(); expect(claves()).toEqual([]); expect(app().querySelector('.vista-inicio')).toBeNull();
    NUMEROS.forEach(k => verDetalleTotal('panel', k)); expect(abierta()).toBe(false);
  });
  it('un supervisor al que le ocultaron Reportes tampoco', () => {
    elegirVistaInicio('cinco'); rol('supervisor'); settings.permisosSecciones = { supervisor: { reportes: false } }; pantalla(); expect(claves()).toEqual([]); expect(app().querySelector('.vista-inicio')).toBeNull();
  });
});
