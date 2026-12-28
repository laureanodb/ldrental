// LD Rental — copia de seguridad automática (diaria).
// (El nombre "backup-semanal" quedó de cuando era semanal: se mantiene para no romper la tarea programada.)
// Junta todas las tablas de datos, los ajustes compartidos y la caja chica, en el mismo formato que
// "Descargar copia" de la app, y lo sube al bucket privado "backups" (carpeta backups/).
//
// La dispara una tarea programada de Postgres una vez por día (sql/fase_backup_diario.sql).
// Para que nadie la use para llenar el espacio, si ya hay una copia de hoy (fecha de Argentina) no
// hace otra; un administrador con sesión puede forzarla ("Hacer una copia ahora" en la app).
//
// Si están los secretos GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET y GOOGLE_DRIVE_REFRESH_TOKEN, cada copia
// también se sube a una carpeta de Google Drive (GOOGLE_DRIVE_BACKUP_FOLDER_ID). Si Drive falla, la copia vale igual y
// la respuesta lo avisa en `drive`. En Drive nunca se borra ni se pisa nada.
// Con {"copiarAnterioresADrive": true}, un administrador sube a Drive las copias que ya están en Supabase y faltan allá.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { leerTabla } from '../_shared/leer-tabla.js';
import { conectarDrive } from '../_shared/google-drive.js';

const COLS = ['cars', 'drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos',
  'siniestros', 'gastosrecurrentes', 'recordatorios', 'encuestas', 'repuestos'];
const BUCKET = 'backups';
const KEEP = 35; // copias que se conservan (un mes de diarias, más un margen)
const CARPETA_DRIVE = '1vqzAuLTNBrfWNWOaySjvLvc1Wox22wdD'; // si no está GOOGLE_DRIVE_BACKUP_FOLDER_ID
const MAX_MS_ANTERIORES = 90e3; // Supabase corta la función a los 150 segundos: se para antes, para poder informar
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const fetchAll = async (sb: any, col: string) => (await leerTabla(sb, col)).map((x: any) => Object.assign({ id: x.id }, x.data || {}));

// Los datos para entrar a Drive, o null si falta alguno de los tres secretos.
function configDrive() {
  const v = (k: string) => (Deno.env.get(k) || '').trim();
  const c = { clientId: v('GOOGLE_DRIVE_CLIENT_ID'), clientSecret: v('GOOGLE_DRIVE_CLIENT_SECRET'), refreshToken: v('GOOGLE_DRIVE_REFRESH_TOKEN'), carpeta: v('GOOGLE_DRIVE_BACKUP_FOLDER_ID') || CARPETA_DRIVE };
  return c.clientId && c.clientSecret && c.refreshToken ? c : null;
}
const SIN_DRIVE = { ok: false, salteado: true, motivo: 'Google Drive no está configurado (faltan secretos GOOGLE_DRIVE_…)' };
const textoError = (e: unknown) => String((e as Error)?.message || e);

// Sube la copia recién hecha. Nunca tira error: la copia de Supabase ya está guardada.
async function copiaADrive(nombre: string, body: Blob) {
  const cfg = configDrive();
  if (!cfg) return SIN_DRIVE;
  try {
    const subio = await (await conectarDrive(cfg))(nombre, async () => body);
    return subio ? { ok: true, archivo: nombre } : { ok: true, archivo: nombre, yaEstaba: true };
  } catch (e) { return { ok: false, aviso: textoError(e) }; }
}

// Sube a Drive las copias de Supabase que todavía no están allá. No hace una copia nueva ni borra nada.
async function copiarAnteriores(sb: any) {
  const cfg = configDrive();
  if (!cfg) return json({ ok: false, drive: SIN_DRIVE });
  const inicio = Date.now(), nombres: string[] = [];
  for (let offset = 0; ;) {
    const L = await sb.storage.from(BUCKET).list('backups', { limit: 100, offset, sortBy: { column: 'name', order: 'desc' } });
    if (L.error || !L.data) throw new Error('No se pudieron listar las copias: ' + ((L.error && L.error.message) || 'sin respuesta'));
    if (!L.data.length) break;
    nombres.push(...L.data.map((f: any) => String(f.name)).filter((n: string) => /\.json$/.test(n)));
    offset += L.data.length;
  }
  let subir;
  try { subir = await conectarDrive(cfg); } catch (e) { return json({ ok: false, drive: { ok: false, aviso: textoError(e) } }); }

  let copiados = 0, yaEstaban = 0, pendientes = 0;
  const fallaron: { archivo: string; error: string }[] = [];
  for (const nombre of nombres) {
    if (Date.now() - inicio > MAX_MS_ANTERIORES) { pendientes++; continue; }
    try {
      const subio = await subir(nombre, async () => {
        const d = await sb.storage.from(BUCKET).download('backups/' + nombre);
        if (d.error || !d.data) throw new Error('No se pudo bajar de Supabase: ' + ((d.error && d.error.message) || 'sin respuesta'));
        return d.data;
      });
      if (subio) copiados++; else yaEstaban++;
    } catch (e) { fallaron.push({ archivo: nombre, error: textoError(e) }); }
  }
  // `pendientes`: no alcanzó el tiempo; volver a pedirlo sigue con las que faltan.
  return json({ ok: !fallaron.length && !pendientes, total: nombres.length, copiados, yaEstaban, fallaron, pendientes });
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // ¿La pide un administrador desde la app? Entonces puede forzar una copia ya.
    let forzar = false, conSesion = false, quien = 'tarea programada';
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (jwt) {
      const { data: u } = await sb.auth.getUser(jwt);
      if (u && u.user) {
        conSesion = true;
        const { data: p } = await sb.from('profiles').select('rol,activo').eq('id', u.user.id).maybeSingle();
        if (!p || (p.rol === 'admin' && p.activo !== false)) { forzar = true; quien = u.user.email || 'admin'; }
      }
    }

    const pedido = await req.json().catch(() => null); // la tarea programada manda {}
    if (pedido && pedido.copiarAnterioresADrive === true) {
      if (!forzar) return json({ ok: false, error: 'Solo un administrador puede copiar las anteriores a Drive.' }, conSesion ? 403 : 401);
      return await copiarAnteriores(sb);
    }

    const list0 = await sb.storage.from(BUCKET).list('backups', { limit: 100, sortBy: { column: 'name', order: 'desc' } });
    if (list0.error) throw new Error('No se puede usar el bucket "backups" (¿corriste sql/fase_backup_diario.sql?): ' + list0.error.message);
    const ultima = (list0.data || []).filter((f: any) => /\.json$/.test(f.name)).sort((a: any, b: any) => String(b.name).localeCompare(String(a.name)))[0];
    // Una copia por día (fecha de Argentina): si hoy ya hay una, la tarea programada no hace otra.
    // Antes era "si hay una de las últimas 20 horas", y una copia manual a la tarde hacía que se
    // salteara la automática de la madrugada siguiente.
    const hoyAR = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    if (!forzar && ultima && String(ultima.name).startsWith('copia-' + hoyAR)) return json({ ok: true, salteada: true, motivo: 'ya hay una copia de hoy', ultima: ultima.name });

    const payload: Record<string, unknown> = { app: 'mi-flota', version: 1, fecha: new Date().toISOString(), origen: forzar ? 'manual: ' + quien : quien };
    for (const col of COLS) {
      try { payload[col] = await fetchAll(sb, col); } catch (_) { payload[col] = []; /* tabla que todavía no existe */ }
    }
    // También los ajustes compartidos y la caja chica (si ya existe su tabla).
    const cfg = await sb.from('app_settings').select('data').eq('id', 'main').maybeSingle();
    if (!cfg.error && cfg.data) payload.ajustes = cfg.data.data || {};
    try { payload.cajachica = await fetchAll(sb, 'cajachica'); } catch (_) { /* la tabla todavía no existe */ }

    const nombre = 'copia-' + hoyAR + '-' + Date.now() + '.json', filename = 'backups/' + nombre;
    const body = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const up = await sb.storage.from(BUCKET).upload(filename, body, { upsert: false, contentType: 'application/json' });
    if (up.error) throw up.error;

    const list = await sb.storage.from(BUCKET).list('backups', { limit: 200, sortBy: { column: 'name', order: 'desc' } });
    if (!list.error && list.data && list.data.length > KEEP) {
      const borrar = list.data.slice().sort((a: any, b: any) => String(b.name).localeCompare(String(a.name))).slice(KEEP).map((f: any) => 'backups/' + f.name);
      if (borrar.length) await sb.storage.from(BUCKET).remove(borrar);
    }
    const registros = COLS.reduce((a, c) => a + ((payload[c] as unknown[]) || []).length, 0);
    const drive = await copiaADrive(nombre, body);
    return json({ ok: true, filename, registros, drive });
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e) }, 500);
  }
});
