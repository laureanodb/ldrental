// Aviso inmediato (push web) a los administradores cuando falla la app, el bot de WhatsApp o el portal del chofer.
// Lo usan usuarios-admin (errores de la app, que manda src/errores.js), whatsapp-webhook y portal-chofer.
//
// Vienen apagados: los prende un administrador en Más → Ajustes ("Avisarme cuando algo falla"). El interruptor es el ajuste
// compartido `avisosErrores` (fila `main` de app_settings) y se revisa acá, para que valga igual en los tres.
//
// Para no repetir, cuándo se avisó cada error queda en la fila `avisos-errores` de app_settings:
//   { avisos: { <clave del error>: <milisegundos del último aviso> } }
// La clave es un resumen (hash): esa tabla la leen todos los usuarios y el texto del error es solo para administradores.
import { leerTabla } from './leer-tabla.js';
import { sinDatosSensibles } from './fallos-bot.js';
import { mandarPush, prepararPush } from './push.js';

export const HORAS_ENTRE_AVISOS = 6;
export const ID_AVISOS = 'avisos-errores';
const PERIODO = HORAS_ENTRE_AVISOS * 3600e3;

export const AVISOS_ENCENDIDOS = 'encendido', AVISOS_APAGADOS = 'apagado';
// Sin el ajuste, o con cualquier otro valor, están apagados.
export const avisosEncendidos = ajustes => Boolean(ajustes) && ajustes.avisosErrores === AVISOS_ENCENDIDOS;
async function interruptorEncendido(sb) {
  const { data: fila, error } = await sb.from('app_settings').select('data').eq('id', 'main').maybeSingle();
  if (error) throw new Error(error.message);
  return avisosEncendidos(fila && fila.data);
}

// Cortes de internet del celular: no son una falla nuestra.
export const esCorteDeConexion = msg => /Failed to fetch|NetworkError|Load failed|network/i.test(String(msg));

// El mismo error con otro número, fecha o patente es el mismo error.
export async function claveDeError({ origen, mensaje, donde = '' }) {
  const igual = sinDatosSensibles(mensaje).toLowerCase().replace(/\b[a-z]{2,3} ?\d{3}( ?[a-z]{2})?\b/g, '#').replace(/\d+/g, '#');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode([origen, donde, igual].join('|')));
  return [...new Uint8Array(hash)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}

const TEXTOS = {
  app: ['⚠ Falló la app', 'Miralo en Más → Errores de la app.'],
  bot: ['⚠ Falló el bot de WhatsApp', 'Miralo en Más → Cargas del bot que fallaron.'],
  portal: ['⚠ Falló el portal del chofer', 'Miralo en Más → Errores de la app.'],
};
export function textoAviso({ origen, mensaje, quien = '', pantalla = '' }) {
  const [title, donde] = TEXTOS[origen] || TEXTOS.app;
  const m = sinDatosSensibles(mensaje) || 'error desconocido';
  return { title, body: [m.length > 140 ? m.slice(0, 139) + '…' : m, quien, pantalla].filter(Boolean).join(' · ') + '\n' + donde };
}

// Suscripciones de los administradores activos. Si no se puede saber quién es administrador, tira error y no se avisa a nadie.
async function suscripcionesDeAdmins(sb) {
  const [perfiles, subs] = await Promise.all([
    leerTabla(sb, 'profiles', { columnas: 'id,rol,activo' }),
    leerTabla(sb, 'push_subscriptions', { columnas: 'id,user_id,endpoint,p256dh,auth' }),
  ]);
  const admins = new Set(perfiles.filter(p => p.rol === 'admin' && p.activo !== false).map(p => p.id));
  return subs.filter(s => admins.has(s.user_id));
}

// Anota que este error se avisa ahora. Devuelve false si ya se avisó hace poco. Graba solo si nadie cambió la fila en el
// medio: si el mismo error salta en dos celulares a la vez, avisa uno solo.
async function tomarTurno(sb, clave, ahora) {
  for (let intento = 0; intento < 10; intento++) {
    const { data: fila, error } = await sb.from('app_settings').select('id,data,updated_at').eq('id', ID_AVISOS).maybeSingle();
    if (error) throw new Error(error.message);
    if (!fila) {
      const r = await sb.from('app_settings').upsert({ id: ID_AVISOS, data: {}, updated_at: new Date(ahora).toISOString() }, { onConflict: 'id', ignoreDuplicates: true });
      if (r.error) throw new Error(r.error.message);
      continue;
    }
    const vigentes = Object.fromEntries(Object.entries((fila.data && fila.data.avisos) || {}).filter(([, t]) => ahora - t < PERIODO));
    if (clave in vigentes) return false;
    const updated_at = new Date(Math.max(ahora, (Date.parse(fila.updated_at) || 0) + 1)).toISOString();
    const q = sb.from('app_settings').update({ data: { avisos: { ...vigentes, [clave]: ahora } }, updated_at }).eq('id', ID_AVISOS);
    const r = await (fila.updated_at ? q.eq('updated_at', fila.updated_at) : q.is('updated_at', null)).select('id');
    if (r.error) throw new Error(r.error.message);
    if (r.data && r.data.length) return true;
  }
  return false;
}

/* Avisa un error y devuelve a cuántos dispositivos llegó. Nunca tira error: si algo falla, queda en el log.
   falla: { origen: 'app' | 'bot' | 'portal', mensaje, donde, quien, pantalla } · `donde` separa errores con el mismo texto.
   Con el interruptor apagado, o si no se puede leer, no se manda ni se anota nada.
   Sin administradores suscriptos no se anota el turno: el próximo error igual se avisa. */
export async function avisarError({ sb, webpush, env, falla, ahora = Date.now() }) {
  try {
    if (!prepararPush(webpush, env) || !(await interruptorEncendido(sb))) return 0;
    const subs = await suscripcionesDeAdmins(sb);
    if (!subs.length || !(await tomarTurno(sb, await claveDeError(falla), ahora))) return 0;
    return await mandarPush(sb, webpush, subs, textoAviso(falla));
  } catch (e) {
    console.log('No se pudo avisar el error:', String(e));
    return 0;
  }
}

// Deja un trabajo corriendo después de responder, sin que nadie lo espere.
export function enSegundoPlano(trabajo) {
  const p = Promise.resolve(trabajo).catch(e => { console.log('Falló en segundo plano:', String(e)); });
  const runtime = globalThis.EdgeRuntime;
  if (runtime && typeof runtime.waitUntil === 'function') runtime.waitUntil(p);
}
