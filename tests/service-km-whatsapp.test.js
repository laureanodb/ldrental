// Aviso de service al actualizar los km por WhatsApp, con el código real del bot (nada sale a la red).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cargarFuncion, whatsapp } from './helpers/funciones.js';

const HOY = '2026-12-23';
const ACEITE = { item: 'aceite', label: 'Aceite y filtro', intervaloKm: 10000, ultimoKm: 100000 };
const FRENOS = { item: 'frenos', label: 'Frenos', intervaloKm: 20000, ultimoKm: 92000 };

describe('aviso de service al actualizar los km', () => {
  let db;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(HOY + 'T15:00:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db = { cars: [{ id: 'a1', patente: 'AB123CD', tipo: 'disponible', km: 101000, mantenimientoPlan: [ACEITE] }], drivers: [], payments: [], gastos: [] };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const bot = (o = {}) => cargarFuncion('whatsapp-webhook', db, o);
  const boton = f => JSON.parse(JSON.parse(f.mensajes.at(-1)).interactive.action.buttons[0].reply.id.slice(3));
  const texto = f => JSON.parse(f.mensajes.at(-1)).text.body.replace(/\u00a0/g, ' ');
  const cargarKm = async (km, f = bot()) => {
    await whatsapp(f, { texto: 'km AB123CD ' + km });
    await whatsapp(f, { accion: boton(f) });
    expect(db.cars[0].km).toBe(km);
    return texto(f);
  };

  it.each([
    [107000, '⚪ Aceite y filtro: faltan 3.000 km'],
    [109000, '🟡 Aceite y filtro: faltan 1.000 km'],
    [109200, '🟡 Aceite y filtro: faltan 800 km'],
    [110000, '🔴 Aceite y filtro: le toca justo ahora (faltan 0 km)'],
    [111500, '🔴 Aceite y filtro: se pasó por 1.500 km'],
  ])('con el comando, %i km: %s', async (km, linea) => {
    expect(await cargarKm(km)).toBe('✅ AB123CD: ' + km.toLocaleString('es-AR') + ' km.\n\n🔧 *Ojo con el service:*\n' + linea);
  });
  it('lejos del umbral o sin plan: responde como siempre, sin aviso', async () => {
    expect(await cargarKm(106999)).toBe('✅ AB123CD: 106.999 km.');
    delete db.cars[0].mantenimientoPlan;
    expect(await cargarKm(150000)).toBe('✅ AB123CD: 150.000 km.');
  });
  it('varios services: primero el vencido, después el más cercano', async () => {
    db.cars[0].mantenimientoPlan = [{ ...ACEITE, item: 'aire', label: 'Filtro de aire', ultimoKm: 103000 }, FRENOS, ACEITE];
    expect((await cargarKm(111000)).split('\n').slice(3)).toEqual(['🔴 Aceite y filtro: se pasó por 1.000 km', '🟡 Frenos: faltan 1.000 km', '⚪ Filtro de aire: faltan 2.000 km']);
  });
  it('más de cinco: corta la lista y dice cómo ver el resto', async () => {
    db.cars[0].mantenimientoPlan = Array.from({ length: 7 }, (_, i) => ({ ...ACEITE, item: 'i' + i, label: 'Ítem ' + i }));
    const t = await cargarKm(109500);
    expect(t.match(/faltan 500 km/g)).toHaveLength(5);
    expect(t).toContain('… y 2 más. Escribí *service AB123CD*');
  });
  it('vencido por fecha: no inventa km pasados', async () => {
    db.cars[0].mantenimientoPlan = [{ ...ACEITE, intervaloMeses: 6, ultimaFecha: '2026-01-10' }];
    expect(await cargarKm(102000)).toContain('🔴 Aceite y filtro: vencido por fecha (por km le faltan 8.000)');
  });
  it('con los km que ofrece después de un gasto: avisa recién al tocar el botón', async () => {
    const MD = '1234567890123456';
    const ia = async () => ({ es_factura: true, proveedor: 'YPF', cuit: '', fecha: HOY, numero: '', total: 50000, concepto: 'nafta', categoria: 'combustible', patente: 'AB123CD', km: 110250, tipo_comprobante: 'ticket', observaciones: '' });
    const f = bot({ ia, medios: { [MD]: 'image/jpeg' } });
    await whatsapp(f, { foto: { image: { id: MD } } });
    const r = await whatsapp(f, { accion: boton(f) });
    expect(r).toContain('Actualizo también el kilometraje');
    expect(r).not.toContain('Ojo con el service');
    const accion = boton(f);
    await whatsapp(f, { accion });
    expect(db.cars[0].km).toBe(110250);
    expect(texto(f)).toContain('🔴 Aceite y filtro: se pasó por 250 km');
    // Tocar el botón otra vez no cambia nada ni repite el aviso.
    await whatsapp(f, { accion });
    expect(texto(f)).toBe('AB123CD ya tiene 110.250 km. No hice cambios.');
  });
  it('permisos: el empleado actualiza y ve el aviso; consulta no puede ni tocando el botón', async () => {
    const accion = { a: 'km', c: 'a1', k: 109500 };
    expect(await whatsapp(bot({ rol: 'consulta' }), { accion })).toContain('no tiene permiso');
    expect(db.cars[0].km).toBe(101000);
    expect(await cargarKm(109500, bot({ rol: 'empleado' }))).toContain('faltan 500 km');
  });
});
