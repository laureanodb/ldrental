// Ajustes: lo básico a la vista y el resto en grupos cerrados, sin sacar campos ni cambiar lo que se guarda. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { PANEL_KPIS, FEATURES_TOGGLEABLES } from '../src/constants.js';
import { ajustesCard, guardarTodoAjustes } from '../src/views/shared.js';
import { marcarAjustesCambiados, olvidarCambiosAjustes } from '../src/ajustes-cambios.js';
import { recordarGrupo } from '../src/forms/grupos.js';
import { activarModoConsulta, desactivarModoConsulta } from '../src/consulta.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const ORIGINALES = JSON.parse(JSON.stringify(settings));
const A_LA_VISTA = ['a_avisosErrores', 'a_companyName', 'a_companyPhone', 'logoIn', 'a_tipoDolar', 'a_dolarPrecio', 'a_dolarManual',
  'a_pagoAlias', 'a_pagoCbu', 'a_pagoTitular', 'a_pagoCuit', 'a_pagoBanco', 'a_pagoNota'];
const PLEGADOS = {
  limites: ['a_warn', 'a_soft', 'a_depPct', 'a_multaUmbral', 'a_multaPlazo', 'a_kmSemana', 'a_fotoDias', 'a_bonoSemanas', 'a_riesgoSemanas', 'a_multaRecargo',
    'a_puntosLimite', 'a_autoParadoDias', 'a_cobroEdicionDias', 'a_recargoAtraso', 'a_bloqueoMin', 'a_almacenamientoMB', 'a_vigenciaAlquiler', 'a_vigenciaFinanciado',
    'a_autoseguroCosto', 'a_autoseguroUmbral', 'a_pesoAlDia', 'a_pesoUrgentes', 'a_pesoUtilizacion'],
  accesos: ['a_fab0', 'a_fab1', 'a_fab2'],
  emergencia: ['a_telEmergencia', 'a_protocoloEmergencia'],
  consulta: ['a_consultaHoras'],
};
const TITULOS = ['Avisos y límites de la flota', 'Indicadores de Inicio', 'Funciones opcionales', 'Accesos rápidos', 'En este dispositivo', 'Protocolo de emergencia', 'Modo solo consulta'];
const app = () => document.getElementById('app');
// happy-dom no respeta la opción con "selected" de la tercera en adelante: se elige acá, como hace el navegador.
const abrir = () => {
  app().innerHTML = ajustesCard();
  app().querySelectorAll('select').forEach(s => { const o = s.querySelector('option[selected]'); if (o) s.value = o.getAttribute('value'); });
  return app();
};
const grupos = () => [...app().querySelectorAll('details')];
const titulos = () => grupos().map(g => g.querySelector('summary').textContent);
const grupoDe = el => el.closest('details') && el.closest('details').dataset.grupo;
const rol = r => { S.profilesEnabled = true; S.profile = { rol: r, activo: true }; };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2027, 0, 15, 12) });
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear();
  S.user = { id: 'u1', email: 'admin@ejemplo.com' }; rol('admin');
  usarBaseFalsa({ app_settings: [{ id: 'main' }] });
  Object.assign(ui, { tab: 'mas', masView: 'ajustes' });
  settings.featuresMostradas = ['indiceSalud']; // para que estén también los pesos del índice
});
afterEach(async () => {
  desactivarModoConsulta(); olvidarCambiosAjustes(); await vi.advanceTimersByTimeAsync(500);
  vi.useRealTimers(); setSb(null);
  S.user = null; S.profilesEnabled = false; S.profile = null; Object.assign(ui, { tab: 'panel', masView: '' });
  Object.keys(settings).forEach(k => delete settings[k]); Object.assign(settings, JSON.parse(JSON.stringify(ORIGINALES)));
});

describe('Ajustes: lo básico a la vista', () => {
  it('copia de seguridad, avisos, empresa, dólar y datos de pago están fuera de los grupos', () => {
    abrir();
    A_LA_VISTA.forEach(id => { const el = document.getElementById(id); expect([id, el && grupoDe(el)]).toEqual([id, null]); });
    expect(app().querySelector('[onclick="goMas(\'backup\')"]').closest('details')).toBeNull();
    expect(document.getElementById('aj_bar').closest('details')).toBeNull();
  });
  it('lo demás está en grupos cerrados, con todos sus campos', () => {
    abrir();
    expect(titulos()).toEqual(TITULOS);
    expect(grupos().some(g => g.open)).toBe(false);
    Object.entries(PLEGADOS).forEach(([k, ids]) => ids.forEach(id => { const el = document.getElementById(id); expect([id, el && grupoDe(el)]).toEqual([id, 'ajustes:' + k]); }));
    const deClase = (c, k) => { const L = [...app().querySelectorAll(c)]; L.forEach(el => expect(grupoDe(el)).toBe('ajustes:' + k)); return L.map(el => el.value); };
    expect(deClase('.a_kpi', 'indicadores')).toEqual(PANEL_KPIS.map(x => x[0]));
    expect(deClase('.a_feat', 'funciones')).toEqual(FEATURES_TOGGLEABLES.map(x => x[0]));
  });
  it('no falta ni se repite ningún campo', () => {
    abrir();
    const ids = [...app().querySelectorAll('input[id],select[id],textarea[id]')].map(el => el.id);
    expect(ids.slice().sort()).toEqual([...A_LA_VISTA, ...Object.values(PLEGADOS).flat()].sort());
  });
  it('un grupo abierto sigue abierto si la pantalla se redibuja', () => {
    abrir(); const g = grupos()[0]; g.open = true; recordarGrupo(g);
    abrir(); expect(grupos()[0].open).toBe(true);
    const otra = grupos()[0]; otra.open = false; recordarGrupo(otra);
    abrir(); expect(grupos()[0].open).toBe(false);
  });
});

describe('Ajustes: guardar', () => {
  it('con los grupos cerrados guarda los valores que ya estaban y el que se cambió', async () => {
    const valores = { avisoWarn: 7, avisoSoft: 21, depositoAvisoPct: 33, multaUmbral: 4321, multaPlazoDias: 12, kmSemanaEsperado: 987, fotoControlDias: 9, bonoSemanas: 5, riesgoSemanas: 6,
      multaRecargoPct: 13, puntosLimite: 8, autoParadoDias: 11, cobroEdicionDias: 14, recargoAtrasoSugerido: 17000, bloqueoMinutos: 0, almacenamientoAvisoMB: 444, vigenciaContratoAlquilerMeses: 10,
      vigenciaContratoFinanciadoMeses: 20, autoseguroCostoEstimadoMensual: 5000, autoseguroUmbralAviso: 6000, pesoIndiceAlDia: 41, pesoIndiceUrgentes: 31, pesoIndiceUtilizacion: 28,
      panelKpis: [PANEL_KPIS[1][0]], protocoloEmergencia: 'Paso inventado' };
    Object.assign(settings, JSON.parse(JSON.stringify(valores)));
    const accesos = ['chofer', 'gasto', 'cobro']; settings.fabAcciones = accesos.slice();
    abrir();
    const nombre = document.getElementById('a_companyName'); nombre.value = 'Flota Inventada'; marcarAjustesCambiados({ target: nombre });
    await guardarTodoAjustes();
    expect(settings).toMatchObject({ ...valores, companyName: 'Flota Inventada', fabAcciones: accesos, featuresMostradas: ['indiceSalud'] });
  });
  it('lo que se cambia adentro de un grupo también se guarda', async () => {
    abrir();
    const el = document.getElementById('a_multaPlazo'); el.value = '19'; marcarAjustesCambiados({ target: el });
    expect(document.getElementById('aj_bar').style.display).toBe('');
    await guardarTodoAjustes();
    expect(settings.multaPlazoDias).toBe(19);
  });
});

describe('Ajustes: permisos', () => {
  it.each(['supervisor', 'empleado', 'lectura'])('%s ve solo lo que veía antes', r => {
    rol(r); abrir();
    expect(titulos()).toEqual(['Avisos de vencimientos', 'Indicadores de Inicio', 'En este dispositivo']);
    expect([...app().querySelectorAll('input[id],select[id],textarea[id]')].map(el => el.id)).toEqual(['a_warn', 'a_soft']);
    expect(app().querySelectorAll('.a_kpi').length).toBe(PANEL_KPIS.length);
    expect(app().querySelector('.a_feat')).toBeNull();
    expect(app().textContent).not.toContain('Copia de seguridad');
    expect(app().textContent).not.toContain('Modo solo consulta');
  });
  it('el modo solo consulta activado queda a la vista para poder apagarlo', () => {
    activarModoConsulta(1); abrir();
    const b = app().querySelectorAll('[onclick="desactivarModoConsultaUI()"]');
    expect(b).toHaveLength(1); expect(b[0].closest('details')).toBeNull();
    expect(titulos()).not.toContain('Modo solo consulta');
  });
});
