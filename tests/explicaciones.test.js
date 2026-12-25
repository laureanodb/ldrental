// Las explicaciones largas van plegadas detrás de un "?": no se ven de entrada, pero siguen en la pantalla. Datos inventados.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { explicacion, conExplicacion, alternarExplicacion } from '../src/explicacion.js';
import { openModal } from '../src/modal.js';
import { viewPanel } from '../src/views/panel.js';
import { viewMas } from '../src/views/mas.js';
import { viewCobros } from '../src/views/cobros.js';
import { viewReportes } from '../src/views/reportes.js';
import { ajustesCard } from '../src/views/shared.js';
import { cargarDeudaForm } from '../src/forms/cargar-deuda.js';

const ORIGINALES = JSON.parse(JSON.stringify(settings));
const app = () => document.getElementById('app');
const modal = () => document.getElementById('modal');
const dibujar = html => { app().innerHTML = html; return app(); };
// Lo que se ve: todo menos lo plegado.
const aLaVista = el => { const c = el.cloneNode(true); c.querySelectorAll('[hidden]').forEach(x => x.remove()); return c.textContent; };
const tocar = b => { const ev = { stopPropagation: vi.fn(), preventDefault: vi.fn() }; alternarExplicacion(b, ev); return ev; };
// El "?" de la explicación que tiene ese texto.
const botonDe = (el, texto) => [...el.querySelectorAll('.explica')].find(x => x.textContent.includes(texto)).querySelector('.ayuda-btn');
function plegadoYDisponible(el, texto) {
  expect(aLaVista(el)).not.toContain(texto);
  const b = botonDe(el, texto);
  tocar(b); expect(aLaVista(el)).toContain(texto);
  tocar(b); expect(aLaVista(el)).not.toContain(texto);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T15:00:00Z') });
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div>';
  localStorage.clear();
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
  Object.assign(S, {
    mantenimientos: [], repuestos: [], siniestros: [], depositos: [], inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {}, multas: [], gastos: [],
    cars: [{ id: 'a1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '2026-10-05', monto: 100000 },
      { id: 'f1', patente: 'FF222FF', tipo: 'financiado', choferId: 'beto', inicio: '2026-10-05', monto: 100, cuotas: 50, total: 5000 }],
    drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Prueba' }],
    payments: [{ id: 'p1', carId: 'a1', choferId: 'ana', fecha: '2026-12-18', monto: 100000, tipo: 'alquiler', metodo: 'efectivo' }],
  });
  tocarDatos(); Object.assign(ui, { tab: 'panel', masView: '', repTab: 'autos' });
  window.render = () => {};
});
afterEach(() => {
  vi.useRealTimers(); S.user = null; S.profilesEnabled = false; S.profile = null; ui.repTab = 'plata'; ui.masView = '';
  Object.keys(settings).forEach(k => delete settings[k]); Object.assign(settings, JSON.parse(JSON.stringify(ORIGINALES))); localStorage.clear();
});

describe('el botón "?"', () => {
  it('muestra y vuelve a esconder el texto, y avisa si está abierto', () => {
    const el = dibujar(explicacion('Cómo se <b>calcula</b>')), b = el.querySelector('button');
    expect([b.type, b.textContent, b.getAttribute('aria-label'), b.getAttribute('aria-expanded')]).toEqual(['button', '?', 'Ayuda', 'false']);
    expect(aLaVista(el)).not.toContain('calcula'); expect(el.textContent).toContain('Cómo se calcula');
    tocar(b); expect(b.getAttribute('aria-expanded')).toBe('true'); expect(aLaVista(el)).toContain('Cómo se calcula');
    tocar(b); expect(b.getAttribute('aria-expanded')).toBe('false'); expect(aLaVista(el)).not.toContain('calcula');
  });
  it('deja a la vista el título o el dato, y no toca lo de atrás', () => {
    const el = dibujar(conExplicacion('<b>Saldo $ 10</b>', 'De dónde sale'));
    expect(aLaVista(el)).toContain('Saldo $ 10');
    const ev = tocar(el.querySelector('.ayuda-btn'));
    expect(ev.stopPropagation).toHaveBeenCalled(); expect(ev.preventDefault).toHaveBeenCalled();
  });
  it('en una ventana queda un solo "?", al lado del título, con la ayuda de siempre incluida', () => {
    openModal('<h3>Caja chica</h3>' + explicacion('Texto propio de la ventana'));
    expect(modal().querySelectorAll('.ayuda-btn')).toHaveLength(1);
    const b = modal().querySelector('h3 > .ayuda-btn');
    expect(aLaVista(modal())).not.toContain('Texto propio');
    tocar(b);
    expect(aLaVista(modal())).toContain('Texto propio de la ventana'); expect(aLaVista(modal())).toContain('para gastos del día');
  });
  it('también si la ventana no tenía ayuda; y la de siempre sigue andando sola', () => {
    openModal('<h3>Ventana inventada</h3>' + explicacion('Solo este texto'));
    tocar(modal().querySelector('h3 > .ayuda-btn')); expect(aLaVista(modal())).toContain('Solo este texto');
    openModal('<h3>Caja chica</h3><p>Hola</p>');
    modal().querySelector('h3 > .ayuda-btn').onclick(); expect(modal().querySelector('.ayuda-caja')).not.toBeNull();
  });
  it('la función está disponible para los botones, y cada archivo que usa el helper lo importa', () => {
    expect(readFileSync('src/app.js', 'utf8')).toMatch(/Object\.assign\(window, \{[^}]*\balternarExplicacion\b/);
    ['src', 'src/views', 'src/forms'].forEach(d => readdirSync(d).filter(f => f.endsWith('.js') && f !== 'explicacion.js').forEach(f => {
      const s = readFileSync(d + '/' + f, 'utf8'), importa = (s.match(/^import \{([^}]*)\} from '\.{1,2}\/explicacion\.js';$/m) || ['', ''])[1].split(',').map(x => x.trim());
      ['explicacion', 'conExplicacion'].filter(n => new RegExp('(?<![\\w.])' + n + '\\(').test(s)).forEach(n => expect([f, importa]).toEqual([f, expect.arrayContaining([n])]));
    }));
  });
});

describe('las pantallas', () => {
  it('Inicio: por qué lo que entró no es igual a lo cobrado', () => {
    plegadoYDisponible(dibujar(viewPanel()), 'Lo que entró puede no ser igual a lo cobrado');
  });
  it('Más: las herramientas avanzadas escondidas; el botón para mostrarlas queda a la vista', () => {
    ui.tab = 'mas'; const el = dibujar(viewMas());
    expect(aLaVista(el)).toContain('Herramientas avanzadas'); expect(el.querySelector('[onclick="mostrarHerramientasAvanzadas(true)"]').textContent).toBe('Mostrar');
    plegadoYDisponible(el, 'herramientas avanzadas escondidas');
  });
  it('Ajustes: avisos de errores y dólar; la cotización sigue a la vista', () => {
    const el = dibujar(ajustesCard());
    expect(aLaVista(el)).toContain('Avisarme cuando algo falla'); expect(el.querySelector('#a_avisosErrores')).not.toBeNull();
    plegadoYDisponible(el, 'Manda una notificación en el momento');
    expect(aLaVista(el)).toMatch(/Hoy: |Todavía no se pudo traer la cotización/);
    plegadoYDisponible(el, 'Se usa para mostrar en pesos la deuda de las cuotas');
  });
  it('Cobros: cuántos financiados no entran se ve; el porqué, no', () => {
    const el = dibujar(viewCobros());
    expect(aLaVista(el)).toContain('1 financiado no entra en esta lista');
    plegadoYDisponible(el, 'Sus pagos se siguen en otra app');
  });
  it('Reportes: cómo se calcula la rentabilidad por auto', () => {
    const el = dibujar(viewReportes());
    expect(aLaVista(el)).toContain('Rentabilidad por auto');
    plegadoYDisponible(el, 'Ingresos más lo recuperado del chofer, menos los gastos');
  });
  it('los campos con "?" siguen en el formulario', () => {
    cargarDeudaForm();
    expect(modal().querySelector('#cd_cuotasBox #cd_cuotas')).not.toBeNull(); expect(modal().querySelector('#cd_cuotasBox #cd_frec').value).toBe('semanal');
    plegadoYDisponible(modal(), 'solo se debe lo de las cuotas ya vencidas');
  });
});
