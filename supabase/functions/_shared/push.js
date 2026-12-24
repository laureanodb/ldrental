// Envío de notificaciones push web, para las funciones del servidor. La librería (web-push) la pasa cada función.

// Carga las claves VAPID. Devuelve false si no están configuradas: ahí no se manda nada. `env` lee un secret por nombre.
export function prepararPush(webpush, env) {
  const publica = env('VAPID_PUBLIC_KEY'), privada = env('VAPID_PRIVATE_KEY');
  if (!publica || !privada) return false;
  webpush.setVapidDetails(env('VAPID_SUBJECT') || 'mailto:admin@example.com', publica, privada);
  return true;
}

// Manda el mismo aviso a cada suscripción ({ id, endpoint, p256dh, auth }) y devuelve a cuántas llegó. Si una falla, las
// demás siguen; las que el navegador ya dio de baja (404 o 410) se borran.
export async function mandarPush(sb, webpush, subs, { title, body, url = './' }) {
  const texto = JSON.stringify({ title, body, url });
  const enviados = await Promise.all(subs.map(async s => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, texto, { timeout: 10000 });
      return true;
    } catch (e) {
      try { if (e && (e.statusCode === 404 || e.statusCode === 410)) await sb.from('push_subscriptions').delete().eq('id', s.id); } catch (_) { /* queda para la próxima */ }
      return false;
    }
  }));
  return enviados.filter(Boolean).length;
}
