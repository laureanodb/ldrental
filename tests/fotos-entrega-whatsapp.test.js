// Fotos de entrega y devolución por WhatsApp: reglas puras y el recorrido completo con el código real del bot.
// Nada sale a WhatsApp ni a Claude: las respuestas de los dos son de mentira.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { diceListo, estadoSesion, fotosDeTipo, nombreFoto, pideSesion, pideVerFotos } from '../supabase/functions/_shared/fotos-entrega.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-23', MIN = 60000;

describe('qué pide el texto', () => {
  it('abrir la sesión', () => {
    expect(['entrega aa199we', 'devolucion aa199we', 'la entrega del aa199we'].map(pideSesion)).toEqual(['entrega', 'devolucion', 'entrega']);
    ['entregar aa199we juan', 'devolucion del deposito de juan', 'fotos entrega aa199we', 'aa199we'].forEach(t => expect(pideSesion(t)).toBe(''));
  });
  it('ver las fotos', () => {
    expect(['fotos entrega aa199we', 'mandame las fotos de la devolucion de aa199we', 'ver ultimas fotos de entrega aa199we'].map(pideVerFotos)).toEqual(['entrega', 'devolucion', 'entrega']);
    ['fotos aa199we', 'doc aa199we fotos', 'entrega aa199we'].forEach(t => expect(pideVerFotos(t)).toBe(''));
  });
  it('terminar', () => {
    ['listo', 'ya termine', 'listo gracias', 'listo.'].forEach(t => expect(diceListo(t)).toBe(true));
    ['lista de compra', 'listo el pollo', 'fin de mes'].forEach(t => expect(diceListo(t)).toBe(false));
  });
});

it('la sesión vence a los 30 minutos sin fotos; después del "listo" solo valen las mandadas antes', () => {
  const s = { sid: 's', tipo: 'entrega', carId: 'a1', ultima: 1000 * MIN };
  expect([1000, 1030, 1031].map(m => estadoSesion(s, m * MIN))).toEqual(['abierta', 'abierta', 'vencida']);
  const c = { ...s, cerrada: 1010 * MIN };
  expect([1009, 1011].map(m => estadoSesion(c, m * MIN))).toEqual(['abierta', 'cerrada']);
  [null, {}, { ...s, tipo: 'otro' }].forEach(x => expect(estadoSesion(x, 0)).toBe(''));
});
it('nombre del archivo: tipo, fecha, patente y chofer, sin caracteres raros', () => {
  expect(nombreFoto({ tipo: 'devolucion', fecha: HOY, patente: 'AC 456 EF', chofer: "Ñato D'Ángelo", numero: 2, ext: 'jpg' })).toBe('devolucion-2026-12-23-AC-456-EF-nato-d-angelo-2.jpg');
  expect(nombreFoto({ tipo: 'entrega', fecha: HOY, patente: 'AA199WE', chofer: '', numero: 1, ext: 'png' })).toBe('entrega-2026-12-23-AA199WE-sin-chofer-1.png');
});
it('las fotos de un tipo, de la más nueva a la más vieja', () => {
  const f = (name, fecha, cat = 'fotos') => ({ name, fecha, cat });
  const files = [f('entrega-a.jpg', '2026-12-01'), f('entrega-b.jpg', '2026-12-05'), f('entrega-c.jpg', '2026-12-05'), f('devolucion-d.jpg', '2026-12-06'), f('foto-e.jpg', '2026-12-07'), f('entrega-f.pdf', '2026-12-08', 'contrato')];
  expect(fotosDeTipo(files, 'entrega').map(x => x.name)).toEqual(['entrega-c.jpg', 'entrega-b.jpg', 'entrega-a.jpg']);
  expect(fotosDeTipo(undefined, 'entrega')).toEqual([]);
});

describe('recorrido completo en el bot', () => {
  let db;
  const inicio = new Date(HOY + 'T15:00:00Z').getTime();
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(inicio);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db = {
      cars: [
        { id: 'a1', patente: 'AA199WE', marca: 'Fiat', modelo: 'Cronos', tipo: 'alquiler', choferId: 'd1', monto: 100000, inicio: '2026-12-02', files: [{ id: 'x/vieja.jpg', name: 'foto-vieja.jpg', cat: 'fotos', type: 'image/jpeg', fecha: '2026-01-01' }] },
        { id: 'a2', patente: 'AC456EF', marca: 'Chevrolet', modelo: 'Onix', tipo: 'disponible' },
      ],
      drivers: [{ id: 'd1', nombre: 'Juan Pérez' }], payments: [], gastos: [],
      app_settings: [{ id: 'main', companyName: 'LD Rental' }],
    };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const medios = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['100' + i, 'image/jpeg']).concat([['900', 'application/pdf']]));
  const TICKET = { es_factura: true, proveedor: 'YPF', fecha: HOY, total: 5000, concepto: 'nafta', categoria: 'combustible', patente: '', km: 0, tipo_comprobante: 'ticket', observaciones: '' };
  // La IA ve un ticket en cualquier foto: si una foto de la sesión llegara a ese flujo, se notaría.
  const bot = (o = {}) => cargarFuncion('whatsapp-webhook', db, { medios, ia: async () => TICKET, ...o });
  const foto = (i, caption) => ({ foto: { image: { id: '100' + i, caption } } });
  const pasan = minutos => vi.setSystemTime(Date.now() + minutos * MIN);
  const nuevas = (id = 'a1') => (db.cars.find(c => c.id === id).files || []).filter(f => f.id !== 'x/vieja.jpg');

  it('entrega, fotos, listo: quedan en el auto con tipo, fecha y chofer', async () => {
    const f = bot({ rol: 'empleado' });
    const abre = await whatsapp(f, { texto: 'Entrega AA199WE' });
    expect(abre).toContain('Entrega de AA199WE');
    expect(abre).toContain('Juan Pérez');
    expect(abre).toContain('cmd:listo');
    expect(await whatsapp(f, foto(1))).toContain('Foto 1 guardada (entrega de AA199WE)');
    expect(await whatsapp(f, foto(2, 'rayón en la puerta'))).toContain('Foto 2 guardada');
    expect(nuevas()).toEqual([
      expect.objectContaining({ name: 'entrega-2026-12-23-AA199WE-juan-perez-1.jpg', cat: 'fotos', type: 'image/jpeg', fecha: HOY, nota: 'Chofer: Juan Pérez' }),
      expect.objectContaining({ name: 'entrega-2026-12-23-AA199WE-juan-perez-2.jpg', nota: 'Chofer: Juan Pérez · rayón en la puerta' }),
    ]);
    expect(nuevas().map(x => x.id)).toEqual(f.subidas.map(x => x.path));
    expect(db.cars[0].files).toHaveLength(3);
    expect(f.pedidosIA).toEqual([]);
    expect(await whatsapp(f, { texto: 'listo' })).toContain('Entrega de AA199WE: se guardaron 2 fotos');
    expect(await whatsapp(f, { texto: 'listo' })).toContain('No hay ninguna sesión');
    expect(db.app_settings[0]).toEqual({ id: 'main', companyName: 'LD Rental' });
  });
  it('un álbum: las fotos que llegan juntas se guardan todas', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'devolución AA199WE' });
    await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map(i => whatsapp(f, foto(i))));
    expect(nuevas()).toHaveLength(8);
    expect(new Set(nuevas().map(x => x.name)).size).toBe(8);
    expect(nuevas().every(x => x.name.startsWith('devolucion-'))).toBe(true);
    expect(await whatsapp(f, { texto: 'listo' })).toContain('se guardaron 8 fotos');
  });
  it('si Meta repite la foto desde otra instancia no se duplica', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'entrega AA199WE' });
    await whatsapp(f, foto(1));
    expect(await whatsapp(f, foto(1))).not.toContain('guardada');
    expect(await whatsapp(bot(), foto(1))).not.toContain('guardada');
    expect(nuevas()).toHaveLength(1);
  });
  it('la sesión no depende de la memoria de la función', async () => {
    await whatsapp(bot(), { texto: 'entrega AA199WE' });
    expect(await whatsapp(bot(), foto(1))).toContain('Foto 1 guardada');
    expect(await whatsapp(bot(), { texto: 'Listo.' })).toContain('se guardó 1 foto');
  });
  it('después de "listo", las fotos vuelven al flujo de siempre; las mandadas antes todavía entran', async () => {
    const f = bot(), antes = Math.floor(inicio / 1000);
    await whatsapp(f, { texto: 'entrega AA199WE' });
    pasan(1);
    expect(await whatsapp(f, { texto: 'listo' })).toContain('no se guardó ninguna foto');
    pasan(1);
    expect(await whatsapp(f, { ...foto(1), hora: antes + 30 })).toContain('Foto 1 guardada');
    expect(await whatsapp(f, { ...foto(2), hora: antes + 100 })).toContain('¿De qué auto es este gasto?');
    expect(nuevas()).toHaveLength(1);
  });
  it('si queda abierta vence a los 30 minutos de la última foto, y avisa una sola vez', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'entrega AA199WE' });
    pasan(20); expect(await whatsapp(f, foto(1))).toContain('guardada');
    pasan(20); expect(await whatsapp(f, foto(2))).toContain('guardada');
    pasan(31);
    const tarde = await whatsapp(f, foto(3));
    expect(tarde).toContain('se cerró sola');
    expect(tarde).toContain('se guardaron 2 fotos');
    expect(tarde).toContain('¿De qué auto es este gasto?');
    expect(await whatsapp(f, foto(4))).not.toContain('se cerró sola');
    expect(nuevas()).toHaveLength(2);
    expect(await whatsapp(f, { texto: 'listo' })).toContain('La sesión ya se había cerrado sola');
  });
  it('un pedido explícito o un PDF no se guardan como foto de la entrega', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'entrega AA199WE' });
    expect(await whatsapp(f, foto(1, 'gasto 5000 nafta AA199WE'))).toContain('¿Registro este gasto?');
    expect(await whatsapp(f, foto(2, 'poliza AA199WE'))).toContain('Guardado como póliza de seguro de AA199WE');
    expect(await whatsapp(f, { foto: { document: { id: '900', mime_type: 'application/pdf' } } })).toContain('¿De qué auto es este gasto?');
    expect(fotosDeTipo(db.cars[0].files, 'entrega')).toEqual([]);
    expect(await whatsapp(f, foto(3, 'AA199WE'))).toContain('Foto 1 guardada');
  });
  it('abrir otra cierra la anterior; repetir el comando sigue con la misma', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'entrega AA199WE' });
    await whatsapp(f, foto(1));
    expect(await whatsapp(f, { texto: 'entrega AA199WE' })).toContain('ya estaba abierta, con 1 foto');
    const otra = await whatsapp(f, { texto: 'devolucion AC456EF' });
    expect(otra).toContain('Cerré la sesión anterior (entrega de AA199WE): se guardó 1 foto');
    expect(otra).toContain('Sin chofer asignado');
    await whatsapp(f, foto(2));
    expect(nuevas('a2')).toEqual([expect.objectContaining({ name: 'devolucion-2026-12-23-AC456EF-sin-chofer-1.jpg', nota: 'Chofer: sin asignar' })]);
    expect(await whatsapp(f, { texto: 'listo' })).toContain('Devolución de AC456EF: se guardó 1 foto');
  });
  it('el comando escrito en la primera foto abre la sesión y la guarda', async () => {
    const f = bot();
    expect(await whatsapp(f, foto(1, 'Entrega AA199WE'))).toContain('Foto 1 guardada');
    expect(await whatsapp(f, foto(2))).toContain('Foto 2 guardada');
    expect(nuevas()[0].nota).toBe('Chofer: Juan Pérez');
  });
  it('muestra las últimas fotos del tipo pedido, también a consulta', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'entrega AA199WE' });
    for (let i = 0; i < 12; i++) await whatsapp(f, foto(i));
    await whatsapp(f, { texto: 'devolucion AA199WE' });
    await whatsapp(f, foto(1));
    const v = bot({ rol: 'consulta' });
    await whatsapp(v, { texto: 'fotos entrega AA199WE' });
    const imagenes = v.mensajes.map(x => JSON.parse(x)).filter(x => x.type === 'image');
    expect(imagenes).toHaveLength(10);
    expect(imagenes[0].image).toEqual({ link: 'http://firmado/' + fotosDeTipo(db.cars[0].files, 'entrega')[0].id, caption: 'Entrega de AA199WE · 23/12/2026 · Chofer: Juan Pérez' });
    expect(v.mensajes.at(-1)).toContain('10 más recientes de 12');
    const d = await whatsapp(bot(), { texto: 'fotos devolución AA199WE' });
    expect(d.match(/http:\/\/firmado/g)).toHaveLength(1);
    expect(await whatsapp(bot(), { texto: 'fotos entrega AC456EF' })).toContain('no tiene fotos de entrega');
  });
  it('en texto libre lo entiende la IA, aunque tenga la patente', async () => {
    const f = bot({ comando: () => 'entrega AA199WE' });
    expect(await whatsapp(f, { texto: 'Le estoy por sacar fotos a la entrega del AA199WE' })).toContain('Entrega de AA199WE');
    expect(f.pedidosIA).toHaveLength(1);
    expect(await whatsapp(f, foto(1))).toContain('Foto 1 guardada');
  });
  it('permisos: consulta no abre, no cierra ni guarda', async () => {
    const f = bot({ rol: 'consulta' });
    for (const m of [{ texto: 'entrega AA199WE' }, { texto: 'listo' }, foto(1), foto(2, 'entrega AA199WE')]) expect(await whatsapp(f, m)).toContain('no tiene permiso');
    const ia = bot({ rol: 'consulta', comando: () => 'entrega AA199WE' });
    expect(await whatsapp(ia, { texto: 'arrancamos con la entrega del AA199WE' })).toContain('no tiene permiso');
    expect([f.subidas, nuevas(), db.app_settings.length]).toEqual([[], [], 1]);
  });
  it('sin patente, o con una que no es de la flota, pregunta', async () => {
    const f = bot();
    expect(await whatsapp(f, { texto: 'entrega' })).toContain('¿De qué auto?');
    expect(await whatsapp(f, { texto: 'devolución ZZ999ZZ' })).toContain('No encontré ZZ999ZZ en la flota');
    expect(await whatsapp(f, { texto: 'entrega Onix' })).toContain('Entrega de AC456EF');
  });
  it('si no se puede subir la foto lo dice y no toca el auto', async () => {
    const f = bot({ subidaFalla: true });
    await whatsapp(f, { texto: 'entrega AA199WE' });
    expect(await whatsapp(f, foto(1))).toContain('No se pudo guardar el archivo');
    expect(nuevas()).toEqual([]);
  });
});
