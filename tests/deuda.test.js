import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc } from '../src/calc.js';

// La cuenta más importante de la app: cuánto debe cada chofer.
describe('deuda de un alquiler semanal', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 22, 12)); // domingo 22/11/2026
    S.payments = []; S.depositos = []; S.drivers = [{ id: 'd1', nombre: 'Ana' }];
  });
  afterEach(() => vi.useRealTimers());
  const auto = extra => ({ id: 'c1', tipo: 'alquiler', choferId: 'd1', monto: 300000, inicio: '2026-11-02', ...extra });

  it('cuenta las semanas vencidas: se paga los miércoles la semana que pasó', () => {
    S.cars = [auto()]; tocarDatos();
    const r = calc(S.cars[0]);
    // Lunes 2/11 → miércoles 4/11 (3 días: proporcional), 11/11 y 18/11.
    expect(r.weeks).toBe(3);
    expect(r.due).toBe(128571 + 600000);
    expect(r.debt).toBe(728571);
  });
  it('descuenta los pagos de alquiler desde el inicio', () => {
    S.cars = [auto()];
    S.payments = [
      { id: 'p1', carId: 'c1', tipo: 'alquiler', monto: 300000, fecha: '2026-11-03' },
      { id: 'p2', carId: 'c1', tipo: 'alquiler', monto: 300000, fecha: '2026-11-10' },
      { id: 'p3', carId: 'c1', tipo: 'alquiler', monto: 999999, fecha: '2026-10-01' }, // de antes del contrato: no cuenta
      { id: 'p4', carId: 'c1', tipo: 'multa', monto: 50000, fecha: '2026-11-12' }, // otro concepto: no cuenta
    ];
    tocarDatos();
    const r = calc(S.cars[0]);
    expect(r.paid).toBe(600000);
    expect(r.debt).toBe(128571);
    expect(r.late).toBeCloseTo(0.43, 2);
  });
  it('suma la deuda inicial y resta los ajustes', () => {
    S.cars = [auto({ deudaInicial: 100000, ajustesDeuda: [{ monto: 50000 }] })]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(728571 + 100000 - 50000);
  });
  it('nunca da deuda negativa', () => {
    S.cars = [auto()]; S.payments = [{ id: 'p1', carId: 'c1', tipo: 'alquiler', monto: 5000000, fecha: '2026-11-03' }]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(0);
  });
  it('un contrato que todavía no empezó no debe nada', () => {
    S.cars = [auto({ inicio: '2026-12-01' })]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(0);
  });
  it('un auto sin contrato no debe nada', () => {
    S.cars = [auto({ tipo: 'disponible' })]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(0);
  });
});

import { kmHistorialAjustado, motivoKmRaro } from '../src/km.js';
describe('kilometraje', () => {
  it('una corrección no cuenta como km recorridos', () => {
    const c = { kmHistorial: [{ fecha: '2026-10-30', km: 1000 }, { fecha: '2026-11-05', km: 115174, correccion: true }, { fecha: '2026-12-13', km: 120174 }] };
    const A = kmHistorialAjustado(c);
    expect(A[A.length - 1].km - A[0].km).toBe(5000);
    expect(A[A.length - 1].kmReal).toBe(120174);
  });
  it('avisa saltos imposibles y km que baja', () => {
    expect(motivoKmRaro({ fecha: '2026-10-30', km: 1000 }, 115174, '2026-12-13')).toMatch(/serían 114\.174 km en 44 días/);
    expect(motivoKmRaro({ fecha: '2026-10-30', km: 50000 }, 49000, '2026-12-13')).toMatch(/baja/);
    expect(motivoKmRaro({ fecha: '2026-12-06', km: 50000 }, 51500, '2026-12-13')).toBe('');
  });
});

import { driverScore } from '../src/calc.js';
describe('puntualidad', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 13, 12)); S.depositos = []; S.drivers = [{ id: 'd1', nombre: 'Ana' }]; });
  afterEach(() => vi.useRealTimers());
  it('sin cobros cargados es "sin datos", no 0%', () => {
    S.cars = [{ id: 'c1', tipo: 'alquiler', choferId: 'd1', monto: 190000, inicio: '2026-10-30' }]; S.payments = []; tocarDatos();
    expect(driverScore('d1')).toBe(null);
  });
  it('con cobros sí se calcula', () => {
    S.cars = [{ id: 'c1', tipo: 'alquiler', choferId: 'd1', monto: 190000, inicio: '2026-10-30' }];
    S.payments = [{ id: 'p1', carId: 'c1', tipo: 'alquiler', monto: 190000 * 7, fecha: '2026-12-01' }]; tocarDatos();
    expect(driverScore('d1')).toBe(100);
  });
});

import { esperadoSinCorte } from '../src/calc.js';
describe('poner la deuda en cero (corte)', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 16, 12)); S.depositos = []; S.drivers = [{ id: 'd1', nombre: 'Ana' }]; });
  afterEach(() => vi.useRealTimers());
  const auto = extra => ({ id: 'c1', tipo: 'alquiler', choferId: 'd1', monto: 190000, inicio: '2026-10-30', ...extra });
  it('queda en cero el día del corte y no cuenta cobros ni ajustes anteriores', () => {
    S.cars = [auto({ ajustesDeuda: [{ fecha: '2026-11-10', monto: -50000 }] })];
    S.payments = [{ id: 'p0', carId: 'c1', tipo: 'alquiler', monto: 100000, fecha: '2026-11-05' }]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBeGreaterThan(0);
    S.cars = [Object.assign({}, S.cars[0], { corteDeuda: { fecha: '2026-12-16', inicio: '2026-10-30', esperado: esperadoSinCorte(S.cars[0]) } })]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(0);
  });
  it('después del corte suma cada semana y resta los cobros nuevos', () => {
    const c0 = auto(); S.cars = [c0]; S.payments = []; tocarDatos();
    const corte = { fecha: '2026-12-16', inicio: '2026-10-30', esperado: esperadoSinCorte(c0) };
    vi.setSystemTime(new Date(2026, 11, 20, 12)); // 4 días después: todavía no venció ninguna semana nueva
    S.cars = [Object.assign({}, c0, { corteDeuda: corte })]; S.payments = []; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(0);
    vi.setSystemTime(new Date(2026, 11, 24, 12)); // el miércoles 23/12 venció la semana que pasó
    S.cars = [Object.assign({}, c0, { corteDeuda: corte })];
    S.payments = [{ id: 'p1', carId: 'c1', tipo: 'alquiler', monto: 90000, fecha: '2026-12-23' }]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(100000);
  });
  it('si cambia el contrato (otro inicio), el corte deja de aplicarse', () => {
    S.cars = [auto({ inicio: '2026-12-10', corteDeuda: { fecha: '2026-12-01', inicio: '2026-10-30', esperado: 9999999 } })]; S.payments = []; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(190000);
  });
});
