// Historial de cobros: concepto, medio y nota por separado (solo al mostrar), marcar varios como depositados y el aviso de
// las notas que no coinciden con el concepto. Datos inventados.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { S, setSb, ui } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { load, flushQueue } from '../src/data.js';
import { getQueue, setQueue } from '../src/offline.js';
import { iso, today } from '../src/utils.js';
import { conceptoCobro, medioCobro, notaContradice, separarNota } from '../src/nota-cobro.js';
import { confirmarDepositar, contarDepositar, depositarCobrosForm, elegirTodosDepositar, filtrarDepositar, guardarDepositar, paraMarcar, volverDepositar } from '../src/forms/depositar-cobros.js';
import { toggleDepositado } from '../src/forms/payment.js';
import { cuentaCorrienteView, movimientosCuenta } from '../src/forms/cuenta.js';
import { viewParaCorregir } from '../src/forms/para-corregir-ui.js';
import { paraCorregir } from '../src/para-corregir.js';
import { viewCobros } from '../src/views/cobros.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const hace = n => { const d = today(); d.setDate(d.getDate() - n); return iso(d); };
const HOY = hace(0), VIEJO = hace(60);
const NOTA = 'BNA+ transferencia 30/12 21:11 · medio: BNA+ Asociación';
const pago = (id, o) => ({ id, carId: 'a1', choferId: 'ana', fecha: HOY, monto: 1000, tipo: 'alquiler', metodo: 'transferencia', nota: '', depositado: false, ...o });
let base;
async function armar(payments) {
  const d = { cars: [{ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: VIEJO, monto: 1000, historialChoferes: [] }], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }], payments, depositos: [], multas: [] };
  base = usarBaseFalsa(JSON.parse(JSON.stringify(d)));
  for (const c of Object.keys(d)) { S[c] = []; await load(c); }
  tocarDatos();
}
const limpio = s => s.replace(/\u00a0/g, ' ');
const el = id => document.getElementById(id);
const modal = () => limpio(el('modal').textContent);
const avisos = () => limpio((document.querySelector('.toast') || {}).textContent || '');
const enBase = id => base.filas('payments').find(p => p.id === id);
const depositados = () => base.filas('payments').filter(p => p.depositado).map(p => p.id).sort();
const ids = L => L.map(p => p.id).sort();
const elegir = (...L) => { document.querySelectorAll('.dc-sel').forEach(x => { x.checked = L.includes(x.dataset.id); }); contarDepositar(); };
const casillas = () => [...document.querySelectorAll('.dc-sel')].map(x => x.dataset.id).sort();
const rol = r => { S.profilesEnabled = true; S.profile = { rol: r, activo: true }; };
const conInternet = si => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => si });
const pantalla = () => { const d = document.createElement('div'); d.innerHTML = viewCobros(); return d; };
const textoCobros = () => limpio(pantalla().textContent);

beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear(); setQueue([]);
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  ['gastos', 'siniestros', 'mantenimientos', 'inspecciones', 'recordatorios', 'sanciones', 'encuestas', 'repuestos'].forEach(c => { S[c] = []; });
  settings.mesesCerrados = []; settings.cobroEdicionDias = 7; settings.arca = null;
  Object.assign(ui, { filterCar: '', filtroCobrosMetodo: '', pcGrupos: undefined });
  window.render = () => {};
});
afterEach(() => { conInternet(true); setQueue([]); setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; settings.mesesCerrados = []; });

describe('separar el medio de la nota', () => {
  [
    [NOTA, 'BNA+ Asociación', 'BNA+ transferencia 30/12 21:11'],
    ['Medio: BNA+', 'BNA+', ''],
    ['medio : Ualá · pagó tarde', 'Ualá', 'pagó tarde'],
    ['pagó tarde · MEDIO DE PAGO: Ualá · avisó', 'Ualá', 'pagó tarde · avisó'],
    ['pagó tarde (medio: Ualá)', 'Ualá', 'pagó tarde'],
    ['(medio: Ualá) pagó tarde', 'Ualá', 'pagó tarde'],
    ['planilla fila 42, medio: BNA (caja)', 'BNA (caja)', 'planilla fila 42'],
    ['planilla fila 42', '', 'planilla fila 42'],
    ['375000', '', '375000'],
    ['promedio: 300', '', 'promedio: 300'],
    ['medio:', '', 'medio:'],
    ['', '', ''], [undefined, '', ''], [375000, '', '375000'],
  ].forEach(([texto, medio, nota]) => it(JSON.stringify(texto) ?? 'sin nota', () => { expect(separarNota(texto)).toEqual({ medio, nota }); }));
  it('el medio junta el método cargado y lo que dice la nota, sin repetir', () => {
    expect(medioCobro({ metodo: 'transferencia', nota: NOTA })).toBe('Transferencia (BNA+ Asociación)');
    expect(medioCobro({ metodo: 'efectivo', nota: 'medio: Efectivo' })).toBe('Efectivo');
    expect(medioCobro({ nota: 'medio: BNA+' })).toBe('BNA+');
    expect(medioCobro({})).toBe('Sin indicar');
  });
  it('un concepto viejo o vacío se muestra como Otro', () => {
    expect(['alquiler', 'cuota', 'multa', undefined, 'raro'].map(tipo => conceptoCobro({ tipo }))).toEqual(['Alquiler', 'Cuota de financiación', 'Multas', 'Otro', 'Otro']);
  });
});

describe('cómo se ve', () => {
  it('el historial muestra concepto, medio y nota, y no cambia el dato', async () => {
    await armar([pago('p1', { nota: NOTA }), pago('p2', { metodo: '', nota: '' })]);
    const t = textoCobros();
    expect(t).toContain('Concepto: Alquiler · Medio: Transferencia (BNA+ Asociación)Nota: BNA+ transferencia 30/12 21:11');
    expect(t).toContain('Concepto: Alquiler · Medio: Sin indicar');
    expect(t).not.toContain('medio: BNA+');
    expect(enBase('p1').nota).toBe(NOTA); expect(S.payments.find(p => p.id === 'p1').nota).toBe(NOTA);
  });
  it('la nota y el medio se escapan', async () => {
    await armar([pago('p1', { nota: '<img src=x> · medio: <b id="malo">' })]);
    const d = pantalla();
    expect(d.querySelector('img[src=x], #malo')).toBe(null);
    depositarCobrosForm(); expect(el('modal').querySelector('img[src=x], #malo')).toBe(null);
    cuentaCorrienteView('ana'); expect(el('modal').querySelector('img[src=x], #malo')).toBe(null);
  });
  it('la cuenta corriente también, y el detalle que va al PDF del chofer sigue sin la nota', async () => {
    await armar([pago('p1', { nota: NOTA }), pago('p2', { tipo: 'seguro', metodo: 'efectivo', nota: 'dos meses' })]);
    cuentaCorrienteView('ana', true);
    expect(modal()).toContain('AA111AA · Medio: Transferencia (BNA+ Asociación) · Nota: BNA+ transferencia 30/12 21:11');
    expect(modal()).toContain('Medio: Efectivo · Nota: dos meses');
    expect(movimientosCuenta('ana').filter(m => m.pagoId).map(m => m.detalle).sort()).toEqual(['Efectivo', 'Transferencia · AA111AA']);
  });
});

describe('marcar varios como depositados', () => {
  const varios = () => [pago('p1', { monto: 1000, nota: NOTA }), pago('p2', { monto: 2500, metodo: 'efectivo' }), pago('p3', { tipo: 'cuota', monto: 60 }), pago('p4', { depositado: true }), pago('p5', { metodo: 'deposito' })];
  it('solo ofrece los que están sin depositar, con cantidad y total por moneda', async () => {
    await armar(varios());
    expect(textoCobros()).toContain('Marcar como depositados');
    depositarCobrosForm();
    expect(casillas()).toEqual(['p1', 'p2', 'p3']); expect(el('dc_n').textContent).toBe('Ninguno elegido');
    elegir('p1', 'p2'); expect(limpio(el('dc_n').textContent)).toMatch(/^2 cobros · \$ ?3\.500$/); expect(el('dc_todos').checked).toBe(false);
    elegirTodosDepositar(true); expect(limpio(el('dc_n').textContent)).toMatch(/^3 cobros · \$ ?3\.500 y US\$ ?60$/); expect(el('dc_todos').checked).toBe(true);
  });
  it('confirma antes de guardar y cambia solo esa marca, en los elegidos', async () => {
    await armar(varios());
    const antes = enBase('p1');
    depositarCobrosForm(); elegir('p1', 'p3'); confirmarDepositar();
    expect(modal()).toMatch(/¿Marcar 2 cobros como depositados\?Cantidad2 cobrosTotal\$ ?1\.000 y US\$ ?60/);
    expect(depositados()).toEqual(['p4']);
    await guardarDepositar();
    expect(depositados()).toEqual(['p1', 'p3', 'p4']);
    expect(enBase('p1')).toEqual({ ...antes, depositado: true });
    expect(avisos()).toContain('2 cobros marcados como depositados'); expect(el('modal').innerHTML).toBe('');
    // Queda igual que con el botón de cada cobro.
    await toggleDepositado('p2'); expect(enBase('p2').depositado).toBe(true);
  });
  it('sin elegir no sigue, y Volver conserva lo elegido', async () => {
    await armar(varios());
    depositarCobrosForm(); confirmarDepositar(); expect(avisos()).toContain('Tildá los cobros'); expect(el('dc_ok')).toBe(null);
    elegir('p2'); confirmarDepositar(); expect(modal()).toContain('¿Marcar 1 cobro como depositado?');
    volverDepositar(); expect([...document.querySelectorAll('.dc-sel:checked')].map(x => x.dataset.id)).toEqual(['p2']);
    expect(depositados()).toEqual(['p4']);
  });
  it('el filtro por medio empieza de nuevo: nunca queda elegido algo que no se ve', async () => {
    await armar(varios());
    depositarCobrosForm(); elegirTodosDepositar(true); filtrarDepositar('efectivo');
    expect(casillas()).toEqual(['p2']); expect(el('dc_n').textContent).toBe('Ninguno elegido');
    elegirTodosDepositar(true); confirmarDepositar(); await guardarDepositar();
    expect(depositados()).toEqual(['p2', 'p4']);
  });
  it('dos toques seguidos guardan una sola vez', async () => {
    await armar(varios());
    depositarCobrosForm(); elegir('p1'); confirmarDepositar();
    await Promise.all([guardarDepositar(), guardarDepositar()]);
    expect(base.pedidos().filter(x => x.tabla === 'payments' && x.op === 'update')).toHaveLength(1);
  });
  it('administrador: todos; supervisor: los de los últimos días; operador y solo lectura: ninguno', async () => {
    await armar([pago('p1'), pago('p2', { fecha: VIEJO })]);
    for (const [r, L] of [['admin', ['p1', 'p2']], ['supervisor', ['p1']], ['empleado', []], ['lectura', []]]) {
      rol(r); expect(ids(paraMarcar()), r).toEqual(L);
      expect(viewCobros().includes('depositarCobrosForm'), r).toBe(L.length > 0);
    }
    rol('supervisor'); depositarCobrosForm(); expect(modal()).toContain('1 cobro sin depositar no aparece acá');
    el('modal').innerHTML = ''; rol('empleado'); depositarCobrosForm(); expect(casillas()).toEqual([]);
  });
  it('si se pierde el permiso o empieza el modo consulta con la ventana abierta, no guarda', async () => {
    await armar([pago('p1')]);
    depositarCobrosForm(); elegir('p1'); confirmarDepositar();
    localStorage.setItem('flota-modoconsulta-hasta', '2099-01-01');
    expect(viewCobros()).not.toContain('depositarCobrosForm');
    await guardarDepositar();
    expect(depositados()).toEqual([]); expect(avisos()).toContain('1 cobro no se pudo marcar');
  });
  it('mes cerrado: el supervisor no los ve; el administrador sí, con el aviso', async () => {
    settings.mesesCerrados = [HOY.slice(0, 7)];
    await armar([pago('p1')]);
    rol('supervisor'); expect(paraMarcar()).toEqual([]);
    rol('admin'); depositarCobrosForm(); elegir('p1'); confirmarDepositar();
    expect(modal()).toContain('1 cobro es de un mes cerrado');
    await guardarDepositar(); expect(depositados()).toEqual(['p1']);
  });
  it('sin conexión queda en la cola y, al volver, no pisa lo que cambió otra persona', async () => {
    await armar([pago('p1'), pago('p2')]);
    conInternet(false);
    depositarCobrosForm(); elegirTodosDepositar(true); confirmarDepositar(); await guardarDepositar();
    expect(getQueue()).toHaveLength(2); expect(avisos()).toContain('Sin conexión'); expect(depositados()).toEqual([]);
    expect(S.payments.every(p => p.depositado)).toBe(true);
    const fila = (await base.cliente.from('payments').select().eq('id', 'p1').maybeSingle()).data;
    await base.cliente.from('payments').update({ data: { ...fila.data, nota: 'de otra persona' }, updated_at: '2030-01-01T00:00:00.000Z' }).eq('id', 'p1');
    conInternet(true); await flushQueue();
    expect(depositados()).toEqual(['p1', 'p2']); expect(enBase('p1').nota).toBe('de otra persona'); expect(getQueue()).toEqual([]);
  });
  it('si el servidor rechaza, lo dice y no los da por marcados', async () => {
    await armar([pago('p1')]);
    depositarCobrosForm(); elegir('p1'); confirmarDepositar(); base.fallar('payments', 'sin permiso');
    await guardarDepositar();
    expect(avisos()).toContain('1 cobro no se pudo marcar'); expect(S.payments[0].depositado).toBe(false);
  });
});

describe('notas que no coinciden con el concepto', () => {
  const dice = (tipo, nota, o) => notaContradice({ tipo, nota, ...o });
  it('avisa cuando la nota nombra otra cosa', () => {
    expect([dice('alquiler', 'Depósito'), dice('alquiler', 'pago de MULTA 1234'), dice('alquiler', 'fotomulta'), dice('alquiler', 'garantía'), dice('seguro', 'alquiler'), dice('cuota', 'deposito'), dice('multa', 'seguro de enero'), dice('alquiler', 'infracción CABA')])
      .toEqual(['depósito', 'multa', 'multa', 'depósito', 'alquiler', 'depósito', 'seguro', 'multa']);
  });
  it('no avisa si no es claro', () => {
    ['', undefined, 'planilla fila 42', '375000', NOTA, 'alquiler y multa', 'semana 3 + depósito', 'depósito bancario', 'deposito en efectivo', 'depósito en la cuenta', 'depositó Juan', 'medio: depósito', 'sin multas', 'falta el depósito', 'seguro que paga mañana', 'no estoy seguro', 'asegurado', 'multado']
      .forEach(nota => expect(dice('alquiler', nota), String(nota)).toBe(''));
    expect(dice('cargo', 'multa')).toBe(''); expect(dice('otro', 'depósito')).toBe(''); expect(dice(undefined, 'multa')).toBe('');
    expect(dice('alquiler', 'depósito', { grupoCobro: 'g' })).toBe(''); expect(dice('alquiler', 'depósito', { imputacionDeposito: { monto: 1 } })).toBe('');
  });
  const raros = () => [pago('p1', { nota: 'multa' }), pago('p2', { nota: 'planilla fila 42' })];
  it('lo muestra en la lista, solo en ese cobro', async () => {
    await armar(raros());
    expect(textoCobros().split('Para revisar: la nota dice "multa" y el concepto es Alquiler.')).toHaveLength(2);
  });
  it('sale en Para corregir como algo para confirmar, con el botón para editar, sin cambiar datos', async () => {
    await armar(raros());
    const antes = JSON.stringify(base.filas('payments'));
    const L = paraCorregir({ ...S, puede: { revisar: true, admin: true } }).filter(x => x.tipo === 'notas');
    expect(L).toHaveLength(1);
    expect(L[0]).toMatchObject({ id: 'p1', nivel: 'revisar', gravedad: 'baja', carId: 'a1', driverId: 'ana', titulo: 'AA111AA · Ana Prueba' });
    expect(L[0].detalle).toContain('el concepto es Alquiler y la nota dice "multa"');
    expect(paraCorregir({ ...S, puede: {} }).some(x => x.tipo === 'notas')).toBe(false);
    const html = viewParaCorregir();
    expect(html).toContain('Cobros con una nota que no coincide con el concepto'); expect(html).toContain("editarCobroForm('p1')");
    rol('empleado'); expect(viewParaCorregir()).not.toContain('editarCobroForm');
    expect(JSON.stringify(base.filas('payments'))).toBe(antes);
  });
});
