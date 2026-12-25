// Más → "Cargas del bot que fallaron" (solo administrador): los mensajes de WhatsApp que el bot no pudo procesar, para
// que ninguna carga se pierda sin que nadie se entere. Los guarda el bot en app_errores (ver _shared/fallos-bot.js).
// Marcar una como resuelta no toca el fallo ni carga nada: agrega una fila con la marca, quién y cuándo.
import { S, sb } from '../state.js';
import { explicacion } from '../explicacion.js';
import { esc } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { isAdmin } from '../roles.js';
import { modoConsultaActivo } from '../consulta.js';
import { marcarTabla, esTablaFaltante } from '../tablas.js';
import { leerTabla } from '../../supabase/functions/_shared/leer-tabla.js';
import { ORIGEN_BOT, ORIGEN_RESUELTA, armarResuelta, listarFallos } from '../../supabase/functions/_shared/fallos-bot.js';

const cuando = f => { const d = new Date(f); return isNaN(d) ? '' : d.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); };
const nombreEn = (col, id, campo) => { const x = id && (S[col] || []).find(o => o.id === id); return x ? x[campo] || '' : ''; };

function tarjeta(x) {
  const de = [nombreEn('cars', x.carId, 'patente'), nombreEn('drivers', x.choferId, 'nombre'), nombreEn('repuestos', x.repuestoId, 'nombre')].filter(Boolean).join(' · ');
  return '<div class="card" style="overflow-wrap:anywhere"><div class="row between small" style="gap:8px"><b>' + esc(x.quien || 'Sin nombre') + '</b><span class="muted" style="white-space:nowrap">' + esc(cuando(x.fecha)) + '</span></div>' +
    '<div style="margin:4px 0">' + esc(x.pidio || 'Mensaje sin texto') + (de ? ' <span class="muted">(' + esc(de) + ')</span>' : '') + '</div>' +
    '<div class="small muted">Error: ' + esc(x.mensaje) + '</div>' +
    (x.parcial ? '<div class="small" style="color:var(--warn)">Una parte sí quedó guardada: revisá antes de cargarlo de nuevo, para no duplicarlo.</div>' : '') +
    (x.resuelta ? '<div class="small" style="color:var(--ok)">✓ Resuelta el ' + esc(cuando(x.resuelta.fecha)) + (x.resuelta.usuario ? ' por ' + esc(x.resuelta.usuario) : '') + '</div>'
      : modoConsultaActivo() ? '' : '<button class="btn sec sm" style="margin-top:6px" data-id="' + esc(x.id) + '" onclick="resolverCargaBot(this)">Marcar como resuelta</button>') + '</div>';
}
function lista(L) {
  const pendientes = L.filter(x => !x.resuelta), resueltas = L.filter(x => x.resuelta);
  return (pendientes.length ? pendientes.map(tarjeta).join('') : '<div class="card" style="color:var(--ok)">✓ No hay cargas del bot pendientes de revisar.</div>') +
    (resueltas.length ? '<details><summary class="sec-t" style="cursor:pointer">Resueltas (' + resueltas.length + ')</summary>' + resueltas.map(tarjeta).join('') + '</details>' : '');
}

async function dibujar() {
  const el = () => document.getElementById('cb_lista');
  let html;
  try {
    const filas = await leerTabla(sb, 'app_errores', { columnas: 'id,data,created_at', filtrar: q => q.in('data->>origen', [ORIGEN_BOT, ORIGEN_RESUELTA]) });
    marcarTabla('app_errores', false);
    html = lista(listarFallos(filas));
  } catch (e) {
    const falta = esTablaFaltante(e);
    if (falta) marcarTabla('app_errores', true);
    html = '<div class="card small">' + (falta ? 'Todavía no está creada la tabla de errores en Supabase. Está en la guía de configuración (SQL para Supabase).' : 'No se pudo leer la lista. Revisá la conexión y volvé a entrar.') + '</div>';
  }
  if (el()) el().innerHTML = html;
}
export async function cargasBotView() {
  if (!isAdmin()) { toast('Solo un administrador puede ver esta lista', 'error'); return; }
  openModal('<h3>Cargas del bot que fallaron</h3>' + explicacion('Mensajes de WhatsApp que el bot no pudo procesar en los últimos 90 días. Cargá a mano lo que falte y marcalo como resuelto.') + '<div id="cb_lista"><span class="small muted">Cargando…</span></div>');
  if (!sb) { document.getElementById('cb_lista').textContent = 'No disponible.'; return; }
  await dibujar();
}
export async function resolverCargaBot(boton) {
  if (!isAdmin()) { toast('Solo un administrador puede marcarla como resuelta', 'error'); return; }
  if (modoConsultaActivo()) { toast('No se puede guardar: modo solo consulta activado', 'error'); return; }
  if (!navigator.onLine) { toast('Sin conexión: probá de nuevo cuando tengas internet', 'error'); return; }
  boton.disabled = true;
  let error;
  try { ({ error } = await sb.from('app_errores').insert({ data: armarResuelta(boton.dataset.id, S.user && S.user.email) })); }
  catch (e) { error = e; }
  if (error) { boton.disabled = false; toast('No se pudo marcar como resuelta: ' + (error.message || 'error desconocido'), 'error'); return; }
  toast('Marcada como resuelta');
  await dibujar();
}
