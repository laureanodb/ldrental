// Choferes atrasados por WhatsApp: reglas puras y el recorrido completo con el código real del bot.
// Nada sale a WhatsApp: los envíos quedan en memoria, y así se controla a quién se le escribe.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { desdeImpago, mensajePlantilla } from '../supabase/functions/_shared/recordatorio.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-23'; // miércoles, día de cobro
const ADMIN = '5491100000000', JUAN = '5491155551234';
const PLANTILLA = { WHATSAPP_TEMPLATE_RECORDATORIO: 'recordatorio_pago' };

it('desde cuándo se debe: lo pagado cubre primero lo más viejo', () => {
  const L = [{ desde: '2026-12-16', monto: 100 }, { desde: '2026-12-09', monto: 100 }];
  expect(desdeImpago(L, 0)).toBe('2026-12-09');
  expect(desdeImpago(L, 100)).toBe('2026-12-16');
  expect(desdeImpago(L, 200)).toBe('');
});
it('la plantilla no lleva variables vacías ni con saltos de línea', () => {
  const m = mensajePlantilla('p', 'es_AR', ['Juan\n Pérez', '', 'AB123CD']);
  expect(m.template.components[0].parameters.map(p => p.text)).toEqual(['Juan Pérez', '-', 'AB123CD']);
});

describe('recorrido completo en el bot', () => {
  let db;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db = {
      cars: [
        // Vencieron el 9, el 16 y el 23, y pagó uno: debe desde el 16.
        { id: 'a1', patente: 'AB123CD', marca: 'Fiat', modelo: 'Cronos', tipo: 'alquiler', choferId: 'd1', monto: 100000, inicio: '2026-12-02' },
        { id: 'a2', patente: 'AC456EF', tipo: 'alquiler', choferId: 'd2', monto: 70000, inicio: '2026-12-16' },
        { id: 'a3', patente: 'AD789GH', tipo: 'alquiler', choferId: 'd3', monto: 90000, inicio: '2026-12-16' },
      ],
      drivers: [
        { id: 'd1', nombre: 'Juan Pérez', tel: '011 15 5555-1234' },
        { id: 'd2', nombre: 'Ana Gómez' },
        { id: 'd3', nombre: 'Luis Alba', tel: '1155550000' },
      ],
      // La primera semana de un contrato que arranca un miércoles son 8 días.
      payments: [
        { id: 'p1', carId: 'a1', choferId: 'd1', tipo: 'alquiler', monto: 114286, fecha: '2026-12-09' },
        { id: 'p2', carId: 'a3', choferId: 'd3', tipo: 'alquiler', monto: 102857, fecha: '2026-12-23' },
      ],
    };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const bot = (o = {}) => cargarFuncion('whatsapp-webhook', db, o);
  const enviados = f => f.mensajes.map(x => JSON.parse(x)).filter(x => x.type);
  const aOtros = f => enviados(f).filter(x => x.to !== ADMIN);
  const cuerpo = x => (x.text ? x.text.body : x.interactive.body.text).replace(/\u00a0/g, ' ');
  const ultimo = f => cuerpo(enviados(f).at(-1));
  const tarjetas = f => enviados(f).filter(x => x.interactive && x.interactive.action.buttons[0].reply.title === 'Recordatorio')
    .map(x => ({ texto: cuerpo(x), accion: JSON.parse(x.interactive.action.buttons[0].reply.id.slice(3)) }));
  const linkDe = f => new URL(ultimo(f).match(/https:\/\/wa\.me\/\S+/)[0]);
  const recordar = d => ({ accion: { a: 'recordar', d, ts: Math.floor(Date.now() / 60000) } });

  it('lista a los que deben, del más atrasado al menos, con un botón cada uno', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'Atrasados' });
    const T = tarjetas(f);
    expect(T).toHaveLength(2);
    expect(T[0].texto).toContain('Juan Pérez* — AB123CD\nDebe $ 200.000 · 7 días de atraso');
    expect(T[1].texto).toMatch(/Ana Gómez\* — AC456EF\nDebe \$ 80\.000 · sin días de atraso\n📵 Sin teléfono/);
    expect(T[0].accion).toMatchObject({ a: 'recordar', d: 'd1' });
    expect(cuerpo(enviados(f)[0])).toContain('Total: $ 280.000');
  });
  it('listar no le manda nada a ningún chofer, con o sin plantilla y se pida como se pida', async () => {
    for (const secrets of [{}, PLANTILLA]) for (const texto of ['atrasados', 'choferes atrasados', '¿Quiénes están atrasados?', 'atrasados pagina 2']) {
      const f = bot({ secrets });
      await whatsapp(f, { texto });
      expect(tarjetas(f)).toHaveLength(2);
      expect(aOtros(f)).toEqual([]);
      expect(enviados(f).some(x => x.type === 'template')).toBe(false);
    }
  });
  it('en lenguaje libre la IA solo llega a la lista', async () => {
    const f = bot({ secrets: PLANTILLA, comando: () => 'atrasados' });
    await whatsapp(f, { texto: 'avisale a los que vienen flojos' });
    expect(tarjetas(f)).toHaveLength(2);
    expect(aOtros(f)).toEqual([]);
  });
  it('solo el administrador: no lista ni manda, aunque llegue el botón', async () => {
    for (const rol of ['empleado', 'consulta']) {
      const f = bot({ rol, secrets: PLANTILLA });
      await whatsapp(f, { texto: 'atrasados' });
      await whatsapp(f, recordar('d1'));
      expect(enviados(f).map(cuerpo)).toEqual([expect.stringContaining('no tiene permiso'), expect.stringContaining('no tiene permiso')]);
      expect(aOtros(f)).toEqual([]);
    }
  });
  it('sin plantilla: da el link con el texto listo y no manda nada', async () => {
    const f = bot();
    await whatsapp(f, { texto: 'atrasados' });
    await whatsapp(f, { accion: tarjetas(f)[0].accion });
    const url = linkDe(f);
    expect(url.pathname).toBe('/' + JUAN);
    expect(url.searchParams.get('text').replace(/\u00a0/g, ' ')).toBe('Hola Juan, te escribo por el alquiler del auto AB123CD. Tenés pendiente $ 200.000 (2 semanas de atraso). ¿Cuándo podés pasar a abonarlo? Gracias.');
    expect(ultimo(f)).toContain('Yo no le mandé nada');
    expect(aOtros(f)).toEqual([]);
  });
  it('con plantilla: un solo envío, solo a ese chofer, y confirma', async () => {
    const f = bot({ secrets: PLANTILLA });
    await whatsapp(f, { texto: 'atrasados' });
    const { accion } = tarjetas(f)[0];
    await whatsapp(f, { accion });
    expect(aOtros(f)).toHaveLength(1);
    expect(aOtros(f)[0]).toMatchObject({ to: JUAN, type: 'template', template: { name: 'recordatorio_pago', language: { code: 'es_AR' } } });
    expect(aOtros(f)[0].template.components[0].parameters.map(p => p.text.replace(/\u00a0/g, ' '))).toEqual(['Juan', '$ 200.000', 'AB123CD']);
    expect(ultimo(f)).toContain('✅ Le mandé el recordatorio a Juan Pérez (+' + JUAN + ')');
    await whatsapp(f, { accion });
    expect(ultimo(f)).toContain('ya se lo mandé');
    expect(aOtros(f)).toHaveLength(1);
  });
  it('si Meta la rechaza lo dice, da el link y se puede reintentar', async () => {
    let falla = true;
    const f = bot({ secrets: PLANTILLA, envioFalla: m => (falla && m.type === 'template' ? 'Template name does not exist' : '') });
    await whatsapp(f, recordar('d1'));
    expect(ultimo(f)).toContain('No se pudo mandar');
    expect(ultimo(f)).toContain('Template name does not exist');
    expect(ultimo(f)).not.toContain('✅');
    expect(linkDe(f).pathname).toBe('/' + JUAN);
    falla = false;
    await whatsapp(f, recordar('d1'));
    expect(ultimo(f)).toContain('✅ Le mandé');
  });
  it('si se corta la red no afirma que salió ni que falló', async () => {
    const f = bot({ secrets: PLANTILLA, envioFalla: m => { if (m.type === 'template') throw new Error('red'); return ''; } });
    await whatsapp(f, recordar('d1'));
    expect(ultimo(f)).toContain('no sé si le llegó');
  });
  it('sin teléfono, con uno incompleto o ya al día: avisa y no manda', async () => {
    db.drivers[0].tel = '1234';
    for (const secrets of [{}, PLANTILLA]) {
      const f = bot({ secrets });
      for (const [d, dice] of [['d2', 'no tiene teléfono cargado'], ['d1', 'no parece completo'], ['d3', 'ya está al día'], ['nadie', 'No encontré el chofer']]) {
        await whatsapp(f, recordar(d));
        expect(ultimo(f)).toContain(dice);
        expect(ultimo(f)).not.toContain('wa.me');
      }
      expect(aOtros(f)).toEqual([]);
    }
  });
  it('un botón viejo vence', async () => {
    const f = bot({ secrets: PLANTILLA }), viejo = recordar('d1');
    vi.setSystemTime(new Date('2026-12-26T15:00:00Z'));
    await whatsapp(f, viejo);
    expect(ultimo(f)).toContain('venció');
    expect(aOtros(f)).toEqual([]);
  });
  it('cuotas en dólares y adelantos: suma, cuenta los días y arma el texto', async () => {
    db.cars = [{ id: 'a1', patente: 'AB123CD', tipo: 'financiado', registrarPagosEnApp: true, registrarPagosDesde: '2026-12-09', choferId: 'd1', monto: 100, cuotas: 50, inicio: '2026-12-02' }];
    db.payments = [{ id: 'p', carId: 'a1', choferId: 'd1', tipo: 'cuota', monto: 100, fecha: '2026-12-10' }];
    db.drivers[0].adelantos = [{ monto: 50000, fecha: '2026-11-25' }, { monto: -20000, fecha: '2026-12-01' }];
    const f = bot();
    await whatsapp(f, { texto: 'atrasados' });
    expect(tarjetas(f)[0].texto).toContain('Debe $ 30.000 + US$ 200 · 28 días de atraso');
    await whatsapp(f, { accion: tarjetas(f)[0].accion });
    expect(linkDe(f).searchParams.get('text').replace(/\u00a0/g, ' ')).toContain('por la cuota del auto AB123CD. Tenés pendiente US$ 200 de cuotas (2 semanas de atraso). Además, en pesos: $ 30.000 (adelantos $ 30.000 (4 semanas de atraso)).');
    db.drivers[0].adelantos = [];
    await whatsapp(f, { texto: 'atrasados' });
    expect(tarjetas(f).at(-1).texto).toContain('Debe US$ 200 · 7 días de atraso');
  });
  it('con muchos choferes va por páginas, sin repetir ni saltear', async () => {
    db.payments = [];
    db.drivers = Array.from({ length: 10 }, (_, i) => ({ id: 'x' + i, nombre: 'Chofer ' + i }));
    db.cars = db.drivers.map((d, i) => ({ id: 'c' + i, patente: 'AA10' + i + 'AA', tipo: 'alquiler', choferId: d.id, monto: 1000 * (i + 1), inicio: '2026-12-02' }));
    const f = bot();
    await whatsapp(f, { texto: 'atrasados' });
    expect(tarjetas(f)).toHaveLength(8);
    const mas = enviados(f).at(-1).interactive.action.buttons[0].reply;
    expect(mas).toEqual({ id: 'cmd:atrasados pagina 2', title: 'Ver más' });
    await whatsapp(f, { texto: mas.id.slice(4) });
    expect(new Set(tarjetas(f).map(x => x.accion.d)).size).toBe(10);
  });
  it('nadie debe', async () => {
    db.cars = [];
    const f = bot();
    await whatsapp(f, { texto: 'atrasados' });
    expect(enviados(f)).toHaveLength(1);
    expect(ultimo(f)).toContain('Ningún chofer debe');
  });
});
