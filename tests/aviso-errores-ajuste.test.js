// Interruptor "Avisarme cuando algo falla" en Ajustes: apagado de fábrica, y solo lo ve y lo cambia un administrador.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, ui, setSb } from '../src/state.js';
import { settings, saveSettings, cargarSettingsServidor, SYNC_KEYS } from '../src/settings.js';
import { nombresAjustes } from '../src/settings-juntar.js';
import { ajustesCard, guardarTodoAjustes } from '../src/views/shared.js';
import { marcarAjustesCambiados, olvidarCambiosAjustes } from '../src/ajustes-cambios.js';
import { activarModoConsulta, desactivarModoConsulta } from '../src/consulta.js';
import { avisosEncendidos } from '../supabase/functions/_shared/aviso-errores.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const ORIGINALES = JSON.parse(JSON.stringify(settings));
let base;
const rol = r => { S.profilesEnabled = true; S.profile = { rol: r, activo: true }; };
const enServidor = () => base.filas('app_settings').find(x => x.id === 'main');
const pasar = () => vi.advanceTimersByTimeAsync(500);
const casilla = () => document.getElementById('a_avisosErrores');
const abrir = () => { document.getElementById('app').innerHTML = ajustesCard(); return casilla(); };
const marcar = async v => { const el = abrir(); el.checked = v; marcarAjustesCambiados({ target: el }); await guardarTodoAjustes(); await pasar(); };
const conectar = async main => { base = usarBaseFalsa({ app_settings: [{ id: 'main', companyName: 'Flota Prueba', ...main }] }); await cargarSettingsServidor(); await pasar(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2027, 0, 15, 12) });
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  localStorage.clear();
  S.user = { id: 'u1', email: 'admin@ejemplo.com' }; rol('admin');
  Object.assign(ui, { tab: 'mas', masView: 'ajustes' });
  await conectar();
});
afterEach(async () => {
  desactivarModoConsulta(); olvidarCambiosAjustes(); await pasar();
  vi.useRealTimers(); setSb(null);
  S.user = null; S.profilesEnabled = false; S.profile = null; Object.assign(ui, { tab: 'panel', masView: '' });
  Object.keys(settings).forEach(k => delete settings[k]); Object.assign(settings, JSON.parse(JSON.stringify(ORIGINALES)));
});

describe('interruptor de avisos de errores', () => {
  it('viene apagado, y dice a quién le llegan', () => {
    expect(ORIGINALES.avisosErrores).toBeUndefined();
    expect(abrir().checked).toBe(false);
    expect(document.getElementById('app').textContent).toMatch(/Avisarme cuando algo falla.*administradores activos que tengan activadas las notificaciones push en su dispositivo/);
  });
  it('el administrador lo enciende y lo apaga, y queda compartido', async () => {
    expect(SYNC_KEYS).toContain('avisosErrores');
    await marcar(true);
    expect(avisosEncendidos(enServidor())).toBe(true);
    expect(abrir().checked).toBe(true);
    await marcar(false);
    expect(enServidor().avisosErrores).toBe('apagado');
    expect(abrir().checked).toBe(false);
  });
  it('guardar otro ajuste no lo prende ni lo apaga', async () => {
    abrir();
    const nombre = document.getElementById('a_companyName'); nombre.value = 'Otra Flota'; marcarAjustesCambiados({ target: nombre });
    await guardarTodoAjustes(); await pasar();
    expect(enServidor().companyName).toBe('Otra Flota');
    expect(enServidor()).not.toHaveProperty('avisosErrores');
  });
  it.each(['supervisor', 'empleado', 'lectura'])('%s no lo ve ni lo puede guardar', async r => {
    await conectar({ avisosErrores: 'apagado' });
    rol(r);
    expect(abrir()).toBe(null);
    saveSettings({ avisosErrores: 'encendido', notaInterna: 'nota nueva' }); await pasar();
    expect(settings.avisosErrores).toBe('apagado');
    expect(enServidor().avisosErrores).toBe('apagado');
    // Lo demás se guarda como siempre (menos el de solo lectura, que no guarda nada).
    expect(enServidor().notaInterna).toBe(r === 'lectura' ? undefined : 'nota nueva');
  });
  it('un valor viejo en el celular de otro usuario no lo vuelve a crear en el servidor', async () => {
    rol('empleado'); settings.avisosErrores = 'encendido';
    saveSettings({ notaInterna: 'nota nueva' }); await pasar();
    expect(enServidor().notaInterna).toBe('nota nueva');
    expect(enServidor()).not.toHaveProperty('avisosErrores');
  });
  it('en modo consulta se ve pero no se cambia', async () => {
    activarModoConsulta(1);
    expect(abrir().disabled).toBe(true);
    await marcar(true);
    expect(avisosEncendidos(settings)).toBe(false);
    expect(enServidor()).not.toHaveProperty('avisosErrores');
  });
  it('tiene nombre propio en los avisos de choque', () => {
    expect(nombresAjustes(['avisosErrores'])).toBe('avisos cuando algo falla');
  });
});
