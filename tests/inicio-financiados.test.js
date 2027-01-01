// Inicio: lo que dicen los números de los financiados cuando los pagos se cargan en Kuotta, en LD o en los dos. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { COLS } from '../src/constants.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { metaSemanal, metaSemanalView, tarjetaMetaSemanal } from '../src/forms/meta-semanal.js';
import { viewPanel } from '../src/views/panel.js';

// Jueves 31/12/2026: la semana va del 28/12 al 03/01. Las cuotas de estos autos vencen el martes 29/12.
const alquilado = { id: 'a', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-12-02', monto: 200000 };
const enKuotta = (o = {}) => ({ id: 'k', patente: 'BB222BB', tipo: 'financiado', choferId: 'beto', inicio: '2026-12-01', monto: 60, cuotas: 100, total: 6000, ...o });
const enLD = (o = {}) => enKuotta({ id: 'l', patente: 'CC333CC', choferId: 'caro', monto: 50, total: 5000, registrarPagosEnApp: true, ...o });
const cuota = (carId, monto) => ({ id: 'c-' + carId, carId, choferId: carId === 'l' ? 'caro' : 'beto', tipo: 'cuota', monto, fecha: '2026-12-29' });
const poner = (cars, payments = []) => {
  COLS.forEach(k => { S[k] = []; });
  Object.assign(S, { cars, payments, drivers: ['ana', 'beto', 'caro'].map(id => ({ id, nombre: id + ' Prueba' })) });
  tocarDatos();
};
const limpio = t => t.replace(/\u00a0/g, ' ');
const pantalla = () => { const d = document.createElement('div'); d.innerHTML = viewPanel(); return d; };
const semana = () => limpio([...pantalla().querySelectorAll('.kpi-principal')].find(x => x.textContent.includes('Esperado de alquileres')).textContent);
const indicador = titulo => limpio([...pantalla().querySelectorAll('.kpis-extra .kpi')].find(x => x.textContent.includes(titulo)).textContent);

let antes;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 31, 12));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div>';
  antes = { featuresMostradas: settings.featuresMostradas, featuresOcultas: settings.featuresOcultas, panelKpis: settings.panelKpis };
  Object.assign(settings, { featuresMostradas: ['herramientasAvanzadas'], featuresOcultas: [], panelKpis: [] });
  S.user = { id: 'u', email: 'prueba@ejemplo.com' }; S.profilesEnabled = true; S.profile = { rol: 'admin', activo: true }; ui.tab = 'panel';
});
afterEach(() => { Object.assign(settings, antes); vi.useRealTimers(); S.user = null; S.profilesEnabled = false; S.profile = null; poner([]); S.drivers = []; tocarDatos(); });

describe('todos los financiados se cobran en Kuotta', () => {
  beforeEach(() => poner([alquilado, enKuotta()]));
  it('la semana dice cuánto vence y que los pagos no se suman acá, sin "US$ 0 de"', () => {
    const t = semana();
    expect(t).toContain('Esperado de alquileres$ 200.000'); expect(t).toContain('Cuotas que vencenUS$ 60');
    expect(t).toContain('Las cuotas se cobran en Kuotta: esos pagos no se suman acá.'); expect(t).not.toContain('US$ 0');
  });
  it('"Falta cobrar de financiados" no dice US$ 0: LD no sabe cuánto falta', () => {
    expect(indicador('Falta cobrar de financiados')).toBe('En KuottaFalta cobrar de financiadosLos pagos de 1 auto se cargan en Kuotta: el saldo se ve ahí');
  });
  it('"Esperado por semana" aclara que sale de los contratos', () => {
    const t = indicador('Esperado por semana');
    expect(t).toContain('$ 200.000'); expect(t).toContain('+ US$ 60'); expect(t).toContain('Alquileres + cuotas, según los contratos');
  });
  it('la Cobranza de la semana y la de cada auto dicen lo mismo', () => {
    expect(limpio(tarjetaMetaSemanal())).toContain('cuotas que vencen US$ 60. Las cuotas se cobran en Kuotta');
    metaSemanalView();
    const m = limpio(document.getElementById('modal').textContent);
    expect(m).toContain('Cuotas que vencen: US$ 60'); expect(m).toContain('esos pagos no se suman acá');
    const fila = [...pantalla().querySelectorAll('.cpa')].find(x => x.textContent.includes('BB222BB'));
    expect(limpio(fila.textContent)).toContain('vence US$ 60 · en Kuotta');
  });
  it('si igual hay una cuota cargada en LD, se ve', () => {
    poner([alquilado, enKuotta()], [cuota('k', 20)]);
    expect(semana()).toContain('Cuotas cobradas en LDUS$ 20');
  });
  it('los totales de Kuotta cargados a mano no entran en estos números', () => {
    const sin = [semana(), indicador('Falta cobrar de financiados')];
    poner([alquilado, enKuotta({ kuotta: { cobrado: 100, falta: 5900, moneda: 'USD', fecha: '2026-12-30', choferId: 'beto' } })]);
    expect([semana(), indicador('Falta cobrar de financiados')]).toEqual(sin);
  });
});

it('con los pagos en LD: cobrado de lo que vence, y el saldo total del contrato', () => {
  poner([alquilado, enLD()], [cuota('l', 50)]);
  const t = semana();
  expect(t).toContain('CuotasUS$ 50 de US$ 50'); expect(t).not.toContain('Kuotta');
  const s = indicador('Falta cobrar de financiados');
  expect(s).toContain('US$ 4.950'); expect(s).toContain('Total de los contratos, no solo esta semana'); expect(s).not.toContain('Kuotta');
});
it('con los dos casos, separa lo que se cobra en Kuotta', () => {
  poner([alquilado, enKuotta(), enLD()]);
  expect(metaSemanal()).toMatchObject({ esperadoUSD: 110, enKuottaUSD: 60, cobradoUSD: 0 });
  const t = semana();
  expect(t).toContain('Cuotas que vencenUS$ 110'); expect(t).toContain('Cuotas cobradas en LDUS$ 0');
  expect(t).toContain('De esas cuotas, US$ 60 se cobran en Kuotta: esos pagos no se suman acá.');
  const s = indicador('Falta cobrar de financiados');
  expect(s).toContain('US$ 5.000'); expect(s).toContain('Sin contar 1 auto que se cobra en Kuotta');
});
it('con los pagos en LD pero sin la fecha de inicio dice que no hay dato', () => {
  poner([enLD({ inicio: '' })]);
  expect(indicador('Falta cobrar de financiados')).toBe('Sin datoFalta cobrar de financiados1 auto sin saldo calculado en LD');
});
it('sin financiados no habla de cuotas ni de Kuotta', () => {
  poner([alquilado]);
  expect(semana()).not.toMatch(/cuota|Kuotta/i); expect(indicador('Falta cobrar de financiados')).toBe('US$ 0Falta cobrar de financiados');
  expect(indicador('Esperado por semana')).not.toContain('cuotas');
});
