// Sube archivos JSON a una carpeta de Google Drive. Lo usa backup-semanal para tener una segunda copia fuera de Supabase.
// Solo busca y crea: nunca borra, pisa ni modifica nada de lo que ya está en Drive.
// Los errores que tira están pensados para mostrarse: dicen el paso, el código HTTP y el motivo corto de Google,
// nunca la respuesta completa ni el error original (podrían traer datos de la cuenta o tokens).
const TOKEN = 'https://oauth2.googleapis.com/token';
const ARCHIVOS = 'https://www.googleapis.com/drive/v3/files';
const SUBIDA = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';

// En las búsquedas de Drive, la barra y la comilla simple van con una barra adelante.
const escapar = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function pedirJSON(paso, url, opciones, segundos) {
  let r;
  try { r = await fetch(url, { ...opciones, signal: AbortSignal.timeout(segundos * 1000) }); } catch (e) {
    throw new Error('Google Drive: ' + paso + ' (' + (e && e.name === 'TimeoutError' ? 'tardó demasiado' : 'sin conexión') + ')');
  }
  const j = await r.json().catch(() => null);
  if (r.ok && j) return j;
  const error = j && j.error;
  const motivo = typeof error === 'string' ? error : error && error.errors && error.errors[0] && error.errors[0].reason;
  throw new Error('Google Drive: ' + paso + ' (HTTP ' + r.status + (/^[A-Za-z_]{1,60}$/.test(motivo || '') ? ', ' + motivo : '') + ')');
}

// Entra con el refresh token y devuelve subirSiFalta(nombre, contenido).
//   contenido: función que devuelve el Blob; solo se llama si el archivo no está.
//   Devuelve true si lo subió y false si ya había uno con ese nombre en la carpeta.
export async function conectarDrive({ clientId, clientSecret, refreshToken, carpeta }) {
  const t = await pedirJSON('no se pudo entrar a la cuenta', TOKEN, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken }).toString(),
  }, 20);
  if (!t.access_token) throw new Error('Google Drive: no se pudo entrar a la cuenta (respuesta sin acceso)');
  const Authorization = 'Bearer ' + t.access_token;

  return async (nombre, contenido) => {
    const q = "name='" + escapar(nombre) + "' and '" + escapar(carpeta) + "' in parents and trashed=false";
    const L = await pedirJSON('no se pudo mirar la carpeta', ARCHIVOS + '?' + new URLSearchParams({ q, fields: 'files(id)', pageSize: '1' }), { headers: { Authorization } }, 20);
    // Sin una lista clara no se sube: podría quedar repetido.
    if (!Array.isArray(L.files)) throw new Error('Google Drive: no se pudo mirar la carpeta (respuesta inesperada)');
    if (L.files.length) return false;

    const borde = 'ldrental-' + crypto.randomUUID();
    const parte = '--' + borde + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n';
    const body = new Blob([parte, JSON.stringify({ name: nombre, mimeType: 'application/json', parents: [carpeta] }), '\r\n', parte, await contenido(), '\r\n--' + borde + '--']);
    await pedirJSON('no se pudo subir el archivo', SUBIDA, { method: 'POST', headers: { Authorization, 'Content-Type': 'multipart/related; boundary=' + borde }, body }, 60);
    return true;
  };
}
