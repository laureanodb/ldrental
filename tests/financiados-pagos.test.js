import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, driverDebt, alerts, cronogramaCuotas, badgeEstadoPago } from '../src/calc.js';
import { registraPagosEnApp, siguePagosEnApp } from '../src/financiados.js';
import { listAutos } from '../src/views/autos.js';
import { viewCobros } from '../src/views/cobros.js';

describe('financiados: pagos en otra app', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 22, 12)); // domingo 22/11/2026
    S.payments = []; S.depositos = []; S.multas = []; S.siniestros = []; S.gastos = []; S.mantenimientos = [];
    S.drivers = [{ id: 'd1', nombre: 'Ana' }];
    S.recordatorios = []; S.proveedores = []; S.repuestos = [];
  });
  afterEach(() => vi.useRealTimers());

  const financiado = extra => ({
    id: 'cF', patente: 'FIN 001', tipo: 'financiado', choferId: 'd1', monto: 100, cuotas: 80,
    total: 8000, inicio: '2026-11-02', ...extra,
  });
  const alquilado = extra => ({
    id: 'cA', patente: 'ALQ 001', tipo: 'alquiler', choferId: 'd1', monto: 300000, inicio: '2026-11-02', ...extra,
  });

  it('sin el campo, un financiado no genera deuda aunque no haya cobros', () => {
    S.cars = [financiado()]; tocarDatos();
    const r = calc(S.cars[0]);
    expect(registraPagosEnApp(S.cars[0])).toBe(false);
    expect(r.debt).toBe(0);
    expect(r.late).toBe(0);
    expect(r.due).toBe(0);
    expect(r.sinSeguimientoPagos).toBe(true);
    expect(r.weeks).toBe(3);
    expect(driverDebt('d1')).toBe(0);
  });

  it('los cobros ya cargados no se tocan y siguen en paid', () => {
    S.cars = [financiado()];
    S.payments = [{ id: 'p1', carId: 'cF', tipo: 'cuota', monto: 100, fecha: '2026-11-03' }];
    tocarDatos();
    expect(calc(S.cars[0]).paid).toBe(100);
    expect(calc(S.cars[0]).debt).toBe(0);
    expect(S.payments).toHaveLength(1);
  });

  it('un alquilado sigue debiendo igual que siempre', () => {
    S.cars = [alquilado()]; tocarDatos();
    const r = calc(S.cars[0]);
    expect(siguePagosEnApp(S.cars[0])).toBe(true);
    // Se cobra los miércoles la semana que pasó: 4/11 (3 días desde el lunes 2/11), 11/11 y 18/11.
    expect(r.weeks).toBe(3);
    expect(r.debt).toBe(128571 + 600000);
  });

  it('con el tilde prendido y sin fecha, cuenta desde el inicio', () => {
    S.cars = [financiado({ registrarPagosEnApp: true })]; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(300);
  });

  it('con fecha, solo cuentan las cuotas de ese día en adelante', () => {
    S.cars = [financiado({ registrarPagosEnApp: true, registrarPagosDesde: '2026-11-16' })];
    S.payments = [{ id: 'p0', carId: 'cF', tipo: 'cuota', monto: 100, fecha: '2026-11-10' }];
    tocarDatos();
    // Cuotas el 2, 9 y 16: solo entra la del 16. El cobro del 10 no se descuenta.
    expect(calc(S.cars[0]).due).toBe(100);
    expect(calc(S.cars[0]).paid).toBe(0);
    expect(calc(S.cars[0]).debt).toBe(100);
  });

  it('un cobro desde la fecha sí baja la deuda', () => {
    S.cars = [financiado({ registrarPagosEnApp: true, registrarPagosDesde: '2026-11-16' })];
    S.payments = [{ id: 'p1', carId: 'cF', tipo: 'cuota', monto: 100, fecha: '2026-11-16' }];
    tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(0);
  });

  it('no arma avisos de atraso ni de cobro semanal para un financiado sin seguimiento', () => {
    S.cars = [financiado()]; tocarDatos();
    const A = alerts();
    expect(A.some(a => /debe|deuda|atras|cobro/i.test((a.sub || '') + ' ' + (a.t || '')))).toBe(false);
  });

  it('el cronograma no marca cuotas atrasadas si no se registran pagos acá', () => {
    S.cars = [financiado()]; tocarDatos();
    const C = cronogramaCuotas(S.cars[0]);
    expect(C.length).toBe(80);
    expect(C.some(x => x.estado === 'atrasada' || x.estado === 'pagada')).toBe(false);
  });

  it('en Autos y Cobros no aparece "Debe" ni "Al día" para el financiado sin seguimiento', () => {
    S.cars = [financiado(), alquilado()]; tocarDatos();
    expect(badgeEstadoPago(S.cars[0], calc(S.cars[0]))).toMatch(/Financiado/);
    const htmlAutos = listAutos();
    expect(htmlAutos).toMatch(/FIN 001/);
    expect(htmlAutos).not.toMatch(/Debe US\$/);
    const htmlCobros = viewCobros();
    expect(htmlCobros).toMatch(/pagos se siguen en otra app/);
    expect(htmlCobros).toMatch(/ALQ 001/);
    expect(htmlCobros).toMatch(/Debe/);
  });
});
