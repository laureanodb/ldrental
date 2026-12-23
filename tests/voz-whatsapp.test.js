// Notas de voz por WhatsApp: reglas puras y el recorrido completo con el código real del bot.
// Nada sale a WhatsApp, a OpenAI ni a Claude: la descarga y las respuestas son de mentira.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { limpiarTranscripcion } from '../supabase/functions/_shared/voz.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-23', MD = '1234567890123456';
const NOTA = { foto: { audio: { id: MD, mime_type: 'audio/ogg; codecs=opus', voice: true } } };

it('limpia la transcripción: un renglón, sin punto final, y vacía si no hay palabras', () => {
  expect(limpiarTranscripcion({ text: ' Gasto 25.000\n aceite. ' })).toBe('Gasto 25.000 aceite');
  expect(limpiarTranscripcion({ text: '¿Quién no pagó?' })).toBe('¿Quién no pagó?');
  [null, {}, { text: 3 }, { text: ' ... ' }].forEach(d => expect(limpiarTranscripcion(d)).toBe(''));
});

describe('recorrido completo en el bot', () => {
  let db;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db = {
      cars: [{ id: 'a1', patente: 'AB123CD', marca: 'Fiat', modelo: 'Cronos', tipo: 'alquiler', choferId: 'd1', monto: 100000, inicio: '2026-12-02', km: 1000 }],
      drivers: [{ id: 'd1', nombre: 'Juan Pérez' }], payments: [], gastos: [],
    };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  // `dicho`: lo que "se escucha" en el audio, o un error de la API.
  const bot = (dicho, o = {}) => cargarFuncion('whatsapp-webhook', db, { voz: async () => { if (dicho instanceof Error) throw dicho; return dicho; }, medios: { [MD]: 'audio/ogg; codecs=opus' }, ...o });
  // Los mensajes que mandó el bot, sin la marca de leído.
  const enviados = f => f.mensajes.map(x => JSON.parse(x)).filter(x => x.type);
  const textos = f => enviados(f).filter(x => x.type === 'text').map(x => x.text.body);
  const accion = f => JSON.parse(enviados(f).at(-1).interactive.action.buttons[0].reply.id.slice(3));

  it('un cobro hablado: muestra lo que entendió, pide confirmar y recién ahí guarda', async () => {
    const f = bot('Cobré 100.000 AB123CD por transferencia.');
    await whatsapp(f, NOTA);
    expect(enviados(f)).toHaveLength(2);
    expect(textos(f)).toEqual(['Entendí: Cobré 100.000 AB123CD por transferencia']);
    expect(enviados(f)[1].interactive.body.text).toContain('¿Registro este cobro?');
    expect(accion(f)).toMatchObject({ a: 'cobro', c: 'a1', m: 100000, me: 'transferencia', f: HOY });
    expect(db.payments).toEqual([]);
    await whatsapp(f, { accion: accion(f) });
    expect(db.payments).toHaveLength(1);
    expect(db.payments[0]).toMatchObject({ carId: 'a1', choferId: 'd1', monto: 100000, metodo: 'transferencia' });
    expect(f.subidas).toEqual([]);
  });
  it('responde lo mismo que al texto escrito', async () => {
    for (const texto of ['Resumen', 'Deuda Juan', '¿Quién no pagó?', 'AB123CD', 'Hola']) {
      const hablado = bot(texto), escrito = bot('');
      await whatsapp(hablado, NOTA);
      await whatsapp(escrito, { texto });
      expect(textos(hablado)[0]).toBe('Entendí: ' + texto);
      expect(enviados(hablado).slice(1)).toEqual(enviados(escrito));
      expect(escrito.pedidosVoz).toEqual([]);
    }
  });
  it('el punto final no queda en la descripción del gasto', async () => {
    const f = bot('Gasto 25.000 aceite AB123CD.');
    await whatsapp(f, NOTA);
    expect(accion(f)).toMatchObject({ a: 'gasto', c: 'a1', m: 25000, n: 'Aceite' });
  });
  it('manda el audio descargado a OpenAI, en castellano y con el modelo por defecto', async () => {
    const f = bot('Resumen');
    await whatsapp(f, NOTA);
    expect(f.pedidosVoz).toHaveLength(1);
    const { url, clave, datos } = f.pedidosVoz[0];
    expect([url, clave]).toEqual(['https://api.openai.com/v1/audio/transcriptions', 'Bearer clave-voz']);
    expect([datos.get('model'), datos.get('language')]).toEqual(['gpt-4o-mini-transcribe', 'es']);
    expect([datos.get('file').name, datos.get('file').size, datos.get('file').type]).toEqual(['audio.ogg', 3, 'audio/ogg']);
  });
  it('TRANSCRIBE_MODEL cambia el modelo', async () => {
    const f = bot('Resumen', { secrets: { TRANSCRIBE_MODEL: 'otro-modelo' } });
    await whatsapp(f, NOTA);
    expect(f.pedidosVoz[0].datos.get('model')).toBe('otro-modelo');
  });
  it('lo que no es un comando va a la misma IA de texto', async () => {
    const f = bot('Che, contame algo lindo', { ia: async () => 'Puedo mostrarte la flota' });
    await whatsapp(f, NOTA);
    expect(f.pedidosIA).toHaveLength(1);
    expect(f.pedidosIA[0].messages).toEqual([{ role: 'user', content: 'Che, contame algo lindo' }]);
    expect(textos(f).at(-1)).toContain('Puedo mostrarte la flota');
  });
  it('permisos: el empleado no cobra pero carga gastos; consulta no carga nada', async () => {
    const cobro = 'Cobré 100000 AB123CD', gasto = 'Gasto 25000 aceite AB123CD';
    for (const [rol, dicho] of [['empleado', cobro], ['consulta', cobro], ['consulta', gasto]]) {
      const f = bot(dicho, { rol });
      await whatsapp(f, NOTA);
      expect(textos(f)).toEqual(['Entendí: ' + dicho, expect.stringContaining('no tiene permiso')]);
      expect(enviados(f)).toHaveLength(2);
    }
    const e = bot(gasto, { rol: 'empleado' });
    await whatsapp(e, NOTA);
    expect(accion(e)).toMatchObject({ a: 'gasto', m: 25000 });
    const c = bot('Resumen', { rol: 'consulta' });
    await whatsapp(c, NOTA);
    expect(textos(c)[1]).toContain('Resumen de la flota');
    expect([db.payments, db.gastos]).toEqual([[], []]);
  });
  it('sin OPENAI_API_KEY avisa con amabilidad y el resto sigue igual', async () => {
    const f = bot('', { voz: undefined });
    await whatsapp(f, NOTA);
    expect(textos(f)).toEqual([expect.stringContaining('notas de voz todavía no están habilitadas')]);
    expect(f.pedidosVoz).toEqual([]);
    expect(await whatsapp(f, { texto: 'resumen' })).toContain('Resumen de la flota');
    expect(await whatsapp(f, { texto: 'ayuda cargar' })).not.toContain('Notas de voz');
  });
  it.each([['no se escucha nada', ' '], ['falla la API', new Error('caída')]])('si %s, pide repetirlo y no procesa nada', async (_n, dicho) => {
    const f = bot(dicho);
    await whatsapp(f, NOTA);
    expect(textos(f)).toEqual([expect.stringContaining('No pude entender el audio')]);
  });
  it('un formato de audio que no se puede transcribir se avisa sin llamar a la API', async () => {
    const f = bot('Resumen', { medios: { [MD]: 'audio/amr' } });
    expect(await whatsapp(f, NOTA)).toContain('Formato no admitido (audio/amr). Mandá una nota de voz');
    expect(f.pedidosVoz).toEqual([]);
  });
  it('un audio mandado como documento sigue sin guardarse como archivo del auto', async () => {
    const f = bot('Resumen');
    expect(await whatsapp(f, { foto: { document: { id: MD, mime_type: 'audio/ogg', caption: 'poliza AB123CD' } } })).toContain('Mandá una foto o un PDF');
    expect(f.subidas).toEqual([]);
  });
});
