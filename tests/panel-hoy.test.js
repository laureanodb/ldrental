// Panel de "hoy": los 4 números, cobrar y "Para hacer hoy" en tres bloques. Lo demás, solo con herramientas avanzadas.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { viewPanel } from '../src/views/panel.js';

describe('Panel de hoy', () => {
  let antes;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 21, 12));
    antes = { featuresMostradas: settings.featuresMostradas, featuresOcultas: settings.featuresOcultas };
    settings.featuresMostradas = []; settings.featuresOcultas = [];
    S.profilesEnabled = false; S.profile = null;
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div>';
    Object.assign(S, {
      cars: [{ id: 'ook', patente: 'OOK915', tipo: 'alquiler', choferId: 'edwin', inicio: '2026-11-26', monto: 330000 }],
      drivers: [{ id: 'edwin', nombre: 'Edwin Alexander Yriarte', tel: '' }],
      payments: [], depositos: [], multas: [], gastos: [], siniestros: [], mantenimientos: [], recordatorios: [],
    });
    tocarDatos(); ui.tab = 'panel';
  });
  afterEach(() => { Object.assign(settings, antes); vi.useRealTimers(); });

  it('simple: números, cobrar y "Para hacer hoy" por bloques; sin metas, tablero ni agenda', () => {
    const h = viewPanel();
    expect(h).toContain('<h2>Esta semana</h2>');
    expect(h).toContain('+ Registrar cobro');
    expect(h).toContain('Para hacer hoy');
    expect(h).toContain('Quién debe');
    expect(h).toContain('Edwin Alexander Yriarte');
    expect(h).toContain('Para completar'); // seguro sin fecha, etc.
    expect(h).not.toContain('Tablero semanal por auto');
    expect(h).not.toContain('Agenda de hoy y mañana');
    expect(h).not.toContain('kpis-extra');
  });

  it('con las herramientas avanzadas vuelve todo lo de antes', () => {
    settings.featuresMostradas = ['herramientasAvanzadas'];
    const h = viewPanel();
    expect(h).toContain('Tablero semanal por auto');
    expect(h).toContain('Agenda de hoy y mañana');
  });
});
