// Funciones dudosas del plan director: ocultas de fábrica, sin borrar datos, y se vuelven a mostrar desde Ajustes.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui, setSb } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings, featureOculta, SYNC_KEYS, cargarSettingsServidor } from '../src/settings.js';
import { FEATURES_TOGGLEABLES, FEATURES_OCULTAS_POR_DEFECTO } from '../src/constants.js';
import { alerts } from '../src/calc.js';
import { viewMas } from '../src/views/mas.js';
import { reportesCompleto as viewReportes } from './helpers/reportes.js';
import { ajustesCard, guardarTodoAjustes } from '../src/views/shared.js';
import { seccionCodigosFalla, codigoFallaForm, guardarCodigoFalla } from '../src/forms/auto-extra.js';
import { driverForm } from '../src/forms/driver.js';
import { closeModal } from '../src/modal.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const ORIGINALES = JSON.parse(JSON.stringify(settings));
const DATOS = {
  desafiosMes: [{ id: 'x1', titulo: 'Desafío inventado', criterio: 'sin_multas' }],
  indiceSaludHistorial: [{ mes: '2026-11', score: 70 }],
  chequeosNegocio: [{ fecha: '2026-01-10', diagnostico: {} }],
  bitacoraDecisiones: [{ id: 'b1', titulo: 'Decisión inventada', fecha: '2026-10-01', revisarEl: '2026-12-01' }],
};
const copia = o => JSON.parse(JSON.stringify(o));
const guardados = () => copia(Object.fromEntries(Object.keys(DATOS).map(k => [k, settings[k]])));
let base;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 24, 12) });
  vi.spyOn(history, 'back').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear();
  Object.keys(settings).forEach(k => delete settings[k]);
  Object.assign(settings, copia(ORIGINALES), copia(DATOS));
  // Ajustes viejos: no existen las claves nuevas.
  delete settings.featuresOcultas; delete settings.featuresMostradas;
  S.profilesEnabled = false; S.profile = null; S.user = { id: 'u1', email: 'admin@ejemplo.com' };
  const datos = {
    cars: [{ id: 'c1', patente: 'AA111AA', tipo: 'alquiler', choferId: 'd1', inicio: '2026-11-02', monto: 100000, km: 1000 }],
    drivers: [{ id: 'd1', nombre: 'Chofer Inventado', tel: '' }],
    encuestas: [{ id: 'e1', choferId: 'd1', fecha: '2026-12-10', rating: 5 }],
  };
  Object.assign(S, { payments: [], depositos: [], gastos: [], mantenimientos: [], multas: [], siniestros: [], inspecciones: [], recordatorios: [], proveedores: [], repuestos: [], gastosrecurrentes: [], pendientes: {} }, datos);
  tocarDatos();
  base = usarBaseFalsa(datos);
  Object.assign(ui, { tab: 'mas', masView: '' });
  Object.assign(window, { render: () => {}, carForm: () => {}, setTabAuto: () => {} });
});
afterEach(() => {
  closeModal(true); vi.advanceTimersByTime(1000); vi.useRealTimers(); vi.restoreAllMocks(); setSb(null); S.user = null;
  Object.keys(settings).forEach(k => delete settings[k]);
  Object.assign(settings, copia(ORIGINALES));
});

const ficha = () => { driverForm('d1'); const h = document.getElementById('modal').innerHTML; closeModal(true); return h; };
const claves = () => { tocarDatos(); return alerts().map(a => a.key); };
// Qué se ve de cada función, en todos los lugares donde aparece.
const visibles = () => {
  const mas = viewMas(), rep = viewReportes(), av = claves();
  return {
    desafiosMenu: mas.includes('desafioMesForm()'),
    desafiosFicha: ficha().includes('Desafío inventado'),
    obd: seccionCodigosFalla(S.cars[0]).includes('leerOBD('),
    indiceSalud: rep.includes('Índice de salud de la flota'),
    encuestas: rep.includes('Satisfacción de choferes'),
    chequeoMenu: mas.includes('chequeoView()'),
    chequeoAviso: av.some(k => String(k).startsWith('sistema:chequeo:')),
    bitacoraMenu: mas.includes('bitacoraView()'),
    bitacoraAviso: av.includes('decision:b1'),
  };
};
const todas = v => Object.fromEntries(['desafiosMenu', 'desafiosFicha', 'obd', 'indiceSalud', 'encuestas', 'chequeoMenu', 'chequeoAviso', 'bitacoraMenu', 'bitacoraAviso'].map(k => [k, v]));
const abrirAjustes = () => { document.getElementById('app').innerHTML = ajustesCard(); };
const casilla = key => [...document.querySelectorAll('.a_feat')].find(el => el.value === key);
const marcar = async (keys, valor) => { abrirAjustes(); keys.forEach(k => { casilla(k).checked = valor; }); await guardarTodoAjustes(); };

describe('Funciones ocultas de fábrica', () => {
  it('con ajustes viejos no aparece ninguna, y abrir las pantallas no guarda ni cambia nada', () => {
    const antes = copia(settings);
    expect(visibles()).toEqual(todas(false));
    abrirAjustes();
    expect(copia(settings)).toEqual(antes);
    expect(localStorage.getItem('flota-settings')).toBe(null);
  });

  it('todas se pueden volver a mostrar: están en la lista de Ajustes, desmarcadas', () => {
    const lista = FEATURES_TOGGLEABLES.map(x => x[0]);
    abrirAjustes();
    FEATURES_OCULTAS_POR_DEFECTO.forEach(k => { expect(lista).toContain(k); expect(casilla(k).checked).toBe(false); });
    ['autoseguro', 'socios', 'adelantos', 'fab'].forEach(k => expect(casilla(k).checked).toBe(true));
  });

  it('al marcarlas en Ajustes aparecen con sus datos, y al desmarcarlas se ocultan sin borrarlos', async () => {
    await marcar(FEATURES_OCULTAS_POR_DEFECTO, true);
    expect(guardados()).toEqual(DATOS);
    expect(visibles()).toEqual(todas(true));
    const conDatos = guardados();
    await marcar(FEATURES_OCULTAS_POR_DEFECTO, false);
    expect(visibles()).toEqual(todas(false));
    expect(guardados()).toEqual(conDatos);
  });

  it('se puede mostrar una sola, y guardar otro ajuste no la vuelve a ocultar', async () => {
    await marcar(['encuestas'], true);
    abrirAjustes(); document.getElementById('a_warn').value = '9';
    await guardarTodoAjustes();
    expect(settings.avisoWarn).toBe(9);
    expect(visibles()).toEqual({ ...todas(false), encuestas: true });
  });

  it('las demás funciones siguen con la regla de antes', async () => {
    expect(featureOculta('autoseguro')).toBe(false);
    await marcar(['autoseguro'], false);
    expect(featureOculta('autoseguro')).toBe(true);
    expect(settings.featuresMostradas).toEqual([]);
  });

  it('lo que el administrador vuelve a mostrar vale para todos los usuarios', async () => {
    expect(SYNC_KEYS).toContain('featuresMostradas');
    const respuesta = { data: { data: { featuresMostradas: ['obd'] } } };
    setSb({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => respuesta }) }) }) });
    await cargarSettingsServidor();
    expect(featureOculta('obd')).toBe(false);
    expect(featureOculta('desafios')).toBe(true);
  });
});

describe('Lo que tiene que seguir andando', () => {
  it('la carga manual del código de falla', async () => {
    expect(seccionCodigosFalla(S.cars[0])).toContain("codigoFallaForm('c1')");
    codigoFallaForm('c1');
    document.getElementById('cf_codigo').value = 'p0171';
    await guardarCodigoFalla('c1');
    const c = S.cars.find(x => x.id === 'c1');
    expect(c.codigosFalla).toHaveLength(1);
    expect(c.codigosFalla[0]).toMatchObject({ codigo: 'P0171', origen: 'manual' });
    expect(seccionCodigosFalla(c)).toContain('P0171');
  });

  it('el índice de salud oculto no guarda historial; mostrado, sí', async () => {
    viewReportes();
    expect(settings.indiceSaludHistorial).toEqual(DATOS.indiceSaludHistorial);
    await marcar(['indiceSalud'], true);
    viewReportes();
    expect(settings.indiceSaludHistorial.map(x => x.mes)).toEqual(['2026-11', '2026-12']);
  });

  it('los pesos del índice se editan solo si se muestra, y ocultos conservan su valor', async () => {
    settings.pesoIndiceAlDia = 55;
    await marcar(['indiceSalud'], true);
    expect(settings.pesoIndiceAlDia).toBe(55);
    abrirAjustes(); document.getElementById('a_pesoAlDia').value = '60';
    await guardarTodoAjustes();
    expect(settings.pesoIndiceAlDia).toBe(60);
  });

  it('las encuestas del chofer se ven en su ficha solo si se muestran, y ocultarlas no las borra', async () => {
    S.encuestas[0].comentario = 'Comentario inventado';
    const antes = copia(S.encuestas);
    const oculta = ficha();
    expect(oculta).not.toContain('Encuestas de satisfacción');
    expect(oculta).not.toContain('Comentario inventado');
    // El resto de la pestaña Historial sigue estando.
    expect(oculta).toContain('Llamados y comunicaciones');
    expect(oculta).toContain('Documentación legal');
    await marcar(['encuestas'], true);
    expect(ficha()).toContain('Encuestas de satisfacción');
    expect(ficha()).toContain('Comentario inventado');
    await marcar(['encuestas'], false);
    expect(ficha()).not.toContain('Encuestas de satisfacción');
    expect(S.encuestas).toEqual(antes);
  });
});
