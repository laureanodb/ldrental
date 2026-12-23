// Seguridad del webhook de WhatsApp con el código real del bot: firma de Meta en los mensajes (POST)
// y clave de verificación al configurarlo (GET). Todos los secretos y datos son inventados.
import { createHmac } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cargarFuncion } from './helpers/funciones.js';

const SECRETO = 'secreto-inventado', TOKEN = 'token-inventado';
const firmar = (crudo, secreto = SECRETO) => 'sha256=' + createHmac('sha256', secreto).update(crudo, 'utf8').digest('hex');
const cuerpo = (texto = 'menú') => JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: 'f1', from: '5491100000000', type: 'text', text: { body: texto } }] } }] }] });

let avisos, logs;
beforeEach(() => {
  avisos = vi.spyOn(console, 'warn').mockImplementation(() => {});
  logs = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });
const bot = secrets => cargarFuncion('whatsapp-webhook', { cars: [], drivers: [], payments: [], gastos: [] }, { secrets });
const avisado = () => avisos.mock.calls.flat().join('\n');

describe('POST: firma de Meta', () => {
  const mandar = async (f, crudo, firma) => {
    const r = await f.pedir('http://f/', { method: 'POST', crudo, headers: firma === undefined ? {} : { 'X-Hub-Signature-256': firma } });
    return [f.estados.at(-1), r];
  };
  const rechazado = async (crudo, firma) => {
    const f = bot({ WHATSAPP_APP_SECRET: SECRETO });
    expect(await mandar(f, crudo, firma)).toEqual([403, 'Forbidden']);
    expect(f.mensajes).toEqual([]); // ni siquiera la marca de leído
    expect(avisado()).toContain('la firma de Meta falta o no es válida');
    const registrado = JSON.stringify([...avisos.mock.calls, ...logs.mock.calls]);
    ['5491100000000', 'menú', SECRETO].forEach(x => expect(registrado).not.toContain(x));
  };

  it('firma buena: procesa el mensaje y no avisa nada', async () => {
    const f = bot({ WHATSAPP_APP_SECRET: SECRETO }), crudo = cuerpo();
    expect(await mandar(f, crudo, firmar(crudo))).toEqual([200, 'EVENT_RECEIVED']);
    expect(f.mensajes.length).toBeGreaterThan(1);
    expect(avisos).not.toHaveBeenCalled();
  });
  it('valida los bytes exactos, con acentos, emoji y espacios', async () => {
    const crudo = JSON.stringify(JSON.parse(cuerpo('¿Quién no pagó? ñandú 🚗💸')), null, 2) + '\n';
    const f = bot({ WHATSAPP_APP_SECRET: SECRETO });
    expect(await mandar(f, crudo, firmar(crudo))).toEqual([200, 'EVENT_RECEIVED']);
    expect(f.mensajes.length).toBeGreaterThan(1);
    await rechazado(crudo, firmar(JSON.stringify(JSON.parse(crudo))));
  });
  it('firma hecha con otro secreto: 403', () => rechazado(cuerpo(), firmar(cuerpo(), 'otro-secreto')));
  it('sin firma: 403', () => rechazado(cuerpo(), undefined));
  it('cuerpo alterado después de firmar: 403', () => rechazado(cuerpo('menú '), firmar(cuerpo('menú'))));
  it.each([
    ['vacía', ''], ['sin el prefijo', firmar(cuerpo()).slice(7)], ['de otro algoritmo', firmar(cuerpo()).replace('sha256', 'sha1')],
    ['cortada', firmar(cuerpo()).slice(0, -2)], ['con algo de más', firmar(cuerpo()) + '00'], ['que no es hex', 'sha256=' + 'z'.repeat(64)],
  ])('firma mal formada (%s): 403', (_n, firma) => rechazado(cuerpo(), firma));
  it('firma buena con un cuerpo que no es JSON: responde 200 sin procesar, como antes', async () => {
    const f = bot({ WHATSAPP_APP_SECRET: SECRETO });
    expect(await mandar(f, 'hola', firmar('hola'))).toEqual([200, 'OK']);
    expect(f.mensajes).toEqual([]);
  });
  it.each([['sin cargar', {}], ['en blanco', { WHATSAPP_APP_SECRET: ' ' }]])('secret %s: procesa igual, con o sin firma, y avisa', async (_n, secrets) => {
    for (const firma of [undefined, 'sha256=cualquiera']) {
      avisos.mockClear();
      const f = bot(secrets);
      expect(await mandar(f, cuerpo(), firma)).toEqual([200, 'EVENT_RECEIVED']);
      expect(f.mensajes.length).toBeGreaterThan(1);
      expect(avisado()).toContain('WHATSAPP_APP_SECRET');
    }
  });
});

describe('GET: verificación al configurar el webhook en Meta', () => {
  const verificar = async (f, token) => {
    const q = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.challenge': 'desafio-abc', ...(token === undefined ? {} : { 'hub.verify_token': token }) });
    const r = await f.pedir('http://f/?' + q);
    return [f.estados.at(-1), r];
  };
  it('token bueno: devuelve el desafío', async () => {
    expect(await verificar(bot({ WHATSAPP_VERIFY_TOKEN: TOKEN }), TOKEN)).toEqual([200, 'desafio-abc']);
  });
  it.each([['malo', 'otro'], ['vacío', ''], ['ausente', undefined]])('token %s: 403', async (_n, token) => {
    expect(await verificar(bot({ WHATSAPP_VERIFY_TOKEN: TOKEN }), token)).toEqual([403, 'Forbidden']);
  });
  it.each([['sin cargar', {}], ['vacío', { WHATSAPP_VERIFY_TOKEN: '' }], ['en blanco', { WHATSAPP_VERIFY_TOKEN: ' ' }]])('secret %s: 403 con cualquier token, y avisa', async (_n, secrets) => {
    for (const token of [TOKEN, '', ' ', undefined]) expect(await verificar(bot(secrets), token)).toEqual([403, 'Forbidden']);
    expect(avisado()).toContain('WHATSAPP_VERIFY_TOKEN');
  });
});
