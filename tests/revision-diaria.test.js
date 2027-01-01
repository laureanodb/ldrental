// La revisión diaria de "Para corregir": corre sola una vez por día para el administrador, muestra el resultado y lo
// nuevo, y no cambia datos. Datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb, ui } from '../src/state.js';
import { tocarDatos } from '../src/memo.js';
import { settings } from '../src/settings.js';
import { COLS } from '../src/constants.js';
import { start, stop } from '../src/session.js';
import { CLAVE_REVISION, clavesDeAviso, leerRevision } from '../src/revision-diaria.js';
import { cancelarRevisionDiaria, programarRevisionDiaria, revisionDiaria, resumenParaCorregir, viewParaCorregir } from '../src/forms/para-corregir-ui.js';
import { viewPanel } from '../src/views/panel.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';

const poner = datos => { COLS.forEach(k => { S[k] = datos[k] || []; }); tocarDatos(); };
const conRol = rol => { S.profilesEnabled = true; S.profile = { rol, activo: true }; };
const dia = d => vi.setSystemTime(new Date(2026, 11, d, 12));
const pantalla = () => { const d = document.createElement('div'); d.innerHTML = viewParaCorregir(); return d; };
const tarjeta = () => { const t = pantalla().querySelector('#pc_revision'); return t ? t.textContent : null; };
const marcados = () => [...pantalla().querySelectorAll('details > div')]
  .filter(x => [...x.querySelectorAll('.badge')].some(b => b.textContent === 'Nuevo')).map(x => x.querySelector('b').textContent);

// Un contrato sin fecha de inicio (plata), un auto sin vencimiento del seguro y fichas incompletas.
const autoA = { id: 'a', patente: 'AA111AA', tipo: 'alquiler', choferId: 'ana', inicio: '', monto: 100000 };
const cobroHuerfano = { id: 'p1', carId: 'borrado', choferId: 'ana', tipo: 'alquiler', monto: 100, fecha: '2026-12-02' };
const flota = () => ({ cars: [{ ...autoA }], drivers: [{ id: 'ana', nombre: 'Ana Prueba' }], payments: [] });

let antes;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); dia(23);
  localStorage.clear(); sessionStorage.clear();
  document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="modal"></div><div id="modal2"></div>';
  antes = { featuresMostradas: settings.featuresMostradas, featuresOcultas: settings.featuresOcultas };
  settings.featuresMostradas = []; settings.featuresOcultas = [];
  S.user = { id: 'u', email: 'prueba@ejemplo.com' }; S.ready = true; S.pendientes = { gastos: [], mantenimientos: [] };
  Object.assign(ui, { tab: 'panel', masView: '', pcGrupos: undefined });
  conRol('admin'); poner(flota());
});
afterEach(() => {
  cancelarRevisionDiaria(); Object.assign(settings, antes); vi.useRealTimers(); setSb(null);
  S.user = null; S.ready = false; S.profilesEnabled = false; S.profile = null; poner({});
  localStorage.clear(); sessionStorage.clear();
});

describe('cuándo corre', () => {
  it('una vez por día para el administrador, y de nuevo al día siguiente', () => {
    expect(revisionDiaria()).toBe(true);
    const r = leerRevision(), guardado = localStorage.getItem(CLAVE_REVISION);
    expect(r.fecha).toBe('2026-12-23');
    expect(r.cuentas.plata).toBeGreaterThan(0);
    expect(r.cuentas.plata + r.cuentas.revisar + r.cuentas.completar).toBe(r.cuentas.corregir + r.cuentas.fichas);
    S.payments.push({ ...cobroHuerfano }); tocarDatos();
    expect(revisionDiaria()).toBe(false);
    expect(localStorage.getItem(CLAVE_REVISION)).toBe(guardado);
    dia(24);
    expect(revisionDiaria()).toBe(true);
    expect(leerRevision()).toMatchObject({ fecha: '2026-12-24', anterior: '2026-12-23' });
  });
  it('no corre ni se muestra para los demás roles', () => {
    ['supervisor', 'empleado', 'lectura'].forEach(rol => {
      conRol(rol);
      expect(revisionDiaria()).toBe(false);
      const dibujar = vi.fn(); programarRevisionDiaria(dibujar); vi.advanceTimersByTime(10000);
      expect(dibujar).not.toHaveBeenCalled(); expect(localStorage.getItem(CLAVE_REVISION)).toBeNull();
    });
    conRol('admin'); revisionDiaria(); expect(tarjeta()).not.toBeNull();
    // En el mismo celular entra otro usuario.
    conRol('empleado');
    expect(tarjeta()).toBeNull(); expect(resumenParaCorregir().revisado).toBe('');
  });
  it('en modo práctica no corre: son datos de ejemplo', () => {
    sessionStorage.setItem('ld-practica', '1');
    expect(revisionDiaria()).toBe(false); expect(localStorage.getItem(CLAVE_REVISION)).toBeNull();
  });
  it('no frena la apertura: espera, corre una sola vez y después redibuja', () => {
    const dibujar = vi.fn();
    programarRevisionDiaria(dibujar); programarRevisionDiaria(dibujar);
    expect(leerRevision()).toBeNull();
    vi.advanceTimersByTime(10000);
    expect(leerRevision().fecha).toBe('2026-12-23'); expect(dibujar).toHaveBeenCalledTimes(1);
    programarRevisionDiaria(dibujar); vi.advanceTimersByTime(10000);
    expect(dibujar).toHaveBeenCalledTimes(1);
  });
  it('si está en otra pantalla, corre sin redibujarla; si se cancela al cerrar la sesión, no corre', () => {
    const dibujar = vi.fn(); ui.tab = 'autos';
    programarRevisionDiaria(dibujar); cancelarRevisionDiaria(); vi.advanceTimersByTime(10000);
    expect(leerRevision()).toBeNull();
    programarRevisionDiaria(dibujar); vi.advanceTimersByTime(10000);
    expect(leerRevision()).not.toBeNull(); expect(dibujar).not.toHaveBeenCalled();
  });
});

describe('al abrir la app', () => {
  const abrir = async (rol, preparar = () => {}) => {
    poner({}); S.ready = false;
    const base = usarBaseFalsa(flota()); preparar(base);
    // El rol se lee de profiles, que no tiene la forma { id, data } de las demás tablas.
    const from = base.cliente.from, perfil = { data: { id: 'u', rol, activo: true }, error: null };
    base.cliente.from = t => (t === 'profiles' ? { select: () => ({ eq: () => ({ maybeSingle: async () => perfil }) }) } : from(t));
    window.render = () => {};
    start();
    for (let i = 0; i < 60; i++) await vi.advanceTimersByTimeAsync(100);
    return base;
  };
  afterEach(() => { stop(); });
  it('el administrador la tiene hecha y la ve en el Panel, sin cambiar datos', async () => {
    const base = await abrir('admin');
    expect(leerRevision()).toMatchObject({ fecha: '2026-12-23', anterior: '' });
    // Sin la conexión configurada (tests), render() no dibuja el Panel: se mira la vista.
    expect(viewPanel()).toContain('revisado hoy');
    expect(base.pedidos().filter(p => p.op !== 'select' && COLS.includes(p.tabla))).toEqual([]);
  });
  it('un operador no', async () => {
    await abrir('empleado');
    expect(S.ready).toBe(true); expect(leerRevision()).toBeNull();
  });
  it('si una tabla no se pudo leer no corre: los avisos serían falsos', async () => {
    await abrir('admin', b => b.fallar('drivers', 'error del servidor'));
    expect(S.ready).toBe(true); expect(leerRevision()).toBeNull();
  });
});

describe('qué muestra', () => {
  it('el resultado de hoy; la primera vez no marca nada como nuevo', () => {
    expect(tarjeta()).toBeNull();
    revisionDiaria();
    const { corregir, plata } = leerRevision().cuentas;
    expect(tarjeta()).toContain('Revisión de hoy: ' + corregir + ' para corregir, ' + plata + (plata === 1 ? ' cambia' : ' cambian') + ' las cuentas de plata');
    expect(tarjeta()).toContain('primera revisión'); expect(marcados()).toEqual([]);
    expect(viewPanel()).toContain('revisado hoy'); expect(resumenParaCorregir().nuevos).toBe('');
  });
  it('marca los avisos nuevos desde la revisión anterior, en la lista y en el Panel', () => {
    revisionDiaria(); dia(26);
    S.payments.push({ ...cobroHuerfano }); tocarDatos();
    revisionDiaria();
    expect(tarjeta()).toContain('1 aviso nuevo desde la revisión del 23/12/2026');
    expect(marcados()).toEqual(['Cobro · Ana Prueba']);
    expect(viewPanel()).toContain('1 aviso nuevo desde el 23/12/2026');
    // Al corregirlo deja de figurar, y se ve cuánto queda.
    S.payments = []; tocarDatos();
    expect(tarjeta()).toContain('No hay avisos nuevos'); expect(tarjeta()).toContain('Ahora: ');
    expect(viewPanel()).not.toContain('aviso nuevo');
  });
  it('sin cambios no hay nada nuevo, y completar un dato o cambiar un monto tampoco lo es', () => {
    S.payments.push({ ...cobroHuerfano }); tocarDatos();
    revisionDiaria(); dia(24); revisionDiaria();
    expect(tarjeta()).toContain('No hay avisos nuevos desde la revisión del 23/12/2026');
    S.cars[0] = { ...S.cars[0], costoCompra: 5000000 }; S.payments[0] = { ...cobroHuerfano, monto: 250000 }; tocarDatos();
    dia(25); revisionDiaria();
    expect(leerRevision().nuevas).toEqual([]); expect(marcados()).toEqual([]);
  });
  it('las multas que dejan de ser recientes y otro mes sin cargar no hacen nuevo un aviso', () => {
    const k = (tipo, detalle) => clavesDeAviso({ tipo, entidad: 'car', id: 'a', detalle });
    const multas = t => k('contratos', 'figura Alquilado sin chofer pero tiene ' + t + ': ¿está alquilado?');
    expect(multas('2 multas recientes (01/12/2026)')).toEqual(multas('una multa reciente (05/12/2026)'));
    expect(k('gastos', 'Seguro: falta octubre')).toEqual(k('gastos', 'Seguro: faltan 2 meses: octubre'));
    expect(k('gastos', 'Seguro: falta octubre')).not.toEqual(k('gastos', 'Patente: falta octubre'));
  });
  // Lo que pasó el 31/12: la revisión del día corrió con la versión anterior y después la app sumó los temas GNC y licencia.
  it('un tema que la app empezó a revisar después de la revisión del día cuenta como nuevo, sin reescribir lo guardado', () => {
    dia(30); revisionDiaria(); dia(31); revisionDiaria();
    const r = leerRevision(), total = r.cuentas.corregir, eraLicencia = k => k.startsWith('licencia|');
    expect(r.claves.some(eraLicencia)).toBe(true);
    const guardado = JSON.stringify({ ...r, claves: r.claves.filter(k => !eraLicencia(k)), cuentas: { ...r.cuentas, corregir: total - 1, revisar: r.cuentas.revisar - 1 } });
    localStorage.setItem(CLAVE_REVISION, guardado);
    const t = tarjeta();
    expect(t).toContain('Ahora: ' + total + ' para corregir'); expect(t).toContain('Revisión de hoy: ' + (total - 1) + ' para corregir');
    expect(t).toContain('Después de la revisión de hoy se sumó 1, porque cambió algún dato o porque la app empezó a revisar algo más.');
    expect(t).toContain('1 aviso nuevo desde la revisión del 30/12/2026'); expect(t).not.toContain('No hay avisos nuevos');
    expect(marcados()).toEqual(['Ana Prueba']); expect(resumenParaCorregir()).toMatchObject({ n: total, nuevos: '1 aviso nuevo desde el 30/12/2026' });
    expect(localStorage.getItem(CLAVE_REVISION)).toBe(guardado);
    // Al otro día sigue siendo nuevo, ahora contra la revisión del 31; al siguiente, ya no.
    vi.setSystemTime(new Date(2027, 0, 1, 12)); revisionDiaria();
    expect(tarjeta()).toContain('1 aviso nuevo desde la revisión del 31/12/2026'); expect(tarjeta()).not.toContain('Ahora: ');
    vi.setSystemTime(new Date(2027, 0, 2, 12)); revisionDiaria();
    expect(tarjeta()).toContain('No hay avisos nuevos desde la revisión del 01/01/2027');
  });
  it('lo que aparece y lo que se corrige después de la revisión se cuenta aparte, y los números cierran', () => {
    S.payments.push({ ...cobroHuerfano }); tocarDatos(); revisionDiaria();
    const antesN = leerRevision().cuentas.corregir;
    S.payments = [{ ...cobroHuerfano, id: 'p2' }, { ...cobroHuerfano, id: 'p3' }]; tocarDatos();
    const t = tarjeta();
    expect(t).toContain('Ahora: ' + (antesN + 1) + ' para corregir'); expect(t).toContain('se sumaron 2,');
    expect(t).toContain('1 de los que había en la revisión de hoy ya no está.');
    // Hubo una sola revisión: son nuevos desde esa.
    expect(t).toContain('2 avisos nuevos desde la revisión del 23/12/2026'); expect(t).not.toContain('primera revisión');
  });
  it('si hoy todavía no corrió, dice de qué día es', () => {
    revisionDiaria(); dia(24);
    expect(tarjeta()).toContain('Última revisión (23/12/2026)'); expect(tarjeta()).not.toContain('Revisión de hoy');
    expect(viewPanel()).toContain('última revisión: 23/12/2026');
  });
  it('lo guardado roto no rompe la pantalla', () => {
    ['roto', '5', JSON.stringify({ fecha: '2026-12-23' })].forEach(v => {
      localStorage.setItem(CLAVE_REVISION, v);
      expect(tarjeta()).toBeNull(); expect(() => viewPanel()).not.toThrow();
    });
    expect(revisionDiaria()).toBe(true);
  });
});

it('no modifica datos ni le pide nada a la base', () => {
  const base = usarBaseFalsa({}), foto = () => JSON.stringify([COLS.map(k => S[k]), settings]), previo = foto();
  revisionDiaria(); viewParaCorregir(); viewPanel(); dia(24); revisionDiaria(); viewParaCorregir();
  expect(foto()).toBe(previo); expect(base.pedidos()).toEqual([]);
});
