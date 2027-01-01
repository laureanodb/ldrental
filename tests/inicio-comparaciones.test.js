// Inicio: "Cobrado" contra los mismos días del mes anterior, la semana que cruza de mes y "Semana pagada" / "Debe de antes". Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { COLS } from '../src/constants.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { calc, comparacionCobrado, deudaPorTipo } from '../src/calc.js';
import { estadoSemana, metaSemanal, metaSemanalView, notaSemanaCruzada } from '../src/forms/meta-semanal.js';
import { verDetalleTotal } from '../src/forms/detalle-total.js';
import { viewPanel } from '../src/views/panel.js';

const limpio = t => t.replace(/\u00a0/g, ' ');
const hoy = (a, m, d) => vi.setSystemTime(new Date(a, m - 1, d, 12));
let n = 0;
const cobro = (fecha, monto, o) => ({ id: 'p' + (++n), carId: 'a', choferId: 'ana', tipo: 'alquiler', metodo: 'efectivo', fecha, monto, ...o });
const auto = o => ({ id: 'a', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-12-02', monto: 350000, ...o });
const poner = (payments, cars = [auto()], o = {}) => {
  COLS.forEach(k => { S[k] = []; });
  Object.assign(S, { cars, payments, drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Prueba' }] }, o); tocarDatos();
};
const pantalla = () => { const d = document.createElement('div'); d.innerHTML = viewPanel(); return d; };
const cobrado = () => limpio(pantalla().querySelector('[data-numero="cobrado"]').textContent);
const semana = () => limpio([...pantalla().querySelectorAll('.kpi-principal')].find(x => x.textContent.includes('Esperado de alquileres')).textContent);
const fila = patente => [...pantalla().querySelectorAll('.cpa')].find(x => x.textContent.includes(patente));
const etiquetas = patente => { const e = fila(patente).querySelector('.cpa-e'); return e ? [...e.children].map(x => limpio(x.textContent)) : []; };

let antes;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); hoy(2027, 1, 1);
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  antes = { featuresMostradas: settings.featuresMostradas, featuresOcultas: settings.featuresOcultas, panelKpis: settings.panelKpis };
  Object.assign(settings, { featuresMostradas: [], featuresOcultas: [], panelKpis: [] });
  S.user = { id: 'u', email: 'prueba@ejemplo.com' }; S.profilesEnabled = true; S.profile = { rol: 'admin', activo: true }; ui.tab = 'panel';
});
afterEach(() => { Object.assign(settings, antes); poner([], []); S.drivers = []; tocarDatos(); vi.useRealTimers(); S.user = null; S.profilesEnabled = false; S.profile = null; });

describe('"Cobrado" del mes contra el mismo tramo del mes anterior', () => {
  it('1 de enero sin cobros: no dice -100%, aunque diciembre haya tenido', () => {
    poner([cobro('2026-12-01', 400000), cobro('2026-12-30', 3565000)]);
    expect(comparacionCobrado()).toMatchObject({ pct: null, actual: 0, anterior: 400000 });
    const t = cobrado();
    expect(t).toContain('Todavía no hay con qué comparar: este mes no hay cobros'); expect(t).not.toMatch(/%|▼|▲/);
  });
  it('1 de enero con cobros: contra el 1 de diciembre, no contra todo diciembre', () => {
    poner([cobro('2026-12-01', 400000), cobro('2026-12-30', 3565000), cobro('2027-01-01', 300000)]);
    const t = cobrado();
    expect(t).toContain('▼ 25%'); expect(t).toContain('Contra lo cobrado el 1 de diciembre: $ 400.000');
  });
  it('sin cobros en esos días del mes anterior: lo dice, en vez de un +100%', () => {
    poner([cobro('2026-12-30', 3565000), cobro('2027-01-01', 300000)]);
    const t = cobrado();
    expect(t).toContain('Todavía no hay con qué comparar: no hubo cobros el 1 de diciembre'); expect(t).not.toMatch(/%|▼|▲/);
  });
  it('a mitad de mes cuenta del 1 a hoy, con los dos bordes', () => {
    hoy(2026, 12, 15); poner([cobro('2026-10-31', 9), cobro('2026-11-01', 100000), cobro('2026-11-15', 100000), cobro('2026-11-16', 900000), cobro('2026-12-15', 300000)]);
    expect(comparacionCobrado()).toMatchObject({ pct: 50, anterior: 200000, periodo: 'del 1 al 15 de noviembre' });
  });
  it('si el mes anterior fue más corto, llega hasta su último día', () => {
    hoy(2027, 3, 31); poner([cobro('2027-02-28', 100000), cobro('2027-03-01', 100000)]);
    expect(comparacionCobrado()).toMatchObject({ pct: 0, periodo: 'del 1 al 28 de febrero' });
  });
  it('si hay cuotas en dólares, aclara que compara los pesos', () => {
    poner([cobro('2026-12-01', 400000), cobro('2027-01-01', 400000), cobro('2027-01-01', 60, { tipo: 'cuota' })]);
    expect(limpio(comparacionCobrado().texto)).toBe('Contra lo cobrado en pesos el 1 de diciembre: $ 400.000');
  });
  it('el indicador "Cobrado este mes" de las herramientas avanzadas dice lo mismo', () => {
    settings.featuresMostradas = ['herramientasAvanzadas']; S.profile.rol = 'empleado'; poner([cobro('2026-12-01', 400000)]);
    const k = [...pantalla().querySelectorAll('.kpis-extra .kpi')].find(x => x.textContent.includes('Cobrado este mes'));
    expect(k.textContent).toContain('Todavía no hay con qué comparar'); expect(k.textContent).not.toContain('%');
  });
});

describe('la semana que cruza de mes', () => {
  const NOTA = 'La semana empezó el lunes 28 de diciembre: incluye $ 3.565.000 de diciembre, que no suman en lo cobrado de enero.';
  it('dice cuánto de la semana es del mes anterior, en Inicio, en la Cobranza de la semana y en el detalle', () => {
    poner([cobro('2026-12-30', 3565000), cobro('2027-01-01', 100000)]);
    const t = semana(); expect(t).toContain('$ 3.665.000'); expect(t).toContain(NOTA);
    metaSemanalView(); expect(limpio(document.getElementById('modal').textContent)).toContain(NOTA);
    document.getElementById('modal').innerHTML = '';
    verDetalleTotal('semana', ''); expect(limpio(document.body.textContent)).toContain(NOTA);
  });
  it('sin cobros todavía, igual lo explica', () => {
    poner([]); expect(notaSemanaCruzada(metaSemanal())).toBe('La semana empezó el lunes 28 de diciembre: lo que se cobró en diciembre suma acá y no en lo cobrado de enero.');
  });
  it('no aparece si la semana empezó en este mes, ni si termina en el que viene', () => {
    poner([cobro('2026-12-30', 3565000)]);
    hoy(2026, 12, 31); expect(notaSemanaCruzada(metaSemanal())).toBe(''); expect(semana()).not.toContain('La semana empezó');
    hoy(2027, 1, 4); expect(notaSemanaCruzada(metaSemanal())).toBe('');
  });
});

describe('"Semana pagada" y "Debe de antes"', () => {
  // Desde el miércoles 2/12 vencen los miércoles 9 (8 días: 400.000), 16, 23 y 30: 1.450.000 al 1/1.
  it('pagó la semana pero debe de antes: se ven las dos cosas, y la deuda es la de siempre', () => {
    poner([cobro('2026-12-10', 231429), cobro('2026-12-30', 350000)]);
    expect(calc(S.cars[0]).debt).toBe(868571);
    expect(limpio(fila('AA111AA').textContent)).toContain('$ 350.000 / $ 350.000');
    expect(etiquetas('AA111AA')).toEqual(['Semana pagada', 'Debe de antes $ 868.571']);
    expect(fila('AA111AA').querySelector('.b-ok')).toBeNull();
  });
  it('al día: solo "Semana pagada"', () => {
    poner([cobro('2026-12-23', 1100000), cobro('2026-12-30', 350000)]);
    expect(etiquetas('AA111AA')).toEqual(['Semana pagada']); expect(fila('AA111AA').querySelector('.b-ok')).toBeTruthy();
  });
  it('lo que falta de esta semana no cuenta como "de antes"', () => {
    poner([cobro('2026-12-23', 1100000), cobro('2026-12-30', 100000)]);
    expect(calc(S.cars[0]).debt).toBe(250000); expect(etiquetas('AA111AA')).toEqual([]);
    poner([cobro('2026-12-23', 1000000), cobro('2026-12-30', 100000)]);
    expect(calc(S.cars[0]).debt).toBe(350000); expect(etiquetas('AA111AA')).toEqual(['Debe de antes $ 100.000']);
  });
  it('las multas y otras deudas del chofer van aparte del alquiler', () => {
    poner([cobro('2026-12-23', 1100000), cobro('2026-12-30', 350000)], [auto()], { multas: [{ id: 'm', carId: 'a', choferId: 'ana', fecha: '2026-12-10', monto: 70000, estado: 'pendiente' }] });
    expect(deudaPorTipo('ana').ars).toBe(70000); expect(etiquetas('AA111AA')).toEqual(['Semana pagada', '+ $ 70.000 otras deudas del chofer']);
  });
  it('con la deuda puesta en cero no inventa deuda de antes', () => {
    poner([], [auto({ corteDeuda: { inicio: '2026-12-02', fecha: '2026-12-29' } })]);
    expect(calc(S.cars[0]).debt).toBe(350000); expect(estadoSemana(S.cars[0])).toMatchObject({ pagada: false, deAntes: 0 });
  });
  it('un pago del chofer anterior no marca pagada la semana del nuevo', () => {
    poner([cobro('2026-12-28', 350000, { choferId: 'beto' })], [auto({ inicio: '2026-12-30' })]);
    expect(estadoSemana(S.cars[0]).pagada).toBe(false);
  });
  it('financiados: en dólares si se cobran en LD; si se cobran en Kuotta no dice nada', () => {
    const fin = o => auto({ tipo: 'financiado', choferId: 'beto', inicio: '2026-12-15', monto: 60, cuotas: 100, registrarPagosEnApp: true, ...o });
    poner([cobro('2026-12-29', 60, { tipo: 'cuota', choferId: 'beto' })], [fin()]);
    expect(etiquetas('AA111AA')).toEqual(['Semana pagada', 'Debe de antes US$ 120']);
    poner([], [fin({ registrarPagosEnApp: false })]); expect(etiquetas('AA111AA')).toEqual([]);
  });
});
