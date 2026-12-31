// LD Rental — totales de Kuotta en vivo (solo lectura).
// POST con el token de sesión del usuario (Authorization: Bearer ...). Solo un administrador o supervisor activo
// (tabla profiles); sin perfil no se atiende.
// Responde { ok: true, autos, consultadoEn, viejo }. `viejo`: Kuotta no respondió y va la última respuesta buena, con `aviso`.
//
// La clave de Kuotta es el secreto KUOTTA_LD_API_KEY: se usa solo en el pedido a Kuotta y nunca sale de acá. Por eso los
// errores se escriben a mano: el texto de un error de red puede traer los encabezados del pedido.
// No guarda nada en la base ni le manda nada a nadie.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { limpiarAutoKuotta } from '../_shared/kuotta-vivo.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

const URL_KUOTTA = 'https://app.kuotta.com.ar/api/externo/ld-rental/autos';
// Kuotta acepta 60 pedidos por minuto. Se pide la lista entera y se guarda en memoria; después de una falla se espera un poco.
const DURA = 3 * 60000, ESPERA_TRAS_FALLA = 30000;

let ultima: { autos: unknown[]; en: number } | null = null;
let falla: { error: string; en: number } | null = null;
let enCurso: Promise<void> | null = null;

// Devuelve los autos o, si no se pudo, un texto que se puede mostrar.
async function pedirAKuotta(clave: string): Promise<unknown[] | string> {
  let r: Response;
  try {
    r = await fetch(URL_KUOTTA, { headers: { Authorization: 'Bearer ' + clave, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  } catch (_) { return 'No se pudo conectar con Kuotta'; }
  if (r.status === 401 || r.status === 403) return 'Kuotta no aceptó la clave de LD Rental: hay que revisarla en Supabase';
  if (r.status === 429) return 'Kuotta recibió demasiados pedidos: probá de nuevo en un minuto';
  if (!r.ok) return 'Kuotta respondió con un error (' + r.status + ')';
  const j = await r.json().catch(() => null);
  return j && Array.isArray(j.autos) ? j.autos.map(limpiarAutoKuotta) : 'Kuotta respondió algo que no se entiende';
}
async function actualizar(clave: string) {
  const autos = await pedirAKuotta(clave);
  if (typeof autos === 'string') falla = { error: autos, en: Date.now() };
  else { ultima = { autos, en: Date.now() }; falla = null; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido' }, 405);
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await sb.auth.getUser(jwt);
    if (!u || !u.user) return json({ ok: false, error: 'Tenés que iniciar sesión' }, 401);
    const { data: yo, error: errYo } = await sb.from('profiles').select('rol,activo').eq('id', u.user.id).maybeSingle();
    if (errYo) return json({ ok: false, error: 'No se pudo revisar tu usuario' }, 500);
    if (!yo || !yo.activo || !['admin', 'supervisor'].includes(yo.rol)) return json({ ok: false, error: 'Solo un administrador o un supervisor puede ver los datos de Kuotta' }, 403);

    const clave = (Deno.env.get('KUOTTA_LD_API_KEY') || '').trim();
    if (!clave) return json({ ok: false, error: 'Falta configurar la conexión con Kuotta en Supabase' }, 503);

    const ahora = Date.now();
    if (!(ultima && ahora - ultima.en < DURA) && !(falla && ahora - falla.en < ESPERA_TRAS_FALLA)) {
      // Varios pedidos a la vez comparten la misma consulta.
      if (!enCurso) enCurso = actualizar(clave).finally(() => { enCurso = null; });
      await enCurso;
    }
    if (!ultima) return json({ ok: false, error: falla ? falla.error : 'No se pudo consultar Kuotta' }, 502);
    return json({ ok: true, autos: ultima.autos, consultadoEn: new Date(ultima.en).toISOString(), viejo: Boolean(falla), ...(falla ? { aviso: falla.error } : {}) });
  } catch (_) {
    return json({ ok: false, error: 'No se pudo consultar Kuotta' }, 500);
  }
});
