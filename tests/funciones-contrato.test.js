// Las funciones de Supabase (portal, avisos, WhatsApp) tienen que dar lo mismo que la app con los mismos datos.
// Se corre el código real de cada función contra una base en memoria.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { calc, deudaPorTipo, otrasPendiente } from '../src/calc.js';
import { asignacionesDeAuto, autoConCambioDeChofer, saldoFinalSalida } from '../src/asignaciones.js';
import { actualizarHistorialChoferes } from '../src/forms/car.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const T350 = { desde: '2026-07-28', monto: 350000 }, T380 = { desde: '2026-11-18', monto: 380000 };
let db;
const poner = d => { db = { app_settings: [], push_subscriptions: [{ id: 's', endpoint: 'e' }], multas: [], depositos: [], gastos: [], mantenimientos: [], payments: [], ...d }; ['cars', 'drivers', 'payments', 'multas', 'depositos', 'gastos', 'mantenimientos'].forEach(k => { S[k] = db[k]; }); tocarDatos(); };
const plata = n => Math.round(n).toLocaleString('es-AR');
const portal = async id => (await cargarFuncion('portal-chofer', db).pedir('http://f/?id=' + id + '&t=tok'));

const ronny = (cargos = [{ id: 'saldo', fecha: '2026-12-21', monto: 604000, concepto: 'Saldo de alquiler', nota: 'Al cerrar AA199WE' }]) => ({ id: 'ronny', nombre: 'Ronny Velasquez', portalToken: 'tok', portalVisto: '2099-01-01', cargosOtros: cargos });
const jesus = () => ({ id: 'jesus', nombre: 'Jesus Granadillo', portalToken: 'tok', portalVisto: '2099-01-01' });
const tramoRonny = o => ({ id: 't-ronny', choferId: 'ronny', desde: '2026-12-19', hasta: '2026-12-21', estado: 'cerrada', tarifas: [T350, T380], inicioContrato: '2026-07-28', saldoFinal: { fecha: '2026-12-22', alquiler: 604000, alquilerPasadoAOtras: true }, ...o });
const deJesus = (tramo, extra) => ({ id: 'aa', patente: 'AA199WE', tipo: 'alquiler', choferId: 'jesus', inicio: '2026-12-22', monto: 380000, historialChoferes: [tramo, { id: 't-jesus', choferId: 'jesus', desde: '2026-12-22', hasta: null, estado: 'activa' }], ...extra });
const activoRonny = () => ({ id: 'aa', patente: 'AA199WE', tipo: 'alquiler', choferId: 'ronny', inicio: '2026-07-28', monto: 380000, tarifas: [T350, T380], tarifasInicio: '2026-07-28', historialChoferes: [{ id: 't-ronny', choferId: 'ronny', desde: '2026-12-19', hasta: null, estado: 'activa' }] });
const pago = o => ({ id: 'p1', carId: 'aa', choferId: 'ronny', fecha: '2026-12-16', monto: 380000, tipo: 'alquiler', ...o });
const imputado = (monto, imp, o) => pago({ monto, tipo: 'cargo', imputadoACargo: { driverId: 'ronny', cargoId: 'saldo', monto: imp, tipoAntes: 'alquiler', ...(monto > imp ? { excedente: monto - imp } : {}) }, ...o });

// La deuda del auto, en las cinco: app, portal, avisos diario y semanal, resumen y bot de WhatsApp.
async function mismaDeudaEnTodos(choferId) {
  const deuda = calc(db.cars[0]).debt;
  expect((await portal(choferId)).cuenta.desglose.alquiler).toBe(deuda);
  const semanal = cargarFuncion('push-semanal', db); await semanal.pedir();
  expect(semanal.pushes[0]).toContain('Deuda: $' + plata(deuda));
  const resumen = await cargarFuncion('whatsapp-resumen', db).pedir();
  expect(resumen.resumen).toContain('Deuda total: $' + plata(deuda));
  const diario = cargarFuncion('push-diario', db); await diario.pedir();
  expect(diario.pushes.join().includes('con deuda')).toBe(deuda > 0);
  const bot = await whatsapp(cargarFuncion('whatsapp-webhook', db), { texto: 'deuda AA199WE' });
  expect(bot).toContain(deuda > 0 ? '$ ' + plata(deuda) : 'AA199WE');
  return deuda;
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-01-14T15:00:00Z')); S.profilesEnabled = false; S.profile = null; S.recordatorios = []; S.siniestros = []; });
afterEach(() => vi.useRealTimers());

describe('otras deudas en el portal', () => {
  it('AA199WE: el pago imputado baja el saldo de 604.000 a 224.000, como en la app', async () => {
    poner({ cars: [deJesus(tramoRonny())], drivers: [ronny(), jesus()], payments: [imputado(380000, 380000)] });
    expect(otrasPendiente('ronny')).toBe(224000);
    expect((await portal('ronny')).cuenta).toMatchObject({ deudaARS: 224000, desglose: { otras: 224000 } });
  });
  it('con excedente cuenta solo lo imputado: no baja las otras deudas del chofer', async () => {
    poner({ cars: [deJesus(tramoRonny())], payments: [imputado(700000, 604000)], drivers: [ronny([...ronny().cargosOtros, { id: 'choque', fecha: '2026-10-01', monto: 150000, concepto: 'Franquicia' }]), jesus()] });
    expect(otrasPendiente('ronny')).toBe(150000);
    const { cuenta } = await portal('ronny');
    expect(cuenta.desglose.otras).toBe(150000);
    expect(cuenta.atraso.otras).toBe(deudaPorTipo('ronny').atraso.otras);
    expect(cuenta.atraso.otras).toBeGreaterThan(0);
  });
  it('los cobros de siempre, sin los campos nuevos, siguen igual', async () => {
    poner({ cars: [deJesus(tramoRonny())], payments: [pago({ tipo: 'cargo', monto: 100000 })], drivers: [ronny(), jesus()] });
    expect(otrasPendiente('ronny')).toBe(504000);
    expect((await portal('ronny')).cuenta.desglose.otras).toBe(504000);
  });
});

describe('un pago del chofer anterior no baja la deuda del actual', () => {
  const casos = {
    'entrega el mismo día': [tramoRonny({ hasta: '2026-12-22' }), '2026-12-22'],
    'pago posterior al contrato nuevo, sin imputar': [tramoRonny(), '2026-12-29'],
    'cerrado con Asignar o Quitar (sin saldo final)': [tramoRonny({ saldoFinal: undefined }), '2026-12-22'],
    'tramo viejo cerrado por WhatsApp, sin campos nuevos': [{ choferId: 'ronny', desde: '2026-12-19', hasta: '2026-12-22' }, '2026-12-22'],
  };
  Object.entries(casos).forEach(([nombre, [tramo, fecha]]) => it(nombre, async () => {
    poner({ cars: [deJesus(tramo)], drivers: [ronny(), jesus()] });
    const sinPago = calc(db.cars[0]).debt;
    poner({ cars: [deJesus(tramo)], drivers: [ronny(), jesus()], payments: [pago({ fecha })] });
    expect(sinPago).toBeGreaterThan(380000);
    expect(await mismaDeudaEnTodos('jesus')).toBe(sinPago);
  }));
  it('los pagos del chofer actual sí cuentan', async () => {
    poner({ cars: [deJesus(tramoRonny())], drivers: [ronny(), jesus()], payments: [pago({ choferId: 'jesus', fecha: '2026-12-30' })] });
    const deuda = await mismaDeudaEnTodos('jesus');
    expect(calc(db.cars[0]).paid).toBe(380000);
    expect(deuda).toBe(calc(db.cars[0]).due - 380000);
  });
  it('en un traspaso (mismo contrato) los del anterior siguen contando, también en el portal', async () => {
    const base = activoRonny(), c = { ...base, choferId: 'jesus', historialChoferes: actualizarHistorialChoferes(base, 'jesus', { desde: '2026-10-01' }) };
    poner({ cars: [c], drivers: [ronny([]), jesus()], payments: [pago({ fecha: '2026-08-12' })] });
    expect(calc(c).paid).toBe(380000);
    await mismaDeudaEnTodos('jesus');
    expect((await portal('jesus')).pagos).toEqual([]); // pero al chofer no se le muestran pagos ajenos
  });
});

describe('más de 1000 cobros (Supabase corta cada pedido en 1000)', () => {
  // Cobros viejos de otro auto que ocupan la primera página; el de Jesus queda último.
  const relleno = n => Array.from({ length: n }, (_, i) => pago({ id: 'a' + String(i).padStart(5, '0'), carId: 'otro', choferId: 'otro', fecha: '2025-01-01', monto: 1 }));
  const conCobros = n => poner({ cars: [deJesus(tramoRonny())], drivers: [ronny([]), jesus()], payments: [...relleno(n - 1), pago({ id: 'z', choferId: 'jesus', fecha: '2026-12-30' })] });
  const cortado = { errorAlLeer: (t, desde) => (t === 'payments' && desde >= 1000 ? { message: 'se cortó' } : null) };

  Object.entries({ 'el que importa está en la segunda página': 1001, 'son exactamente 1000': 1000, 'son exactamente 2000': 2000, 'ocupan tres páginas': 2500 }).forEach(([nombre, n]) => it(nombre, async () => {
    conCobros(n);
    const deuda = await mismaDeudaEnTodos('jesus');
    expect(calc(db.cars[0]).paid).toBe(380000);
    expect(deuda).toBe(calc(db.cars[0]).due - 380000);
    expect((await portal('jesus')).pagos).toHaveLength(1);
  }));
  it('si falla la segunda página, el portal da error y no muestra ninguna deuda', async () => {
    conCobros(1001);
    const f = cargarFuncion('portal-chofer', db, cortado), r = await f.pedir('http://f/?id=jesus&t=tok');
    expect(f.estados).toEqual([500]);
    expect(r).toEqual({ ok: false, error: 'Error: No se pudo leer payments: se cortó' });
  });
  ['push-diario', 'push-semanal', 'whatsapp-resumen'].forEach(nombre => it('si falla la segunda página, ' + nombre + ' da error y no manda nada', async () => {
    conCobros(1001);
    const f = cargarFuncion(nombre, db, cortado), r = await f.pedir();
    expect(f.estados).toEqual([500]);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('se cortó') });
    expect([...f.pushes, ...f.mensajes]).toEqual([]);
  }));
  it('si falla la segunda página, el bot avisa que tuvo un problema', async () => {
    conCobros(1001);
    const r = await whatsapp(cargarFuncion('whatsapp-webhook', db, cortado), { texto: 'deuda AA199WE' });
    expect(r).toContain('Tuve un problema');
    expect(r).not.toContain('$');
  });
  it('una tabla opcional sin crear no rompe el portal; un error en una que entra en la cuenta, sí', async () => {
    conCobros(3);
    const con = (tabla, error) => cargarFuncion('portal-chofer', db, { errorAlLeer: t => (t === tabla ? error : null) }).pedir('http://f/?id=jesus&t=tok');
    const bien = await con('', null);
    expect(await con('gastos', { code: 'PGRST205', message: 'no existe' })).toEqual(bien);
    expect(await con('mantenimientos', { message: 'se cortó' })).toEqual(bien);
    expect(await con('gastos', { message: 'se cortó' })).toMatchObject({ ok: false });
  });
});

describe('cambio de chofer desde WhatsApp', () => {
  beforeEach(() => vi.setSystemTime(new Date('2026-12-22T15:00:00Z')));
  const asignar = async () => { const f = cargarFuncion('whatsapp-webhook', db); return whatsapp(f, { accion: { a: 'asignar', c: 'aa', d: 'jesus', m: 380000, f: '2026-12-22' } }); };
  it('guarda el inicio real y los dos escalones, igual que la app', async () => {
    const c = activoRonny();
    poner({ cars: [c], drivers: [ronny([]), jesus()] });
    const saldo = saldoFinalSalida(c), debia = deudaPorTipo('ronny').alquiler;
    const app = autoConCambioDeChofer(c, { nuevoId: 'jesus', fechaFin: '2026-12-21', fechaInicio: '2026-12-22', tarifa: 380000, saldo: { ...saldo, alquilerPasadoAOtras: true, cargoId: 'saldo-t-ronny' } });
    expect(await asignar()).toContain('asignado a Jesus');
    const H = db.cars[0].historialChoferes, sinId = L => L.map(h => ({ ...h, id: h.choferId === 'jesus' ? 'nuevo' : h.id }));
    expect(sinId(H)).toEqual(sinId(app.historialChoferes));
    expect(H[0]).toMatchObject({ desde: '2026-07-28', hasta: '2026-12-21', inicioContrato: '2026-07-28', tarifas: [T350, T380] });
    // WhatsApp ahora pasa el alquiler adeudado a otras deudas del que se va, igual que la app.
    expect(debia).toBeGreaterThan(0);
    expect(H[0].saldoFinal).toMatchObject({ alquiler: debia, alquilerPasadoAOtras: true });
    expect(db.drivers[0].cargosOtros).toEqual([expect.objectContaining({ id: 'saldo-t-ronny', monto: debia, asignacionId: 't-ronny', carId: 'aa' })]);
    expect(H[1].id).toBeTruthy();
    expect(asignacionesDeAuto(db.cars[0]).map(a => [a.choferId, a.desde, a.hasta])).toEqual([['ronny', '2026-07-28', '2026-12-21'], ['jesus', '2026-12-22', '']]);
    expect(await whatsapp(cargarFuncion('whatsapp-webhook', db), { texto: 'historial AA199WE' })).toContain('28/07/2026 → 21/12/2026');
  });
  it('el auto que deja el chofer nuevo también se cierra bien', async () => {
    poner({ cars: [{ id: 'aa', patente: 'AA199WE', tipo: 'disponible', choferId: '' }, { ...activoRonny(), id: 'bb', patente: 'LHD404', choferId: 'jesus', historialChoferes: [{ id: 'j', choferId: 'jesus', desde: '2026-12-19', hasta: null }] }], drivers: [ronny([]), jesus()] });
    await asignar();
    expect(db.cars[1]).toMatchObject({ choferId: '', tipo: 'disponible' });
    expect(db.cars[1].historialChoferes[0]).toMatchObject({ desde: '2026-07-28', hasta: '2026-12-22', tarifas: [T350, T380] });
  });
  it('un tramo viejo sin los campos nuevos se muestra como siempre', async () => {
    poner({ cars: [deJesus({ choferId: 'ronny', desde: '2026-12-01', hasta: '2026-12-21' })], drivers: [ronny([]), jesus()] });
    expect(await whatsapp(cargarFuncion('whatsapp-webhook', db), { texto: 'historial AA199WE' })).toContain('01/12/2026 → 21/12/2026');
  });
});
