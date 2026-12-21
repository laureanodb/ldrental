import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { deudaPorTipo, driverDebt, otrasPendiente, textoDesglose, saldosCuenta } from '../src/calc.js';

describe('deuda del chofer por tipo', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12));
    S.payments = []; S.depositos = []; S.gastos = []; S.multas = [];
    S.drivers = [{ id: 'd1', nombre: 'Ana', adelantos: [{ id: 'a1', fecha: '2026-12-01', monto: 50000 }], cargosOtros: [{ id: 'o1', fecha: '2026-12-02', monto: 80000, concepto: 'Daños al auto' }] }];
    S.cars = [{ id: 'c1', patente: 'AA', tipo: 'alquiler', choferId: 'd1', monto: 300000, inicio: '2026-11-26' }]; // jueves: vencieron los miércoles 2/12 y 9/12
    S.multas = [{ id: 'm1', carId: 'c1', choferId: 'd1', estado: 'pendiente', monto: 40000 }, { id: 'm2', carId: 'c1', choferId: 'd1', estado: 'pendiente', monto: 99999, descontada: true }];
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());
  it('suma cada concepto una sola vez', () => {
    const t = deudaPorTipo('d1');
    expect(t.alquiler).toBe(600000);
    expect(t.multas).toBe(40000);
    expect(t.adelantos).toBe(50000);
    expect(t.otras).toBe(80000);
    expect(t.ars).toBe(770000);
    expect(driverDebt('d1')).toBe(770000);
    expect(saldosCuenta('d1').ars).toBe(770000);
    expect(textoDesglose(t)).toBe('Alquiler $ 600.000 · Multas $ 40.000 · Adelantos $ 50.000 · Cuotas / otras $ 80.000');
  });
  it('lo cobrado como "Otras deudas" baja las otras, no el alquiler', () => {
    S.payments = [{ id: 'p1', carId: 'c1', choferId: 'd1', tipo: 'cargo', monto: 30000, fecha: '2026-12-10' }];
    tocarDatos();
    expect(otrasPendiente('d1')).toBe(50000);
    expect(deudaPorTipo('d1').alquiler).toBe(600000);
  });
});

describe('atraso de cada tipo de deuda', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12));
    S.payments = []; S.depositos = []; S.gastos = [];
    S.cars = [];
    S.drivers = [{ id: 'd1', nombre: 'Ana',
      adelantos: [{ id: 'a1', fecha: '2026-10-01', monto: 30000 }, { id: 'a2', fecha: '2026-11-17', monto: 50000 }, { id: 'a3', fecha: '2026-11-20', monto: -30000 }],
      cargosOtros: [{ id: 'o1', fecha: '2026-12-01', monto: 80000, vence: '2026-12-29' }] }];
    S.multas = [
      { id: 'm1', choferId: 'd1', estado: 'pendiente', monto: 100, fecha: '2026-09-01', fechaLimitePago: '2026-11-10' },
      { id: 'm2', choferId: 'd1', estado: 'pendiente', monto: 200, fecha: '2025-01-01', fechaLimitePago: '2025-02-01', asignadaPorFecha: '2026-12-15' },
    ];
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());
  it('multas desde su vencimiento o desde que se asignaron; adelantos con lo devuelto cubriendo lo más viejo; otras desde la fecha para cobrar', () => {
    const t = deudaPorTipo('d1');
    expect(t.atraso.multas).toBe(5); // la más vieja vence el 10/11 (la otra se asignó hoy)
    expect(t.atraso.adelantos).toBe(4); // lo devuelto cubre el del 1/10; queda el del 17/11
    expect(t.atraso.otras).toBe(0); // se cobra el 29/12
    expect(t.late).toBe(5);
    expect(textoDesglose(t, true)).toBe('Multas $ 300 (5 sem.) · Adelantos $ 50.000 (4 sem.) · Cuotas / otras $ 80.000');
  });
});
