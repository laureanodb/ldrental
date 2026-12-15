import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { planAplicacion, itemsDeuda } from '../src/cobro-aplicar.js';

describe('cobro aplicado a multas, adelantos y otras deudas', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12));
    S.payments = []; S.depositos = []; S.gastos = [];
    S.drivers = [{ id: 'd1', nombre: 'Ana', adelantos: [{ id: 'a1', fecha: '2026-11-20', monto: 50000 }], cargosOtros: [{ id: 'o1', fecha: '2026-12-02', monto: 80000 }] }];
    S.cars = [{ id: 'c1', patente: 'AA', tipo: 'alquiler', choferId: 'd1', monto: 300000, inicio: '2026-12-08' }];
    S.multas = [{ id: 'm1', carId: 'c1', choferId: 'd1', estado: 'pendiente', monto: 40000, fecha: '2026-10-01' }, { id: 'm2', carId: 'c1', choferId: 'd1', estado: 'vencida', monto: 70000, fecha: '2026-12-10' }];
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());
  it('ordena lo que debe de lo más viejo a lo más nuevo', () => {
    expect(itemsDeuda(S.cars[0]).map(x => x.kind)).toEqual(['multa', 'adelanto', 'cargo', 'alquiler', 'multa']);
  });
  it('automático: lo más viejo primero; lo que sobra va al alquiler', () => {
    const pl = planAplicacion(S.cars[0], 1000000, 'auto');
    expect(pl.partes.map(p => [p.kind, p.monto])).toEqual([['multa', 110000], ['adelanto', 50000], ['cargo', 80000], ['alquiler', 760000]]);
    expect(pl.sobra).toBe(0);
  });
  it('automático con poca plata: las multas se pagan enteras', () => {
    const pl = planAplicacion(S.cars[0], 60000, 'auto');
    expect(pl.partes.map(p => [p.kind, p.monto])).toEqual([['multa', 40000], ['adelanto', 20000]]);
  });
  it('solo multas: si sobra, lo avisa', () => {
    const pl = planAplicacion(S.cars[0], 150000, 'multa');
    expect(pl.partes[0].multaIds).toEqual(['m1', 'm2']);
    expect(pl.sobra).toBe(40000);
  });
});
