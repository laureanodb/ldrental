import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, driverDebt } from '../src/calc.js';
import { tarifasContrato, tarifaEnFecha, esperadoPorTramos, agregarTarifa, camposPorMontoEditado } from '../supabase/functions/_shared/tarifas.js';

// AA199WE: 350.000 desde el inicio y 380.000 desde el 18/11/2026. Hoy: miércoles 2/12/2026.
const base = extra => ({ id: 'aa', patente: 'AA199WE', tipo: 'alquiler', choferId: 'd1', inicio: '2026-10-02', monto: 380000, ...extra });
const conTramos = extra => base({ tarifasInicio: '2026-10-02', tarifas: [{ desde: '2026-10-02', monto: 350000 }, { desde: '2026-11-18', monto: 380000 }], ...extra });

describe('tarifa semanal por tramos', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 2, 12));
    S.payments = []; S.depositos = []; S.multas = []; S.drivers = [{ id: 'd1', nombre: 'Chofer' }]; S.cars = [];
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());

  it('sin lista de tarifas vale el monto para todas las semanas (igual que antes)', () => {
    const c = base();
    expect(tarifasContrato(c)).toEqual([{ desde: '2026-10-02', monto: 380000 }]);
    expect(esperadoPorTramos(c, 9)).toBe(9 * 380000);
    S.cars = [c]; tocarDatos();
    // Cobro de los miércoles: 7/10 (6 días, proporcional) y 8 semanas más hasta el 2/12.
    expect(calc(c).due).toBe(325714 + 8 * 380000);
  });

  it('un cambio a mitad de la asignación: cada semana con la tarifa vigente ese día', () => {
    const c = conTramos();
    // Semanas que empiezan: 2/10, 9/10, 16/10, 23/10, 30/10, 6/11, 13/11 (350.000) y 20/11, 27/11 (380.000).
    expect(tarifaEnFecha(c, '2026-11-13')).toBe(350000);
    expect(tarifaEnFecha(c, '2026-11-18')).toBe(380000);
    expect(tarifaEnFecha(c, '2026-11-20')).toBe(380000);
    expect(esperadoPorTramos(c, 9)).toBe(7 * 350000 + 2 * 380000);
    S.cars = [c]; tocarDatos();
    const r = calc(c);
    // Miércoles vencidos: 7/10 (6 días a 350.000 = 300.000), 14/10 al 11/11 (5 a 350.000) y 18/11, 25/11 y 2/12 (3 a 380.000).
    expect(r.weeks).toBe(9);
    expect(r.due).toBe(300000 + 5 * 350000 + 3 * 380000);
  });

  it('los cobros se descuentan igual que siempre', () => {
    const c = conTramos();
    S.cars = [c];
    S.payments = [{ id: 'p1', carId: 'aa', choferId: 'd1', tipo: 'alquiler', monto: 2450000, fecha: '2026-11-15' }];
    tocarDatos();
    expect(calc(c).debt).toBe(3190000 - 2450000);
    expect(driverDebt('d1')).toBe(740000);
  });

  it('la lista vale solo para su contrato: si cambia el inicio, vuelve a valer el monto', () => {
    const c = conTramos({ inicio: '2026-11-25', monto: 400000 });
    expect(tarifasContrato(c)).toEqual([{ desde: '2026-11-25', monto: 400000 }]);
  });

  it('agregar una tarifa no pisa las anteriores; la misma fecha corrige', () => {
    const c = base();
    const a = agregarTarifa(c, 350000, '2026-10-02', '2026-12-02');
    expect(a.tarifas).toEqual([{ desde: '2026-10-02', monto: 350000 }]);
    const c2 = Object.assign({}, c, a);
    const b = agregarTarifa(c2, 380000, '2026-11-18', '2026-12-02');
    expect(b.tarifas).toEqual([{ desde: '2026-10-02', monto: 350000 }, { desde: '2026-11-18', monto: 380000 }]);
    expect(b.monto).toBe(380000);
    // Una tarifa futura no cambia lo que rige hoy.
    const c3 = Object.assign({}, c2, b);
    const f = agregarTarifa(c3, 420000, '2027-01-10', '2026-12-02');
    expect(f.tarifas).toHaveLength(3);
    expect(f.monto).toBe(380000);
  });

  it('editar el monto en el formulario: con una sola tarifa corrige todo; con cambios rige desde hoy', () => {
    const una = base({ tarifasInicio: '2026-10-02', tarifas: [{ desde: '2026-10-02', monto: 380000 }] });
    expect(camposPorMontoEditado(una, Object.assign({}, una, { monto: 390000 }), '2026-12-02').tarifas).toEqual([{ desde: '2026-10-02', monto: 390000 }]);
    const varias = conTramos();
    const r = camposPorMontoEditado(varias, Object.assign({}, varias, { monto: 400000 }), '2026-12-02');
    expect(r.tarifas.map(t => t.monto)).toEqual([350000, 380000, 400000]);
    // Sin lista propia o con otro contrato, no hace nada.
    expect(camposPorMontoEditado(base(), Object.assign({}, base(), { monto: 1 }), '2026-12-02')).toEqual({});
    expect(camposPorMontoEditado(varias, Object.assign({}, varias, { choferId: 'otro', monto: 1 }), '2026-12-02')).toEqual({});
  });

  it('los financiados no cambian (siguen sin deuda, PR #12)', () => {
    const f = { id: 'f', tipo: 'financiado', choferId: 'd1', inicio: '2026-10-02', monto: 100, cuotas: 80, total: 8000, tarifasInicio: '2026-10-02', tarifas: [{ desde: '2026-10-02', monto: 1 }] };
    S.cars = [f]; tocarDatos();
    expect(calc(f).debt).toBe(0);
  });
});
