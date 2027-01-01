import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, choferEnFecha } from '../src/calc.js';
import { planificar, aplicarPlan, leerFecha, leerPlata, PLANTILLAS, csvDe } from '../src/importar-asignaciones.js';
import { planPrepararAsignaciones, autoPreparado, asignacionesDeAuto } from '../src/asignaciones.js';
import { leerCSV } from '../supabase/functions/_shared/multas-csv.js';

let n = 0;
const ctx = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas, hoy: '2026-12-02', uid: () => 'id' + (++n) });
// Guarda en memoria, como haría save().
const guardar = async (col, o) => { const L = S[col]; const i = L.findIndex(x => x.id === o.id); if (i >= 0) L[i] = o; else L.push(o); tocarDatos(); return true; };

describe('importar historial desde planillas', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 2, 12));
    n = 0;
    S.payments = []; S.depositos = []; S.multas = []; S.siniestros = []; S.gastos = [];
    S.drivers = [{ id: 'edwin', nombre: 'Edwin Alexander Yriarte' }, { id: 'omar', nombre: 'Omar Díaz Martínez' }, { id: 'jav', nombre: 'Javier Ioppolo' }, { id: 'x', nombre: 'Chofer AA' }];
    S.cars = [
      { id: 'ook', patente: 'OOK915', tipo: 'alquiler', choferId: 'edwin', inicio: '2026-11-26', monto: 330000, historialChoferes: [{ choferId: 'edwin', desde: '2026-11-26', hasta: null }] },
      { id: 'aa', patente: 'AA 199 WE', tipo: 'alquiler', choferId: 'x', inicio: '2026-10-02', monto: 380000 },
      { id: 'lhd', patente: 'LHD404', tipo: 'alquiler', choferId: 'jav', inicio: '2026-11-04', monto: 250000 },
    ];
    tocarDatos();
  });
  afterEach(() => vi.useRealTimers());

  it('lee fechas y montos como los escribe la gente', () => {
    expect(leerFecha('18/11/2026').valor).toBe('2026-11-18');
    expect(leerFecha('2026-11-18').valor).toBe('2026-11-18');
    expect(leerFecha('31/02/2026').error).toBeTruthy();
    expect(leerPlata('$ 350.000').valor).toBe(350000);
    expect(leerPlata('350000').valor).toBe(350000);
    expect(leerPlata('abc').error).toBeTruthy();
  });

  it('tramos: busca choferes por nombre (sin acentos), propone crear los que faltan y no duplica', async () => {
    const filas = leerCSV(csvDe(PLANTILLAS.tramos)).filas;
    const p = planificar('tramos', filas, ctx());
    // Fila de Juan Bielli: le falta el inicio (queda para completar).
    expect(p.errores.map(e => e.fila)).toEqual([2]);
    expect(p.acciones.map(a => a.tipo)).toEqual(['tramo', 'tramo-activo']);
    // Juan Bielli no existe, pero su fila tiene error: no se propone crearlo hasta que se complete.
    expect(p.choferesNuevos).toEqual([]);
    const conInicio = planificar('tramos', [{ _fila: 2, patente: 'OOK915', chofer: 'Juan Bielli', inicio: '01/06/2026', fin: '18/09/2026' }], ctx());
    expect(conInicio.choferesNuevos.map(d => d.nombre)).toEqual(['Juan Bielli']);
    const r = await aplicarPlan(p, { guardar, ctx: ctx(), crearChoferes: true });
    expect(r.ok).toBe(true);
    const c = S.cars.find(x => x.id === 'ook');
    expect(asignacionesDeAuto(c).map(a => [a.choferId, a.desde, a.hasta || 'actual'])).toEqual([['omar', '2026-09-19', '2026-11-25'], ['edwin', '2026-11-26', 'actual']]);
    expect(choferEnFecha(c, '2026-10-15')).toBe('omar');
    expect(c.tarifas).toEqual([{ desde: '2026-11-26', monto: 330000 }]);
    // Volver a importar la misma planilla no duplica.
    const p2 = planificar('tramos', filas, ctx());
    expect(p2.acciones).toHaveLength(0);
    expect(p2.avisos.length).toBeGreaterThan(0);
  });

  it('un tramo sin fin de otro chofer que el actual es un error (para eso está Finalizar contrato y asignar otro)', () => {
    const p = planificar('tramos', [{ _fila: 2, patente: 'OOK915', chofer: 'Omar Díaz Martínez', inicio: '19/09/2026', fin: '' }], ctx());
    expect(p.errores[0].msg).toContain('hoy lo tiene Edwin');
    expect(p.errores[0].msg).toContain('usá "Finalizar contrato y asignar otro"');
  });

  it('cambios de tarifa: sin chofer es el actual; baja la deuda inflada', async () => {
    const antes = calc(S.cars.find(x => x.id === 'aa')).due;
    expect(antes).toBe(325714 + 8 * 380000); // miércoles 7/10 (6 días) al 2/12
    const p = planificar('tarifas', [
      { _fila: 2, patente: 'AA199WE', chofer: '', tarifa: '350000', 'vigente desde': '02/10/2026' },
      { _fila: 3, patente: 'AA199WE', chofer: '', tarifa: '380.000', 'vigente desde': '18/11/2026' },
    ], ctx());
    expect(p.errores).toEqual([]);
    await aplicarPlan(p, { guardar, ctx: ctx(), crearChoferes: false });
    const c = S.cars.find(x => x.id === 'aa');
    expect(c.tarifas).toEqual([{ desde: '2026-10-02', monto: 350000 }, { desde: '2026-11-18', monto: 380000 }]);
    expect(calc(c).due).toBe(300000 + 5 * 350000 + 3 * 380000);
  });

  it('una tarifa con fecha anterior al inicio del contrato en la app queda como tarifa inicial', async () => {
    // En la app el contrato de AA199WE empieza el 2/10 y ya tiene el monto nuevo (380.000).
    const p = planificar('tarifas', [
      { _fila: 2, patente: 'AA199WE', chofer: '', tarifa: '350000', 'vigente desde': '12/07/2026' },
      { _fila: 3, patente: 'AA199WE', chofer: '', tarifa: '380000', 'vigente desde': '18/11/2026' },
    ], ctx());
    expect(p.errores).toEqual([]);
    expect(p.avisos[0].msg).toContain('queda como tarifa inicial');
    await aplicarPlan(p, { guardar, ctx: ctx(), crearChoferes: false });
    const c = S.cars.find(x => x.id === 'aa');
    expect(c.tarifas).toEqual([{ desde: '2026-10-02', monto: 350000 }, { desde: '2026-11-18', monto: 380000 }]);
    expect(calc(c).due).toBe(300000 + 5 * 350000 + 3 * 380000);
  });

  it('otras deudas en cuotas y pagos por concepto, sin duplicar', async () => {
    const pd = planificar('deudas', [{ _fila: 2, chofer: 'javier ioppolo', patente: 'LHD404', descripcion: 'Arreglo de motor', 'monto total': '300000', 'cantidad de cuotas': '10', inicio: '04/11/2026' }], ctx());
    await aplicarPlan(pd, { guardar, ctx: ctx(), crearChoferes: false });
    expect(S.drivers.find(d => d.id === 'jav').cargosOtros[0]).toMatchObject({ monto: 300000, cuotas: 10, concepto: 'Arreglo de motor' });
    const pp = planificar('pagos', [
      { _fila: 2, patente: 'LHD404', chofer: 'Javier Ioppolo', fecha: '05/11/2026', monto: '250000', concepto: 'semana', 'medio de pago': 'Transferencia' },
      { _fila: 3, patente: 'LHD404', chofer: 'Javier Ioppolo', fecha: '05/11/2026', monto: '30000', concepto: 'cuota de otra deuda', 'medio de pago': 'Transferencia' },
      { _fila: 4, patente: 'LHD404', chofer: 'Javier Ioppolo', fecha: '05/11/2026', monto: '100000', concepto: 'depósito', 'medio de pago': 'efectivo' },
      { _fila: 5, patente: 'LHD404', chofer: 'Javier Ioppolo', fecha: '05/11/2026', monto: '20000', concepto: 'multa' },
    ], ctx());
    expect(pp.errores.map(e => e.fila)).toEqual([5]); // no hay multas pendientes que cierren con 20.000
    await aplicarPlan(pp, { guardar, ctx: ctx(), crearChoferes: false });
    expect(S.payments.map(p => [p.tipo, p.monto, p.metodo])).toEqual([['alquiler', 250000, 'transferencia'], ['cargo', 30000, 'transferencia']]);
    expect(S.depositos.map(x => [x.tipo, x.monto])).toEqual([['garantia', 100000]]);
    // La misma planilla otra vez: todo se saltea.
    expect(planificar('pagos', pp.acciones.length ? [{ _fila: 2, patente: 'LHD404', chofer: 'Javier Ioppolo', fecha: '05/11/2026', monto: '250000', concepto: 'semana' }] : [], ctx()).acciones).toHaveLength(0);
  });

  it('preparar asignaciones: id propio y la tarifa actual; la deuda no cambia', () => {
    const L = planPrepararAsignaciones(S.cars);
    expect(L.map(x => x.c.patente)).toEqual(['OOK915', 'AA 199 WE', 'LHD404']);
    const c = S.cars.find(x => x.id === 'aa');
    const antes = calc(c).debt;
    const o = autoPreparado(c, 'nuevo');
    expect(o.historialChoferes).toEqual([{ id: 'nuevo', choferId: 'x', desde: '2026-10-02', hasta: null, estado: 'activa' }]);
    expect(o.tarifas).toEqual([{ desde: '2026-10-02', monto: 380000 }]);
    S.cars = S.cars.map(x => (x.id === 'aa' ? o : x)); tocarDatos();
    expect(calc(o).debt).toBe(antes);
    expect(planPrepararAsignaciones(S.cars).map(x => x.c.patente)).not.toContain('AA 199 WE');
  });
});
