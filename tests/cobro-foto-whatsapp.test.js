// Cobros con la foto o el PDF del comprobante por WhatsApp: reglas puras y el recorrido completo con el código real del bot.
// Nada sale a WhatsApp ni a Claude: las respuestas de los dos son de mentira.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { accionCobro, armarCobro, buscarCobroDuplicado, cobroDeAccion, elegirChofer, montoExplicito, paginaDeFilas, palabrasDeNombre } from '../supabase/functions/_shared/cobro-foto.js';
import { armarIdAccion } from '../supabase/functions/_shared/gasto-foto.js';
import { ARCHIVO, limpiarArchivo } from '../supabase/functions/_shared/leer-comprobante.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-23', MD = '1234567890123456', MD2 = '2234567890123456';
const SIN_FACTURA = { es_factura: false, proveedor: '', cuit: '', fecha: '', numero: '', total: 0, concepto: '', categoria: 'otro', patente: '', km: 0, tipo_comprobante: 'otro', observaciones: '' };
const PAGO = { es_comprobante: true, monto: 100000, moneda: 'ARS', fecha: '2026-12-22', metodo: 'mercadopago', pagador: 'PEREZ JUAN CARLOS', destinatario: 'LD Rental', referencia: '98765432101', observaciones: '', pagador_cuit: '20-30111222-3', pagador_cuenta: 'juan.perez.mp' };
const transferencia = o => ({ clase: 'transferencia', ...SIN_FACTURA, comprobante: { ...PAGO, ...o } });
const leido = o => limpiarArchivo(transferencia(o)).comprobante;

describe('lo que lee la IA', () => {
  it('separa el comprobante; un ticket queda como siempre', () => {
    expect(leido()).toMatchObject({ monto: 100000, fecha: '2026-12-22', metodo: 'mercadopago', pagador: 'PEREZ JUAN CARLOS', cuit: '20301112223', cuenta: 'juan.perez.mp', referencia: '98765432101' });
    expect(limpiarArchivo({ ...transferencia(), clase: 'gasto' }).comprobante).toBeUndefined();
  });
  it('el esquema pide todos los campos que define', () => {
    for (const s of [ARCHIVO.schema, ARCHIVO.schema.properties.comprobante]) expect([...s.required].sort()).toEqual(Object.keys(s.properties).sort());
  });
});

describe('encontrar al chofer', () => {
  const D = [{ id: 'd1', nombre: 'Juan Pérez', dni: '30.111.222' }, { id: 'd2', nombre: 'Juan Carlos Gómez' }, { id: 'd3', nombre: 'Pedro González', cuit: '20-28999888-1' }];
  const elegir = (pago, texto = '', choferes = D) => { const r = elegirChofer({ choferes, palabras: palabrasDeNombre(texto), pago }); return r.chofer ? r.chofer.id : r.posibles.map(d => d.id); };
  it('por nombre, en cualquier orden y con errores de tipeo', () => {
    expect(elegir({ pagador: 'PEREZ JUAN CARLOS' })).toBe('d1');
    expect(elegir({ pagador: 'Pedro Gonzales' })).toBe('d3');
    expect(elegir({ cuenta: 'pedro.gonzalez.mp' })).toBe('d3');
  });
  it('por CUIT o por el DNI que lleva adentro', () => {
    expect(elegir({ pagador: 'Otra Persona', cuit: '20301112223' })).toBe('d1');
    expect(elegir({ cuit: '20289998881' })).toBe('d3');
    expect(elegir({ cuit: '28999888' })).toBe('d3');
  });
  it('si no es claro, no elige', () => {
    expect(elegir({ pagador: 'Juan Carlos López' })).toEqual(['d2']);
    expect(elegir({ pagador: 'Juan' })).toEqual(['d1', 'd2']);
    expect(elegir({ pagador: 'Marta Suárez' })).toEqual([]);
    expect(elegir({ pagador: 'Juan Perez' }, '', [...D, { id: 'd4', nombre: 'Juan Perez' }])).toEqual(['d1', 'd4']);
  });
  it('el texto manda sobre lo leído', () => {
    expect(elegir({ pagador: 'Juan Pérez' }, 'Pedro')).toBe('d3');
    expect(elegir({ pagador: 'Marta Suárez' }, 'gonsalez')).toBe('d3');
    expect(elegir({ pagador: 'Juan Pérez' }, 'gonsalez')).toEqual(['d3', 'd1']);
    expect(elegir({ pagador: 'Juan Pérez' }, 'juan')).toBe('d1');
  });
});

describe('armar el cobro', () => {
  it('sin texto usa lo leído', () => {
    expect(armarCobro(leido(), {}, HOY)).toEqual({ avisos: [], cobro: { monto: 100000, fecha: '2026-12-22', moneda: 'ARS', metodo: 'mercadopago', ref: '98765432101', pagador: 'PEREZ JUAN CARLOS' } });
  });
  it('lo escrito pisa lo leído y avisa si el monto es distinto', () => {
    const r = armarCobro(leido(), { monto: 90000, fecha: '2026-12-21', metodo: 'transferencia' }, HOY);
    expect(r.cobro).toMatchObject({ monto: 90000, fecha: '2026-12-21', metodo: 'transferencia', moneda: '' });
    expect(r.avisos).toEqual([{ tipo: 'monto', leido: 100000, moneda: 'ARS' }]);
  });
  it('fecha ausente, futura o vieja: avisa', () => {
    for (const fecha of ['', '2027-01-05', '2026-02-31']) { const r = armarCobro(leido({ fecha }), {}, HOY); expect(r.cobro.fecha).toBe(HOY); expect(r.avisos).toHaveLength(1); }
    expect(armarCobro(leido({ fecha: '2026-10-01' }), {}, HOY).avisos[0].texto).toContain('hace 83 días');
  });
  it('un número chico pegado al verbo es el monto; una cantidad de semanas no', () => {
    expect(['cobre 250 juan', 'cobre 2 semanas juan', 'transferencia 250'].map(montoExplicito)).toEqual([true, false, false]);
  });
});

describe('duplicados', () => {
  const x = { monto: 100000, fecha: HOY, choferId: 'd1', ref: 'AB-1234' };
  const hay = o => buscarCobroDuplicado([{ id: 'p', monto: 100000, fecha: HOY, choferId: 'd1', ...o }], x);
  it('mismo monto, fecha y chofer, o mismo número de operación', () => {
    expect(hay().porRef).toBe(false);
    expect(hay({ choferId: 'd2' }) || hay({ monto: 1 }) || hay({ fecha: '2026-12-22' })).toBe(null);
    expect(hay({ choferId: 'd2', monto: 1, comprobanteRef: 'ab 1234' }).porRef).toBe(true);
    expect(hay({ choferId: 'd2', monto: 1, nota: 'Op. AB-1234 · de Juan' }).porRef).toBe(true);
  });
  it('sin número de operación no confunde cobros', () => {
    expect(buscarCobroDuplicado([{ id: 'p', monto: 1, fecha: HOY, choferId: 'd1' }], { ...x, ref: '' })).toBe(null);
  });
});

it('la acción de la lista entra en 200 caracteres aun en el peor caso y conserva los datos', () => {
  const x = { monto: 12345678.99, fecha: HOY, metodo: 'transferencia', moneda: 'ARS', ref: 'X'.repeat(40), pagador: 'Nombre larguísimo de una persona '.repeat(3), seguro: true, aCuenta: true, parcial: true };
  for (const [paso, id, extra] of [['cc', 'abcdefgh1234', {}], ['cl', '', { o: 108 }]]) {
    const s = armarIdAccion({ ...accionCobro(paso, x, id, MD), ...extra }, 200, 29700000);
    expect(s.length).toBeLessThanOrEqual(200);
    const r = cobroDeAccion(JSON.parse(s.slice(3)));
    expect(r).toEqual({ ...x, pagador: r.pagador });
    expect(x.pagador.startsWith(r.pagador)).toBe(true);
  }
});
it('la lista pagina de a 10 y recorre todo', () => {
  const L = Array.from({ length: 25 }, (_, i) => i), vistos = []; let desde = 0;
  do { const p = paginaDeFilas(L, desde); expect(p.filas.length + (p.siguiente ? 1 : 0)).toBeLessThanOrEqual(10); vistos.push(...p.filas); desde = p.siguiente; } while (desde);
  expect(vistos).toEqual(L);
});

describe('recorrido completo en el bot', () => {
  let db;
  const auto = (id, patente, choferId, o) => ({ id, patente, tipo: 'alquiler', choferId, inicio: '2026-12-01', monto: 100000, ...o });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db = {
      cars: [auto('a1', 'AB123CD', 'd1'), auto('a2', 'AC456EF', 'd2'), auto('a3', 'AD789GH', '', { tipo: 'disponible' })],
      drivers: [{ id: 'd1', nombre: 'Juan Pérez' }, { id: 'd2', nombre: 'Pedro González' }], payments: [], gastos: [],
    };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const bot = (pago, o = {}) => cargarFuncion('whatsapp-webhook', db, { ia: pago && (async () => { if (pago instanceof Error) throw pago; return pago.clase ? pago : transferencia(pago); }), medios: { [MD]: 'image/jpeg', [MD2]: 'application/pdf' }, ...o });
  const foto = (caption, id = MD) => ({ foto: { image: { id, caption } } });
  // Último mensaje interactivo: texto y las acciones de sus botones o filas.
  const interactivo = f => {
    const i = JSON.parse(f.mensajes.at(-1)).interactive;
    const filas = i.type === 'list' ? i.action.sections[0].rows.map(r => ({ id: r.id, titulo: r.title })) : i.action.buttons.map(b => ({ id: b.reply.id, titulo: b.reply.title }));
    filas.forEach(x => expect(x.id.length).toBeLessThanOrEqual(i.type === 'list' ? 200 : 256));
    return { texto: i.body.text.replace(/\u00a0/g, ' '), filas: filas.map(x => x.titulo), accion: t => JSON.parse(filas.find(x => x.titulo === t).id.slice(3)) };
  };

  it('foto sin texto: propone, no guarda nada hasta confirmar y adjunta el comprobante', async () => {
    const f = bot({});
    await whatsapp(f, foto());
    const c = interactivo(f);
    ['¿Registro este cobro?', 'AB123CD — Juan Pérez', '100.000', 'MercadoPago', '22/12/2026', 'Lo pagó PEREZ JUAN CARLOS', '20301112223', 'juan.perez.mp', 'Op. 98765432101'].forEach(x => expect(c.texto).toContain(x));
    expect(c.texto).not.toContain('⚠️');
    expect([db.payments, db.gastos, f.subidas]).toEqual([[], [], []]);
    expect(await whatsapp(f, { accion: c.accion('Registrar') })).toContain('Cobro registrado');
    expect(db.payments).toHaveLength(1);
    expect(db.payments[0]).toMatchObject({ carId: 'a1', choferId: 'd1', tipo: 'alquiler', monto: 100000, fecha: '2026-12-22', metodo: 'mercadopago', origen: 'whatsapp', comprobanteRef: '98765432101', files: [{ id: f.subidas[0].path, name: 'comprobante-AB123CD-2026-12-22.jpg', cat: 'comprobante', type: 'image/jpeg' }] });
    expect(await whatsapp(f, { accion: c.accion('Registrar') })).toContain('ya estaba registrado');
    expect(db.payments).toHaveLength(1);
  });
  it('lee PDF', async () => {
    const f = bot({});
    await whatsapp(f, { foto: { document: { id: MD2, mime_type: 'application/pdf', filename: 'c.pdf' } } });
    expect(f.pedidosIA[0].messages[0].content[0].type).toBe('document');
    await whatsapp(f, { accion: interactivo(f).accion('Registrar') });
    expect(db.payments[0].files[0].name).toBe('comprobante-AB123CD-2026-12-22.pdf');
  });
  it('el texto manda: auto, chofer, monto, fecha y método', async () => {
    const f = bot({});
    await whatsapp(f, foto('AC456EF 90000 ayer por cbu'));
    expect(interactivo(f).accion('Registrar')).toMatchObject({ c: 'a2', m: 90000, f: '2026-12-22', me: 'transferencia' });
    expect(interactivo(f).texto).toContain('uso el monto que escribiste');
    expect(interactivo(f).texto).toContain('No parece haberlo pagado Pedro González');
    for (const t of ['Pedro', 'transferencia de Pedro Gonzales', 'cobré 80000 Pedro']) { await whatsapp(f, foto(t)); expect(interactivo(f).accion('Registrar').c).toBe('a2'); }
    expect(interactivo(f).accion('Registrar').m).toBe(80000);
    await whatsapp(f, foto('cobré AB123CD a cuenta'));
    expect(interactivo(f).accion('Registrar')).toMatchObject({ c: 'a1', m: 100000, ac: 1 });
  });
  it('chofer desconocido: lista, elección y recién ahí la confirmación', async () => {
    const f = bot({ pagador: 'Marta Suárez', pagador_cuit: '', pagador_cuenta: '' });
    await whatsapp(f, foto());
    const l = interactivo(f);
    expect(l.filas).toEqual(['Juan Pérez', 'Pedro González']);
    await whatsapp(f, { accion: l.accion('Pedro González') });
    expect(db.payments).toEqual([]);
    expect(interactivo(f).texto).toContain('Lo pagó Marta Suárez');
    await whatsapp(f, { accion: interactivo(f).accion('Registrar') });
    expect(db.payments[0]).toMatchObject({ carId: 'a2', choferId: 'd2', monto: 100000, comprobanteRef: '98765432101' });
  });
  it('varios posibles: solo esos, con salida al resto; un chofer con dos autos elige el auto', async () => {
    db.drivers.push({ id: 'd4', nombre: 'Juan Perez' }); db.cars.push(auto('a4', 'AE111AA', 'd4'));
    const f = bot({});
    await whatsapp(f, foto());
    expect(interactivo(f).filas).toEqual(['Juan Pérez', 'Juan Perez', 'Otro chofer…']);
    await whatsapp(f, { accion: interactivo(f).accion('Otro chofer…') });
    expect(interactivo(f).filas).toHaveLength(3);
    db.cars.push(auto('a5', 'AF222BB', 'd2'));
    await whatsapp(f, foto('Pedro'));
    expect(interactivo(f).filas).toEqual(['Pedro González', 'Pedro González', 'Otro chofer…']);
  });
  it('muchos choferes: "Más choferes" llega al último', async () => {
    db.drivers = Array.from({ length: 12 }, (_, i) => ({ id: 'x' + i, nombre: 'Chofer ' + String.fromCharCode(65 + i) }));
    db.cars = db.drivers.map((d, i) => auto('abcdefgh12' + (10 + i), 'AA' + (100 + i) + 'AA', d.id));
    const f = bot({});
    await whatsapp(f, foto());
    expect(interactivo(f).filas).toHaveLength(10);
    await whatsapp(f, { accion: interactivo(f).accion('Más choferes…') });
    expect(interactivo(f).filas).toEqual(['Chofer J', 'Chofer K', 'Chofer L']);
  });
  it('patente que no es de la flota: avisa y pregunta', async () => {
    const f = bot({});
    await whatsapp(f, foto('ZZ999ZZ'));
    expect(interactivo(f).texto).toContain('ZZ999ZZ no está en la flota');
    expect(interactivo(f).filas).toEqual(['Juan Pérez', 'Otro chofer…']);
  });
  it('avisa duplicados, sin bloquear', async () => {
    db.payments = [{ id: 'p1', carId: 'a1', choferId: 'd1', tipo: 'alquiler', monto: 100000, fecha: '2026-12-22' }];
    const f = bot({});
    await whatsapp(f, foto());
    expect(interactivo(f).texto).toContain('Posible duplicado');
    await whatsapp(f, { accion: interactivo(f).accion('Registrar') });
    expect(db.payments).toHaveLength(2);
    db.payments = [{ id: 'p1', carId: 'a2', choferId: 'd2', tipo: 'alquiler', monto: 5, fecha: '2026-12-01', comprobanteRef: '98765432101' }];
    await whatsapp(f, foto());
    expect(interactivo(f).texto).toContain('con ese número de operación');
  });
  it('avisa también si esa transferencia está cargada como depósito, con el número en la nota', async () => {
    db.depositos = [{ id: 'dep1', driverId: 'd2', monto: 5, fecha: '2026-12-01', tipo: 'garantia', nota: 'op 987-654-32101' }];
    const f = bot({});
    await whatsapp(f, foto());
    expect(interactivo(f).texto).toContain('ya hay un cobro con ese número de operación: $ 5 del 01/12/2026 de Pedro González');
  });
  it('el mismo comprobante mandado dos veces: el segundo botón vuelve a preguntar', async () => {
    const f = bot({});
    await whatsapp(f, foto()); const uno = interactivo(f).accion('Registrar');
    await whatsapp(f, foto('', MD2)); const dos = interactivo(f).accion('Registrar');
    await whatsapp(f, { accion: uno });
    await whatsapp(f, { accion: dos });
    expect(db.payments).toHaveLength(1);
    expect(interactivo(f).texto).toContain('Posible duplicado');
    await whatsapp(f, { accion: interactivo(f).accion('Registrar') });
    expect(db.payments).toHaveLength(2);
  });
  it('financiado en dólares con comprobante en pesos: no lo registra como dólares', async () => {
    db.cars[0] = auto('a1', 'AB123CD', 'd1', { tipo: 'financiado', monto: 250 });
    const f = bot({});
    expect(await whatsapp(f, foto())).toContain('se cobra en dólares');
    await whatsapp(f, foto('cobré 250 Juan'));
    expect(interactivo(f).texto).toContain('US$ 250');
    expect(interactivo(f).accion('Registrar')).toMatchObject({ c: 'a1', m: 250 });
  });
  it('pago de seguro si lo dice el texto', async () => {
    const f = bot({ monto: 45000 });
    await whatsapp(f, foto('cobré seguro AB123CD'));
    await whatsapp(f, { accion: interactivo(f).accion('Registrar') });
    expect(db.payments[0]).toMatchObject({ tipo: 'seguro', monto: 45000 });
  });
  it('auto sin contrato: no propone nada', async () => {
    expect(await whatsapp(bot({}), foto('AD789GH'))).toContain('no tiene un contrato activo');
  });
  it('permisos: ni empleado ni consulta, tampoco tocando un botón', async () => {
    const a = bot({ pagador: 'Marta Suárez', pagador_cuit: '', pagador_cuenta: '' });
    await whatsapp(a, foto()); const elegir = interactivo(a).accion('Juan Pérez');
    await whatsapp(a, { accion: elegir }); const registrar = interactivo(a).accion('Registrar');
    for (const rol of ['empleado', 'consulta']) {
      const f = bot({}, { rol });
      for (const t of ['', 'cobré Juan', 'comprobante']) expect(await whatsapp(f, foto(t))).toContain('no tiene permiso');
      for (const accion of [elegir, { ...elegir, a: 'cl' }, registrar]) expect(await whatsapp(f, { accion })).toContain('no tiene permiso');
    }
    expect(db.payments).toEqual([]);
  });
  it('si dice que es un gasto, es un gasto aunque sea una transferencia', async () => {
    const f = bot({ destinatario: 'Gomería Sur' });
    await whatsapp(f, foto('gasto gomeria AB123CD'));
    expect(interactivo(f).accion('Registrar')).toMatchObject({ a: 'gasto', c: 'a1', m: 100000, f: '2026-12-22', p: 'Gomería Sur' });
  });
  it('un ticket con el texto "comprobante" sigue el camino de los gastos', async () => {
    const f = bot({ clase: 'gasto', ...SIN_FACTURA, es_factura: true, total: 5000, fecha: HOY, patente: 'AB123CD' });
    await whatsapp(f, foto('comprobante'));
    expect(interactivo(f).accion('Registrar')).toMatchObject({ a: 'gasto', m: 5000 });
  });
  it('"comprobante PATENTE" se sigue guardando en el último cobro, sin IA', async () => {
    db.payments = [{ id: 'p1', carId: 'a1', choferId: 'd1', tipo: 'alquiler', monto: 100000, fecha: '2026-12-16' }];
    const f = bot({});
    expect(await whatsapp(f, foto('comprobante AB123CD'))).toContain('Guardé el comprobante');
    expect([db.payments.length, db.payments[0].files.length, f.pedidosIA.length]).toEqual([1, 1, 0]);
  });
  it('sin clave de IA todo sigue como antes; si la IA falla, pide mandarlo escrito', async () => {
    expect(await whatsapp(bot(), foto('comprobante'))).toContain('no sé de qué auto es');
    const f = bot(new Error('caída'));
    expect(await whatsapp(f, foto('transferencia Juan'))).toContain('No pude leer el comprobante');
    await whatsapp(f, foto('cobré 100000 AB123CD'));
    expect(interactivo(f).accion('Registrar')).toMatchObject({ a: 'cobro', m: 100000, md: MD });
  });
  it('sin monto legible lo pide', async () => {
    expect(await whatsapp(bot({ monto: 0 }), foto())).toContain('No encontré el monto');
  });
});

it('leer-documento devuelve lo mismo que antes para un comprobante', async () => {
  const f = cargarFuncion('leer-documento', {}, { ia: async () => PAGO });
  const r = await f.pedir('http://f/', { method: 'POST', clave: 'Bearer x', body: { tipo: 'comprobante', archivo: 'data:image/png;base64,AAAA' } });
  expect(r).toEqual({ ok: true, datos: { esComprobante: true, monto: 100000, moneda: 'ARS', fecha: '2026-12-22', metodo: 'mercadopago', pagador: 'PEREZ JUAN CARLOS', destinatario: 'LD Rental', referencia: '98765432101', observaciones: '' } });
});
