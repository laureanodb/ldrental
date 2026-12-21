import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { claseAtraso, multasPendientesChofer } from '../src/calc.js';
import { mensajeRecordatorio } from '../src/recordatorio-wa.js';
import { iniciales } from '../src/avatar.js';

describe('formato: deuda por atraso, recordatorio e iniciales', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12)); S.payments = []; S.depositos = []; S.multas = []; });
  afterEach(() => vi.useRealTimers());
  it('color de la pastilla Debe según semanas de atraso', () => {
    expect(claseAtraso(1)).toBe('amarillo');
    expect(claseAtraso(2)).toBe('amarillo');
    expect(claseAtraso(3)).toBe('naranja');
    expect(claseAtraso(4)).toBe('naranja');
    expect(claseAtraso(5)).toBe('bad');
  });
  it('el recordatorio trae deuda, semanas de atraso y el link al portal', () => {
    S.drivers = [{ id: 'd1', nombre: 'Rodman Izquierdo', tel: '11 5555-1234', portalToken: 'tok' }];
    S.cars = [{ id: 'c1', patente: 'AB123CD', tipo: 'alquiler', choferId: 'd1', monto: 300000, inicio: '2026-11-12' }];
    tocarDatos();
    const t = mensajeRecordatorio(S.drivers[0], S.cars[0]);
    expect(t).toContain('Hola Rodman');
    expect(t).toContain('$ 1.200.000');
    expect(t).toMatch(/\d semanas de atraso/);
    expect(t).toContain('#/portal/d1/tok');
  });
  it('las multas ya sumadas a la deuda o cobradas del depósito no se cuentan dos veces', () => {
    S.drivers = [{ id: 'd1', nombre: 'Ana' }]; S.cars = [];
    S.multas = [
      { id: 'm1', choferId: 'd1', estado: 'pendiente', monto: 100 },
      { id: 'm2', choferId: 'd1', estado: 'pendiente', monto: 200, descontada: true },
      { id: 'm3', choferId: 'd1', estado: 'vencida', monto: 300, descontadaDeposito: true },
      { id: 'm4', choferId: 'd1', estado: 'pagada', monto: 400 },
    ];
    tocarDatos();
    expect(multasPendientesChofer('d1')).toBe(100);
  });
  it('iniciales', () => { expect(iniciales('Rodman Izquierdo')).toBe('RI'); expect(iniciales('')).toBe('?'); });
});
