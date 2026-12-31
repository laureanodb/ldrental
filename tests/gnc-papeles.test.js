// GNC: oblea y prueba hidráulica en "Papeles", categoría propia para los certificados y aviso interno en
// "Para corregir" cuando falta alguna de las dos fechas. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { CCATS } from '../src/constants.js';
import { papelesAuto, gncSinFecha } from '../src/calc-auto.js';
import { renderFiles } from '../src/files.js';
import { seccionPapeles } from '../src/forms/auto-extra.js';
import { accionDePapel, completarDato, guardarDatoFaltante, cerrarCompletarDato, sePuedeCompletar } from '../src/forms/completar-dato.js';
import { paraCorregir } from '../src/para-corregir.js';
import { viewParaCorregir } from '../src/forms/para-corregir-ui.js';
import { clavesDeAviso } from '../src/revision-diaria.js';

const OBLEA = 'Vencimiento de la oblea de GNC', HIDRAULICA = 'Vencimiento de la prueba hidráulica';
const auto = o => ({ id: 'c1', patente: 'AE123BC', tipo: 'disponible', combustible: 'gnc', ...o });
const poner = (...cars) => { S.cars = cars; tocarDatos(); };
const fila = (c, label) => papelesAuto(c).find(x => x.label === label);
const avisos = (...cars) => { poner(...cars); return paraCorregir({ cars, hoy: '2026-12-23' }).filter(x => x.tipo === 'gnc'); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 23, 12));
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="files"></div><div id="modal"></div><div id="modal2"></div>';
  S.profilesEnabled = false; S.profile = null;
  ['drivers', 'payments', 'depositos', 'gastos', 'mantenimientos', 'multas', 'siniestros', 'inspecciones', 'recordatorios'].forEach(k => { S[k] = []; });
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  window.render = () => {}; window.carForm = () => {};
  poner();
});
afterEach(() => { cerrarCompletarDato(); vi.useRealTimers(); S.profilesEnabled = false; S.profile = null; });

describe('Papeles de la ficha del auto', () => {
  it.each([['Oblea de GNC', 'gncOblea'], ['Prueba hidráulica de GNC', 'gncHidraulica']])('%s: mismo criterio según la fecha', (label, k) => {
    const de = f => { const { estado, detalle } = fila(auto({ [k]: f }), label); return [estado, detalle]; };
    expect(de(undefined)).toEqual(['warn', 'sin vencimiento cargado']);
    expect(de('')).toEqual(['warn', 'sin vencimiento cargado']);
    expect(de('2026-12-22')).toEqual(['bad', 'vencida']);
    expect(de('2026-12-23')).toEqual(['warn', 'vence 23/12/2026']);
    expect(de('2027-01-22')).toEqual(['warn', 'vence 22/01/2027']); // 30 días
    expect(de('2027-01-23')).toEqual(['ok', 'vence 23/01/2027']);
  });
  it('solo en autos a GNC', () => {
    ['nafta', '', undefined].forEach(combustible => expect(papelesAuto(auto({ combustible })).some(x => x.label.includes('GNC'))).toBe(false));
  });
  it('con las fechas bien queda en verde aunque no tenga la copia del certificado', () => {
    const c = auto({ gncOblea: '2027-10-01', gncHidraulica: '2029-10-01', files: [] });
    expect([fila(c, 'Oblea de GNC').estado, fila(c, 'Prueba hidráulica de GNC').estado]).toEqual(['ok', 'ok']);
  });
  it('el botón de la prueba hidráulica carga la fecha ahí mismo y queda en el historial', async () => {
    const c = auto({ gncOblea: '2027-10-01' }); poner(c);
    const a = accionDePapel(c, fila(c, 'Prueba hidráulica de GNC'));
    expect(a.texto).toBe('Cargar'); expect(a.accion).toContain("'" + HIDRAULICA + "'");
    expect(seccionPapeles(c)).toContain(HIDRAULICA);
    completarDato('car', 'c1', HIDRAULICA, 'ficha');
    document.getElementById('cd_v').value = '2030-05-01';
    await guardarDatoFaltante();
    expect(S.cars[0]).toMatchObject({ gncHidraulica: '2030-05-01', gncOblea: '2027-10-01' });
    expect(S.cars[0].vencHistorial).toEqual([expect.objectContaining({ tipo: 'gncHidraulica', fechaNueva: '2030-05-01' })]);
  });
  it('vencida pide fecha nueva; en orden o en solo lectura no hay botón', () => {
    const boton = f => { const c = auto({ gncHidraulica: f }); return accionDePapel(c, fila(c, 'Prueba hidráulica de GNC')); };
    expect(boton('2026-01-01').texto).toBe('Fecha nueva');
    expect(boton('2030-01-01')).toBeNull();
    S.profilesEnabled = true; S.profile = { rol: 'lectura', activo: true };
    expect(boton('2026-01-01')).toBeNull();
  });
});

describe('categoría de los certificados', () => {
  it('existe una sola vez y "Otro" sigue al final', () => {
    expect(CCATS.filter(x => x[0] === 'gnc')).toHaveLength(1);
    expect(new Set(CCATS.map(x => x[0])).size).toBe(CCATS.length);
    expect(CCATS[CCATS.length - 1][0]).toBe('otro');
  });
  it('se puede elegir en los archivos del auto y se ve con su nombre; los viejos siguen como estaban', () => {
    poner(auto({ files: [{ id: 'f1', name: 'oblea.pdf', cat: 'gnc', fecha: '2026-12-01' }, { id: 'f2', name: 'vieja.pdf', cat: 'otro', fecha: '2025-12-01' }] }));
    renderFiles('cars', 'c1');
    const el = document.getElementById('files');
    expect(el.querySelector('#f_cat option[value="gnc"]')).not.toBeNull();
    const tarjeta = n => [...el.querySelectorAll('.card')].find(x => x.textContent.includes(n)).textContent;
    expect(tarjeta('oblea.pdf')).toContain('Certificado de GNC'); expect(tarjeta('vieja.pdf')).toContain('Otro');
  });
  it('el papel que se sube al cargar la fecha va a esa categoría', () => {
    poner(auto());
    [OBLEA, HIDRAULICA].forEach(n => {
      completarDato('car', 'c1', n);
      expect(document.querySelector('#modal2 input[type=file]').getAttribute('onchange')).toContain("'gnc'");
    });
  });
});

describe('aviso en Para corregir', () => {
  it('dice cuál falta', () => {
    expect(avisos(auto())[0]).toMatchObject({ id: 'c1', titulo: 'AE123BC', nivel: 'revisar', datos: [OBLEA, HIDRAULICA] });
    expect(avisos(auto({ gncOblea: '2027-01-01' }))[0].detalle).toBe('Falta: ' + HIDRAULICA);
    expect(avisos(auto({ gncHidraulica: '2027-01-01' }))[0].detalle).toBe('Falta: ' + OBLEA);
    gncSinFecha(auto()).forEach(n => expect(sePuedeCompletar('car', n)).toBe(true));
  });
  it('no aparece con las dos fechas (aunque estén vencidas), ni en vendidos, ni en autos que no son a GNC', () => {
    expect(avisos(auto({ gncOblea: '2020-01-01', gncHidraulica: '2020-01-01' }), auto({ id: 'c2', vendido: true }), auto({ id: 'c3', combustible: 'nafta' }), { id: 'c4' })).toEqual([]);
  });
  it('no se repite en Fichas incompletas', () => {
    const c = auto(); poner(c);
    const L = paraCorregir({ cars: [c], hoy: '2026-12-23' }).filter(x => (x.datos || []).some(n => n === OBLEA || n === HIDRAULICA));
    expect(L.map(x => x.tipo)).toEqual(['gnc']);
  });
  it('en la pantalla cada fecha es un botón para cargarla, y mirar no cambia el auto', () => {
    const c = auto(), antes = JSON.stringify(c); poner(c);
    const h = viewParaCorregir();
    expect(h).toContain('Autos a GNC sin la fecha'); expect(h).toContain('+ ' + OBLEA); expect(h).toContain('+ ' + HIDRAULICA);
    expect(JSON.stringify(S.cars[0])).toBe(antes);
  });
  it('cargar una de las dos no hace "nuevo" el aviso de la otra', () => {
    const previas = clavesDeAviso(avisos(auto())[0]);
    expect(previas).toHaveLength(2);
    clavesDeAviso(avisos(auto({ gncOblea: '2027-01-01' }))[0]).forEach(k => expect(previas).toContain(k));
  });
});
