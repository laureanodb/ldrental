// Archivos huérfanos: nada que esté referenciado en algún registro puede aparecer como sobrante ni borrarse.
// Todo corre contra la base falsa y un Storage en memoria. Los archivos del bot los guarda el código real del bot.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { S, setSb } from '../src/state.js';
import { settings } from '../src/settings.js';
import { setQueue } from '../src/offline.js';
import { activarModoConsulta, desactivarModoConsulta } from '../src/consulta.js';
import { TABLAS_CON_ARCHIVOS, buscarArchivosHuerfanos, confirmarBorrarHuerfanos, rutasEn } from '../src/huerfanos.js';
import { usarBaseFalsa } from './helpers/base-falsa.js';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const VIEJO = '2026-01-01T00:00:00Z', SOBRA = '2026/sobra.jpg';
let base, enStorage, borrados;

// `archivos`: rutas, o [ruta, fecha de subida].
function armar(tablas, archivos) {
  base = usarBaseFalsa(tablas);
  enStorage = new Map(archivos.map(a => (Array.isArray(a) ? a : [a, VIEJO])));
  borrados = [];
  const bucket = {
    list: async carpeta => {
      const rutas = [...enStorage.keys()];
      if (!carpeta) return { data: [...new Set(rutas.map(r => r.split('/')[0]))].map(name => ({ name, id: null })), error: null };
      return { data: rutas.filter(r => r.startsWith(carpeta + '/')).map(r => ({ id: r, name: r.slice(carpeta.length + 1), created_at: enStorage.get(r), metadata: { size: 10 } })), error: null };
    },
    remove: async rutas => { rutas.forEach(r => { borrados.push(r); enStorage.delete(r); }); return { error: null }; },
  };
  base.cliente.storage = { from: () => bucket };
}
const pantalla = () => document.getElementById('modal').textContent;
const toasts = () => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ');
async function buscarYBorrar() { await buscarArchivosHuerfanos(); const vio = pantalla(); await confirmarBorrarHuerfanos(); return vio; }

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div><div id="modal"></div><div id="modal2"></div>';
  document.querySelectorAll('.toast').forEach(t => t.remove());
  TABLAS_CON_ARCHIVOS.forEach(t => { if (Array.isArray(S[t])) S[t] = []; });
  S.pendientes = { gastos: [], mantenimientos: [] };
  S.profilesEnabled = false; S.profile = null;
  settings.papelera = []; setQueue([]); desactivarModoConsulta();
});
afterEach(() => { setSb(null); S.profilesEnabled = false; S.profile = null; settings.papelera = []; setQueue([]); desactivarModoConsulta(); vi.restoreAllMocks(); });

// Un caso por cada lugar donde la app, el portal o el bot guardan la ruta de un archivo.
const r = n => '2026/' + n + '.jpg';
const LUGARES = {
  'archivos del auto': ['cars', { files: [{ id: r('a') }] }],
  'fotos antes y después de una orden de trabajo': ['cars', { ordenes: [{ fotosAntes: [{ id: r('a') }], fotosDespues: [{ id: r('b') }] }] }],
  'foto de un daño': ['cars', { danos: [{ foto: r('a') }] }],
  'PDF de un acta': ['cars', { actas: [{ archivo: r('a') }] }],
  'contratos generados': ['cars', { contratoHistorial: [{ pdfId: '2026/c.pdf' }] }],
  'firma remota y su PDF': ['cars', { firmaRemota: { firmaPath: '2026/firma-1.png', pdfId: '2026/c.pdf' } }],
  'archivos del chofer': ['drivers', { files: [{ id: r('a') }] }],
  'comprobantes del portal': ['drivers', { comprobantesPortal: [{ id: r('a') }] }],
  'documentos del portal': ['drivers', { docsPortal: [{ id: r('a') }] }],
  'tickets que cargó el chofer': ['drivers', { gastosChofer: [{ foto: { id: r('a') } }] }],
  'comprobante de un cobro': ['payments', { files: [{ id: r('a') }] }],
  'ticket de un gasto': ['gastos', { files: [{ id: r('a') }] }],
  'gasto pendiente de aprobación': ['gastos', { pendienteAprobacion: true, files: [{ id: r('a') }] }],
  'factura de un mantenimiento': ['mantenimientos', { files: [{ id: r('a') }] }],
  'archivos de una multa': ['multas', { files: [{ id: r('a') }] }],
  'archivos de un siniestro': ['siniestros', { files: [{ id: r('a') }] }],
  'fotos de una inspección': ['inspecciones', { fotos: { frente: r('a'), tablero: r('b') } }],
  'ticket de la caja chica': ['cajachica', { foto: r('a') }],
  'papelera (en los ajustes)': ['app_settings', { papelera: [{ col: 'gastos', obj: { files: [{ id: r('a') }] } }] }],
  'historial de cambios': ['historial_cambios', { valor_anterior: { files: [{ id: r('a') }] } }],
};

describe('lugares donde se referencian archivos', () => {
  it.each(Object.entries(LUGARES))('%s', async (_n, [tabla, datos]) => {
    const usados = [...rutasEn(datos)];
    expect(usados.length).toBeGreaterThan(0);
    armar({ [tabla]: [{ id: 'x1', ...datos }] }, [...usados, SOBRA]);
    expect(await buscarYBorrar()).toContain('1 archivo sin ningún registro que lo use');
    expect(borrados).toEqual([SOBRA]);
  });
  it('lo que este celular todavía no sincronizó: pantalla, papelera y cola sin conexión', async () => {
    armar({}, [r('pantalla'), r('pendiente'), r('papelera'), r('cola'), SOBRA]);
    S.payments = [{ id: 'p', files: [{ id: r('pantalla') }] }];
    S.pendientes.gastos = [{ id: 'g', files: [{ id: r('pendiente') }] }];
    settings.papelera = [{ id: 'z', col: 'payments', obj: { files: [{ id: r('papelera') }] } }];
    setQueue([{ type: 'save', col: 'gastos', obj: { id: 'g2', files: [{ id: r('cola') }] } }]);
    await buscarYBorrar();
    expect(borrados).toEqual([SOBRA]);
  });
  it('encuentra la ruta adentro de un link o de un texto, y no se confunde con una imagen embebida', () => {
    expect([...rutasEn('https://x.supabase.co/storage/v1/object/sign/documentos/2026/whatsapp-1a.jpg?token=z')]).toContain('2026/whatsapp-1a.jpg');
    expect([...rutasEn(['[{"id":"2026/a.pdf","cat":"x"}…'])]).toContain('2026/a.pdf');
    expect([...rutasEn({ logo: 'data:image/png;base64,2026/a.b', n: 3, nada: null })]).toEqual([]);
  });
  it('lee todas las páginas, no solo los primeros 1000 registros', async () => {
    const payments = Array.from({ length: 2100 }, (_, i) => ({ id: 'p' + i, files: [{ id: r('p' + i) }] }));
    armar({ payments }, [r('p0'), r('p1500'), r('p2099'), SOBRA]);
    await buscarYBorrar();
    expect(borrados).toEqual([SOBRA]);
  });
  // Si se agrega una tabla hay que decidir si puede tener archivos.
  it('todas las tablas que usan la app y las funciones están revisadas', () => {
    const SIN_ARCHIVOS = ['profiles', 'push_subscriptions', 'audit_log', 'app_errores', 'arca_config'];
    const usadas = new Set();
    ['src', join('supabase', 'functions')].forEach(dir => readdirSync(dir, { recursive: true }).filter(f => /\.(js|ts)$/.test(f)).forEach(f => {
      for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/(?<!storage)\.from\('(\w+)'\)/g)) usadas.add(m[1]);
    }));
    expect(usadas.size).toBeGreaterThan(10);
    expect([...usadas].filter(t => !TABLAS_CON_ARCHIVOS.includes(t) && !SIN_ARCHIVOS.includes(t))).toEqual([]);
  });
});

it('lo que guarda el bot de WhatsApp: cobro, gasto, comprobante suelto, entrega, devolución y bitácora', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const db = {
    cars: [{ id: 'a1', patente: 'AA199WE', marca: 'Fiat', modelo: 'Cronos', tipo: 'alquiler', choferId: 'd1', monto: 100000, inicio: hoy }],
    drivers: [{ id: 'd1', nombre: 'Juan Pérez' }], payments: [], gastos: [], app_settings: [{ id: 'main' }],
  };
  const f = cargarFuncion('whatsapp-webhook', db, { medios: Object.fromEntries(['1', '2', '3', '4', '5', '6'].map(n => ['100' + n, 'image/jpeg'])) });
  const foto = (n, caption) => whatsapp(f, { foto: { image: { id: '100' + n, caption } } });
  const ts = Math.floor(Date.now() / 60000);
  await whatsapp(f, { accion: { a: 'cobro', i: 'c1', c: 'a1', m: 100000, me: 'transferencia', f: hoy, md: '1001', ts } });
  await whatsapp(f, { accion: { a: 'gasto', c: 'a1', m: 5000, f: hoy, k: 'combustible', n: 'Nafta', p: 'YPF', md: '1002', ts } });
  await foto(3, 'comprobante AA199WE');
  await whatsapp(f, { texto: 'entrega AA199WE' }); await foto(4); await whatsapp(f, { texto: 'listo' });
  await whatsapp(f, { texto: 'devolución AA199WE' }); await foto(5); await whatsapp(f, { texto: 'listo' });
  await foto(6, 'AA199WE');
  expect(f.subidas).toHaveLength(6);
  expect([db.payments[0].files.length, db.gastos[0].files.length, db.cars[0].files.length]).toEqual([2, 1, 3]);

  armar(db, [...f.subidas.map(x => x.path), SOBRA]);
  await buscarYBorrar();
  expect(borrados).toEqual([SOBRA]);
  expect(enStorage.size).toBe(6);
});

describe('ante la duda no se borra', () => {
  it('si una tabla no se puede leer, no muestra nada para borrar', async () => {
    armar({ gastos: [{ id: 'g', files: [{ id: r('a') }] }] }, [r('a'), SOBRA]);
    base.fallar('gastos', 'sin permiso');
    expect(await buscarYBorrar()).toContain('No se pudo buscar: no se pudo leer gastos (sin permiso)');
    expect(pantalla()).not.toContain('Eliminar todos');
    expect(borrados).toEqual([]);
  });
  it('si falla justo antes de borrar, no borra nada', async () => {
    armar({}, [SOBRA]);
    await buscarArchivosHuerfanos();
    base.fallar('payments', 'se cortó');
    await confirmarBorrarHuerfanos();
    expect(borrados).toEqual([]);
    expect(toasts()).toContain('No se borró nada');
  });
  it('un archivo que se empezó a usar con la lista abierta no se borra', async () => {
    armar({}, [r('a'), SOBRA]);
    await buscarArchivosHuerfanos();
    expect(pantalla()).toContain('2 archivos sin ningún registro');
    await base.cliente.from('payments').insert({ id: 'p', data: { files: [{ id: r('a') }] } });
    await confirmarBorrarHuerfanos();
    expect(borrados).toEqual([SOBRA]);
  });
  it('una tabla opcional sin crear no frena; una que tenía datos, sí', async () => {
    armar({}, [SOBRA]);
    base.faltan('historial_cambios'); base.faltan('cajachica');
    await buscarYBorrar();
    expect(borrados).toEqual([SOBRA]);
    armar({}, [SOBRA]);
    S.gastos = [{ id: 'g' }]; base.faltan('gastos');
    await buscarYBorrar();
    expect(borrados).toEqual([]);
  });
  it('lo subido en las últimas 24 horas no se toca, y lo avisa', async () => {
    armar({}, [[r('recien'), new Date(Date.now() - 3600e3).toISOString()], SOBRA]);
    expect(await buscarYBorrar()).toContain('todavía sin registro: 1');
    expect(borrados).toEqual([SOBRA]);
  });
  it('solo un administrador, y nunca en modo consulta', async () => {
    armar({}, [SOBRA]);
    await buscarArchivosHuerfanos();
    S.profilesEnabled = true;
    for (const rol of ['empleado', 'supervisor', 'lectura']) { S.profile = { rol, activo: true }; await confirmarBorrarHuerfanos(); }
    S.profile = { rol: 'admin', activo: true }; activarModoConsulta(1);
    await confirmarBorrarHuerfanos();
    expect(borrados).toEqual([]);
    desactivarModoConsulta();
    await confirmarBorrarHuerfanos();
    expect(borrados).toEqual([SOBRA]);
  });
});
