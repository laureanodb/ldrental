// Flujos de punta a punta, como los usa la gente: se arma la pantalla (DOM), se abre el formulario,
// se completan los campos y se llama a la misma función que llama el botón. Todo se guarda en la
// base falsa (tests/helpers/base-falsa.js): si algo intentara conectarse a un Supabase real, el test falla.
//
// Los flujos 2 (cerrar y asignar) y 3 (importar pagos) describen cómo funciona hoy `main`. El PR del cierre
// de contrato e imputación (#22) toca esos flujos: ver la nota de cada bloque.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { S, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, deudaPorTipo, saldoDeposito } from '../src/calc.js';
import { save } from '../src/data.js';
import { payForm, savePay } from '../src/forms/payment.js';
import { cobroRepartidoForm, guardarCobroRepartido } from '../src/forms/cobro-repartido.js';
import { cerrarYAsignarForm, confirmarCerrarYAsignar } from '../src/forms/asignaciones-ui.js';
import { filasDeArchivo, prepararPlan, confirmarImportacionHistorial } from '../src/forms/importar-asignaciones-ui.js';
import { planificar } from '../src/importar-asignaciones.js';
import { leerArchivoMultas, confirmarImportacionMultas } from '../src/forms/importar-multas.js';
import { planificarImportacion, leerCSV } from '../supabase/functions/_shared/multas-csv.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pagos-historial.csv');
const valor = (id, v) => { const el = document.getElementById(id); if (!el) throw new Error('No está el campo #' + id); el.value = v; };
const toasts = () => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ');
const archivo = (nombre, texto) => new File([texto], nombre, { type: 'text/csv' });

let base;
function armar({ cars = [], drivers = [], payments = [], depositos = [], multas = [], hoy }) {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(hoy);
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  document.querySelectorAll('.toast').forEach(t => t.remove());
  S.profilesEnabled = false; S.profile = null;
  S.user = { id: 'u-op', email: 'operador@ejemplo.com' };
  Object.assign(S, { cars, drivers, payments, depositos, multas, gastos: [], siniestros: [], mantenimientos: [], inspecciones: [], recordatorios: [] });
  tocarDatos();
  base = usarBaseFalsa({ cars, drivers, payments, depositos, multas });
  window.render = () => {}; window.renderList = () => {}; window.carForm = () => {}; window.driverForm = () => {};
}
afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; });

/* ---------- 1. Cobrar ---------- */
describe('1. Cobrar (con el cobro de los miércoles por semana vencida, #20)', () => {
  // OOK915 (Edwin): arrancó el jueves 26/11 a $ 330.000; pagó el 2/12 y el 9/12. Hoy lunes 21/12 debe la semana del 16/12.
  const ook = () => ({ id: 'ook', patente: 'OOK915', tipo: 'alquiler', choferId: 'edwin', inicio: '2026-11-26', monto: 330000 });
  beforeEach(() => armar({
    hoy: new Date(2026, 11, 21, 12),
    cars: [ook()],
    drivers: [{ id: 'edwin', nombre: 'Edwin Alexander Yriarte', tel: '' }],
    payments: [
      { id: 'p1', carId: 'ook', choferId: 'edwin', tipo: 'alquiler', monto: 330000, fecha: '2026-12-02' },
      { id: 'p2', carId: 'ook', choferId: 'edwin', tipo: 'alquiler', monto: 330000, fecha: '2026-12-09' },
    ],
  }));

  it('payForm + savePay: el cobro queda guardado en la base y la deuda del auto baja a cero', async () => {
    expect(calc(S.cars[0]).debt).toBe(330000);
    payForm('ook');
    expect(document.getElementById('p_car').value).toBe('ook');
    valor('p_monto', '330000'); valor('p_fecha', '2026-12-16'); valor('p_tipo', 'alquiler'); valor('p_metodo', 'transferencia');
    await savePay(document.createElement('button'));
    const guardado = base.filas('payments').find(p => p.fecha === '2026-12-16');
    expect(guardado).toMatchObject({ carId: 'ook', choferId: 'edwin', tipo: 'alquiler', monto: 330000, metodo: 'transferencia' });
    expect(S.payments.some(p => p.id === guardado.id)).toBe(true);
    expect(calc(S.cars[0]).debt).toBe(0);
    expect(document.getElementById('modal').textContent).toContain('Cobro registrado');
    // Queda anotado quién lo cargó.
    expect(base.filas('audit_log').some(a => a.tabla === 'payments' && a.user_email === 'operador@ejemplo.com')).toBe(true);
  });

  it('un monto distinto al que corresponde pide un segundo toque antes de guardar', async () => {
    payForm('ook');
    valor('p_monto', '200000'); valor('p_fecha', '2026-12-16'); valor('p_tipo', 'alquiler');
    const btn = document.createElement('button');
    await savePay(btn);
    expect(base.filas('payments')).toHaveLength(2);
    expect(toasts()).toContain('no es el que corresponde');
    await savePay(btn);
    expect(base.filas('payments')).toHaveLength(3);
    expect(calc(S.cars[0]).debt).toBe(130000);
  });

  it('cobro repartido: una transferencia en semana y semana adelantada; la semana adelantada no baja el alquiler', async () => {
    cobroRepartidoForm('ook');
    valor('cr_alquiler', '330000'); valor('cr_semana', '50000'); valor('cr_metodo', 'transferencia'); valor('cr_nota', 'Transferencia del miércoles');
    await guardarCobroRepartido('ook');
    const cobro = base.filas('payments').find(p => p.nota === 'Transferencia del miércoles');
    expect(cobro).toMatchObject({ tipo: 'alquiler', monto: 330000 });
    expect(base.filas('depositos')).toEqual([expect.objectContaining({ driverId: 'edwin', tipo: 'semana_adelantada', monto: 50000, grupoCobro: cobro.grupoCobro })]);
    expect(calc(S.cars[0]).debt).toBe(0);
    expect(saldoDeposito('edwin', 'semana_adelantada')).toBe(50000);
  });
});

/* ---------- 2. Cerrar y asignar otro chofer ----------
   Describe el comportamiento actual de `main`. El PR del cierre de contrato e imputación (#22) cambia
   este flujo (inicio real del tramo, escalones e imputación de pagos posteriores); estos casos pasan
   con y sin ese PR. Si al entrar dejan de pasar: pendiente, ajustar cuando entre el PR de cierre de
   contrato e imputación (marcar con describe.skip y no cambiar la app para que pasen). */
describe('2. Cerrar y asignar otro chofer', () => {
  beforeEach(() => armar({
    hoy: new Date(2026, 11, 21, 12),
    cars: [{ id: 'ook', patente: 'OOK915', tipo: 'alquiler', choferId: 'omar', inicio: '2026-11-05', monto: 330000, historialChoferes: [{ id: 't-omar', choferId: 'omar', desde: '2026-11-05', hasta: null, estado: 'activa' }] }],
    drivers: [{ id: 'omar', nombre: 'Omar Díaz Martínez' }, { id: 'edwin', nombre: 'Edwin Alexander Yriarte' }],
    payments: [{ id: 'p1', carId: 'ook', choferId: 'omar', tipo: 'alquiler', monto: 330000, fecha: '2026-11-11' }],
  }));

  it('cierra el tramo de Omar con su saldo, pasa lo adeudado a otras deudas y abre el de Edwin', async () => {
    const adeudado = calc(S.cars[0]).debt;
    expect(adeudado).toBeGreaterThan(0);
    cerrarYAsignarForm('ook');
    expect(document.getElementById('modal').textContent).toContain('Saldo final de Omar Díaz Martínez');
    document.getElementById('cya_chofer').insertAdjacentHTML('beforeend', '<option value="edwin">Edwin</option>');
    valor('cya_chofer', 'edwin'); valor('cya_fin', '2026-12-20'); valor('cya_inicio', '2026-12-21'); valor('cya_tarifa', '330000');
    await confirmarCerrarYAsignar('ook');
    const auto = base.filas('cars').find(c => c.id === 'ook');
    expect(auto.choferId).toBe('edwin');
    expect(auto.historialChoferes.find(h => h.choferId === 'omar')).toMatchObject({ hasta: '2026-12-20', estado: 'cerrada' });
    expect(base.filas('drivers').find(d => d.id === 'omar').cargosOtros[0]).toMatchObject({ monto: adeudado, concepto: 'Saldo de alquiler' });
    expect(deudaPorTipo('omar').otras).toBe(adeudado);
  });
});

/* ---------- 3. Importar pagos ----------
   Describe el comportamiento actual de `main`. El PR #22 cambia cómo se imputan los pagos posteriores
   al cierre de un tramo, que es parte de este flujo; estos casos pasan con y sin ese PR (misma nota que el 2). */
describe('3. Importar pagos (tests/fixtures/pagos-historial.csv)', () => {
  beforeEach(() => armar({
    hoy: new Date(2026, 11, 19, 12),
    cars: [
      { id: 'lhd404', patente: 'LHD404', tipo: 'alquiler', choferId: 'jav', inicio: '2026-04-14', monto: 300000 },
      { id: 'pib899', patente: 'PIB899', tipo: 'alquiler', choferId: 'alvis', inicio: '2026-10-28', monto: 360000 },
    ],
    drivers: [{ id: 'jav', nombre: 'Javier Ioppolo' }, { id: 'alvis', nombre: 'Alvis Pérez' }],
  }));

  it('filasDeArchivo + prepararPlan + confirmarImportacionHistorial: carga los pagos de esos autos y reimportar no duplica', async () => {
    const texto = readFileSync(FIXTURE, 'utf8');
    const filas = await filasDeArchivo(archivo('pagos-historial.csv', texto));
    expect(filas.length).toBe(94);
    // Solo los autos que existen en esta flota de prueba.
    const deEstos = filas.filter(f => ['LHD404', 'PIB899'].includes(f.patente));
    document.getElementById('modal').innerHTML = '<div id="ia_prev"></div>';
    const plan = prepararPlan('pagos', deEstos, 'pagos-historial.csv');
    expect(plan.errores).toEqual([]);
    await confirmarImportacionHistorial();
    const cargados = base.filas('payments').length + base.filas('depositos').length;
    expect(cargados).toBe(plan.acciones.length);
    expect(planificar('pagos', deEstos, { cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas, hoy: '2026-12-19', uid: () => 'x' }).acciones).toHaveLength(0);
  });
});

/* ---------- 4. Importar multas con link al acta (#21) ---------- */
describe('4. Importar multas con link_acta', () => {
  const LINK = 'https://infraccionesba.gba.gob.ar/acta/Q36670435.pdf';
  const CSV = 'patente,numero_acta,fecha,monto,link_acta\nAA199WE,Q36670435,2026-11-20,85000,' + LINK + '\nAA199WE,Q99,2026-11-21,1000,infracciones.pdf\n';
  beforeEach(() => armar({
    hoy: new Date(2026, 11, 21, 12),
    cars: [{ id: 'aa', patente: 'AA 199 WE', tipo: 'alquiler', choferId: 'ronny', inicio: '2026-10-01', monto: 380000 }],
    drivers: [{ id: 'ronny', nombre: 'Ronny Velasquez' }],
  }));

  it('planificarImportacion: la fila buena trae linkActa y la de link inválido es error', () => {
    const p = planificarImportacion(leerCSV(CSV).filas, { cars: S.cars, drivers: S.drivers, multas: [], hoy: '2026-12-21', nuevoId: () => 'n1', recargoPct: 10 });
    expect(p.crear[0].linkActa).toBe(LINK);
    expect(p.errores[0].motivo).toContain('link al acta inválido');
  });

  it('leerArchivoMultas + confirmarImportacionMultas: la multa queda guardada en la base con su link', async () => {
    document.getElementById('modal').innerHTML = '<input id="im_file" type="file"><div id="im_res"></div>';
    const inp = document.getElementById('im_file');
    Object.defineProperty(inp, 'files', { value: [archivo('multas.csv', CSV)] });
    await leerArchivoMultas(inp);
    expect(document.getElementById('im_res').textContent).toContain('link al acta inválido');
    await confirmarImportacionMultas();
    const multas = base.filas('multas');
    expect(multas).toHaveLength(1);
    expect(multas[0]).toMatchObject({ carId: 'aa', numeroActa: 'Q36670435', monto: 85000, linkActa: LINK });
    expect(S.multas[0].linkActa).toBe(LINK);
    expect(document.getElementById('modal').textContent).toContain('Importación terminada');
  });
});

/* ---------- 5. Solo lectura ---------- */
describe('5. Un usuario de solo lectura no puede guardar', () => {
  beforeEach(() => {
    armar({
      hoy: new Date(2026, 11, 21, 12),
      cars: [{ id: 'ook', patente: 'OOK915', tipo: 'alquiler', choferId: 'edwin', inicio: '2026-11-26', monto: 330000 }],
      drivers: [{ id: 'edwin', nombre: 'Edwin' }],
    });
    S.profilesEnabled = true; S.profile = { rol: 'lectura' };
  });

  it('el cobro no se guarda y avisa', async () => {
    payForm('ook');
    valor('p_monto', '330000'); valor('p_fecha', '2026-12-16'); valor('p_tipo', 'alquiler');
    await savePay(document.createElement('button'));
    expect(base.filas('payments')).toHaveLength(0);
    expect(S.payments).toHaveLength(0);
    expect(toasts()).toContain('solo lectura');
  });

  it('save() directo tampoco guarda', async () => {
    expect(await save('multas', { id: 'm1', carId: 'ook', monto: 1 })).toBe(false);
    expect(base.filas('multas')).toHaveLength(0);
  });
});

/* ---------- La base falsa es obligatoria ---------- */
describe('sin base falsa no hay red', () => {
  it('fetch está bloqueado en los tests', async () => {
    await expect(fetch('https://hnwibidwnqzmxixaivkw.supabase.co/rest/v1/cars')).rejects.toThrow('no pueden usar la red');
  });
});
