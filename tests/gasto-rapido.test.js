// Gasto rápido ("+"): se elige de qué auto es el gasto, o si es general de la flota. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { setQueue } from '../src/offline.js';
import { gastoForm, saveGasto } from '../src/forms/gasto.js';
import { gastoGeneralForm, saveGastoGeneral } from '../src/forms/gastos-generales.js';
import { cambiarAutoGasto, gastoRapidoForm } from '../src/forms/gasto-rapido.js';
import { onPeriodoGasto } from '../src/forms/periodo-gasto.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const HOY = '2026-12-22';
const valor = (id, v) => { document.getElementById(id).value = v; };
let base;
describe('gasto rápido', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
    localStorage.clear(); setQueue([]);
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u', email: 'admin@ejemplo.com' };
    settings.mesesCerrados = []; settings.papelera = []; settings.aprobacionUmbral = 0;
    const cars = [{ id: 'b', patente: 'BB222BB', tipo: 'disponible' }, { id: 'a', patente: 'AA111AA', tipo: 'alquiler', choferId: 'd1' }, { id: 'v', patente: 'VV000VV', vendido: true }];
    const drivers = [{ id: 'd1', nombre: 'Chofer Uno' }];
    Object.assign(S, { cars, drivers, payments: [], depositos: [], multas: [], gastos: [], gastosrecurrentes: [] }); tocarDatos();
    base = usarBaseFalsa({ cars, drivers });
    Object.assign(window, { render: () => {}, onPeriodoGasto, gastoForm, gastoGeneralForm, driverForm: () => {} });
  });
  afterEach(() => { vi.useRealTimers(); setSb(null); S.user = null; });

  it('arriba se elige el auto (sin los vendidos), o general de la flota', () => {
    gastoRapidoForm();
    const ops = [...document.querySelectorAll('#ga_auto option')].map(o => o.textContent);
    expect(ops).toEqual(['General de la flota (no es de un auto)', 'AA111AA · Chofer Uno', 'BB222BB']);
  });

  it('al elegir un auto, lo ya escrito pasa al gasto de ese auto y se guarda en ese auto', async () => {
    gastoRapidoForm();
    valor('gg_costo', '45000'); valor('gg_desc', 'Lavado completo');
    await cambiarAutoGasto('a');
    expect(document.getElementById('modal').innerHTML).toContain('Nuevo gasto — AA111AA');
    expect(document.getElementById('g_costo').value).toBe('45000');
    expect(document.getElementById('g_desc').value).toBe('Lavado completo');
    expect(document.getElementById('ga_auto').value).toBe('a');
    await saveGasto('a', null);
    expect(base.filas('gastos')).toEqual([expect.objectContaining({ carId: 'a', costo: 45000, descripcion: 'Lavado completo' })]);
  });

  it('se puede volver a general, y entonces se guarda sin auto', async () => {
    gastoRapidoForm();
    await cambiarAutoGasto('b');
    valor('g_costo', '12000');
    await cambiarAutoGasto('');
    expect(document.getElementById('gg_costo').value).toBe('12000');
    await saveGastoGeneral(null, true);
    expect(base.filas('gastos')).toEqual([expect.objectContaining({ carId: '', costo: 12000 })]);
  });
});
