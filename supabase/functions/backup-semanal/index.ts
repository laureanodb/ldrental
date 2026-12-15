// LD Rental — copia de seguridad automática (diaria).
// (El nombre "backup-semanal" quedó de cuando era semanal: se mantiene para no romper la tarea programada.)
// Junta todas las tablas de datos, los ajustes compartidos y la caja chica, en el mismo formato que
// "Descargar copia" de la app, y lo sube al bucket privado "backups" (carpeta backups/).
//
// La dispara una tarea programada de Postgres una vez por día (sql/fase_backup_diario.sql).
// Para que nadie la use para llenar el espacio, si ya hay una copia de hoy (fecha de Argentina) no
// hace otra; un administrador con sesión puede forzarla ("Hacer una copia ahora" en la app).
import { createClient } from 'npm:@supabase/supabase-js@2';

const COLS = ['cars', 'drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos',
  'siniestros', 'gastosrecurrentes', 'recordatorios', 'encuestas', 'repuestos'];
const BUCKET = 'backups';
const KEEP = 35; // copias que se conservan (un mes de diarias, más un margen)
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function fetchAll(sb: ReturnType<typeof createClient>, col: string) {
  const out: any[] = [];
  const step = 1000;
  for (let from = 0; ; from += step) {
    const { data, error } = await sb.from(col).select('id,data').order('id').range(from, from + step - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < step) break;
  }
  return out.map((x: any) => Object.assign({ id: x.id }, x.data || {}));
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // ¿La pide un administrador desde la app? Entonces puede forzar una copia ya.
    let forzar = false, quien = 'tarea programada';
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (jwt) {
      const { data: u } = await sb.auth.getUser(jwt);
      if (u && u.user) {
        const { data: p } = await sb.from('profiles').select('rol,activo').eq('id', u.user.id).maybeSingle();
        if (!p || (p.rol === 'admin' && p.activo !== false)) { forzar = true; quien = u.user.email || 'admin'; }
      }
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

    const filename = 'backups/copia-' + hoyAR + '-' + Date.now() + '.json';
    const body = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const up = await sb.storage.from(BUCKET).upload(filename, body, { upsert: false, contentType: 'application/json' });
    if (up.error) throw up.error;

    const list = await sb.storage.from(BUCKET).list('backups', { limit: 200, sortBy: { column: 'name', order: 'desc' } });
    if (!list.error && list.data && list.data.length > KEEP) {
      const borrar = list.data.slice().sort((a: any, b: any) => String(b.name).localeCompare(String(a.name))).slice(KEEP).map((f: any) => 'backups/' + f.name);
      if (borrar.length) await sb.storage.from(BUCKET).remove(borrar);
    }
    const registros = COLS.reduce((a, c) => a + ((payload[c] as unknown[]) || []).length, 0);
    return json({ ok: true, filename, registros });
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e) }, 500);
  }
});
