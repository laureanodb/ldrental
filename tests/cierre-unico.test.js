// Un solo cierre de contrato: por cualquier camino, el alquiler adeudado queda en el chofer que se va (una sola vez), el
// auto queda limpio para el próximo y la deuda total no cambia. Y la liquidación final con el depósito. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { calc, cobradoDelMes, driverDebt, flujoCajaReal, saldoDeposito, saldoSemanaAdelantada } from '../src/calc.js';
import { cerrarYAsignarForm, confirmarCerrarYAsignar } from '../src/forms/asignaciones-ui.js';
import { carForm, editarFichaAuto, saveCar } from '../src/forms/car.js';
import { confirmarVenta, delCar, venderAutoForm } from '../src/forms/car-acciones.js';
import { asignarChoferForm, guardarAsignacionChofer, quitarChofer, quitarAutoDeChofer } from '../src/forms/asignacion.js';
import { actualizarLiquidacion, addConceptoRow, confirmarLiquidacion, delDriver, liquidacionForm, toggleInactivo } from '../src/forms/driver.js';
import { avisoMontoCobro, delPay, payForm, savePay, toggleDepositado } from '../src/forms/payment.js';
import { delDeposito, delSemanaAdelantada } from '../src/forms/deposito.js';
import { restaurarPapelera } from '../src/forms/papelera.js';
import { cruzar } from '../src/forms/cruce.js';
import { viewCobros } from '../src/views/cobros.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const textos = vi.hoisted(() => []);
vi.mock('jspdf', () => ({ jsPDF: class { constructor() { return new Proxy({}, { get: (_t, k) => (k === 'internal' ? { pageSize: { getWidth: () => 148, getHeight: () => 210 } } : k === 'splitTextToSize' ? t => [t] : k === 'getNumberOfPages' ? () => 1 : k === 'text' ? t => { textos.push(String(t)); } : () => {}) }); } } }));

const HOY = '2026-12-22';
const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-11-26', monto: 100000, valorSemanal: 100000, historialChoferes: [{ id: 't1', choferId: 'ana', desde: '2026-11-26', hasta: null, estado: 'activa' }], ...o });
const conSobras = o => auto({ deudaInicial: 20000, deudaInicialNota: 'vieja', ajustesDeuda: [{ id: 'j', fecha: '2026-12-05', monto: 5000 }], ...o });
const dep = (monto, o) => ({ id: 'd' + monto, driverId: 'ana', carId: 'a1', asignacionId: 't1', fecha: '2026-12-01', monto, tipo: 'garantia', ...o });
const ana = o => ({ id: 'ana', nombre: 'Ana Prueba', ...o }), beto = o => ({ id: 'beto', nombre: 'Beto Prueba', ...o });
const COLS = ['cars', 'drivers', 'payments', 'depositos', 'multas'];
let base;
function armar(o) {
  const d = { cars: [conSobras()], drivers: [ana(), beto()], payments: [], depositos: [], multas: [], ...o };
  Object.assign(S, d, { gastos: [], siniestros: [], mantenimientos: [], inspecciones: [], recordatorios: [], sanciones: [], encuestas: [] });
  tocarDatos();
  base = usarBaseFalsa(Object.fromEntries(COLS.map(k => [k, d[k]])));
}
const A = (id = 'a1') => S.cars.find(c => c.id === id), D = (id = 'ana') => S.drivers.find(d => d.id === id);
const toastTxt = () => ((document.querySelector('.toast') || {}).textContent || '').replace(/\u00a0/g, ' ');
const modal = () => document.getElementById('modal').textContent.replace(/\u00a0/g, ' ');
const poner = (id, v) => { document.getElementById(id).value = v; };
const cobros = () => S.payments.filter(p => p.metodo === 'deposito');
const suma = (L, tipo) => L.filter(x => x.tipo === tipo).reduce((a, x) => a + x.monto, 0);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 22, 12));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  document.querySelectorAll('.toast').forEach(t => t.remove());
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  settings.mesesCerrados = []; settings.papelera = []; textos.length = 0;
  window.render = () => {}; window.carForm = () => {}; window.driverForm = () => {};
  armar();
});
afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; });

/* ---------- Todos los caminos ---------- */
async function guardarFicha(cambios) {
  carForm('a1'); editarFichaAuto();
  Object.entries(cambios).forEach(([k, v]) => poner(k, v));
  const btn = document.querySelector('#modal .stickysave .btn');
  for (let i = 0; i < 5 && A().choferId === 'ana'; i++) await saveCar(btn, 'a1');
}
const abrirAsignar = nuevo => { cerrarYAsignarForm('a1'); if (nuevo) { const s = document.getElementById('cya_chofer'); s.value = 'beto'; } };
const CAMINOS = {
  'Finalizar contrato y asignar otro': [async () => { abrirAsignar(true); await confirmarCerrarYAsignar('a1'); }, 'beto'],
  'Cerrar sin asignar a nadie': [async () => { abrirAsignar(); await confirmarCerrarYAsignar('a1'); }, ''],
  'Asignar chofer': [async () => { asignarChoferForm('a1'); poner('ac_chofer', 'beto'); poner('ac_inicio', HOY); await guardarAsignacionChofer('a1'); }, 'beto'],
  'Quitar chofer': [() => quitarChofer('a1'), ''],
  'Quitar auto desde el chofer': [() => quitarAutoDeChofer('ana', 'a1'), ''],
  'Marcar inactivo y liberar': [() => toggleInactivo('ana', true), ''],
  'Vender el auto': [async () => { venderAutoForm('a1'); await confirmarVenta('a1'); }, ''],
  'Ficha: Disponible': [() => guardarFicha({ c_tipo: 'disponible' }), ''],
  'Ficha: En taller': [() => guardarFicha({ c_tipo: 'taller' }), ''],
  'Ficha: otro chofer': [() => guardarFicha({ c_chofer: 'beto', c_inicio: HOY }), 'beto'],
};
describe('el botón de la ficha del auto', () => {
  it('dice "Finalizar contrato y asignar otro", igual que la ventana que abre', () => {
    carForm('a1');
    const btn = [...document.querySelectorAll('#modal button')].find(b => (b.getAttribute('onclick') || '').startsWith('cerrarYAsignarForm('));
    expect(btn.textContent).toBe('Finalizar contrato y asignar otro');
    expect(modal()).not.toContain('Cerrar y asignar otro');
    cerrarYAsignarForm('a1');
    expect(document.querySelector('#modal h3').textContent).toBe('Finalizar contrato y asignar otro — AA111AA');
  });
});
describe('cada camino deja la deuda en quien corresponde', () => {
  Object.entries(CAMINOS).forEach(([nombre, [hacer, nuevo]]) => it(nombre, async () => {
    const debia = driverDebt('ana');
    expect(debia).toBe(315000); // 3 semanas + 20.000 de deuda inicial − 5.000 de ajuste
    await hacer();
    expect(A().choferId).toBe(nuevo);
    expect(driverDebt('ana')).toBe(debia);
    expect(D().cargosOtros).toEqual([expect.objectContaining({ id: 'saldo-t1', concepto: 'Saldo de alquiler', monto: debia, carId: 'a1', asignacionId: 't1', pagosIncluidos: [] })]);
    expect(A().historialChoferes[0]).toMatchObject({ id: 't1', desde: '2026-11-26', inicioContrato: '2026-11-26', estado: 'cerrada', tarifas: [{ monto: 100000 }], saldoFinal: { alquiler: debia, alquilerPasadoAOtras: true, cargoId: 'saldo-t1' } });
    expect(A().historialChoferes[0].hasta).toBeTruthy();
    expect([+A().deudaInicial || 0, (A().ajustesDeuda || []).length, A().corteDeuda || null]).toEqual([0, 0, null]);
    if (nuevo) expect([calc(A()).debt, driverDebt('beto'), A().historialChoferes.length]).toEqual([0, 0, 2]);
    // Y quedó así en la base, no solo en pantalla.
    expect(base.filas('drivers').find(x => x.id === 'ana').cargosOtros).toHaveLength(1);
    expect(base.filas('cars')[0].choferId).toBe(nuevo);
  }));
  it('avisa cuánto queda anotado antes de guardar desde la ficha', async () => {
    carForm('a1'); editarFichaAuto(); poner('c_tipo', 'disponible');
    await saveCar(document.querySelector('#modal .stickysave .btn'), 'a1');
    expect(A().choferId).toBe('ana');
    expect(toastTxt()).toMatch(/Ana Prueba debe \$ ?315\.000 de alquiler: queda anotado/);
  });
  it('la opción de no pasar la deuda sigue, y queda registrado quién la eligió', async () => {
    abrirAsignar(true); document.getElementById('cya_pasar').checked = false;
    await confirmarCerrarYAsignar('a1');
    expect(D().cargosOtros || []).toEqual([]);
    expect(A().historialChoferes[0].saldoFinal).toMatchObject({ alquiler: 315000, alquilerNoPasado: { fecha: HOY, usuario: 'admin@ejemplo.com' } });
  });
  it('corregir la ficha sin cambiar el chofer no cierra nada', async () => {
    carForm('a1'); editarFichaAuto(); poner('c_notas', 'nota');
    // happy-dom no respeta el `selected` de este desplegable (un navegador sí): se comprueba y se elige a mano.
    expect(document.querySelector('#c_chofer option[selected]').value).toBe('ana'); poner('c_chofer', 'ana');
    await saveCar(document.querySelector('#modal .stickysave .btn'), 'a1');
    expect(toastTxt()).toBe('✓ Auto guardado');
    expect(A()).toMatchObject({ choferId: 'ana', notas: 'nota',deudaInicial: 20000 });
    expect(A().historialChoferes[0].hasta).toBeNull();
    expect(D().cargosOtros).toBeUndefined();
  });
  it('un financiado no pasa cuotas a otras deudas', async () => {
    armar({ cars: [auto({ tipo: 'financiado', monto: 120, cuotas: 80, total: 9600, registrarPagosEnApp: true })] });
    await quitarChofer('a1');
    expect(A()).toMatchObject({ choferId: '', tipo: 'disponible' });
    expect(D().cargosOtros).toBeUndefined();
  });
});

describe('un pago que entra después baja esa deuda, haya sido como haya sido el cierre', () => {
  const FINAL = { 'Liquidación final': [async () => { liquidacionForm('ana'); await confirmarLiquidacion('ana'); }, ''] };
  const desdeLaApp = async () => {
    payForm('a1'); poner('p_tipo', 'alquiler'); poner('p_monto', '100000'); poner('p_fecha', '2026-12-10'); avisoMontoCobro();
    poner('p_deQuien', 't1'); await savePay({});
  };
  const desdeElBot = async () => {
    const db = { ...Object.fromEntries(COLS.map(k => [k, JSON.parse(JSON.stringify(S[k]))])), gastos: [], mantenimientos: [], repuestos: [], proveedores: [], recordatorios: [] };
    const f = cargarFuncion('whatsapp-webhook', db);
    await whatsapp(f, { texto: 'cobré 100000 AA111AA 10/12/2026 Ana' });
    const boton = JSON.parse(f.mensajes.at(-1)).interactive.action.buttons[0].reply;
    expect(boton.title).toBe('Registrar');
    await whatsapp(f, { accion: JSON.parse(boton.id.slice(3)) });
    COLS.forEach(k => { S[k] = db[k]; }); tocarDatos();
  };
  Object.entries({ ...CAMINOS, ...FINAL }).forEach(([nombre, [hacer, nuevo]]) => Object.entries({ app: desdeLaApp, bot: desdeElBot }).forEach(([lado, pagar]) => it(nombre + ' (' + lado + ')', async () => {
    await hacer();
    expect([A().choferId, driverDebt('ana')]).toEqual([nuevo, 315000]);
    await pagar();
    expect(S.payments).toHaveLength(1);
    expect(S.payments[0]).toMatchObject({ choferId: 'ana', carId: 'a1', tipo: 'cargo', monto: 100000, asignacionId: 't1', fueraDeContrato: true, imputadoACargo: { driverId: 'ana', cargoId: 'saldo-t1', monto: 100000 } });
    expect(driverDebt('ana')).toBe(215000);
    if (nuevo) expect([calc(A()).paid, driverDebt('beto')]).toEqual([0, 0]);
  })));
});

describe('si falla a mitad de camino', () => {
  it('no se guarda la deuda: el auto no se toca', async () => {
    base.fallar('drivers', 'se cortó');
    await quitarChofer('a1');
    expect([A().choferId, D().cargosOtros]).toEqual(['ana', undefined]);
  });
  it('falla el auto: avisa qué quedó y repetirlo no duplica', async () => {
    base.fallar('cars', 'se cortó');
    await quitarChofer('a1');
    expect(toastTxt()).toMatch(/Quedó a medias.*ya está anotado.*no se duplica/);
    base.arreglar('cars');
    await quitarChofer('a1');
    expect(D().cargosOtros).toHaveLength(1);
    expect([A().choferId, driverDebt('ana')]).toEqual(['', 315000]);
  });
  it('inactivo: si no se puede cerrar el contrato, no queda inactivo', async () => {
    base.fallar('cars', 'se cortó');
    await toggleInactivo('ana', true);
    expect(D().inactivo).toBeFalsy();
  });
});

describe('borrar un chofer', () => {
  const casos = {
    'con contrato activo': [{}, /contrato activo \(AA111AA\)/],
    'con deuda': [{ cars: [], drivers: [ana({ cargosOtros: [{ id: 'x', fecha: '2026-12-01', monto: 900 }] })] }, /debe \$ ?900/],
    'con depósito en custodia': [{ cars: [], depositos: [dep(500)] }, /\$ ?500 de depósito en custodia/],
  };
  Object.entries(casos).forEach(([nombre, [datos, dice]]) => it(nombre + ' no se puede, y explica', async () => {
    armar(datos); await delDriver('ana');
    expect(D()).toBeTruthy();
    expect(toastTxt()).toMatch(dice);
    expect(toastTxt()).toContain('Primero se cierra el contrato y se marca inactivo');
  }));
  it('sin nada pendiente, sí', async () => { armar({ cars: [] }); await delDriver('ana'); expect(D()).toBeUndefined(); });
});

/* ---------- Liquidación final ---------- */
describe('liquidación final', () => {
  const debe = () => ({ // alquiler 300.000 + multa 40.000 + adelanto 10.000 + otra deuda 50.000 = 400.000
    cars: [auto()], drivers: [ana({ adelantos: [{ id: 'ad', fecha: '2026-12-03', monto: 10000 }], cargosOtros: [{ id: 'fr', fecha: '2026-12-02', monto: 50000, concepto: 'Franquicia' }] }), beto()],
    multas: [{ id: 'm1', choferId: 'ana', carId: 'a1', fecha: '2026-12-04', monto: 40000, estado: 'pendiente' }],
  });
  const danos = (motivo, monto) => { addConceptoRow(); const f = [...document.querySelectorAll('.d-concepto')].pop(); f.querySelector('.d-concepto-motivo').value = motivo; f.querySelector('.d-concepto-monto').value = monto; actualizarLiquidacion(); };
  const liquidar = async () => { liquidacionForm('ana'); await confirmarLiquidacion('ana'); };
  function cuadra(aplicado, devuelto) {
    expect(cobros().reduce((a, p) => a + p.monto, 0)).toBe(aplicado);
    expect([0 - suma(S.depositos, 'aplicacion'), 0 - suma(S.depositos, 'devolucion')]).toEqual([aplicado, devuelto]);
    expect(saldoDeposito('ana')).toBe(0);
    cobros().forEach(p => {
      const M = S.depositos.filter(m => m.paymentId === p.id);
      expect(M.reduce((a, m) => a - m.monto, 0)).toBe(p.monto);
      expect(M.map(m => m.id)).toContain(p.depositoId);
      expect(p).toMatchObject({ depositado: true, grupoCobro: 'liq-ana-1', fecha: HOY });
      M.forEach(m => expect(m).toMatchObject({ carId: 'a1', asignacionId: 't1', fecha: HOY, detalle: expect.any(String) }));
    });
  }

  it('el depósito sobra: paga todo y devuelve el resto', async () => {
    armar({ ...debe(), depositos: [dep(500000)] });
    expect(driverDebt('ana')).toBe(400000);
    await liquidar();
    cuadra(400000, 100000);
    expect(driverDebt('ana')).toBe(0);
    expect(cobros().map(p => [p.tipo, p.monto]).sort()).toEqual([['adelanto', 10000], ['cargo', 300000], ['cargo', 50000], ['multa', 40000]]);
    expect(S.multas[0]).toMatchObject({ estado: 'pagada' });
    expect(A()).toMatchObject({ tipo: 'disponible', choferId: '' });
    expect(D()).toMatchObject({ inactivo: true, liquidacion: { estado: 'cerrada' } });
    expect(textos.join('|').replace(/\u00a0/g, ' ')).toMatch(/Monto a devolver: \$ ?100\.000/);
  });
  it('el depósito alcanza justo', async () => {
    armar({ ...debe(), depositos: [dep(400000)] });
    await liquidar(); cuadra(400000, 0);
    expect(driverDebt('ana')).toBe(0);
  });
  it('no alcanza: lo que falta queda como deuda aunque esté inactivo, y el PDF nunca devuelve en negativo', async () => {
    armar({ ...debe(), depositos: [dep(320000)] });
    await liquidar(); cuadra(320000, 0);
    expect(D().inactivo).toBe(true);
    expect(driverDebt('ana')).toBe(80000);
    const pdf = textos.join('|').replace(/\u00a0/g, ' ');
    expect(pdf).toMatch(/Queda debiendo: \$ ?80\.000/);
    expect(pdf).not.toMatch(/Monto a devolver|-\$|\$ ?-/);
  });
  it('sin depósito: la deuda total es la misma antes y después', async () => {
    armar(debe()); await liquidar();
    expect(driverDebt('ana')).toBe(400000);
    expect([S.payments, S.depositos]).toEqual([[], []]);
  });
  it('una multa que se cubre en parte pasa a otras deudas y no se cuenta dos veces', async () => {
    armar({ ...debe(), depositos: [dep(380000)] });
    await liquidar(); cuadra(380000, 0);
    expect(S.multas[0]).toMatchObject({ estado: 'pendiente', descontada: true });
    expect(driverDebt('ana')).toBe(20000);
  });
  it('los daños se ven en el detalle, quedan anotados y se cubren con el depósito', async () => {
    armar({ cars: [auto()], depositos: [dep(500000)] });
    liquidacionForm('ana');
    ['Alquiler', 'Multas', 'Adelantos', 'Seguro', 'Otras deudas', 'Daños agregados', 'Depósito', 'Semana adelantada'].forEach(t => expect(modal()).toContain(t));
    expect(modal()).toMatch(/Monto a devolver\$ ?200\.000/);
    danos('Paragolpes', '250.000');
    expect(modal()).toMatch(/Paragolpes \$ ?250\.000: \$ ?200\.000 con el depósito · queda debiendo \$ ?50\.000/);
    expect(modal()).toMatch(/Queda debiendo\$ ?50\.000/);
    await confirmarLiquidacion('ana');
    expect(D().cargosOtros.map(x => [x.concepto, x.monto])).toEqual([['Saldo de alquiler', 300000], ['Paragolpes', 250000]]);
    expect(driverDebt('ana')).toBe(50000);
  });
  it('la semana adelantada se usa primero', async () => {
    armar({ cars: [auto()], depositos: [dep(100000), dep(250000, { id: 's', tipo: 'semana_adelantada' })] });
    await liquidar();
    expect([saldoSemanaAdelantada('ana'), saldoDeposito('ana'), driverDebt('ana')]).toEqual([0, 0, 0]);
    expect([suma(S.depositos, 'aplicacion'), suma(S.depositos, 'devolucion')]).toEqual([-50000, -50000]);
  });
  it('las cuotas que todavía no vencieron entran al final', async () => {
    armar({ cars: [auto()], drivers: [ana({ cargosOtros: [{ id: 'q', fecha: '2026-12-10', monto: 100000, cuotas: 4, frecuenciaCuotas: 'mensual', concepto: 'Celular' }] }), beto()], depositos: [dep(360000)] });
    expect(driverDebt('ana')).toBe(325000);
    await liquidar(); cuadra(360000, 0);
    expect(D().liquidacion.plan.quedaDebiendo).toBe(40000);
    expect(driverDebt('ana')).toBe(0); // lo que falta son cuotas sin vencer: se deben cuando venzan
  });
  it('un financiado se libera sin mezclar sus cuotas en dólares', async () => {
    armar({ cars: [auto({ tipo: 'financiado', monto: 120, cuotas: 80, total: 9600, registrarPagosEnApp: true })], depositos: [dep(1000, { carId: undefined, asignacionId: undefined })] });
    liquidacionForm('ana'); expect(modal()).toContain('van en dólares');
    await confirmarLiquidacion('ana');
    expect(A().choferId).toBe('');
    expect(cobros()).toEqual([]);
    expect(suma(S.depositos, 'devolucion')).toBe(-1000);
    expect(D().liquidacion.plan.cuotasUSD).toBeGreaterThan(0);
  });

  ['cars', 'drivers', 'depositos', 'payments', 'multas'].forEach(tabla => it('si falla ' + tabla + ', avisa, y repetir termina sin duplicar', async () => {
    armar({ ...debe(), depositos: [dep(500000)] });
    base.fallar(tabla, 'se cortó'); await liquidar();
    expect(D().inactivo).toBeFalsy();
    expect(toastTxt()).toMatch(/^⚠/);
    if (['depositos', 'payments', 'multas'].includes(tabla)) { expect(toastTxt()).toMatch(/Ya quedó hecho: .*no se duplica nada/); expect(modal()).toContain('quedó por la mitad'); }
    await confirmarLiquidacion('ana'); // sigue fallando: tampoco duplica
    base.arreglar(tabla); await confirmarLiquidacion('ana');
    cuadra(400000, 100000);
    expect(driverDebt('ana')).toBe(0);
    const ids = S.payments.concat(S.depositos).map(x => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(D().cargosOtros).toHaveLength(2);
    expect(D().adelantos).toHaveLength(2);
    expect([base.filas('payments').length, base.filas('depositos').length]).toEqual([S.payments.length, S.depositos.length]);
  }));
  it('confirmar de nuevo cuando ya terminó, o dos toques juntos, no registran otra', async () => {
    armar({ ...debe(), depositos: [dep(500000)] });
    liquidacionForm('ana');
    await Promise.all([confirmarLiquidacion('ana'), confirmarLiquidacion('ana')]);
    const antes = JSON.stringify([S.payments, S.depositos, S.drivers]);
    await confirmarLiquidacion('ana');
    expect(JSON.stringify([S.payments, S.depositos, S.drivers])).toBe(antes);
    cuadra(400000, 100000);
  });
  it('mes cerrado y sin ser administrador: no empieza', async () => {
    armar({ ...debe(), depositos: [dep(500000)] });
    settings.mesesCerrados = ['2026-12']; S.profilesEnabled = true; S.profile = { rol: 'empleado', activo: true };
    await confirmarLiquidacion('ana');
    expect([A().choferId, S.payments.length, S.depositos.length]).toEqual(['ana', 0, 1]);
  });
});

describe('el depósito aplicado', () => {
  beforeEach(async () => {
    armar({ cars: [auto()], drivers: [ana({ adelantos: [{ id: 'ad', fecha: '2026-12-03', monto: 10000 }] }), beto()], multas: [{ id: 'm1', choferId: 'ana', carId: 'a1', fecha: '2026-12-04', monto: 40000, estado: 'vencida' }], depositos: [dep(500000)] });
    liquidacionForm('ana'); await confirmarLiquidacion('ana');
  });
  it('cuenta como ingreso pero no como plata nueva: ni por depositar, ni en la caja, ni en el banco', async () => {
    expect(cobradoDelMes(0)).toBe(350000);
    expect(flujoCajaReal(1)[0].cobrado).toBe(0);
    const html = viewCobros();
    expect(html).not.toContain('Sin depositar');
    expect(html).toContain('Depósito aplicado');
    const r = cruzar([{ fecha: HOY, monto: 300000 }], S.payments);
    expect([r.ok.length, r.faltan.length, r.sinMov.length]).toEqual([0, 1, 0]);
    await toggleDepositado(cobros()[0].id);
    expect(cobros().every(p => p.depositado)).toBe(true);
  });
  const deshecho = (tipo, monto) => { expect(driverDebt('ana')).toBe(monto); expect(saldoDeposito('ana')).toBe(monto); expect(cobros().some(p => p.tipo === tipo)).toBe(false); };
  [['cargo', 300000], ['multa', 40000], ['adelanto', 10000]].forEach(([tipo, monto]) => {
    it('borrar el cobro (' + tipo + ') devuelve la plata al depósito y la deuda', async () => { await delPay(cobros().find(p => p.tipo === tipo).id); deshecho(tipo, monto); });
    it('borrar el movimiento (' + tipo + ') hace lo mismo', async () => { await delDeposito(cobros().find(p => p.tipo === tipo).depositoId); deshecho(tipo, monto); });
  });
  it('si falla en el medio avisa, y repetir termina', async () => {
    const p = cobros().find(x => x.tipo === 'multa');
    base.fallar('payments', 'se cortó'); await delPay(p.id);
    expect(toastTxt()).toContain('Quedó a medias');
    base.arreglar('payments'); await delPay(p.id);
    deshecho('multa', 40000);
    expect(S.multas[0].estado).toBe('vencida');
  });
  it('no se recupera una sola mitad de la papelera', async () => {
    await delPay(cobros().find(p => p.tipo === 'cargo').id);
    const antes = [S.payments.length, S.depositos.length];
    for (const x of settings.papelera.slice()) await restaurarPapelera(x.id);
    expect([S.payments.length, S.depositos.length]).toEqual(antes);
    expect(toastTxt()).toContain('no se puede recuperar solo');
  });
  it('un auto con esos cobros no se puede borrar', async () => { await delCar('a1'); expect(A()).toBeTruthy(); });
});
it('la semana adelantada usada también se deshace con su cobro', async () => {
  armar({ cars: [auto()], depositos: [dep(300000, { tipo: 'semana_adelantada' })] });
  liquidacionForm('ana'); await confirmarLiquidacion('ana');
  await delSemanaAdelantada(cobros()[0].depositoId);
  expect([cobros().length, saldoSemanaAdelantada('ana'), driverDebt('ana')]).toEqual([0, 300000, 300000]);
});

/* ---------- Bot ---------- */
describe('asignar desde WhatsApp', () => {
  let db;
  const TS = () => Math.floor(Date.now() / 60000);
  const accion = o => ({ a: 'asignar', c: 'a1', d: 'beto', m: 120000, f: HOY, o: 'ana', ts: TS(), ...o });
  const bot = (x, op) => whatsapp(cargarFuncion('whatsapp-webhook', db, op), typeof x === 'string' ? { texto: x } : { accion: x });
  const enApp = () => { COLS.forEach(k => { S[k] = db[k]; }); tocarDatos(); };
  beforeEach(() => { db = { cars: [conSobras()], drivers: [ana(), beto()], payments: [], depositos: [dep(500)], multas: [], gastos: [], mantenimientos: [], repuestos: [], proveedores: [], recordatorios: [], app_settings: [] }; enApp(); });

  it('la deuda queda en quien se va y el nuevo arranca en cero, igual que en la app', async () => {
    const debia = driverDebt('ana');
    expect(await bot('asignar AA111AA Beto 120000')).toMatch(/Debe \$ ?315\.000 de alquiler: queda anotado/);
    expect(await bot(accion())).toMatch(/asignado a Beto Prueba[^]*Ana Prueba quedó debiendo \$ ?315\.000/);
    enApp();
    expect([driverDebt('ana'), driverDebt('beto'), calc(A()).debt]).toEqual([debia, 0, 0]);
    expect(A()).toMatchObject({ choferId: 'beto', monto: 120000, inicio: HOY, deudaInicial: 0, ajustesDeuda: [], corteDeuda: null });
    expect(A().historialChoferes[0].saldoFinal).toMatchObject({ alquiler: debia, alquilerPasadoAOtras: true, deposito: 500 });
    expect(await bot('cuenta Ana Prueba')).toMatch(/Deuda: \$ ?315\.000/);
  });
  it('también cierra el otro auto del chofer nuevo', async () => {
    db.cars.push(auto({ id: 'a2', patente: 'BB222BB', choferId: 'beto', historialChoferes: [{ id: 't2', choferId: 'beto', desde: '2026-11-26', hasta: null }] }));
    await bot(accion()); enApp();
    expect(A('a2')).toMatchObject({ choferId: '', tipo: 'disponible' });
    expect(driverDebt('beto')).toBe(300000);
  });
  it('si Meta reenvía el mensaje no duplica, ni aunque después haya cambiado de manos', async () => {
    const x = accion(), f = cargarFuncion('whatsapp-webhook', db);
    await Promise.all([whatsapp(f, { accion: x }), whatsapp(f, { accion: x })]);
    expect(db.drivers[0].cargosOtros).toHaveLength(1);
    expect(db.cars[0].historialChoferes).toHaveLength(2);
    db.cars[0].choferId = ''; db.cars[0].tipo = 'disponible';
    expect(await bot(x)).toContain('Ya había asignado');
    expect(db.cars[0].choferId).toBe('');
  });
  it('si el auto cambió de chofer desde la pregunta, no lo cierra', async () => {
    db.cars[0].choferId = 'otro';
    expect(await bot(accion())).toContain('cambió de chofer');
    expect(db.cars[0].choferId).toBe('otro');
  });
  it('si no se puede leer el auto al guardar, dice qué quedó hecho y repetir no duplica', async () => {
    const x = accion(); let lecturas = 0;
    // Al guardar se vuelve a leer el auto: esa lectura (la tercera de `cars`: la carga inicial usa dos) falla.
    const r = await bot(x, { errorAlLeer: t => (t === 'cars' && ++lecturas === 3? { message: 'se cortó' } : null) });
    expect(r).toMatch(/No terminé de asignar AA111AA[^]*no se duplica/);
    expect(db.cars[0].choferId).toBe('ana');
    expect(await bot(x)).toContain('asignado a Beto');
    expect(db.drivers[0].cargosOtros).toHaveLength(1);
  });
  it('un auto que pasó a financiado no se toca', async () => {
    db.cars[0].tipo = 'financiado';
    expect(await bot(accion())).toContain('financiado');
    expect(db.cars[0].choferId).toBe('ana');
  });
});
