import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, deudaPorTipo, saldoDeposito, driverDebt } from '../src/calc.js';
import { asignacionActiva, asignacionesDeAuto } from '../src/asignaciones.js';
import {
  estadoDepositoTramo, depositosSinAsignar, planImputarParteAlDeposito,
  revisarDepositos, asignarDepositoATramo, deshacerAsignacionDeposito, dejarDepositoSinAsignar,
} from '../src/depositos-contrato.js';
import { cobroRepartidoForm, guardarCobroRepartido } from '../src/forms/cobro-repartido.js';
import { imputarDepositoForm, confirmarImputarDeposito, deshacerImputarDeposito } from '../src/forms/depositos-contrato-ui.js';
import { historialChoferesHtml } from '../src/forms/asignaciones-ui.js';
import { planificar, aplicarPlan } from '../src/importar-asignaciones.js';
import { resumenGeneral } from '../src/calc.js';

const guardarMem = () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
};

describe('depósito por contrato', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 20, 12)); // 20/12/2026
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
    document.querySelectorAll('.toast').forEach(t => t.remove());
    S.profilesEnabled = false; S.profile = null;
    S.payments = []; S.depositos = []; S.multas = []; S.siniestros = []; S.gastos = []; S.mantenimientos = [];
    S.drivers = [{ id: 'rodman', nombre: 'Rodman' }];
    S.cars = [{
      id: 'ad059', patente: 'AD059EO', tipo: 'alquiler', choferId: 'rodman', inicio: '2026-11-26', monto: 330000,
      tarifasInicio: '2026-11-26', tarifas: [{ desde: '2026-11-26', monto: 330000 }],
      historialChoferes: [{ id: 't-rodman', choferId: 'rodman', desde: '2026-11-26', hasta: null, estado: 'activa', depositoAcordado: 110000 }],
    }];
    tocarDatos();
    guardarMem();
    window.carForm = () => {};
    window.render = () => {};
  });
  afterEach(() => vi.useRealTimers());

  it('Rodman / AD059EO: 440.000 = 330.000 de semana + 110.000 de depósito; la deuda de alquiler no baja con el depósito', () => {
    const c = S.cars[0];
    const deudaSinNada = calc(c).debt;
    S.payments = [{ id: 'p-sem', carId: 'ad059', choferId: 'rodman', fecha: '2026-12-18', monto: 330000, tipo: 'alquiler', asignacionId: 't-rodman' }];
    S.depositos = [{ id: 'd-gar', driverId: 'rodman', carId: 'ad059', asignacionId: 't-rodman', fecha: '2026-12-18', monto: 110000, tipo: 'garantia' }];
    tocarDatos();
    const deudaConSemana = calc(c).debt;
    expect(deudaConSemana).toBe(deudaSinNada - 330000);
    // El mismo escenario sin el movimiento de depósito: la deuda de alquiler es idéntica.
    S.depositos = []; tocarDatos();
    expect(calc(c).debt).toBe(deudaConSemana);
    S.depositos = [{ id: 'd-gar', driverId: 'rodman', carId: 'ad059', asignacionId: 't-rodman', fecha: '2026-12-18', monto: 110000, tipo: 'garantia' }];
    tocarDatos();
    const e = estadoDepositoTramo(asignacionActiva(c));
    expect(e.acordado).toBe(110000);
    expect(e.pagado).toBe(110000);
    expect(e.falta).toBe(0);
    expect(deudaPorTipo('rodman').alquiler).toBe(deudaConSemana);
    expect(driverDebt('rodman')).toBe(deudaConSemana);
    expect(resumenGeneral().deudaTotal).toBe(deudaConSemana);
  });

  it('si se carga un solo cobro de 440.000, imputar 110.000 deja alquiler 330.000 y depósito 110.000; deshacer vuelve atrás', async () => {
    const c = S.cars[0];
    S.payments = [{ id: 'p-todo', carId: 'ad059', choferId: 'rodman', fecha: '2026-12-18', monto: 440000, tipo: 'alquiler', asignacionId: 't-rodman' }];
    tocarDatos();
    const deudaAntes = calc(c).debt;
    expect(planImputarParteAlDeposito(S.payments[0], 110000)).toMatchObject({ alquiler: 330000, deposito: 110000 });
    imputarDepositoForm('p-todo');
    document.getElementById('imp_monto').value = '110000';
    await confirmarImputarDeposito('p-todo');
    expect(document.getElementById('modal').classList.contains('open')).toBe(false);
    expect(S.payments[0].monto).toBe(330000);
    expect(S.depositos).toHaveLength(1);
    expect(S.depositos[0]).toMatchObject({ monto: 110000, tipo: 'garantia', driverId: 'rodman', carId: 'ad059' });
    expect(S.payments[0].grupoCobro).toBe(S.depositos[0].grupoCobro);
    expect(calc(c).debt).toBe(deudaAntes + 110000);
    expect(estadoDepositoTramo(asignacionActiva(c)).pagado).toBe(110000);
    await deshacerImputarDeposito('p-todo');
    expect(S.payments[0].monto).toBe(440000);
    expect(S.payments[0].imputacionDeposito).toBeUndefined();
    expect(S.depositos).toHaveLength(0);
    expect(calc(c).debt).toBe(deudaAntes);
  });

  it('cobro repartido con depósito: el movimiento queda con carId y asignacionId, y no baja el alquiler', async () => {
    const c = S.cars[0];
    const deudaAntes = calc(c).debt;
    cobroRepartidoForm('ad059');
    document.getElementById('cr_alquiler').value = '330000';
    document.getElementById('cr_deposito').value = '110000';
    await guardarCobroRepartido('ad059');
    expect(S.payments.map(p => [p.tipo, p.monto])).toEqual([['alquiler', 330000]]);
    expect(S.depositos[0]).toMatchObject({ tipo: 'garantia', monto: 110000, carId: 'ad059', asignacionId: 't-rodman', driverId: 'rodman' });
    expect(calc(c).debt).toBe(deudaAntes - 330000);
    expect(estadoDepositoTramo(asignacionActiva(c)).pagado).toBe(110000);
    expect(saldoDeposito('rodman')).toBe(110000);
  });

  it('chofer con dos tramos: un depósito sin carId queda sin asignar y no suma en ninguno', () => {
    S.cars = [
      S.cars[0],
      { id: 'pib', patente: 'PIB899', tipo: 'alquiler', choferId: 'rodman', inicio: '2026-11-26', monto: 300000,
        historialChoferes: [{ id: 't-pib', choferId: 'rodman', desde: '2026-11-26', hasta: null, depositoAcordado: 100000 }] },
    ];
    S.depositos = [{ id: 'd-suelto', driverId: 'rodman', fecha: '2026-12-10', monto: 50000, tipo: 'garantia' }];
    tocarDatos();
    expect(depositosSinAsignar().map(x => x.id)).toEqual(['d-suelto']);
    expect(estadoDepositoTramo(asignacionActiva(S.cars[0])).pagado).toBe(0);
    expect(estadoDepositoTramo(asignacionActiva(S.cars[1])).pagado).toBe(0);
    const R = revisarDepositos({ cars: S.cars, depositos: S.depositos, drivers: S.drivers });
    expect(R.movimientos.some(x => x.movimiento.id === 'd-suelto' && x.ambiguo)).toBe(true);
  });

  it('un descuento de multa del depósito resta del pagado del tramo y no cambia la deuda de alquiler', () => {
    const c = S.cars[0];
    S.payments = [{ id: 'p-sem', carId: 'ad059', choferId: 'rodman', fecha: '2026-12-18', monto: 330000, tipo: 'alquiler' }];
    S.depositos = [
      { id: 'd-gar', driverId: 'rodman', carId: 'ad059', asignacionId: 't-rodman', fecha: '2026-12-18', monto: 110000, tipo: 'garantia' },
      { id: 'd-mul', driverId: 'rodman', carId: 'ad059', asignacionId: 't-rodman', fecha: '2026-12-19', monto: -20000, tipo: 'descuento_multa' },
    ];
    tocarDatos();
    const deuda = calc(c).debt;
    const e = estadoDepositoTramo(asignacionActiva(c));
    expect(e.pagado).toBe(90000);
    expect(e.falta).toBe(20000);
    S.depositos = S.depositos.filter(x => x.tipo !== 'descuento_multa'); tocarDatos();
    expect(calc(c).debt).toBe(deuda);
    expect(deudaPorTipo('rodman').alquiler).toBe(deuda);
  });

  it('la importación de tramos con deposito deja depositoAcordado y no crea movimientos; la de pagos con concepto depósito sigue igual', async () => {
    const ctx = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas, hoy: '2026-12-20', uid: (() => { let n = 0; return () => 'id' + (++n); })() });
    const guardar = async (col, o) => { const L = S[col]; const i = L.findIndex(x => x.id === o.id); if (i >= 0) L[i] = o; else L.push(o); tocarDatos(); return true; };
    S.cars[0].historialChoferes = [{ id: 't-rodman', choferId: 'rodman', desde: '2026-11-26', hasta: null }];
    tocarDatos();
    const pt = planificar('tramos', [{ _fila: 2, patente: 'AD059EO', chofer: 'Rodman', inicio: '26/11/2026', fin: '', deposito: '110000' }], ctx());
    expect(pt.errores).toEqual([]);
    await aplicarPlan(pt, { guardar, ctx: ctx(), crearChoferes: false });
    const h = S.cars[0].historialChoferes.find(x => x.choferId === 'rodman' && !x.hasta);
    expect(h.depositoAcordado).toBe(110000);
    expect(h.deposito).toBe(110000);
    expect(S.depositos).toHaveLength(0);
    const pp = planificar('pagos', [{ _fila: 2, patente: 'AD059EO', chofer: 'Rodman', fecha: '18/12/2026', monto: '110000', concepto: 'depósito', 'medio de pago': 'efectivo' }], ctx());
    expect(pp.acciones[0].tipo).toBe('deposito');
    expect(pp.acciones[0].deposito).toMatchObject({ tipo: 'garantia', carId: 'ad059', asignacionId: 't-rodman', monto: 110000 });
    await aplicarPlan(pp, { guardar, ctx: ctx(), crearChoferes: false });
    expect(S.depositos[0]).toMatchObject({ tipo: 'garantia', monto: 110000, carId: 'ad059', asignacionId: 't-rodman' });
    expect(S.payments).toHaveLength(0);
  });

  it('financiado: no cambia nada del depósito por contrato', () => {
    S.cars = [{ id: 'fin', patente: 'FIN001', tipo: 'financiado', choferId: 'rodman', inicio: '2026-11-26', monto: 100, cuotas: 10, registrarPagosEnApp: true,
      historialChoferes: [{ id: 't-fin', choferId: 'rodman', desde: '2026-11-26', hasta: null, depositoAcordado: 110000 }] }];
    S.depositos = [{ id: 'd1', driverId: 'rodman', fecha: '2026-12-01', monto: 50000, tipo: 'garantia' }];
    tocarDatos();
    const a = asignacionesDeAuto(S.cars[0])[0];
    expect(estadoDepositoTramo(a)).toMatchObject({ acordado: 0, pagado: 0, falta: 0 });
    expect(historialChoferesHtml(S.cars[0])).not.toContain('Depósito:');
    const deuda = calc(S.cars[0]).debt;
    S.depositos = []; tocarDatos();
    expect(calc(S.cars[0]).debt).toBe(deuda);
  });

  it('calc(c) sigue sin leer depositos: un depósito no baja la deuda de alquiler', () => {
    const c = S.cars[0];
    const antes = calc(c).debt;
    S.depositos = [{ id: 'd', driverId: 'rodman', carId: 'ad059', asignacionId: 't-rodman', fecha: '2026-12-18', monto: 110000, tipo: 'garantia' }];
    tocarDatos();
    expect(calc(c).debt).toBe(antes);
  });

  it('asignar un depósito desde la revisión se puede deshacer y no borra el movimiento', () => {
    S.depositos = [{ id: 'd-suelto', driverId: 'rodman', fecha: '2026-12-10', monto: 50000, tipo: 'garantia' }];
    tocarDatos();
    const a = asignacionActiva(S.cars[0]);
    const asignado = asignarDepositoATramo(S.depositos[0], a, { usuario: 'admin' });
    expect(asignado).toMatchObject({ id: 'd-suelto', carId: 'ad059', asignacionId: 't-rodman' });
    const undo = deshacerAsignacionDeposito(asignado);
    expect(undo.asignacionId).toBeUndefined();
    expect(undo.carId).toBeUndefined();
    expect(undo.id).toBe('d-suelto');
  });

  it('dejar sin asignar saca el movimiento de la lista pendiente y se puede deshacer', () => {
    S.depositos = [{ id: 'd-suelto', driverId: 'rodman', fecha: '2026-12-10', monto: 50000, tipo: 'garantia' }];
    tocarDatos();
    const marcado = dejarDepositoSinAsignar(S.depositos[0], { usuario: 'admin' });
    S.depositos = [marcado]; tocarDatos();
    expect(revisarDepositos({ cars: S.cars, depositos: S.depositos, drivers: S.drivers }).movimientos).toHaveLength(0);
    expect(estadoDepositoTramo(asignacionActiva(S.cars[0])).pagado).toBe(0);
    const undo = deshacerAsignacionDeposito(marcado);
    expect(undo.asignado).toBeUndefined();
  });
});
