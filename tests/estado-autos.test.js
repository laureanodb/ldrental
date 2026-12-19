import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { saludDeDatos, activeCars } from '../src/calc.js';
import { combinar } from '../src/conflictos.js';

describe('estado de los autos coherente con el chofer', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 17, 12));
    S.payments = []; S.depositos = []; S.gastos = [];
    S.drivers = [{ id: 'd1', nombre: 'Ana' }, { id: 'd2', nombre: 'Beto', inactivo: true }];
    S.cars = [
      { id: 'c1', patente: 'AA137EV', tipo: 'disponible', choferId: 'd1' },
      { id: 'c2', patente: 'AF388HX', tipo: 'financiado', choferId: '' },
      { id: 'c3', patente: 'LHD404', tipo: 'alquiler', choferId: 'd1', monto: 0, inicio: '' },
      { id: 'c4', patente: 'OOK915', tipo: 'disponible', choferId: '' },
      { id: 'c5', patente: 'VEND1', tipo: 'alquiler', choferId: 'd1', vendido: true },
      { id: 'c6', patente: 'INAC1', tipo: 'alquiler', choferId: 'd2', monto: 1, inicio: '2026-12-01' },
      { id: 'c7', patente: 'BAJA1', tipo: 'baja' },
    ];
    S.multas = [{ id: 'm1', carId: 'c4', fecha: '2026-11-20', monto: 1, estado: 'pendiente' }];
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());
  it('Salud de los datos avisa cada contradicción', () => {
    const t = saludDeDatos().filter(x => x.grupo === 'estado').map(x => x.texto).join('\n');
    expect(t).toContain('AA137EV: figura Disponible pero tiene chofer asignado (Ana)');
    expect(t).toContain('AF388HX: figura Financiado pero no tiene comprador asignado');
    expect(t).toContain('LHD404: contrato sin monto ni fecha de inicio');
    expect(t).toContain('OOK915: figura Disponible sin chofer pero tiene una multa reciente');
    expect(t).toContain('VEND1: está vendido pero sigue con chofer (Ana)');
    expect(t).toContain('INAC1: asignado a Beto, que está inactivo');
  });
  it('los dados de baja no cuentan en la flota activa', () => {
    expect(activeCars().map(c => c.id)).not.toContain('c7');
  });
  it('al combinar cambios, estado y chofer van juntos', () => {
    const base = { id: 'x', tipo: 'alquiler', choferId: 'd1', notas: '' };
    const mio = { id: 'x', tipo: 'disponible', choferId: '', notas: '' };
    const servidor = { id: 'x', tipo: 'alquiler', choferId: 'd2', notas: 'nota' };
    const r = combinar(servidor, mio, base);
    expect([r.tipo, r.choferId, r.notas]).toEqual(['disponible', '', 'nota']);
  });
});
