// "Otros costos de la compra": renglones con nombre libre (GNC, gestoría…) en pesos o dólares que suman a lo invertido. Datos inventados.
import { describe, it, expect, beforeEach } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { carForm, editarFichaAuto, saveCar } from '../src/forms/car.js';
import { agregarCostoExtra, leerMonto, quitarCostoExtra } from '../src/forms/costos-extra.js';
import { compraDe } from '../supabase/functions/_shared/dolar.js';

const cot = () => ({ valor: 1000 }); // US$ 1 = $ 1.000 el día de la compra
const auto = o => ({ id: 'c1', patente: 'AE123BC', marca: 'Fiat', modelo: 'Cronos', tipo: 'disponible', costoCompra: 10000000, costoCompraMoneda: 'ARS', fechaCompra: '2026-01-10', ...o });

describe('leerMonto', () => {
  it('entiende como se escribe la plata acá', () => {
    expect(leerMonto('1.500.000')).toBe(1500000);
    expect(leerMonto('1500000')).toBe(1500000);
    expect(leerMonto('1.500,50')).toBe(1500.5);
    expect(leerMonto('$ 850')).toBe(850);
    expect(leerMonto('')).toBe(0);
    expect(leerMonto('abc')).toBeNaN();
  });
});

describe('suman a lo que costó el auto', () => {
  it('cada uno en su moneda, con el dólar de la fecha de compra', () => {
    const K = compraDe(auto({ costosExtra: [{ id: 'x1', nombre: 'GNC', monto: 900000, moneda: 'ARS' }, { id: 'x2', nombre: 'Gestoría', monto: 150, moneda: 'USD' }] }), cot);
    expect(K.extras).toEqual([
      { id: 'x1', nombre: 'GNC', moneda: 'ARS', ars: 900000, usd: 900 },
      { id: 'x2', nombre: 'Gestoría', moneda: 'USD', usd: 150, ars: 150000 },
    ]);
  });
  it('sin moneda se toma en pesos; sin nombre dice "Otro costo"; en cero no cuenta', () => {
    const K = compraDe(auto({ costosExtra: [{ monto: 5000 }, { nombre: 'Nada', monto: 0 }] }), cot);
    expect(K.extras).toEqual([{ id: '', nombre: 'Otro costo', moneda: 'ARS', ars: 5000, usd: 5 }]);
  });
  it('un auto sin estos renglones queda igual que antes', () => {
    expect(compraDe(auto(), cot).extras).toEqual([]);
  });
});

describe('en la ficha del auto', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
    document.querySelectorAll('.toast').forEach(t => t.remove());
    S.profilesEnabled = false; S.profile = null;
    Object.assign(S, { payments: [], depositos: [], gastos: [], mantenimientos: [], multas: [], siniestros: [], inspecciones: [], drivers: [], recordatorios: [] });
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  });
  // happy-dom a veces no respeta el `selected` del estado en el primer formulario: se fija a mano.
  const abrir = c => { S.cars = [c]; tocarDatos(); carForm(c.id); editarFichaAuto(); document.getElementById('c_tipo').value = c.tipo; return document.querySelector('#modal .stickysave .btn'); };
  const filas = () => [...document.querySelectorAll('#costosExtraBox .costo-extra')];
  const llenar = (f, nombre, monto, moneda) => { f.querySelector('.ce-n').value = nombre; f.querySelector('.ce-m').value = monto; f.querySelector('.ce-mon').value = moneda; };

  it('se agregan renglones con el nombre que quieras y se guardan', async () => {
    const btn = abrir(auto());
    expect(filas()).toHaveLength(0);
    agregarCostoExtra(); agregarCostoExtra(); agregarCostoExtra();
    llenar(filas()[0], 'GNC', '900.000', 'ARS');
    llenar(filas()[1], 'Transferencia del VTV', '150', 'USD');
    quitarCostoExtra(filas()[2].querySelector('.ce-quitar'));
    await saveCar(btn, 'c1');
    const L = S.cars[0].costosExtra;
    expect(L.map(({ nombre, monto, moneda }) => ({ nombre, monto, moneda }))).toEqual([
      { nombre: 'GNC', monto: 900000, moneda: 'ARS' }, { nombre: 'Transferencia del VTV', monto: 150, moneda: 'USD' },
    ]);
    expect(L.every(x => x.id)).toBe(true);
  });
  it('se pueden cambiar de nombre y quitar', async () => {
    const btn = abrir(auto({ costosExtra: [{ id: 'x1', nombre: 'GNC', monto: 900000, moneda: 'ARS' }, { id: 'x2', nombre: 'Flete', monto: 50000, moneda: 'ARS' }] }));
    expect(filas()).toHaveLength(2);
    filas()[0].querySelector('.ce-n').value = 'Equipo de GNC 5ta';
    quitarCostoExtra(filas()[1].querySelector('.ce-quitar'));
    await saveCar(btn, 'c1');
    expect(S.cars[0].costosExtra).toEqual([{ id: 'x1', nombre: 'Equipo de GNC 5ta', monto: 900000, moneda: 'ARS' }]);
  });
  it('un renglón con nombre y sin monto no deja guardar y avisa', async () => {
    const btn = abrir(auto());
    agregarCostoExtra(); llenar(filas()[0], 'GNC', '', 'ARS');
    await saveCar(btn, 'c1');
    expect(document.querySelector('.toast').textContent).toContain('Poné el monto de "GNC"');
    expect(S.cars[0].costosExtra).toBeUndefined();
  });
  it('un auto que nunca los tuvo no gana el campo al guardar', async () => {
    const btn = abrir(auto());
    await saveCar(btn, 'c1');
    expect('costosExtra' in S.cars[0]).toBe(false);
  });
});
