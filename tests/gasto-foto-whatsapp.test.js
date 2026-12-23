// Gastos con la foto del ticket por WhatsApp: reglas puras y el recorrido completo con el código real del bot.
// Nada sale a WhatsApp ni a Claude: las respuestas de los dos son de mentira.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { accionGasto, armarGasto, armarIdAccion, buscarDuplicado, descripcionDeTexto, diceGasto, elegirAuto, montoDeTexto, paginaDeAutos } from '../supabase/functions/_shared/gasto-foto.js';
import { limpiarFactura } from '../supabase/functions/_shared/leer-factura.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-23', MD = '1234567890123456';
const TICKET = { es_factura: true, proveedor: 'Lubricentro Sur', cuit: '30-11111111-1', fecha: '2026-12-20', numero: '0001-00001234', total: 85000.5, concepto: 'cambio de aceite y filtro', categoria: 'service', patente: 'AB 123-CD', km: 123456, tipo_comprobante: 'ticket', observaciones: '' };
const leido = o => limpiarFactura({ ...TICKET, ...o });
const autos = [{ id: 'a1', patente: 'AB123CD' }, { id: 'a2', patente: 'AC 456 EF' }];

describe('de lo leído al gasto', () => {
  it('pasa monto, fecha, categoría, concepto, proveedor y km', () => {
    expect(armarGasto(leido(), {}, HOY)).toEqual({ avisos: [], gasto: { monto: 85000.5, fecha: '2026-12-20', categoria: 'service', descripcion: 'Cambio de aceite y filtro', proveedor: 'Lubricentro Sur', km: 123456 } });
  });
  it('sin fecha, futura o imposible: hoy, y avisa', () => {
    ['', '2027-01-05', '2026-02-31'].forEach(fecha => {
      const r = armarGasto(leido({ fecha }), {}, HOY);
      expect(r.gasto.fecha).toBe(HOY);
      expect(r.avisos).toHaveLength(1);
    });
  });
  it('categoría desconocida: otro; descripción de 90 como máximo', () => {
    const { gasto } = armarGasto(leido({ categoria: 'peaje', concepto: 'x'.repeat(200) }), {}, HOY);
    expect(gasto.categoria).toBe('otro');
    expect(gasto.descripcion.length).toBe(90);
  });
  it('avisa si es un presupuesto o si la IA dejó observaciones', () => {
    expect(armarGasto(leido({ tipo_comprobante: 'presupuesto', observaciones: 'Total borroso' }), {}, HOY).avisos.map(a => a.texto).join()).toMatch(/presupuesto.*Total borroso/);
  });
  it('lo escrito pisa lo leído y avisa si el monto es distinto', () => {
    const r = armarGasto(leido(), { monto: 30000, km: 130000, fecha: '2026-12-22', categoria: 'repuestos', descripcion: 'Bujías' }, HOY);
    expect(r.gasto).toEqual({ monto: 30000, fecha: '2026-12-22', categoria: 'repuestos', descripcion: 'Bujías', proveedor: 'Lubricentro Sur', km: 130000 });
    expect(r.avisos).toEqual([{ tipo: 'monto', leido: 85000.5 }]);
  });
});

describe('texto que acompaña a la foto', () => {
  it('reconoce cuándo habla de un gasto', () => {
    ['gasto 30000', 'ticket', 'factura del taller', 'compre bujias', 'pague seguro 45000', 'nafta'].forEach(t => expect(diceGasto(t)).toBe(true));
    ['', 'ab123cd', 'cobre 100000 ab123cd', 'cobre la factura', 'comprobante ab123cd', 'poliza ab123cd'].forEach(t => expect(diceGasto(t)).toBe(false));
  });
  it('los números chicos no pisan el total del ticket', () => {
    expect(montoDeTexto([4, 200000], 85000)).toBe(200000);
    expect(montoDeTexto([10, 40], 85000)).toBe(0);
    expect(montoDeTexto([500], 0)).toBe(500);
  });
  it('limpia la descripción', () => {
    expect(descripcionDeTexto('gasto 30000 aceite 10w40')).toBe('Aceite 10w40');
    expect(descripcionDeTexto('te paso la factura del taller, $ 45.000')).toBe('Taller');
    expect(descripcionDeTexto('compré 4 cubiertas 200 mil km 123456')).toBe('4 cubiertas');
    expect(descripcionDeTexto('ticket')).toBe('');
  });
});

describe('elegir el auto', () => {
  const elegir = o => { const r = elegirAuto({ autos, autoTexto: null, general: false, patenteTexto: '', patenteTicket: '', ...o }); return [r.origen, r.auto && r.auto.id, r.desconocida || '']; };
  it('primero el texto, después el ticket y si no la lista', () => {
    expect(elegir({ autoTexto: autos[1], patenteTexto: 'AC456EF', patenteTicket: 'AB123CD' })).toEqual(['texto', 'a2', '']);
    expect(elegir({ patenteTicket: 'ac-456 ef' })).toEqual(['ticket', 'a2', '']);
    expect(elegir({})).toEqual(['lista', null, '']);
  });
  it('una patente que no es de la flota se avisa y se pregunta', () => {
    expect(elegir({ patenteTicket: 'ZZ999ZZ' })).toEqual(['lista', null, 'ZZ999ZZ']);
    expect(elegir({ patenteTexto: 'AB123CX', patenteTicket: 'AB123CD' })).toEqual(['lista', null, 'AB123CX']);
  });
  it('gasto general si lo pide', () => expect(elegir({ general: true, patenteTicket: 'AB123CD' })).toEqual(['general', null, '']));
  it('la lista entra en 10 filas y recorre toda la flota', () => {
    const flota = n => Array.from({ length: n }, (_, i) => ({ id: 'x' + i, patente: 'AA' + (100 + i) + 'AA' }));
    expect(paginaDeAutos(flota(9))).toMatchObject({ siguiente: 0, autos: { length: 9 } });
    const vistos = []; let desde = 0;
    do { const p = paginaDeAutos(flota(27), desde); expect(p.autos.length).toBeLessThanOrEqual(8); vistos.push(...p.autos.map(a => a.id)); desde = p.siguiente; } while (desde);
    expect(new Set(vistos).size).toBe(27);
  });
});

describe('la acción del botón', () => {
  const g = { monto: 12345678.99, fecha: HOY, categoria: 'combustible', descripcion: 'Descripción "larga" '.repeat(5).slice(0, 90), proveedor: 'Estación de servicio & lubricentro 🚗 del Sur Sociedad Anónima', km: 1234567 };
  it.each([['gasto', 256], ['ga', 200]])('%s entra en %i caracteres sin perder los datos', (paso, max) => {
    const s = armarIdAccion(accionGasto(paso, g, 'abcdefgh1234', MD), max, 29700000);
    expect(s.length).toBeLessThanOrEqual(max);
    const a = JSON.parse(s.slice(3));
    expect(a).toMatchObject({ a: paso, c: 'abcdefgh1234', m: 12345678.99, f: HOY, k: 'combustible', q: 1234567, md: MD, ts: 29700000 });
    expect(g.descripcion.startsWith(a.n) && g.proveedor.startsWith(a.p)).toBe(true);
    expect(a.n.length).toBeGreaterThan(10);
  });
  it('si entra, no acorta nada', () => {
    const a = JSON.parse(armarIdAccion(accionGasto('gasto', { ...g, descripcion: 'Aceite', proveedor: 'YPF' }, 'a1', MD), 256, 1).slice(3));
    expect([a.n, a.p]).toEqual(['Aceite', 'YPF']);
  });
  it('las acciones de siempre: acorta la nota y si no alcanza avisa', () => {
    expect(armarIdAccion({ a: 'rec', n: 'x'.repeat(400) }, 256, 1).length).toBe(256);
    expect(() => armarIdAccion({ a: 'rec', n: 'corto', r: 'x'.repeat(300) }, 256, 1)).toThrow('demasiado larga');
  });
});

describe('duplicados', () => {
  const g = { monto: 85000, fecha: HOY, carId: 'a1', proveedor: 'YPF S.A.' };
  const hay = o => Boolean(buscarDuplicado([{ id: 'g', costo: 85000, fecha: HOY, carId: 'a1', proveedor: '', ...o }], g));
  it('mismo monto y fecha, con el mismo auto o proveedor', () => {
    expect(hay()).toBe(true);
    expect(hay({ carId: 'a2', proveedor: 'ypf' })).toBe(true);
    expect(hay({ carId: 'a2', proveedor: 'Shell' })).toBe(false);
    expect(hay({ carId: 'a2' })).toBe(false);
    expect(hay({ costo: 85001 })).toBe(false);
    expect(hay({ fecha: '2026-12-22' })).toBe(false);
  });
});

describe('recorrido completo en el bot', () => {
  let db;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db = { cars: [{ id: 'a1', patente: 'AB123CD', marca: 'Fiat', modelo: 'Cronos', tipo: 'disponible', km: 120000 }, { id: 'a2', patente: 'AC456EF', tipo: 'disponible', km: 1000 }], drivers: [], payments: [], gastos: [] };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const bot = (ticket, o = {}) => cargarFuncion('whatsapp-webhook', db, { ia: ticket && (async () => { if (ticket instanceof Error) throw ticket; return { ...TICKET, ...ticket }; }), medios: { [MD]: 'image/jpeg' }, ...o });
  const foto = caption => ({ foto: { image: { id: MD, caption } } });
  // Último mensaje interactivo: texto y las acciones de sus botones o filas.
  const interactivo = f => {
    const i = JSON.parse(f.mensajes.at(-1)).interactive;
    const filas = i.type === 'list' ? i.action.sections[0].rows.map(r => ({ id: r.id, titulo: r.title })) : i.action.buttons.map(b => ({ id: b.reply.id, titulo: b.reply.title }));
    filas.forEach(x => expect(x.id.length).toBeLessThanOrEqual(i.type === 'list' ? 200 : 256));
    return { texto: i.body.text.replace(/\u00a0/g, ' '), filas, accion: t => JSON.parse(filas.find(x => x.titulo === t).id.slice(3)) };
  };

  it('foto sin texto: un toque y queda el gasto con el ticket; ofrece actualizar los km', async () => {
    const f = bot({});
    await whatsapp(f, foto());
    const c = interactivo(f);
    expect(c.texto).toContain('AB123CD (Fiat Cronos) · patente leída del ticket');
    ['85.00', 'Lubricentro Sur', 'Cambio de aceite y filtro', '20/12/2026', '123.456 km'].forEach(x => expect(c.texto).toContain(x));
    expect(c.texto).not.toContain('⚠️');
    expect(db.gastos).toEqual([]);
    await whatsapp(f, { accion: c.accion('Registrar') });
    expect(db.gastos).toHaveLength(1);
    expect(db.gastos[0]).toMatchObject({ carId: 'a1', categoria: 'service', fecha: '2026-12-20', costo: 85000.5, km: 123456, proveedor: 'Lubricentro Sur', descripcion: 'Cambio de aceite y filtro', sinFactura: false, origen: 'whatsapp', files: [{ id: f.subidas[0].path, cat: 'factura', type: 'image/jpeg', size: 3 }] });
    expect(db.cars[0].km).toBe(120000);
    await whatsapp(f, { accion: interactivo(f).accion('Actualizar km') });
    expect(db.cars[0].km).toBe(123456);
    expect(await whatsapp(f, { accion: c.accion('Registrar') })).toContain('ya estaba registrado');
    expect(db.gastos).toHaveLength(1);
  });
  it('lo escrito sobre la foto pisa lo leído', async () => {
    const f = bot({});
    await whatsapp(f, foto('gasto 30000 bujías patente AC456EF ayer'));
    const c = interactivo(f);
    expect(c.accion('Registrar')).toMatchObject({ c: 'a2', m: 30000, f: '2026-12-22', k: 'repuestos', n: 'Bujías' });
    expect(c.texto).toContain('El ticket dice patente AB123CD');
    expect(c.texto).toContain('uso el monto que escribiste');
  });
  it('sin patente: lista de autos, después la confirmación', async () => {
    const f = bot({ patente: '' });
    await whatsapp(f, foto());
    const l = interactivo(f);
    expect(l.filas.map(x => x.titulo)).toEqual(['AB123CD', 'AC456EF', 'Gasto general (sin auto)']);
    await whatsapp(f, { accion: l.accion('AC456EF') });
    expect(db.gastos).toEqual([]);
    await whatsapp(f, { accion: interactivo(f).accion('Registrar') });
    expect(db.gastos[0]).toMatchObject({ carId: 'a2', costo: 85000.5 });
    await whatsapp(f, { accion: l.accion('Gasto general (sin auto)') });
    expect(interactivo(f).texto).toContain('Gasto general (sin auto)');
  });
  it('flota grande: "Más autos" llega hasta el último', async () => {
    db.cars = Array.from({ length: 12 }, (_, i) => ({ id: 'abcdefgh12' + (10 + i), patente: 'AA' + (100 + i) + 'AA', tipo: 'disponible' }));
    const f = bot({ patente: '' });
    await whatsapp(f, foto());
    expect(interactivo(f).filas).toHaveLength(10);
    await whatsapp(f, { accion: interactivo(f).accion('Más autos…') });
    expect(interactivo(f).filas.map(x => x.titulo)).toEqual(['AA108AA', 'AA109AA', 'AA110AA', 'AA111AA', 'Gasto general (sin auto)']);
  });
  it('avisa posible duplicado, sin bloquear', async () => {
    db.gastos = [{ id: 'g1', carId: 'a1', costo: 85000.5, fecha: '2026-12-20', proveedor: '' }];
    const f = bot({});
    await whatsapp(f, foto());
    expect(interactivo(f).texto).toContain('Posible duplicado');
    await whatsapp(f, { accion: interactivo(f).accion('Registrar') });
    expect(db.gastos).toHaveLength(2);
  });
  it('si falla la subida, guarda el gasto igual y avisa', async () => {
    const f = bot({ km: 0 }, { subidaFalla: true });
    await whatsapp(f, foto());
    expect(await whatsapp(f, { accion: interactivo(f).accion('Registrar') })).toContain('No pude guardar la foto');
    expect(db.gastos[0].files).toBeUndefined();
  });
  it('no es un ticket: ayuda sin patente, bitácora con patente', async () => {
    const f = bot({ es_factura: false, total: 0 });
    expect(await whatsapp(f, foto())).toContain('no sé de qué auto es');
    expect(await whatsapp(f, foto('AB123CD'))).toContain('bitácora de fotos de AB123CD');
    expect(db.cars[0].files[0].cat).toBe('fotos');
    expect(db.gastos).toEqual([]);
  });
  it('los comandos de siempre no pasan por la IA', async () => {
    const f = bot({});
    expect(await whatsapp(f, foto('poliza AB123CD'))).toContain('póliza de seguro');
    expect(await whatsapp(f, foto('foto AB123CD'))).toContain('bitácora de fotos');
    expect(await whatsapp(f, foto('comprobante AB123CD'))).toContain('no tiene cobros');
    expect(await whatsapp(f, foto('cobré 100000 AB123CD'))).toContain('no tiene un contrato activo');
    expect(await whatsapp(f, foto('comprobante'))).toContain('no sé de qué auto es');
    expect(f.pedidosIA).toEqual([]);
  });
  it.each([['sin clave', undefined], ['con error', new Error('caída')]])('IA %s: pide mandarlo escrito y no rompe lo demás', async (_n, ticket) => {
    const f = bot(ticket);
    expect(await whatsapp(f, foto())).toContain('gasto MONTO concepto PATENTE');
    expect(await whatsapp(f, foto('ticket AB123CD'))).toContain('gasto MONTO concepto PATENTE');
    expect(await whatsapp(f, foto('AB123CD'))).toContain('bitácora de fotos de AB123CD');
    await whatsapp(f, foto('gasto 30000 aceite AB123CD'));
    expect(interactivo(f).accion('Registrar')).toMatchObject({ m: 30000, c: 'a1', n: 'Aceite', md: MD });
  });
  it('ticket sin total: pide el monto', async () => {
    expect(await whatsapp(bot({ total: 0 }), foto())).toContain('no encontré el total');
  });
  it('lee PDF', async () => {
    const f = bot({}, { medios: { [MD]: 'application/pdf' } });
    await whatsapp(f, { foto: { document: { id: MD, mime_type: 'application/pdf', filename: 'f.pdf' } } });
    expect(f.pedidosIA[0].messages[0].content[0].type).toBe('document');
    await whatsapp(f, { accion: interactivo(f).accion('Registrar') });
    expect(db.gastos[0].files[0].name).toBe('factura-AB123CD-2026-12-20.pdf');
  });
  it('permisos: el empleado carga; consulta no, ni tocando un botón', async () => {
    const e = bot({}, { rol: 'empleado' });
    await whatsapp(e, foto());
    const accion = interactivo(e).accion('Registrar');
    const c = bot({}, { rol: 'consulta' });
    expect(await whatsapp(c, foto())).toContain('no tiene permiso');
    expect(await whatsapp(c, { accion })).toContain('no tiene permiso');
    expect(c.pedidosIA).toEqual([]);
    await whatsapp(e, { accion });
    expect(db.gastos).toHaveLength(1);
  });
  it('el gasto escrito sigue igual', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'gasto 25000 aceite AB123CD ayer' });
    const a = interactivo(f).accion('Registrar');
    expect(a).toMatchObject({ a: 'gasto', c: 'a1', m: 25000, k: 'repuestos', n: 'Aceite', f: '2026-12-22' });
    await whatsapp(f, { accion: a });
    expect(db.gastos[0]).toMatchObject({ id: a.i, km: '', proveedor: '' });
    expect(db.gastos[0].files).toBeUndefined();
  });
});

it('leer-documento devuelve lo mismo que antes para una factura', async () => {
  const f = cargarFuncion('leer-documento', {}, { ia: async () => TICKET });
  const r = await f.pedir('http://f/', { method: 'POST', clave: 'Bearer x', body: { tipo: 'factura', archivo: 'data:image/png;base64,AAAA' } });
  expect(r).toEqual({ ok: true, datos: { esFactura: true, proveedor: 'Lubricentro Sur', cuit: '30111111111', fecha: '2026-12-20', numero: '0001-00001234', total: 85000.5, concepto: 'cambio de aceite y filtro', categoria: 'service', patente: 'AB123CD', km: 123456, tipoComprobante: 'ticket', observaciones: '' } });
  expect(f.pedidosIA[0]).toMatchObject({ max_tokens: 4000, output_config: { effort: 'low', format: { type: 'json_schema' } }, messages: [{ content: [{ type: 'image', source: { media_type: 'image/png', data: 'AAAA' } }, { type: 'text' }] }] });
});
