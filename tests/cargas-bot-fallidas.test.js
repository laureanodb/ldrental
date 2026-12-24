// Cargas del bot que fallaron: qué guarda el bot (con su código real) y la lista del administrador en la app.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { armarFallo, armarResuelta, listarFallos, sinDatosSensibles } from '../supabase/functions/_shared/fallos-bot.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';
import { crearBaseFalsa } from './helpers/base-falsa.js';
import { S, setSb } from '../src/state.js';
import { erroresView } from '../src/errores.js';
import { cargasBotView, resolverCargaBot } from '../src/forms/cargas-bot.js';
import { activarModoConsulta, desactivarModoConsulta } from '../src/consulta.js';
import { viewMas } from '../src/views/mas.js';

describe('qué se guarda del mensaje', () => {
  it('tapa claves, links, mails y números largos; deja montos, km, fechas y patentes', () => {
    const t = sinDatosSensibles('cobré 1500000 AB123CD km 123456 23/12/2026 cbu 0000003100012345678901 tel +54 9 11 5555-1234 dni 30.123.456 alias juan.auto.mp juan@ejemplo.com https://x.com/?t=1 Bearer abc');
    ['1500000', 'AB123CD', '123456', '23/12/2026'].forEach(x => expect(t).toContain(x));
    ['0000003100012345678901', '5555', '30.123', 'juan', 'x.com', 'abc'].forEach(x => expect(t).not.toContain(x));
    expect(sinDatosSensibles('token vencido, clave abc123, pin: 4321')).toBe('token vencido, clave [oculto] pin [oculto]');
    expect(sinDatosSensibles('a '.repeat(500)).length).toBeLessThanOrEqual(300);
  });
  it('de un botón queda la acción en palabras, sin el pagador, la operación ni el archivo', () => {
    const accion = { a: 'cobro', c: 'a1', m: 100000, f: '2026-12-23', n: 'Juana Pérez', r: '998877', md: 'media-1' };
    const x = armarFallo({ m: { type: 'interactive', interactive: { button_reply: { id: 'ok:' + JSON.stringify(accion) } } }, quien: 'Pedro', errores: ['falló', 'falló'] });
    expect(x).toMatchObject({ origen: 'bot', quien: 'Pedro', carId: 'a1', mensaje: 'falló', pidio: 'Tocó un botón para registrar un cobro · monto 100.000 · 23/12/2026' });
    expect(JSON.stringify(x)).not.toMatch(/Juana|998877|media-1/);
  });
  it('un botón o un mensaje raro no rompe', () => {
    for (const m of [null, {}, { type: 'interactive' }, { type: 'interactive', interactive: { button_reply: { id: 'ok:{' } } }, { type: 'sticker' }]) expect(armarFallo({ m, errores: ['x'] }).origen).toBe('bot');
  });
  it('la lista junta cada fallo con su marca, aunque el id sea número', () => {
    const L = listarFallos([{ id: 1, data: { origen: 'bot', fecha: '2026-12-01' } }, { id: 2, data: { origen: 'bot', fecha: '2026-12-02' } }, { id: 3, data: armarResuelta(1, 'a@b.c') }, { id: 4, data: { mensaje: 'de la app' } }, { id: 5, data: null }]);
    expect(L.map(x => [x.id, Boolean(x.resuelta)])).toEqual([[2, false], [1, true]]);
  });
});

describe('el bot anota lo que falla', () => {
  let db;
  const armar = (o = {}) => cargarFuncion('whatsapp-webhook', db, o);
  const sinPagos = { errorAlLeer: t => (t === 'payments' ? { message: 'se cortó la base' } : null) };
  const cobro = { a: 'cobro', c: 'a1', m: 100000, f: '2026-12-23', me: 'efectivo', i: 'p1' };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-23T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {});
    db = { cars: [{ id: 'a1', patente: 'AB123CD', tipo: 'alquiler', choferId: 'd1', inicio: '2026-12-01', monto: 100000 }], drivers: [{ id: 'd1', nombre: 'Juan Gómez' }], payments: [], gastos: [], app_settings: [] };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('un texto que falla queda con origen bot, quién, cuándo, qué mandó y el error', async () => {
    const r = await whatsapp(armar(sinPagos), { texto: 'cobré 100000 AB123CD' });
    expect(r).toContain('Tuve un problema: No se pudo leer payments: se cortó la base. Probá de nuevo en un rato.');
    expect(db.app_errores).toEqual([{ data: { origen: 'bot', mensaje: 'No se pudo leer payments: se cortó la base', pidio: 'cobré 100000 AB123CD', tipo: 'texto', quien: 'Prueba', fecha: '2026-12-23T15:00:00.000Z' } }]);
  });
  it('una carga confirmada con el botón que falla queda con el auto y el monto', async () => {
    await whatsapp(armar(sinPagos), { accion: cobro });
    expect(db.app_errores[0].data).toMatchObject({ origen: 'bot', carId: 'a1', tipo: 'boton' });
    expect(db.app_errores[0].data.pidio).toContain('registrar un cobro · monto 100.000');
  });
  it('si guardar el error falla (con error, tirando o sin contestar), la respuesta es la misma', async () => {
    const responde = async f => (await whatsapp(f, { texto: 'cobré 100000 AB123CD' })).split('\n').filter(x => !x.includes('"status":"read"')); // sin el "leído", que lleva el id de cada mensaje
    const normal = await responde(armar(sinPagos));
    expect(normal).toHaveLength(1);
    for (const erroresFalla of [async () => ({ error: { message: 'no existe la tabla' } }), async () => { throw new Error('sin red'); }, () => { throw new Error('sin red'); }, () => new Promise(() => {})]) {
      db.app_errores = [];
      const f = armar({ ...sinPagos, erroresFalla });
      expect(await responde(f)).toEqual(normal);
      expect(f.estados).toEqual([200]);
      expect(db.app_errores).toEqual([]);
    }
  }, 15000);
  it('lo que anda bien, lo que no se entiende y los números no autorizados no se anotan', async () => {
    const f = armar();
    await whatsapp(f, { accion: cobro }); await whatsapp(f, { texto: 'menu' }); await whatsapp(f, { texto: 'xyzxyz' });
    await whatsapp(armar(sinPagos), { texto: 'resumen', de: '5491199999999' });
    expect(db.payments).toHaveLength(1);
    expect(db.app_errores).toBeUndefined();
  });
  it('si el cobro se guardó pero la foto no, queda anotado que fue en parte', async () => {
    const f = armar({ medios: { foto1: 'image/jpeg' }, subidaFalla: true });
    expect(await whatsapp(f, { accion: { ...cobro, md: 'foto1' } })).toContain('No pude guardar la foto');
    expect(db.payments).toHaveLength(1);
    expect(db.app_errores[0].data).toMatchObject({ origen: 'bot', parcial: true, mensaje: 'No se pudo guardar la foto: No se pudo guardar el archivo: sin espacio' });
  });
  it('si la nota de voz o la IA fallan también queda, y se contesta como siempre', async () => {
    const cae = () => { throw new Error('servicio caído'); };
    expect(await whatsapp(armar({ voz: cae, medios: { v1: 'audio/ogg' } }), { foto: { audio: { id: 'v1' } } })).toContain('No pude entender el audio');
    expect(await whatsapp(armar({ comando: cae }), { texto: 'anotame lo de siempre' })).toContain('No te entendí');
    expect(db.app_errores.map(x => [x.data.tipo, x.data.pidio])).toEqual([['audio', 'Nota de voz'], ['texto', 'anotame lo de siempre']]);
  });
  it('si la carga falla después de entender el audio, queda lo que dijo', async () => {
    await whatsapp(armar({ ...sinPagos, voz: () => 'Cobré 100000 AB123CD.', medios: { v1: 'audio/ogg' } }), { foto: { audio: { id: 'v1' } } });
    expect(db.app_errores[0].data.pidio).toBe('Nota de voz: Cobré 100000 AB123CD');
  });
  it('si la respuesta no se puede entregar queda anotado', async () => {
    await whatsapp(armar({ envioFalla: x => (x.type === 'text' ? 'token vencido' : '') }), { accion: cobro });
    expect(db.app_errores[0].data).toMatchObject({ parcial: true, mensaje: 'WhatsApp no aceptó la respuesta del bot: token vencido' });
    await whatsapp(armar({ envioFalla: x => { if (x.type === 'text') throw new Error('sin red'); return ''; } }), { texto: 'resumen' });
    expect(db.app_errores[1].data.mensaje).toBe('No se pudo mandar la respuesta del bot: sin red');
  });
});

describe('la lista en la app', () => {
  let base;
  const modal = () => document.getElementById('modal').textContent;
  const boton = () => document.querySelector('#cb_lista button');
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="modal"></div><div id="toast"></div>';
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    localStorage.clear();
    base = crearBaseFalsa({ app_errores: [
      { id: 'e1', mensaje: 'x is not a function', usuario: 'pedro@ejemplo.com', pantalla: 'autos' },
      { id: 'b1', origen: 'bot', mensaje: 'se cortó la base', pidio: 'cobré 100000 <b>', quien: 'Pedro', fecha: '2026-12-23T15:00:00.000Z', carId: 'a1' },
    ] });
    setSb(base.cliente);
    S.user = { id: 'u1', email: 'admin@ejemplo.com' }; S.profilesEnabled = true; S.profile = { rol: 'admin', activo: true };
    S.cars = [{ id: 'a1', patente: 'AB123CD' }];
  });
  afterEach(() => { desactivarModoConsulta(); S.profilesEnabled = false; S.profile = null; S.user = null; S.cars = []; setSb(null); });

  it('muestra solo los del bot, con quién, qué mandó, el auto y el error', async () => {
    await cargasBotView();
    ['Pedro', 'cobré 100000 <b>', 'AB123CD', 'se cortó la base', '23/12/2026'].forEach(t => expect(modal()).toContain(t));
    expect(modal()).not.toContain('is not a function');
  });
  it('marcar resuelta: agrega la marca, no toca el fallo y pasa a Resueltas', async () => {
    const antes = base.filas('app_errores');
    await cargasBotView();
    await resolverCargaBot(boton());
    expect(base.filas('app_errores').slice(0, 2)).toEqual(antes);
    expect(base.filas('app_errores')[2]).toMatchObject({ origen: 'bot_resuelta', de: 'b1', usuario: 'admin@ejemplo.com' });
    expect(boton()).toBeNull();
    expect(modal()).toContain('No hay cargas del bot pendientes');
    expect(modal()).toMatch(/Resuelta el .* por admin@ejemplo\.com/);
  });
  it('"Errores de la app" sigue igual: ni los fallos del bot ni las marcas', async () => {
    await cargasBotView(); await resolverCargaBot(boton());
    await erroresView();
    expect(modal()).toContain('x is not a function');
    expect(modal()).toContain('pedro@ejemplo.com · autos');
    expect(document.querySelectorAll('#modal .card')).toHaveLength(1);
  });
  it('solo administrador: los demás no la ven en Más, no la abren ni marcan nada', async () => {
    expect(viewMas()).toContain('Cargas del bot que fallaron');
    await cargasBotView(); const b = boton();
    document.getElementById('modal').innerHTML = '';
    for (const rol of ['supervisor', 'empleado', 'lectura']) {
      S.profile = { rol, activo: true };
      const pedidos = base.pedidos().length;
      expect(viewMas()).not.toContain('Cargas del bot que fallaron');
      await cargasBotView(); await resolverCargaBot(b);
      expect(modal()).toBe('');
      expect(base.pedidos()).toHaveLength(pedidos);
    }
  });
  it('en modo consulta o sin conexión no guarda', async () => {
    await cargasBotView(); const b = boton();
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    await resolverCargaBot(b);
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    activarModoConsulta(1);
    await resolverCargaBot(b);
    expect(base.filas('app_errores')).toHaveLength(2);
    await cargasBotView();
    expect(boton()).toBeNull();
  });
  it('si no se puede guardar la marca o falta la tabla, avisa y no se rompe', async () => {
    await cargasBotView(); const b = boton();
    base.fallar('app_errores', 'sin permiso');
    await resolverCargaBot(b);
    expect(b.disabled).toBe(false);
    await cargasBotView();
    expect(modal()).toContain('No se pudo leer la lista');
    base.arreglar('app_errores'); base.faltan('app_errores');
    await cargasBotView();
    expect(modal()).toContain('Todavía no está creada la tabla');
  });
});
