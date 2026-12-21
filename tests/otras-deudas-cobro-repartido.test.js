import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, deudaPorTipo, otrasPendiente, otrasDeudasDetalle, otrasSaldoTotal, saldoDeposito, saldoSemanaAdelantada } from '../src/calc.js';
import { cuotasDeCargo } from '../supabase/functions/_shared/cuotas-deuda.js';
import { cobroRepartidoForm, guardarCobroRepartido } from '../src/forms/cobro-repartido.js';

// LHD404 (Javier Ioppolo): alquiler aparte y una deuda de 300.000 en 10 cuotas semanales.
describe('cuotas / otras deudas y cobro repartido', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 2, 12)); // 2/12/2026
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
    document.querySelectorAll('.toast').forEach(t => t.remove());
    S.profilesEnabled = false; S.profile = null;
    S.payments = []; S.depositos = []; S.multas = []; S.siniestros = []; S.gastos = [];
    S.drivers = [{ id: 'javier', nombre: 'Javier Ioppolo', cargosOtros: [{ id: 'o1', fecha: '2026-11-04', monto: 300000, concepto: 'Cuotas de algo que debe', cuotas: 10, frecuenciaCuotas: 'semanal' }] }];
    S.cars = [{ id: 'lhd', patente: 'LHD404', tipo: 'alquiler', choferId: 'javier', inicio: '2026-11-19', monto: 250000 }];
    tocarDatos();
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  });
  afterEach(() => vi.useRealTimers());

  it('arma las cuotas con sus fechas', () => {
    const Q = cuotasDeCargo(S.drivers[0].cargosOtros[0]);
    expect(Q).toHaveLength(10);
    expect(Q[0]).toMatchObject({ fecha: '2026-11-04', monto: 30000 });
    expect(Q[4].fecha).toBe('2026-12-02');
    expect(Q.reduce((a, q) => a + q.monto, 0)).toBe(300000);
  });

  it('con cuotas solo se debe lo vencido; el saldo total aparte', () => {
    // Vencidas al 2/12: 4/11, 11/11, 18/11, 25/11 y 2/12 → 5 cuotas.
    expect(otrasPendiente('javier')).toBe(150000);
    expect(otrasSaldoTotal('javier')).toBe(300000);
    const r = otrasDeudasDetalle('javier')[0];
    expect(r).toMatchObject({ cuotas: 10, cuotasVencidas: 5, valorCuota: 30000, debeHoy: 150000, saldo: 300000 });
  });

  it('una deuda sin cuotas se debe entera, como siempre', () => {
    S.drivers[0].cargosOtros = [{ id: 'o2', fecha: '2026-11-30', monto: 80000, vence: '2026-12-29' }]; tocarDatos();
    expect(otrasPendiente('javier')).toBe(80000);
  });

  it('los pagos de otras deudas no bajan el alquiler, ni al revés', () => {
    S.payments = [{ id: 'p1', carId: 'lhd', choferId: 'javier', tipo: 'cargo', monto: 60000, fecha: '2026-11-20' }]; tocarDatos();
    const t = deudaPorTipo('javier');
    expect(t.otras).toBe(90000);
    expect(t.alquiler).toBe(calc(S.cars[0]).debt);
    expect(t.alquiler).toBe(500000); // vencieron los miércoles 25/11 y 2/12, sin tocar
  });

  it('el cobro repartido guarda cada parte en su lugar, con medio y observaciones', async () => {
    cobroRepartidoForm('lhd');
    document.getElementById('cr_alquiler').value = '250000';
    document.getElementById('cr_deposito').value = '100.000';
    document.getElementById('cr_semana').value = '50000';
    document.getElementById('cr_otras').value = '30000';
    document.getElementById('cr_metodo').value = 'transferencia';
    document.getElementById('cr_nota').value = 'Transferencia del viernes';
    await guardarCobroRepartido('lhd');
    const P = S.payments;
    expect(P.map(p => [p.tipo, p.monto])).toEqual([['alquiler', 250000], ['cargo', 30000]]);
    expect(new Set(P.map(p => p.grupoCobro)).size).toBe(1);
    expect(P.every(p => p.metodo === 'transferencia' && p.nota === 'Transferencia del viernes')).toBe(true);
    expect(saldoDeposito('javier')).toBe(100000);
    expect(saldoSemanaAdelantada('javier')).toBe(50000);
    expect(S.depositos.every(x => x.grupoCobro === P[0].grupoCobro)).toBe(true);
    const t = deudaPorTipo('javier');
    // 2 semanas vencidas (500.000) − 250.000 cobrados. La semana adelantada queda como garantía (no baja el alquiler).
    expect(t.alquiler).toBe(250000);
    expect(t.otras).toBe(120000);
  });

  it('las multas se pagan enteras: si el monto no cierra, no guarda nada', async () => {
    S.multas = [{ id: 'm1', choferId: 'javier', carId: 'lhd', estado: 'pendiente', monto: 40000, fecha: '2026-11-28' }]; tocarDatos();
    cobroRepartidoForm('lhd');
    document.getElementById('cr_multas').value = '30000';
    await guardarCobroRepartido('lhd');
    expect(S.payments).toHaveLength(0);
    document.getElementById('cr_multas').value = '40000';
    await guardarCobroRepartido('lhd');
    expect(S.payments.map(p => [p.tipo, p.monto])).toEqual([['multa', 40000]]);
    expect(S.multas[0].estado).toBe('pagada');
  });
});
