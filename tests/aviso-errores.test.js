// Aviso inmediato de errores: corre el código real del bot, del portal y de usuarios-admin, con datos inventados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HORAS_ENTRE_AVISOS, claveDeError, textoAviso } from '../supabase/functions/_shared/aviso-errores.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';
import { crearBaseFalsa } from './helpers/base-falsa.js';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { reportarError } from '../src/errores.js';
import { initPortal } from '../src/portal.js';

const HORA = 3600e3, INICIO = Date.parse('2027-01-15T12:00:00Z');
let db, fondo;
// Espera lo que las funciones dejaron corriendo después de responder.
const terminar = async () => { while (fondo.length) await fondo.shift(); };
const ENCENDIDO = { id: 'main', avisosErrores: 'encendido' };
const pasar = horas => vi.setSystemTime(Date.now() + horas * HORA);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(INICIO);
  vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {});
  fondo = []; globalThis.EdgeRuntime = { waitUntil: p => { fondo.push(p); } };
  db = {
    app_settings: [{ ...ENCENDIDO }], app_errores: [], payments: [], gastos: [],
    cars: [{ id: 'c1', patente: 'AB123CD', tipo: 'alquiler', choferId: 'd1', inicio: '2027-01-01', monto: 100000 }],
    drivers: [{ id: 'd1', nombre: 'Ana Prueba', portalToken: 'tok' }],
    profiles: [{ id: 'u1', rol: 'admin', activo: true }, { id: 'u2', rol: 'supervisor', activo: true }, { id: 'u3', rol: 'empleado', activo: true }, { id: 'u4', rol: 'lectura', activo: true }, { id: 'u5', rol: 'admin', activo: false }],
    push_subscriptions: ['u1', 'u2', 'u3', 'u4', 'u5', 'sin-perfil'].map(u => ({ id: 's-' + u, user_id: u, endpoint: 'cel-' + u, p256dh: 'x', auth: 'x' })),
  };
});
afterEach(() => { delete globalThis.EdgeRuntime; vi.useRealTimers(); vi.restoreAllMocks(); });

const sinPagos = { errorAlLeer: t => (t === 'payments' ? { message: 'se cortó la base' } : null) };
const FOTO = 'data:image/png;base64,' + btoa('foto');
// Cada origen, con un pedido que falla siempre igual y lo que se responde.
const ORIGENES = {
  // El bot trabaja después de contestarle a Meta: fondo[0] es atender el mensaje; la push va aparte.
  bot: { armar: o => cargarFuncion('whatsapp-webhook', db, { ...sinPagos, ...o }), fallar: async f => { const antes = f.mensajes.length; await whatsapp(f, { texto: 'cobré 100000 AB123CD' }); await fondo[0]; return f.mensajes.slice(antes).join().includes('Tuve un problema'); }, ok: true, quien: 'Prueba' },
  portal: { armar: o => cargarFuncion('portal-chofer', db, { ...sinPagos, ...o }), fallar: f => f.pedir('http://f/?id=d1&t=tok'), ok: { ok: false, error: 'Error: No se pudo leer payments: se cortó la base' }, quien: 'Ana Prueba' },
  app: { armar: o => cargarFuncion('usuarios-admin', db, { usuario: { id: 'u1', email: 'pedro@ejemplo.com' }, ...o }), fallar: f => f.pedir('http://f/', { method: 'POST', body: { accion: 'avisar_error', mensaje: 'x is not a function', donde: 'index.js:1', pantalla: 'autos' } }), ok: { ok: true }, quien: 'pedro@ejemplo.com' },
};

describe.each(Object.entries(ORIGENES))('falla en: %s', (origen, o) => {
  const fallar = async f => { const r = await o.fallar(f); await terminar(); return r; };

  it('un error nuevo avisa, solo a los administradores activos', async () => {
    const f = o.armar();
    expect(await fallar(f)).toEqual(o.ok);
    expect(f.destinos).toEqual(['cel-u1']);
    expect(f.pushes[0]).toContain(o.quien);
  });
  it('repetido dentro del período no avisa de nuevo; pasado el período, sí', async () => {
    const f = o.armar();
    await fallar(f); await fallar(f);
    pasar(HORAS_ENTRE_AVISOS - 0.1); await fallar(o.armar());
    expect(f.pushes).toHaveLength(1);
    pasar(0.2);
    const despues = o.armar();
    await fallar(despues);
    expect(despues.pushes).toHaveLength(1);
    expect(Object.keys(db.app_settings.find(x => x.id === 'avisos-errores').avisos)).toHaveLength(1);
  });
  it('si la push falla, faltan las claves o no se leen los dispositivos, se responde lo mismo', async () => {
    const lee = tabla => ({ errorAlLeer: t => (t === tabla ? { message: 'sin permiso' } : origen === 'app' ? null : sinPagos.errorAlLeer(t)) });
    for (const opciones of [{ pushFalla: () => new Error('caído') }, { pushFalla: () => ({ statusCode: 410 }) }, { secrets: { VAPID_PRIVATE_KEY: '' } }, lee('push_subscriptions')]) {
      db.app_settings = [{ ...ENCENDIDO }];
      const f = o.armar(opciones);
      expect(await fallar(f)).toEqual(o.ok);
      expect(f.pushes).toEqual([]);
    }
  });
});

describe.each(Object.entries(ORIGENES))('interruptor, falla en: %s', (origen, o) => {
  const APAGADOS = [['sin la fila de ajustes', []], ['sin el ajuste', [{ id: 'main', companyName: 'Flota Prueba' }]]]
    .concat(['apagado', true, 1, 'si', '', null].map(v => ['con ' + JSON.stringify(v), [{ id: 'main', avisosErrores: v }]]));
  it.each(APAGADOS)('%s no manda nada ni anota el turno, y responde igual', async (_, filas) => {
    db.app_settings = filas;
    const f = o.armar();
    expect(await o.fallar(f)).toEqual(o.ok); await terminar();
    expect(f.pushes).toEqual([]);
    expect(db.app_settings.map(x => x.id)).not.toContain('avisos-errores');
    // Al encenderlo, el mismo error avisa enseguida.
    db.app_settings = [{ ...ENCENDIDO }];
    await o.fallar(f); await terminar();
    expect(f.destinos).toEqual(['cel-u1']);
  });
  it('si no se puede leer el ajuste, no manda nada', async () => {
    const f = o.armar({ errorAlLeer: t => (t === 'app_settings' ? { message: 'sin permiso' } : origen === 'app' ? null : sinPagos.errorAlLeer(t)) });
    await o.fallar(f); await terminar();
    expect(f.pushes).toEqual([]);
    expect(db.app_settings).toEqual([ENCENDIDO]);
  });
  it('avisar no toca el interruptor', async () => {
    await o.fallar(o.armar()); await terminar();
    expect(db.app_settings.map(x => x.id)).toContain('avisos-errores');
    expect(db.app_settings.find(x => x.id === 'main')).toEqual(ENCENDIDO);
  });
});

describe('sin demorar la respuesta', () => {
  it.each(['bot', 'portal'])('%s responde aunque la push no conteste nunca', async origen => {
    const o = ORIGENES[origen];
    expect(await o.fallar(o.armar({ pushFalla: () => new Promise(() => {}) }))).toEqual(o.ok);
  }, 3000);
  it('sin EdgeRuntime tampoco se rompe', async () => {
    delete globalThis.EdgeRuntime;
    const f = ORIGENES.portal.armar();
    expect(await ORIGENES.portal.fallar(f)).toEqual(ORIGENES.portal.ok);
    await vi.waitFor(() => expect(f.pushes).toHaveLength(1));
  });
});

describe('a quién y cuándo', () => {
  it('si no se puede saber quién es administrador, no se le manda a nadie', async () => {
    const f = ORIGENES.portal.armar({ errorAlLeer: t => (t === 'profiles' || t === 'payments' ? { message: 'x' } : null) });
    await ORIGENES.portal.fallar(f); await terminar();
    expect(f.pushes).toEqual([]);
  });
  it('sin administradores suscriptos no gasta el turno: al activarlas, el próximo error avisa', async () => {
    const subs = db.push_subscriptions; db.push_subscriptions = subs.slice(1);
    const f = ORIGENES.portal.armar();
    await ORIGENES.portal.fallar(f); await terminar();
    db.push_subscriptions = subs;
    await ORIGENES.portal.fallar(f); await terminar();
    expect(f.destinos).toEqual(['cel-u1']);
  });
  it('una suscripción que falla no frena a las demás, y la dada de baja se borra', async () => {
    db.push_subscriptions.push({ id: 's-otro', user_id: 'u1', endpoint: 'cel-viejo' });
    const f = ORIGENES.portal.armar({ puedeBorrar: ['push_subscriptions'], pushFalla: s => (s.endpoint === 'cel-viejo' ? { statusCode: 410 } : null) });
    await ORIGENES.portal.fallar(f); await terminar();
    expect(f.destinos).toEqual(['cel-u1']);
    expect(db.push_subscriptions.map(s => s.id)).not.toContain('s-otro');
  });
  it('el mismo error en varios celulares a la vez avisa una sola vez', async () => {
    const f = ORIGENES.app.armar();
    await Promise.all([1, 2, 3].map(() => ORIGENES.app.fallar(f)));
    expect(f.pushes).toHaveLength(1);
  });
  it('dos errores distintos avisan los dos; con otra patente o número es el mismo', async () => {
    const clave = mensaje => claveDeError({ origen: 'bot', mensaje });
    expect(await clave('No se encontró AB123CD, fila 14')).toBe(await clave('No se encontró AE456FG, fila 9'));
    expect(await clave('No se pudo leer cars')).not.toBe(await clave('No se pudo leer payments'));
    expect(await claveDeError({ origen: 'app', mensaje: 'x' })).not.toBe(await claveDeError({ origen: 'bot', mensaje: 'x' }));
  });
  it('el aviso no lleva claves ni números largos, y el control no guarda el texto', async () => {
    const { title, body } = textoAviso({ origen: 'portal', mensaje: 'falló https://x.com/?t=abc cbu 0000003100012345678901 ' + 'largo '.repeat(80), quien: 'Ana' });
    expect(title).toContain('portal');
    expect(body).not.toMatch(/x\.com|00031000/);
    expect(body.length).toBeLessThan(220);
    await ORIGENES.app.fallar(ORIGENES.app.armar());
    expect(JSON.stringify(db.app_settings)).not.toContain('function');
  });
});

describe('app: quién puede pedir el aviso', () => {
  const pedir = async (usuario, body) => { const f = cargarFuncion('usuarios-admin', db, { usuario }); return [await f.pedir('http://f/', { method: 'POST', body }), f.estados[0], f.pushes.length]; };
  const aviso = { accion: 'avisar_error', mensaje: 'x' };
  it('sin sesión, sin perfil o inactivo no avisa', async () => {
    expect((await pedir(null, aviso)).slice(1)).toEqual([401, 0]);
    expect((await pedir({ id: 'nadie' }, aviso)).slice(1)).toEqual([403, 0]);
    expect((await pedir({ id: 'u5' }, aviso)).slice(1)).toEqual([403, 0]);
  });
  it.each(['u2', 'u3', 'u4'])('un usuario activo que no es administrador (%s) recibe 403 y no se manda nada', async id => {
    expect((await pedir({ id }, aviso)).slice(1)).toEqual([403, 0]);
    expect(db.app_settings).toEqual([ENCENDIDO]);
  });
  it('un administrador sí puede; sin el error, 400', async () => {
    expect(await pedir({ id: 'u1' }, aviso)).toEqual([{ ok: true }, 200, 1]);
    expect((await pedir({ id: 'u1' }, { accion: 'avisar_error' })).slice(1)).toEqual([400, 0]);
  });
  it('cambiar contraseñas sigue siendo solo del administrador', async () => {
    expect((await pedir({ id: 'u3' }, { accion: 'contrasena', userId: 'u1', password: '12345678' }))[1]).toBe(403);
    expect((await pedir({ id: 'u1' }, { accion: 'contrasena', userId: 'u1', password: 'corta' }))[1]).toBe(400);
  });
});

describe('portal: qué cuenta como falla', () => {
  const post = (f, body) => f.pedir('http://f/', { method: 'POST', body: { id: 'd1', t: 'tok', ...body } });
  it('queda en "Errores de la app" con el chofer y lo que quiso hacer', async () => {
    const f = cargarFuncion('portal-chofer', db, { subidaFalla: true });
    expect(await post(f, { accion: 'tablero', carId: 'c1', imagen: FOTO })).toEqual({ ok: false, error: 'No se pudo subir: sin espacio' });
    await terminar();
    expect(db.app_errores).toHaveLength(1);
    expect(db.app_errores[0].data).toMatchObject({ mensaje: 'No se pudo subir: sin espacio', usuario: 'Ana Prueba', donde: 'tablero', pantalla: 'Portal del chofer' });
    expect(db.app_errores[0].data.origen).toBeUndefined();
    expect(f.pushes).toHaveLength(1);
  });
  it('un link inválido, una foto mala o un pedido que anda bien no avisan', async () => {
    const f = cargarFuncion('portal-chofer', db);
    await post(f, { t: 'otro', accion: 'error_pantalla', mensaje: 'x' });
    await post(f, { accion: 'tablero', carId: 'c1', imagen: 'nada' });
    await f.pedir('http://f/?id=d1&t=tok');
    await terminar();
    expect(f.estados).toEqual([403, 400, 200]);
    expect([f.pushes, db.app_errores]).toEqual([[], []]);
  });
  it('si la página se rompe en el celular del chofer también avisa, con límite por día', async () => {
    const f = cargarFuncion('portal-chofer', db);
    for (let i = 0; i < 6; i++) await post(f, { accion: 'error_pantalla', mensaje: 'j.autos is undefined' });
    await terminar();
    expect(f.estados).toEqual([200, 200, 200, 200, 200, 429]);
    expect(f.pushes).toHaveLength(1);
    expect(db.app_errores).toHaveLength(5);
  });
});

describe('desde el navegador', () => {
  const pedidos = () => fetch.mock.calls.filter(c => c[1] && c[1].body).map(c => [c[0].split('/').pop(), JSON.parse(c[1].body)]);
  let base;
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="modal"></div><div id="toast"></div>';
    fetch.mockClear();
    base = crearBaseFalsa({}); setSb(base.cliente); S.user = { id: 'u1', email: 'pedro@ejemplo.com' };
    S.profilesEnabled = true; S.profile = { rol: 'admin', activo: true }; settings.avisosErrores = 'encendido';
    base.cliente.auth.getSession = async () => ({ data: { session: { access_token: 'sesion' } } });
  });
  afterEach(() => { S.user = null; S.profilesEnabled = false; S.profile = null; delete settings.avisosErrores; setSb(null); });

  it('la app guarda el error y pide el aviso una sola vez; sin red no se rompe', async () => {
    reportarError('a is null', { donde: 'x.js:1' }); reportarError('a is null', { donde: 'x.js:1' });
    await vi.waitFor(() => expect(pedidos()).toHaveLength(1)); // el fetch de los tests siempre falla
    expect(pedidos()[0]).toEqual(['usuarios-admin', expect.objectContaining({ accion: 'avisar_error', mensaje: 'a is null', donde: 'x.js:1' })]);
    await vi.waitFor(() => expect(base.filas('app_errores')).toHaveLength(1));
  });
  it.each([
    ['es supervisor', () => { S.profile = { rol: 'supervisor', activo: true }; }], ['es operador', () => { S.profile = { rol: 'empleado', activo: true }; }],
    ['los avisos están apagados', () => { settings.avisosErrores = 'apagado'; }], ['no está el ajuste', () => { delete settings.avisosErrores; }],
  ])('si %s, guarda el error pero no llama al servidor', async (caso, preparar) => {
    preparar();
    const sesion = vi.spyOn(base.cliente.auth, 'getSession');
    reportarError('falla: ' + caso);
    await vi.waitFor(() => expect(base.filas('app_errores')).toHaveLength(1));
    expect(base.filas('app_errores')[0].mensaje).toBe('falla: ' + caso);
    expect(sesion).not.toHaveBeenCalled();
    expect(pedidos()).toEqual([]);
  });
  it('si pedir la sesión falla, el error igual queda guardado', async () => {
    base.cliente.auth.getSession = () => { throw new Error('sin sesión'); };
    expect(() => reportarError('b is null')).not.toThrow();
    await vi.waitFor(() => expect(base.filas('app_errores')).toHaveLength(1));
    expect(pedidos()).toEqual([]);
  });
  it('el portal manda los errores de pantalla, sin repetir ni contar los cortes de internet', async () => {
    await initPortal('d1', 'tok');
    const error = message => window.dispatchEvent(Object.assign(new Event('error'), { message }));
    error('Failed to fetch'); error('j.x is undefined'); error('j.x is undefined');
    expect(pedidos()).toEqual([['portal-chofer', { id: 'd1', t: 'tok', accion: 'error_pantalla', mensaje: 'j.x is undefined' }]]);
  });
});
