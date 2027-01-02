// El service worker abre primero la copia guardada de la app. Antes de mostrar números,
// se compara con la versión publicada: si hay una nueva, queda la pantalla de carga hasta abrirla.
const CLAVE = 'ld-actualizacion-inicio';

export async function puedeAbrirApp({
  sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null,
  online = typeof navigator === 'undefined' || navigator.onLine !== false,
  actual = typeof document !== 'undefined' ? document.querySelector('meta[name="ld-version"]')?.getAttribute('content') : '',
  pedir = (...args) => fetch(...args),
  recargar = () => location.reload(),
  avisar = () => {},
  limite = 3000,
  limiteActualizar = 15000,
} = {}) {
  if (!sw || !sw.controller || !online || !actual) {
    if (actual) limpiarIntento(actual);
    return true;
  }
  let publicada = '';
  const control = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer;
  try {
    publicada = await Promise.race([
      Promise.resolve().then(async () => {
        const r = await pedir('/version-app.json', { cache: 'no-store', signal: control ? control.signal : undefined });
        if (!r.ok) return '';
        const datos = await r.json();
        return datos && typeof datos.version === 'string' ? datos.version : '';
      }),
      new Promise(resolve => { timer = setTimeout(() => { if (control) control.abort(); resolve(''); }, limite); }),
    ]);
  } catch (e) {
    publicada = '';
  } finally {
    clearTimeout(timer);
  }
  // Sin conexión se abre la copia guardada, como antes.
  if (!publicada) return true;
  if (publicada === actual) { limpiarIntento(actual); return true; }

  let intento = '';
  try { intento = sessionStorage.getItem(CLAVE) || ''; } catch (e) {}
  if (intento === publicada) {
    // Ya se recargó una vez por esta versión: no repetir sin fin ni mostrar la versión vieja.
    avisar();
    return false;
  }

  return new Promise(resolve => {
    let terminado = false, espera;
    const limpiar = () => { clearTimeout(espera); sw.removeEventListener('controllerchange', cambio); };
    const demora = () => {
      if (terminado) return;
      avisar();
      resolve(false);
    };
    function cambio() {
      if (terminado) return;
      terminado = true;
      limpiar();
      try { sessionStorage.setItem(CLAVE, publicada); } catch (e) {}
      recargar();
      resolve(false);
    }
    const anterior = sw.controller;
    sw.addEventListener('controllerchange', cambio);
    espera = setTimeout(demora, limiteActualizar);
    Promise.resolve().then(async () => {
      const reg = await sw.getRegistration();
      if (!reg) throw new Error('Sin service worker');
      await reg.update();
      if (terminado) return;
      // La versión nueva pudo tomar el control antes de empezar esta revisión.
      if (sw.controller !== anterior || (!reg.installing && !reg.waiting)) { cambio(); return; }
      const nuevo = reg.installing || reg.waiting;
      nuevo.addEventListener('statechange', () => {
        if (nuevo.state === 'redundant' && !terminado) { clearTimeout(espera); demora(); }
      });
    }).catch(() => { if (!terminado) { clearTimeout(espera); demora(); } });
  });
}

function limpiarIntento(actual) {
  try { if (sessionStorage.getItem(CLAVE)) sessionStorage.removeItem(CLAVE); } catch (e) {}
}

export function avisarActualizacionPendiente() {
  const el = document.getElementById('cargando');
  if (!el || el.querySelector('button')) return;
  const texto = el.querySelector('span');
  if (texto) texto.textContent = 'No pudimos abrir la versión nueva de la app.';
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = 'Reintentar';
  b.style.cssText = 'font:inherit;padding:8px 16px;border-radius:8px;cursor:pointer';
  b.onclick = () => {
    try { sessionStorage.removeItem(CLAVE); } catch (e) {}
    location.reload();
  };
  el.appendChild(b);
}
