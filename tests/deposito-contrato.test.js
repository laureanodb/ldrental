// Depósito por contrato: cada tramo de alquiler tiene un depósito acordado, pagado y falta, y el depósito
// nunca se mezcla con la deuda de alquiler ni con otras deudas/multas.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { money } from '../src/utils.js';
import { calc, deudaPorTipo, driverDebt, saldoDeposito } from '../src/calc.js';
import { asignacionActiva, asignacionesDeAuto, saldoFinalSalida } from '../src/asignaciones.js';
import { estadoDepositoTramo, depositosSinAsignar, depositosAConfirmar, asignarDepositoATramo, deshacerRevisionDeposito, dejarDepositoSinAsignar, autoConDepositoAcordado } from '../src/depositos-contrato.js';
import { imputarDepositoForm, confirmarImputarDeposito, deshacerImputacionDeposito } from '../src/forms/deposito-contrato-ui.js';
import { cobroRepartidoForm, guardarCobroRepartido } from '../src/forms/cobro-repartido.js';
import { historialChoferesHtml, cerrarYAsignarForm, confirmarCerrarYAsignar } from '../src/forms/asignaciones-ui.js';
import { payForm, savePay, onPayTipo } from '../src/forms/payment.js';
import { descontarMultaDeDeposito } from '../src/forms/multa.js';
import { lineasDeuda } from '../src/views/panel.js';
import { planificar, aplicarPlan, planDeshacerLote } from '../src/importar-asignaciones.js';

// Rodman (AD059EO): contrato desde el jueves 3/12/2026 a $330.000 por semana y depósito acordado de $110.000.
// Al 20/12/2026 van 3 semanas: $990.000 de alquiler esperado.
const ad = extra => ({
  id: 'ad', patente: 'AD059EO', tipo: 'alquiler', choferId: 'rodman', inicio: '2026-12-03', monto: 330000,
  tarifasInicio: '2026-12-03', tarifas: [{ desde: '2026-12-03', monto: 330000 }],
  historialChoferes: [{ id: 't-rodman', choferId: 'rodman', desde: '2026-12-03', hasta: null, estado: 'activa', depositoAcordado: 110000 }],
  ...extra,
});
const tramo = () => asignacionActiva(S.cars.find(c => c.id === 'ad'));
const alquiler = () => calc(S.cars.find(c => c.id === 'ad')).debt;

describe('depósito por contrato', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 20, 12)); // 20/12/2026
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
    document.querySelectorAll('.toast').forEach(t => t.remove());
    S.profilesEnabled = false; S.profile = null;
    S.payments = []; S.depositos = []; S.multas = []; S.siniestros = []; S.gastos = []; S.inspecciones = []; S.recordatorios = []; S.mantenimientos = [];
    S.drivers = [{ id: 'rodman', nombre: 'Rodman' }, { id: 'luis', nombre: 'Luis' }, { id: 'nuevo', nombre: 'Chofer Nuevo' }, { id: 'comp', nombre: 'Comprador' }];
    S.cars = [ad()];
    tocarDatos();
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    window.carForm = () => {};
  });
  afterEach(() => vi.useRealTimers());

  it('1. Rodman / AD059EO: semana y depósito por separado; la deuda de alquiler no cambia con el depósito', () => {
    S.payments = [{ id: 'p1', carId: 'ad', choferId: 'rodman', fecha: '2026-12-17', monto: 330000, tipo: 'alquiler', asignacionId: 't-rodman' }];
    tocarDatos();
    const antes = { alq: alquiler(), t: deudaPorTipo('rodman'), total: driverDebt('rodman'), panel: lineasDeuda(deudaPorTipo('rodman'), S.cars[0]) };
    expect(antes.alq).toBe(990000 - 330000);
    S.depositos = [{ id: 'd1', driverId: 'rodman', carId: 'ad', asignacionId: 't-rodman', fecha: '2026-12-17', monto: 110000, tipo: 'garantia' }];
    tocarDatos();
    // calc(c) solo suma payments de alquiler: el depósito no baja la deuda, ni otras deudas, ni el Panel.
    expect(alquiler()).toBe(antes.alq);
    expect(deudaPorTipo('rodman')).toEqual(antes.t);
    expect(driverDebt('rodman')).toBe(antes.total);
    expect(lineasDeuda(deudaPorTipo('rodman'), S.cars[0])).toEqual(antes.panel);
    expect(estadoDepositoTramo(tramo())).toMatchObject({ acordado: 110000, pagado: 110000, falta: 0, deMas: 0 });
    expect(historialChoferesHtml(S.cars[0])).toContain('acordado ' + money(110000) + ' · pagado ' + money(110000) + ' · falta ' + money(0));
  });

  it('1b. "Registrar cobro" con tipo Depósito guarda en depositos atado al contrato y no crea un cobro', async () => {
    payForm('ad');
    document.getElementById('p_tipo').value = 'deposito'; onPayTipo();
    expect(document.getElementById('p_monto').value).toBe('110000'); // lo que falta del depósito
    document.getElementById('p_fecha').value = '2026-12-17';
    await savePay(document.createElement('button'));
    expect(S.payments).toHaveLength(0);
    expect(S.depositos).toHaveLength(1);
    expect(S.depositos[0]).toMatchObject({ driverId: 'rodman', carId: 'ad', asignacionId: 't-rodman', monto: 110000, tipo: 'garantia' });
    expect(alquiler()).toBe(990000);
    expect(estadoDepositoTramo(tramo()).falta).toBe(0);
  });

  it('2. un solo cobro de 440.000: "Imputar parte al depósito" con 110.000 y deshacer', async () => {
    S.payments = [{ id: 'p1', carId: 'ad', choferId: 'rodman', fecha: '2026-12-17', monto: 440000, tipo: 'alquiler', metodo: 'transferencia', asignacionId: 't-rodman' }];
    tocarDatos();
    const antes = JSON.parse(JSON.stringify(S.payments[0]));
    expect(alquiler()).toBe(990000 - 440000);
    imputarDepositoForm('p1');
    expect(document.getElementById('imp_monto').value).toBe('110000');
    // Vista previa antes de guardar.
    expect(document.getElementById('imp_prev').textContent).toBe('Alquiler ' + money(330000) + ' · Depósito ' + money(110000));
    await confirmarImputarDeposito('p1');
    const p = S.payments.find(x => x.id === 'p1');
    expect(p.monto).toBe(330000);
    expect(S.depositos).toHaveLength(1);
    expect(S.depositos[0]).toMatchObject({ driverId: 'rodman', carId: 'ad', asignacionId: 't-rodman', monto: 110000, tipo: 'garantia', grupoCobro: p.grupoCobro });
    expect(alquiler()).toBe(990000 - 330000);
    expect(estadoDepositoTramo(tramo())).toMatchObject({ pagado: 110000, falta: 0 });
    // Deshacer: vuelve al estado anterior.
    await deshacerImputacionDeposito('p1');
    expect(S.payments.find(x => x.id === 'p1')).toEqual(antes);
    expect(S.depositos).toHaveLength(0);
    expect(alquiler()).toBe(990000 - 440000);
    expect(estadoDepositoTramo(tramo())).toMatchObject({ pagado: 0, falta: 110000 });
  });

  it('3. cobro repartido: la parte depósito queda con carId y asignacionId y no baja el alquiler', async () => {
    cobroRepartidoForm('ad');
    expect(document.getElementById('modal').innerHTML).toContain('falta ' + money(110000));
    document.getElementById('cr_alquiler').value = '330000';
    document.getElementById('cr_deposito').value = '110.000';
    document.getElementById('cr_fecha').value = '2026-12-17';
    await guardarCobroRepartido('ad');
    expect(S.payments.map(p => [p.tipo, p.monto])).toEqual([['alquiler', 330000]]);
    expect(S.depositos).toHaveLength(1);
    expect(S.depositos[0]).toMatchObject({ carId: 'ad', asignacionId: 't-rodman', monto: 110000, tipo: 'garantia', grupoCobro: S.payments[0].grupoCobro });
    expect(alquiler()).toBe(990000 - 330000); // solo la semana baja el alquiler
    expect(estadoDepositoTramo(tramo())).toMatchObject({ pagado: 110000, falta: 0 });
  });

  it('4. chofer con dos tramos: un depósito sin carId queda sin asignar y no suma en ninguno', () => {
    // Luis tuvo AA199WE hasta el 15/11 y ese mismo día pasó a PIB899: el 15/11 tenía dos contratos vigentes.
    S.cars = [
      { id: 'aa', patente: 'AA199WE', tipo: 'disponible', choferId: '', historialChoferes: [{ id: 'tA', choferId: 'luis', desde: '2026-10-01', hasta: '2026-11-15', estado: 'cerrada', depositoAcordado: 100000 }] },
      { id: 'pib', patente: 'PIB899', tipo: 'alquiler', choferId: 'luis', inicio: '2026-11-15', monto: 300000, historialChoferes: [{ id: 'tB', choferId: 'luis', desde: '2026-11-15', hasta: null, estado: 'activa', depositoAcordado: 120000 }] },
    ];
    S.depositos = [{ id: 'dx', driverId: 'luis', fecha: '2026-11-15', monto: 100000, tipo: 'garantia' }];
    tocarDatos();
    const [tA] = asignacionesDeAuto(S.cars[0]);
    const tB = asignacionActiva(S.cars[1]);
    expect(estadoDepositoTramo(tA).pagado).toBe(0);
    expect(estadoDepositoTramo(tB).pagado).toBe(0);
    expect(estadoDepositoTramo(tB).sinAsignar.map(x => x.id)).toEqual(['dx']);
    const sin = depositosSinAsignar();
    expect(sin.map(r => r.mov.id)).toEqual(['dx']);
    expect(sin[0].candidatos.map(a => a.id).sort()).toEqual(['tA', 'tB']);
    // El saldo final usa el saldo del chofer, con aviso.
    const s = saldoFinalSalida(S.cars[1]);
    expect(s.deposito).toBe(100000);
    expect(s.avisoDeposito).toBe('hay depósitos sin asignar');
    // "Revisar depósitos": asignar (con lo anterior guardado), y deshacer.
    const asignado = asignarDepositoATramo(S.depositos[0], tB, { usuario: 'admin@x', fecha: '2026-12-20' });
    expect(asignado).toMatchObject({ asignacionId: 'tB', carId: 'pib', revisionDeposito: { antes: { asignacionId: null, carId: null, sinTramo: false } } });
    S.depositos = [asignado]; tocarDatos();
    expect(estadoDepositoTramo(tB).pagado).toBe(100000);
    expect(estadoDepositoTramo(tA).pagado).toBe(0); // no cuenta dos veces
    expect(saldoFinalSalida(S.cars[1]).avisoDeposito).toBe('');
    const deshecho = deshacerRevisionDeposito(asignado);
    expect(deshecho).toEqual({ id: 'dx', driverId: 'luis', fecha: '2026-11-15', monto: 100000, tipo: 'garantia' });
    // Dejarlo sin asignar a propósito: no suma en ningún tramo y sale de la lista.
    S.depositos = [dejarDepositoSinAsignar(deshecho, {})]; tocarDatos();
    expect(estadoDepositoTramo(tB).pagado + estadoDepositoTramo(tA).pagado).toBe(0);
    expect(depositosSinAsignar()).toHaveLength(0);
    // Un depósito sin auto en una fecha con un único contrato vigente cuenta en ese tramo (propuesta a confirmar).
    S.depositos = [{ id: 'dy', driverId: 'luis', fecha: '2026-10-10', monto: 50000, tipo: 'garantia' }]; tocarDatos();
    expect(estadoDepositoTramo(tA).pagado).toBe(50000);
    expect(estadoDepositoTramo(tB).pagado).toBe(0);
    expect(depositosAConfirmar().map(r => [r.mov.id, r.propuesto.id])).toEqual([['dy', 'tA']]);
    // Los movimientos de semana adelantada no son depósito.
    S.depositos.push({ id: 'sa', driverId: 'luis', carId: 'pib', fecha: '2026-11-20', monto: 300000, tipo: 'semana_adelantada' }); tocarDatos();
    expect(estadoDepositoTramo(tB).pagado).toBe(0);
  });

  it('5. descuento de multa del depósito: resta del pagado del tramo y no cambia la deuda de alquiler', async () => {
    S.depositos = [{ id: 'd1', driverId: 'rodman', carId: 'ad', asignacionId: 't-rodman', fecha: '2026-12-10', monto: 110000, tipo: 'garantia' }];
    S.multas = [{ id: 'm1', carId: 'ad', choferId: 'rodman', fecha: '2026-12-12', monto: 40000, estado: 'pendiente', numeroActa: 'A1' }];
    tocarDatos();
    const alqAntes = alquiler(), tAntes = deudaPorTipo('rodman');
    await descontarMultaDeDeposito('m1');
    expect(S.depositos.find(x => x.tipo === 'descuento_multa')).toMatchObject({ carId: 'ad', monto: -40000 });
    expect(estadoDepositoTramo(tramo())).toMatchObject({ acordado: 110000, pagado: 70000, falta: 40000 });
    expect(alquiler()).toBe(alqAntes);
    expect(deudaPorTipo('rodman').alquiler).toBe(tAntes.alquiler);
    expect(deudaPorTipo('rodman').otras).toBe(tAntes.otras);
  });

  it('6. importación: los tramos con depósito dejan depositoAcordado sin crear movimientos; los pagos con concepto depósito siguen igual', async () => {
    let n = 0;
    const uid = () => 'id' + (++n);
    const ctx = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas, hoy: '2026-12-20', uid });
    const guardar = async (col, o) => { const L = S[col]; const i = L.findIndex(x => x.id === o.id); if (i >= 0) L[i] = o; else L.push(o); tocarDatos(); return true; };
    S.cars = [ad({ historialChoferes: [] }), { id: 'aa', patente: 'AA199WE', tipo: 'alquiler', choferId: 'luis', inicio: '2026-11-01', monto: 350000 }];
    tocarDatos();
    const pt = planificar('tramos', [
      { _fila: 2, patente: 'AD059EO', chofer: 'Rodman', inicio: '03/12/2026', fin: '', 'tarifa semanal': '330000', deposito: '110.000' },
      { _fila: 3, patente: 'AA199WE', chofer: 'Rodman', inicio: '01/09/2026', fin: '31/10/2026', 'tarifa semanal': '300000', 'deposito acordado': '90000' },
    ], ctx());
    expect(pt.errores).toEqual([]);
    const rt = await aplicarPlan(pt, { guardar, ctx: ctx(), crearChoferes: false });
    expect(rt.ok).toBe(true);
    expect(S.depositos).toHaveLength(0);
    expect(S.payments).toHaveLength(0);
    const hAd = S.cars.find(c => c.id === 'ad').historialChoferes.find(h => h.choferId === 'rodman');
    expect(hAd).toMatchObject({ depositoAcordado: 110000, deposito: 110000 });
    const hAa = S.cars.find(c => c.id === 'aa').historialChoferes.find(h => h.choferId === 'rodman');
    expect(hAa).toMatchObject({ depositoAcordado: 90000, deposito: 90000 });
    expect(estadoDepositoTramo(tramo())).toMatchObject({ acordado: 110000, pagado: 0, falta: 110000 });
    // Pagos: concepto depósito va a depositos con el tramo de esa fecha, como antes.
    const pp = planificar('pagos', [
      { _fila: 2, patente: 'AD059EO', chofer: 'Rodman', fecha: '10/12/2026', monto: '330000', concepto: 'semana', 'medio de pago': 'transferencia' },
      { _fila: 3, patente: 'AD059EO', chofer: 'Rodman', fecha: '10/12/2026', monto: '110000', concepto: 'depósito', 'medio de pago': 'transferencia' },
    ], ctx());
    const rp = await aplicarPlan(pp, { guardar, ctx: ctx(), crearChoferes: false });
    expect(rp.ok).toBe(true);
    expect(S.payments.map(p => [p.tipo, p.monto, p.asignacionId])).toEqual([['alquiler', 330000, hAd.id]]);
    expect(S.depositos.map(x => [x.tipo, x.monto, x.carId, x.asignacionId])).toEqual([['garantia', 110000, 'ad', hAd.id]]);
    expect(estadoDepositoTramo(tramo())).toMatchObject({ pagado: 110000, falta: 0 });
    expect(alquiler()).toBe(990000 - 330000);
    // Deshacer la importación de pagos sigue sacando el depósito importado.
    const plan = planDeshacerLote(rp.lote, { cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas });
    expect(plan.borrar.map(b => b.col).sort()).toEqual(['depositos', 'payments']);
  });

  it('7. financiado: no cambia nada', async () => {
    const fin = { id: 'fin', patente: 'AF127DW', tipo: 'financiado', choferId: 'comp', inicio: '2026-10-01', monto: 100, cuotas: 50, total: 5000, registrarPagosEnApp: true,
      historialChoferes: [{ id: 'tf', choferId: 'comp', desde: '2026-10-01', hasta: null, estado: 'activa', depositoAcordado: 999 }] };
    S.cars = [fin];
    S.payments = [{ id: 'c1', carId: 'fin', choferId: 'comp', fecha: '2026-10-01', monto: 100, tipo: 'cuota' }];
    tocarDatos();
    const antes = JSON.stringify([calc(fin), deudaPorTipo('comp'), driverDebt('comp'), saldoFinalSalida(fin)]);
    S.depositos = [{ id: 'df', driverId: 'comp', carId: 'fin', fecha: '2026-10-02', monto: 500, tipo: 'garantia' }, { id: 'dg', driverId: 'comp', fecha: '2026-10-03', monto: 50, tipo: 'garantia' }];
    tocarDatos();
    const despues = JSON.parse(JSON.stringify([calc(fin), deudaPorTipo('comp'), driverDebt('comp'), saldoFinalSalida(fin)]));
    const a = JSON.parse(antes);
    expect(despues[0]).toEqual(a[0]);
    expect(despues[1]).toEqual(a[1]);
    expect(despues[2]).toEqual(a[2]);
    // Saldo final: igual que antes, con el saldo del chofer (sin depósito por contrato).
    expect(despues[3].deposito).toBe(saldoDeposito('comp'));
    expect(despues[3].depositoDelContrato).toBe(false);
    expect(estadoDepositoTramo(asignacionActiva(fin))).toBeNull();
    expect(historialChoferesHtml(fin)).not.toContain('Depósito');
    expect(depositosSinAsignar()).toHaveLength(0);
    expect(depositosAConfirmar()).toHaveLength(0);
    // Cobro repartido de un financiado: la parte depósito queda como antes (sin auto ni tramo).
    cobroRepartidoForm('fin');
    document.getElementById('cr_deposito').value = '10';
    await guardarCobroRepartido('fin');
    const nuevo = S.depositos.find(x => x.id !== 'df' && x.id !== 'dg');
    expect(nuevo.carId).toBeUndefined();
    expect(nuevo.asignacionId).toBeUndefined();
  });

  it('cerrar y asignar: el depósito acordado no se registra como cobrado; lo cobrado va con carId y asignacionId', async () => {
    cerrarYAsignarForm('ad');
    document.getElementById('cya_chofer').innerHTML += '<option value="nuevo">Nuevo</option>';
    document.getElementById('cya_chofer').value = 'nuevo';
    document.getElementById('cya_fin').value = '2026-12-19';
    document.getElementById('cya_inicio').value = '2026-12-20';
    document.getElementById('cya_tarifa').value = '330000';
    document.getElementById('cya_depositoAcordado').value = '200000';
    document.getElementById('cya_deposito').value = '50000';
    await confirmarCerrarYAsignar('ad');
    const c = S.cars.find(x => x.id === 'ad');
    const act = asignacionActiva(c);
    expect(act).toMatchObject({ choferId: 'nuevo', depositoAcordado: 200000 });
    expect(S.depositos).toHaveLength(1);
    expect(S.depositos[0]).toMatchObject({ driverId: 'nuevo', carId: 'ad', asignacionId: act.id, monto: 50000 });
    expect(estadoDepositoTramo(act)).toMatchObject({ acordado: 200000, pagado: 50000, falta: 150000 });
  });

  it('editar el depósito acordado de un tramo activo sin entrada en el historial crea la entrada sin cambiar fechas', () => {
    const c = ad({ historialChoferes: [] });
    expect(asignacionActiva(c).id).toBe('ad:actual');
    const o = autoConDepositoAcordado(c, 'ad:actual', 110000, 't-nuevo');
    expect(o.historialChoferes).toEqual([{ id: 't-nuevo', choferId: 'rodman', desde: '2026-12-03', hasta: null, estado: 'activa', depositoAcordado: 110000 }]);
    expect(o.inicio).toBe(c.inicio);
    expect(calc(o).debt).toBe(calc(c).debt);
  });
});
