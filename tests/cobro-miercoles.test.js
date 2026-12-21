import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, deudaPorTipo } from '../src/calc.js';
import { vencimientosAlquiler, proximoCobro } from '../supabase/functions/_shared/tarifas.js';

// Los choferes pagan los miércoles la semana que pasó. La semana adelantada es una garantía.
describe('alquiler: cobro de los miércoles por semana vencida', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 21, 12)); // lunes 21/12/2026
    S.payments = []; S.depositos = []; S.multas = []; S.gastos = [];
    S.drivers = [{ id: 'edwin', nombre: 'Edwin Alexander Yriarte' }];
  });
  afterEach(() => vi.useRealTimers());

  it('OOK915 (Edwin): arrancó el jueves 26/11 y pagó el 2/12 y el 9/12 → debe solo la semana del 16/12', () => {
    S.cars = [{ id: 'ook', patente: 'OOK915', tipo: 'alquiler', choferId: 'edwin', inicio: '2026-11-26', monto: 330000 }];
    S.payments = [
      { id: 'p1', carId: 'ook', choferId: 'edwin', tipo: 'alquiler', monto: 330000, fecha: '2026-12-02' },
      { id: 'p2', carId: 'ook', choferId: 'edwin', tipo: 'alquiler', monto: 330000, fecha: '2026-12-09' },
    ];
    // 50.000 a cuenta de la semana adelantada: queda como garantía, no baja la deuda de la semana.
    S.depositos = [{ id: 'd1', driverId: 'edwin', tipo: 'semana_adelantada', monto: 50000, fecha: '2026-12-14' }];
    tocarDatos();
    const c = S.cars[0];
    expect(vencimientosAlquiler(c, '2026-12-21').map(v => v.fecha)).toEqual(['2026-12-02', '2026-12-09', '2026-12-16']);
    const r = calc(c);
    expect(r.weeks).toBe(3);
    expect(r.due).toBe(990000);
    expect(r.debt).toBe(330000);
    expect(r.adelantoAplicado).toBe(0);
    expect(r.late).toBe(1);
    expect(deudaPorTipo('edwin').alquiler).toBe(330000);
  });

  it('la semana en curso no se debe hasta el miércoles', () => {
    S.cars = [{ id: 'x', tipo: 'alquiler', choferId: 'edwin', inicio: '2026-12-17', monto: 330000 }]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(0);
    expect(proximoCobro('2026-12-21')).toBe('2026-12-23');
    expect(proximoCobro('2026-12-23')).toBe('2026-12-23');
  });

  it('la primera semana se cobra por los días (AD059EO arrancó un miércoles: 8 días)', () => {
    const c = { id: 'ad', tipo: 'alquiler', inicio: '2026-10-28', monto: 330000 };
    const V = vencimientosAlquiler(c, '2026-11-05');
    expect(V).toEqual([{ fecha: '2026-11-04', dias: 8, monto: Math.round(330000 * 8 / 7) }]);
    // Arranca un lunes: el miércoles cobra 3 días.
    expect(vencimientosAlquiler({ inicio: '2026-11-30', monto: 350000 }, '2026-12-02')[0]).toMatchObject({ dias: 3, monto: 150000 });
  });

  it('cada miércoles se cobra con la tarifa vigente ese día (AA199WE: 380.000 desde el 18/11)', () => {
    const c = { tipo: 'alquiler', inicio: '2026-11-05', monto: 380000, tarifasInicio: '2026-11-05', tarifas: [{ desde: '2026-11-05', monto: 350000 }, { desde: '2026-11-18', monto: 380000 }] };
    expect(vencimientosAlquiler(c, '2026-11-25').map(v => v.monto)).toEqual([350000, 380000, 380000]);
  });

  it('los financiados no cambian', () => {
    S.cars = [{ id: 'f', tipo: 'financiado', choferId: 'edwin', inicio: '2026-11-26', monto: 100, cuotas: 80, total: 8000 }]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(0);
  });
});
