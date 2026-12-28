import { describe, it, expect, vi } from 'vitest';
import { cargarFuncion } from './helpers/funciones.js';

const CARPETA = '1vqzAuLTNBrfWNWOaySjvLvc1Wox22wdD';
const secrets = { GOOGLE_DRIVE_CLIENT_ID: 'id-cliente', GOOGLE_DRIVE_CLIENT_SECRET: 'secreto-cliente', GOOGLE_DRIVE_REFRESH_TOKEN: 'token-refresco' };
const admin = { id: 'u1', email: 'admin@prueba' };
const base = (perfil = { rol: 'admin', activo: true }) => ({ cars: [{ id: 'c1', patente: 'AB123CD' }], profiles: [{ id: 'u1', ...perfil }] });
const cargar = (op = {}, db = base()) => cargarFuncion('backup-semanal', db, { secrets, drive: { archivos: [] }, ...op });
const pedir = (f, { clave = '', body = {} } = {}) => f.pedir('http://f/', { method: 'POST', body, clave });
const anteriores = (f, clave = 'Bearer jwt') => pedir(f, { clave, body: { copiarAnterioresADrive: true } });
const subidasDrive = f => f.pedidosDrive.filter(p => p.url.includes('/upload/'));
// Lo único que se le puede pedir a Google: entrar, buscar y crear.
const soloBuscaYCrea = f => f.pedidosDrive.forEach(p => {
  const u = new URL(p.url);
  expect([p.method, u.origin + u.pathname]).toEqual(p.method === 'GET' ? ['GET', 'https://www.googleapis.com/drive/v3/files']
    : ['POST', u.hostname === 'oauth2.googleapis.com' ? 'https://oauth2.googleapis.com/token' : 'https://www.googleapis.com/upload/drive/v3/files']);
});
const sinSecretos = r => ['id-cliente', 'secreto-cliente', 'token-refresco', 'token-de-acceso'].forEach(x => expect(JSON.stringify(r)).not.toContain(x));

describe('copia diaria a Google Drive', () => {
  it.each(Object.keys(secrets))('sin %s se saltea Drive y la copia queda en Supabase', async falta => {
    const f = cargar({ secrets: { ...secrets, [falta]: undefined } });
    const r = await pedir(f);
    expect(r).toMatchObject({ ok: true, registros: 1, drive: { ok: false, salteado: true } });
    expect(f.subidas).toHaveLength(1);
    expect(f.pedidosDrive).toEqual([]);
  });

  it.each([['programada', {}, ''], ['manual', { usuario: admin }, 'Bearer jwt']])('la copia %s se sube a la carpeta', async (_, op, clave) => {
    const f = cargar(op);
    const r = await pedir(f, { clave });
    const nombre = r.filename.replace('backups/', '');
    expect(r.drive).toEqual({ ok: true, archivo: nombre });
    expect(Object.fromEntries(new URLSearchParams(f.pedidosDrive[0].body))).toEqual({ grant_type: 'refresh_token', client_id: 'id-cliente', client_secret: 'secreto-cliente', refresh_token: 'token-refresco' });
    expect(new URL(f.pedidosDrive[1].url).searchParams.get('q')).toBe("name='" + nombre + "' and '" + CARPETA + "' in parents and trashed=false");
    const [p] = subidasDrive(f);
    expect(p.headers.Authorization).toBe('Bearer token-de-acceso');
    const borde = p.headers['Content-Type'].match(/^multipart\/related; boundary=(.+)$/)[1];
    const partes = p.body.split('--' + borde);
    expect(partes).toHaveLength(4);
    expect(partes[3]).toBe('--');
    const [meta, contenido] = partes.slice(1, 3).map(x => x.split('\r\n\r\n')[1].trim());
    expect(JSON.parse(meta)).toEqual({ name: nombre, mimeType: 'application/json', parents: [CARPETA] });
    expect(contenido).toBe(f.copias[nombre]);
    expect(JSON.parse(contenido).cars).toEqual([{ id: 'c1', patente: 'AB123CD' }]);
    soloBuscaYCrea(f); sinSecretos(r);
  });

  it('la carpeta se puede cambiar, y las comillas y barras van escapadas', async () => {
    const f = cargar({ secrets: { ...secrets, GOOGLE_DRIVE_BACKUP_FOLDER_ID: "o'tra\\x" } });
    await pedir(f);
    expect(new URL(f.pedidosDrive[1].url).searchParams.get('q')).toContain("'o\\'tra\\\\x' in parents");
    expect(subidasDrive(f)[0].body).toContain(JSON.stringify(["o'tra\\x"]));
  });

  it('si ya hay un archivo con ese nombre no lo sube', async () => {
    const f = cargar({ drive: { archivos: [], falla: p => (p.method === 'GET' ? { status: 200, body: { files: [{ id: 'x' }] } } : null) } });
    expect((await pedir(f)).drive).toMatchObject({ ok: true, yaEstaba: true });
    expect(subidasDrive(f)).toEqual([]);
  });

  it.each([
    ['el token', p => (p.url.includes('oauth2') ? { status: 400, body: { error: 'invalid_grant', error_description: 'token-refresco vencido' } } : null), 'HTTP 400, invalid_grant'],
    ['la búsqueda', p => (p.method === 'GET' ? { status: 200, body: {} } : null), 'respuesta inesperada'],
    ['la subida', p => (p.url.includes('/upload/') ? { status: 404, body: { error: { message: 'token-de-acceso', errors: [{ reason: 'notFound' }] } } } : null), 'HTTP 404, notFound'],
    ['la conexión', () => { throw new Error('falló con token-refresco'); }, 'sin conexión'],
  ])('si falla %s, la copia sigue ok con un aviso sin secretos', async (_, falla, texto) => {
    const log = ['log', 'warn', 'error'].map(k => vi.spyOn(console, k).mockImplementation(() => {}));
    const f = cargar({ drive: { archivos: [], falla } });
    const r = await pedir(f);
    expect(r).toMatchObject({ ok: true, registros: 1, drive: { ok: false } });
    expect(r.drive.aviso).toContain(texto);
    expect(f.estados).toEqual([200]);
    expect(f.subidas).toHaveLength(1);
    log.forEach(l => { expect(l).not.toHaveBeenCalled(); l.mockRestore(); });
    soloBuscaYCrea(f); sinSecretos(r);
  });

  it('si falla la subida a Supabase no se sube nada a Drive', async () => {
    const f = cargar({ subidaFalla: true });
    expect((await pedir(f)).ok).toBe(false);
    expect(f.pedidosDrive).toEqual([]);
  });

  it('la limpieza de copias viejas es solo en Supabase', async () => {
    const copias = Object.fromEntries(Array.from({ length: 36 }, (_, i) => ['copia-2025-01-' + String(i).padStart(2, '0') + '-1.json', '{}']));
    const archivos = Object.keys(copias);
    const f = cargar({ copias, drive: { archivos } });
    await pedir(f);
    expect(f.copiasBorradas).toEqual(['backups/copia-2025-01-01-1.json', 'backups/copia-2025-01-00-1.json']);
    expect(archivos).toHaveLength(37);
    soloBuscaYCrea(f);
  });
});

describe('copiar a Drive las copias anteriores', () => {
  const viejas = () => ({ 'copia-2026-12-01-1.json': '{"n":1}', 'copia-2026-12-02-1.json': '{"n":2}', 'copia-2026-12-03-1.json': '{"n":3}', '.emptyFolderPlaceholder': '' });

  it.each([
    ['sin sesión', null, undefined, '', 401],
    ['con una sesión que no vale', null, undefined, 'Bearer x', 401],
    ['con un usuario que no es administrador', admin, { rol: 'operador', activo: true }, 'Bearer jwt', 403],
    ['con un administrador desactivado', admin, { rol: 'admin', activo: false }, 'Bearer jwt', 403],
  ])('%s se rechaza sin hacer nada', async (_, usuario, perfil, clave, estado) => {
    const f = cargar({ usuario, copias: viejas() }, base(perfil));
    expect((await anteriores(f, clave)).ok).toBe(false);
    expect(f.estados).toEqual([estado]);
    expect([f.pedidosDrive, f.subidas, f.copiasBorradas]).toEqual([[], [], []]);
  });

  it('sube solo las que faltan, sin hacer una copia nueva ni borrar', async () => {
    const f = cargar({ usuario: admin, copias: viejas(), drive: { archivos: ['copia-2026-12-02-1.json'] } });
    const r = await anteriores(f);
    expect(r).toEqual({ ok: true, total: 3, copiados: 2, yaEstaban: 1, fallaron: [], pendientes: 0 });
    expect(subidasDrive(f).map(p => p.body.match(/\{"n":\d\}/)[0])).toEqual(['{"n":3}', '{"n":1}']);
    expect([f.subidas, f.copiasBorradas]).toEqual([[], []]);
    expect(await anteriores(f)).toMatchObject({ copiados: 0, yaEstaban: 3 });
    soloBuscaYCrea(f); sinSecretos(r);
  });

  it('con más de 100 copias las recorre todas', async () => {
    const copias = Object.fromEntries(Array.from({ length: 205 }, (_, i) => ['copia-' + String(i).padStart(4, '0') + '.json', '{}']));
    expect(await anteriores(cargar({ usuario: admin, copias }))).toMatchObject({ ok: true, total: 205, copiados: 205 });
  });

  it('si una falla sigue con las demás y dice cuál', async () => {
    const f = cargar({ usuario: admin, copias: viejas(), drive: { archivos: [], falla: p => (p.url.includes('/upload/') && p.body.includes('12-02') ? { status: 500, body: null } : null) } });
    expect(await anteriores(f)).toMatchObject({ ok: false, copiados: 2, yaEstaban: 0, fallaron: [{ archivo: 'copia-2026-12-02-1.json', error: expect.stringContaining('HTTP 500') }] });
  });

  it('si no alcanza el tiempo, informa las pendientes', async () => {
    let ahora = Date.now();
    const reloj = vi.spyOn(Date, 'now').mockImplementation(() => ahora);
    const f = cargar({ usuario: admin, copias: viejas(), drive: { archivos: [], falla: p => { if (p.url.includes('/upload/')) ahora += 100e3; } } });
    const r = await anteriores(f);
    reloj.mockRestore();
    expect(r).toMatchObject({ ok: false, copiados: 1, pendientes: 2, fallaron: [] });
  });

  it('sin los secretos de Drive lo informa y no hace nada', async () => {
    const f = cargar({ usuario: admin, copias: viejas(), secrets: {} });
    expect(await anteriores(f)).toMatchObject({ ok: false, drive: { salteado: true } });
    expect([f.pedidosDrive, f.subidas]).toEqual([[], []]);
  });
});
