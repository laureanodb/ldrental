// Los seis números del Panel: cobrado, atrasado, ocupación, gastos, resultado y depósitos. Cada uno abre la lista que lo forma.
// Datos y cotizaciones inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { releerSerieDolar } from '../src/dolar.js';
import { autosEnLaCalle, cobrosDelMes, deudaPorTipo, ocupacionFlota, resultadoPorMes, totalDepositosFlota } from '../src/calc.js';
import { panelDepositos } from '../src/depositos-contrato.js';
import { verDetalleTotal } from '../src/forms/detalle-total.js';
import { viewPanel } from '../src/views/panel.js';
import { leerSerie } from '../supabase/functions/_shared/dolar.js';
// Estas pruebas miran la vista en dólares; la de pesos (la de entrada) está en tests/moneda-vista.test.js.
vi.mock('../src/moneda-vista.js', async orig => ({ ...(await orig()), monedaVista: () => 'USD', verEnDolares: () => true }));

const HOY = '2026-12-22';
const SERIE = [['2026-11-10', 1250], ['2026-12-18', 1300], ['2026-12-21', 1400]].map(([fecha, venta]) => ({ fecha, compra: venta - 20, venta }));
const auto = (id, patente, tipo, choferId, o) => ({ id, patente, tipo, choferId, ...(choferId ? { inicio: '2026-12-01', monto: 140000 } : {}), ...o });
const cobro = (id, fecha, monto, o) => ({ id, carId: 'a1', choferId: 'ana', fecha, monto, tipo: 'alquiler', metodo: 'efectivo', ...o });
const DATOS = () => ({
  cars: [
    auto('a1', 'AA111AA', 'alquiler', 'ana'), auto('a2', 'BB222BB', 'alquiler', 'beto'), auto('a3', 'CC333CC', 'financiado', 'caro', { monto: 60, cuotas: 100 }),
    auto('a4', 'DD444DD', 'disponible', ''), auto('a5', 'EE555EE', 'taller', ''), auto('a6', 'FF666FF', 'alquiler', ''),
    auto('a7', 'GG777GG', 'baja', ''), auto('a8', 'HH888HH', 'disponible', '', { vendido: true }),
  ],
  drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto <i>Prueba</i>' }, { id: 'caro', nombre: 'Caro Prueba' }],
  payments: [
    cobro('p0', '2026-11-10', 1250000, { carId: 'a4', choferId: '' }), cobro('p1', '2026-12-18', 260000), cobro('p2', '2026-12-21', 140000, { metodo: 'deposito' }),
    cobro('p3', '2026-12-21', 60, { carId: 'a3', choferId: 'caro', tipo: 'cuota' }), cobro('p4', '2026-12-21', 28000, { tipo: 'semana_adelantada' }),
  ],
  gastos: [
    { id: 'g1', carId: 'a1', categoria: 'repuestos', fecha: '2026-12-18', costo: 26000 }, { id: 'g2', carId: '', categoria: 'otro', fecha: '2026-12-21', costo: 70000, descripcion: 'Contador' },
    { id: 'g3', carId: 'a1', categoria: 'repuestos', fecha: '2026-11-10', costo: 99000 },
  ],
  multas: [{ id: 'm1', carId: 'a2', choferId: 'beto', fecha: '2026-12-10', monto: 70000, estado: 'pendiente' }],
  depositos: [
    { id: 'd1', driverId: 'ana', carId: 'a1', fecha: '2026-12-01', monto: 700000, tipo: 'garantia' }, { id: 'd2', driverId: 'ana', carId: 'a1', fecha: '2026-12-21', monto: -140000, tipo: 'aplicacion', paymentId: 'p2' },
    { id: 'd3', driverId: 'beto', fecha: '2026-10-01', monto: 140000, tipo: 'garantia' }, { id: 'd4', driverId: 'beto', fecha: '2026-12-01', monto: 5000, tipo: 'semana_adelantada' },
  ],
  mantenimientos: [], repuestos: [], siniestros: [],
});
const limpio = s => s.replace(/\u00a0/g, ' ');
const app = () => document.getElementById('app'), modal = () => document.getElementById('modal');
const abierta = () => modal().classList.contains('open');
const pie = () => limpio(document.getElementById('detalle_total').textContent);
const rol = r => { S.profilesEnabled = true; S.profile = { id: 'u', rol: r, activo: true }; };
const poner = (o = {}) => { Object.assign(S, DATOS(), o); tocarDatos(); };
const pantalla = () => { app().innerHTML = viewPanel(); };
const conSerie = () => { localStorage.setItem('flota-dolar-hist-blue', JSON.stringify({ dia: HOY, datos: leerSerie(SERIE) })); releerSerieDolar(); };
const NUMEROS = ['cobrado', 'gastos', 'resultado', 'atrasado', 'ocupacion', 'depositos'];
const seccion = t => [...app().querySelectorAll('.seccion')].find(s => s.querySelector('h2') && s.querySelector('h2').textContent === t);
const tarjeta = k => app().querySelector('[data-numero="' + k + '"]');
const numero = k => limpio(tarjeta(k).querySelector('.n').textContent);
// Lo que hace el navegador al tocar el número. Devuelve lo que decía.
function tocar(k) {
  const b = tarjeta(k).querySelector('.ver-total'), event = { stopPropagation: vi.fn() }; expect(b, k).toBeTruthy();
  new Function('event', 'verDetalleTotal', b.getAttribute('onclick'))(event, verDetalleTotal);
  expect(event.stopPropagation).toHaveBeenCalled(); expect(abierta()).toBe(true);
  return limpio(b.textContent);
}
// La suma de lo que se lee en cada fila.
function sumaDeFilas() {
  const t = { ars: 0, usd: 0 };
  modal().querySelectorAll('[data-mov]').forEach(f => {
    for (const [, menos, moneda, n] of limpio(f.lastElementChild.textContent).matchAll(/(-?)(US\$|\$) ([\d.]+)/g)) t[moneda === '$' ? 'ars' : 'usd'] += (menos ? -1 : 1) * +n.replace(/\./g, '');
  });
  return t;
}
const patentes = clave => [...modal().querySelectorAll('[data-ocupacion="' + clave + '"] .plate')].map(x => x.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(HOY + 'T15:00:00Z') });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear(); conSerie();
  Object.assign(S, { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {}, user: { id: 'u', email: 'admin@ejemplo.com' } });
  Object.assign(settings, { tipoDolar: 'blue', dolarPrecio: 'venta', dolarManual: 1400, featuresMostradas: [], featuresOcultas: [], panelKpis: [], permisosSecciones: {} });
  Object.assign(ui, { tab: 'panel', masView: '', desdeMas: 0, showDesgloseCobrado: false });
  Object.assign(window, { closeModal, render: vi.fn() });
  rol('admin'); poner();
});
afterEach(() => {
  closeModal(true); vi.useRealTimers(); vi.restoreAllMocks();
  S.user = null; S.profilesEnabled = false; S.profile = null; ui.showDesgloseCobrado = false;
  Object.assign(settings, { dolarManual: 0, featuresMostradas: [], permisosSecciones: {} }); localStorage.clear(); releerSerieDolar();
});

describe('los seis números', () => {
  it.each(['admin', 'supervisor'])('%s los ve arriba, por sección y antes de lo que ya estaba', r => {
    rol(r); pantalla();
    expect([...app().querySelectorAll('[data-numero]')].map(x => x.dataset.numero)).toEqual(NUMEROS);
    expect([...app().querySelectorAll('.seccion h2')].slice(0, 4).map(x => x.textContent)).toEqual(['Este mes', 'Al día de hoy', 'Esta semana', 'Para hacer hoy']);
    ['cobrado', 'gastos', 'resultado'].forEach(k => expect(seccion('Este mes').contains(tarjeta(k)), k).toBe(true));
    ['atrasado', 'ocupacion', 'depositos'].forEach(k => expect(seccion('Al día de hoy').contains(tarjeta(k)), k).toBe(true));
    NUMEROS.forEach(k => expect(tarjeta(k).querySelector('.ver-total'), k).toBeTruthy());
  });
  it('cobrado: todo lo del mes, cada cobro al dólar de su día, y la lista suma lo mismo', () => {
    pantalla(); expect(tocar('cobrado')).toBe('US$ 380 $ 512.000');
    expect(sumaDeFilas()).toEqual({ ars: 512000, usd: 380 }); expect(pie()).toBe('TotalUS$ 380 $ 512.000');
    expect(modal().querySelectorAll('[data-mov]')).toHaveLength(cobrosDelMes(0).cobros.length);
  });
  it('cobrado, si falta una cotización: cada parte en su moneda, sin inventar', () => {
    localStorage.clear(); releerSerieDolar(); pantalla();
    expect(tocar('cobrado')).toBe('$ 428.000 y US$ 60'); expect(sumaDeFilas()).toEqual({ ars: 428000, usd: 60 }); expect(pie()).toBe('Total$ 428.000 y US$ 60');
  });
  it('atrasado: lo que debe cada chofer, al dólar de hoy, con el que más debe arriba', () => {
    settings.dolarManual = 1000; pantalla(); const total = ['ana', 'beto', 'caro'].reduce((a, id) => a + deudaPorTipo(id).ars, 0), n = tocar('atrasado');
    expect(total).toBe(390000); expect(n).toBe('US$ 390 $ 390.000'); expect(sumaDeFilas()).toEqual({ ars: 390000, usd: 390 }); expect(pie()).toBe('Total' + n);
    const filas = [...modal().querySelectorAll('[data-mov]')].map(f => limpio(f.textContent));
    expect(filas[0]).toContain('Beto <i>Prueba</i>'); expect(filas[0]).toContain('BB222BB'); expect(filas[0]).toContain('Multas $ 70.000'); expect(filas.join()).not.toContain('sin fecha');
    expect(modal().textContent).toContain(filas.length + (filas.length === 1 ? ' chofer.' : ' choferes.'));
  });
  it('gastos: los de autos y los generales, cada parte aparte', () => {
    pantalla(); expect(tocar('gastos')).toBe('US$ 70 $ 96.000');
    expect(sumaDeFilas()).toEqual({ ars: 96000, usd: 70 }); expect(limpio(tarjeta('gastos').textContent)).toContain('De autosUS$ 20 $ 26.000GeneralesUS$ 50 $ 70.000');
    const t = limpio(modal().textContent);
    expect(t).toContain('Gasto general'); expect(t).toContain('Gastos de autosUS$ 20 $ 26.000'); expect(t).toContain('Gastos generalesUS$ 50 $ 70.000'); expect(pie()).toBe('TotalUS$ 70 $ 96.000');
  });
  it('resultado: el mismo que Resultado por mes, con el depósito aplicado como ingreso y sin la semana adelantada', () => {
    pantalla(); const Q = resultadoPorMes().meses.get('2026-12').quedo;
    expect([Q.neto, Q.enUSD.neto]).toEqual([388000, 290]); expect(tocar('resultado')).toBe('US$ 290 $ 388.000');
    expect(sumaDeFilas()).toEqual({ ars: 388000, usd: 290 }); expect(pie()).toBe('TotalUS$ 290 $ 388.000');
  });
  it('depósitos: el total del panel de custodia, al dólar de hoy, sin la semana adelantada', () => {
    pantalla(); expect(panelDepositos().total.custodia).toBe(700000); expect(totalDepositosFlota()).toBe(700000);
    expect(tocar('depositos')).toBe('US$ 500 $ 700.000'); expect(sumaDeFilas()).toEqual({ ars: 700000, usd: 500 }); expect(pie()).toBe('TotalUS$ 500 $ 700.000');
  });
  it('sin el dólar de hoy, atrasado y depósitos quedan en pesos y siguen coincidiendo', () => {
    settings.dolarManual = 0; settings.tipoDolar = 'sin-datos'; pantalla();
    expect(tocar('depositos')).toBe('$ 700.000'); expect(sumaDeFilas()).toEqual({ ars: 700000, usd: 0 }); expect(pie()).toBe('Total$ 700.000');
  });
  it('un mes sin nada cargado: ceros, sin listas para abrir', () => {
    poner({ payments: [], gastos: [], multas: [], depositos: [] }); pantalla();
    ['cobrado', 'gastos', 'resultado', 'depositos'].forEach(k => { expect(numero(k), k).toBe('US$ 0 $ 0'); expect(tarjeta(k).querySelector('.ver-total')).toBeNull(); });
  });
});

describe('ocupación', () => {
  it('alquilados con chofer y financiados sobre los activos: es la cuenta que ya usaban el Panel y Reportes', () => {
    const O = ocupacionFlota();
    expect([O.enCalle.length, O.alquilados.length, O.financiados.length, O.libres.length, O.flota.length]).toEqual([3, 2, 1, 3, 6]); expect(O.enCalle).toEqual(autosEnLaCalle());
    pantalla(); expect(numero('ocupacion')).toBe('3 de 6'); expect(limpio(tarjeta('ocupacion').textContent)).toContain('Alquilados2Financiado1');
  });
  it('al tocarla se ve qué autos están alquilados y cuáles no; los vendidos y los de baja no aparecen', () => {
    pantalla(); tocar('ocupacion');
    expect(patentes('alquilados')).toEqual(['AA111AA', 'BB222BB']); expect(patentes('financiados')).toEqual(['CC333CC']); expect(patentes('libres')).toEqual(['DD444DD', 'EE555EE', 'FF666FF']);
    expect(pie()).toBe('Total3 de 6'); expect(modal().textContent).not.toMatch(/GG777GG|HH888HH|movimiento|centavos/);
    expect(modal().querySelector('[data-auto="a6"]').textContent).toContain('Alquilado sin chofer'); expect(modal().querySelector('[data-auto="a2"]').innerHTML).not.toContain('<i>');
  });
});

describe('lo que ya estaba', () => {
  it('sigue todo, y la deuda, los autos en la calle y lo cobrado en el mes no se repiten', () => {
    settings.featuresMostradas = ['herramientasAvanzadas']; pantalla(); const t = app().textContent;
    expect(seccion('Esta semana').textContent).toMatch(/Falta cobrar esta semana|Semana cobrada/);
    ['Esta semana', '+ Registrar cobro', 'A cuenta', 'Para hacer hoy', 'Quién debe', 'Vencimientos', 'Cobranza por auto', 'Parados', 'Esperado por semana', 'Tablero semanal por auto', 'Agenda de hoy'].forEach(x => expect(t, x).toContain(x));
    expect(t).not.toContain('Deuda de choferes'); expect(t).not.toContain('Autos en la calle'); expect(t).not.toContain('Cobrado este mes'); expect(app().querySelectorAll('[data-numero="cobrado"]')).toHaveLength(1);
  });
  it('Atrasado y Ocupación conservan sus dos destinos: el número abre la lista y la tarjeta lleva a Cobros o a Flota', () => {
    pantalla();
    expect(tarjeta('atrasado').getAttribute('onclick')).toBe("go('cobros')"); expect(tarjeta('ocupacion').getAttribute('onclick')).toBe("go('autos')");
    ['atrasado', 'ocupacion'].forEach(k => { expect(tarjeta(k).classList.contains('entera')).toBe(false); tocar(k); closeModal(true); });
    ['cobrado', 'gastos', 'resultado', 'depositos'].forEach(k => { expect(tarjeta(k).classList.contains('entera'), k).toBe(true); expect(tarjeta(k).getAttribute('onclick')).toBeNull(); });
  });
  it('si faltan cotizaciones, lo dice en un renglón aparte del número', () => {
    localStorage.clear(); releerSerieDolar(); pantalla();
    expect(tarjeta('resultado').textContent).not.toContain('incompleto'); expect(seccion('Este mes').querySelector('.nota-pto').textContent).toMatch(/^Resultado en US\$ incompleto: \d+ sin cotización$/);
  });
  it('lo cobrado por método de pago se sigue abriendo, una sola vez', () => {
    ui.showDesgloseCobrado = true; pantalla(); expect(app().textContent.split('Cobrado este mes por método de pago')).toHaveLength(2);
  });
  it('mirar no cambia ningún dato, y la lista solo se puede cerrar', () => {
    const antes = JSON.stringify(DATOS()); pantalla();
    NUMEROS.forEach(k => { tocar(k); expect(modal().querySelectorAll('input,select,textarea')).toHaveLength(0); expect([...modal().querySelectorAll('button')].map(b => b.textContent)).toEqual(['Cerrar']); closeModal(true); });
    expect(JSON.stringify(Object.fromEntries(Object.keys(DATOS()).map(k => [k, S[k]])))).toBe(antes);
  });
});

describe('los demás ven lo mismo que antes', () => {
  const comoSiempre = () => {
    settings.featuresMostradas = ['herramientasAvanzadas']; pantalla(); const t = app().textContent;
    expect(app().querySelectorAll('[data-numero]')).toHaveLength(0);
    expect(app().querySelector('.semana-cobro')).not.toBeNull();
    ['Deuda de choferes', 'Autos en la calle', 'En la calle', 'Vencimientos', 'Cobrado este mes'].forEach(x => expect(t, x).toContain(x));
    ['Resultado del mes', 'Gastos del mes', 'Depósitos en custodia', 'Ocupación'].forEach(x => expect(t, x).not.toContain(x));
    expect(app().querySelectorAll('.kpis4>.kpi')).toHaveLength(4); expect(app().querySelectorAll('.datos-chicos>div')).toHaveLength(3);
  };
  it.each(['empleado', 'lectura'])('%s: las tarjetas de siempre, y no puede abrir ninguna lista', r => {
    rol(r); comoSiempre(); expect(app().querySelectorAll('.ver-total')).toHaveLength(0);
    NUMEROS.forEach(k => verDetalleTotal('panel', k)); verDetalleTotal('resultado-gastos', '2026-12'); expect(abierta()).toBe(false);
  });
  it('un supervisor al que le ocultaron Reportes', () => { rol('supervisor'); settings.permisosSecciones = { supervisor: { reportes: false } }; comoSiempre(); });
});
