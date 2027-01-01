// Patrimonio: cuándo el total está "Incompleto", qué falta y dónde se carga, y cuándo un mes no se compara con el anterior.
// Datos inventados.
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { COLS } from '../src/constants.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { patrimonio, patrimonioView, porQueNoSeCompara } from '../src/forms/patrimonio.js';

const HOY = new Date('2027-01-01T15:00:00Z'), MES = '2027-01';
const limpio = s => s.replace(/\u00a0/g, ' ');
const libre = (id, o) => ({ id, patente: 'AA00' + id, tipo: 'disponible', ...o });
const financiado = (id, o) => ({ id, patente: 'FF00' + id, tipo: 'financiado', choferId: 'ana', inicio: '2026-12-01', monto: 50, cuotas: 100, total: 5000, ...o });
const varios = (n, fn, letra) => Array.from({ length: n }, (_, i) => fn(letra + i));
const MANUAL = { cobrado: 2000, falta: 3000, moneda: 'USD', fecha: '2026-12-10', choferId: 'ana' };
const poner = (...cars) => { COLS.forEach(k => { S[k] = []; }); Object.assign(S, { cars, drivers: [{ id: 'ana', nombre: 'Ana Prueba' }] }); tocarDatos(); };
const modal = () => document.getElementById('modal');
const texto = () => limpio(modal().textContent);
const falta = () => document.getElementById('pt_falta');
const filaMes = m => limpio(document.querySelector('[data-mes="' + m + '"]').textContent);
const foto = () => settings.patrimonioHistorial.find(x => x.mes === MES);
const CLAVES = ['dolarManual', 'tipoDolar', 'cajaChica', 'patrimonioCaja', 'patrimonioDeudas', 'patrimonioHistorial'];
let antes;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: HOY });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="toast"></div>';
  localStorage.clear(); sessionStorage.clear();
  S.profilesEnabled = true; S.user = null; S.profile = { id: 'x', rol: 'admin', activo: true };
  antes = Object.fromEntries(CLAVES.map(k => [k, settings[k]]));
  Object.assign(settings, { dolarManual: 1000, cajaChica: [], patrimonioCaja: 0, patrimonioDeudas: 0, patrimonioHistorial: [] });
});
afterEach(() => { closeModal(true); vi.advanceTimersByTime(5000); Object.assign(settings, antes); S.profilesEnabled = false; S.profile = null; poner(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('el total', () => {
  it('tiene su propio alto de renglón y puede cortar un número largo', () => {
    settings.patrimonioDeudas = 123456789012345; poner(); patrimonioView();
    expect(limpio(modal().querySelector('.pt-total').textContent)).toBe('-$ 123.456.789.012.345');
    const regla = /\.pt-total\{([^}]*)\}/.exec(readFileSync('src/styles.css', 'utf8'))[1];
    expect(regla).toMatch(/line-height:1\.\d/); expect(regla).toContain('overflow-wrap:anywhere');
  });
  it('en cero no lleva el signo menos; con monto sí', () => {
    poner(); patrimonioView();
    expect(texto()).toMatch(/Otras deudas \(créditos, prendas, proveedores\)La anotás vos abajo\.\$ 0/); expect(texto()).not.toContain('−$ 0');
    settings.patrimonioDeudas = 500; patrimonioView(); expect(texto()).toContain('−$ 500');
  });
});

describe('incompleto', () => {
  it('dice qué falta, cuántos son y dónde se carga', () => {
    poner(libre('ok', { valorMercado: 1000000 }), ...varios(12, libre, 'v'), ...varios(10, financiado, 'f')); patrimonioView();
    expect(patrimonio()).toMatchObject({ incompleto: true, sinValor: 12, total: 1000000, fin: { sinDato: 10 } });
    expect(modal().querySelector('.badge.b-warn').textContent).toBe('Incompleto');
    const t = limpio(falta().textContent);
    expect(t).toContain('Faltan 12 autos sin valor ni costo'); expect(t).toContain('10 financiados sin saldo');
    const H = falta().innerHTML;
    expect(H).toContain('valoresMercadoView()'); expect(H).toContain("carForm('v0')"); expect(H).toContain("carForm('f9');setTabAuto('contrato')");
    expect(falta().querySelectorAll('#pt_falta_valor .plate')).toHaveLength(12); expect(falta().querySelectorAll('#pt_falta_saldo .plate')).toHaveLength(10);
  });
  it('en singular', () => {
    poner(libre('v'), financiado('f')); patrimonioView();
    expect(texto()).toContain('Falta 1 auto sin valor ni costo'); expect(texto()).toContain('1 financiado sin saldo');
  });
  it('con todos los datos no aparece, y un vendido no cuenta', () => {
    poner(libre('a', { valorMercado: 10 }), libre('b', { costoCompra: 20, costoCompraMoneda: 'ARS' }), financiado('f', { kuotta: MANUAL }), libre('z', { vendido: true })); patrimonioView();
    expect(patrimonio().incompleto).toBe(false); expect(falta()).toBeNull(); expect(texto()).not.toContain('Incompleto'); expect(foto()).toMatchObject({ sinValor: 0 }); expect(foto()).not.toHaveProperty('faltan');
  });
  it('los dólares sin cotización también cuentan, en su moneda', () => {
    Object.assign(settings, { dolarManual: 0, tipoDolar: 'inexistente' });
    poner(libre('u', { costoCompra: 9000, costoCompraMoneda: 'USD' }), financiado('f', { kuotta: MANUAL })); patrimonioView();
    expect(patrimonio()).toMatchObject({ incompleto: true, sinDolar: 1, finSinCotizar: true });
    expect(limpio(falta().textContent)).toContain('Falta la cotización del dólar: no se suma el costo de 1 auto ni US$ 3.000 de financiaciones');
  });
  it('en modo consulta dice qué falta, sin el botón de cargar, y no guarda nada', () => {
    S.profile.rol = 'lectura'; poner(libre('v')); patrimonioView();
    expect(texto()).toContain('Falta 1 auto sin valor ni costo'); expect(falta().innerHTML).not.toContain('valoresMercadoView'); expect(settings.patrimonioHistorial).toEqual([]);
  });
});

describe('mes a mes', () => {
  const VIEJA = { mes: '2026-12', total: 9310000, activo: 9310000, pasivo: 0 };
  const nueva = o => ({ mes: '2026-12', total: 9310000, activo: 9310000, pasivo: 0, kuotta: 0, sinValor: 0, ...o });
  it('contra una foto vieja no muestra la caída, explica por qué y no la modifica', () => {
    settings.patrimonioHistorial = [{ ...VIEJA }]; poner(libre('v'), financiado('f')); patrimonioView();
    expect(filaMes(MES)).toBe('enero de 2027$ 0 no comparable'); expect(texto()).not.toContain('−$ 9.310.000');
    expect(texto()).toContain('Incompleto. Sin valor ni costo: 1 auto. Sin el saldo de 1 auto financiado. No comparable: a este mes le faltan datos y la foto de diciembre de 2026 no guardó si faltaba algo.');
    expect(settings.patrimonioHistorial[0]).toEqual(VIEJA); expect(foto()).toMatchObject({ sinValor: 1, sinDato: 1, faltan: ['f', 'v'] });
  });
  it('entre dos meses completos muestra la variación de siempre', () => {
    settings.patrimonioHistorial = [nueva()]; poner(libre('a', { valorMercado: 9000000 })); patrimonioView();
    expect(filaMes(MES)).toBe('enero de 2027$ 9.000.000 −$ 310.000'); expect(texto()).not.toContain('omparable');
  });
  it('si en los dos faltan los mismos autos, se compara', () => {
    settings.patrimonioHistorial = [nueva({ total: 400, sinValor: 1, faltan: ['v'] })]; poner(libre('v'), libre('a', { valorMercado: 500 })); patrimonioView();
    expect(filaMes(MES)).toBe('enero de 2027$ 500 +$ 100');
  });
  it('en modo consulta, con la foto de este mes guardada por la versión anterior, tampoco alarma', () => {
    const H = [VIEJA, { mes: MES, total: 295143, activo: 295143, pasivo: 0, kuotta: 0 }]; settings.patrimonioHistorial = structuredClone(H);
    S.profile.rol = 'lectura'; poner(libre('v')); patrimonioView();
    expect(filaMes(MES)).toBe('enero de 2027$ 295.143 no comparable'); expect(settings.patrimonioHistorial).toEqual(H);
  });
  it.each([
    ['incompleto contra completo', { sinValor: 2 }, {}, 'a este mes le faltan datos y diciembre de 2026 estaba completo'],
    ['completo contra incompleto', {}, { sinValor: 2 }, 'a diciembre de 2026 le faltaban datos'],
    ['la misma cantidad, pero otros autos', { sinValor: 1, faltan: ['a'] }, { sinValor: 1, faltan: ['b'] }, 'no faltan los mismos datos que en diciembre de 2026'],
    ['completo contra una vieja', {}, { sinValor: undefined }, 'la foto de diciembre de 2026 no guardó si faltaba algo'],
    ['dos viejas, una con financiados sin saldo', { sinValor: undefined, sinDato: 10 }, { sinValor: undefined }, 'a este mes le faltan datos'],
    ['la primera con saldos de Kuotta', { kuotta: 5 }, { kuotta: undefined }, 'cambió lo que se cuenta'],
    ['dos viejas sin diferencias conocidas', { sinValor: undefined }, { sinValor: undefined }, ''],
  ])('%s', (_, x, ant, motivo) => { expect(porQueNoSeCompara(nueva({ mes: MES, ...x }), nueva(ant))).toBe(motivo); });
});
