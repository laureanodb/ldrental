// Un solo saldo de depósito: ficha, contrato, saldo final, cuenta corriente, Patrimonio, portal y bot dan lo mismo.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { saldoDeposito, saldosCuenta, totalDepositosFlota, saludDeDatos, gruposDuplicadosLedger, alertasCrudas,cobradoDelMes, calc, driverDebt } from '../src/calc.js';
import { asignacionesDeAuto, asignacionActiva, saldoFinalSalida } from '../src/asignaciones.js';
import { estadoDepositoTramo, textoEstadoDeposito, movimientosDeSalida, depositosPorCobrarTotal } from '../src/depositos-contrato.js';
import { desgloseDeposito, esMovimientoDeposito, saldoDeDeposito } from '../supabase/functions/_shared/depositos.js';
import { patrimonio } from '../src/forms/patrimonio.js';
import { driverForm, liquidacionForm, confirmarLiquidacion } from '../src/forms/driver.js';
import { fusionarDuplicadosLedger, depositoForm, saveDeposito } from '../src/forms/deposito.js';
import { depositosPorContratoHtml } from '../src/forms/depositos-contrato-ui.js';
import { cuentaCorrienteView } from '../src/forms/cuenta.js';
import { revisarDatos } from '../src/revisar-datos.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

vi.mock('jspdf', () => ({ jsPDF: class { constructor() { return new Proxy({}, { get: (_t, k) => (k === 'internal' ? { pageSize: { getWidth: () => 148, getHeight: () => 210 }, getNumberOfPages: () => 1 } : k === 'splitTextToSize' ? t => [t] : k === 'getNumberOfPages' ? () => 1 : () => {}) }); } } }));

const mov = (id, monto, tipo = 'garantia', o) => ({ id, driverId: 'ana', carId: 'a1', fecha: '2026-12-10', monto, tipo, ...o });
const PAGO = () => mov('d1', 300, 'garantia', { asignacionId: 't1', fecha: '2026-12-02' });
const MULTA = o => mov('d2', -50, 'descuento_multa', { nota: 'Multa Nº 7', ...o });
const activo = () => ({ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-12-01', monto: 1000, historialChoferes: [{ id: 't1', choferId: 'ana', desde: '2026-12-01', hasta: null, estado: 'activa', depositoAcordado: 300 }] });
const cerrado = () => ({ id: 'a1', patente: 'AA111AA', tipo: 'disponible', choferId: '', historialChoferes: [{ id: 't1', choferId: 'ana', desde: '2026-12-01', hasta: '2026-12-15', estado: 'cerrada', depositoAcordado: 300 }] });
const poner = o => { Object.assign(S, { cars: [activo()], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }], depositos: [], payments: [], multas: [], siniestros: [], gastos: [], mantenimientos: [], recordatorios: [], ...o }); tocarDatos(); };
const tramo = (c = S.cars[0], i = 0) => asignacionesDeAuto(c)[i];
const pantalla = () => document.getElementById('modal').textContent.replace(/\u00a0/g, ' ');
const plano = h => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.replace(/\u00a0/g, ' '); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 20, 12));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  S.profilesEnabled = false; S.profile = null; window.render = () => {};
  poner();
});
afterEach(() => vi.useRealTimers());

describe('qué forma el depósito', () => {
  it('pagos (también los viejos), devoluciones y descuentos; la semana adelantada no', () => {
    expect([undefined, '', 'garantia', 'cuota', 'descuento_multa', 'descuento_siniestro', 'devolucion', 'aplicacion', 'semana_adelantada', 'otro'].map(tipo => esMovimientoDeposito({ tipo }))).toEqual([true, true, true, true, true, true, true, true, false, false]);
    expect(esMovimientoDeposito(null)).toBe(false);
  });
  it('recibido, descontado o aplicado, devuelto y en custodia', () => {
    expect(desgloseDeposito([{ monto: 100 }, { monto: 200, tipo: 'cuota' }, { monto: -50, tipo: 'descuento_multa' }, { monto: -30, tipo: 'descuento_siniestro' }, { monto: -120, tipo: 'garantia', aplicado: 20 }, { monto: 999, tipo: 'semana_adelantada' }]))
      .toEqual({ recibido: 300, descontado: 100, devuelto: 100, custodia: 100 });
    expect(saldoDeDeposito([{ monto: 0.1 }, { monto: 0.2 }])).toBe(0.3);
  });
});

describe('depósito de 300 y multa de 50 descontada', () => {
  it('ficha, contrato, saldo final, cuenta corriente, Patrimonio, reportes, portal y bot: 250', async () => {
    poner({ depositos: [PAGO(), MULTA()], drivers: [{ id: 'ana', nombre: 'Ana Prueba', portalToken: 'tok', portalVisto: '2099-01-01' }] });
    expect([saldoDeposito('ana'), estadoDepositoTramo(tramo()).pagado, saldoFinalSalida(S.cars[0]).deposito, saldosCuenta('ana').deposito, patrimonio().garantias, totalDepositosFlota()]).toEqual([250, 250, 250, 250, 250, 250]);
    const db = { cars: S.cars, drivers: S.drivers, depositos: S.depositos, payments: [], multas: [], gastos: [], mantenimientos: [], app_settings: [], push_subscriptions: [] };
    expect((await cargarFuncion('portal-chofer', db).pedir('http://f/?id=ana&t=tok')).deposito).toBe(250);
    expect(await whatsapp(cargarFuncion('whatsapp-webhook', db), { texto: 'cuenta Ana Prueba' })).toMatch(/Depósito en garantía: \$ ?250/);
  });
  it('lo mismo con un siniestro', () => {
    poner({ depositos: [PAGO(), mov('d2', -80, 'descuento_siniestro')] });
    expect([saldoDeposito('ana'), estadoDepositoTramo(tramo()).pagado, saldoFinalSalida(S.cars[0]).deposito, patrimonio().garantias]).toEqual([220, 220, 220, 220]);
  });
  it('la ficha lista el descuento con su nombre', () => {
    poner({ depositos: [PAGO(), MULTA(), mov('d3', -10, 'descuento_siniestro')] });
    driverForm('ana');
    expect(pantalla()).toContain('Descuento por multa · Multa Nº 7');
    expect(pantalla()).toContain('Descuento por siniestro');
  });
  it('la alerta de depósito bajo mira el saldo con los descuentos', () => {
    poner({ depositos: [PAGO(), MULTA({ monto: -290 })], drivers: [{ id: 'ana', nombre: 'Ana', depositoObjetivo: 300 }] });
    expect(alertasCrudas().find(x => x.sub === 'Depósito de garantía bajo').t.replace(/\u00a0/g, ' ')).toMatch(/^Depósito: \$ ?10 de \$ ?300$/);
  });
  it('un depósito no es un ingreso ni baja la deuda', () => {
    const antes = [cobradoDelMes(0), calc(S.cars[0]).debt];
    poner({ depositos: [PAGO(), MULTA()] });
    expect([cobradoDelMes(0), calc(S.cars[0]).debt]).toEqual(antes);
    expect(patrimonio().pasivo).toBeGreaterThanOrEqual(250);
  });
});

describe('totales de lo que se debe', () => {
  it('incluyen a los inactivos y no restan un saldo negativo', () => {
    poner({ drivers: [{ id: 'ana' }, { id: 'baja', inactivo: true }, { id: 'neg', inactivo: true }], depositos: [PAGO(), { id: 'x', driverId: 'baja', fecha: '2026-01-01', monto: 100 }, { id: 'y', driverId: 'neg', fecha: '2026-01-01', monto: -70, tipo: 'garantia' }] });
    expect(totalDepositosFlota()).toBe(400);
    expect(patrimonio().garantias).toBe(400);
  });
});

describe('datos viejos: se devolvió el total sin mirar el descuento', () => {
  const viejos = () => [PAGO(), MULTA(), mov('d3', -300, 'garantia', { carId: undefined, fecha: '2026-12-15', nota: 'Liquidación final' })];
  it('la ficha y la cuenta corriente avisan, y los datos no se tocan', () => {
    poner({ cars: [cerrado()], drivers: [{ id: 'ana', nombre: 'Ana', inactivo: true }], depositos: viejos() });
    const antes = JSON.stringify(S.depositos);
    driverForm('ana');
    expect(pantalla()).toMatch(/se devolvió de más \$ ?50, para revisar/);
    cuentaCorrienteView('ana');
    expect(pantalla()).toMatch(/Depósito de garantía: se devolvió de más \$ ?50, para revisar/);
    expect(totalDepositosFlota()).toBe(0);
    expect(JSON.stringify(S.depositos)).toBe(antes);
  });
  it('la liquidación no corrige sola el negativo ni se lo cobra', async () => {
    poner({ depositos: [mov('d3', -50)] });
    liquidacionForm('ana');
    expect(pantalla()).toContain('No entra en esta liquidación');
    await confirmarLiquidacion('ana');
    expect(S.depositos).toHaveLength(1);
  });
  it('si lo que se pasó fue un descuento, no dice que se devolvió', () => {
    poner({ depositos: [MULTA()] });
    driverForm('ana');
    expect(pantalla()).toMatch(/se descontó de más \$ ?50, para revisar/);
  });
});

describe('duplicados', () => {
  it('dos descuentos iguales no son duplicados y fusionar no los borra', async () => {
    poner({ depositos: [PAGO(), MULTA({ id: 'm1' }), MULTA({ id: 'm2' }), mov('s1', -30, 'descuento_siniestro'), mov('s2', -30, 'descuento_siniestro')] });
    expect(gruposDuplicadosLedger('ana', 'garantia')).toEqual([]);
    expect(saludDeDatos().filter(x => /duplicado/.test(x.texto))).toEqual([]);
    await fusionarDuplicadosLedger('ana', 'garantia');
    expect(S.depositos).toHaveLength(5);
  });
  it('un descuento igual a una devolución tampoco; dos pagos iguales, sí', async () => {
    poner({ depositos: [MULTA(), mov('dev', -50), mov('p1', 100), mov('p2', 100, 'cuota')] });
    expect(gruposDuplicadosLedger('ana', 'garantia').map(g => g.map(x => x.id).sort())).toEqual([['p1', 'p2']]);
    expect(saludDeDatos().filter(x => /duplicado/.test(x.texto))).toHaveLength(1);
    await fusionarDuplicadosLedger('ana', 'garantia');
    expect(S.depositos.map(x => x.id).sort()).toEqual(['d2', 'dev', expect.stringMatching(/^p[12]$/)]);
  });
});

describe('contrato cerrado', () => {
  it('muestra los cuatro números y no dice que falta', () => {
    poner({ cars: [cerrado()], depositos: [PAGO(), MULTA(), mov('d3', -250, 'garantia', { asignacionId: 't1', fecha: '2026-12-16' })] });
    const e = estadoDepositoTramo(tramo());
    expect(e).toMatchObject({ recibido: 300, descontado: 50, devuelto: 250, custodia: 0, falta: 0, cerrado: true });
    expect(textoEstadoDeposito(e)).toBe('recibido $300 · descontado o aplicado $50 · devuelto $250 · en custodia $0');
    const html = plano(depositosPorContratoHtml('ana'));
    expect(html).toContain('devuelto'); expect(html).not.toContain('falta');
    expect(depositosPorCobrarTotal()).toBe(0);
  });
  it('lo devuelto o descontado después del cierre, sin contrato anotado, es del único que tuvo; un pago no', () => {
    poner({ cars: [cerrado()], depositos: [PAGO(), MULTA({ fecha: '2026-12-18' }), mov('d3', -250, 'garantia', { carId: undefined, fecha: '2026-12-19' }), mov('d4', 40, 'garantia', { fecha: '2026-12-19' })] });
    expect(estadoDepositoTramo(tramo()).custodia).toBe(0);
    expect(saldoDeposito('ana')).toBe(40);
  });
  it('Revisar datos usa las mismas palabras', () => {
    poner({ cars: [cerrado()], depositos: [PAGO(), mov('d3', -350, 'garantia', { asignacionId: 't1', fecha: '2026-12-16' })] });
    const L = revisarDatos({ ...S, hoy: '2026-12-20' }).filter(x => x.tipo === 'depositos' && x.entidad === 'car');
    expect(L).toHaveLength(1);
    expect(L[0].detalle).toContain(textoEstadoDeposito(estadoDepositoTramo(tramo())));
    expect(L[0].detalle).toContain('se devolvió de más $50, para revisar');
  });
});

describe('liquidar y devolver', () => {
  it('la liquidación saca 250 (no 300), separa lo aplicado a la deuda y deja todo en cero', async () => {
    poner({ depositos: [PAGO(), MULTA()], cars: [{ ...activo(), inicio: '2026-12-20', historialChoferes: [{ ...activo().historialChoferes[0], inicioContrato: '2026-12-01' }] }], drivers: [{ id: 'ana', nombre: 'Ana', adelantos: [{ id: 'x', fecha: '2026-12-05', monto: 100 }] }] });
    const deuda = driverDebt('ana');
    expect(deuda).toBe(100);
    await confirmarLiquidacion('ana');
    const L = S.depositos.filter(x => x.nota === 'Liquidación final');
    expect(L).toEqual([expect.objectContaining({ monto: -100, asignacionId: 't1', carId: 'a1', tipo: 'aplicacion' }), expect.objectContaining({ monto: -150, asignacionId: 't1', carId: 'a1', tipo: 'devolucion' })]);
    expect(driverDebt('ana')).toBe(0);
    expect(S.drivers[0].inactivo).toBe(true);
    expect(saldoDeposito('ana')).toBe(0);
    expect(estadoDepositoTramo(tramo())).toMatchObject({ recibido: 300, descontado: 150, devuelto: 150, custodia: 0, falta: 0, cerrado: true });
  });
  it('una devolución cargada después de cerrar sale del contrato cerrado, no del nuevo', async () => {
    const otro = { ...activo(), id: 'a2', patente: 'BB222BB', inicio: '2026-12-16', historialChoferes: [{ id: 't2', choferId: 'ana', desde: '2026-12-16', hasta: null, estado: 'activa', depositoAcordado: 100 }] };
    poner({ cars: [cerrado(), otro], depositos: [PAGO(), mov('d9', 100, 'garantia', { carId: 'a2', asignacionId: 't2', fecha: '2026-12-16' })] });
    depositoForm('ana');
    document.getElementById('dp_mov').value = 'devolucion';
    document.getElementById('dp_monto').value = '300';
    await saveDeposito('ana');
    expect(estadoDepositoTramo(tramo()).custodia).toBe(0);
    expect(estadoDepositoTramo(asignacionActiva(S.cars[1])).pagado).toBe(100);
    expect(saldoDeposito('ana')).toBe(100);
  });
  it('repartida entre dos contratos y lo que está sin asignar, cada uno queda en cero y no parece duplicada', () => {
    const otro = { ...cerrado(), id: 'a2', historialChoferes: [{ ...cerrado().historialChoferes[0], id: 't2' }] };
    const suelto = mov('d8', 50, 'garantia', { carId: undefined, fecha: '2026-11-01' });
    poner({ cars: [cerrado(), otro], depositos: [PAGO(), mov('d9', 300, 'garantia', { carId: 'a2', asignacionId: 't2' }), suelto] });
    const L = movimientosDeSalida('ana', 650, { fecha: '2026-12-20', nota: 'Liquidación final' }, { aplicado: 400, grupo: 'g' });
    expect(L.map(m => [m.asignacionId, m.monto, m.aplicado])).toEqual([['t1', -300, 300], ['t2', -300, 100], [undefined, -50, 0]]);
    poner({ cars: S.cars, depositos: S.depositos.concat(L.map((m, i) => ({ id: 'n' + i, ...m }))) });
    expect([tramo(), tramo(S.cars[1])].map(a => estadoDepositoTramo(a).custodia)).toEqual([0, 0]);
    expect(saldoDeposito('ana')).toBe(0);
    expect(gruposDuplicadosLedger('ana', 'garantia')).toEqual([]);
  });
  it('si sigue con otro auto, el saldo final deja el depósito de ese otro contrato y nunca supera la ficha', () => {
    const otro = { ...activo(), id: 'a2', historialChoferes: [{ ...activo().historialChoferes[0], id: 't2' }] };
    poner({ cars: [activo(), otro], depositos: [PAGO(), mov('d9', 100, 'garantia', { carId: 'a2', asignacionId: 't2' })] });
    expect(saldoFinalSalida(S.cars[0]).deposito).toBe(300);
    expect(saldoFinalSalida(S.cars[1]).deposito).toBe(100);
    // Un descuento sin auto no se sabe de qué contrato es, pero igual baja lo que se puede devolver.
    poner({ cars: S.cars, depositos: [PAGO(), MULTA({ carId: undefined })] });
    expect(saldoFinalSalida(S.cars[0]).deposito).toBe(250);
  });
});
