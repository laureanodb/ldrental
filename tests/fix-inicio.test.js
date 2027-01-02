// Inicio no muestra números viejos ni parciales al abrir. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui, setSb } from '../src/state.js';
import { COLS } from '../src/constants.js';
import { start, stop } from '../src/session.js';
import { render } from '../src/nav.js';
import { puedeAbrirApp } from '../src/actualizar-inicio.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

vi.mock('../src/config.js', async original => ({ ...await original(), SUPABASE_URL: 'https://ejemplo.invalid', SUPABASE_KEY: 'x' }));

const app = () => document.getElementById('app');
const esperar = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 0)); };
let liberar = [];

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  COLS.forEach(c => { S[c] = []; });
  Object.assign(S, { user: { id: 'u', email: 'yo@ejemplo.com' }, profile: null, profilesEnabled: false, perfilEstado: 'sin-tabla', ready: false });
  Object.assign(ui, { tab: 'panel', masView: '' });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 1, 12));
});
afterEach(() => {
  liberar.forEach(f => f()); liberar = [];
  stop(); setSb(null); vi.useRealTimers();
});

function baseRetenida(tabla) {
  const base = usarBaseFalsa({
    cars: [{ id: 'a', patente: 'AA111AA', tipo: 'disponible' }],
    drivers: [{ id: 'ana', nombre: 'Ana Prueba' }],
    payments: [
      { id: 'p1', driverId: 'ana', choferId: 'ana', carId: 'a', tipo: 'alquiler', monto: 330000, fecha: '2027-01-01' },
      { id: 'p2', driverId: 'ana', choferId: 'ana', carId: 'a', tipo: 'alquiler', monto: 15000000, fecha: '2026-12-15' },
    ],
    depositos: [
      { id: 'd1', driverId: 'ana', carId: 'a', fecha: '2026-12-01', monto: 2610000, tipo: 'garantia' },
      { id: 'd2', driverId: 'borrado', fecha: '2026-12-01', monto: 50000, tipo: 'garantia' },
    ],
  });
  let soltar;
  const espera = new Promise(r => { soltar = r; });
  liberar.push(soltar);
  const from = base.cliente.from;
  base.cliente.from = t => {
    if (t === 'profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'u', rol: 'admin', activo: true }, error: null }) }) }) };
    const q = from(t);
    if (t === tabla) {
      const then = q.then.bind(q);
      q.then = (ok, mal) => espera.then(() => then(ok, mal));
    }
    return q;
  };
  return { base, soltar };
}

describe('Inicio al abrir la app', () => {
  it.each(['depositos', 'payments'])('espera a %s y muestra desde la primera vez los números correctos', async tabla => {
    // Copia local vieja: tampoco se tiene que mostrar mientras se leen los datos.
    localStorage.setItem('flota-cache-cars', JSON.stringify([{ id: 'a', patente: 'AA111AA', tipo: 'disponible' }]));
    localStorage.setItem('flota-cache-drivers', JSON.stringify([{ id: 'ana', nombre: 'Ana Prueba' }]));
    localStorage.setItem('flota-cache-payments', JSON.stringify([{ id: 'viejo', tipo: 'alquiler', monto: 999, fecha: '2027-01-01' }]));
    localStorage.setItem('flota-cache-depositos', JSON.stringify([{ id: 'viejoD', driverId: 'ana', monto: 999999, tipo: 'garantia', fecha: '2026-12-01' }]));
    const { soltar } = baseRetenida(tabla);
    const vistos = [];
    const obs = new MutationObserver(() => vistos.push(app().textContent));
    obs.observe(app(), { childList: true, subtree: true });
    const abriendo = start();
    await esperar();
    render();
    expect(app().textContent).not.toContain('Depósitos en custodia');
    expect(app().querySelector('[data-numero="depositos"]')).toBeNull();
    expect(app().textContent).toMatch(/Cargando/);

    soltar();
    await abriendo;
    await esperar();
    expect(S.inicioCargando).toBe(false);
    expect(app().querySelector('[data-numero="depositos"]').textContent).toContain('2.610.000');
    expect(app().querySelector('#inicio_huerfanos').textContent).toContain('50.000');
    expect(app().textContent).toContain('no hubo cobros el 1 de diciembre');
    obs.disconnect();
    expect(vistos.some(t => t.includes('▼ 98%') || t.includes('2.660.000') || t.includes('999.999'))).toBe(false);
  });

  it('si una tabla no se pudo leer, deja de esperar cuando terminó la carga', async () => {
    const { base, soltar } = baseRetenida('depositos');
    base.fallar('depositos', 'error del servidor');
    const abriendo = start();
    soltar(); await abriendo; await esperar();
    expect(S.inicioCargando).toBe(false);
    expect(app().querySelector('#inicio_cargando')).toBeNull();
  });

  it('cerrar la sesión durante la carga no vuelve a mostrar Inicio', async () => {
    const { soltar } = baseRetenida('depositos');
    await start();
    stop(); S.user = null; render();
    soltar(); await esperar();
    expect(app().querySelector('[data-numero="depositos"]')).toBeNull();
  });
});

describe('versión de la app al abrir', () => {
  const respuesta = version => Promise.resolve({ ok: true, json: async () => ({ version }) });
  function servicio() {
    const sw = new EventTarget();
    sw.controller = { id: 'viejo' };
    const nuevo = Object.assign(new EventTarget(), { state: 'installing' });
    const reg = { installing: null, waiting: null, update: vi.fn(async () => { reg.installing = nuevo; }) };
    sw.getRegistration = vi.fn(async () => reg);
    return { sw, reg, nuevo };
  }

  it('con la versión actual abre enseguida', async () => {
    const { sw, reg } = servicio(), recargar = vi.fn();
    expect(await puedeAbrirApp({ sw, online: true, actual: 'v2', pedir: () => respuesta('v2'), recargar })).toBe(true);
    expect(reg.update).not.toHaveBeenCalled();
    expect(recargar).not.toHaveBeenCalled();
  });

  it('con una copia vieja espera la nueva y recarga sin abrir la vieja', async () => {
    const { sw } = servicio(), recargar = vi.fn();
    let resultado = 'esperando';
    const p = puedeAbrirApp({ sw, online: true, actual: 'v1', pedir: () => respuesta('v2'), recargar }).then(r => { resultado = r; });
    await esperar();
    expect(resultado).toBe('esperando');
    expect(recargar).not.toHaveBeenCalled();
    sw.controller = { id: 'nuevo' };
    sw.dispatchEvent(new Event('controllerchange'));
    await p;
    expect(resultado).toBe(false);
    expect(recargar).toHaveBeenCalledTimes(1);
    expect(await puedeAbrirApp({ sw, online: true, actual: 'v2', pedir: () => respuesta('v2'), recargar })).toBe(true);
  });

  it('si la versión nueva ya tomó el control, recarga una sola vez', async () => {
    const { sw, reg } = servicio(), recargar = vi.fn(), avisar = vi.fn();
    reg.update.mockResolvedValue(undefined);
    const opciones = { sw, online: true, actual: 'v1', pedir: () => respuesta('v2'), recargar, avisar };
    expect(await puedeAbrirApp(opciones)).toBe(false);
    expect(await puedeAbrirApp(opciones)).toBe(false);
    expect(recargar).toHaveBeenCalledTimes(1);
    expect(avisar).toHaveBeenCalledTimes(1);
  });

  it('si la actualización no termina, avisa y no abre la versión vieja', async () => {
    const { sw } = servicio(), recargar = vi.fn(), avisar = vi.fn();
    expect(await puedeAbrirApp({ sw, online: true, actual: 'v1', pedir: () => respuesta('v2'), recargar, avisar, limiteActualizar: 5 })).toBe(false);
    expect(avisar).toHaveBeenCalledTimes(1);
    expect(recargar).not.toHaveBeenCalled();
  });

  it('sin internet o si no se puede consultar, abre la copia guardada', async () => {
    const { sw } = servicio(), pedir = vi.fn(() => Promise.reject(new Error('sin red')));
    expect(await puedeAbrirApp({ sw, online: false, actual: 'v1', pedir })).toBe(true);
    expect(pedir).not.toHaveBeenCalled();
    expect(await puedeAbrirApp({ sw, online: true, actual: 'v1', pedir })).toBe(true);
    expect(await puedeAbrirApp({ sw, online: true, actual: 'v1', pedir: () => new Promise(() => {}), limite: 5 })).toBe(true);
  });

  it('la primera vez, sin copia guardada, no consulta la versión', async () => {
    const pedir = vi.fn();
    expect(await puedeAbrirApp({ sw: { controller: null }, online: true, actual: 'v1', pedir })).toBe(true);
    expect(pedir).not.toHaveBeenCalled();
  });
});
