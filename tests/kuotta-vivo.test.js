// Kuotta en vivo: la función kuotta-autos (código real, con Kuotta simulado) y lo que muestra la app. Datos inventados.
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { tocarDatos } from '../src/memo.js';
import { closeModal } from '../src/modal.js';
import { listAutos } from '../src/views/autos.js';
import { carForm, editarFichaAuto } from '../src/forms/car.js';
import { rankingFinanciacionesView } from '../src/forms/financiados-ui.js';
import { rentabilidadAuto } from '../src/calc.js';
import { entradasDePatente, limpiarAutoKuotta } from '../supabase/functions/_shared/kuotta-vivo.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion } from './helpers/funciones.js';

const CLAVE = 'clave-inventada-de-kuotta';
const entrada = o => ({ id: 'k1', patente: 'AA111AA', moneda: 'USD', totalFinanciado: 7000, cobrado: 2100, saldo: 4900, cuotasPagas: 30, cuotasTotal: 100, proximaCuota: { fecha: '2026-12-28', monto: 70 }, atrasado: false, diasAtraso: 0, actualizadoEn: '2026-12-22T14:30:00Z', ...o });
const EN_PESOS = entrada({ id: 'k2', moneda: 'ARS', totalFinanciado: 900000, cobrado: 300000, saldo: 600000, cuotasPagas: 1, cuotasTotal: 3, proximaCuota: { fecha: '2026-12-10', monto: 300000 }, atrasado: true, diasAtraso: 12 });
const CUENTA = entrada({ id: 'k3', totalFinanciado: 5000, cobrado: 1000, saldo: 4000, cuotasPagas: null, cuotasTotal: null, proximaCuota: null });
const AHORA = new Date('2026-12-22T15:00:00Z');

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('la función kuotta-autos', () => {
  const armar = ({ rol = 'admin', activo = true, sesion = true, perfil = true, autos = [entrada()], ...o } = {}) => cargarFuncion('kuotta-autos', { profiles: perfil ? [{ id: 'u1', rol, activo }] : [] }, {
    usuario: sesion ? { id: 'u1', email: 'prueba@ejemplo.com' } : null, secrets: { KUOTTA_LD_API_KEY: CLAVE }, kuotta: () => ({ body: { autos } }), ...o,
  });
  const pedir = async f => { const r = await f.pedir('http://f/', { method: 'POST', clave: 'Bearer sesion', body: {} }); return { r, estado: f.estados.at(-1) }; };
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: AHORA }); });

  it('sin sesión responde 401 y no le pregunta a Kuotta', async () => {
    const f = armar({ sesion: false }); expect((await pedir(f)).estado).toBe(401); expect(f.pedidosKuotta).toHaveLength(0);
  });
  it.each([['empleado', { rol: 'empleado' }], ['solo lectura', { rol: 'lectura' }], ['administrador inactivo', { activo: false }], ['sin perfil', { perfil: false }]])('%s: 403 y no le pregunta a Kuotta', async (_, o) => {
    const f = armar(o), { r, estado } = await pedir(f);
    expect(estado).toBe(403); expect(r).not.toHaveProperty('autos'); expect(f.pedidosKuotta).toHaveLength(0);
  });
  it.each(['admin', 'supervisor'])('%s recibe los autos; la clave va solo en el pedido a Kuotta', async rol => {
    const f = armar({ rol, autos: [entrada({ otroCampo: 'no va' })] }), { r, estado } = await pedir(f);
    expect(estado).toBe(200);
    expect(r).toEqual({ ok: true, autos: [entrada()], consultadoEn: AHORA.toISOString(), viejo: false });
    expect(f.pedidosKuotta).toEqual([{ url: 'https://app.kuotta.com.ar/api/externo/ld-rental/autos', method: 'GET', headers: expect.objectContaining({ Authorization: 'Bearer ' + CLAVE }) }]);
    expect(JSON.stringify(r)).not.toContain(CLAVE);
  });
  it('solo acepta POST', async () => { const f = armar(); await f.pedir(); expect(f.estados).toEqual([405]); });
  it('sin la clave en el entorno, un error claro que no dice cómo se llama ni cuál es', async () => {
    const f = armar({ secrets: {} }), { r, estado } = await pedir(f);
    expect(estado).toBe(503); expect(r).toEqual({ ok: false, error: 'Falta configurar la conexión con Kuotta en Supabase' }); expect(f.pedidosKuotta).toHaveLength(0);
  });
  it.each([
    ['401', () => ({ status: 401, body: { error: 'clave ' + CLAVE } }), 'no aceptó la clave'],
    ['429', () => ({ status: 429, body: {} }), 'demasiados pedidos'],
    ['500', () => ({ status: 500, body: { error: CLAVE } }), 'error (500)'],
    ['un error de red que trae la clave', () => { throw new Error('Invalid header: Bearer ' + CLAVE); }, 'No se pudo conectar'],
    ['algo que no es JSON', () => ({}), 'no se entiende'],
    ['un JSON sin la lista', () => ({ body: { ok: true } }), 'no se entiende'],
  ])('si Kuotta responde %s, da un error controlado sin la clave', async (_, kuotta, texto) => {
    const { r, estado } = await pedir(armar({ kuotta }));
    expect(estado).toBe(502); expect(r.ok).toBe(false); expect(r.error).toContain(texto); expect(JSON.stringify(r)).not.toContain(CLAVE);
  });
  it('guarda la respuesta unos minutos, y los pedidos simultáneos comparten la consulta', async () => {
    const f = armar();
    await Promise.all([pedir(f), pedir(f), pedir(f)]); await pedir(f); expect(f.pedidosKuotta).toHaveLength(1);
    vi.setSystemTime(AHORA.getTime() + 4 * 60000); await pedir(f); expect(f.pedidosKuotta).toHaveLength(2);
  });
  it('lo guardado no se entrega a quien no puede verlo', async () => {
    const db = { profiles: [{ id: 'u1', rol: 'admin', activo: true }] };
    const f = cargarFuncion('kuotta-autos', db, { usuario: { id: 'u1' }, secrets: { KUOTTA_LD_API_KEY: CLAVE }, kuotta: () => ({ body: { autos: [entrada()] } }) });
    await pedir(f); db.profiles[0].rol = 'empleado';
    const { r, estado } = await pedir(f); expect(estado).toBe(403); expect(r).not.toHaveProperty('autos');
  });
  it.each([429, 500, 401])('si después Kuotta falla con %i, va la última respuesta buena marcada como vieja, sin insistir', async status => {
    let mal = false;
    const f = armar({ kuotta: () => (mal ? { status, body: {} } : { body: { autos: [entrada()] } }) });
    await pedir(f); mal = true; vi.setSystemTime(AHORA.getTime() + 4 * 60000);
    const { r, estado } = await pedir(f);
    expect(estado).toBe(200); expect(r).toMatchObject({ ok: true, viejo: true, autos: [entrada()], consultadoEn: AHORA.toISOString() }); expect(r.aviso).toBeTruthy();
    await pedir(f); expect(f.pedidosKuotta).toHaveLength(2);
    mal = false; vi.setSystemTime(AHORA.getTime() + 5 * 60000);
    expect((await pedir(f)).r.viejo).toBe(false);
  });
  it('sin datos anteriores, después de una falla también espera antes de volver a preguntar', async () => {
    const f = armar({ kuotta: () => ({ status: 429, body: {} }) });
    await pedir(f); await pedir(f); expect(f.pedidosKuotta).toHaveLength(1);
    vi.setSystemTime(AHORA.getTime() + 31000); await pedir(f); expect(f.pedidosKuotta).toHaveLength(2);
  });
  it('lista vacía, patente en dos monedas y cuenta corriente con nulls pasan tal cual', async () => {
    expect((await pedir(armar({ autos: [] }))).r).toMatchObject({ ok: true, autos: [] });
    expect((await pedir(armar({ autos: [entrada(), EN_PESOS, CUENTA] }))).r.autos).toEqual([entrada(), EN_PESOS, CUENTA]);
  });
  it('se publica pidiendo sesión', () => {
    expect(readFileSync('supabase/config.toml', 'utf8')).toMatch(/\[functions\.kuotta-autos\]\nverify_jwt = true/);
  });
});

describe('cruce por patente', () => {
  it('no importan mayúsculas, espacios ni guiones, y trae todas las entradas', () => {
    const L = [entrada({ patente: 'aa-111 aa' }), EN_PESOS, entrada({ patente: 'BB222BB' })];
    expect(entradasDePatente(L, 'AA 111-aa')).toEqual([L[0], L[1]]);
    expect(entradasDePatente(L, 'CC333CC')).toEqual([]); expect(entradasDePatente(null, 'AA111AA')).toEqual([]);
  });
  it('un auto sin patente no se cruza con una entrada sin patente', () => {
    expect(entradasDePatente([entrada({ patente: null })], undefined)).toEqual([]); expect(entradasDePatente([entrada({ patente: '' })], ' - ')).toEqual([]);
  });
  it('lo que no vino queda como "no se sabe", no como cero', () => {
    expect(limpiarAutoKuotta({ patente: 'AA111AA', cobrado: 0 })).toMatchObject({ cobrado: 0, saldo: null, cuotasPagas: null, proximaCuota: null, atrasado: false });
  });
});

describe('en la app', () => {
  const MANUAL = { cobrado: 2000, falta: 5000, moneda: 'USD', fecha: '2026-12-10', choferId: 'ana' };
  const el = id => document.getElementById(id);
  const limpio = s => s.replace(/\u00a0/g, ' ');
  const pestania = t => limpio(document.querySelector('#modal .tabpanel[data-tab="' + t + '"]').textContent);
  const lista = () => { el('list').innerHTML = listAutos(); return limpio(el('list').textContent); };
  const responde = (body, status = 200) => fetch.mockImplementation(async () => ({ ok: status < 300, status, json: async () => { if (body === undefined) throw new SyntaxError('no es JSON'); return body; } }));
  const autos = (...L) => ({ ok: true, autos: L, consultadoEn: '2026-12-22T15:00:00Z', viejo: false });
  const esperar = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  let base, n = 0, fetchOriginal;
  function cargar(o) {
    const cars = [{ id: 'a1', patente: 'aa 111-AA', tipo: 'financiado', choferId: 'ana', inicio: '2026-01-05', monto: 70, cuotas: 100, total: 7000, kuotta: MANUAL, ...o }, { id: 'a2', patente: 'BB222BB', tipo: 'alquiler', choferId: 'beto', inicio: '2026-11-02', monto: 300000 }];
    const D = { cars, drivers: [{ id: 'ana', nombre: 'Ana Prueba' }, { id: 'beto', nombre: 'Beto Prueba' }], payments: [], gastos: [], mantenimientos: [], repuestos: [], siniestros: [], multas: [], depositos: [] };
    Object.assign(S, JSON.parse(JSON.stringify(D))); tocarDatos(); base = usarBaseFalsa(D);
    base.cliente.auth.getSession = async () => ({ data: { session: { access_token: 'token-de-sesion' } } });
  }
  const abrir = async o => { cargar(o); carForm('a1'); await esperar(); };
  const comoRol = rol => { S.profilesEnabled = true; S.profile = { id: S.user.id, rol, activo: true }; };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: AHORA });
    vi.spyOn(history, 'back').mockImplementation(() => {});
    document.body.innerHTML = '<div id="app"></div><nav id="nav"></nav><div id="list"></div><div id="modal"></div><div id="modal2"></div><div id="toast"></div>';
    localStorage.clear(); sessionStorage.clear();
    fetchOriginal = globalThis.fetch; globalThis.fetch = vi.fn();
    S.user = { id: 'u' + (++n), email: 'admin@ejemplo.com' }; comoRol('admin'); // un usuario nuevo por prueba: empieza sin nada guardado
    Object.assign(settings, { mesesCerrados: [], papelera: [] });
    Object.assign(S, { inspecciones: [], recordatorios: [], sanciones: [], encuestas: [], proveedores: [], prospectos: [], gastosrecurrentes: [], pendientes: {} });
    window.render = vi.fn();
  });
  afterEach(() => { closeModal(true); vi.advanceTimersByTime(400); globalThis.fetch = fetchOriginal; setSb(null); S.user = null; S.profilesEnabled = false; S.profile = null; });

  it('en Contrato y en Plata muestra todo lo de Kuotta, y lo cargado a mano sigue abajo', async () => {
    responde(autos(entrada())); await abrir();
    ['contrato', 'plata'].forEach(t => {
      const x = pestania(t);
      expect(x).toContain('Kuotta en vivoEn dólaresTotal financiadoUS$ 7.000CobradoUS$ 2.100SaldoUS$ 4.900Cuotas pagas30 de 100Próxima cuota28/12/2026 · US$ 70Actualizado: 22/12/2026 11:30');
      expect(x).not.toContain('Atrasado'); expect(x).toContain('Cobrado en Kuotta (hasta el 10/12/2026)'); expect(x).toContain('cargado a mano desde Kuotta');
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, o] = fetch.mock.calls[0];
    expect(url).toMatch(/\/functions\/v1\/kuotta-autos$/); expect(o.headers.Authorization).toBe('Bearer token-de-sesion');
  });
  it('dos monedas van por separado, sin sumarse, y el atraso con sus días', async () => {
    responde(autos(entrada(), EN_PESOS)); await abrir();
    const x = pestania('plata');
    expect(x).toContain('En dólaresTotal financiadoUS$ 7.000'); expect(x).toContain('En pesosTotal financiado$ 900.000Cobrado$ 300.000Saldo$ 600.000Cuotas pagas1 de 3Cuota vencida más vieja10/12/2026 · $ 300.000EstadoAtrasado 12 días');
  });
  it('cuenta corriente: sin cuotas ni próxima cuota', async () => {
    responde(autos(CUENTA)); await abrir();
    const x = pestania('contrato').split('Totales de Kuotta')[0];
    expect(x).toContain('Cuotas pagascuenta corriente, sin cuotas'); expect(x).not.toContain('Próxima cuota'); expect(x).not.toMatch(/null|undefined|NaN/);
  });
  it.each([['la lista vacía', []], ['otra patente', [entrada({ patente: 'ZZ999ZZ' })]]])('con %s dice que no hay datos todavía', async (_, L) => {
    responde(autos(...L)); await abrir();
    expect(pestania('contrato')).toContain('Sin datos de Kuotta todavía'); expect(pestania('plata')).toContain('Cobrado en Kuotta (hasta el 10/12/2026)');
    expect(lista()).toContain('Sin datos de Kuotta todavía');
  });
  it('en la lista de Autos y en Rendimiento, un renglón por moneda, solo en los financiados', async () => {
    responde(autos(entrada(), EN_PESOS)); cargar();
    expect(lista()).toContain('Kuotta en vivo: buscando…'); await esperar();
    const uno = 'Kuotta en vivo: cobrado US$ 2.100 de US$ 7.000 · saldo US$ 4.900 · cuotas 30 de 100 · próxima cuota 28/12/2026 · US$ 70 · actualizado 22/12/2026 11:30';
    const x = limpio(el('list').textContent);
    expect(x).toContain(uno); expect(x).toContain('cuota vencida 10/12/2026 · $ 300.000 · atrasado 12 días'); expect(x).toContain('(cargado a mano desde Kuotta)');
    expect(el('list').querySelectorAll('[data-kuotta-vivo]')).toHaveLength(1);
    rankingFinanciacionesView(); expect(limpio(el('modal').textContent)).toContain(uno); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['la función no está publicada', () => responde({ message: 'not found' }, 404), 'falta publicar la función kuotta-autos'],
    ['el servidor da error', () => responde({ ok: false, error: 'Kuotta recibió demasiados pedidos' }, 502), 'Kuotta recibió demasiados pedidos'],
    ['la respuesta no se entiende', () => responde(undefined, 500), 'no respondió el servidor'],
    ['se corta la red', () => fetch.mockRejectedValue(new TypeError('Failed to fetch')), 'no hubo conexión'],
  ])('si %s, avisa en la tarjeta y queda lo cargado a mano', async (_, preparar, texto) => {
    preparar(); await abrir();
    const x = pestania('plata');
    expect(x).toContain('No se pudo consultar Kuotta (' + texto); expect(x).toContain('Falta cobrar en Kuotta (al 10/12/2026)'); expect(x).not.toContain('Sin datos de Kuotta');
    expect(el('toast').textContent).toBe(''); carForm('a1'); await esperar(); expect(fetch).toHaveBeenCalledTimes(1); // no insiste enseguida
  });
  it('sin internet no llama; al volver, sí', async () => {
    responde(autos(entrada())); cargar();
    let conectado = false; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => conectado });
    carForm('a1'); await esperar(); expect(fetch).not.toHaveBeenCalled(); expect(pestania('plata')).toContain('no hay internet');
    conectado = true; carForm('a1'); await esperar(); expect(pestania('plata')).toContain('US$ 2.100');
  });
  it('si falla después de haber andado, deja lo último y dice de cuándo es', async () => {
    responde(autos(entrada())); await abrir();
    responde({ ok: false, error: 'Kuotta respondió con un error (500)' }, 502); vi.setSystemTime(AHORA.getTime() + 5 * 60000);
    carForm('a1'); await esperar();
    const x = pestania('plata'); expect(x).toContain('US$ 2.100'); expect(x).toContain('Es lo último que informó Kuotta, del 22/12/2026 12:00');
  });
  it('la respuesta marcada como vieja por la función también se avisa', async () => {
    responde({ ...autos(entrada()), viejo: true, aviso: 'Kuotta respondió con un error (500)' }); await abrir();
    expect(pestania('contrato')).toContain('US$ 2.100'); expect(pestania('contrato')).toContain('No se pudo actualizar (Kuotta respondió con un error (500))');
  });
  it('la llegada de los datos no redibuja la pantalla ni borra lo que se está escribiendo', async () => {
    responde(autos(entrada())); cargar(); carForm('a1'); editarFichaAuto(); el('c_notas').value = 'a medio escribir'; window.render.mockClear();
    await esperar();
    expect(pestania('plata')).toContain('US$ 2.100'); expect(el('c_notas').value).toBe('a medio escribir'); expect(window.render).not.toHaveBeenCalled();
  });
  it('no guarda nada, no toca lo cargado a mano y no cambia las cuentas', async () => {
    cargar(); const { ...antes } = rentabilidadAuto(S.cars[0]), auto = JSON.stringify(S.cars[0]), filas = base.filas('cars');
    responde(autos(entrada(), EN_PESOS)); carForm('a1'); await esperar(); lista();
    expect(JSON.stringify(S.cars[0])).toBe(auto); expect(base.filas('cars')).toEqual(filas); expect(rentabilidadAuto(S.cars[0])).toEqual(antes);
    expect(base.pedidos().filter(p => p.op !== 'select')).toEqual([]);
  });
  it('un financiado sin nada cargado a mano muestra solo lo de Kuotta en vivo', async () => {
    responde(autos(entrada())); await abrir({ kuotta: undefined });
    expect(pestania('plata')).toContain('Kuotta en vivo'); expect(document.querySelector('#modal [data-kuotta]')).toBeNull();
  });
  it('el supervisor también lo ve', async () => { comoRol('supervisor'); responde(autos(entrada())); await abrir(); expect(pestania('contrato')).toContain('US$ 2.100'); });
  it.each([
    ['operador', () => comoRol('empleado')], ['solo lectura', () => comoRol('lectura')], ['supervisor inactivo', () => { comoRol('supervisor'); S.profile.activo = false; }],
    ['un perfil que todavía no cargó', () => { S.profilesEnabled = false; S.profile = null; }], ['modo práctica', () => sessionStorage.setItem('ld-practica', '1')],
  ])('%s: no llama a la función ni muestra la tarjeta, y lo cargado a mano sigue', async (_, preparar) => {
    preparar(); await abrir(); lista();
    expect(fetch.mock.calls.filter(c => String(c[0]).includes('kuotta'))).toEqual([]); expect(document.querySelector('[data-kuotta-vivo]')).toBeNull(); expect(pestania('contrato')).toContain('Cobrado en Kuotta');
  });
  it('lo que vio un usuario no le queda al siguiente', async () => {
    responde(autos(entrada())); await abrir(); fetch.mockImplementation(() => new Promise(() => {}));
    S.user = { id: 'otro', email: 'otro@ejemplo.com' }; carForm('a1');
    expect(pestania('contrato')).toContain('Buscando en Kuotta…'); expect(pestania('contrato')).not.toContain('US$ 2.100');
  });
  it('los textos que vienen de Kuotta se muestran como texto', async () => {
    responde(autos(entrada({ moneda: '<IMG SRC=X>' }))); await abrir();
    expect(document.querySelector('[data-kuotta-vivo] img')).toBeNull();
  });
  it('el portal del chofer no lo usa', () => {
    ['src/portal.js', 'src/portal-extra.js', 'src/portal-actas.js', 'supabase/functions/portal-chofer/index.ts'].forEach(f => expect(readFileSync(f, 'utf8')).not.toMatch(/kuotta/i));
  });
});
