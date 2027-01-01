// Depósitos en custodia: el mismo total en Inicio, Reportes, Patrimonio y Depósitos en custodia, con los movimientos
// huérfanos (de un chofer que ya no está, o sin chofer) aparte. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { COLS } from '../src/constants.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { depositosEnCustodia } from '../src/calc.js';
import { textoHuerfanos } from '../src/depositos-ui.js';
import { verDetalleTotal } from '../src/forms/detalle-total.js';
import { patrimonio, patrimonioView } from '../src/forms/patrimonio.js';
import { paraCorregir } from '../src/para-corregir.js';
import { viewDepositos } from '../src/views/depositos.js';
import { viewPanel } from '../src/views/panel.js';
import { reportesCompleto } from './helpers/reportes.js';

const mov = (id, driverId, monto, o) => ({ id, driverId, fecha: '2026-10-05', monto, tipo: 'garantia', ...o });
const HUERFANO = mov('h1', 'borrado', 50000, { nota: 'Depósito viejo' });
const NOTA = 'Además hay $ 50.000 de depósitos de un chofer que ya no está en la app (ver Para corregir).';
const limpio = s => s.replace(/\u00a0/g, ' ');
const texto = el => limpio(el.textContent);
const app = () => document.getElementById('app');
const poner = depositos => {
  COLS.forEach(k => { S[k] = []; });
  Object.assign(S, { depositos,
    cars: [{ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-10-01', monto: 1000, historialChoferes: [
      { id: 't0', choferId: 'borrado', desde: '2026-01-01', hasta: '2026-09-30', estado: 'cerrada', depositoAcordado: 50000 }, { id: 't1', choferId: 'ana', desde: '2026-10-01', hasta: null, estado: 'activa', depositoAcordado: 300000 }] }],
    drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Prueba', inactivo: true }, { id: 'caro', nombre: 'Caro Prueba' }] });
  tocarDatos();
};
const BASE = () => [mov('d1', 'ana', 300000, { carId: 'a1', asignacionId: 't1' }), mov('d2', 'beto', 120000), mov('d3', 'beto', -20000, { tipo: 'devolucion' })];
const rol = r => { S.profilesEnabled = true; S.profile = { id: 'u', rol: r, activo: true }; };
// El total que se lee en cada pantalla, con la nota de huérfanos ('' si no hay).
function leer() {
  const nota = id => { const el = document.getElementById(id); return el ? texto(el) : ''; }, out = {};
  app().innerHTML = viewPanel();
  out.inicio = [texto(app().querySelector('[data-numero="depositos"] .n')), nota('inicio_huerfanos')];
  app().innerHTML = reportesCompleto();
  out.reportes = [/Depósitos de garantía \(pasivo\)(\$ [\d.]+)/.exec(texto(app()))[1], nota('rep_huerfanos')];
  app().innerHTML = viewDepositos();
  out.depositos = [/En custodia(\$ [\d.]+)/.exec(texto(document.getElementById('dep_total')))[1], nota('dep_nota_huerfanos')];
  patrimonioView();
  out.patrimonio = [/Garantías de choferes para devolver.*?(?:−|saldo\.|\)\.)(\$ [\d.]+)/.exec(texto(document.getElementById('modal')))[1], nota('pt_huerfanos')];
  closeModal(true);
  return out;
}
const todas = (total, nota) => ({ inicio: [total, nota], reportes: [total, nota], depositos: [total, nota], patrimonio: [total, nota] });
// La lista que se abre: lo que suman sus filas y el total de abajo.
function detalle(que, id) {
  verDetalleTotal(que, id);
  const suma = [...document.querySelectorAll('#modal [data-mov]')].reduce((t, f) => { const [, menos, n] = /(-?)\$ ([\d.]+)$/.exec(texto(f)); return t + (menos ? -1 : 1) * +n.replace(/\./g, ''); }, 0);
  return { suma, total: texto(document.getElementById('detalle_total')), texto: texto(document.getElementById('modal')) };
}

let antes;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2027-01-01T15:00:00Z') });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
  localStorage.clear();
  S.user = { id: 'u', email: 'admin@ejemplo.com' }; S.pendientes = {}; rol('admin');
  antes = Object.fromEntries(['dolarManual', 'cajaChica', 'patrimonioCaja', 'patrimonioDeudas', 'patrimonioHistorial', 'permisosSecciones'].map(k => [k, settings[k]]));
  Object.assign(settings, { dolarManual: 0, cajaChica: [], patrimonioCaja: 0, patrimonioDeudas: 0, patrimonioHistorial: [], permisosSecciones: {} });
  Object.assign(ui, { tab: 'panel', masView: '', desdeMas: 0 });
  Object.assign(window, { closeModal, render: vi.fn() });
});
afterEach(() => { closeModal(true); vi.advanceTimersByTime(5000); Object.assign(settings, antes); S.user = null; S.profilesEnabled = false; S.profile = null; COLS.forEach(k => { S[k] = []; }); tocarDatos(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('un solo total en las cuatro pantallas', () => {
  it('sin huérfanos, el mismo número y ninguna nota', () => {
    poner(BASE()); expect(leer()).toEqual(todas('$ 400.000', ''));
    expect(app().innerHTML).not.toContain('dep_huerfanos');
  });
  it('un huérfano no suma y se avisa aparte con el mismo texto', () => {
    poner(BASE().concat(HUERFANO)); expect(leer()).toEqual(todas('$ 400.000', NOTA));
    expect(patrimonio().pasivo).toBe(400000);
  });
  it('da lo mismo si el huérfano está atado a un contrato: la tarjeta aclara que no suma', () => {
    poner(BASE().concat({ ...HUERFANO, carId: 'a1', asignacionId: 't0' })); expect(leer()).toEqual(todas('$ 400.000', NOTA));
    expect(texto(document.querySelector('[data-deposito="contrato|a1|t0"]'))).toContain('no está sumado en el total');
    expect(texto(document.querySelector('[data-deposito="contrato|a1|t1"]'))).not.toContain('no está sumado');
  });
  it('un chofer con saldo negativo cuenta como cero en todas', () => {
    poner(BASE().concat(mov('n1', 'caro', -70000, { tipo: 'devolucion' }), HUERFANO)); expect(leer()).toEqual(todas('$ 400.000', NOTA));
  });
  it('si solo hay huérfanos, el total es cero y la nota se ve igual', () => {
    poner([HUERFANO]); expect(leer()).toEqual(todas('$ 0', NOTA));
  });
});

describe('el detalle coincide con el total', () => {
  it.each([['panel', 'depositos'], ['deposito-custodia', 'total']])('%s: no lista huérfanos ni negativos, y los nombra arriba', (que, id) => {
    poner(BASE().concat(mov('n1', 'caro', -70000, { tipo: 'devolucion' }), { ...HUERFANO, carId: 'a1', asignacionId: 't0' }));
    const D = detalle(que, id);
    expect([D.suma, D.total]).toEqual([400000, 'Total$ 400.000']);
    expect(D.texto).not.toContain('Depósito viejo'); expect(D.texto).toContain(NOTA); expect(D.texto).toContain('cuentan como $ 0');
  });
  it('lo devuelto del total sí cuenta al que le salió de más', () => {
    poner(BASE().concat(mov('n1', 'caro', -70000, { tipo: 'devolucion' })));
    expect(detalle('deposito-devuelto', 'total')).toMatchObject({ suma: 90000, total: 'Total$ 90.000' });
  });
  it('los huérfanos tienen su propia lista', () => {
    poner(BASE().concat(HUERFANO)); app().innerHTML = viewDepositos();
    expect(document.getElementById('dep_huerfanos').innerHTML).toContain("verDetalleTotal('deposito-custodia','huerfanos')");
    const D = detalle('deposito-custodia', 'huerfanos');
    expect([D.suma, D.total]).toEqual([50000, 'Total$ 50.000']); expect(D.texto).toContain('Depósito viejo');
  });
});

describe('la nota', () => {
  const nota = (...L) => { poner(L); return limpio(textoHuerfanos(depositosEnCustodia().huerfanos)); };
  it('dice cuántos choferes son y si hay movimientos sin chofer', () => {
    expect(nota(HUERFANO, mov('h2', 'otro', 1000))).toBe('Además hay $ 51.000 de depósitos de 2 choferes que ya no están en la app (ver Para corregir).');
    expect(nota(mov('h3', '', 1000))).toBe('Además hay $ 1.000 de depósitos sin chofer (ver Para corregir).');
    expect(nota(HUERFANO, mov('h3', undefined, 1000))).toBe('Además hay $ 51.000 de depósitos de un chofer que ya no está en la app y sin chofer (ver Para corregir).');
  });
  it('si ya se devolvió todo no hay nota, y la semana adelantada no es depósito', () => {
    expect(nota(HUERFANO, mov('h2', 'borrado', -50000, { tipo: 'devolucion' }))).toBe('');
    expect(nota(mov('s1', 'borrado', 9000, { tipo: 'semana_adelantada' }))).toBe('');
  });
  it('lleva a Para corregir, donde está ese movimiento', () => {
    poner(BASE().concat(HUERFANO)); app().innerHTML = viewPanel();
    expect(document.querySelector('#inicio_huerfanos a').getAttribute('onclick')).toContain("goMas('paracorregir')");
    const L = paraCorregir({ cars: S.cars, drivers: S.drivers, payments: [], depositos: S.depositos, puede: { revisar: true, admin: true } });
    expect(L.some(x => x.id === 'h1' && x.detalle.includes('de un chofer que ya no existe'))).toBe(true);
  });
  it('al supervisor, que no ve los depósitos en Para corregir, no lo manda ahí', () => {
    rol('supervisor'); poner(BASE().concat(HUERFANO)); app().innerHTML = viewPanel();
    expect(texto(document.getElementById('inicio_huerfanos'))).toBe('Además hay $ 50.000 de depósitos de un chofer que ya no está en la app (lo revisa un administrador).');
    expect(document.querySelector('#inicio_huerfanos a')).toBeNull();
  });
  it('mirar las pantallas no cambia ningún dato', () => {
    poner(BASE().concat(HUERFANO)); const foto = JSON.stringify([S.cars, S.drivers, S.depositos]);
    leer(); detalle('panel', 'depositos');
    expect(JSON.stringify([S.cars, S.drivers, S.depositos])).toBe(foto);
  });
});
