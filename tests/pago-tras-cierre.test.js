// Pagos que entran con el contrato ya cerrado: de quién son, qué deuda bajan y qué pasa con los cierres viejos que no
// anotaron deuda. Desde la app, la importación, el comprobante del portal y el bot. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { calc, driverDebt, otrasPendiente } from '../src/calc.js';
import { avisoMontoCobro, cobrarComprobantePortal, payForm, savePay } from '../src/forms/payment.js';
import { cobroRepartidoForm, guardarCobroRepartido, sumarCobroRepartido } from '../src/forms/cobro-repartido.js';
import { confirmarRevisionTramo, revisarTramosView } from '../src/forms/revisar-tramos-ui.js';
import { revisarAuto } from '../src/revisar-tramos.js';
import { cierresSinDeuda } from '../src/deuda-cierre-viejo.js';
import { planificar } from '../src/importar-asignaciones.js';
import { codigoTramo, contratosDelPago, destinoDelPago, marcaDeAjeno, opcionesDePago, tramoDeCodigo } from '../supabase/functions/_shared/imputacion-cierre.js';
import { accionCobro } from '../supabase/functions/_shared/cobro-foto.js';
import { armarIdAccion } from '../supabase/functions/_shared/gasto-foto.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-22', MD = '1234567890123456', COLS = ['cars', 'drivers', 'payments', 'depositos', 'multas'];
const copia = x => JSON.parse(JSON.stringify(x));
const T = (monto = 100000, desde = '2026-10-01') => [{ desde, monto }];
// Ana tuvo el auto del 01/10 al 30/11; desde el 01/12 lo tiene Beto. `h`: cómo quedó el tramo de Ana.
const tramoAna = h => ({ id: 't1', choferId: 'ana', desde: '2026-10-01', hasta: '2026-11-30', estado: 'cerrada', inicioContrato: '2026-10-01', tarifas: T(), ...h });
const NUEVO = { contratoCerrado: true, saldoFinal: { fecha: '2026-11-30', alquiler: 300000, alquilerPasadoAOtras: true, cargoId: 'saldo-t1' } };
const cargo = o => ({ id: 'saldo-t1', fecha: '2026-11-30', monto: 300000, concepto: 'Saldo de alquiler', carId: 'a1', asignacionId: 't1', pagosIncluidos: [], ...o });
const deBeto = (h, o) => ({ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'beto', inicio: '2026-12-01', monto: 100000, tarifas: T(100000, '2026-12-01'), tarifasInicio: '2026-12-01', historialChoferes: [tramoAna(h), { id: 't2', choferId: 'beto', desde: '2026-12-01', hasta: null, estado: 'activa' }], ...o });
const libre = h => ({ id: 'a1', patente: 'AA111AA', tipo: 'disponible', choferId: '', inicio: '', monto: 0, historialChoferes: [tramoAna(h)] });
const conDeuda = () => ({ cars: [deBeto(NUEVO)], drivers: [{ id: 'ana', nombre: 'Ana Prueba', inactivo: true, cargosOtros: [cargo()] }, { id: 'beto', nombre: 'Beto Ensayo' }] });
const viejo = () => ({ cars: [deBeto()], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Ensayo' }] });

let base;
function armar(o) {
  const d = { payments: [], depositos: [], multas: [], ...o };
  Object.assign(S, d, { gastos: [], siniestros: [], mantenimientos: [], inspecciones: [], recordatorios: [], sanciones: [], encuestas: [] });
  tocarDatos();
  base = usarBaseFalsa(Object.fromEntries(COLS.map(k => [k, copia(d[k])])));
}
const A = () => S.cars.find(c => c.id === 'a1'), D = id => S.drivers.find(d => d.id === id);
const poner = (id, v) => { document.getElementById(id).value = v; };
const texto = id => document.getElementById(id).textContent.replace(/\u00a0/g, ' ');
const toastTxt = () => ((document.querySelector('.toast') || {}).textContent || '').replace(/\u00a0/g, ' ');
const pago = o => ({ id: 'p1', carId: 'a1', choferId: 'ana', fecha: '2026-11-18', monto: 100000, tipo: 'alquiler', metodo: 'efectivo', ...o });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  settings.mesesCerrados = []; settings.papelera = [];
  window.render = () => {}; window.driverForm = () => {}; window.carForm = () => {};
  armar(conDeuda());
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; });

/* ---------- App ---------- */
const cargarPago = (monto, fecha, tipo = 'alquiler') => { payForm('a1'); poner('p_tipo', tipo); poner('p_monto', String(monto)); poner('p_fecha', fecha); avisoMontoCobro(); };

describe('cierre viejo sin deuda anotada', () => {
  beforeEach(() => armar(viejo()));
  it('app: el pago queda atado a su chofer y su tramo, avisa y no toca al actual', async () => {
    const beto = calc(A()).debt;
    cargarPago(100000, '2026-11-18');
    await savePay({});
    expect(S.payments).toEqual([]); // primero hay que elegir
    poner('p_deQuien', 't1'); avisoMontoCobro();
    expect(texto('p_anterior')).toContain('se cerró sin anotar deuda');
    await savePay({});
    expect(toastTxt()).toContain('se cerró sin anotar deuda');
    await savePay({});
    expect(S.payments).toHaveLength(1);
    expect(S.payments[0]).toMatchObject({ choferId: 'ana', asignacionId: 't1', tipo: 'alquiler', fueraDeContrato: true });
    expect(S.payments[0]).not.toHaveProperty('imputadoACargo');
    expect(calc(A()).debt).toBe(beto);
  });
  it('importación: igual', () => {
    const p = planificar('pagos', [{ _fila: 2, patente: 'AA111AA', chofer: 'Ana Prueba', fecha: '18/11/2026', monto: '100000', concepto: 'semana' }], { ...S, hoy: HOY, uid: () => 'u' });
    expect(p.acciones[0].pago).toMatchObject({ choferId: 'ana', asignacionId: 't1', tipo: 'alquiler', fueraDeContrato: true });
    expect(p.avisos[0].msg).toContain('se cerró sin anotar deuda');
  });

  const anotar = async () => { await confirmarRevisionTramo('anotar-deuda', 'a1', 't1'); };
  it('Revisar tramos: muestra la cuenta, la anota recién al confirmar y se puede deshacer', async () => {
    S.payments = [pago()]; tocarDatos();
    revisarTramosView();
    const deuda = 700000; // 8 miércoles (del 07/10 al 25/11) a 100.000, menos el cobro de 100.000
    expect(cierresSinDeuda(A(), S)[0].cuenta).toMatchObject({ semanas: 8, debia: 800000, cobrado: 100000, deuda });
    expect(texto('modal')).toContain('Contratos cerrados sin anotar deuda');
    expect(texto('modal')).toContain('Debe $ ' + deuda.toLocaleString('es-AR'));
    expect(D('ana').cargosOtros).toBeUndefined(); // abrir la pantalla no cambia nada
    await anotar();
    expect(D('ana').cargosOtros).toBeUndefined();
    expect(texto('modal')).toContain('Confirmar');
    await anotar();
    expect(D('ana').cargosOtros).toEqual([expect.objectContaining({ id: 'saldo-t1', monto: deuda, concepto: 'Saldo de alquiler', carId: 'a1', asignacionId: 't1', pagosIncluidos: ['p1'] })]);
    expect(base.filas('drivers').find(d => d.id === 'ana').cargosOtros).toHaveLength(1);
    expect(driverDebt('ana')).toBe(deuda);
    expect(revisarAuto(A(), { ...S, hoy: HOY })).toMatchObject({ sinDeuda: [], sinImputar: [] }); // el que ya estaba no se descuenta otra vez
    // Un pago que entra después ya tiene qué bajar.
    cargarPago(50000, '2026-11-25'); poner('p_deQuien', 't1'); await savePay({});
    expect(otrasPendiente('ana')).toBe(deuda - 50000);
    // Con un pago imputado no se deshace; sin él, sí.
    await confirmarRevisionTramo('deshacer-deuda', 'a1', 'saldo-t1');
    expect(toastTxt()).toContain('ya tiene pagos imputados');
    S.payments = S.payments.filter(p => p.id === 'p1'); tocarDatos();
    await confirmarRevisionTramo('deshacer-deuda', 'a1', 'saldo-t1');
    expect(D('ana').cargosOtros).toHaveLength(1);
    await confirmarRevisionTramo('deshacer-deuda', 'a1', 'saldo-t1');
    expect(D('ana').cargosOtros).toEqual([]);
    expect(cierresSinDeuda(A(), S)).toHaveLength(1);
  });
  it('sin tarifas o sin fecha de inicio dice que no se puede calcular, y no deja anotar', async () => {
    for (const [h, motivo] of [[{ tarifas: [] }, 'faltan las tarifas'], [{ desde: '', inicioContrato: '' }, 'falta la fecha de inicio']]) {
      armar({ ...viejo(), cars: [deBeto(h)] });
      revisarTramosView();
      expect(texto('modal')).toContain('No se puede calcular: ' + motivo);
      expect(document.getElementById('modal').innerHTML).not.toContain('anotar-deuda');
      await anotar(); await anotar();
      expect(D('ana').cargosOtros).toBeUndefined();
    }
  });
  it('solo un administrador', async () => {
    S.profilesEnabled = true; S.profile = { rol: 'empleado', activo: true };
    await anotar(); await anotar();
    expect(D('ana').cargosOtros).toBeUndefined();
  });
  it('no lista el que se cerró eligiendo no pasar la deuda, ni un financiado, ni un traspaso', () => {
    for (const h of [{ saldoFinal: { alquiler: 300000, alquilerNoPasado: { motivo: 'se eligió al cerrar' } } }, { tipoContrato: 'financiado' }, { inicioContrato: '2026-12-01' }]) {
      armar({ ...viejo(), cars: [deBeto(h)] });
      expect(cierresSinDeuda(A(), S)).toEqual([]);
    }
  });
});

describe('comprobante del portal', () => {
  const comp = o => ({ id: '2026/comprobante-x.jpg', carId: 'a1', type: 'image/jpeg', size: 1, fecha: HOY, ...o });
  it('lo subió el que ya no tiene el auto: propone su contrato y baja su deuda', async () => {
    for (const carId of ['a1', '']) { // si no guardó el auto, el último que tuvo
      const d = conDeuda(); d.drivers[0].comprobantesPortal = [comp({ carId })]; armar(d);
      const beto = calc(A()).debt;
      cobrarComprobantePortal('ana', comp().id);
      expect(document.getElementById('p_car').value).toBe('a1');
      poner('p_monto', '100000'); avisoMontoCobro();
      expect(document.getElementById('p_deQuien').value).toBe('t1');
      await savePay({});
      expect(S.payments).toHaveLength(1);
      expect(S.payments[0]).toMatchObject({ choferId: 'ana', fueraDeContrato: true, imputadoACargo: { cargoId: 'saldo-t1' } });
      expect([otrasPendiente('ana'), calc(A()).debt]).toEqual([200000, beto]);
      expect(D('ana').comprobantesPortal[0]).toMatchObject({ revisado: true, pagoId: S.payments[0].id });
    }
  });
  it('cargarlo a nombre del que tiene el auto hoy pide confirmarlo', async () => {
    const d = conDeuda(); d.drivers[0].comprobantesPortal = [comp()]; armar(d);
    cobrarComprobantePortal('ana', comp().id);
    poner('p_monto', '100000'); avisoMontoCobro(); poner('p_deQuien', 'actual');
    await savePay({});
    expect(S.payments).toEqual([]);
    expect(toastTxt()).toContain('lo subió Ana Prueba');
  });
});

it('cobro repartido: la parte de alquiler de un chofer anterior no baja la deuda del actual', async () => {
  const beto = calc(A()).debt;
  cobroRepartidoForm('a1'); poner('cr_fecha', '2026-11-18'); poner('cr_alquiler', '100000'); sumarCobroRepartido();
  poner('cr_deQuien', 't1'); await guardarCobroRepartido('a1');
  expect(S.payments[0]).toMatchObject({ choferId: 'ana', fueraDeContrato: true, imputadoACargo: { cargoId: 'saldo-t1', monto: 100000 } });
  expect([otrasPendiente('ana'), calc(A()).debt]).toEqual([200000, beto]);
});

describe('importación', () => {
  const plan = (o, k = {}) => planificar('pagos', [{ _fila: 2, patente: 'AA111AA', chofer: 'Ana Prueba', fecha: '18/11/2026', monto: '100000', concepto: 'semana', ...o }], { ...S, hoy: HOY, uid: () => 'u', ...k });
  it('imputa al saldo; con el auto ahora financiado sigue siendo un alquiler en pesos', () => {
    expect(plan().acciones[0].pago).toMatchObject({ tipo: 'cargo', fueraDeContrato: true, imputadoACargo: { cargoId: 'saldo-t1', monto: 100000 } });
    armar({ ...viejo(), cars: [deBeto({}, { tipo: 'financiado', monto: 200 })] });
    expect(plan().acciones[0].pago.tipo).toBe('alquiler');
  });
  it('de alguien que no figura con el auto: se guarda, pero nunca le baja la deuda al actual', () => {
    S.drivers.push({ id: 'caro', nombre: 'Caro Nadie' }); tocarDatos();
    const p = plan({ chofer: 'Caro Nadie', fecha: '15/12/2026' }), antes = calc(A()).debt;
    expect(p.acciones[0].pago).toMatchObject({ choferId: 'caro', fueraDeContrato: true });
    expect(p.avisos[0].msg).toContain('no figura con el auto');
    S.payments = [p.acciones[0].pago]; tocarDatos();
    expect(calc(A()).debt).toBe(antes);
  });
  it('un cobro pagado con el depósito no tapa a un pago real igual', () => {
    S.payments = [pago({ metodo: 'deposito', tipo: 'cargo', imputadoACargo: { driverId: 'ana', cargoId: 'saldo-t1', monto: 100000 } })]; tocarDatos();
    expect(plan().acciones).toHaveLength(1);
    S.payments = [pago({ tipo: 'cargo', imputadoACargo: { driverId: 'ana', cargoId: 'saldo-t1', monto: 100000 } })]; tocarDatos();
    expect(plan().acciones).toHaveLength(0);
  });
});

describe('reglas compartidas', () => {
  const datos = () => ({ drivers: S.drivers, payments: S.payments, hoy: HOY });
  it('un pago marcado no cuenta para el contrato actual ni con las fechas superpuestas ni con el mismo chofer', () => {
    const antes = calc(A()).debt;
    S.payments = [pago({ fecha: '2026-12-10', fueraDeContrato: true }), pago({ id: 'p2', choferId: 'beto', fecha: '2026-12-10', fueraDeContrato: true })]; tocarDatos();
    expect(calc(A()).debt).toBe(antes);
    S.payments = [pago({ choferId: 'beto', fecha: '2026-12-10' })]; tocarDatos(); // los de antes, sin la marca, siguen igual
    expect(calc(A()).debt).toBe(antes - 100000);
  });
  it('traspaso: el contrato es el mismo, así que el pago cuenta', () => {
    const c = deBeto({ inicioContrato: '2026-12-01', desde: '2026-12-01', hasta: '2026-12-05' });
    expect(marcaDeAjeno(c, 'ana')).toEqual({});
    expect(marcaDeAjeno(A(), 'ana')).toEqual({ fueraDeContrato: true });
    expect(marcaDeAjeno(A(), 'beto')).toEqual({});
  });
  it('el día de la entrega, con los dos contratos, se pregunta', () => {
    const c = deBeto({ ...NUEVO, hasta: '2026-12-01' });
    expect(opcionesDePago({ c, fecha: '2026-12-01', ...datos() }).obligatorio).toBe(true);
    expect(destinoDelPago({ c, fecha: '2026-12-01', conContrato: true, ...datos() }).va).toBe('preguntar');
    expect(destinoDelPago({ c, fecha: '2026-12-10', conContrato: true, ...datos() })).toMatchObject({ va: 'actual', otros: [{ ref: 't1' }] });
    expect(destinoDelPago({ c, fecha: '2026-12-10', choferId: 'ana', conContrato: true, ...datos() })).toMatchObject({ va: 'cerrado', tramo: { ref: 't1' } });
  });
  it('por nombre manda la fecha: el contrato de ese día, si no el actual, y si no tiene, el que debe', () => {
    const otro = { id: 'a2', patente: 'BB222BB', tipo: 'alquiler', choferId: 'ana', inicio: '2026-12-05', monto: 1, historialChoferes: [{ id: 't9', choferId: 'ana', desde: '2026-12-05', hasta: null }] };
    const van = (activos, fecha) => contratosDelPago({ activos, cars: [A(), otro], choferId: 'ana', fecha, ...datos() }).map(x => (x.t ? x.t.ref : x.c.id));
    expect([van([otro], '2026-11-18'), van([otro], '2026-12-10'), van([], '2026-12-10')]).toEqual([['t1'], ['a2'], ['t1']]);
  });
  it('el código del tramo es corto, distingue tramos y entra en la fila de la lista aun en el peor caso', () => {
    const c = { id: 'abcdefgh1234', historialChoferes: Array.from({ length: 30 }, () => ({ choferId: 'x', desde: '2026-01-01', hasta: '2026-01-02' })) };
    const refs = c.historialChoferes.map((_, i) => 'abcdefgh1234:h' + i);
    expect(new Set(refs.map(codigoTramo)).size).toBe(30);
    expect(tramoDeCodigo(c, codigoTramo(refs[7])).ref).toBe(refs[7]);
    expect(tramoDeCodigo(c, 'zzzzz')).toBe(null);
    const x = { monto: 12345678.99, fecha: HOY, metodo: 'transferencia', moneda: 'ARS', ref: 'X'.repeat(40), pagador: 'Nombre largo '.repeat(5), aCuenta: true, parcial: true };
    expect(armarIdAccion({ ...accionCobro('cc', x, c.id, MD), h: codigoTramo(refs[0]) }, 200, 29700000).length).toBeLessThanOrEqual(200);
  });
});

/* ---------- Bot ---------- */
describe('desde WhatsApp', () => {
  let db;
  const usar = o => { db = { payments: [], depositos: [], multas: [], gastos: [], mantenimientos: [], repuestos: [], proveedores: [], recordatorios: [], ...copia(o) }; };
  const enApp = () => { COLS.forEach(k => { S[k] = db[k]; }); tocarDatos(); };
  const bot = o => cargarFuncion('whatsapp-webhook', db, o);
  const comprobante = o => ({ clase: 'transferencia', es_factura: false, proveedor: '', cuit: '', fecha: '', numero: '', total: 0, concepto: '', categoria: 'otro', patente: '', km: 0, tipo_comprobante: 'otro', observaciones: '',
    comprobante: { es_comprobante: true, monto: 100000, moneda: 'ARS', fecha: '2026-11-18', metodo: 'transferencia', pagador: 'PRUEBA ANA', destinatario: 'LD', referencia: '555666777', observaciones: '', pagador_cuit: '', pagador_cuenta: '', ...o } });
  const conFoto = o => bot({ ia: async () => comprobante(o), medios: { [MD]: 'image/jpeg' } });
  const foto = caption => ({ foto: { image: { id: MD, caption } } });
  const interactivo = f => {
    const i = JSON.parse(f.mensajes.at(-1)).interactive;
    const filas = i.type === 'list' ? i.action.sections[0].rows.map(r => ({ id: r.id, titulo: r.title })) : i.action.buttons.map(b => ({ id: b.reply.id, titulo: b.reply.title }));
    filas.forEach(x => expect(x.id.length).toBeLessThanOrEqual(i.type === 'list' ? 200 : 256));
    return { texto: i.body.text.replace(/\u00a0/g, ' '), filas: filas.map(x => x.titulo), accion: t => JSON.parse(filas.find(x => x.titulo === t).id.slice(3)) };
  };
  const tocar = async (f, titulo) => whatsapp(f, { accion: interactivo(f).accion(titulo) });
  const deudas = () => { enApp(); return [otrasPendiente('ana'), calc(A()).debt]; };
  beforeEach(() => usar(conDeuda()));

  it('auto con chofer nuevo: pregunta de quién es y no toca al actual', async () => {
    const [, beto] = deudas(), f = bot();
    await whatsapp(f, { texto: 'cobré 100000 AA111AA 18/11/2026' });
    expect(interactivo(f)).toMatchObject({ filas: ['Ana Prueba', 'Beto Ensayo'] });
    expect(interactivo(f).texto).toContain('¿De quién es este pago?');
    await tocar(f, 'Ana Prueba');
    expect(db.payments).toEqual([]);
    ['Contrato cerrado: 01/10/2026 – 30/11/2026', 'saldo de alquiler de Ana Prueba', '$ 100.000 de $ 300.000', 'No cambia la deuda de Beto Ensayo'].forEach(t => expect(interactivo(f).texto).toContain(t));
    expect(await tocar(f, 'Registrar')).toMatch(/Cobro registrado[^]*Ana Prueba[^]*queda debiendo \$ 200\.000/);
    expect(db.payments).toHaveLength(1);
    expect(db.payments[0]).toMatchObject({ choferId: 'ana', tipo: 'cargo', asignacionId: 't1', fueraDeContrato: true, origen: 'whatsapp', imputadoACargo: { cargoId: 'saldo-t1', monto: 100000 } });
    expect(deudas()).toEqual([200000, beto]);
  });
  it('si se elige al actual, se registra como siempre', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'cobré 100000 AA111AA 18/11/2026' });
    await tocar(f, 'Beto Ensayo'); await tocar(f, 'Registrar');
    expect(db.payments[0]).toMatchObject({ choferId: 'beto', tipo: 'alquiler' });
    expect(db.payments[0]).not.toHaveProperty('fueraDeContrato');
  });
  it('un pago de hoy va al actual, y dice cómo cargarlo si es del anterior', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'cobré 100000 AA111AA' });
    expect(interactivo(f).texto).toMatch(/Beto Ensayo[^]*Si es de Ana Prueba \(contrato cerrado\)/);
    await tocar(f, 'Registrar');
    expect(db.payments[0]).toMatchObject({ choferId: 'beto', tipo: 'alquiler' });
  });
  it('sin patente, con el nombre de quien ya devolvió el auto (inactivo)', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'cobré 100000 Ana 18/11/2026' });
    await tocar(f, 'Registrar');
    expect(db.payments[0]).toMatchObject({ carId: 'a1', choferId: 'ana', imputadoACargo: { cargoId: 'saldo-t1' } });
  });
  it('foto del comprobante, con patente o sin texto: reconoce a quien pagó', async () => {
    for (const caption of ['AA111AA', '', 'cobré AA111AA']) {
      usar(conDeuda()); const [, beto] = deudas(), f = conFoto();
      await whatsapp(f, foto(caption));
      expect(interactivo(f).texto).toContain('Contrato cerrado');
      expect(interactivo(f).texto).not.toContain('No parece haberlo pagado');
      await tocar(f, 'Registrar');
      expect(db.payments[0]).toMatchObject({ choferId: 'ana', comprobanteRef: '555666777', imputadoACargo: { monto: 100000 }, files: [{ cat: 'comprobante' }] });
      expect(deudas()).toEqual([200000, beto]);
    }
  });
  it('foto pagada por un tercero: pregunta', async () => {
    const f = conFoto({ pagador: 'Otra Persona' });
    await whatsapp(f, foto('AA111AA'));
    expect(interactivo(f).filas).toEqual(['Ana Prueba', 'Beto Ensayo']);
    await tocar(f, 'Ana Prueba'); await tocar(f, 'Registrar');
    expect(db.payments[0]).toMatchObject({ choferId: 'ana', comprobanteRef: '555666777' });
    usar(conDeuda()); const g = conFoto({ pagador: 'Otra Persona' });
    await whatsapp(g, foto(''));
    expect(interactivo(g).filas).toEqual(['Beto Ensayo', 'Ana Prueba']);
    await tocar(g, 'Ana Prueba'); await tocar(g, 'Registrar');
    expect(db.payments[0]).toMatchObject({ choferId: 'ana', imputadoACargo: { cargoId: 'saldo-t1' } });
  });
  it('un comprobante en dólares no se registra como pesos', async () => {
    const f = conFoto({ moneda: 'USD', monto: 100 });
    expect(await whatsapp(f, foto('AA111AA'))).toContain('se cobra en pesos');
    expect(db.payments).toEqual([]);
  });
  it('auto sin chofer: va al último que lo tuvo; y un auto vendido también', async () => {
    for (const o of [{}, { vendido: true }]) {
      const d = conDeuda(); usar({ ...d, cars: [{ ...libre(NUEVO), ...o }] });
      const f = bot(); await whatsapp(f, { texto: 'cobré 100000 AA111AA' });
      expect(interactivo(f).texto).toContain('Ana Prueba');
      await tocar(f, 'Registrar');
      expect(db.payments[0]).toMatchObject({ choferId: 'ana', imputadoACargo: { cargoId: 'saldo-t1' } });
    }
  });
  it('cierre viejo sin deuda anotada: queda en su contrato y avisa', async () => {
    usar(viejo()); const [, beto] = deudas(), f = bot();
    await whatsapp(f, { texto: 'cobré 100000 AA111AA 18/11/2026 Ana' });
    expect(interactivo(f).texto).toContain('se cerró sin anotar deuda');
    expect(await tocar(f, 'Registrar')).toContain('se cerró sin anotar deuda');
    expect(db.payments[0]).toMatchObject({ choferId: 'ana', tipo: 'alquiler', asignacionId: 't1', fueraDeContrato: true });
    expect(deudas()[1]).toBe(beto);
  });
  it('si paga de más, avisa el excedente y no se lo pasa a nadie', async () => {
    const [, beto] = deudas(), f = bot();
    await whatsapp(f, { texto: 'cobré 350000 AA111AA 18/11/2026 Ana' });
    expect(interactivo(f).texto).toContain('$ 50.000 quedan sin imputar');
    expect(await tocar(f, 'Registrar')).toContain('Ese saldo quedó pago');
    expect(db.payments[0]).toMatchObject({ monto: 350000, imputadoACargo: { monto: 300000, excedente: 50000 } });
    expect(deudas()).toEqual([0, beto]);
  });
  it('repetido: ni el mismo botón ni el mismo pago mandado otra vez descuentan dos veces', async () => {
    const f = bot(), m = { texto: 'cobré 100000 AA111AA 18/11/2026 Ana' };
    await whatsapp(f, m); const uno = interactivo(f).accion('Registrar');
    await whatsapp(f, m); const dos = interactivo(f).accion('Registrar');
    await whatsapp(f, { accion: uno });
    expect(await whatsapp(f, { accion: uno })).toContain('ya estaba registrado');
    await whatsapp(f, { accion: dos }); // otro mensaje igual: vuelve a preguntar
    expect(interactivo(f).texto).toContain('Posible duplicado');
    expect(db.payments).toHaveLength(1);
    expect(deudas()[0]).toBe(200000);
    await tocar(f, 'Registrar'); // era otro pago de verdad
    expect(deudas()[0]).toBe(100000);
  });
  it('si el auto cambia de manos antes de confirmar, no se lo carga al nuevo', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'cobré 100000 AA111AA' });
    const a = interactivo(f).accion('Registrar');
    db.cars[0].choferId = 'ana';
    expect(await whatsapp(f, { accion: a })).toContain('cambió de chofer');
    db.cars[0].choferId = 'beto';
    // Un botón de la versión anterior, que no decía de quién era: con dudas, pregunta.
    await whatsapp(f, { accion: { a: 'cobro', c: 'a1', m: 100000, f: '2026-11-18', me: 'efectivo', i: 'viejo1', ts: a.ts } });
    expect(interactivo(f).filas).toEqual(['Ana Prueba', 'Beto Ensayo']);
    // Y un contrato que ya no está no se adivina.
    expect(await whatsapp(f, { accion: { ...a, h: 'zzzzz' } })).toContain('cambió desde la pregunta');
    expect(db.payments).toEqual([]);
  });
});
