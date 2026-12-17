import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { alerts } from '../src/calc.js';
import { snooze } from '../src/snooze.js';
import { estadoSeguro } from '../src/forms/seguros.js';

describe('seguros', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 17, 12));
    localStorage.clear();
    S.payments = []; S.depositos = []; S.gastos = []; S.multas = []; S.drivers = []; S.recordatorios = []; S.mantenimientos = []; S.siniestros = [];
    S.cars = [
      { id: 'c1', patente: 'AF127DW', tipo: 'disponible', seguro: '2026-11-28', seguroPaga: 'chofer' },
      { id: 'c2', patente: 'AA137EV', tipo: 'disponible' },
      { id: 'c3', patente: 'LNS037', tipo: 'disponible' },
    ];
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());
  it('un solo aviso para los autos sin fecha de seguro', () => {
    const a = alerts().find(x => x.key === 'flota:sinseguro');
    expect(a.t).toBe('AA137EV, LNS037');
  });
  it('un seguro vencido no se esconde con un "Resuelto" largo, pero sí 1 día', () => {
    snooze('car:c1:seguro', 30); tocarDatos();
    expect(alerts().some(x => x.key === 'car:c1:seguro')).toBe(true);
    snooze('car:c1:seguro', 1); tocarDatos();
    expect(alerts().some(x => x.key === 'car:c1:seguro')).toBe(false);
  });
  it('estado de cada seguro', () => {
    expect(estadoSeguro(S.cars[0]).t).toBe('Vencido hace 19 d');
    expect(estadoSeguro(S.cars[1]).t).toBe('Sin fecha');
  });
});
