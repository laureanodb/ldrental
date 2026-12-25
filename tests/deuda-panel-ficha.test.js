// Bug 3 del PR #14: el Panel mostraba la deuda total del chofer y la ficha la deuda de alquiler del auto,
// sin decir cuál era cuál. Ahora las dos pantallas muestran la misma deuda de alquiler (deudaAlquilerAuto)
// y el Panel suma aparte, rotuladas, las otras deudas del chofer.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { money } from '../src/utils.js';
import { calc, deudaPorTipo, deudaAlquilerAuto, otrasDeudasChofer } from '../src/calc.js';
import { viewPanel, lineasDeuda } from '../src/views/panel.js';
import { carForm } from '../src/forms/car.js';

describe('deuda de LHD404 en el Panel y en la ficha', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 19, 12));
    S.profilesEnabled = false;
    S.gastos = []; S.mantenimientos = []; S.siniestros = []; S.depositos = [];
    S.drivers = [{ id: 'jav', nombre: 'Javier Ioppolo', tel: '' }];
    // Inicio jueves 09/04/2026 a $300.000: al 19/12/2026 vencieron 36 miércoles ($10.800.000). 11 pagos por $1.800.000.
    S.cars = [{ id: 'lhd', patente: 'LHD404', tipo: 'alquiler', choferId: 'jav', inicio: '2026-04-09', monto: 300000, historialChoferes: [{ id: 't1', choferId: 'jav', desde: '2026-04-09', hasta: null }] }];
    S.payments = [150000, 150000, 150000, 150000, 150000, 150000, 150000, 150000, 150000, 225000, 225000].map((monto, i) => ({ id: 'p' + i, carId: 'lhd', choferId: 'jav', fecha: '2026-0' + (5 + Math.floor(i / 4)) + '-1' + (i % 4), monto, tipo: 'alquiler', importado: true }));
    // Multa pendiente de $210.000 del chofer.
    S.multas = [{ id: 'm1', carId: 'lhd', choferId: 'jav', fecha: '2026-11-01', monto: 210000, estado: 'pendiente' }];
    tocarDatos();
    document.body.innerHTML = '<div id="modal"></div>';
  });
  afterEach(() => vi.useRealTimers());

  it('la deuda de alquiler es la misma en las dos pantallas ($9.000.000) y los $210.000 aparecen rotulados aparte', () => {
    const c = S.cars[0];
    expect(calc(c).debt).toBe(9000000);
    expect(deudaAlquilerAuto(c)).toBe(9000000);
    expect(deudaPorTipo('jav').ars).toBe(9210000);
    expect(otrasDeudasChofer('jav')).toMatchObject({ multas: 210000, total: 210000 });
    expect(lineasDeuda(deudaPorTipo('jav'), c)).toEqual(['Alquiler LHD404: ' + money(9000000), 'Otras deudas del chofer: Multas ' + money(210000)]);

    const panel = viewPanel();
    expect(panel).toContain('Alquiler LHD404: ' + money(9000000));
    expect(panel).toContain('Otras deudas del chofer: Multas ' + money(210000));
    // A la vista: el total del chofer y abajo cada parte con su nombre.
    const d = document.createElement('div'); d.innerHTML = panel;
    expect(d.querySelector('.hoy-l>b').textContent).toBe(money(9210000));
    expect(d.querySelector('.hoy-x').textContent).toContain('Alquiler ' + money(9000000) + ' · Multas ' + money(210000));
    expect(panel).toContain('+ ' + money(210000) + ' otras deudas del chofer');
    // La tabla de la flota muestra la deuda de alquiler del auto, no el total.
    expect(panel).toMatch(new RegExp('Deuda de alquiler</th>'));

    carForm('lhd');
    const ficha = document.getElementById('modal').innerHTML;
    expect(ficha).toContain('Deuda de alquiler');
    expect(ficha).toContain(money(9000000));
    expect(ficha).not.toContain(money(9210000));
  });

  it('cuando se salda la otra deuda vuelven a coincidir, sin rótulo extra', () => {
    S.multas = []; tocarDatos();
    expect(deudaPorTipo('jav').ars).toBe(deudaAlquilerAuto(S.cars[0]));
    const panel = viewPanel();
    expect(panel).toContain('Alquiler ' + money(9000000));
    expect(panel).not.toContain('otras deudas del chofer');
  });
});
