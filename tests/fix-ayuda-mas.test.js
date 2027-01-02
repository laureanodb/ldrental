import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { S, ui } from '../src/state.js';
import { ayudaPantalla, textoAyudaPantalla } from '../src/ayuda.js';
import { VISTAS_MAS } from '../src/rutas.js';

const menu = () => { Object.assign(ui, { tab: 'mas', masView: '' }); return textoAyudaPantalla(); };

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  Object.assign(S, { user: { id: 'u', email: 'admin@ejemplo.com' }, profile: null, profilesEnabled: false, perfilEstado: 'sin-tabla' });
  Object.assign(ui, { tab: 'mas', masView: '' });
});
afterEach(() => { Object.assign(S, { user: null, profile: null, profilesEnabled: false, perfilEstado: 'sin-tabla' }); Object.assign(ui, { tab: 'panel', masView: '' }); });

describe('ayuda de Más y sus pantallas', () => {
  it('el botón de Para corregir explica esa pantalla y no el menú de Más', () => {
    const general = menu();
    ui.masView = 'paracorregir';
    ayudaPantalla();
    const t = document.querySelector('#modal p').textContent;
    expect(t).toContain('los datos que faltan o no coinciden');
    expect(t).toContain('Esta pantalla no cambia nada');
    expect(t).not.toBe(general);
    expect(document.querySelector('#modal h3').textContent).toBe('Ayuda');
  });

  it.each(VISTAS_MAS)('Más → %s tiene su propia ayuda', v => {
    const general = menu();
    ui.masView = v;
    expect(textoAyudaPantalla().length).toBeGreaterThan(30);
    expect(textoAyudaPantalla()).not.toBe(general);
  });

  it('todas las pantallas que abre el menú de Más están en la lista', () => {
    const mas = readFileSync('src/views/mas.js', 'utf8');
    const vistas = [...mas.matchAll(/if \(v === '([^']+)'[^\n]*return conBarra\(/g)].map(m => m[1]);
    expect(vistas.length).toBeGreaterThan(0);
    expect([...vistas].sort()).toEqual([...VISTAS_MAS].sort());
  });

  it('el menú de Más conserva su ayuda, también si la pantalla pedida no se puede abrir', () => {
    const general = menu();
    expect(general).toContain('Arriba, lo de todos los días');
    ui.masView = 'no-existe';
    expect(textoAyudaPantalla()).toBe(general);
    Object.assign(S, { profilesEnabled: true, profile: { rol: 'empleado', activo: true }, perfilEstado: 'ok' });
    ui.masView = 'cruce';
    expect(textoAyudaPantalla()).toBe(general);
  });
});
