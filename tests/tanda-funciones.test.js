import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { propuestaAsignacion } from '../src/forms/asignar-multas.js';
import { autosParados } from '../src/forms/autos-parados.js';

describe('multas al chofer y autos parados', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12)); S.payments = []; S.depositos = []; S.siniestros = []; });
  afterEach(() => vi.useRealTimers());
  it('propone el chofer que tenía el auto ese día; las demás quedan para asignar a mano', () => {
    S.drivers = [{ id: 'd1', nombre: 'Ana' }, { id: 'd2', nombre: 'Beto' }];
    S.cars = [{ id: 'c1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'd2', inicio: '2026-06-01', historialChoferes: [{ choferId: 'd1', desde: '2025-01-01', hasta: '2026-05-31' }, { choferId: 'd2', desde: '2026-06-01' }] }];
    S.multas = [
      { id: 'm1', carId: 'c1', fecha: '2025-08-10', estado: 'pendiente', monto: 100 },
      { id: 'm2', carId: 'c1', fecha: '2026-09-10', estado: 'pagada', monto: 200 },
      { id: 'm3', carId: 'c1', fecha: '2024-01-10', estado: 'pendiente', monto: 300 },
      { id: 'm4', carId: 'c1', fecha: '2026-09-11', estado: 'pendiente', monto: 400, choferId: 'd1' },
    ];
    tocarDatos();
    const p = propuestaAsignacion();
    expect(p.sin.map(m => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(p.det.map(x => [x.m.id, x.choferId])).toEqual([['m1', 'd1'], ['m2', 'd2']]);
    expect(p.nodet.map(x => x.m.id)).toEqual(['m3']);
  });
  it('autos parados: días sin chofer y lo que se deja de cobrar', () => {
    S.drivers = [{ id: 'd1', nombre: 'Ana' }];
    S.cars = [
      { id: 'c1', patente: 'AA', tipo: 'disponible', disponibleDesde: '2026-12-01', valorSemanal: 70000 },
      { id: 'c2', patente: 'BB', tipo: 'alquiler', choferId: 'd1', monto: 300000, inicio: '2026-11-01' },
      { id: 'c3', patente: 'CC', tipo: 'taller', historialTaller: [{ desde: '2026-12-08' }], historialChoferes: [{ choferId: 'd1', desde: '2026-01-01', hasta: '2026-12-05' }] },
    ];
    tocarDatos();
    const L = autosParados();
    expect(L.map(x => x.c.id)).toEqual(['c1', 'c3']);
    expect(L[0].dias).toBe(14);
    expect(L[0].perdido).toBe(140000);
    expect(L[1].desde).toBe('2026-12-08');
  });
});
