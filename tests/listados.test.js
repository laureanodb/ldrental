import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { faltantesCumplimiento, autosFiltrados } from '../src/views/autos.js';
import { etiquetasChofer } from '../src/views/choferes.js';
import { esMultaVieja, recargoMulta, multasFiltradas, textoResponsable } from '../src/views/multas.js';
import { textoCSV } from '../src/exportar.js';

describe('listados (fase 5)', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12));
    S.payments = []; S.depositos = []; S.multas = []; S.siniestros = [];
    S.drivers = [{ id: 'd1', nombre: 'Ana Pérez' }, { id: 'd2', nombre: 'Beto Gómez' }];
    S.cars = [
      { id: 'c1', patente: 'AB 123 CD', tipo: 'alquiler', choferId: 'd1', monto: 300000, inicio: '2026-12-01', vtv: '2027-05-01', seguro: '2027-03-01' },
      { id: 'c2', patente: 'AF127DW', tipo: 'disponible' },
      { id: 'c3', patente: 'PIB899', tipo: 'taller', historialChoferes: [{ choferId: 'd2', desde: '2025-01-01', hasta: '2025-12-31' }] },
    ];
    Object.assign(ui, { qCars: '', filtroAutoTipo: '', filtroSinLlave: false, showVendidos: false, muQ: '', muAuto: '', muEstado: '', muVieja: false });
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());

  it('cumplimiento: VTV y seguro vigentes cuentan aunque no estén tildados', () => {
    const f = faltantesCumplimiento(S.cars[0]);
    expect(f).not.toContain('VTV vigente');
    expect(f).not.toContain('Seguro vigente');
    expect(f.length).toBe(3);
    expect(faltantesCumplimiento(S.cars[1]).length).toBe(5);
  });
  it('autos: chips por estado y con deuda', () => {
    ui.filtroAutoTipo = 'taller'; expect(autosFiltrados().map(c => c.id)).toEqual(['c3']);
    ui.filtroAutoTipo = 'deuda'; expect(autosFiltrados().map(c => c.id)).toEqual(['c1']);
    ui.filtroAutoTipo = ''; ui.qCars = 'ab123'; expect(autosFiltrados().map(c => c.id)).toEqual(['c1']);
  });
  it('choferes: la primera etiqueta es la más importante', () => {
    const E = etiquetasChofer(S.drivers[0]);
    expect(E[0][1]).toMatch(/^En riesgo · debe /); // 2 semanas atrasadas: riesgo antes que deuda sola
    expect(E.some(x => x[1].startsWith('Papeles 0/'))).toBe(true);
  });
  it('multas: viejas, búsqueda por acta/patente/chofer y recargo', () => {
    S.multas = [
      { id: 'm1', carId: 'c3', fecha: '2025-03-10', monto: 100000, estado: 'pendiente', numeroActa: 'Q-123', fechaLimitePago: '2025-03-20', tipoInfraccion: 'velocidad' },
      { id: 'm2', carId: 'c1', fecha: '2026-12-01', monto: 50000, estado: 'pendiente', choferId: 'd1', fechaLimitePago: '2026-12-20' },
      { id: 'm3', carId: 'c3', fecha: '2024-01-01', monto: 70000, estado: 'pagada' },
    ];
    tocarDatos();
    expect(esMultaVieja(S.multas[0])).toBe(true);
    expect(esMultaVieja(S.multas[1])).toBe(false);
    expect(esMultaVieja(S.multas[2])).toBe(false); // pagada
    ui.muQ = 'q123'; expect(multasFiltradas().map(m => m.id)).toEqual(['m1']);
    ui.muQ = 'pib 899'; expect(multasFiltradas().map(m => m.id).sort()).toEqual(['m1', 'm3']);
    ui.muQ = 'beto'; expect(multasFiltradas().map(m => m.id)).toEqual(['m1']); // m3 es de antes de que lo tuviera
    ui.muQ = ''; ui.muVieja = true; expect(multasFiltradas().map(m => m.id)).toEqual(['m1']);
    expect(textoResponsable(S.multas[0])).toContain('Beto Gómez');
    expect(textoResponsable(S.multas[1])).toBe('Ana Pérez');
    expect(recargoMulta(S.multas[0], '2026-12-15')).toBe(10000);
    expect(recargoMulta(S.multas[1], '2026-12-15')).toBe(0);
  });
  it('CSV con punto y coma, comillas y coma decimal', () => {
    const t = textoCSV(['A', 'B'], [['x "y"', 1.5]]);
    expect(t).toBe('﻿"A";"B"\r\n"x ""y""";1,5');
  });
});
