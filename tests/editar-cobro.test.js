// Editar un cobro ya registrado: solo cambian los campos editados, los saldos quedan como si se hubiera cargado bien, lo
// que va atado se mueve junto o se frena con el motivo, y se respetan permisos, mes cerrado y conflictos. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { load, flushQueue } from '../src/data.js';
import { getQueue, setQueue } from '../src/offline.js';
import { calc, deudaPorTipo, saldoAdelantos, saldoDeposito } from '../src/calc.js';
import { cerrarEdicionCobro, editarCobroForm, guardarEdicionCobro } from '../src/forms/editar-cobro.js';
import { cobroRepartidoForm, guardarCobroRepartido } from '../src/forms/cobro-repartido.js';
import { cuentaCorrienteView } from '../src/forms/cuenta.js';
import { viewCobros } from '../src/views/cobros.js';
import { TABLA_HISTORIAL } from '../src/historial-cambios.js';
import { estadoParte } from '../supabase/functions/_shared/deshacer-carga.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-30';
const COLS = ['cars', 'drivers', 'payments', 'depositos', 'multas'];
const VIEJA = 'BNA+ transferencia 23/12 16:46 · medio: BNA+ Asociación', NUEVA = 'BNA+ transferencia 30/12 21:11 · medio: BNA+ Asociación';
const pago = o => ({ id: 'p1', carId: 'a1', choferId: 'ana', asignacionId: 't1', fecha: HOY, monto: 350000, tipo: 'alquiler', metodo: 'transferencia', nota: VIEJA, parcial: false, aCuenta: false, depositado: false, reciboNumero: 'REC-00000012', ...o });
const auto = o => ({ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-12-01', monto: 350000, historialChoferes: [{ id: 't1', choferId: 'ana', desde: '2026-12-01', hasta: null }], ...o });
let base;
async function armar(o) {
  const d = { cars: [auto()], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Ensayo' }], payments: [pago()], depositos: [], multas: [], ...o };
  base = usarBaseFalsa(JSON.parse(JSON.stringify(d)));
  for (const c of COLS) { S[c] = []; await load(c); }
  tocarDatos();
}
const el = id => document.getElementById(id);
const P = (id = 'p1') => S.payments.find(p => p.id === id);
const enBase = (id = 'p1', t = 'payments') => base.filas(t).find(p => p.id === id);
const toastTxt = () => ((document.querySelector('.toast') || {}).textContent || '').replace(/\u00a0/g, ' ');
const modal = () => el('modal').textContent.replace(/\u00a0/g, ' ');
const historial = async () => { await new Promise(r => setTimeout(r, 5)); return base.filas(TABLA_HISTORIAL); };
async function editar(cambios, id = 'p1') {
  editarCobroForm(id);
  Object.entries(cambios).forEach(([k, v]) => { el('ec_' + k).value = v; });
  await guardarEdicionCobro(id);
}
// Qué campos cambiaron en la base respecto de `antes`.
const cambiados = (antes, id = 'p1') => { const d = enBase(id); return [...new Set(Object.keys(antes).concat(Object.keys(d)))].filter(k => JSON.stringify(antes[k]) !== JSON.stringify(d[k])).sort(); };
const rol = r => { S.profilesEnabled = true; S.profile = { rol: r, activo: true }; };
const conInternet = si => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => si });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear(); setQueue([]);
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  ['gastos', 'siniestros', 'mantenimientos', 'inspecciones', 'recordatorios', 'sanciones', 'encuestas', 'repuestos'].forEach(c => { S[c] = []; });
  settings.mesesCerrados = []; settings.cobroEdicionDias = 7; settings.arca = null;
  window.render = () => {};
  await armar();
});
afterEach(() => { cerrarEdicionCobro(); conInternet(true); vi.useRealTimers(); setQueue([]); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; settings.mesesCerrados = []; });

describe('cobro común', () => {
  it('la nota sola: cambia solo la nota y queda en el historial', async () => {
    const antes = enBase();
    await editar({ nota: NUEVA });
    expect(enBase().nota).toBe(NUEVA);
    expect(cambiados(antes)).toEqual(['nota']);
    expect(await historial()).toEqual([expect.objectContaining({ tabla: 'payments', registro_id: 'p1', accion: 'modificado', campo: 'nota', valor_anterior: VIEJA, valor_nuevo: NUEVA, user_email: 'admin@ejemplo.com' })]);
    expect(toastTxt()).toContain('Cobro actualizado');
    expect(modal()).toBe('');
  });
  it('el método solo no avisa del recibo', async () => {
    const antes = enBase();
    await editar({ metodo: 'efectivo' });
    expect(cambiados(antes)).toEqual(['metodo']);
    expect(modal()).not.toContain('recibo');
  });
  it('la fecha: cambia solo la fecha, conserva el número y avisa del recibo', async () => {
    const antes = enBase();
    await editar({ fecha: '2026-12-23' });
    expect(cambiados(antes)).toEqual(['fecha']);
    expect(enBase().reciboNumero).toBe('REC-00000012');
    expect(modal()).toContain('REC-00000012');
    expect(modal()).toContain('volver a generarlo');
  });
  it('el monto: la deuda queda como si se hubiera cargado así', async () => {
    const debia = calc(S.cars[0]).debt;
    await editar({ monto: '300.000' });
    expect(calc(S.cars[0]).debt).toBe(debia + 50000);
    await armar({ payments: [pago({ monto: 300000 })] });
    expect(calc(S.cars[0]).debt).toBe(debia + 50000);
  });
  it('las marcas del monto se rehacen: "Correspondía" aparece y desaparece, y "Parcial" se va al completarlo', async () => {
    // Semana al 2/12 proporcional; con los otros pagos al día, ese día debía una semana.
    const total = calc(S.cars[0]).due;
    await armar({ payments: [pago({ monto: 35000, parcial: true, montoDistinto: true, montoEsperado: 350000 }), pago({ id: 'p0', fecha: '2026-12-20', monto: total - 350000 })] });
    await editar({ monto: '350000' });
    expect(enBase()).toMatchObject({ monto: 350000, parcial: false });
    expect(enBase()).not.toHaveProperty('montoDistinto');
    expect(enBase()).not.toHaveProperty('montoEsperado');
    await editar({ monto: '200000' });
    expect(enBase()).toMatchObject({ monto: 200000, montoDistinto: true, montoEsperado: 350000 });
  });
  it('el concepto: pasa la plata de una deuda a la otra', async () => {
    await armar({ drivers: [{ id: 'ana', nombre: 'Ana Prueba', cargosOtros: [{ id: 'k', fecha: '2026-12-10', monto: 400000, concepto: 'Franquicia' }] }] });
    const antes = deudaPorTipo('ana');
    await editar({ tipo: 'cargo' });
    const t = deudaPorTipo('ana');
    expect([t.alquiler - antes.alquiler, t.otras - antes.otras]).toEqual([350000, -350000]);
    await editar({ tipo: 'alquiler' });
    expect(deudaPorTipo('ana')).toMatchObject({ alquiler: antes.alquiler, otras: antes.otras });
    expect(enBase()).toMatchObject({ tipo: 'alquiler', asignacionId: 't1', reciboNumero: 'REC-00000012' });
  });
  it('no deja pasar a otras deudas más de lo que debe, ni ofrece cuotas, multas o adelantos', async () => {
    await editar({ tipo: 'cargo' });
    expect(toastTxt()).toContain('otras deudas el chofer debe $ 0');
    expect(P().tipo).toBe('alquiler');
    expect([...el('ec_tipo').options].map(o => o.value).sort()).toEqual(['alquiler', 'cargo', 'otro', 'seguro']);
  });
  it('una fecha fuera del contrato, vacía, o un monto en cero no se guardan', async () => {
    const antes = enBase();
    await editar({ fecha: '2026-11-20' }); expect(toastTxt()).toContain('fuera del contrato');
    await editar({ fecha: '' }); expect(toastTxt()).toContain('Poné la fecha');
    await editar({ monto: '0' }); expect(toastTxt()).toContain('Poné el monto');
    await editar({}); expect(toastTxt()).toContain('No cambiaste nada');
    expect(enBase()).toEqual(antes);
    expect(base.pedidos().filter(p => p.op === 'update')).toEqual([]);
  });
  it('un registro viejo sin tramo, sin marcas ni recibo se edita sin inventarle campos', async () => {
    await armar({ payments: [{ id: 'p1', carId: 'a1', choferId: 'ana', fecha: HOY, monto: 350000, tipo: 'alquiler' }] });
    await editar({ nota: 'x' });
    expect(enBase()).toEqual({ id: 'p1', carId: 'a1', choferId: 'ana', fecha: HOY, monto: 350000, tipo: 'alquiler', nota: 'x' });
  });
  it('la nota se muestra escapada', () => {
    P().nota = '"><img src=x>'; tocarDatos();
    editarCobroForm('p1');
    expect(document.querySelector('#modal img')).toBe(null);
    expect(el('ec_nota').value).toBe('"><img src=x>');
  });
  it('otro monto saca la marca del cruce con el banco y lo avisa; la nota no la toca', async () => {
    await armar({ payments: [pago({ conciliado: true, conciliadoFecha: HOY, conciliadoRef: '9' })] });
    await editar({ nota: 'x' }); expect(enBase().conciliado).toBe(true);
    await editar({ monto: '340000' });
    expect(enBase()).not.toHaveProperty('conciliado');
    expect(modal()).toContain('Banco');
  });
});

describe('lo que va atado', () => {
  it('cuota pagada en pesos: se cambian los pesos o el dólar y los dólares se calculan solos', async () => {
    await armar({ cars: [auto({ tipo: 'financiado', monto: 100, registrarPagosEnApp: true })], payments: [pago({ tipo: 'cuota', monto: 100, pesos: 150000, cotizacion: 1500 })] });
    editarCobroForm('p1');
    expect(el('ec_monto')).toBe(null); expect(el('ec_tipo').disabled).toBe(true);
    expect(modal()).toContain('dólares');
    await editar({ pesos: '300.000' });
    expect(enBase()).toMatchObject({ pesos: 300000, cotizacion: 1500, monto: 200 });
  });
  it('repartido: nota, fecha y método van a todas las partes; monto y concepto quedan frenados con el motivo', async () => {
    await armar({ payments: [], drivers: [{ id: 'ana', nombre: 'Ana Prueba', cargosOtros: [{ id: 'k', fecha: '2026-12-10', monto: 30000 }] }] });
    cobroRepartidoForm('a1');
    Object.entries({ alquiler: 350000, otras: 30000, recargo: 15000, deposito: 50000, nota: 'Op. 1' }).forEach(([k, v]) => { el('cr_' + k).value = v; });
    await guardarCobroRepartido('a1');
    const deuda = deudaPorTipo('ana').ars, alq = S.payments.find(p => p.tipo === 'alquiler');
    editarCobroForm(alq.id);
    expect([el('ec_monto').disabled, el('ec_tipo').disabled, el('ec_nota').disabled]).toEqual([true, true, false]);
    expect(modal()).toContain('cobro repartido');
    await editar({ nota: 'Op. 2', fecha: '2026-12-29', metodo: 'efectivo' }, alq.id);
    const pagos = base.filas('payments'), deps = base.filas('depositos');
    expect(pagos).toHaveLength(3); expect(deps).toHaveLength(1);
    pagos.concat(deps).forEach(x => expect(x).toMatchObject({ fecha: '2026-12-29', metodo: 'efectivo' }));
    expect(pagos.map(x => x.nota).sort()).toEqual(['Op. 2', 'Op. 2', 'Recargo por pago tardío · Op. 2']);
    expect(deps[0].nota).toBe('Op. 2');
    expect(enBase('ana', 'drivers').cargosOtros.find(x => x.recargo)).toMatchObject({ fecha: '2026-12-29', nota: 'Op. 2', monto: 15000 });
    expect(pagos.map(x => x.monto).sort()).toEqual([15000, 30000, 350000]);
    expect(deudaPorTipo('ana').ars).toBe(deuda);
  });
  it('si una parte falla queda dicho, y al tocar Guardar de nuevo se termina', async () => {
    await armar({ payments: [pago({ grupoCobro: 'g' })], depositos: [{ id: 'd1', driverId: 'ana', carId: 'a1', fecha: HOY, monto: 50000, tipo: 'garantia', nota: VIEJA, metodo: 'transferencia', grupoCobro: 'g' }] });
    base.fallar('depositos', 'se cortó');
    await editar({ nota: NUEVA });
    expect(toastTxt()).toContain('Quedó a medias');
    expect([enBase().nota, enBase('d1', 'depositos').nota]).toEqual([NUEVA, VIEJA]);
    base.arreglar('depositos'); await guardarEdicionCobro('p1');
    expect(enBase('d1', 'depositos').nota).toBe(NUEVA);
  });
  it('con una parte pasada al depósito: monto y concepto frenados; la fecha se mueve en los dos', async () => {
    await armar({ payments: [pago({ monto: 300000, grupoCobro: 'g', imputacionDeposito: { depositoId: 'd1', monto: 50000, montoAnterior: 350000 } })], depositos: [{ id: 'd1', driverId: 'ana', carId: 'a1', fecha: HOY, monto: 50000, tipo: 'garantia', nota: 'Imputado desde cobro de alquiler', metodo: 'transferencia', grupoCobro: 'g' }] });
    editarCobroForm('p1');
    expect([el('ec_monto').disabled, el('ec_tipo').disabled]).toEqual([true, true]);
    expect(modal()).toContain('Deshacer depósito');
    await editar({ nota: NUEVA, fecha: '2026-12-28' });
    expect(enBase()).toMatchObject({ nota: NUEVA, fecha: '2026-12-28', monto: 300000, imputacionDeposito: { monto: 50000 } });
    expect(enBase('d1', 'depositos')).toMatchObject({ fecha: '2026-12-28', nota: 'Imputado desde cobro de alquiler', monto: 50000 });
    expect(saldoDeposito('ana')).toBe(50000);
  });
  it('hecho con el depósito: solo la nota, y solo en ese cobro', async () => {
    await armar({ payments: [pago({ metodo: 'deposito', tipo: 'cargo', grupoCobro: 'liq' }), pago({ id: 'p2', metodo: 'deposito', tipo: 'seguro', grupoCobro: 'liq' })] });
    editarCobroForm('p1');
    expect(['monto', 'tipo', 'fecha', 'metodo', 'nota'].map(k => el('ec_' + k).disabled)).toEqual([true, true, true, true, false]);
    await editar({ nota: 'x' });
    expect([enBase('p1').nota, enBase('p2').nota]).toEqual(['x', VIEJA]);
  });
  it('multas: la fecha también cambia en la multa pagada; el monto no se toca', async () => {
    await armar({ payments: [pago({ tipo: 'multa', multaIds: ['m1'], grupoCobro: 'g' })], multas: [{ id: 'm1', choferId: 'ana', monto: 350000, estado: 'pagada', fechaPago: HOY, pagadaConCobro: 'p1' }] });
    editarCobroForm('p1'); expect(el('ec_monto').disabled).toBe(true);
    await editar({ fecha: '2026-12-29' });
    expect(enBase('m1', 'multas')).toMatchObject({ fechaPago: '2026-12-29', estado: 'pagada' });
  });
  it('devolución de adelanto: el saldo del adelanto sigue al monto, sin pasarse', async () => {
    await armar({ payments: [pago({ tipo: 'adelanto', monto: 20000, grupoCobro: 'g' })], drivers: [{ id: 'ana', nombre: 'Ana', adelantos: [{ id: 'x', fecha: '2026-12-02', monto: 50000 }, { id: 'y', fecha: HOY, monto: -20000, paymentId: 'p1' }] }] });
    await editar({ monto: '30000' });
    expect(saldoAdelantos('ana')).toBe(20000);
    await editar({ monto: '60000' });
    expect(toastTxt()).toContain('sobran');
    expect(saldoAdelantos('ana')).toBe(20000);
  });
  it('pago del saldo de un contrato cerrado: la imputación y lo que sobra se recalculan', async () => {
    await armar({ cars: [auto({ choferId: '', tipo: 'disponible' })], drivers: [{ id: 'ana', nombre: 'Ana', cargosOtros: [{ id: 'k', fecha: '2026-12-20', monto: 200000, concepto: 'Saldo de alquiler' }] }],
      payments: [pago({ tipo: 'cargo', monto: 100000, fueraDeContrato: true, imputadoACargo: { driverId: 'ana', cargoId: 'k', monto: 100000, tipoAntes: 'alquiler' } })] });
    await editar({ monto: '250000' });
    expect(enBase().imputadoACargo).toEqual({ driverId: 'ana', cargoId: 'k', monto: 200000, tipoAntes: 'alquiler', excedente: 50000 });
    expect(deudaPorTipo('ana').otras).toBe(0);
    await editar({ monto: '150000' });
    expect(enBase().imputadoACargo).toEqual({ driverId: 'ana', cargoId: 'k', monto: 150000, tipoAntes: 'alquiler' });
    expect(deudaPorTipo('ana').otras).toBe(50000);
  });
  it('alquiler de un contrato ya cerrado, con factura, del Pañol o con semana adelantada: el monto queda frenado', async () => {
    const cerrado = auto({ choferId: 'beto', inicio: '2026-12-20', historialChoferes: [{ id: 't1', choferId: 'ana', desde: '2026-11-01', hasta: '2026-12-20', contratoCerrado: true, saldoFinal: { alquiler: 0 } }, { id: 't2', choferId: 'beto', desde: '2026-12-20', hasta: null }] });
    const casos = [[{ cars: [cerrado], payments: [pago({ fecha: '2026-12-15' })] }, 'ya se cerró'], [{ payments: [pago({ factura: { cae: '1' } })] }, 'factura'], [{ payments: [pago({ tipo: 'otro', origen: 'panol' })] }, 'Pañol'],
      [{ depositos: [{ id: 'd', driverId: 'ana', fecha: HOY, monto: 1, tipo: 'semana_adelantada', nota: 'Generado desde un cobro' }] }, 'semana adelantada']];
    for (const [datos, texto] of casos) {
      await armar(datos); editarCobroForm('p1');
      expect(el('ec_monto').disabled, texto).toBe(true); expect(modal()).toContain(texto);
      await editar({ nota: 'corregida' }); expect(enBase().nota).toBe('corregida');
    }
  });
});

describe('permisos', () => {
  const VIEJO = '2026-12-10';
  it('el botón y el guardado: admin siempre, supervisor dentro de los días, operador y solo lectura nunca', async () => {
    const casos = [['admin', HOY, true], ['admin', VIEJO, true], ['supervisor', HOY, true], ['supervisor', VIEJO, false], ['empleado', HOY, false], ['lectura', HOY, false]];
    for (const [r, fecha, puede] of casos) {
      await armar({ payments: [pago({ fecha })] });
      S.profilesEnabled = false; editarCobroForm('p1'); el('ec_nota').value = 'x'; // el formulario ya estaba abierto
      rol(r);
      expect(viewCobros().includes("editarCobroForm('p1')"), r + fecha).toBe(puede);
      await guardarEdicionCobro('p1');
      expect(enBase().nota, r + fecha).toBe(puede ? 'x' : VIEJA);
      document.querySelectorAll('.toast').forEach(t => t.remove());
      el('modal').innerHTML = ''; editarCobroForm('p1');
      expect(Boolean(el('ec_nota')), r + fecha).toBe(puede);
    }
  });
  it('en modo consulta no se edita', async () => {
    localStorage.setItem('flota-modoconsulta-hasta', '2099-01-01');
    expect(viewCobros()).not.toContain('editarCobroForm');
    editarCobroForm('p1'); expect(el('ec_nota')).toBe(null);
  });
  it('un supervisor no puede mandarlo a una fecha que ya no maneja', async () => {
    rol('supervisor'); await editar({ fecha: '2026-12-10' });
    expect(toastTxt()).toContain('No podés ponerle esa fecha'); expect(enBase().fecha).toBe(HOY);
  });
  it('mes cerrado: el supervisor no puede y el admin sí', async () => {
    settings.mesesCerrados = ['2026-12'];
    rol('supervisor'); await editar({ nota: 'x' });
    expect(toastTxt()).toContain('cerrado'); expect(enBase().nota).toBe(VIEJA);
    rol('admin'); await editar({ nota: 'x' }); expect(enBase().nota).toBe('x');
  });
  it('la cuenta corriente del chofer también lo ofrece, y al cancelar se vuelve a ella', () => {
    window.cuentaCorrienteView = cuentaCorrienteView;
    cuentaCorrienteView('ana');
    expect(el('modal').innerHTML).toContain("editarCobroForm('p1','ana')");
    editarCobroForm('p1', 'ana'); cerrarEdicionCobro();
    expect(modal()).toContain('Cuenta corriente');
    rol('empleado'); cuentaCorrienteView('ana');
    expect(el('modal').innerHTML).not.toContain('editarCobroForm');
    delete window.cuentaCorrienteView;
  });
});

describe('otra persona, sin conexión y el bot', () => {
  // Otro celular guarda algo en la base sin que este se entere.
  const otro = async cambios => { const f = (await base.cliente.from('payments').select().eq('id', 'p1').maybeSingle()).data; await base.cliente.from('payments').update({ data: { ...f.data, ...cambios }, updated_at: '2026-12-30T18:00:00.000Z' }).eq('id', 'p1'); };
  it('lo que cambió otra persona en otro dato se conserva', async () => {
    editarCobroForm('p1'); el('ec_nota').value = NUEVA;
    await otro({ depositado: true }); await guardarEdicionCobro('p1');
    expect(enBase()).toMatchObject({ nota: NUEVA, depositado: true });
    expect((await historial()).map(h => h.campo)).toEqual(['nota']);
  });
  it('si los dos cambiaron la nota, pregunta', async () => {
    editarCobroForm('p1'); el('ec_nota').value = NUEVA;
    await otro({ nota: 'la otra' });
    const g = guardarEdicionCobro('p1');
    await vi.waitFor(() => expect(el('cf_suyo')).toBeTruthy());
    el('cf_suyo').click(); await g;
    expect(enBase().nota).toBe('la otra'); expect(P().nota).toBe('la otra');
    expect(toastTxt()).not.toContain('Cobro actualizado');
  });
  it('si los dos tocaron la plata no se mezcla: queda lo de la otra persona y se avisa', async () => {
    editarCobroForm('p1'); el('ec_monto').value = '340000';
    await otro({ monto: 300000, imputacionDeposito: { depositoId: 'd', monto: 50000 } }); await guardarEdicionCobro('p1');
    expect(enBase().monto).toBe(300000); expect(toastTxt()).toContain('Otra persona cambió este cobro');
    expect(el('ec_monto').value).toBe('300000');
  });
  it('sin conexión queda en la cola y al volver manda solo lo cambiado', async () => {
    editarCobroForm('p1'); el('ec_nota').value = NUEVA;
    conInternet(false); await guardarEdicionCobro('p1');
    expect(P().nota).toBe(NUEVA); expect(getQueue()).toHaveLength(1);
    await otro({ depositado: true });
    conInternet(true); await flushQueue();
    expect(enBase()).toMatchObject({ nota: NUEVA, depositado: true, reciboNumero: 'REC-00000012' });
    expect(await historial()).toEqual([expect.objectContaining({ campo: 'nota', origen: 'sin_conexion' })]);
  });
  it('un cobro que otro borró no vuelve a aparecer', async () => {
    editarCobroForm('p1'); el('ec_nota').value = 'x';
    await base.cliente.from('payments').delete().eq('id', 'p1'); await guardarEdicionCobro('p1');
    expect(enBase()).toBe(undefined); expect(P()).toBe(undefined);
  });
  it('"deshacer" del bot ve el cobro editado como cambiado y no lo borra', async () => {
    const { id: _id, reciboNumero: _r, ...nuevo } = enBase(), parte = { col: 'payments', id: 'p1', nuevo };
    const datos = () => { const { id: _x, ...d } = enBase(); return d; };
    expect(estadoParte(parte, datos())).toBe('pendiente');
    await editar({ nota: NUEVA });
    expect(estadoParte(parte, datos())).toBe('cambiada');
  });
});
