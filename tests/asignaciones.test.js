import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, choferEnFecha, driverDebt } from '../src/calc.js';
import { asignacionesDeAuto, asignacionActiva, asignacionesDeChofer, asignacionDePago, saldoFinalSalida, autoConCambioDeChofer } from '../src/asignaciones.js';
import { cerrarYAsignarForm, confirmarCerrarYAsignar, historialChoferesHtml } from '../src/forms/asignaciones-ui.js';

// OOK915: Juan Bielli → Omar Díaz Martínez desde 19/09/2026 → Edwin Alexander Yriarte desde 26/11/2026.
const ook = extra => ({
  id: 'ook', patente: 'OOK915', tipo: 'alquiler', choferId: 'omar', inicio: '2026-09-19', monto: 330000,
  tarifasInicio: '2026-09-19', tarifas: [{ desde: '2026-09-19', monto: 280000 }, { desde: '2026-11-01', monto: 330000 }],
  historialChoferes: [
    { choferId: 'juan', desde: '2026-06-01', hasta: '2026-09-18' },
    { id: 't-omar', choferId: 'omar', desde: '2026-09-19', hasta: null },
  ],
  ...extra,
});

describe('asignaciones (historial de choferes por auto)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 10, 26, 12)); // 26/11/2026
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
    S.profilesEnabled = false; S.profile = null;
    S.payments = []; S.depositos = []; S.multas = []; S.siniestros = []; S.gastos = []; S.inspecciones = []; S.recordatorios = [];
    S.drivers = [{ id: 'juan', nombre: 'Juan Bielli' }, { id: 'omar', nombre: 'Omar Díaz Martínez' }, { id: 'edwin', nombre: 'Edwin Alexander Yriarte' }];
    S.cars = [ook()];
    tocarDatos();
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    window.carForm = () => {};
  });
  afterEach(() => vi.useRealTimers());

  it('lee los tramos viejos y el activo, con las tarifas en vivo', () => {
    const L = asignacionesDeAuto(S.cars[0]);
    expect(L.map(a => [a.choferId, a.estado])).toEqual([['juan', 'cerrada'], ['omar', 'activa']]);
    expect(asignacionActiva(S.cars[0]).tarifas.map(t => t.monto)).toEqual([280000, 330000]);
    expect(asignacionesDeChofer('juan')[0].patente).toBe('OOK915');
  });

  it('un auto con chofer y sin historial tiene un tramo activo desde el inicio', () => {
    const c = { id: 'x', patente: 'X', tipo: 'alquiler', choferId: 'juan', inicio: '2026-10-01', monto: 100 };
    const L = asignacionesDeAuto(c);
    expect(L).toHaveLength(1);
    expect(L[0]).toMatchObject({ choferId: 'juan', desde: '2026-10-01', estado: 'activa' });
  });

  it('los cobros viejos se atan por chofer + auto + fecha; los nuevos por su asignación', () => {
    S.payments = [
      { id: 'p1', carId: 'ook', choferId: 'juan', fecha: '2026-08-01', monto: 1, tipo: 'alquiler' },
      { id: 'p2', carId: 'ook', choferId: 'omar', fecha: '2026-10-01', monto: 1, tipo: 'alquiler' },
      { id: 'p3', carId: 'ook', choferId: 'omar', fecha: '2026-10-08', monto: 1, tipo: 'alquiler', asignacionId: 't-omar' },
    ];
    tocarDatos();
    expect(asignacionDePago(S.payments[0]).choferId).toBe('juan');
    expect(asignacionDePago(S.payments[1]).id).toBe('t-omar');
    expect(asignacionDePago(S.payments[2]).id).toBe('t-omar');
  });

  it('el saldo final usa la deuda por tramos y descuenta depósito y semana adelantada', () => {
    S.depositos = [{ id: 'd1', driverId: 'omar', fecha: '2026-09-19', monto: 200000, tipo: 'garantia' }];
    S.payments = [{ id: 'p', carId: 'ook', choferId: 'omar', fecha: '2026-11-20', monto: 2500000, tipo: 'alquiler' }];
    tocarDatos();
    // Miércoles vencidos desde el 19/9 hasta el 26/11: 23/9 (5 días, proporcional), 5 más a 280.000 y 4 a 330.000 (desde el 4/11).
    const due = calc(S.cars[0]).due;
    expect(due).toBe(200000 + 5 * 280000 + 4 * 330000);
    const s = saldoFinalSalida(S.cars[0]);
    expect(s.alquiler).toBe(due - 2500000);
    expect(s.deposito).toBe(200000);
    expect(s.neto).toBe(due - 2500000 - 200000);
  });

  it('cerrar y asignar: cierra el tramo con su saldo, abre el nuevo y el choferId apunta al nuevo', () => {
    const c = S.cars[0];
    const s = saldoFinalSalida(c);
    const o = autoConCambioDeChofer(c, { nuevoId: 'edwin', fechaFin: '2026-11-25', fechaInicio: '2026-11-26', tarifa: 330000, deposito: 0, saldo: s, idTramoNuevo: 't-edwin' });
    expect(o.choferId).toBe('edwin');
    expect(o.inicio).toBe('2026-11-26');
    expect(o.tarifas).toEqual([{ desde: '2026-11-26', monto: 330000 }]);
    const omar = o.historialChoferes.find(h => h.choferId === 'omar');
    expect(omar).toMatchObject({ hasta: '2026-11-25', estado: 'cerrada' });
    expect(omar.tarifas.map(t => t.monto)).toEqual([280000, 330000]);
    expect(omar.saldoFinal.alquiler).toBe(s.alquiler);
    expect(o.historialChoferes.filter(h => !h.hasta).map(h => h.choferId)).toEqual(['edwin']);
    // El historial viejo sigue y las multas se atribuyen por fecha a quien tenía el auto.
    expect(choferEnFecha(o, '2026-08-10')).toBe('juan');
    expect(choferEnFecha(o, '2026-10-10')).toBe('omar');
    expect(choferEnFecha(o, '2026-11-27')).toBe('edwin');
  });

  it('confirmar desde la pantalla pasa el alquiler adeudado a otras deudas y no se pierde', async () => {
    cerrarYAsignarForm('ook');
    expect(document.getElementById('modal').innerHTML).toContain('Saldo final de Omar Díaz Martínez');
    const adeudado = calc(S.cars[0]).debt;
    expect(adeudado).toBeGreaterThan(0);
    document.getElementById('cya_chofer').innerHTML += '<option value="edwin">Edwin</option>';
    document.getElementById('cya_chofer').value = 'edwin';
    document.getElementById('cya_fin').value = '2026-11-25';
    document.getElementById('cya_inicio').value = '2026-11-26';
    document.getElementById('cya_tarifa').value = '330000';
    await confirmarCerrarYAsignar('ook');
    const c = S.cars.find(x => x.id === 'ook');
    expect(c.choferId).toBe('edwin');
    expect(calc(c).debt).toBe(0); // Edwin empieza hoy: su primera semana vence el miércoles 2/12
    const omar = S.drivers.find(d => d.id === 'omar');
    expect(omar.cargosOtros[0]).toMatchObject({ monto: adeudado, concepto: 'Saldo de alquiler' });
    expect(driverDebt('omar')).toBe(adeudado);
    expect(historialChoferesHtml(c)).toContain('Saldo final al cerrar');
  });
});
