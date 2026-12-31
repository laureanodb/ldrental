// LD Rental — portal para choferes, sin login.
// GET ?id=<driverId>&t=<portalToken>: si el token coincide con el guardado
// en el chofer, devuelve su deuda, próximo pago, cronograma de cuotas si
// es financiado, datos del auto asignado, los últimos pagos, sus multas
// pendientes y la config compartida (branding, protocolo de emergencia,
// anuncios y guías para el chofer) desde app_settings, y links de descarga (1 hora) de la credencial
// de circulación y el certificado de cobertura del seguro de su auto. No
// expone nada de otros choferes ni de la operación en general.
// POST { id, t, accion, ... } valida el mismo token. Acciones:
// - service: pide turno de service (queda en el auto para que la empresa lo confirme).
// - problema: reporta una falla con fotos; abre una orden de trabajo "reportada".
// - actualizar_datos: teléfono, domicilio o email nuevos, para que la empresa los apruebe.
// - tablero: lee con IA la foto del tablero (km, combustible, luces); 'km' confirma y guarda.
// - auxilio: manda la ubicación del chofer para que lo vayan a buscar.
// - opinion: el chofer dice si un arreglo quedó bien o sigue fallando.
// - encuesta, foto, comprobante, documento, firmar_contrato: como antes.
// - firmar_acta: firma un acta de entrega o devolución donde él es el chofer. El GET le manda las que esperan su firma
//   (actasPendientes) y las suyas ya hechas, con el link para bajar el PDF (actas).
// - reclamo: reclamo o sugerencia del chofer.
// - gasto: algo del auto que pagó el chofer (con foto del ticket) para que se lo descuenten.
// - aviso_atraso: avisa que se atrasa con el pago y qué día paga.
// - devolucion: avisa qué día devuelve el auto.
// - aceptar_terminos: el chofer acepta los términos de uso del portal (fecha, hora e IP).
// - error_pantalla: la manda sola la página si se rompe en el celular del chofer.
// Si algo falla de nuestro lado, queda en "Errores de la app" y se avisa a los administradores (_shared/aviso-errores.js).
// Cada acción tiene un límite por día, y el link deja de andar si el chofer está de baja o venció.
// El GET también anota cuándo abrió el portal (para saber si vio el link que le mandaron).
// Todo valida que el auto sea del chofer y avisa a la empresa con una notificación.
// El token se genera y se puede regenerar desde la ficha del chofer en la app.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { esperadoAlquiler, vencimientosAlquiler, proximoCobro } from '../_shared/tarifas.js';
import { pagosDelContrato, pendienteOtras, atrasoOtras } from '../_shared/cobros-contrato.js';
import { METODO_DEPOSITO, NOMBRE_METODO_DEPOSITO, saldoDeDeposito } from '../_shared/depositos.js';
import { leerTabla } from '../_shared/leer-tabla.js';
import { serviceKm } from '../_shared/km-recorridos.js';
import { anotarEnServidor } from '../_shared/historial-cambios.js';
import { analizarGastos, cargosDeSeguro } from '../_shared/gastos-vigentes.js';
import { mandarPush, prepararPush } from '../_shared/push.js';
import { sinDatosSensibles } from '../_shared/fallos-bot.js';
import { avisarError, enSegundoPlano } from '../_shared/aviso-errores.js';
import { actasDelChofer, impedimentoFirmaActa, nombreTipoActa } from '../_shared/actas.js';

const METODOS: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', mercadopago: 'MercadoPago', credito: 'Tarjeta de crédito', otro: 'Otro', [METODO_DEPOSITO]: NOMBRE_METODO_DEPOSITO };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type' };
const BUCKET = Deno.env.get('DOCUMENTOS_BUCKET') || 'documentos';
const MAX_FOTO_BYTES = 8 * 1024 * 1024;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
// Documentos del seguro que el chofer puede descargar (por si lo para la policía).
// La póliza no se muestra: solo la credencial de circulación y el certificado.
const DOCS_SEGURO_CHOFER: [string, string][] = [['seguroCredencial', 'Credencial de circulación'], ['seguroCertificado', 'Certificado de cobertura']];
async function docsSeguroDe(sb: any, c: any) {
  const out: any[] = [];
  for (const [cat, label] of DOCS_SEGURO_CHOFER) {
    const f = (c.files || []).filter((x: any) => x.cat === cat).sort((a: any, b: any) => String(b.fecha || '').localeCompare(String(a.fecha || '')))[0];
    if (!f) continue;
    let url = f.link || '';
    if (!url && f.id) {
      const { data } = await sb.storage.from(BUCKET).createSignedUrl(f.id, 3600);
      url = (data && data.signedUrl) || '';
    }
    if (url) out.push({ cat, label, url, fecha: f.fecha || '', tipo: f.type || '' });
  }
  return out;
}
// Actas de entrega y devolución donde él es el chofer: las que esperan su firma (con el texto y las fotos) y las hechas,
// con un link temporal al PDF guardado. De una pendiente nunca se manda un PDF.
const MAX_ACTAS = 20;
async function actasPara(sb: any, cars: any[], driverId: string) {
  const link = async (path: string) => {
    if (!path) return '';
    const { data } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
    return (data && data.signedUrl) || '';
  };
  const mias = actasDelChofer(cars, driverId);
  const datos = ({ c, a }: any) => ({ id: a.id, carId: c.id, patente: c.patente || '', tipo: a.tipo, fecha: a.fecha || '', numero: a.numero || '' });
  const actasPendientes = await Promise.all(mias.filter((x: any) => x.estado === 'pendiente').map(async (x: any) => ({
    ...datos(x), contenido: x.a.contenido || [],
    fotos: await Promise.all((x.a.fotos || []).map(async (f: any) => ({ lado: f.lado || '', url: await link(f.id) }))),
  })));
  const actas = await Promise.all(mias.filter((x: any) => x.estado !== 'pendiente').slice(0, MAX_ACTAS).map(async (x: any) => ({ ...datos(x), firmada: x.estado === 'firmada', url: await link(x.a.archivo) })));
  return { actasPendientes, actas };
}
// Documentos del chofer con vencimiento que puede renovar desde el portal.
const DOCS_CHOFER: Record<string, { label: string; campo: string; archivo: string }> = {
  lic: { label: 'Licencia de conducir', campo: 'licVenc', archivo: 'licencia' },
  ant: { label: 'Certificado de antecedentes', campo: 'antecedentesVenc', archivo: 'antecedentes' },
};
function diasEntre(fechaIso: string, hoy: Date): number {
  return Math.round((hoy.getTime() - new Date(fechaIso + 'T00:00:00').getTime()) / 86400000);
}

// Fecha de hoy en Argentina (UTC−3, sin horario de verano): el servidor corre en hora UTC.
const fechaAR = (d = new Date()) => new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const hoyIso = () => fechaAR();
const txt = (v: unknown, max = 300) => String(v || '').trim().slice(0, max);
const nuevoId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
// Sube una imagen en base64 al bucket y devuelve el path, o un error para el chofer.
async function subirImagen(sb: any, dataUrl: string, prefijo: string): Promise<{ path?: string; type?: string; size?: number; error?: string; status?: number }> {
  const m = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return { error: 'Foto inválida' };
  const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
  if (bytes.byteLength > MAX_FOTO_BYTES) return { error: 'La foto es muy pesada' };
  const ext = m[1] === 'image/png' ? 'png' : m[1] === 'image/webp' ? 'webp' : 'jpg';
  const path = new Date().getFullYear() + '/' + prefijo + '-' + crypto.randomUUID() + '.' + ext;
  const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: m[1], upsert: false });
  if (up.error) return { error: 'No se pudo subir: ' + up.error.message, status: 500 };
  return { path, type: m[1], size: bytes.byteLength };
}
// Auto del chofer (valida que esté asignado a él). Acepta el id o la patente.
async function autoDelChofer(sb: any, driverId: string, carId: string, patente?: string) {
  let row: any = null;
  if (carId) { const { data } = await sb.from('cars').select('id,data').eq('id', carId).maybeSingle(); row = data; }
  else if (patente) {
    row = (await leerTabla(sb, 'cars')).find((r: any) => r.data && r.data.choferId === driverId && String(r.data.patente || '').toUpperCase() === patente.toUpperCase()) || null;
  }
  if (!row || !row.data || row.data.choferId !== driverId) return null;
  return row;
}
// Cómo figura en el historial de cambios lo que hace un chofer (`d`) desde su link.
const anotar = (sb: any, d: any, tabla: string, id: string, antes: any, despues: any) =>
  anotarEnServidor(sb, [{ tabla, id, antes, despues }], { user_id: null, user_email: 'Portal del chofer' + (d && d.nombre ? ': ' + d.nombre : '') });
// Todo lo que el portal guarda sobre un registro que ya existe pasa por acá. Lee la versión más nueva, le suma lo que
// devuelve `patch` y graba solo si nadie la cambió en el medio; si la cambiaron, vuelve a leer y prueba de nuevo (como
// `modificar` en el bot). El updated_at nuevo siempre es posterior al anterior: así una ficha abierta en la app se
// entera del cambio y no lo pisa. Si `patch` devuelve null no guarda nada. Devuelve '' si guardó, o el motivo.
async function guardarFila(sb: any, d: any, tabla: string, id: string, patch: (data: any) => any): Promise<string> {
  for (let intento = 0; intento < 40; intento++) {
    const { data: fila, error } = await sb.from(tabla).select('id,data,updated_at').eq('id', id).maybeSingle();
    if (error) return error.message;
    if (!fila || !fila.data) return 'no se encontró el registro';
    const cambios = patch(fila.data);
    if (!cambios) return 'el registro cambió';
    const data = Object.assign({}, fila.data, cambios);
    const updated_at = new Date(Math.max(Date.now(), (Date.parse(fila.updated_at) || 0) + 1)).toISOString();
    const q = sb.from(tabla).update({ data, updated_at }).eq('id', id);
    const r = await (fila.updated_at ? q.eq('updated_at', fila.updated_at) : q.is('updated_at', null)).select('id');
    if (r.error) return r.error.message;
    if (r.data && r.data.length) { await anotar(sb, d || fila.data, tabla, id, fila.data, data); return ''; }
    await new Promise(ok => setTimeout(ok, 20 + Math.random() * 150));
  }
  return 'se está modificando desde otro lado, probá de nuevo';
}
const guardarAuto = (sb: any, d: any, row: any, patch: (c: any) => any) => guardarFila(sb, d, 'cars', row.id, patch);
const guardarChofer = (sb: any, driverId: string, patch: (d: any) => any) => guardarFila(sb, null, 'drivers', driverId, patch);
const ESTADOS_OT: Record<string, string> = { reportada: 'Recibido, la empresa lo va a revisar', abierta: 'Abierta', en_reparacion: 'En reparación', esperando_repuesto: 'Esperando un repuesto', lista: 'Listo para retirar', cerrada: 'Terminado', cancelada: 'Cancelado' };
// Próximos services del plan del auto, con km y fecha estimada.
function planService(c: any) {
  return (c.mantenimientoPlan || []).filter((p: any) => p.intervaloKm || p.intervaloMeses).map((p: any) => {
    const proxKm = p.intervaloKm ? (+p.ultimoKm || 0) + +p.intervaloKm : null;
    let proxFecha = '';
    if (p.intervaloMeses && p.ultimaFecha) { const f = new Date(p.ultimaFecha + 'T00:00:00'); f.setMonth(f.getMonth() + +p.intervaloMeses); proxFecha = f.toISOString().slice(0, 10); }
    const k = serviceKm(c, p, hoyIso()); // la misma cuenta que la app
    const faltanKm = k ? k.restanteKm : null;
    const faltanDias = proxFecha ? Math.round((new Date(proxFecha + 'T00:00:00').getTime() - Date.now()) / 86400000) : null;
    const vencido = (faltanKm != null && faltanKm <= 0) || (faltanDias != null && faltanDias <= 0);
    const pronto = !vencido && ((faltanKm != null && faltanKm <= 1500) || (faltanDias != null && faltanDias <= 20));
    return { label: p.label || p.item, proxKm, proxFecha, faltanKm, faltanDias, estado: vencido ? 'vencido' : pronto ? 'pronto' : 'ok' };
  }).sort((a: any, b: any) => (a.faltanKm ?? 1e9) - (b.faltanKm ?? 1e9));
}

const VERSION = '2026-11-22';
// El link deja de andar si el chofer está dado de baja o si venció (Ajustes del portal → vigencia).
async function motivoLinkCerrado(sb: any, d: any): Promise<string> {
  if (d.inactivo) return 'Este link ya no está activo. Si volvés a trabajar con la empresa, pedí uno nuevo.';
  const { data: row } = await sb.from('app_settings').select('data').eq('id', 'main').maybeSingle();
  const dias = +((row && row.data && row.data.portalVigenciaDias) || 0);
  if (dias > 0 && d.portalTokenCreado && diasEntre(String(d.portalTokenCreado).slice(0, 10), new Date(hoyIso() + 'T00:00:00')) > dias) return 'Este link venció. Pedile uno nuevo a la empresa.';
  return '';
}
// Freno a los abusos: cuántas veces por día se puede hacer cada cosa desde el portal.
const LIMITE_DIA: Record<string, number> = { reclamo: 5, gasto: 10, aviso_atraso: 3, comprobante: 10, documento: 6, problema: 5, auxilio: 5, service: 3, foto: 20, km: 10, tablero: 20, encuesta: 3, opinion: 10, actualizar_datos: 3, devolucion: 3, firmar_contrato: 5, firmar_acta: 10, error_pantalla: 5 };
const LIMITE_TOTAL_DIA = 80;
function excedeLimite(d: any, accion: string): string {
  if (accion === 'aceptar_terminos') return '';
  const uso = d.portalUso && d.portalUso.dia === hoyIso() ? d.portalUso : { dia: hoyIso(), n: {}, total: 0 };
  if ((uso.total || 0) >= LIMITE_TOTAL_DIA) return 'Hiciste muchas cosas hoy desde el portal. Probá mañana o escribile a la empresa.';
  if (LIMITE_DIA[accion] && ((uso.n || {})[accion] || 0) >= LIMITE_DIA[accion]) return 'Ya mandaste esto varias veces hoy. Si necesitás algo más, escribile a la empresa.';
  return '';
}
function sumarUso(d: any, accion: string) {
  const uso = d.portalUso && d.portalUso.dia === hoyIso() ? d.portalUso : { dia: hoyIso(), n: {}, total: 0 };
  return { dia: uso.dia, total: (uso.total || 0) + 1, n: Object.assign({}, uso.n || {}, { [accion]: ((uso.n || {})[accion] || 0) + 1 }) };
}
const fechaValida = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
// Semanas seguidas (de la más reciente para atrás) en que lo pagado cubrió todo lo que correspondía.
function rachaAuto(c: any, payments: any[], hoy: Date): number {
  const monto = +c.monto || 0, inicial = Math.max(0, +c.deudaInicial || 0);
  const transcurridos = diasEntre(c.inicio, hoy);
  if (transcurridos < 0 || !monto) return 0;
  const movs = pagosDelContrato(c, payments).map((p: any) => [p.fecha, +p.monto || 0])
    .concat((c.ajustesDeuda || []).map((a: any) => [a.fecha || c.inicio, +a.monto || 0]));
  const pagadoHasta = (f: string) => movs.reduce((s: number, m: any) => (m[0] <= f ? s + m[1] : s), 0);
  let completas = Math.floor(transcurridos / 7);
  if (c.tipo === 'financiado' && +c.cuotas) completas = Math.min(completas, +c.cuotas);
  let racha = 0;
  if (!(c.tipo === 'financiado' && +c.cuotas && completas >= +c.cuotas) && pagadoHasta(hoy.toISOString().slice(0, 10)) >= (completas + 1) * monto + inicial - 1) racha++;
  for (let k = completas - 1; k >= 0; k--) {
    const fin = new Date(c.inicio + 'T00:00:00'); fin.setDate(fin.getDate() + k * 7 + 6);
    if (pagadoHasta(fin.toISOString().slice(0, 10)) >= (k + 1) * monto + inicial - 1) racha++; else break;
  }
  return racha;
}

// Plan mensual y arreglos financiados (mismas cuentas que src/financiados.js de la app).
const esMensual = (c: any) => c.tipo === 'financiado' && c.frecuencia === 'mensual';
const montoMensual = (c: any) => Math.round((+c.monto || 0) * 52 / 12 * (1 + (+c.ajusteFrecuenciaPct || 0) / 100) * 100) / 100;
const cuotasMensuales = (c: any) => Math.ceil((+c.cuotas || 0) * 12 / 52);
function totalPlan(c: any) {
  const base = +c.total || (+c.monto || 0) * (+c.cuotas || 0);
  return esMensual(c) ? Math.round(base * (1 + (+c.ajusteFrecuenciaPct || 0) / 100) * 100) / 100 : base;
}
function fechaMes(inicio: string, n: number): Date {
  const d = new Date(inicio + 'T00:00:00'), dia = d.getDate();
  const f = new Date(d.getFullYear(), d.getMonth() + n - 1, 1);
  f.setDate(Math.min(dia, new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate()));
  return f;
}
function mesesVencidos(inicio: string, hoy: Date): number {
  if (!inicio || diasEntre(inicio, hoy) < 0) return 0;
  let n = 1;
  while (n < 600 && fechaMes(inicio, n + 1).getTime() <= hoy.getTime()) n++;
  return n;
}
function cargosVencidos(c: any, hoy: Date): number {
  if (c.tipo !== 'financiado') return 0;
  return (c.cargosFinanciados || []).reduce((s: number, x: any) => {
    if (!x.desde || diasEntre(x.desde, hoy) < 0) return s;
    const n = +x.cuotas || 1;
    const periodos = esMensual(c) ? mesesVencidos(x.desde, hoy) : Math.floor(diasEntre(x.desde, hoy) / 7) + 1;
    return s + Math.min(n, periodos) * (+x.monto || 0) / n;
  }, 0);
}
const totalCargos = (c: any) => (c.tipo === 'financiado' ? (c.cargosFinanciados || []).reduce((s: number, x: any) => s + (+x.monto || 0), 0) : 0);
const isoLocal = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

async function avisarPush(sb: any, title: string, body: string) {
  try {
    if (!prepararPush(webpush, (k: string) => Deno.env.get(k))) return;
    await mandarPush(sb, webpush, await leerTabla(sb, 'push_subscriptions', { columnas: 'id,endpoint,p256dh,auth' }), { title, body });
  } catch (e) { /* best-effort */ }
}

// Lo que se sabe del pedido, por si falla. `mensaje`: el error que mandó la pantalla del chofer (acción error_pantalla).
type Pedido = { sb?: any; quien?: string; accion?: string; mensaje?: string; navegador?: string };
// Deja la falla en Más → "Errores de la app" y avisa a los administradores. Corre después de responderle al chofer.
async function registrarFalla(p: Pedido, mensaje: string) {
  const texto = sinDatosSensibles(mensaje) || 'error desconocido', accion = p.accion || 'abrir el portal';
  const guardar = async () => {
    const { error } = await p.sb.from('app_errores').insert({ data: { mensaje: texto, pila: '', donde: accion, pantalla: 'Portal del chofer', version: VERSION, usuario: p.quien || '', navegador: p.navegador || '', fecha: new Date().toISOString() } });
    if (error) throw new Error(error.message);
  };
  await Promise.all([
    guardar().catch(e => console.log('No se pudo anotar la falla del portal:', String(e))),
    avisarError({ sb: p.sb, webpush, env: (k: string) => Deno.env.get(k), falla: { origen: 'portal', mensaje: texto, donde: accion, quien: p.quien, pantalla: accion } }),
  ]);
}

Deno.serve(async (req) => {
  const p: Pedido = { navegador: (req.headers.get('user-agent') || '').slice(0, 200) };
  const r = await atender(req, p);
  // Los 4xx son avisos para el chofer (link vencido, foto inválida); los 500 son fallas nuestras.
  if (p.mensaje) enSegundoPlano(registrarFalla(p, p.mensaje));
  else if (r.status >= 500 && p.sb) enSegundoPlano(r.clone().json().then((j: any) => registrarFalla(p, j.error)));
  return r;
});

async function atender(req: Request, p: Pedido): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const sb = createClient(supabaseUrl, serviceKey);
  p.sb = sb;

  if (req.method === 'POST') {
    try {
      const body = await req.json().catch(() => ({}));
      const driverId = String(body.id || '');
      const token = String(body.t || '');
      if (!driverId || !token) return json({ ok: false, error: 'Faltan parámetros' }, 400);
      const { data: driverRow } = await sb.from('drivers').select('id,data').eq('id', driverId).maybeSingle();
      if (!driverRow || !driverRow.data || driverRow.data.portalToken !== token) return json({ ok: false, error: 'Link inválido' }, 403);
      const d = Object.assign({ id: driverRow.id }, driverRow.data);
      if (d.portalDesactivado) return json({ ok: false, error: 'El acceso al portal está desactivado temporalmente' }, 403);
      const cerrado = await motivoLinkCerrado(sb, d);
      if (cerrado) return json({ ok: false, error: cerrado }, 403);
      const accion = String(body.accion || '');
      p.quien = d.nombre || ''; p.accion = txt(accion, 40);
      const limite = excedeLimite(d, accion);
      if (limite) return json({ ok: false, error: limite }, 429);
      if (accion !== 'aceptar_terminos') await guardarChofer(sb, driverId, (x: any) => ({ portalUso: sumarUso(x, accion) })).catch(() => '');
      if (accion === 'aceptar_terminos') {
        const version = txt(body.version, 40);
        const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 60);
        const err = await guardarChofer(sb, driverId, () => ({ terminosAceptados: { version, fecha: new Date().toISOString(), ip } }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
      } else if (accion === 'error_pantalla') {
        p.mensaje = txt(body.mensaje, 300);
      } else if (accion === 'service') {
        const row = await autoDelChofer(sb, driverId, String(body.carId || ''), txt(body.patente, 20));
        if (!row) return json({ ok: false, error: 'Elegí tu auto' }, 400);
        const motivo = txt(body.motivo);
        const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.fecha || '')) ? String(body.fecha) : '';
        const turno = { id: nuevoId(), pedidoEl: hoyIso(), fecha, hora: txt(body.hora, 10), motivo, estado: 'pedido' };
        const err = await guardarAuto(sb, d, row, (c: any) => ({ turnosService: (c.turnosService || []).concat([turno]) }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, 'Turno de service pedido', (d.nombre || 'Chofer') + ' · ' + (row.data.patente || '') + (fecha ? ' · para el ' + fecha.split('-').reverse().join('/') : '') + (motivo ? ': ' + motivo : ''));
      } else if (accion === 'problema') {
        const row = await autoDelChofer(sb, driverId, String(body.carId || ''), txt(body.patente, 20));
        if (!row) return json({ ok: false, error: 'Elegí tu auto' }, 400);
        const descripcion = txt(body.descripcion, 500);
        if (!descripcion) return json({ ok: false, error: 'Contá qué pasó' }, 400);
        const urgente = Boolean(body.urgente);
        const fotos: any[] = [];
        for (const img of (Array.isArray(body.fotos) ? body.fotos : []).slice(0, 3)) {
          const r = await subirImagen(sb, img, 'falla');
          if (r.error) return json({ ok: false, error: r.error }, r.status || 400);
          fotos.push({ id: r.path, name: 'falla-' + hoyIso() + '.jpg', type: r.type, fecha: hoyIso() });
        }
        const todos = await leerTabla(sb, 'cars');
        const numero = todos.reduce((m: number, r: any) => Math.max(m, ...((r.data && r.data.ordenes) || []).map((o: any) => +o.numero || 0)), 0) + 1;
        const ot = { id: nuevoId(), numero, fecha: hoyIso(), estado: 'reportada', origen: 'portal', reportadoPor: d.nombre || 'Chofer', urgente, tipo: 'correctivo', titulo: descripcion.split(/[.\n]/)[0].slice(0, 80), descripcion, km: +row.data.km || 0, tareas: [], repuestos: [], horas: [], fotosAntes: fotos, fotosDespues: [] };
        const err = await guardarAuto(sb, d, row, (c: any) => ({ ordenes: (c.ordenes || []).concat([ot]) }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, (urgente ? '⚠ Problema urgente reportado' : 'Problema reportado'), (d.nombre || 'Chofer') + ' · ' + (row.data.patente || '') + ': ' + descripcion.slice(0, 140));
        return json({ ok: true, numero });
      } else if (accion === 'actualizar_datos') {
        const cambios = { tel: txt(body.tel, 40), domicilio: txt(body.domicilio, 200), email: txt(body.email, 120), fecha: hoyIso() };
        if (!cambios.tel && !cambios.domicilio && !cambios.email) return json({ ok: false, error: 'Completá al menos un dato' }, 400);
        const err = await guardarChofer(sb, driverId, () => ({ cambiosPendientes: cambios }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, 'Chofer pidió actualizar sus datos', (d.nombre || 'Chofer') + (cambios.tel ? ' · Tel: ' + cambios.tel : '') + (cambios.domicilio ? ' · Domicilio: ' + cambios.domicilio : '') + (cambios.email ? ' · Email: ' + cambios.email : ''));
      } else if (accion === 'tablero') {
        const row = await autoDelChofer(sb, driverId, String(body.carId || ''));
        if (!row) return json({ ok: false, error: 'Elegí tu auto' }, 400);
        const r = await subirImagen(sb, String(body.imagen || ''), 'tablero');
        if (r.error) return json({ ok: false, error: r.error }, r.status || 400);
        let lectura: any = null;
        try {
          const resp = await fetch(supabaseUrl + '/functions/v1/leer-documento', { method: 'POST', headers: { Authorization: 'Bearer ' + serviceKey, apikey: serviceKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ tipo: 'tablero', path: r.path }) });
          const j = await resp.json().catch(() => null);
          if (j && j.ok) lectura = j.datos;
        } catch (e) { /* sin lectura: el chofer escribe el km a mano */ }
        return json({ ok: true, path: r.path, kmActual: +row.data.km || 0, lectura });
      } else if (accion === 'km') {
        const row = await autoDelChofer(sb, driverId, String(body.carId || ''));
        if (!row) return json({ ok: false, error: 'Elegí tu auto' }, 400);
        const km = Math.round(+body.km || 0);
        const actual = +row.data.km || 0;
        if (!km || km < actual) return json({ ok: false, error: 'El kilometraje tiene que ser mayor al último cargado (' + actual.toLocaleString('es-AR') + ' km)' }, 400);
        if (km - actual > 20000) return json({ ok: false, error: 'Son más de 20.000 km desde la última carga: revisá el número' }, 400);
        const path = String(body.path || '');
        const testigos = (Array.isArray(body.testigos) ? body.testigos : []).map((t: unknown) => txt(t, 40)).filter(Boolean).slice(0, 10);
        const pct = Number.isFinite(+body.combustiblePct) && +body.combustiblePct >= 0 ? Math.round(+body.combustiblePct) : null;
        const err = await guardarAuto(sb, d, row, (c: any) => {
          const patch: any = { km, kmHistorial: (c.kmHistorial || []).concat([{ fecha: hoyIso(), km, origen: 'portal' }]) };
          if (/^\d{4}\/tablero-[\w-]+\.(jpg|png|webp)$/.test(path)) patch.files = (c.files || []).concat([{ id: path, name: 'tablero-' + hoyIso() + '.jpg', cat: 'fotos', type: 'image/jpeg', fecha: hoyIso(), subidoPorChofer: true }]);
          if (pct != null) patch.ultimoCombustible = { fecha: hoyIso(), pct };
          if (testigos.length) patch.testigosPortal = (c.testigosPortal || []).concat([{ fecha: hoyIso(), testigos }]).slice(-10);
          return patch;
        });
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        if (testigos.length) await avisarPush(sb, 'Luces encendidas en el tablero', (row.data.patente || '') + ': ' + testigos.join(', ') + ' (' + (d.nombre || 'chofer') + ')');
      } else if (accion === 'auxilio') {
        const row = await autoDelChofer(sb, driverId, String(body.carId || ''));
        if (!row) return json({ ok: false, error: 'Elegí tu auto' }, 400);
        const lat = +body.lat, lng = +body.lng;
        const conUbicacion = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
        const aux = { id: nuevoId(), fecha: new Date().toISOString(), choferId: driverId, lat: conUbicacion ? lat : null, lng: conUbicacion ? lng : null, precision: Math.round(+body.precision || 0), mensaje: txt(body.mensaje), atendido: false };
        const err = await guardarAuto(sb, d, row, (c: any) => ({ auxilios: (c.auxilios || []).concat([aux]).slice(-20) }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, '🆘 Pedido de auxilio', (d.nombre || 'Chofer') + ' · ' + (row.data.patente || '') + (aux.mensaje ? ': ' + aux.mensaje : '') + (conUbicacion ? ' · https://maps.google.com/?q=' + lat + ',' + lng : ' · sin ubicación'));
      } else if (accion === 'opinion') {
        const resultado = body.resultado === 'bien' ? 'bien' : 'sigue_fallando';
        const opinion = { resultado, comentario: txt(body.comentario), fecha: hoyIso() };
        if (body.otId) {
          const row = await autoDelChofer(sb, driverId, String(body.carId || ''));
          if (!row) return json({ ok: false, error: 'Auto no asignado a este chofer' }, 403);
          const err = await guardarAuto(sb, d, row, (c: any) => ({ ordenes: (c.ordenes || []).map((o: any) => (o.id === body.otId ? Object.assign({}, o, { opinionChofer: opinion }) : o)) }));
          if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        } else if (body.mantId) {
          const { data: m } = await sb.from('mantenimientos').select('id,data').eq('id', String(body.mantId)).maybeSingle();
          if (!m || !m.data) return json({ ok: false, error: 'No se encontró el arreglo' }, 404);
          const row = await autoDelChofer(sb, driverId, String(m.data.carId || ''));
          if (!row) return json({ ok: false, error: 'Auto no asignado a este chofer' }, 403);
          const err = await guardarFila(sb, d, 'mantenimientos', m.id, () => ({ opinionChofer: opinion }));
          if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        } else return json({ ok: false, error: 'Falta el arreglo' }, 400);
        if (resultado !== 'bien') await avisarPush(sb, 'Un arreglo sigue fallando', (d.nombre || 'Chofer') + (opinion.comentario ? ': ' + opinion.comentario : ''));
      } else if (accion === 'reclamo') {
        const detalle = txt(body.detalle, 800);
        if (!detalle) return json({ ok: false, error: 'Contanos qué pasó' }, 400);
        const motivo = ['pagos', 'auto', 'trato', 'portal', 'sugerencia', 'otro'].includes(String(body.motivo)) ? String(body.motivo) : 'otro';
        const err = await guardarChofer(sb, driverId, (x: any) => ({ reclamos: (x.reclamos || []).concat([{ id: nuevoId(), fecha: hoyIso(), motivo, detalle, estado: 'abierto', origen: 'portal' }]).slice(-50) }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, motivo === 'sugerencia' ? 'Sugerencia de un chofer' : 'Reclamo de un chofer', (d.nombre || 'Chofer') + ': ' + detalle.slice(0, 140));
      } else if (accion === 'gasto') {
        const row = await autoDelChofer(sb, driverId, String(body.carId || ''));
        if (!row) return json({ ok: false, error: 'Elegí tu auto' }, 400);
        const concepto = txt(body.concepto, 120);
        const monto = Math.round((+body.monto || 0) * 100) / 100;
        if (!concepto) return json({ ok: false, error: 'Contá qué pagaste' }, 400);
        if (!(monto > 0) || monto > 5000000) return json({ ok: false, error: 'Revisá el monto' }, 400);
        let foto: any = null;
        if (body.imagen) {
          const up = await subirImagen(sb, String(body.imagen), 'ticket-chofer');
          if (up.error) return json({ ok: false, error: up.error }, up.status || 400);
          foto = { id: up.path, type: up.type };
        }
        const categoria = ['repuestos', 'service', 'otro'].includes(String(body.categoria)) ? String(body.categoria) : 'otro';
        const g = { id: nuevoId(), fecha: fechaValida(body.fecha) || hoyIso(), enviado: hoyIso(), carId: row.id, concepto, monto, categoria, foto, estado: 'pendiente' };
        const err = await guardarChofer(sb, driverId, (x: any) => ({ gastosChofer: (x.gastosChofer || []).concat([g]).slice(-60) }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, 'Gasto pagado por un chofer', (d.nombre || 'Chofer') + ' · ' + (row.data.patente || '') + ': ' + concepto + ' $' + monto.toLocaleString('es-AR') + '. Aprobalo en su ficha.');
      } else if (accion === 'aviso_atraso') {
        const pagaEl = fechaValida(body.pagaEl);
        if (!pagaEl || pagaEl < hoyIso()) return json({ ok: false, error: 'Elegí qué día pagás' }, 400);
        const aviso = { id: nuevoId(), fecha: hoyIso(), pagaEl, motivo: txt(body.motivo, 300), estado: 'abierto' };
        const err = await guardarChofer(sb, driverId, (x: any) => ({ avisosAtraso: (x.avisosAtraso || []).concat([aviso]).slice(-30) }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, 'Un chofer avisa que se atrasa', (d.nombre || 'Chofer') + ' paga el ' + pagaEl.split('-').reverse().join('/') + (aviso.motivo ? ': ' + aviso.motivo : ''));
      } else if (accion === 'devolucion') {
        const row = await autoDelChofer(sb, driverId, String(body.carId || ''));
        if (!row) return json({ ok: false, error: 'Elegí tu auto' }, 400);
        const fecha = fechaValida(body.fecha);
        if (!fecha || fecha < hoyIso()) return json({ ok: false, error: 'Elegí qué día lo devolvés' }, 400);
        const dev = { id: nuevoId(), fecha: hoyIso(), fechaDevolucion: fecha, carId: row.id, motivo: txt(body.motivo, 300), estado: 'avisada' };
        const err = await guardarChofer(sb, driverId, () => ({ devolucion: dev }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, 'Un chofer va a devolver el auto', (d.nombre || 'Chofer') + ' · ' + (row.data.patente || '') + ' el ' + fecha.split('-').reverse().join('/') + (dev.motivo ? ': ' + dev.motivo : ''));
      } else if (accion === 'encuesta') {
        const rating = Math.max(1, Math.min(5, +body.rating || 0));
        const comentario = String(body.comentario || '').trim().slice(0, 300);
        await sb.from('encuestas').insert({
          id: crypto.randomUUID(),
          data: { choferId: driverId, rating, comentario, fecha: hoyIso() },
        });
        await avisarPush(sb, 'Encuesta de satisfacción', (d.nombre || 'Chofer') + ' · ' + rating + '/5' + (comentario ? ' — ' + comentario : ''));
      } else if (accion === 'foto') {
        const carId = String(body.carId || '');
        const dataUrl = String(body.imagen || '');
        const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
        if (!carId || !m) return json({ ok: false, error: 'Foto inválida' }, 400);
        const { data: carRow } = await sb.from('cars').select('id,data').eq('id', carId).maybeSingle();
        if (!carRow || !carRow.data || carRow.data.choferId !== driverId) return json({ ok: false, error: 'Auto no asignado a este chofer' }, 403);
        const contentType = m[1];
        const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
        if (bytes.byteLength > MAX_FOTO_BYTES) return json({ ok: false, error: 'La foto es muy pesada' }, 400);
        const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
        const path = new Date().getFullYear() + '/portal-' + crypto.randomUUID() + '.' + ext;
        const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false });
        if (up.error) return json({ ok: false, error: 'No se pudo subir: ' + up.error.message }, 500);
        const c = carRow.data;
        const foto = { id: path, name: 'foto-chofer-' + hoyIso() + '.' + ext, cat: 'fotos', type: contentType, size: bytes.byteLength, fecha: hoyIso(), subidoPorChofer: true };
        // Mientras subía la foto le pudieron sacar el auto: se vuelve a mirar sobre lo último guardado.
        let ajeno = false;
        const err = await guardarAuto(sb, d, carRow, (x: any) => { ajeno = x.choferId !== driverId; return ajeno ? null : { files: (x.files || []).concat([foto]) }; });
        if (ajeno) return json({ ok: false, error: 'Auto no asignado a este chofer' }, 403);
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, 'Foto subida por ' + (d.nombre || 'un chofer'), c.patente ? 'Auto ' + c.patente : 'Foto nueva en un auto');
      } else if (accion === 'comprobante') {
        const carId = String(body.carId || '');
        const dataUrl = String(body.imagen || '');
        const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
        if (!m) return json({ ok: false, error: 'Comprobante inválido' }, 400);
        const contentType = m[1];
        const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
        if (bytes.byteLength > MAX_FOTO_BYTES) return json({ ok: false, error: 'El archivo es muy pesado' }, 400);
        const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
        const path = new Date().getFullYear() + '/comprobante-' + crypto.randomUUID() + '.' + ext;
        const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false });
        if (up.error) return json({ ok: false, error: 'No se pudo subir: ' + up.error.message }, 500);
        const comprobante = { id: path, carId, type: contentType, size: bytes.byteLength, fecha: hoyIso() };
        const err = await guardarChofer(sb, driverId, (x: any) => ({ comprobantesPortal: (x.comprobantesPortal || []).concat([comprobante]) }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, 'Comprobante subido por ' + (d.nombre || 'un chofer'), 'Revisalo en la ficha del chofer');
      } else if (accion === 'documento') {
        // El chofer sube la licencia o el certificado de antecedentes nuevo;
        // queda para que la empresa lo revise y actualice el vencimiento.
        const tipo = String(body.tipo || '');
        if (!DOCS_CHOFER[tipo]) return json({ ok: false, error: 'Documento inválido' }, 400);
        const vence = /^\d{4}-\d{2}-\d{2}$/.test(String(body.vence || '')) ? String(body.vence) : '';
        const m = String(body.imagen || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
        if (!m) return json({ ok: false, error: 'Foto inválida' }, 400);
        const contentType = m[1];
        const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
        if (bytes.byteLength > MAX_FOTO_BYTES) return json({ ok: false, error: 'La foto es muy pesada' }, 400);
        const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
        const path = new Date().getFullYear() + '/doc-' + tipo + '-' + crypto.randomUUID() + '.' + ext;
        const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false });
        if (up.error) return json({ ok: false, error: 'No se pudo subir: ' + up.error.message }, 500);
        const fecha = hoyIso();
        const archivo = { id: path, name: DOCS_CHOFER[tipo].archivo + '-' + fecha + '.' + ext, cat: tipo, type: contentType, size: bytes.byteLength, fecha, subidoPorChofer: true };
        const doc = { id: path, tipo, fecha, venceInformado: vence, type: contentType };
        const err = await guardarChofer(sb, driverId, (x: any) => ({ files: (x.files || []).concat([archivo]), docsPortal: (x.docsPortal || []).concat([doc]) }));
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, DOCS_CHOFER[tipo].label + ' nueva de ' + (d.nombre || 'un chofer'), (vence ? 'Vence el ' + vence.split('-').reverse().join('/') + '. ' : '') + 'Revisala en la ficha del chofer.');
      } else if (accion === 'firmar_contrato') {
        // Firma remota del contrato: valida que el auto sea del chofer y que el
        // pedido de firma siga pendiente; guarda la firma, quién, cuándo y la IP.
        const carId = String(body.carId || '');
        const firmaId = String(body.firmaId || '');
        const nombre = String(body.nombre || '').trim().slice(0, 120);
        const dni = String(body.dni || '').replace(/\D/g, '').slice(0, 12);
        const m = String(body.firma || '').match(/^data:image\/png;base64,(.+)$/);
        if (!carId || !firmaId || !m || nombre.length < 3 || !body.acepto) return json({ ok: false, error: 'Faltan datos para firmar' }, 400);
        const { data: carRow } = await sb.from('cars').select('id,data').eq('id', carId).maybeSingle();
        // Por qué no se puede firmar, o null. Se mira al empezar y otra vez al guardar, sobre lo último que haya.
        const impedimento = (x: any): { error: string; status: number } | null => {
          if (!x || x.choferId !== driverId) return { error: 'Auto no asignado a este chofer', status: 403 };
          const f = x.firmaRemota;
          if (!f || f.id !== firmaId || f.choferId !== driverId) return { error: 'Este contrato ya no está para firmar', status: 409 };
          return f.estado !== 'pendiente' ? { error: 'Este contrato ya fue firmado', status: 409 } : null;
        };
        let no = impedimento(carRow && carRow.data);
        if (no) return json({ ok: false, error: no.error }, no.status);
        const bytes = Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
        if (bytes.byteLength > 600 * 1024) return json({ ok: false, error: 'La firma es muy pesada' }, 400);
        const path = new Date().getFullYear() + '/firma-' + crypto.randomUUID() + '.png';
        const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/png', upsert: false });
        if (up.error) return json({ ok: false, error: 'No se pudo guardar la firma: ' + up.error.message }, 500);
        const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 60);
        const firma = { estado: 'firmado', firmadoEn: new Date().toISOString(), firmaPath: path, nombreFirmante: nombre, dniFirmante: dni, ip, userAgent: (req.headers.get('user-agent') || '').slice(0, 200) };
        const err = await guardarAuto(sb, d, carRow, (x: any) => { no = impedimento(x); return no ? null : { firmaRemota: Object.assign({}, x.firmaRemota, firma) }; });
        if (no) return json({ ok: false, error: no.error }, no.status);
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        await avisarPush(sb, 'Contrato firmado por ' + (d.nombre || 'un chofer'), (carRow.data.patente ? 'Auto ' + carRow.data.patente + '. ' : '') + 'Descargalo desde la solapa Contrato del auto.');
      } else if (accion === 'firmar_acta') {
        // Igual que el contrato: se valida al empezar y otra vez al guardar, sobre lo último que haya. No hace falta que
        // el auto siga siendo suyo (en una devolución ya no lo es): tiene que ser el chofer del acta.
        const carId = String(body.carId || ''), actaId = String(body.actaId || '');
        const nombre = txt(body.nombre, 120), dni = String(body.dni || '').replace(/\D/g, '').slice(0, 12);
        const m = String(body.firma || '').match(/^data:image\/png;base64,(.+)$/);
        if (!carId || !actaId || !m || nombre.length < 3 || dni.length < 6 || !body.acepto) return json({ ok: false, error: 'Faltan datos para firmar' }, 400);
        const { data: carRow } = await sb.from('cars').select('id,data').eq('id', carId).maybeSingle();
        let no: { error: string; status: number } | null = impedimentoFirmaActa(carRow && carRow.data, actaId, driverId);
        if (no) return json({ ok: false, error: no.error }, no.status);
        const bytes = Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
        if (bytes.byteLength > 600 * 1024) return json({ ok: false, error: 'La firma es muy pesada' }, 400);
        const path = new Date().getFullYear() + '/firma-acta-' + crypto.randomUUID() + '.png';
        const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/png', upsert: false });
        if (up.error) return json({ ok: false, error: 'No se pudo guardar la firma: ' + up.error.message }, 500);
        const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 60);
        const firma = { firmadoEn: new Date().toISOString(), firmaPath: path, nombreFirmante: nombre, dniFirmante: dni, ip, userAgent: (req.headers.get('user-agent') || '').slice(0, 200) };
        const err = await guardarAuto(sb, d, carRow, (x: any) => { no = impedimentoFirmaActa(x, actaId, driverId); return no ? null : { firmasActas: Object.assign({}, x.firmasActas, { [actaId]: firma }) }; });
        if (no) return json({ ok: false, error: no.error }, no.status);
        if (err) return json({ ok: false, error: 'No se pudo guardar: ' + err }, 500);
        const acta = carRow.data.actas.find((a: any) => a.id === actaId);
        await avisarPush(sb, 'Acta de ' + nombreTipoActa(acta.tipo) + ' firmada por ' + (d.nombre || 'un chofer'), (carRow.data.patente ? 'Auto ' + carRow.data.patente + '. ' : '') + 'Generá el PDF desde la ficha del auto, en Actas de entrega y devolución.');
      } else {
        return json({ ok: false, error: 'Acción inválida' }, 400);
      }
      return json({ ok: true });
    } catch (e) {
      return json({ ok: false, error: String(e) }, 500);
    }
  }

  try {
    const url = new URL(req.url);
    const driverId = url.searchParams.get('id') || '';
    const token = url.searchParams.get('t') || '';
    if (!driverId || !token) return json({ ok: false, error: 'Faltan parámetros' }, 400);

    const { data: driverRow } = await sb.from('drivers').select('id,data').eq('id', driverId).maybeSingle();
    if (!driverRow || !driverRow.data || driverRow.data.portalToken !== token) {
      return json({ ok: false, error: 'Link inválido' }, 403);
    }
    const d = Object.assign({ id: driverRow.id }, driverRow.data);
    if (d.portalDesactivado) return json({ ok: false, error: 'El acceso al portal está desactivado temporalmente' }, 403);
    const cerrado = await motivoLinkCerrado(sb, d);
    if (cerrado) return json({ ok: false, error: cerrado, cerrado: true }, 403);
    p.quien = d.nombre || '';
    // Anota la visita (como mucho una vez cada 10 minutos) para que la empresa sepa si vio el link.
    if (!d.portalVisto || Date.now() - Date.parse(d.portalVisto) > 10 * 60 * 1000) {
      await guardarChofer(sb, driverId, (x: any) => ({ portalVisto: new Date().toISOString(), portalVisitas: (+x.portalVisitas || 0) + 1 })).catch(() => '');
    }

    // Si falla algo que entra en la cuenta se corta acá: mejor un error que mostrarle al chofer una deuda equivocada.
    const [carsRaw, paymentsRaw, multasRaw, { data: settingsRow }, depositosRaw, gastosRaw, mantRaw] = await Promise.all([
      leerTabla(sb, 'cars'),
      leerTabla(sb, 'payments'),
      leerTabla(sb, 'multas', { opcional: true }),
      sb.from('app_settings').select('data').eq('id', 'main').maybeSingle(),
      leerTabla(sb, 'depositos', { opcional: true }),
      leerTabla(sb, 'gastos', { opcional: true }),
      // Los arreglos no entran en la cuenta: si falla, el portal se ve igual, sin ellos.
      leerTabla(sb, 'mantenimientos').catch((e: any) => { console.log(String(e)); return [] as any[]; }),
    ]);
    // Todos los autos que maneja (también el que está en el taller), para el estado del taller y el plan de service.
    const misAutos = (carsRaw || []).map((r: any) => Object.assign({ id: r.id }, r.data)).filter((c: any) => c.choferId === driverId && !c.vendido);
    const cars = (carsRaw || []).map((r: any) => Object.assign({ id: r.id }, r.data))
      .filter((c: any) => c.choferId === driverId && !c.vendido && (c.tipo === 'alquiler' || c.tipo === 'financiado'));
    // Todos los cobros, solo para calcular la deuda de su contrato igual que la app (por ejemplo, después de un
    // traspaso cuentan los del chofer anterior). Al chofer se le muestran nada más que los suyos (payments).
    const todosLosPagos = (paymentsRaw || []).map((r: any) => Object.assign({ id: r.id }, r.data));
    const payments = todosLosPagos.filter((p: any) => p.choferId === driverId);
    const depositos = (depositosRaw || []).map((r: any) => Object.assign({ id: r.id }, r.data)).filter((x: any) => x.driverId === driverId);
    const saldoDeposito = saldoDeDeposito(depositos);
    const saldoSemanaAdelantadaTotal = depositos.filter((x: any) => x.tipo === 'semana_adelantada').reduce((a: number, x: any) => a + (+x.monto || 0), 0);
    const multas = (multasRaw || []).map((r: any) => Object.assign({ id: r.id }, r.data))
      // Las que ya se sumaron a la deuda del alquiler (descontada) o se cobraron del depósito no se cuentan de nuevo.
      .filter((m: any) => m.choferId === driverId && (m.estado === 'pendiente' || m.estado === 'vencida') && !m.descontada && !m.descontadaDeposito)
      .sort((a: any, b: any) => String(a.fecha).localeCompare(String(b.fecha)))
      .map((m: any) => ({ fecha: m.fecha, monto: +m.monto || 0, estado: m.estado, numeroActa: m.numeroActa || '', fechaLimitePago: m.fechaLimitePago || '', desde: m.asignadaPorFecha || m.fechaLimitePago || m.fecha || '' }));
    const cfg = (settingsRow && settingsRow.data) || {};
    // Seguro que paga la empresa y le cobra al chofer: cargos a su nombre menos lo que pagó.
    // Con las mismas reglas que la app: si hay recibo, se cobra el recibo y no el estimado.
    const segurosDelChofer = cargosDeSeguro(analizarGastos((gastosRaw || []).map((r: any) => Object.assign({ id: r.id }, r.data))).porCargo, driverId);
    const seguroCargado = segurosDelChofer.reduce((a: number, g: any) => a + (+g.costo || 0), 0);
    const seguroPagado = payments.filter((p: any) => p.tipo === 'seguro').reduce((a: number, p: any) => a + (+p.monto || 0), 0);

    // Medianoche (UTC) del día de hoy en Argentina, igual que las fechas AAAA-MM-DD que se comparan con diasEntre.
    const hoy = new Date(hoyIso() + 'T00:00:00');
    let adelantoRestante = saldoSemanaAdelantadaTotal;

    const autos = cars.map((c: any) => {
      const moneda = c.tipo === 'financiado' ? 'USD' : 'ARS';
      let debt = 0, proximo: string | null = null, cuotaActual = 0, saldo: number | null = null, adelantoAplicado = 0, totalFin = 0, pagadoFin = 0, finFin = '';
      const seguimientoPagos = c.tipo !== 'financiado' || Boolean(c.registrarPagosEnApp);
      if (c.inicio && c.monto) {
        const dias = diasEntre(c.inicio, hoy);
        if (dias >= 0) {
          let weeks = Math.floor(dias / 7) + 1;
          cuotaActual = weeks;
          if (c.tipo === 'financiado' && c.cuotas) weeks = Math.min(weeks, +c.cuotas);
          // Corte de deuda ("poner en cero" en la app): lo esperado hasta esa fecha no se cuenta y desde ahí
          // solo cuentan los cobros y ajustes posteriores. Mismas cuentas que calc() de la app.
          const corte = c.corteDeuda && c.corteDeuda.inicio === c.inicio && c.corteDeuda.fecha ? c.corteDeuda : null;
          const desdeTrack = seguimientoPagos && c.tipo === 'financiado' && c.registrarPagosDesde && c.registrarPagosDesde > c.inicio ? String(c.registrarPagosDesde) : '';
          const usarDesdeTrack = Boolean(desdeTrack && (!corte || desdeTrack > String(corte.fecha)));
          const desdeCorte = usarDesdeTrack ? desdeTrack : (corte ? String(corte.fecha) : c.inicio);
          const pagosAuto = pagosDelContrato(c, todosLosPagos);
          const paidTodo = pagosAuto.reduce((a: number, p: any) => a + (+p.monto || 0), 0);
          const paid = (corte || usarDesdeTrack) ? pagosAuto.filter((p: any) => p.fecha >= desdeCorte).reduce((a: number, p: any) => a + (+p.monto || 0), 0) : paidTodo;
          const ajustes = (c.ajustesDeuda || []).filter((x: any) => !(corte || usarDesdeTrack) || String(x.fecha || '') >= desdeCorte).reduce((a: number, x: any) => a + (+x.monto || 0), 0);
          const mensual = esMensual(c);
          const meses = mensual ? mesesVencidos(c.inicio, hoy) : 0;
          const inicial = Math.max(0, +c.deudaInicial || 0);
          // Alquiler: se paga los miércoles la semana que pasó (misma regla que la app).
          const alq = c.tipo === 'alquiler' && !mensual;
          if (alq) weeks = vencimientosAlquiler(c, hoyIso()).length;
          let dueTotal = (mensual ? Math.min(meses * montoMensual(c), totalPlan(c)) : alq ? esperadoAlquiler(c, hoyIso()) : weeks * c.monto) + cargosVencidos(c, hoy) + inicial;
          if (usarDesdeTrack) {
            let n = 0;
            if (mensual) {
              for (let i = 1; i <= cuotasMensuales(c); i++) { const fi = isoLocal(fechaMes(c.inicio, i)); if (fi > isoLocal(hoy)) break; if (fi >= desdeTrack) n++; }
              dueTotal = Math.min(n * montoMensual(c), totalPlan(c));
            } else {
              const totalC = +c.cuotas || 0;
              for (let i = 1; i <= (totalC || 600); i++) {
                if (totalC && i > totalC) break;
                const f = new Date(c.inicio + 'T00:00:00'); f.setDate(f.getDate() + (i - 1) * 7);
                const fi = isoLocal(f); if (fi > isoLocal(hoy)) break; if (fi >= desdeTrack) n++;
              }
              dueTotal = n * c.monto;
            }
          }
          const esperadoCorte = corte ? (alq ? esperadoAlquiler(c, String(corte.fecha)) + inicial : +corte.esperado || 0) : 0;
          const due = (!usarDesdeTrack && corte) ? Math.max(0, dueTotal - esperadoCorte) : dueTotal;
          const debtSinAdelanto = Math.max(0, due - paid - ajustes);
          // En el alquiler la semana adelantada es una garantía: no se descuenta de cada semana.
          adelantoAplicado = alq ? 0 : Math.min(adelantoRestante, debtSinAdelanto);
          adelantoRestante -= adelantoAplicado;
          debt = Math.max(0, debtSinAdelanto - adelantoAplicado);
          const prox = new Date(c.inicio + 'T00:00:00'); prox.setDate(prox.getDate() + weeks * 7);
          proximo = mensual ? isoLocal(fechaMes(c.inicio, meses + 1)) : alq ? proximoCobro(hoyIso()) : prox.toISOString().slice(0, 10);
          if (mensual) cuotaActual = meses;
          if (c.tipo === 'financiado') {
            const total = totalPlan(c) + totalCargos(c) + inicial;
            saldo = Math.max(0, total - paidTodo);
            totalFin = total; pagadoFin = Math.min(total, paidTodo + (c.ajustesDeuda || []).reduce((a: number, x: any) => a + (+x.monto || 0), 0));
            if (c.cuotas && mensual) { cuotaActual = Math.min(cuotaActual, cuotasMensuales(c)); finFin = isoLocal(fechaMes(c.inicio, cuotasMensuales(c))); }
            else if (c.cuotas) { cuotaActual = Math.min(cuotaActual, +c.cuotas); const f = new Date(c.inicio + 'T00:00:00'); f.setDate(f.getDate() + (+c.cuotas - 1) * 7); finFin = f.toISOString().slice(0, 10); }
          }
          if (!seguimientoPagos) { debt = 0; adelantoAplicado = 0; saldo = null; pagadoFin = 0; }
        } else if (c.tipo === 'financiado') {
          const inicial = Math.max(0, +c.deudaInicial || 0);
          totalFin = totalPlan(c) + totalCargos(c) + inicial;
          if (c.cuotas && esMensual(c)) finFin = isoLocal(fechaMes(c.inicio, cuotasMensuales(c)));
          else if (c.cuotas) { const f = new Date(c.inicio + 'T00:00:00'); f.setDate(f.getDate() + (+c.cuotas - 1) * 7); finFin = f.toISOString().slice(0, 10); }
        }
      }
      return { id: c.id, patente: c.patente || '', marca: c.marca || '', modelo: c.modelo || '', vtv: c.vtv || '', seguro: c.seguro || '', aseguradora: c.aseguradora || '', polizaNumero: c.polizaNumero || '', tipo: c.tipo, monto: esMensual(c) ? montoMensual(c) : +c.monto || 0, frecuencia: esMensual(c) ? 'mensual' : 'semanal', moneda, debt, proximo, cuotas: esMensual(c) ? cuotasMensuales(c) : +c.cuotas || 0, cuotaActual, saldo, adelantoAplicado, total: totalFin, pagado: pagadoFin, fin: finFin, seguimientoPagos };
    });
    const contratosPendientes = cars.filter((c: any) => c.firmaRemota && c.firmaRemota.estado === 'pendiente' && c.firmaRemota.choferId === driverId)
      .map((c: any) => ({ carId: c.id, id: c.firmaRemota.id, patente: c.patente || '', titulo: c.firmaRemota.titulo || 'Contrato', parrafos: c.firmaRemota.parrafos || [] }));
    const docsPorAuto = await Promise.all(cars.map((c: any) => docsSeguroDe(sb, c).catch(() => [])));
    autos.forEach((a: any, i: number) => { a.docsSeguro = docsPorAuto[i]; });

    // Si algo falla acá, el portal se ve igual, sin las actas.
    const misActas = await actasPara(sb, (carsRaw || []).map((r: any) => Object.assign({ id: r.id }, r.data)), driverId)
      .catch((e: any) => { console.log('No se pudieron armar las actas:', String(e)); return { actasPendientes: [], actas: [] }; });

    // Lo que lleva el recibo de cada cobro, para que el portal arme el mismo PDF que la app. `partes`: las de un cobro
    // repartido. El número es el que ya está guardado (en este cobro o en otra parte del mismo): acá no se asigna ninguno.
    const parteRecibo = (p: any) => ({ tipo: p.tipo, monto: +p.monto || 0, saldoContrato: Boolean(p.imputadoACargo) && (p.imputadoACargo.tipoAntes || 'alquiler') === 'alquiler', multas: (p.multaIds || []).length });
    const datosRecibo = (p: any) => {
      const grupo = p.grupoCobro ? payments.filter((x: any) => x.grupoCobro === p.grupoCobro) : [p];
      const auto = (carsRaw || []).find((r: any) => r.id === p.carId);
      return {
        id: p.id, grupoCobro: p.grupoCobro || '', reciboNumero: p.reciboNumero || grupo.map((x: any) => x.reciboNumero).filter(Boolean).sort()[0] || '',
        patenteRecibo: (auto && auto.data && auto.data.patente) || '', saldoContrato: parteRecibo(p).saldoContrato, parcial: Boolean(p.parcial), nota: p.nota || '',
        pesos: +p.pesos || 0, cotizacion: +p.cotizacion || 0, partes: grupo.length > 1 ? grupo.map(parteRecibo) : [],
      };
    };
    const pagos = payments.filter((p: any) => p.fecha).sort((a: any, b: any) => b.fecha.localeCompare(a.fecha)).slice(0, 100)
      .map((p: any) => {
        const c = cars.find((x: any) => x.id === p.carId);
        return { fecha: p.fecha, monto: +p.monto || 0, tipo: p.tipo, metodoLabel: METODOS[p.metodo] || '', patente: c ? c.patente : '', ...datosRecibo(p) };
      });

    // Cuenta corriente resumida y plan de pagos (mismas cuentas que la app).
    const seguroPend = Math.max(0, seguroCargado - seguroPagado);
    const multasTotal = multas.reduce((a: number, m: any) => a + m.monto, 0);
    const adelantos = (d.adelantos || []).reduce((a: number, x: any) => a + (+x.monto || 0), 0);
    // Otras deudas cargadas a mano (daños, franquicia…) menos lo cobrado como "Otras deudas" (tipo cargo). Un cobro
    // imputado al saldo de un contrato cerrado cuenta solo por lo imputado, no por el excedente.
    const otras = pendienteOtras(d.cargosOtros, payments, hoyIso());
    const otrasAtraso = atrasoOtras(d.cargosOtros, payments, hoyIso());
    const alquilerARS = autos.filter((a: any) => a.moneda === 'ARS').reduce((s: number, a: any) => s + a.debt, 0);
    const deudaARS = Math.max(0, alquilerARS + seguroPend + multasTotal + adelantos + otras);
    // Atraso (semanas enteras) de lo más viejo sin pagar de cada tipo, con las mismas reglas que la app:
    // multas desde que se asignaron (o su vencimiento), adelantos y otras desde la fecha para devolver
    // (lo pagado cubre primero lo más viejo), seguro desde el cargo más viejo sin pagar.
    const semanas = (f: string) => (f ? Math.floor(Math.max(0, diasEntre(f, hoy)) / 7) : 0);
    const desdeImpago = (items: any[], pagado: number) => { let r = pagado; for (const x of items.slice().sort((a: any, b: any) => String(a.desde).localeCompare(String(b.desde)))) { r -= x.monto; if (r < -0.5) return x.desde; } return ''; };
    const atraso = {
      alquiler: Math.max(0, ...autos.filter((a: any) => a.moneda === 'ARS' && a.debt > 0 && a.monto).map((a: any) => a.debt / a.monto)),
      multas: multasTotal > 0 ? semanas(multas.map((m: any) => m.desde).filter(Boolean).sort()[0] || '') : 0,
      adelantos: adelantos > 0 ? semanas(desdeImpago((d.adelantos || []).filter((x: any) => +x.monto > 0).map((x: any) => ({ desde: x.vence || x.fecha, monto: +x.monto })), -(d.adelantos || []).filter((x: any) => +x.monto < 0).reduce((a: number, x: any) => a + (+x.monto || 0), 0))) : 0,
      seguro: seguroPend > 0 ? semanas(desdeImpago(segurosDelChofer.map((g: any) => ({ desde: g.fecha, monto: +g.costo || 0 })), seguroPagado)) : 0,
      otras: otras > 0 ? semanas(desdeImpago(otrasAtraso.items, otrasAtraso.pagado)) : 0,
    };
    const deudaUSD = autos.filter((a: any) => a.moneda === 'USD').reduce((s: number, a: any) => s + a.debt, 0);
    let plan: any = null;
    if (d.planPagos && d.planPagos.activo) {
      const p = d.planPagos;
      const dd = diasEntre(p.inicio, hoy);
      const semanas = dd < 0 ? 0 : Math.min(+p.cuotas || 0, Math.floor(dd / 7) + 1);
      const deudaHoy = p.moneda === 'USD' ? deudaUSD : deudaARS;
      const deberiaQuedar = Math.max(0, (+p.deudaInicial || 0) - semanas * (+p.montoCuota || 0));
      plan = { moneda: p.moneda, cuotas: +p.cuotas || 0, montoCuota: +p.montoCuota || 0, inicio: p.inicio, deudaInicial: +p.deudaInicial || 0, semanas, deudaHoy, deberiaQuedar, alDia: deudaHoy <= deberiaQuedar + 0.5, cumplido: deudaHoy <= 0.5 };
    }

    // Taller: órdenes abiertas de sus autos y arreglos recientes para que diga si quedaron bien.
    const hace30 = new Date(hoy); hace30.setDate(hace30.getDate() - 30);
    const d30 = hace30.toISOString().slice(0, 10);
    const taller: any[] = [], arreglos: any[] = [];
    misAutos.forEach((c: any) => {
      const abiertas = (c.ordenes || []).filter((o: any) => !['cerrada', 'cancelada'].includes(o.estado));
      abiertas.forEach((o: any) => taller.push({ patente: c.patente || '', numero: o.numero || '', titulo: o.titulo || '', estado: o.estado, estadoTexto: ESTADOS_OT[o.estado] || o.estado, fecha: o.fecha || '', tareasHechas: (o.tareas || []).filter((t: any) => t.hecho).length, tareasTotal: (o.tareas || []).length }));
      if (c.tipo === 'taller' && !abiertas.length) taller.push({ patente: c.patente || '', numero: '', titulo: 'El auto está en el taller', estado: 'en_reparacion', estadoTexto: 'En el taller', fecha: '', tareasHechas: 0, tareasTotal: 0 });
      (c.ordenes || []).filter((o: any) => o.estado === 'cerrada' && (o.fechaCierre || '') >= d30 && !o.opinionChofer)
        .forEach((o: any) => arreglos.push({ tipo: 'ot', id: o.id, carId: c.id, patente: c.patente || '', titulo: o.titulo || 'Arreglo', fecha: o.fechaCierre }));
    });
    const misIds = new Set(misAutos.map((c: any) => c.id));
    (mantRaw || []).map((r: any) => Object.assign({ id: r.id }, r.data)).filter((m: any) => misIds.has(m.carId) && m.tipo === 'correctivo' && !m.otId && (m.fecha || '') >= d30 && !m.opinionChofer)
      .forEach((m: any) => { const c = misAutos.find((x: any) => x.id === m.carId); arreglos.push({ tipo: 'mant', id: m.id, carId: m.carId, patente: c ? c.patente : '', titulo: m.label || m.item || 'Arreglo', fecha: m.fecha }); });
    const extra = misAutos.map((c: any) => ({
      id: c.id, patente: c.patente || '', km: +c.km || 0, planService: planService(c),
      turnos: (c.turnosService || []).slice(-3).reverse().map((t: any) => ({ fecha: t.fechaConfirmada || t.fecha || '', hora: t.horaConfirmada || t.hora || '', motivo: t.motivo || '', estado: t.estado, nota: t.nota || '', pedidoEl: t.pedidoEl })),
    }));

    return json({
      ok: true, nombre: d.nombre || '', autos, pagos, multas, taller, arreglos, misAutos: extra,
      racha: cars.filter((c: any) => c.inicio && +c.monto > 0).length ? Math.min(...cars.filter((c: any) => c.inicio && +c.monto > 0).map((c: any) => rachaAuto(c, todosLosPagos, hoy))) : 0,
      gastosChofer: (d.gastosChofer || []).slice(-5).reverse().map((g: any) => ({ fecha: g.fecha, concepto: g.concepto, monto: g.monto, estado: g.estado, nota: g.nota || '' })),
      avisoAtraso: (() => { const a = (d.avisosAtraso || []).slice(-1)[0]; return a ? { fecha: a.fecha, pagaEl: a.pagaEl, estado: a.estado } : null; })(),
      devolucion: d.devolucion ? { fechaDevolucion: d.devolucion.fechaDevolucion, estado: d.devolucion.estado } : null,
      reclamos: (d.reclamos || []).slice(-5).reverse().map((x: any) => ({ fecha: x.fecha, detalle: x.detalle, estado: x.estado, resolucion: x.resolucion || '' })),
      cambiosPendientes: d.cambiosPendientes || null,
      cuenta: { deudaARS, deudaUSD, adelantos, desglose: { alquiler: alquilerARS, multas: multasTotal, adelantos: Math.max(0, adelantos), seguro: seguroPend, otras }, atraso }, plan, contratosPendientes, ...misActas,
      documentos: Object.entries(DOCS_CHOFER).map(([tipo, x]) => {
        const vence = d[x.campo] || '';
        const enRevision = (d.docsPortal || []).some((p: any) => p.tipo === tipo && !p.revisado && !p.rechazado);
        return { tipo, label: x.label, vence, dias: vence ? -diasEntre(vence, hoy) : null, enRevision };
      }),
      deposito: saldoDeposito, depositoObjetivo: +d.depositoObjetivo || 0,
      semanaAdelantada: Math.max(0, adelantoRestante),
      seguroPendiente: Math.max(0, seguroCargado - seguroPagado), seguroACargo: seguroCargado > 0,
      dolar: { tipo: cfg.tipoDolar || 'blue', precio: cfg.dolarPrecio === 'compra' ? 'compra' : 'venta', manual: +cfg.dolarManual || 0 },
      pago: { alias: cfg.pagoAlias || '', cbu: cfg.pagoCbu || '', titular: cfg.pagoTitular || '', cuit: cfg.pagoCuit || '', banco: cfg.pagoBanco || '', nota: cfg.pagoNota || '' },
      companyName: cfg.companyName || '', companyLogo: cfg.companyLogo || '', companyPhone: cfg.companyPhone || '', companyDireccion: (cfg.sitioEmpresa && cfg.sitioEmpresa.direccion) || '',
      telefonoEmergencia: cfg.telefonoEmergencia || '', protocoloEmergencia: cfg.protocoloEmergencia || '', anuncios: cfg.anuncios || [],
      guias: (Array.isArray(cfg.guiasChofer) ? cfg.guiasChofer : []).slice(0, 20).map((g: any) => ({ titulo: txt(g.titulo, 120), texto: txt(g.texto, 4000) })),
      version: VERSION,
      soporte: { tel: txt(cfg.soporteTel || cfg.companyPhone, 40), horario: txt(cfg.soporteHorario, 160) },
      color: /^#[0-9a-fA-F]{6}$/.test(String(cfg.colorPortal || '')) ? cfg.colorPortal : '',
      terminos: cfg.terminosPortal && cfg.terminosPortal.texto ? { texto: txt(cfg.terminosPortal.texto, 20000), version: txt(cfg.terminosPortal.version, 40) } : null,
      terminosAceptados: (d.terminosAceptados && d.terminosAceptados.version) || '',
    });
  } catch (e) {
    return json({ ok: false, error: String(e) }, 500);
  }
}
