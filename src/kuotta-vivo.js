// Totales de Kuotta en vivo: los pide a la función kuotta-autos y los muestra junto a los cargados a mano (kuotta-ui.js).
// No se guardan, no pisan lo cargado a mano y no entran en cobros, deudas ni reportes. La única cuenta que los usa es
// Patrimonio, para el saldo (saldo-financiados.js). Si la consulta falla, queda un aviso en la tarjeta y la app sigue igual.
import { S, sb } from './state.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { enPractica } from './practica.js';
import { esc, fdate, money, moneyUSD } from './utils.js';
import { esFinanciado } from '../supabase/functions/_shared/kuotta.js';
import { entradasDePatente } from '../supabase/functions/_shared/kuotta-vivo.js';

const DURA = 2 * 60000, ESPERA_TRAS_FALLA = 60000;
export const SIN_DATOS_KUOTTA = 'Sin datos de Kuotta todavía';

/* ---------- La consulta ---------- */
// Pide el perfil leído: en una instalación sin roles isAdmin() da verdadero, pero el servidor no contesta sin un perfil.
export const puedeVerKuottaVivo = () => Boolean(S.user && S.profile && S.profile.activo && ['admin', 'supervisor'].includes(S.profile.rol) && !enPractica());

// Lo último que se supo, de un solo usuario: si entra otro, se empieza de cero.
const nuevo = de => ({ de, autos: null, consultadoEn: '', error: '', probado: 0, buscando: false });
let E = nuevo('');
function estado() {
  const de = (S.user && S.user.id) || '';
  if (E.de !== de) E = nuevo(de);
  return E;
}
async function consultar() {
  try {
    const g = await sb.auth.getSession(), token = g.data && g.data.session && g.data.session.access_token;
    if (!token) return { error: 'no hay una sesión activa' };
    const r = await fetch(SUPABASE_URL + '/functions/v1/kuotta-autos', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: '{}', signal: AbortSignal.timeout(20000),
    });
    const j = await r.json().catch(() => null);
    if (j && j.ok === true && Array.isArray(j.autos)) return { autos: j.autos, consultadoEn: j.consultadoEn || '', error: j.viejo ? j.aviso || 'Kuotta no respondió' : '' };
    if (r.status === 404) return { error: 'falta publicar la función kuotta-autos en Supabase' };
    return { error: (j && typeof j.error === 'string' && j.error) || 'no respondió el servidor' };
  } catch (e) { return { error: 'no hubo conexión' }; }
}
// La llaman las tarjetas al dibujarse. Pide como mucho una vez cada tanto, y al terminar cambia solo las tarjetas de Kuotta:
// no redibuja la pantalla, para no perder lo que se esté escribiendo en la ficha.
export async function pedirKuottaVivo() {
  if (!puedeVerKuottaVivo() || !sb) return;
  const e = estado();
  if (e.buscando || Date.now() - e.probado < (e.error ? ESPERA_TRAS_FALLA : DURA)) return;
  if (navigator.onLine === false) { e.error = 'no hay internet'; return; } // no cuenta como intento: al volver, se pide
  e.buscando = true;
  const r = await consultar();
  Object.assign(e, r, { buscando: false, probado: Date.now() }); // con error, quedan los últimos datos buenos
  if (e === estado()) pintar();
}

// Lo que se sabe ahora, para quien lo usa en una cuenta. `autos` es null si todavía no se sabe o el usuario no tiene acceso.
export function kuottaVivoAhora() {
  if (!puedeVerKuottaVivo()) return { autos: null, buscando: false, aviso: '' };
  const e = estado();
  return { autos: e.autos, buscando: e.buscando && !e.autos, aviso: avisoDe(e) };
}
// Para redibujar lo que depende de Kuotta cuando termina una consulta, haya andado o no.
const alTerminar = new Set();
export const alTerminarKuottaVivo = fn => { alTerminar.add(fn); };

/* ---------- Cómo se ve ---------- */
const fila = (l, v) => '<div class="row between small" style="padding:2px 0;gap:10px"><span class="muted">' + l + '</span><span style="text-align:right">' + v + '</span></div>';
const NOMBRE_MONEDA = { USD: 'En dólares', ARS: 'En pesos' };
function plata(n, moneda) {
  if (n == null) return 'sin dato';
  if (moneda === 'USD') return moneyUSD(n);
  return moneda === 'ARS' ? money(n) : (moneda + ' ' + Math.round(n).toLocaleString('es-AR')).trim();
}
export function fechaHora(f) {
  const d = new Date(f || NaN);
  return isNaN(d) ? '' : d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');
}
const cuotas = x => (x.cuotasPagas == null && x.cuotasTotal == null ? '' : (x.cuotasPagas ?? '?') + ' de ' + (x.cuotasTotal ?? '?'));
const cuota = x => [x.proximaCuota.fecha && fdate(x.proximaCuota.fecha), x.proximaCuota.monto != null && plata(x.proximaCuota.monto, x.moneda)].filter(Boolean).join(' · ');
const atraso = x => 'Atrasado' + (x.diasAtraso > 0 ? ' ' + x.diasAtraso + (x.diasAtraso === 1 ? ' día' : ' días') : '');
const actualizado = x => fechaHora(x.actualizadoEn) || fechaHora(E.consultadoEn);
const rojo = t => '<b style="color:var(--bad)">' + t + '</b>';

const entradaHtml = x => '<div style="margin-top:6px"><b class="small">' + esc(NOMBRE_MONEDA[x.moneda] || x.moneda || 'Sin moneda') + '</b>' +
  fila('Total financiado', esc(plata(x.totalFinanciado, x.moneda))) +
  fila('Cobrado', '<b>' + esc(plata(x.cobrado, x.moneda)) + '</b>') + fila('Saldo', '<b>' + esc(plata(x.saldo, x.moneda)) + '</b>') +
  fila('Cuotas pagas', esc(cuotas(x) || 'cuenta corriente, sin cuotas')) +
  (x.proximaCuota ? fila(x.atrasado ? 'Cuota vencida más vieja' : 'Próxima cuota', esc(cuota(x))) : '') +
  (x.atrasado ? fila('Estado', rojo(esc(atraso(x)))) : '') +
  '<div class="small muted">Actualizado: ' + (actualizado(x) || 'sin dato') + '</div></div>';
const entradaLinea = x => esc([
  'cobrado ' + plata(x.cobrado, x.moneda) + ' de ' + plata(x.totalFinanciado, x.moneda), 'saldo ' + plata(x.saldo, x.moneda),
  cuotas(x) ? 'cuotas ' + cuotas(x) : 'cuenta corriente', x.proximaCuota ? (x.atrasado ? 'cuota vencida ' : 'próxima cuota ') + cuota(x) : '',
].filter(Boolean).join(' · ')) + (x.atrasado ? ' · ' + rojo(esc(atraso(x).toLowerCase())) : '') + (actualizado(x) ? ' · actualizado ' + actualizado(x) : '');

function lineas(e, L) {
  if (!e.autos) return 'Kuotta en vivo: ' + (e.error ? 'no se pudo consultar' : 'buscando…');
  const nota = e.error ? ' (no se pudo actualizar)' : '';
  return L.length ? L.map(x => '<div>Kuotta en vivo: ' + entradaLinea(x) + nota + '</div>').join('') : SIN_DATOS_KUOTTA + nota;
}
function avisoDe(e) {
  if (!e.error) return '';
  const cuando = fechaHora(e.consultadoEn);
  return e.autos ? 'No se pudo actualizar (' + e.error + '). Es lo último que informó Kuotta' + (cuando ? ', del ' + cuando : '') + '.'
    : 'No se pudo consultar Kuotta (' + e.error + '). La app sigue con lo cargado a mano.';
}
function contenido(patente, forma) {
  const e = estado(), L = entradasDePatente(e.autos, patente), aviso = avisoDe(e);
  if (forma === 'linea') return lineas(e, L);
  let datos = L.map(entradaHtml).join('');
  if (!e.autos) datos = aviso ? '' : '<div class="small muted">Buscando en Kuotta…</div>';
  else if (!L.length) datos = '<div class="small muted">' + SIN_DATOS_KUOTTA + '</div>';
  return '<div class="sec-t" style="margin-top:0">Kuotta en vivo</div>' + datos +
    (aviso ? '<div class="small muted" style="margin-top:4px">' + esc(aviso) + '</div>' : '') +
    (L.length ? '<div class="small muted" style="margin-top:4px">No está sumado en los cobros ni en los reportes. El saldo se usa en Patrimonio si los pagos no se registran en esta app.</div>' : '');
}
function pintar() {
  document.querySelectorAll('[data-kuotta-vivo]').forEach(el => { el.innerHTML = contenido(el.dataset.kuottaVivo, el.dataset.forma); });
  alTerminar.forEach(fn => fn());
}
function bloque(c, forma, atributos) {
  if (!esFinanciado(c) || !puedeVerKuottaVivo()) return '';
  pedirKuottaVivo();
  return '<div ' + atributos + ' data-forma="' + forma + '" data-kuotta-vivo="' + esc(c.patente) + '">' + contenido(c.patente, forma) + '</div>';
}
// Para la ficha y Plata, y para las listas. Vacías si el auto no es financiado o el usuario no es administrador ni supervisor.
export const tarjetaKuottaVivo = c => bloque(c, 'tarjeta', 'class="card"');
export const lineaKuottaVivo = c => bloque(c, 'linea', 'class="small muted" style="margin-top:4px"');
