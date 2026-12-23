// Cierre de contrato ("Cerrar y asignar otro") y pagos que entran después: caso AA199WE y regla general.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, choferEnFecha, otrasPendiente, otrasDeudasDetalle, deudaPorTipo, driverDebt } from '../src/calc.js';
import { asignacionesDeAuto, asignacionDePago, autoConCambioDeChofer } from '../src/asignaciones.js';
import { cerrarYAsignarForm, confirmarCerrarYAsignar, historialChoferesHtml } from '../src/forms/asignaciones-ui.js';
import { actualizarHistorialChoferes } from '../src/forms/car.js';
import { guardarInicioContratos, inicioContratosView } from '../src/forms/inicio-contratos.js';
import { payForm, savePay, avisoMontoCobro, delPay } from '../src/forms/payment.js';
import { cobroRepartidoForm, guardarCobroRepartido, sumarCobroRepartido } from '../src/forms/cobro-repartido.js';
import { revisarTramosView, confirmarRevisionTramo } from '../src/forms/revisar-tramos-ui.js';
import { revisarAuto, corregirInicioCerrado, corregirTramo, deshacerTramo, marcarTramoRevisado } from '../src/revisar-tramos.js';
import { movimientosCuenta } from '../src/forms/cuenta.js';
import { planificar, aplicarPlan, planDeshacerLote } from '../src/importar-asignaciones.js';
import { combinar } from '../src/conflictos.js';

const T350 = { desde: '2026-07-28', monto: 350000 }, T380 = { desde: '2026-11-18', monto: 380000 };
const poner = (id, v) => { document.getElementById(id).value = v; };
const car = (id = 'aa') => S.cars.find(c => c.id === id);
const ronny = () => S.drivers.find(d => d.id === 'ronny');
const tramoDe = (c, ch) => asignacionesDeAuto(c).find(a => a.choferId === ch);
const enMemoria = (col, o) => { const L = S[col], i = L.findIndex(x => x.id === o.id); if (i >= 0) L[i] = o; else L.push(o); tocarDatos(); };
const guardar = async (col, o) => { enMemoria(col, o); return { estado: 'ok' }; };
let n = 0;
const ctx = () => ({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas, hoy: '2026-12-23', uid: () => 'u' + (++n) });
const fila = (o, k = 2) => Object.assign({ _fila: k, patente: 'AA199WE', chofer: 'Ronny Velasquez', fecha: '16/12/2026', monto: '380000', concepto: 'semana', medio_de_pago: 'transferencia' }, o);
const importar = async filas => { const p = planificar('pagos', filas, ctx()); const r = await aplicarPlan(p, { guardar, ctx: ctx(), crearChoferes: true, esperar: async () => {} }); return { p, r }; };

const activo = () => ({ id: 'aa', patente: 'AA199WE', tipo: 'alquiler', choferId: 'ronny', inicio: '2026-07-28', monto: 380000, tarifas: [T350, T380], tarifasInicio: '2026-07-28', historialChoferes: [{ id: 't-ronny', choferId: 'ronny', desde: '2026-12-19', hasta: null, estado: 'activa' }] });
// Como quedó en la base: cerrado con la versión anterior (desde mal, cargo sin vínculo con el tramo).
function cerradoViejo(cambios = {}) {
  S.cars = [{ id: 'aa', patente: 'AA199WE', tipo: 'alquiler', choferId: 'jesus', inicio: '2026-12-22', monto: 380000, tarifas: [{ desde: '2026-12-22', monto: 380000 }], tarifasInicio: '2026-12-22', historialChoferes: [
    { id: 't-ronny', choferId: 'ronny', desde: '2026-12-19', hasta: '2026-12-21', estado: 'cerrada', tarifas: [T350, T380], inicioContrato: '2026-07-28', saldoFinal: { fecha: '2026-12-22', alquiler: 604000, alquilerPasadoAOtras: true }, ...cambios },
    { id: 't-jesus', choferId: 'jesus', desde: '2026-12-22', hasta: null, estado: 'activa' }] }];
  S.drivers[0].cargosOtros = [{ id: 'saldo', fecha: '2026-12-21', monto: 604000, concepto: 'Saldo de alquiler', nota: 'Al cerrar AA199WE (contrato desde 28/07/2026)' }];
  tocarDatos();
}
async function cerrarDesdePantalla(fin = '2026-12-21', ini = '2026-12-22') {
  cerrarYAsignarForm('aa');
  poner('cya_chofer', 'jesus'); poner('cya_fin', fin); poner('cya_inicio', ini); poner('cya_tarifa', '380000');
  await confirmarCerrarYAsignar('aa');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 23, 12)); n = 0;
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = null;
  ['payments', 'depositos', 'multas', 'siniestros', 'gastos', 'mantenimientos', 'inspecciones', 'recordatorios'].forEach(k => { S[k] = []; });
  S.drivers = [{ id: 'ronny', nombre: 'Ronny Velasquez' }, { id: 'jesus', nombre: 'Jesus Gerardo Granadillo Herrera' }, { id: 'ana', nombre: 'Ana Paz' }];
  S.cars = [activo()];
  tocarDatos();
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  window.carForm = () => {};
});
afterEach(() => vi.useRealTimers());

describe('1. inicio y tarifas del tramo al cerrar', () => {
  const revisar = c => {
    const t = tramoDe(c, 'ronny');
    expect(t).toMatchObject({ desde: '2026-07-28', hasta: '2026-12-21', estado: 'cerrada' });
    expect(t.tarifas).toEqual([T350, T380]);
    expect(tramoDe(c, 'jesus').desde).toBe('2026-12-22');
  };
  it('"Cerrar y asignar otro" conserva el inicio real y los dos escalones', async () => {
    vi.setSystemTime(new Date(2026, 11, 22, 12));
    await cerrarDesdePantalla();
    // Releído de la base: igual.
    S.cars = JSON.parse(JSON.stringify(S.cars)); tocarDatos();
    revisar(car());
    expect(car().historialChoferes[0]).toMatchObject({ desde: '2026-07-28', desdeGuardado: '2026-12-19' });
    const h = historialChoferesHtml(car());
    expect(h).toContain('28/07/2026 – 21/12/2026');
    expect(h.replace(/\u00a0/g, ' ')).toMatch(/350\.000 desde 28\/07\/2026 → \$ 380\.000 desde 18\/11\/2026/);
  });
  it('los otros cierres (actualizarHistorialChoferes) también', () => {
    revisar({ ...activo(), choferId: 'jesus', inicio: '2026-12-22', historialChoferes: actualizarHistorialChoferes(activo(), 'jesus', { desde: '2026-12-22' }) });
    const quitar = actualizarHistorialChoferes(activo(), '');
    expect(quitar[0]).toMatchObject({ desde: '2026-07-28', hasta: '2026-12-23', tarifas: [T350, T380] });
    // El contrato nuevo empieza el mismo día que decía el tramo guardado: no queda al revés.
    expect(actualizarHistorialChoferes(activo(), 'jesus', { desde: '2026-12-19' })[0]).not.toHaveProperty('revisar');
  });
  it('un tramo ya cerrado se lee bien sin tocar los datos, y también al buscar por fecha', () => {
    cerradoViejo(); revisar(car());
    expect(choferEnFecha(car(), '2026-12-16')).toBe('ronny');
    expect(choferEnFecha(car(), '2026-12-22')).toBe('jesus');
  });
  it('no pisa un inicio corregido a mano, ni uno importado, ni el de un traspaso', () => {
    cerradoViejo();
    const manual = corregirTramo(car(), 't-ronny', { desde: '2026-09-01', hasta: '2026-12-21' }, {});
    expect(tramoDe(manual, 'ronny').desde).toBe('2026-09-01');
    expect(tramoDe(marcarTramoRevisado(manual, 't-ronny', {}), 'ronny').desde).toBe('2026-09-01');
    expect(tramoDe(deshacerTramo(manual, 't-ronny'), 'ronny').desde).toBe('2026-07-28');
    expect(tramoDe(marcarTramoRevisado(car(), 't-ronny', {}), 'ronny').desde).toBe('2026-07-28');
    cerradoViejo({ importada: true });
    expect(tramoDe(car(), 'ronny').desde).toBe('2026-12-19');
    // Traspaso de Ronny a Ana el 01/10 dentro del mismo contrato, y después se cierra el de Ana.
    let c = { ...activo(), historialChoferes: [{ id: 't-ronny', choferId: 'ronny', desde: '2026-07-28', hasta: null }] };
    c = { ...c, choferId: 'ana', historialChoferes: actualizarHistorialChoferes(c, 'ana', { desde: '2026-10-01' }) };
    c = autoConCambioDeChofer(c, { nuevoId: 'jesus', fechaFin: '2026-12-21', fechaInicio: '2026-12-22', tarifa: 380000, idTramoNuevo: 'tj' });
    expect(asignacionesDeAuto(c).map(a => [a.choferId, a.desde, a.hasta])).toEqual([['ronny', '2026-07-28', '2026-09-30'], ['ana', '2026-10-01', '2026-12-21'], ['jesus', '2026-12-22', '']]);
  });
  it('corregir el inicio del contrato ya no borra los escalones, y al cerrar se rescatan los que quedaron con el inicio viejo', async () => {
    S.cars = [{ ...activo(), inicio: '2026-08-04', tarifas: [{ ...T350, desde: '2026-08-04' }, T380], tarifasInicio: '2026-08-04' }]; tocarDatos();
    inicioContratosView();
    document.querySelector('.ic_ini').value = '2026-07-28';
    await guardarInicioContratos();
    expect(car()).toMatchObject({ inicio: '2026-07-28', tarifasInicio: '2026-07-28', tarifas: [T350, T380] });
    // Auto que ya había quedado así antes del arreglo.
    const roto = { ...activo(), tarifasInicio: '2026-08-04', tarifas: [{ ...T350, desde: '2026-08-04' }, T380] };
    expect(actualizarHistorialChoferes(roto, 'jesus', { desde: '2026-12-22' })[0].tarifas).toEqual([T350, T380]);
    // Pero una lista que era del chofer anterior no se le asigna a este.
    const ajena = { ...roto, historialChoferes: [{ id: 'v', choferId: 'ana', desde: '2026-08-04', hasta: '2026-08-20', inicioContrato: '2026-08-04' }, { id: 't-ronny', choferId: 'ronny', desde: '2026-12-19', hasta: null }] };
    expect(actualizarHistorialChoferes(ajena, 'jesus', { desde: '2026-12-22' })[1].tarifas).toEqual([{ desde: '2026-07-28', monto: 380000 }]);
  });
  it('un conflicto entre dispositivos no mezcla el chofer de uno con las tarifas del otro', () => {
    const base = activo(), servidor = { ...base, choferId: 'jesus', inicio: '2026-12-22', tarifas: [{ desde: '2026-12-22', monto: 1 }], tarifasInicio: '2026-12-22' };
    expect(combinar(servidor, { ...base, valorSemanal: 5 }, base)).toMatchObject({ choferId: 'ronny', inicio: '2026-07-28', tarifasInicio: '2026-07-28', tarifas: [T350, T380] });
  });
});

describe('2 y 4. importar un pago después del cierre', () => {
  it('16/12 por 380.000: sin aviso falso, atado a Ronny y el saldo baja de 604.000 a 224.000', async () => {
    cerradoViejo();
    const deudaJesus = calc(car()).debt;
    expect(otrasPendiente('ronny')).toBe(604000);
    const { p, r } = await importar([fila()]);
    expect(p.avisos).toEqual([]);
    expect(p.acciones[0].texto).toContain('se imputa al saldo de alquiler de Ronny Velasquez pasado a otras deudas');
    expect(r.cargadas).toBe(1);
    expect(S.payments[0]).toMatchObject({ choferId: 'ronny', asignacionId: 't-ronny', monto: 380000, imputadoACargo: { driverId: 'ronny', cargoId: 'saldo', monto: 380000 } });
    expect(asignacionDePago(S.payments[0]).id).toBe('t-ronny');
    expect(otrasPendiente('ronny')).toBe(224000);
    expect(otrasDeudasDetalle('ronny')[0]).toMatchObject({ pagado: 380000, saldo: 224000 });
    expect(driverDebt('ronny')).toBe(224000);
    expect(movimientosCuenta('ronny').pop().saldo).toBe(224000);
    expect(calc(car()).debt).toBe(deudaJesus);
  });
  it('lo mismo con un cierre nuevo, y lo cargado antes del cierre no se descuenta otra vez', async () => {
    vi.setSystemTime(new Date(2026, 11, 22, 12));
    S.payments = [{ id: 'antes', carId: 'aa', choferId: 'ronny', asignacionId: 't-ronny', fecha: '2026-12-09', monto: 380000, tipo: 'alquiler', metodo: 'transferencia' }]; tocarDatos();
    const debia = calc(car()).debt;
    await cerrarDesdePantalla();
    expect(otrasPendiente('ronny')).toBe(debia);
    expect(ronny().cargosOtros[0]).toMatchObject({ asignacionId: 't-ronny', pagosIncluidos: ['antes'] });
    // Reimportar el que ya estaba: se saltea. El nuevo se imputa.
    const { p } = await importar([fila({ fecha: '09/12/2026' }), fila({}, 3)]);
    expect(p.acciones).toHaveLength(1);
    expect(otrasPendiente('ronny')).toBe(debia - 380000);
    expect(revisarAuto(car(), S).sinImputar).toEqual([]);
  });
  it('importar dos veces no descuenta dos veces; borrar o deshacer el lote devuelve el saldo', async () => {
    cerradoViejo();
    await importar([fila()]);
    const otra = await importar([fila()]);
    expect(otra.p.acciones).toHaveLength(0);
    expect(otra.p.avisos[0].ya).toBe(true);
    expect(otrasPendiente('ronny')).toBe(224000);
    const guardado = S.payments[0];
    await delPay(guardado.id);
    expect(otrasPendiente('ronny')).toBe(604000);
    const { r } = await importar([fila()]);
    expect(otrasPendiente('ronny')).toBe(224000);
    const d = planDeshacerLote(r.lote, S);
    expect(d.guardar).toEqual([]);
    S.payments = S.payments.filter(x => !d.borrar.some(b => b.id === x.id)); tocarDatos();
    expect(otrasPendiente('ronny')).toBe(604000);
    // Editar otro dato del cobro (o recuperarlo de la papelera) no cambia la imputación.
    S.payments = [{ ...guardado, depositado: true }]; tocarDatos();
    expect(otrasPendiente('ronny')).toBe(224000);
  });
  it('entrega el mismo día: el pago de Ronny de ese día no baja la deuda de Jesus', async () => {
    vi.setSystemTime(new Date(2026, 11, 22, 12));
    S.payments = [{ id: 'mismo', carId: 'aa', choferId: 'ronny', asignacionId: 't-ronny', fecha: '2026-12-22', monto: 380000, tipo: 'alquiler' }]; tocarDatos();
    await cerrarDesdePantalla('2026-12-22', '2026-12-22');
    vi.setSystemTime(new Date(2027, 0, 14, 12));
    const c = car(), sin = calc(c);
    expect(sin.paid).toBe(0);
    expect(sin.debt).toBe(sin.due);
    // En un traspaso (mismo contrato) los pagos del chofer anterior siguen contando.
    const t = { ...activo(), choferId: 'ana', historialChoferes: actualizarHistorialChoferes(activo(), 'ana', { desde: '2026-12-22' }) };
    expect(calc(t).paid).toBe(380000);
  });
  it('si no se pasó la deuda, si se borró el saldo o si el pago es posterior: avisa y no inventa', async () => {
    cerradoViejo({ saldoFinal: { fecha: '2026-12-22', alquiler: 604000 } });
    let p = planificar('pagos', [fila()], ctx());
    expect(p.avisos[0].msg).toContain('no se pasó a otras deudas');
    expect(p.acciones[0].pago).toMatchObject({ tipo: 'alquiler', asignacionId: 't-ronny' });
    expect(p.acciones[0].pago.imputadoACargo).toBeUndefined();
    cerradoViejo(); S.drivers[0].cargosOtros = [];
    p = planificar('pagos', [fila()], ctx());
    expect(p.avisos[0].msg).toContain('no se encontró el saldo');
    cerradoViejo();
    p = planificar('pagos', [fila({ fecha: '23/12/2026' })], ctx());
    expect(p.avisos[0].msg).toContain('cuota de otra deuda');
    const deuda = calc(car()).paid;
    await importar([fila({ fecha: '23/12/2026' })]);
    expect(calc(car()).paid).toBe(deuda);
    // El pago del chofer actual sigue siendo suyo.
    p = planificar('pagos', [fila({ chofer: 'Jesus Gerardo Granadillo Herrera', fecha: '23/12/2026' })], ctx());
    expect(p.acciones[0].pago).toMatchObject({ tipo: 'alquiler', asignacionId: 't-jesus' });
  });
});

describe('3. cobro manual de un chofer anterior', () => {
  beforeEach(() => cerradoViejo());
  it('pregunta de quién es, muestra a qué se imputa y no toca a Jesus', async () => {
    const deudaJesus = deudaPorTipo('jesus').ars;
    payForm('aa');
    expect(document.getElementById('p_deQuien').value).toBe('actual'); // hoy: el chofer actual, con la opción a la vista
    poner('p_monto', '380000'); poner('p_fecha', '2026-12-16'); avisoMontoCobro();
    expect(document.getElementById('p_deQuien').value).toBe('');
    await savePay({});
    expect(S.payments).toHaveLength(0); // sin elegir no guarda
    poner('p_deQuien', 't-ronny'); avisoMontoCobro();
    expect(document.getElementById('p_anterior').textContent).toContain('se imputa al saldo de alquiler de Ronny Velasquez');
    await savePay({});
    expect(S.payments).toHaveLength(1);
    expect(S.payments[0]).toMatchObject({ choferId: 'ronny', asignacionId: 't-ronny', monto: 380000, imputadoACargo: { cargoId: 'saldo', monto: 380000 } });
    expect(otrasPendiente('ronny')).toBe(224000);
    expect(deudaPorTipo('jesus').ars).toBe(deudaJesus);
    // El mismo cobro otra vez: avisa antes de guardarlo.
    payForm('aa'); poner('p_monto', '380000'); poner('p_fecha', '2026-12-16'); avisoMontoCobro(); poner('p_deQuien', 't-ronny');
    await savePay({});
    expect(S.payments).toHaveLength(1);
    // E importarlo tampoco lo duplica.
    expect(planificar('pagos', [fila()], ctx()).acciones).toHaveLength(0);
  });
  it('si se elige al chofer actual, queda como siempre', async () => {
    payForm('aa'); poner('p_monto', '380000'); poner('p_fecha', '2026-12-16'); avisoMontoCobro(); poner('p_deQuien', 'actual');
    await savePay({});
    expect(S.payments[0]).toMatchObject({ choferId: 'jesus', tipo: 'alquiler', asignacionId: 't-jesus' });
    expect(otrasPendiente('ronny')).toBe(604000);
  });
  it('cobro repartido: la parte de alquiler va al saldo de Ronny', async () => {
    cobroRepartidoForm('aa');
    poner('cr_fecha', '2026-12-16'); poner('cr_alquiler', '380000'); sumarCobroRepartido();
    await guardarCobroRepartido('aa');
    expect(S.payments).toHaveLength(0);
    poner('cr_deQuien', 't-ronny');
    await guardarCobroRepartido('aa');
    expect(S.payments[0]).toMatchObject({ choferId: 'ronny', asignacionId: 't-ronny', imputadoACargo: { cargoId: 'saldo' } });
    expect(otrasPendiente('ronny')).toBe(224000);
  });
  it('auto que quedó disponible: igual se puede cobrar el saldo del chofer anterior', async () => {
    const c = car();
    S.cars = [{ ...c, choferId: '', tipo: 'disponible', inicio: '', monto: 0, tarifas: [], historialChoferes: [c.historialChoferes[0]] }]; tocarDatos();
    payForm('aa'); poner('p_monto', '200000'); poner('p_fecha', '2026-12-16'); avisoMontoCobro();
    await savePay({});
    expect(S.payments).toHaveLength(0);
    poner('p_deQuien', 't-ronny');
    await savePay({});
    expect(otrasPendiente('ronny')).toBe(404000);
  });
});

describe('5. pago mayor que lo pendiente', () => {
  it('importador: imputa hasta lo pendiente, avisa el excedente y no toca otras deudas de nadie', async () => {
    cerradoViejo();
    S.drivers[0].cargosOtros.push({ id: 'choque', fecha: '2026-10-01', monto: 50000, concepto: 'Franquicia' }); tocarDatos();
    const jesus = deudaPorTipo('jesus').ars;
    const { p, r } = await importar([fila(), fila({ fecha: '09/12/2026' }, 3)]);
    expect(p.avisos).toHaveLength(1);
    expect(p.avisos[0].msg.replace(/\u00a0/g, ' ')).toContain('$ 156.000 quedan sin imputar');
    expect(r.resultados[1].motivo).toContain('sin imputar');
    expect(S.payments[1]).toMatchObject({ monto: 380000, imputadoACargo: { monto: 224000, excedente: 156000 } });
    expect(otrasPendiente('ronny')).toBe(50000);
    expect(deudaPorTipo('jesus').ars).toBe(jesus);
    // Saldo ya pago: otro pago queda entero sin imputar, con aviso.
    const q = planificar('pagos', [fila({ fecha: '02/12/2026' })], ctx());
    expect(q.avisos[0].msg).toContain('ya está pago');
    expect(q.acciones[0].pago.imputadoACargo).toBeUndefined();
  });
  it('manual: pide confirmar el excedente', async () => {
    cerradoViejo();
    payForm('aa'); poner('p_monto', '700000'); poner('p_fecha', '2026-12-16'); avisoMontoCobro(); poner('p_deQuien', 't-ronny');
    await savePay({}); expect(S.payments).toHaveLength(0);
    await savePay({}); expect(S.payments[0].imputadoACargo).toMatchObject({ monto: 604000, excedente: 96000 });
    expect(otrasPendiente('ronny')).toBe(0);
  });
});

describe('6. otro chofer y otro auto', () => {
  it('dos contratos cerrados del mismo chofer: cada pago baja el saldo de su auto', async () => {
    const cerrado = (id, patente, alquiler, cargo) => ({ id, patente, tipo: 'alquiler', choferId: 'jesus', inicio: '2026-11-10', monto: 300000, historialChoferes: [
      { id: 't-' + id, choferId: 'ana', desde: '2026-11-05', hasta: '2026-11-09', estado: 'cerrada', inicioContrato: '2026-06-01', saldoFinal: { fecha: '2026-11-10', alquiler, alquilerPasadoAOtras: true, cargoId: cargo } }, { id: 'j-' + id, choferId: 'jesus', desde: '2026-11-10', hasta: null }] });
    S.cars = [cerrado('x1', 'LHD404', 300000), cerrado('x2', 'OOK915', 300000)];
    S.drivers[2].cargosOtros = ['LHD404', 'OOK915'].map((p, i) => ({ id: 'c' + i, fecha: '2026-11-09', monto: 300000, concepto: 'Saldo de alquiler', nota: 'Al cerrar ' + p }));
    tocarDatos();
    const { p } = await importar([fila({ patente: 'OOK915', chofer: 'Ana Paz', fecha: '20/10/2026', monto: '100000' })]);
    expect(p.avisos).toEqual([]);
    expect(otrasDeudasDetalle('ana').map(r => [r.x.id, r.saldo])).toEqual([['c0', 300000], ['c1', 200000]]);
  });
});

describe('7. revisar tramos', () => {
  it('lista el tramo cerrado con otro inicio; se corrige con confirmación y se deshace', async () => {
    cerradoViejo();
    expect(revisarAuto(car(), S).iniciosCerrados).toEqual([expect.objectContaining({ ref: 't-ronny', guardado: '2026-12-19', contrato: '2026-07-28' })]);
    revisarTramosView();
    expect(document.getElementById('modal').textContent).toContain('su contrato empezó el 28/07/2026');
    await confirmarRevisionTramo('inicio-cerrado', 'aa', 't-ronny');
    expect(car().historialChoferes[0].desde).toBe('2026-12-19'); // primero confirma
    await confirmarRevisionTramo('inicio-cerrado', 'aa', 't-ronny');
    expect(car().historialChoferes[0].desde).toBe('2026-07-28');
    expect(revisarAuto(car(), S).iniciosCerrados).toEqual([]);
    expect(deshacerTramo(corregirInicioCerrado({ ...car() }, 't-ronny', {}), 't-ronny').historialChoferes).toHaveLength(2);
  });
  it('pago de Ronny ya importado sin imputar (caso real): se imputa con confirmación y se puede deshacer', async () => {
    cerradoViejo();
    S.payments = [
      { id: 'viejo', carId: 'aa', choferId: 'ronny', fecha: '2026-12-02', monto: 380000, tipo: 'alquiler', loteImportacion: 'imp-20261219-1000-aaaa' },
      { id: 'mano', carId: 'aa', choferId: 'ronny', fecha: '2026-12-09', monto: 380000, tipo: 'alquiler' },
      { id: 'suelto', carId: 'aa', choferId: 'ronny', fecha: '2026-12-16', monto: 380000, tipo: 'alquiler', loteImportacion: 'imp-20261223-0900-bbbb' },
    ]; tocarDatos();
    expect(revisarAuto(car(), S).sinImputar.map(x => [x.pago.id, x.duda])).toEqual([['suelto', false]]);
    revisarTramosView();
    await confirmarRevisionTramo('imputar', 'aa', 't-ronny', 'suelto');
    expect(otrasPendiente('ronny')).toBe(604000);
    expect(document.getElementById('modal').textContent.replace(/\u00a0/g, ' ')).toContain('quedan $ 224.000');
    await confirmarRevisionTramo('imputar', 'aa', 't-ronny', 'suelto');
    expect(otrasPendiente('ronny')).toBe(224000);
    expect(revisarAuto(car(), S).sinImputar).toEqual([]);
    await confirmarRevisionTramo('deshacer-imputar', 'aa', '', 'suelto');
    await confirmarRevisionTramo('deshacer-imputar', 'aa', '', 'suelto');
    expect(otrasPendiente('ronny')).toBe(604000);
    expect(S.payments.find(p => p.id === 'suelto')).toEqual({ id: 'suelto', carId: 'aa', choferId: 'ronny', fecha: '2026-12-16', monto: 380000, tipo: 'alquiler', loteImportacion: 'imp-20261223-0900-bbbb' });
  });
});
