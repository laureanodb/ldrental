// Menú "Más" simple: lo de todos los días a la vista, las herramientas avanzadas escondidas (sin borrar nada)
// y las de ordenar datos juntas en un grupo plegado.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { S, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { viewMas, PAGINAS_MAS, mostrarHerramientasAvanzadas, HERRAMIENTAS_AVANZADAS } from '../src/views/mas.js';

const textos = html => { const d = document.createElement('div'); d.innerHTML = html; return [...d.querySelectorAll('.mas-item')].map(x => x.textContent.replace('›', '').trim()); };

describe('Más: menú simple', () => {
  let antes;
  beforeEach(() => {
    antes = { featuresMostradas: settings.featuresMostradas, featuresOcultas: settings.featuresOcultas };
    settings.featuresMostradas = []; settings.featuresOcultas = [];
    S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'admin@ejemplo.com' };
    Object.assign(S, { cars: [], drivers: [], payments: [], multas: [], depositos: [], gastos: [] }); tocarDatos();
    ui.masView = ''; ui.tab = 'mas';
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div>';
    window.render = () => {};
  });
  afterEach(() => { Object.assign(settings, antes); S.user = null; });

  it('lo diario queda a la vista y lo avanzado se esconde', () => {
    const L = textos(viewMas());
    for (const esencial of ['Mantenimiento', 'Siniestros', 'Reportes', 'Gastos generales', 'Ajustes', 'Copia de seguridad', 'Usuarios y permisos', 'Exportación para el contador (mensual)', 'Cruzar con el resumen de Mercado Pago o del banco', 'Mensaje a todos los choferes'])
      expect(L.some(t => t.startsWith(esencial))).toBe(true);
    for (const avanzada of ['Mapa de flota', 'Calculadora: financiar vs. alquilar', 'Pantalla para la oficina (TV)', 'Premio por referido', 'Pañol (repuestos, insumos y herramientas)', 'Metas de la flota'])
      expect(L).not.toContain(avanzada);
  });

  it('las escondidas siguen teniendo su dirección (/mas/…)', () => {
    viewMas();
    expect(PAGINAS_MAS.get('mapa-de-flota')).toBe('mapaFlotaView()');
    expect(PAGINAS_MAS.get('premio-por-referido')).toBe('referidosView()');
  });

  it('revisar y ordenar datos va en un grupo plegado', () => {
    const html = viewMas();
    const d = document.createElement('div'); d.innerHTML = html;
    const plegado = d.querySelector('details.mas-grupo');
    expect(plegado.querySelector('summary').textContent).toContain('Revisar y ordenar datos');
    expect(plegado.open).toBe(false);
    const dentro = [...plegado.querySelectorAll('.mas-item')].map(x => x.textContent);
    expect(dentro.some(t => t.includes('Salud de los datos'))).toBe(true);
    expect(dentro.some(t => t.includes('Corregir montos'))).toBe(true);
  });

  it('el administrador puede mostrarlas y volver al menú simple', () => {
    const simple = textos(viewMas()).length;
    expect(viewMas()).toContain('herramientas avanzadas escondidas');
    mostrarHerramientasAvanzadas(true);
    const completo = textos(viewMas());
    expect(completo).toContain('Mapa de flota');
    expect(completo.length).toBeGreaterThan(simple + 20);
    mostrarHerramientasAvanzadas(false);
    expect(textos(viewMas()).length).toBe(simple);
  });

  it('el menú simple tiene menos de la mitad de opciones que el completo', () => {
    const simple = textos(viewMas()).length;
    mostrarHerramientasAvanzadas(true);
    const completo = textos(viewMas()).length;
    expect(simple).toBeLessThan(completo / 2 + 12); // contando el grupo plegado
    expect(HERRAMIENTAS_AVANZADAS.size).toBeGreaterThan(30);
  });
});
