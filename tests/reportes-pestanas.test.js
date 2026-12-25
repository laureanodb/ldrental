// Reportes en cinco pestañas: cada sección en una sola, y se dibuja solo la elegida. Datos inventados.
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { PESTANAS_REPORTES, verPestanaReportes, viewReportes } from '../src/views/reportes.js';
import { reportesCompleto } from './helpers/reportes.js';

const ORIGINALES = JSON.parse(JSON.stringify(settings));
const CLAVES = ['plata', 'autos', 'choferes', 'gastos', 'mes'];
// Un título propio de cada pestaña.
const TITULOS = { plata: 'Proyección próximos 3 meses', autos: 'Rentabilidad por auto', choferes: 'Salud de choferes', gastos: 'Gastos por categoría', mes: 'Este mes vs. el anterior' };
const app = () => document.getElementById('app');
const titulos = () => [...app().querySelectorAll('h2')].map(x => x.textContent);
const activas = () => [...app().querySelectorAll('.rep-tabs [aria-selected=true]')].map(b => b.dataset.tab);
const rol = r => { S.profilesEnabled = true; S.profile = { id: 'u', rol: r, activo: true }; };
// Lo que hace el navegador al tocar la pestaña.
const tocar = k => new Function('verPestanaReportes', app().querySelector('.rep-tabs [data-tab=' + k + ']').getAttribute('onclick'))(verPestanaReportes);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-22T15:00:00Z') });
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.clear();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  Object.assign(S, {
    mantenimientos: [], repuestos: [], siniestros: [], depositos: [], inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {},
    cars: [{ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-10-05', monto: 100000 }],
    drivers: [{ id: 'ana', nombre: 'Ana Prueba' }],
    payments: [{ id: 'p1', carId: 'a1', choferId: 'ana', fecha: '2026-12-18', monto: 100000, tipo: 'alquiler', metodo: 'efectivo' }],
    gastos: [{ id: 'g1', carId: 'a1', categoria: 'repuestos', fecha: '2026-12-18', costo: 26000 }],
    multas: [{ id: 'm1', carId: 'a1', choferId: 'ana', fecha: '2026-11-10', monto: 5000, estado: 'pendiente' }],
  });
  tocarDatos();
  Object.assign(ui, { tab: 'mas', masView: 'reportes', repTab: 'plata' });
  window.render = vi.fn(() => { app().innerHTML = viewReportes(); });
  window.render();
});
afterEach(() => {
  vi.useRealTimers(); delete window.render; S.user = null; S.profilesEnabled = false; S.profile = null; ui.repTab = 'plata';
  Object.keys(settings).forEach(k => delete settings[k]); Object.assign(settings, JSON.parse(JSON.stringify(ORIGINALES))); localStorage.clear();
});

describe('Reportes en pestañas', () => {
  it('son cinco y abre en Plata, también si la elegida no existe', () => {
    expect([...app().querySelectorAll('.rep-tabs [role=tab]')].map(b => b.textContent)).toEqual(['Plata', 'Autos', 'Choferes', 'Gastos', 'Mes']);
    expect(activas()).toEqual(['plata']);
    ui.repTab = 'cualquiera'; window.render(); expect(activas()).toEqual(['plata']); expect(titulos()).toContain(TITULOS.plata);
  });
  it('cada sección del archivo está en una sola pestaña', () => {
    const enCodigo = [...readFileSync('src/views/reportes.js', 'utf8').matchAll(/^function (seccion\w+)/gm)].map(m => m[1])
      .filter(n => n !== 'seccionRankingRentabilidad'); // va adentro de seccionRentabilidad
    const enPestanas = PESTANAS_REPORTES.flatMap(p => p[2].map(f => f.name));
    expect(enPestanas).toHaveLength(40);
    expect(enPestanas.slice().sort()).toEqual(enCodigo.sort());
  });
  it.each(CLAVES)('al tocar %s se dibuja solo esa, y queda elegida', k => {
    tocar(k);
    expect(window.render).toHaveBeenCalledTimes(2); expect(activas()).toEqual([k]);
    CLAVES.forEach(x => (x === k ? expect(titulos()).toContain(TITULOS[x]) : expect(titulos()).not.toContain(TITULOS[x])));
    window.render(); expect(activas()).toEqual([k]);
  });
  it.each(CLAVES)('en %s siguen arriba la moneda y los dos botones, solo para quien ve la plata', k => {
    ui.repTab = k; window.render();
    expect(app().querySelector('.titulo-con-moneda button')).toBeTruthy();
    expect(app().innerHTML).toContain('descargarReporteEjecutivo()'); expect(app().innerHTML).toContain("goMas('resultadomes')");
    rol('empleado'); window.render();
    expect(app().innerHTML).not.toContain('descargarReporteEjecutivo()'); expect(app().innerHTML).not.toContain("goMas('resultadomes')");
  });
  it('lo que un rol no ve sigue sin verse en ninguna, y una pestaña vacía lo dice', () => {
    rol('empleado');
    const h = reportesCompleto();
    ['Rentabilidad por auto', 'Gastos por categoría', 'Flujo de caja', 'Resumen anual'].forEach(t => expect(h).not.toContain(t));
    expect(h).toContain(TITULOS.choferes);
    S.gastos = []; tocarDatos(); ui.repTab = 'gastos'; window.render();
    expect(titulos()).toEqual([]); expect(app().textContent).toContain('No hay nada para mostrar en esta pestaña.');
  });
  it('el puntaje de salud del mes se guarda aunque no se abra Autos', () => {
    settings.featuresMostradas = ['indiceSalud']; settings.indiceSaludHistorial = []; window.render();
    expect(titulos()).not.toContain('Índice de salud de la flota');
    expect(settings.indiceSaludHistorial.map(x => x.mes)).toEqual(['2026-12']);
    tocar('autos'); expect(titulos()).toContain('Índice de salud de la flota');
  });
});
