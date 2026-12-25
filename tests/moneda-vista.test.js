// Ver los montos en pesos (de entrada) o en dólares: cambia cuál va grande, nunca las cuentas.
import { describe, it, expect, beforeEach } from 'vitest';
import { monedaVista, elegirMonedaVista, selectorMonedaVista } from '../src/moneda-vista.js';
import { dosMonedasHtml, netoHtml } from '../src/rentabilidad-ui.js';
import { money, moneyUSD } from '../src/utils.js';

describe('moneda para ver las pantallas', () => {
  beforeEach(() => { localStorage.removeItem('ld-moneda-vista'); window.render = () => {}; });

  it('de entrada, pesos: el monto en pesos va primero y los dólares chicos al lado', () => {
    expect(monedaVista()).toBe('ARS');
    const h = dosMonedasHtml(2362, 3480000);
    expect(h.indexOf(money(3480000))).toBeLessThan(h.indexOf(moneyUSD(2362)));
    expect(h).toMatch(/<span class="small muted"[^>]*>US\$ 2\.362<\/span>/);
    expect(netoHtml({ neto: 3210000, enUSD: { neto: 2203 } })).toMatch(/<b[^>]*>\$ 3\.210\.000<\/b>/);
  });

  it('al elegir dólares, los dólares van primero; y se puede volver a pesos', () => {
    elegirMonedaVista('USD');
    expect(monedaVista()).toBe('USD');
    const h = dosMonedasHtml(2362, 3480000);
    expect(h.indexOf(moneyUSD(2362))).toBeLessThan(h.indexOf(money(3480000)));
    expect(netoHtml({ neto: 3210000, enUSD: { neto: 2203 } })).toMatch(/<b[^>]*>US\$ 2\.203<\/b>/);
    elegirMonedaVista('ARS');
    expect(monedaVista()).toBe('ARS');
  });

  it('sin dato en dólares se ven los pesos, elija lo que elija', () => {
    elegirMonedaVista('USD');
    expect(dosMonedasHtml(null, 150000)).toBe(money(150000));
  });

  it('el selector marca la moneda elegida', () => {
    expect(selectorMonedaVista()).toMatch(/class="on" aria-pressed="true"[^>]*elegirMonedaVista\('ARS'\)">\$<\/button>/);
  });
});
