// Ítem 10: arreglos chicos de Inicio, Reportes, Agenda semanal, Tareas y Ajustes. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { S, ui, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { viewPanel } from '../src/views/panel.js';
import { pluralTipo } from '../src/views/panel.js';
import { rangoSemanaFlujo, montoCorto } from '../src/views/reportes.js';
import { vencimientosDeSemana, agendaSemanalView, eventosDeSemana, lunesDe } from '../src/forms/agenda-semanal.js';
import { recordatoriosView, nombreUsuario } from '../src/forms/recordatorio.js';
import { horaDelResumen } from '../src/push.js';

const HOY = '2027-01-01';
const COLS = ['cars', 'drivers', 'payments', 'gastos', 'depositos', 'multas', 'recordatorios', 'inspecciones', 'mantenimientos'];
function cargar(datos) {
  usarBaseFalsa(datos);
  COLS.forEach(k => { S[k] = []; });
  Object.entries(datos).forEach(([k, L]) => { S[k] = structuredClone(L); }); tocarDatos();
}
const app = () => document.getElementById('app');
const modal = () => document.getElementById('modal');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(new Date(2027, 0, 1, 12));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'yo@ejemplo.com' }; S.pendientes = { gastos: [], mantenimientos: [] };
  Object.assign(settings, { featuresMostradas: [], featuresOcultas: [] });
  Object.assign(ui, { tab: 'panel', masView: '' });
  window.render = () => {};
});
afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; localStorage.clear(); });

describe('Inicio: autos parados y plurales', () => {
  const flota = n => Array.from({ length: n }, (_, i) => ({ id: 'c' + i, patente: 'AA11' + i + 'AA', tipo: i < 2 ? 'disponible' : 'alquiler', choferId: i < 2 ? '' : 'd1', inicio: '2026-12-01', monto: 100000 }));
  it('la etiqueta dice cuántos autos están parados', () => {
    cargar({ cars: flota(3), drivers: [{ id: 'd1', nombre: 'Ana' }] });
    app().innerHTML = viewPanel();
    expect(app().textContent).toContain('2 autos parados');
    expect(app().innerHTML).not.toMatch(/>Parados</);
    cargar({ cars: flota(3).map((c, i) => i === 1 ? { ...c, tipo: 'alquiler', choferId: 'd1' } : c), drivers: [{ id: 'd1', nombre: 'Ana' }] });
    app().innerHTML = viewPanel();
    expect(app().textContent).toContain('1 auto parado');
  });
  it('plurales de los estados', () => {
    expect(pluralTipo('alquiler', 11)).toBe('alquilados');
    expect(pluralTipo('alquiler', 1)).toBe('alquilado');
    expect(pluralTipo('financiado', 10)).toBe('financiados');
    expect(pluralTipo('disponible', 2)).toBe('disponibles');
    expect(pluralTipo('taller', 3)).toBe('en taller');
  });
});

describe('Reportes: gráficos con montos y fechas', () => {
  it('cada semana tiene su rango de fechas desde hoy', () => {
    expect(rangoSemanaFlujo(0)).toEqual({ desde: '01/01', hasta: '07/01' });
    expect(rangoSemanaFlujo(1)).toEqual({ desde: '08/01', hasta: '14/01' });
  });
  it('montos cortos', () => {
    expect(montoCorto(350000)).toBe('$ 350 mil');
    expect(montoCorto(1200000)).toBe('$ 1,2 M');
    expect(montoCorto(-500)).toBe('−$ 500');
    expect(montoCorto(2000, true)).toBe('US$ 2 mil');
  });
});

describe('Agenda semanal: vencimientos', () => {
  const lunes = () => lunesDe(HOY);
  it('un seguro vencido hace 34 días aparece arriba como atrasado', () => {
    cargar({ cars: [{ id: 'c1', patente: 'AA111AA', tipo: 'disponible', seguro: '2026-11-28' }], drivers: [] });
    agendaSemanalView();
    const caja = document.querySelector('#agsem_vencidos');
    expect(caja).not.toBeNull();
    expect(caja.textContent).toContain('1 vencimiento atrasado');
    expect(caja.textContent).toContain('AA111AA');
    expect(caja.textContent).toContain('venció el 28/11/2026 (hace 34 días)');
  });
  it('un vencimiento de esta semana sale en su día, y uno posterior no', () => {
    cargar({ cars: [{ id: 'c1', patente: 'AA111AA', tipo: 'disponible', vtv: '2027-01-02' }, { id: 'c2', patente: 'BB222BB', tipo: 'disponible', vtv: '2027-02-20' }], drivers: [] });
    const V = vencimientosDeSemana(lunes());
    expect(V.map(e => [e.patente, e.fecha])).toEqual([['AA111AA', '2027-01-02']]);
    expect(eventosDeSemana(lunes()).some(e => e.tipo === 'vencimiento')).toBe(true);
  });
  it('en otra semana no se muestran los atrasados de hoy', () => {
    cargar({ cars: [{ id: 'c1', patente: 'AA111AA', tipo: 'disponible', seguro: '2026-11-28' }], drivers: [] });
    agendaSemanalView('2027-01-12');
    expect(document.querySelector('#agsem_vencidos')).toBeNull();
  });
});

describe('Tareas', () => {
  it('"Todo el equipo" vacío no dice "No tenés"', async () => {
    cargar({ recordatorios: [] });
    await recordatoriosView(null, 'todas');
    expect(modal().textContent).toContain('El equipo no tiene tareas pendientes.');
    await recordatoriosView(null, 'mias');
    expect(modal().textContent).toContain('No tenés tareas pendientes.');
  });
  it('usa el nombre cuando hay una ficha con ese email', () => {
    cargar({ drivers: [{ id: 'd1', nombre: 'Jorfred Pérez', email: 'Jorfred@Ejemplo.com' }] });
    expect(nombreUsuario('jorfred@ejemplo.com')).toBe('Jorfred Pérez');
    expect(nombreUsuario('otro@ejemplo.com')).toBe('otro');
  });
});

describe('Ajustes', () => {
  it('la hora del resumen se lee en formato HH:00', () => {
    expect(horaDelResumen('08:00')).toBe(8);
    expect(horaDelResumen('8')).toBe(8);
    expect(horaDelResumen('23')).toBe(23);
    expect(horaDelResumen('24')).toBeNull();
    expect(horaDelResumen('08:30')).toBeNull();
    expect(horaDelResumen('')).toBeNull();
  });
});
