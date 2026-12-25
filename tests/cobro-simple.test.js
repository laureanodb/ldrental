// Registrar cobro simple: a la vista lo de todos los días y el resto en "Más opciones", plegado pero siempre en el
// formulario. Guardar da el mismo cobro que antes, esté abierto o cerrado. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { calc } from '../src/calc.js';
import { aplicarLecturaComprobante, avisoMontoCobro, cobrarComprobantePortal, onPayCar, onPayPesos, onPayTipo, payForm, payFormACuenta, payFormSeguro, savePay } from '../src/forms/payment.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-22';
let base;
const el = id => document.getElementById(id);
const poner = (id, v) => { el(id).value = v; };
const mas = () => el('p_mas');
// happy-dom no respeta el "selected" de la tercera opción: se elige el auto como lo haría el usuario.
const abrirFinanciado = () => { payForm('f1'); poner('p_car', 'f1'); onPayCar(); };
const cobros =() => base.filas('payments');
const CAMPOS = ['p_compIn', 'p_ia', 'p_pesosBox', 'p_enUsd', 'p_enArs', 'p_pesos', 'p_cot', 'p_tipo', 'p_metodo', 'p_parcial', 'p_acuenta', 'p_generaradelanto', 'p_km', 'p_nota'];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  settings.mesesCerrados = [];
  window.render = () => {}; window.driverForm = () => {}; window.carForm = () => {};
  const d = {
    cars: [
      { id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-12-01', monto: 100000, km: 5000 },
      { id: 'a2', patente: 'BB222BB', tipo: 'alquiler', choferId: 'beto', inicio: '2026-12-01', monto: 80000 },
      { id: 'f1', patente: 'CC333CC', tipo: 'financiado', choferId: 'caro', inicio: '2026-12-01', monto: 100 },
    ],
    drivers: [
      { id: 'ana', nombre: 'Ana Prueba', comprobantesPortal: [{ id: '2026/x.jpg', carId: 'a1', type: 'image/jpeg', size: 1, fecha: HOY }] },
      { id: 'beto', nombre: 'Beto Ensayo' }, { id: 'caro', nombre: 'Caro Muestra' },
    ],
    payments: [], depositos: [], multas: [],
  };
  Object.assign(S, d, { gastos: [], siniestros: [], mantenimientos: [], inspecciones: [], recordatorios: [] });
  tocarDatos();
  base = usarBaseFalsa(d);
});
afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; });

describe('qué queda a la vista', () => {
  it('auto, monto, fecha, avisos y botones afuera; todo lo demás en "Más opciones", cerrado', () => {
    payForm('a1');
    expect(mas().tagName).toBe('DETAILS');
    expect(mas().open).toBe(false);
    expect(mas().querySelector('summary').textContent).toContain('Más opciones');
    for (const id of ['p_car', 'p_info', 'p_monto', 'p_fecha', 'p_anterior', 'p_montoAviso', 'p_duplicado']) {
      expect(el(id), id).toBeTruthy(); expect(mas().contains(el(id)), id).toBe(false);
    }
    const botones = [...document.querySelectorAll('.botones-pie button')];
    expect(botones.map(b => b.textContent)).toEqual(['Guardar cobro', 'Guardar y cargar otro', 'Cancelar']);
    botones.forEach(b => expect(mas().contains(b)).toBe(false));
    for (const id of CAMPOS) { expect(document.querySelectorAll('#' + id), id).toHaveLength(1); expect(mas().contains(el(id)), id).toBe(true); }
    expect(mas().innerHTML).toContain('cobroRepartidoForm(');
  });
  it('desde un comprobante del portal, el aviso del adjunto queda a la vista', () => {
    cobrarComprobantePortal('ana', '2026/x.jpg');
    expect(document.querySelectorAll('#p_ia')).toHaveLength(1);
    expect(mas().contains(el('p_ia'))).toBe(false);
    expect(el('p_ia').parentElement.textContent).toContain('Se adjunta el comprobante que subió Ana Prueba');
    expect(el('p_compIn')).toBe(null);
    expect(mas().open).toBe(false);
  });
  it('el aviso de monto dice dónde está lo que hay que marcar', () => {
    payForm('a1'); poner('p_monto', '30000'); avisoMontoCobro();
    expect(el('p_montoAviso').style.display).toBe('');
    expect(el('p_montoAviso').textContent).toContain('en "Más opciones" marcá "pago parcial"');
  });
});

describe('lo que se ve no cambia lo que se guarda', () => {
  const visto = () => el('p_monto').nextElementSibling.textContent.replace(/\u00a0/g, ' ');
  it('el monto se ve con signo y puntos, y el campo sigue con el número pelado', async () => {
    payForm('a1');
    for (const [v, t] of [['300000', '$ 300.000'], ['1500000', '$ 1.500.000'], ['1250.5', '$ 1.250,5'], ['950', '$ 950']]) { poner('p_monto', v); expect([el('p_monto').value, visto()]).toEqual([v, t]); }
    for (const v of ['', 'abc', '300.000,50']) { poner('p_monto', v); expect([el('p_monto').value, visto()]).toEqual([v, '']); } // se ve lo escrito, tal cual
    poner('p_monto', '100000'); expect(visto()).toBe('$ 100.000');
    await savePay({});
    expect(cobros()[0].monto).toBe(100000);
  });
  it('la cuota se ve en dólares y, si se cambia el tipo, en pesos', () => {
    abrirFinanciado(); poner('p_monto', '250'); expect(visto()).toBe('US$ 250');
    poner('p_tipo', 'seguro'); onPayTipo(); expect(visto()).toBe('$ 250');
  });
  it('el auto elegido se ve con su patente, y cambia con el select', () => {
    payForm('a1'); poner('p_car', 'a2'); onPayCar();
    expect([el('p_car').value, el('p_carVer').querySelector('.plate').textContent, el('p_carVer').querySelector('.nombre').textContent]).toEqual(['a2', 'BB222BB', 'Beto Ensayo']);
  });
  it('debajo del auto: cómo viene y cuánto paga por semana', () => {
    payForm('a1'); expect(el('p_info').querySelector('.badge').textContent).toContain('Debe'); expect(el('p_info').textContent.replace(/\u00a0/g, ' ')).toContain('Alquiler semanal $ 100.000');
  });
});

describe('mismos valores por defecto y eventos', () => {
  it('alquiler', () => {
    payForm('a1');
    expect(['p_tipo', 'p_metodo', 'p_km', 'p_nota', 'p_fecha'].map(id => el(id).value)).toEqual(['alquiler', el('p_metodo').options[0].value, '', '', HOY]);
    expect(['p_parcial', 'p_acuenta', 'p_generaradelanto'].map(id => el(id).checked)).toEqual([false, false, false]);
    expect(el('p_km').getAttribute('placeholder')).toBe('5000');
    expect(el('p_pesosBox').style.display).toBe('none');
    const eventos = { p_compIn: 'leerComprobanteCobro()', p_tipo: 'onPayTipo()', p_parcial: 'avisoMontoCobro()', p_acuenta: 'avisoMontoCobro()', p_nota: 'avisoDuplicadoCobro()', p_pesos: 'onPayPesos()', p_cot: 'onPayPesos()' };
    for (const [id, f] of Object.entries(eventos)) expect(el(id).getAttribute('onchange') || el(id).getAttribute('oninput'), id).toBe(f);
  });
  it('financiado: cuota, con la moneda disponible', () => {
    abrirFinanciado();
    expect(el('p_tipo').value).toBe('cuota');
    expect(el('p_pesosBox').style.display).toBe('');
  });
  it('"A cuenta" y pago de seguro completan los campos plegados', () => {
    payFormACuenta('a1');
    expect(el('p_acuenta').checked).toBe(true);
    payFormSeguro('a1');
    expect(el('p_tipo').value).toBe('seguro');
    expect(el('p_lblmonto').textContent).toContain('seguro');
  });
});

describe('guardar da el mismo cobro que antes', () => {
  const plegar = abierto => { if (mas()) mas().open = abierto; };
  describe.each([['cerrado', false], ['abierto', true]])('"Más opciones" %s', (_, abierto) => {
    it('sin tocar nada de lo plegado', async () => {
      payForm('a1'); plegar(abierto);
      const metodo = el('p_metodo').value;
      poner('p_monto', '100000');
      await savePay({});
      expect(cobros()).toHaveLength(1);
      expect(cobros()[0]).toMatchObject({ carId: 'a1', choferId: 'ana', fecha: HOY, monto: 100000, tipo: 'alquiler', metodo, parcial: false, aCuenta: false, nota: '', depositado: false });
      expect(cobros()[0].montoDistinto).toBeUndefined();
      expect(base.filas('depositos')).toEqual([]);
    });
    it('con método, pago parcial, nota y km', async () => {
      payForm('a1'); poner('p_monto', '40000'); poner('p_metodo', 'efectivo'); poner('p_nota', 'mitad'); poner('p_km', '5600'); el('p_parcial').checked = true;
      plegar(abierto);
      await savePay({});
      expect(cobros()[0]).toMatchObject({ monto: 40000, metodo: 'efectivo', nota: 'mitad', parcial: true, aCuenta: false, montoDistinto: true });
      expect(+S.cars.find(c => c.id === 'a1').km).toBe(5600);
    });
    it('la semana adelantada: lo que sobra de la deuda va aparte', async () => {
      const debe = calc(S.cars[0]).debt;
      expect(debe).toBeGreaterThan(0);
      payForm('a1'); poner('p_monto', String(debe + 50000)); el('p_generaradelanto').checked = true; el('p_acuenta').checked = true;
      plegar(abierto);
      await savePay({});
      expect(cobros()[0]).toMatchObject({ monto: debe, aCuenta: true });
      expect(base.filas('depositos')).toEqual([expect.objectContaining({ driverId: 'ana', tipo: 'semana_adelantada', monto: 50000, fecha: HOY })]);
    });
    it('cuota pagada en pesos', async () => {
      abrirFinanciado(); poner('p_pesos', '150000'); poner('p_cot', '1500'); onPayPesos(); plegar(abierto);
      expect(el('p_monto').value).toBe('100');
      await savePay({});
      expect(cobros()[0]).toMatchObject({ tipo: 'cuota', monto: 100, pesos: 150000, cotizacion: 1500 });
    });
  });
  it('"Guardar y cargar otro": la fecha y el método repetidos se aplican con todo plegado', async () => {
    payForm('a1'); poner('p_monto', '100000'); poner('p_fecha', '2026-12-21'); poner('p_metodo', 'efectivo');
    await savePay({}, true);
    if (mas()) expect(mas().open).toBe(false);
    expect([el('p_car').value, el('p_fecha').value, el('p_metodo').value]).toEqual(['a2', '2026-12-21', 'efectivo']);
    poner('p_monto', '80000');
    await savePay({});
    expect(cobros().find(p => p.carId === 'a2')).toMatchObject({ tipo: 'alquiler', fecha: '2026-12-21', metodo: 'efectivo', monto: 80000 });
  });
  it('la lectura con IA completa los campos aunque estén plegados', async () => {
    payForm('a1');
    aplicarLecturaComprobante({ esComprobante: true, monto: 100000, moneda: 'ARS', fecha: '2026-12-20', metodo: 'mercadopago', pagador: 'Ana Prueba', referencia: '555666777' });
    if (mas()) expect(mas().open).toBe(false);
    expect(['p_monto', 'p_fecha', 'p_metodo', 'p_nota'].map(id => el(id).value)).toEqual(['100000', '2026-12-20', 'mercadopago', 'Op. 555666777 · de Ana Prueba']);
    await savePay({});
    expect(cobros()[0]).toMatchObject({ monto: 100000, fecha: '2026-12-20', metodo: 'mercadopago', comprobanteRef: '555666777', nota: 'Op. 555666777 · de Ana Prueba' });
  });
  it('cambiar el tipo a depósito sin abrir nada: va a depósitos', async () => {
    payForm('a1'); poner('p_tipo', 'deposito'); onPayTipo(); poner('p_monto', '60000');
    await savePay({});
    expect(cobros()).toEqual([]);
    expect(base.filas('depositos')).toEqual([expect.objectContaining({ driverId: 'ana', tipo: 'garantia', monto: 60000 })]);
  });
});
