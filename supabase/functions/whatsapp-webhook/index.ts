// LD Rental — bot de WhatsApp de la flota.
// Meta llama a esta función (webhook) cada vez que llega un mensaje a la
// línea del bot. Solo responde a los números autorizados en el secret
// WHATSAPP_OWNER_NUMBERS; cualquier otro número se ignora, para no exponer
// datos del negocio.
//
// Secrets (Edge Functions → Secrets):
//   WHATSAPP_TOKEN            token permanente del usuario del sistema de Meta
//   WHATSAPP_PHONE_NUMBER_ID  identificador del número del bot
//   WHATSAPP_OWNER_NUMBERS    números autorizados, separados por coma. Cada uno
//                             puede llevar rol y nombre: 5491122334455:empleado:Pedro
//                             Roles: admin (todo, es el valor por defecto),
//                             empleado (consulta y carga, pero no cobros, contratos
//                             ni rentabilidad, ni deshacer cargas) y consulta (solo consultas, sin
//                             rentabilidad).
//   WHATSAPP_APP_SECRET       recomendado: App Secret de la app de Meta (Meta → la
//                             app → Configuración → Básica). Con él solo se aceptan
//                             mensajes firmados por Meta; sin él el bot funciona
//                             igual, pero avisa en el log que no valida la firma.
//   WHATSAPP_VERIFY_TOKEN     clave que inventás vos y repetís en Meta al configurar
//                             el webhook. Solo se usa en ese momento: sin ella Meta
//                             no puede verificar la dirección, pero los mensajes
//                             siguen llegando.
//   ANTHROPIC_API_KEY         opcional: activa la interpretación de mensajes
//                             escritos en lenguaje libre y la lectura de tickets
//                             y comprobantes de pago.
//   IA_MODEL                  opcional: modelo de Claude a usar (claude-opus-5).
//   OPENAI_API_KEY            opcional: activa las notas de voz (se transcriben con
//                             OpenAI y siguen como un mensaje escrito). Sin esta
//                             clave el bot avisa que no están habilitadas.
//   TRANSCRIBE_MODEL          opcional: modelo de transcripción de OpenAI
//                             (gpt-4o-mini-transcribe).
//   WHATSAPP_TEMPLATE_RECORDATORIO  opcional: nombre de una plantilla aprobada por
//                             Meta para el botón "Recordatorio" de "atrasados". El
//                             cuerpo tiene que llevar tres variables: {{1}} nombre,
//                             {{2}} monto y {{3}} auto. Sin este secret el bot no le
//                             escribe al chofer: te da un link wa.me con el texto
//                             listo para mandarlo vos.
//   WHATSAPP_TEMPLATE_LANG    opcional: idioma de las plantillas (es_AR), el mismo
//                             que usa whatsapp-resumen.
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya vienen cargadas por Supabase.
// Se despliega con la verificación de JWT desactivada (Meta no manda token de
// Supabase).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk';
import webpush from 'npm:web-push@3.6.7';
import { METODO_DEPOSITO, NOMBRE_METODO_DEPOSITO, aFavorDeposito, desgloseDeposito, esCobroConDeposito, saldoDeDeposito, textoSaldoDeposito } from '../_shared/depositos.js';
import { vencimientosAlquiler, proximoCobro } from '../_shared/tarifas.js';
import { pagosDelContrato, pendienteOtras } from '../_shared/cobros-contrato.js';
import { abrirContratoAlquiler, armarSaldo, cerrarContrato, contratoVigente, deudaAlquiler, errorInicioNuevo, esAlquilerVigente, esMultaConDeuda, otrasSinEsteCierre, refTramoAbierto, sigueAbierto } from '../_shared/cierre-contrato.js';
import { DEL_ACTUAL, camposCobroCerrado, codigoTramo, contratosCerradosDe, contratosDelPago, destinoDelPago, planImputacion, tramoDeCodigo, tramosCerrados } from '../_shared/imputacion-cierre.js';
import { desdeReal } from '../_shared/tramos.js';
import { IMAGENES, MAX_BYTES, REGLAS, aBase64, adjuntoIA } from '../_shared/leer-factura.js';
import { ARCHIVO, limpiarArchivo } from '../_shared/leer-comprobante.js';
import { accionCobro, armarCobro, buscarCobroDuplicado, cobroDeAccion, cobrosCargados, elegirChofer, esElPagador, montoExplicito, paginaDeFilas, palabrasDeNombre } from '../_shared/cobro-foto.js';
import { accionGasto, armarGasto, armarIdAccion, buscarDuplicado, descripcionDeTexto, diceGasto, elegirAuto, gastoDeAccion, idDeGasto, leerPeriodo, montoDeTexto, paginaDeAutos, patenteEscrita } from '../_shared/gasto-foto.js';
import { analizarGastos, camposPeriodo, cargosDeSeguro, choferDelSeguro, esCategoriaFija, esEstimado, esSeguroRecuperable, gastosVigentes, mesesDelGasto, textoMeses } from '../_shared/gastos-vigentes.js';
import { gastoFueraDeLoNormal, textoGastoRaro } from '../_shared/gasto-raro.js';
import { MINUTOS_SESION, NOMBRE_TIPO, diceListo, esOtroComando, estadoSesion, fotosDeSesion, fotosDeTipo, hablaDeEntrega, idSesion, nombreFoto, pideSesion, pideVerFotos, rutaFoto } from '../_shared/fotos-entrega.js';
import { desdeImpago, mensajePlantilla, textoRecordatorio } from '../_shared/recordatorio.js';
import { leerTabla } from '../_shared/leer-tabla.js';
import { armarFallo } from '../_shared/fallos-bot.js';
import { avisarError, enSegundoPlano } from '../_shared/aviso-errores.js';
import { anotarEnServidor, conLimite, leerAntes } from '../_shared/historial-cambios.js';
import { HORAS_DESHACER, diceNo, diceSi, estadoParte, idCargas, marcarDeshecha, parteDeCambio, pideDeshacer, preguntaVigente, revertir, sumarCarga, ultimaCarga } from '../_shared/deshacer-carga.js';
import { DIAS_PAPELERA, sumarAPapelera } from '../_shared/papelera.js';
import { mesCerradoDe } from '../_shared/mes-cerrado.js';
import { textoKuotta, totalesKuotta } from '../_shared/kuotta.js';
import { INCOMPLETO, NOMBRE_CATEGORIA, compararNetos, enPeriodo, filaTablero, peorNetoPrimero, prepararRentabilidad, sumarNetos, textoPago } from '../_shared/rentabilidad.js';
import { cotizador, esEnDolares, leerSerie, nombreCotizacion, sumarPorMoneda, textoMonedas, urlSerieDolar } from '../_shared/dolar.js';
import { normalizarTelAR } from '../_shared/telefono.js';
import { AUDIOS, MODELO_VOZ, URL_TRANSCRIPCION, limpiarTranscripcion, pedidoTranscripcion } from '../_shared/voz.js';

function env(k: string): string { return Deno.env.get(k) || ''; }

const VERIFY_TOKEN = env('WHATSAPP_VERIFY_TOKEN').trim();
const APP_SECRET = env('WHATSAPP_APP_SECRET').trim();
const WA_TOKEN = env('WHATSAPP_TOKEN');
const WA_PHONE_ID = env('WHATSAPP_PHONE_NUMBER_ID');
const GRAPH = 'https://graph.facebook.com/v20.0/';
const BUCKET = env('DOCUMENTOS_BUCKET') || 'documentos';
const APP_URL = (env('APP_URL') || 'https://app.ldrental.com.ar/').replace(/\/*$/, '/');
const IA_KEY = env('ANTHROPIC_API_KEY');
const IA_MODEL = env('IA_MODEL') || 'claude-opus-5';
const VOZ_KEY = env('OPENAI_API_KEY');
const VOZ_MODEL = env('TRANSCRIBE_MODEL') || MODELO_VOZ;
const PLANTILLA_RECORDATORIO = env('WHATSAPP_TEMPLATE_RECORDATORIO').trim();
const PLANTILLA_IDIOMA = env('WHATSAPP_TEMPLATE_LANG') || 'es_AR';
// Una confirmación (botón "Confirmar") vence a las 48 h de enviada.
const CONFIRMACION_MINUTOS = 48 * 60;
// Umbrales de aviso: los mismos valores por defecto que usa la app.
const AVISO_WARN = 15, AVISO_SOFT = 30;

/* ======================================================================
   Utilidades
   ====================================================================== */

// Argentina: Meta manda "549..." pero a veces solo acepta enviar a "54...".
function normTel(n: any): string {
  let d = String(n || '').replace(/\D/g, '');
  if (d.startsWith('549')) d = '54' + d.slice(3);
  return d;
}
function sinAcentos(s: any): string {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function plano(s: any): string { return sinAcentos(s).replace(/[^a-z0-9]/g, ''); }
function num(n: number): string { return Math.round(n || 0).toLocaleString('es-AR'); }
function pesos(n: number): string { return (n < 0 ? '-$ ' : '$ ') + num(Math.abs(n)); }
function dolares(n: number): string { return (n < 0 ? '-US$ ' : 'US$ ') + num(Math.abs(n)); }
function fecha(iso: string): string { const p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
function fechaCorta(iso: string): string { const p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
function recortar(s: any, n: number): string { const t = String(s || ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
function plural(n: number, uno: string, varios?: string): string { return num(n) + ' ' + (n === 1 ? uno : (varios || uno + 's')); }
function semanas(late: number): string { const n = Math.round(late * 10) / 10; return n.toLocaleString('es-AR') + (n === 1 ? ' semana' : ' semanas'); }
function losDias(iso: string): string { const d = DIAS_SEMANA[diaSemana(iso)]; return 'los ' + (d === 'sábado' || d === 'domingo' ? d + 's' : d); }
function capital(s: string): string { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function uid(): string { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
function ahoraMin(): number { return Math.floor(Date.now() / 60000); }

// Fechas como texto ISO (YYYY-MM-DD), calculadas en hora de Argentina.
function hoyAR(): string { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); }
function msDe(iso: string): number { return Date.parse(iso + 'T00:00:00Z'); }
function isoDe(ms: number): string { return new Date(ms).toISOString().slice(0, 10); }
function dias(desde: string, hasta: string): number { return Math.round((msDe(hasta) - msDe(desde)) / 86400e3); }
function sumarDias(iso: string, n: number): string { return isoDe(msDe(iso) + n * 86400e3); }
function sumarMeses(iso: string, n: number): string { const [y, m, d] = iso.split('-').map(Number); return isoDe(Date.UTC(y, m - 1 + n, d)); }
function diaSemana(iso: string): number { return new Date(msDe(iso)).getUTCDay(); }
function lunesDe(iso: string): string { return sumarDias(iso, -((diaSemana(iso) + 6) % 7)); }
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function textoDias(d: number): string {
  if (d < 0) return 'vencido hace ' + plural(-d, 'día');
  if (d === 0) return 'vence hoy';
  return 'en ' + plural(d, 'día');
}
function variacion(actual: number, anterior: number): string {
  if (!anterior) return actual ? '(sin datos del período anterior)' : '';
  const v = Math.round((actual - anterior) / anterior * 100);
  return v === 0 ? '(igual que el período anterior)' : (v > 0 ? '▲ +' : '▼ ') + v + '% vs. ' + pesos(anterior);
}
function waLink(tel: any, texto?: string): string {
  let d = String(tel || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('0')) d = d.slice(1);
  if (!d.startsWith('54')) d = '549' + d;
  return 'https://wa.me/' + d + (texto ? '?text=' + encodeURIComponent(texto) : '');
}

/* ======================================================================
   Catálogos (espejo de src/constants.js de la app)
   ====================================================================== */

const TIPOS: Record<string, string> = { alquiler: 'Alquilado', financiado: 'Financiado', disponible: 'Disponible', taller: 'En taller' };
// [clave, etiqueta, palabras que la identifican]
const VENC: [string, string, string[]][] = [
  ['vtv', 'VTV', ['vtv']],
  ['seguro', 'Seguro', ['seguro', 'poliza']],
  ['impuesto', 'Impuesto automotor', ['impuesto', 'patente']],
  ['cedula', 'Cédula', ['cedula', 'tarjeta verde']],
  ['gncOblea', 'Oblea GNC', ['oblea', 'gnc']],
  ['gncHidraulica', 'Prueba hidráulica GNC', ['hidraulica']],
  ['habilitacion', 'Habilitación', ['habilitacion']],
];
const METODOS: [string, string, string[]][] = [
  ['efectivo', 'efectivo', ['efectivo', 'cash', 'billete']],
  ['transferencia', 'transferencia', ['transferencia', 'transfirio', 'transf', 'cbu', 'alias']],
  ['mercadopago', 'MercadoPago', ['mercadopago', 'mercado pago', 'mp']],
  ['credito', 'tarjeta', ['tarjeta', 'credito']],
];
const GASTO_CATS: [string, string, string[]][] = [
  ['siniestro', 'Siniestro / choque', ['choque', 'siniestro', 'franquicia']],
  ['multa', 'Multa', ['multa', 'infraccion', 'fotomulta']],
  ['combustible', 'Combustible', ['nafta', 'combustible', 'gasoil', 'diesel', 'carga de gnc', 'cargue']],
  ['seguro', 'Seguro (cuota)', ['seguro', 'poliza']],
  ['patente', 'Patente / impuesto automotor', ['patente', 'impuesto']],
  ['repuestos', 'Repuestos y consumibles', ['repuesto', 'aceite', 'filtro', 'bujia', 'pastilla', 'neumatico', 'cubierta', 'bateria', 'correa', 'liquido', 'lampara', 'escobilla']],
  ['service', 'Service / mantenimiento', ['service', 'mecanico', 'taller', 'arreglo', 'reparacion', 'mano de obra', 'chapa', 'pintura', 'gomeria', 'lavado', 'alineacion', 'balanceo']],
];
const GASTO_LABEL: Record<string, string> = Object.fromEntries(GASTO_CATS.map(x => [x[0], x[1]]).concat([['otro', 'Otro gasto']]));
// Ítems del plan de mantenimiento. El orden importa: primero los más específicos.
const MANT_ITEMS: [string, string, string[]][] = [
  ['liquidoFrenos', 'Líquido de frenos', ['liquido de freno']],
  ['liquidoRefrigerante', 'Líquido refrigerante', ['refrigerante']],
  ['filtroAire', 'Filtro de aire', ['filtro de aire', 'filtro aire']],
  ['filtroHabitaculo', 'Filtro de habitáculo', ['habitaculo']],
  ['aceite', 'Aceite y filtro de aceite', ['aceite']],
  ['frenos', 'Frenos (pastillas y discos)', ['freno', 'pastilla', 'disco']],
  ['bateria', 'Batería', ['bateria']],
  ['correaDistribucion', 'Correa de distribución', ['correa', 'distribucion']],
  ['bujias', 'Bujías', ['bujia']],
  ['alineacion', 'Alineación y balanceo', ['alineacion', 'balanceo']],
  ['neumaticos', 'Neumáticos', ['neumatico', 'cubierta']],
  ['matafuegos', 'Matafuegos', ['matafuego']],
];
// Categorías de archivos de un auto (CCATS en la app).
const DOC_CATS: [string, string, string[]][] = [
  ['cedula', 'Cédula', ['cedula', 'tarjeta verde']],
  ['titulo', 'Título', ['titulo', 'boleto']],
  ['seguroCredencial', 'Credencial de circulación del seguro', ['credencial', 'tarjeta de circulacion']],
  ['seguroCertificado', 'Certificado de cobertura', ['certificado', 'cobertura']],
  ['seguro', 'Póliza de seguro', ['seguro', 'poliza']],
  ['vtv', 'VTV', ['vtv']],
  ['patente', 'Comprobante de patente', ['patente', 'impuesto']],
  ['contrato', 'Contrato', ['contrato']],
  ['manual', 'Manual', ['manual']],
  ['fotos', 'Fotos del auto', ['foto', 'fotos', 'bitacora']],
];
const UNIDADES: Record<string, string> = { unidad: 'unidad', litro: 'litro', kg: 'kg', juego: 'juego' };

function contiene(t: string, palabra: string): boolean {
  return new RegExp('(^|[^a-z0-9])' + palabra.replace(/ /g, '\\s+') + '([^a-z0-9]|$)').test(t) ||
    new RegExp('(^|[^a-z0-9])' + palabra.replace(/ /g, '\\s+') + 's([^a-z0-9]|$)').test(t);
}
function buscarCat<T extends [string, string, string[]]>(t: string, cats: T[]): T | null {
  for (const c of cats) if (c[2].some(p => contiene(t, p))) return c;
  return null;
}

/* ======================================================================
   Usuarios autorizados y permisos
   ====================================================================== */

type Rol = 'admin' | 'empleado' | 'consulta';
// `cambios`: lo que se va guardando con este mensaje, para poder deshacerlo. `pide`: la carga por la que se acaba de
// preguntar si se deshace. `fallos`: lo que falló, para la lista de la app, y `entendido`, lo que dijo la nota de voz.
// Todos son de cada mensaje (ver procesar).
interface Usuario { tel: string; rol: Rol; nombre: string; cambios?: any[]; pide?: string; fallos?: string[]; entendido?: string }

function leerUsuarios(s: string): Usuario[] {
  return s.split(',').map(x => x.trim()).filter(Boolean).map(x => {
    const [tel, rol, ...nombre] = x.split(':').map(y => y.trim());
    const r = sinAcentos(rol);
    return { tel: normTel(tel), rol: (r === 'empleado' || r === 'consulta' ? r : 'admin') as Rol, nombre: nombre.join(':') };
  }).filter(u => u.tel);
}
const USUARIOS = leerUsuarios(env('WHATSAPP_OWNER_NUMBERS'));

const PERMISOS: Record<string, Rol[]> = {
  cargar: ['admin', 'empleado'],   // km, gastos, stock, service, vencimientos, recordatorios, fotos
  cobrar: ['admin'],               // cobros y pagos a cuenta
  contratos: ['admin'],            // valor semanal y asignación de choferes
  recordar: ['admin'],             // choferes atrasados y recordatorios de pago
  finanzas: ['admin'],             // rentabilidad, ranking y tablero con neto
  borrar: ['admin'],               // deshacer la última carga (en la app el operador tampoco borra)
  mesCerrado: ['admin'],           // tocar cobros, gastos y arreglos de un mes cerrado, igual que en la app
};
function puede(u: Usuario, permiso: string): boolean { return (PERMISOS[permiso] || []).includes(u.rol); }
function sinPermiso(): string { return '🔒 Tu número no tiene permiso para eso. Pedíselo al dueño de la flota.'; }
function etiquetaUsuario(u: Usuario): string { return 'WhatsApp +' + u.tel + (u.nombre ? ' (' + u.nombre + ')' : ''); }

/* ======================================================================
   Datos (Supabase)
   ====================================================================== */

const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
const TABLAS_OBLIGATORIAS = ['cars', 'drivers', 'payments'];
const TABLAS_OPCIONALES = ['gastos', 'mantenimientos', 'multas', 'depositos', 'repuestos', 'proveedores', 'recordatorios', 'siniestros'];

// `sinLeer`: las opcionales que fallaron, para avisar que una cuenta puede estar incompleta.
async function tabla(nombre: string, opcional: boolean, sinLeer: string[]): Promise<any[]> {
  try {
    return (await leerTabla(sb, nombre, { opcional })).map((r: any) => Object.assign({ id: r.id }, r.data));
  } catch (e) {
    if (!opcional) throw e;
    console.log((e as Error).message);
    sinLeer.push(nombre);
    return [];
  }
}
// Corrige autos guardados con un bug viejo de la app: la patente quedó con una fecha.
function normCar(c: any): any {
  if (/^\d{4}-\d{2}-\d{2}$/.test(c.patente || '')) { if (!c.impuesto) c.impuesto = c.patente; c.patente = ''; }
  return c;
}
async function cargar(): Promise<any> {
  const nombres = TABLAS_OBLIGATORIAS.concat(TABLAS_OPCIONALES);
  const D: any = { sinLeer: [] };
  const datos = await Promise.all(nombres.map(n => tabla(n, TABLAS_OPCIONALES.includes(n), D.sinLeer)));
  nombres.forEach((n, i) => { D[n] = datos[i]; });
  D.todos = D.cars.map(normCar);
  D.cars = D.todos.filter((c: any) => !c.vendido);
  analizar(D);
  return D;
}
// Los gastos que cuentan (misma regla que la app). Todas las sumas salen de D.cargos, no de D.gastos.
function analizar(D: any): void {
  const { porCargo, reemplazos } = analizarGastos(D.gastos);
  D.cargos = porCargo; D.reemplazos = reemplazos;
}
async function guardar(u: Usuario, col: string, obj: any): Promise<void> {
  const data = Object.assign({}, obj); delete data.id;
  const antes = await leerAntes(sb, col, obj.id);
  const { error } = await sb.from(col).upsert({ id: obj.id, data, updated_at: new Date().toISOString() });
  if (error) throw new Error('No se pudo guardar en ' + col + ': ' + error.message);
  anotarCambio(u, col, obj.id, antes, data);
  await auditar(u, col, obj.id);
  await anotarEnServidor(sb, [{ tabla: col, id: obj.id, antes, despues: data }], quienEs(u));
}
// Junta lo que cambió este mensaje. Dos cambios al mismo registro son uno solo, del primer "antes" al último "después".
function anotarCambio(u: Usuario, col: string, id: string, antes: any, despues: any): void {
  if (!u.cambios) return;
  const copia = JSON.parse(JSON.stringify(despues)), previo = u.cambios.find(x => x.col === col && x.id === id);
  if (previo) previo.despues = copia; else u.cambios.push({ col, id, antes, despues: copia });
}
// Cómo figura en el historial de cambios. El bot no tiene usuario de la app: va el teléfono, como en la auditoría.
const quienEs = (u: Usuario) => ({ user_id: null, user_email: etiquetaUsuario(u) });
async function auditar(u: Usuario, col: string, id: string, accion = 'guardado'): Promise<void> {
  try {
    await sb.from('audit_log').insert({ user_id: null, user_email: etiquetaUsuario(u), accion, tabla: col, registro_id: id });
  } catch (e) { console.log('No se pudo auditar:', String(e)); }
}
const textoError = (e: any): string => (e && e.message) || String(e || 'error desconocido');
function anotarFallo(u: Usuario, que: string, e?: any): void { (u.fallos = u.fallos || []).push(e === undefined ? que : que + ': ' + textoError(e)); }
// Deja en app_errores el mensaje que falló, para "Cargas del bot que fallaron" de la app. Se llama después de responder
// y nunca tira error: si no se puede guardar, queda solo en el log, como antes. Además avisa a los administradores con
// una push, sin esperarla: los mensajes que siguen no se demoran.
async function guardarFallo(u: Usuario, m: any): Promise<void> {
  if (!u.fallos || !u.fallos.length) return;
  try {
    const data = armarFallo({ m, quien: u.nombre || '+' + u.tel, errores: u.fallos, entendido: u.entendido, parcial: Boolean(u.cambios && u.cambios.length) });
    enSegundoPlano(avisarError({ sb, webpush, env, falla: { origen: 'bot', mensaje: data.mensaje, quien: data.quien } }));
    const { error } = await conLimite(sb.from('app_errores').insert({ data })) as any;
    if (error) throw new Error(error.message);
  } catch (e) { console.log('No se pudo anotar el fallo del bot:', String(e)); }
}
// Cambia un registro sin pisar lo que se guardó mientras tanto (las fotos de un álbum llegan todas juntas): solo
// escribe si sigue en la versión leída, igual que la app; si no, lo vuelve a leer y prueba de nuevo.
// `cambio` recibe los datos y devuelve los nuevos, o null para no tocar nada. Devuelve si escribió.
// Con `u`, el cambio queda a su nombre en el historial de cambios.
async function modificar(col: string, id: string, cambio: (data: any) => any, u?: Usuario): Promise<boolean> {
  for (let intento = 0; intento < 40; intento++) {
    const { data: fila, error } = await sb.from(col).select('id,data,updated_at').eq('id', id).maybeSingle();
    if (error) throw new Error('No se pudo leer ' + col + ': ' + error.message);
    if (!fila) return false;
    const antes = JSON.parse(JSON.stringify(fila.data || {}));
    const data = cambio(fila.data || {});
    if (!data) return false;
    const q = sb.from(col).update({ data, updated_at: new Date().toISOString() }).eq('id', id);
    const r = await (fila.updated_at ? q.eq('updated_at', fila.updated_at) : q.is('updated_at', null)).select('id');
    if (r.error) throw new Error('No se pudo guardar en ' + col + ': ' + r.error.message);
    if (r.data && r.data.length) {
      if (u) anotarCambio(u, col, id, antes, data);
      if (u) await anotarEnServidor(sb, [{ tabla: col, id, antes, despues: data }], quienEs(u));
      return true;
    }
    await new Promise(ok => setTimeout(ok, 20 + Math.random() * 150));
  }
  throw new Error('No se pudo guardar en ' + col + ': se está modificando desde otro lado');
}

/* ======================================================================
   Cálculos (espejo de src/calc.js de la app)
   ====================================================================== */

function esContrato(c: any): boolean { return c.tipo === 'alquiler' || c.tipo === 'financiado'; }
function monedaDe(c: any) { return c.tipo === 'financiado' ? dolares : pesos; }
function chofer(D: any, id: string): any { return id ? D.drivers.find((d: any) => d.id === id) : null; }
function nombreChofer(D: any, id: string): string { const d = chofer(D, id); return d ? d.nombre : ''; }
function descAuto(c: any): string { return [c.marca, c.modelo].filter(Boolean).join(' '); }
function tituloAuto(c: any): string { return (c.patente || 'Auto sin patente') + (descAuto(c) ? ' (' + descAuto(c) + ')' : ''); }
function choferesActivos(D: any): any[] { return D.drivers.filter((d: any) => !d.inactivo && !d.prospecto); }

function saldoSemanaAdelantada(D: any, driverId: string): number {
  return D.depositos.filter((x: any) => x.driverId === driverId && x.tipo === 'semana_adelantada').reduce((a: number, x: any) => a + (+x.monto || 0), 0);
}
function calc(D: any, c: any, hoy: string): any {
  const r: any = { debt: 0, late: 0, paid: 0, due: 0, weeks: 0, saldo: null, total: 0, ajustes: 0, adelantoAplicado: 0 };
  if (!esContrato(c) || !c.inicio || !c.monto) return r;
  const d = dias(c.inicio, hoy);
  if (d < 0) return r;
  // Alquiler: la misma cuenta que la app y que el cierre del contrato. La semana adelantada es una garantía: no se
  // descuenta de cada semana.
  if (c.tipo === 'alquiler') {
    const { weeks, due, paid, ajustes, debt } = deudaAlquiler(c, D.payments, hoy);
    return Object.assign(r, { weeks, due, paid, ajustes, debt, late: debt / c.monto });
  }
  let weeks = Math.floor(d / 7) + 1;
  if (c.cuotas) weeks = Math.min(weeks, +c.cuotas);
  const pagos = pagosDelContrato(c, D.payments); // sin los de un chofer anterior con el contrato terminado, igual que la app
  const paidTodo = pagos.reduce((a: number, p: any) => a + (+p.monto || 0), 0);
  if (c.tipo === 'financiado' && !c.registrarPagosEnApp) {
    r.weeks = weeks; r.paid = paidTodo; r.total = +c.total || c.monto * (+c.cuotas || 0); r.saldo = null; r.sinSeguimientoPagos = true;
    return r;
  }
  const desdeTrack = c.tipo === 'financiado' && c.registrarPagosDesde && c.registrarPagosDesde > c.inicio ? String(c.registrarPagosDesde) : '';
  const paid = desdeTrack
    ? pagos.filter((p: any) => p.fecha >= desdeTrack).reduce((a: number, p: any) => a + (+p.monto || 0), 0)
    : paidTodo;
  const ajustes = (c.ajustesDeuda || []).filter((x: any) => !desdeTrack || String(x.fecha || '') >= desdeTrack).reduce((a: number, x: any) => a + (+x.monto || 0), 0);
  let due = weeks * c.monto;
  if (desdeTrack) {
    let n = 0; const totalC = +c.cuotas || 0;
    for (let i = 1; i <= (totalC || weeks); i++) {
      if (totalC && i > totalC) break;
      const f = new Date(c.inicio + 'T00:00:00'); f.setDate(f.getDate() + (i - 1) * 7);
      const fi = f.toISOString().slice(0, 10); if (fi > hoy) break; if (fi >= desdeTrack) n++;
    }
    due = n * c.monto;
  }
  const adelanto = c.choferId ? saldoSemanaAdelantada(D, c.choferId) : 0;
  const debtSinAdelanto = Math.max(0, due - paid - ajustes);
  r.weeks = weeks; r.paid = paid; r.due = due; r.ajustes = ajustes;
  r.adelantoAplicado = Math.min(adelanto, debtSinAdelanto);
  r.debt = Math.max(0, debtSinAdelanto - adelanto); r.late = c.monto ? r.debt / c.monto : 0;
  r.total = +c.total || c.monto * (+c.cuotas || 0); r.saldo = Math.max(0, r.total - paidTodo);
  return r;
}
// Seguro que paga la empresa y le cobra al chofer (auto con seguroPaga = 'recupera').
function seguroPendiente(D: any, driverId: string): number {
  const cargado = cargosDeSeguro(D.cargos, driverId).reduce((a: number, g: any) => a + (+g.costo || 0), 0);
  const pagado = D.payments.filter((p: any) => p.tipo === 'seguro' && p.choferId === driverId).reduce((a: number, p: any) => a + (+p.monto || 0), 0);
  return Math.max(0, cargado - pagado);
}
function saldoAdelantos(D: any, driverId: string): number {
  const d = chofer(D, driverId);
  return ((d && d.adelantos) || []).reduce((a: number, x: any) => a + (+x.monto || 0), 0);
}
// "Cuotas / otras deudas": ahí queda también el alquiler adeudado cuando se cierra un contrato.
function otrasDeudas(D: any, driverId: string, hoy: string): number {
  return pendienteOtras((chofer(D, driverId) || {}).cargosOtros, D.payments.filter((p: any) => p.choferId === driverId), hoy);
}
function deudaChofer(D: any, driverId: string, hoy: string): { ars: number; usd: number } {
  let ars = saldoAdelantos(D, driverId) + otrasDeudas(D, driverId, hoy), usd = 0;
  D.todos.filter((c: any) => c.choferId === driverId && esContrato(c)).forEach((c: any) => {
    const d = calc(D, c, hoy).debt; if (c.tipo === 'financiado') usd += d; else ars += d;
  });
  return { ars, usd };
}
function semanaAdelantadaDisponible(D: any, driverId: string, hoy: string): number {
  const consumida = D.todos.filter((c: any) => c.choferId === driverId && esContrato(c)).reduce((a: number, c: any) => a + (calc(D, c, hoy).adelantoAplicado || 0), 0);
  return Math.max(0, saldoSemanaAdelantada(D, driverId) - consumida);
}
function puntualidad(D: any, driverId: string, hoy: string): number | null {
  let total = 0, atrasadas = 0, tiene = false;
  D.todos.filter((c: any) => c.choferId === driverId && esContrato(c) && c.inicio).forEach((c: any) => {
    tiene = true; const i = calc(D, c, hoy); total += i.weeks; atrasadas += i.late;
  });
  if (!tiene || !total) return null;
  return Math.max(0, Math.round((1 - atrasadas / total) * 100));
}
function vs(f: string, hoy: string): any {
  if (!f) return null;
  const d = dias(hoy, f);
  if (d < 0) return { d, cls: 'bad' };
  if (d === 0) return { d, cls: 'bad' };
  if (d <= AVISO_WARN) return { d, cls: 'warn' };
  if (d <= AVISO_SOFT) return { d, cls: 'soft' };
  return { d, cls: 'ok' };
}
function estadoPlanItem(c: any, p: any, hoy: string): any {
  const km = +c.km || 0;
  let restanteKm: number | null = null, restanteDias: number | null = null;
  if (p.intervaloKm) restanteKm = (+p.ultimoKm || 0) + (+p.intervaloKm) - km;
  if (p.intervaloMeses && p.ultimaFecha) restanteDias = dias(hoy, sumarMeses(p.ultimaFecha, +p.intervaloMeses));
  let cls = 'ok';
  if ((restanteKm != null && restanteKm <= 0) || (restanteDias != null && restanteDias <= 0)) cls = 'bad';
  else if ((restanteKm != null && restanteKm <= 1000) || (restanteDias != null && restanteDias <= AVISO_WARN)) cls = 'warn';
  else if ((restanteKm != null && restanteKm <= 3000) || (restanteDias != null && restanteDias <= AVISO_SOFT)) cls = 'soft';
  return { cls, restanteKm, restanteDias };
}
function textoRestante(e: any): string {
  if (e.cls === 'ok') return 'al día';
  if (e.cls === 'bad') return 'vencido';
  const partes: string[] = [];
  if (e.restanteKm != null && e.restanteKm > 0) partes.push(num(e.restanteKm) + ' km');
  if (e.restanteDias != null && e.restanteDias > 0) partes.push(plural(e.restanteDias, 'día'));
  return 'en ' + (partes.join(' / ') || 'breve');
}
const ORDEN_CLS: Record<string, number> = { bad: 0, warn: 1, soft: 2, ok: 3 };
function servicePendiente(c: any, hoy: string): any[] {
  return (c.mantenimientoPlan || []).filter((p: any) => p.intervaloKm || p.intervaloMeses)
    .map((p: any) => ({ p, e: estadoPlanItem(c, p, hoy) })).filter((x: any) => x.e.cls !== 'ok')
    .sort((a: any, b: any) => ORDEN_CLS[a.e.cls] - ORDEN_CLS[b.e.cls]);
}
// Aviso al actualizar los km: cada service del plan que está cerca o vencido (mismos umbrales que "service"),
// con los km que faltan o los que se pasó. Vacío si está todo al día.
function avisoServiceKm(c: any, hoy: string): string {
  const L = servicePendiente(c, hoy).sort((a, b) => ORDEN_CLS[a.e.cls] - ORDEN_CLS[b.e.cls] || (a.e.restanteKm ?? 1e9) - (b.e.restanteKm ?? 1e9));
  if (!L.length) return '';
  const icono: Record<string, string> = { bad: '🔴', warn: '🟡', soft: '⚪' };
  const detalle = (e: any) => {
    if (e.restanteKm != null && e.restanteKm < 0) return 'se pasó por ' + num(-e.restanteKm) + ' km';
    if (e.restanteKm === 0) return 'le toca justo ahora (faltan 0 km)';
    if (e.cls === 'bad') return 'vencido por fecha' + (e.restanteKm != null ? ' (por km le faltan ' + num(e.restanteKm) + ')' : '');
    return textoRestante(e).replace(/^en /, 'faltan ');
  };
  return ['\n\n🔧 *Ojo con el service:*', ...L.slice(0, 5).map((x: any) => icono[x.e.cls] + ' ' + (x.p.label || x.p.item) + ': ' + detalle(x.e)),
    ...(L.length > 5 ? ['… y ' + (L.length - 5) + ' más. Escribí *service ' + c.patente + '* para verlos.'] : [])].join('\n');
}
function vencimientosDe(cars: any[], hoy: string, horizonte: number): any[] {
  const out: any[] = [];
  for (const c of cars) for (const [k, label] of VENC) {
    if (!c[k]) continue;
    const d = dias(hoy, c[k]);
    if (d <= horizonte) out.push({ c, k, label, fecha: c[k], d });
  }
  return out.sort((a, b) => a.d - b.d);
}
// Cada auto se cobra el mismo día de la semana en que arrancó el contrato.
function inicioCiclo(D: any, c: any, hoy: string): string {
  const w = calc(D, c, hoy).weeks;
  return w ? sumarDias(c.inicio, (w - 1) * 7) : c.inicio;
}
function metodoPreferido(D: any, choferId: string): string {
  const pagos = D.payments.filter((p: any) => p.choferId === choferId && p.metodo && !esCobroConDeposito(p)).slice(-10);
  const cuenta: Record<string, number> = {};
  pagos.forEach((p: any) => { cuenta[p.metodo] = (cuenta[p.metodo] || 0) + 1; });
  return Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a])[0] || '';
}
function metodoLabel(m: string): string { return m === METODO_DEPOSITO ? NOMBRE_METODO_DEPOSITO : (METODOS.find(x => x[0] === m) || [0, m])[1] as string; }
function pagosDe(D: any, desde: string, hasta: string): any[] {
  return D.payments.filter((p: any) => p.fecha >= desde && p.fecha <= hasta);
}
const sumaPagos: (L: any[]) => { ars: number; usd: number } = sumarPorMoneda;
const montoDe = (p: any): string => (esEnDolares(p) ? dolares : pesos)(+p.monto);
// "US$ 120 ($ 150.000)", o solo pesos si no se pudo convertir.
function dosMonedas(usd: number | null, ars: number | null): string { return usd == null ? (ars == null ? '—' : pesos(ars)) : dolares(usd) + (ars == null ? '' : ' (' + pesos(ars) + ')'); }

/* El dólar de cada día (argentinadatos), con el tipo de dólar elegido en Ajustes. Queda en memoria y se pide una vez por
   día. Si no contesta a tiempo se usa lo que haya; sin nada, el bot responde igual en pesos y lo aclara. */
const SERIES_DOLAR = new Map<string, { dia: string; datos: any[] }>();
const ESPERA_DOLAR_MS = 4000;
async function cargarDolar(D: any, hoy: string): Promise<void> {
  if (D.cotizar) return;
  D.cotizar = () => null; D.sinDolar = true;
  try {
    const { data, error } = await sb.from('app_settings').select('data').eq('id', 'main').maybeSingle();
    if (error) throw new Error(error.message); // sin saber qué dólar usa la app no se elige otro
    const cfg = (data && data.data) || {}, casa = cfg.tipoDolar || 'blue';
    D.dolarCfg = cfg;
    let s = SERIES_DOLAR.get(casa);
    if (!s || s.dia !== hoy) {
      try {
        const r = await fetch(urlSerieDolar(casa), { signal: AbortSignal.timeout(ESPERA_DOLAR_MS) });
        const datos = r.ok ? leerSerie(await r.json()) : [];
        if (datos.length) { s = { dia: hoy, datos }; SERIES_DOLAR.set(casa, s); }
      } catch (e) { console.log('No se pudo traer el dólar histórico:', String(e)); }
    }
    if (s) { D.cotizar = cotizador(s.datos, cfg.dolarPrecio); D.sinDolar = false; }
  } catch (e) { console.log('No se pudo leer qué dólar usar:', String(e)); }
}
// Los totales de Kuotta de un financiado (cargados a mano en la app), en un renglón. Vacío si no tiene.
function lineaKuotta(D: any, c: any): string { const t = totalesKuotta(c, D.cotizar); return t ? textoKuotta(t, dosMonedas) : ''; }
// El dólar se pide solo si alguno de estos autos los tiene.
async function dolarParaKuotta(D: any, L: any[], hoy: string): Promise<void> { if (L.some(c => totalesKuotta(c, null))) await cargarDolar(D, hoy); }
function notaSinDolar(D: any, falta: boolean): string | null { return D.sinDolar && falta ? '\n💵 No pude traer el dólar de cada día: lo que falta va en pesos. Probá de nuevo en un rato.' : null; }
// Un cobro, gasto o service nuevo guarda la cotización de su día, igual que en la app. Si no hay una segura, no guarda nada.
async function conCotizacion(D: any, o: any, hoy: string): Promise<any> {
  await cargarDolar(D, hoy);
  const cfg = D.dolarCfg || {}, manual = +cfg.dolarManual || 0;
  if (o.fecha === hoy && manual > 0) return Object.assign(o, { cotizacionDia: manual, cotizacionDiaNombre: 'Dólar fijado a mano: ' + pesos(manual) });
  const c = D.cotizar(o.fecha);
  return c && c.firme ? Object.assign(o, { cotizacionDia: c.valor, cotizacionDiaNombre: nombreCotizacion(cfg.tipoDolar || 'blue', cfg.dolarPrecio, c) }) : o;
}
// La advertencia de un gasto mucho más alto que lo habitual, para sumar a la confirmación ('' si no hay o no se puede
// comparar). Misma regla que la app. Antes hay que llamar a cargarDolar.
function avisoGastoRaro(D: any, x: any, mes: any, meses: any, hoy: string): string {
  const g = Object.assign({}, x, camposPeriodo(x, mes, meses));
  const manual = +(D.dolarCfg || {}).dolarManual || 0;
  if (g.fecha === hoy && manual > 0) g.cotizacionDia = manual;
  const r = gastoFueraDeLoNormal(gastosVigentes(D.gastos), g, D.cotizar);
  return r ? textoGastoRaro(r, dosMonedas(r.usd, r.ars)) + ' Revisá el monto antes de registrarlo.' : '';
}
function lineaPesosDolares(x: { ars: number; usd: number }): string { return !x.ars && x.usd ? dolares(x.usd) : pesos(x.ars) + (x.usd ? ' + ' + dolares(x.usd) : ''); }
// Los gastos de toda la flota en un período, con los generales. Los de un auto salen de rentabilidadAuto.
function gastosDe(D: any, desde: string, hasta: string): any[] {
  const g = D.cargos.filter((x: any) => x.fecha >= desde && x.fecha <= hasta && !esSeguroRecuperable(x))
    .map((x: any) => ({ fecha: x.fecha, costo: +x.costo || 0, cat: x.categoria || 'otro', desc: x.descripcion || '' }));
  const m = D.mantenimientos.filter((x: any) => x.fecha >= desde && x.fecha <= hasta && !x.pendienteAprobacion)
    .map((x: any) => ({ fecha: x.fecha, costo: +x.costo || 0, cat: 'mantenimiento', desc: x.label || x.item || 'Mantenimiento' }));
  return g.concat(m);
}
// La misma cuenta que la app (_shared/rentabilidad.js). D.cars no tiene los vendidos: se pasan todos.
function rentabilidadAuto(D: any, c: any, hoy: string): any {
  if (!D.rentabilidad) D.rentabilidad = prepararRentabilidad({ ...D, cars: D.todos, hoy });
  return D.rentabilidad.auto(c);
}
function stockBajo(D: any): any[] {
  return D.repuestos.filter((r: any) => !r.inactivo && (+r.stockActual || 0) <= (+r.stockMinimo || 0))
    .sort((a: any, b: any) => (+a.stockActual || 0) - (+b.stockActual || 0));
}
function unidad(r: any, n: number): string {
  const u = UNIDADES[r.unidad] || 'unidad';
  if (n === 1) return u;
  return u === 'unidad' ? 'unidades' : u === 'kg' ? 'kg' : u + 's';
}
function actualizarHistorialMonto(c: any, monto: number, hoy: string): any[] {
  const h = (c && c.montoHistorial) || [];
  if (!monto || monto === (+c.monto || 0)) return h;
  return h.concat([{ fecha: hoy, monto }]);
}

/* ======================================================================
   Cómo entender el texto: autos, choferes, montos y fechas
   ====================================================================== */

// Busca una patente dentro del texto (ignora espacios y guiones: "ab 123 cd").
function buscarAuto(D: any, t: string, todos?: boolean): any {
  const p = plano(t);
  const L = (todos ? D.todos : D.cars).filter((c: any) => { const x = plano(c.patente); return x.length >= 6 && p.includes(x); });
  return L.sort((a: any, b: any) => plano(b.patente).length - plano(a.patente).length)[0] || null;
}
// Quita la patente del texto para que sus números no se confundan con montos.
function sinPatente(t: string, c: any): string {
  if (!c || !c.patente) return t;
  const letras = plano(c.patente).split('').map(ch => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s.-]*');
  return t.replace(new RegExp(letras, 'i'), ' ');
}
const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'que', 'con', 'para', 'por', 'una', 'uno', 'unos', 'unas', 'mas', 'hoy', 'ayer', 'auto', 'chofer', 'cuanto', 'debe', 'deuda', 'cuenta', 'estado', 'portal', 'link', 'whatsapp', 'ficha', 'asignar', 'asigna', 'pago', 'pagos', 'cobre', 'cobro', 'semana', 'mes', 'todo', 'todos', 'como', 'viene', 'esta', 'este']);
function buscarChoferes(D: any, t: string, entre: any[] = choferesActivos(D)): any[] {
  const id = (t.match(/#([a-z0-9]+)/i) || [])[1];
  if (id) { const d = D.drivers.find((x: any) => x.id === id); if (d) return [d]; }
  const palabras = sinAcentos(t).split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !PALABRAS_VACIAS.has(w));
  if (!palabras.length) return [];
  const puntaje = (d: any) => { const n = sinAcentos(d.nombre).split(/\s+/); return palabras.filter(w => n.includes(w)).length; };
  const L = entre.map((d: any) => ({ d, s: puntaje(d) })).filter((x: any) => x.s > 0);
  const max = Math.max(0, ...L.map((x: any) => x.s));
  return L.filter((x: any) => x.s === max).map((x: any) => x.d);
}
function autoDeChofer(D: any, d: any): any {
  const L = D.cars.filter((c: any) => c.choferId === d.id && esContrato(c));
  return L.length === 1 ? L[0] : null;
}

// Números con formato argentino: 100000, 100.000, 1.500,50, 100k, 100 mil, 1,5 millones.
function leerNumeros(t: string): { valor: number; km: boolean }[] {
  const out: { valor: number; km: boolean }[] = [];
  const re = /(km\s*)?\$?\s*(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(k\b|mil\b|millon(?:es)?\b|palos?\b|m\b)?(\s*(?:km|kms|kilometros)\b)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    let s = m[2];
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(',', '.');
    let v = parseFloat(s);
    if (isNaN(v)) continue;
    const suf = m[3] || '';
    if (suf === 'k' || suf === 'mil') v *= 1000;
    else if (/^(millon|palo|m$)/.test(suf)) v *= 1000000;
    out.push({ valor: Math.round(v * 100) / 100, km: Boolean(m[1] || m[4]) });
  }
  return out;
}
// Fechas en lenguaje natural; devuelve la fecha y el texto que la expresaba.
function leerFecha(t: string, hoy: string): { fecha: string; texto: string } | null {
  let m: RegExpMatchArray | null;
  if ((m = t.match(/\bpasado\s+manana\b/))) return { fecha: sumarDias(hoy, 2), texto: m[0] };
  if ((m = t.match(/\bmanana\b/))) return { fecha: sumarDias(hoy, 1), texto: m[0] };
  if ((m = t.match(/\bayer\b/))) return { fecha: sumarDias(hoy, -1), texto: m[0] };
  if ((m = t.match(/\bhoy\b/))) return { fecha: hoy, texto: m[0] };
  if ((m = t.match(/\ben\s+(\d+|un|una|dos|tres)\s+(dia|dias|semana|semanas|mes|meses)\b/))) {
    const n = ({ un: 1, una: 1, dos: 2, tres: 3 } as any)[m[1]] || +m[1];
    const f = m[2].startsWith('dia') ? sumarDias(hoy, n) : m[2].startsWith('semana') ? sumarDias(hoy, 7 * n) : sumarMeses(hoy, n);
    return { fecha: f, texto: m[0] };
  }
  if ((m = t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/))) {
    const d = +m[1], mes = +m[2];
    let y = m[3] ? +m[3] : +hoy.slice(0, 4);
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && mes >= 1 && mes <= 12) {
      let f = y + '-' + String(mes).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      if (!m[3] && f < sumarDias(hoy, -180)) f = (y + 1) + f.slice(4);
      return { fecha: f, texto: m[0] };
    }
  }
  if ((m = t.match(/\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de\s+)?(\d{4}))?\b/))) {
    const mes = m[2] === 'setiembre' ? 9 : MESES.indexOf(m[2]) + 1;
    let y = m[3] ? +m[3] : +hoy.slice(0, 4);
    let f = y + '-' + String(mes).padStart(2, '0') + '-' + String(+m[1]).padStart(2, '0');
    if (!m[3] && f < sumarDias(hoy, -180)) { y += 1; f = y + f.slice(4); }
    return { fecha: f, texto: m[0] };
  }
  if ((m = t.match(/\b(?:el\s+|este\s+|el proximo\s+|proximo\s+)?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/))) {
    const objetivo = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'].indexOf(m[1]);
    let n = (objetivo - diaSemana(hoy) + 7) % 7; if (n === 0) n = 7;
    return { fecha: sumarDias(hoy, n), texto: m[0] };
  }
  if ((m = t.match(/\bel\s+(\d{1,2})\b(?!\s*(?:km|%|\/))/))) {
    const d = +m[1];
    if (d >= 1 && d <= 31) {
      let f = hoy.slice(0, 8) + String(d).padStart(2, '0');
      if (f < hoy) f = sumarMeses(hoy.slice(0, 8) + '01', 1).slice(0, 8) + String(d).padStart(2, '0');
      return { fecha: f, texto: m[0] };
    }
  }
  return null;
}
function quitar(t: string, parte: string | null | undefined): string { return parte ? t.replace(parte, ' ') : t; }
function limpiarEspacios(t: string): string { return t.replace(/\s+/g, ' ').trim(); }

/* ======================================================================
   Salidas: texto, botones, listas y archivos
   ====================================================================== */

type Salida =
  | { tipo: 'texto'; texto: string }
  | { tipo: 'botones'; texto: string; botones: { id: string; titulo: string }[] }
  | { tipo: 'lista'; texto: string; boton: string; filas: { id: string; titulo: string; desc?: string }[] }
  | { tipo: 'media'; clase: 'image' | 'document'; link: string; caption?: string; nombre?: string };

function txt(texto: string): Salida { return { tipo: 'texto', texto }; }
function botones(texto: string, bs: { id: string; titulo: string }[]): Salida { return { tipo: 'botones', texto, botones: bs.slice(0, 3) }; }
function botonCmd(comando: string, titulo: string) { return { id: 'cmd:' + comando, titulo }; }

// Las acciones a confirmar viajan dentro del id del botón (máx. 256 caracteres,
// 200 en las filas de una lista): así no hace falta guardar nada pendiente.
function idAccion(a: any, max = 256): string {
  return armarIdAccion(a, max, ahoraMin());
}
function pedirConfirmacion(texto: string, a: any, ok = 'Confirmar'): Salida {
  return botones(texto, [{ id: idAccion(a), titulo: ok }, { id: 'no', titulo: 'Cancelar' }]);
}

function partir(texto: string, max: number): string[] {
  if (texto.length <= max) return [texto];
  const out: string[] = []; let actual = '';
  for (const linea of texto.split('\n')) {
    if ((actual + '\n' + linea).length > max && actual) { out.push(actual); actual = linea; }
    else actual = actual ? actual + '\n' + linea : linea;
  }
  if (actual) out.push(actual);
  return out.flatMap(p => p.length > max ? p.match(new RegExp('[\\s\\S]{1,' + max + '}', 'g')) || [] : [p]);
}
async function llamarGraph(path: string, body: any): Promise<Response> {
  return await fetch(GRAPH + path, {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
// Devuelve '' si WhatsApp aceptó el mensaje, o el motivo del rechazo.
async function enviarPayload(to: string, payload: any): Promise<string> {
  const cuerpo = (n: string) => Object.assign({ messaging_product: 'whatsapp', recipient_type: 'individual', to: n }, payload);
  let r = await llamarGraph(WA_PHONE_ID + '/messages', cuerpo(to));
  if (!r.ok && to.startsWith('549')) r = await llamarGraph(WA_PHONE_ID + '/messages', cuerpo('54' + to.slice(3)));
  if (r.ok) return '';
  const detalle = await r.text();
  console.log('No se pudo enviar el mensaje:', detalle);
  try { return JSON.parse(detalle).error.message || 'error ' + r.status; } catch (_) { return 'error ' + r.status; }
}
// Como enviarPayload: '' si salió todo, o el motivo de un rechazo.
async function enviar(to: string, s: Salida): Promise<string> {
  let mal = '';
  if (s.tipo === 'texto') {
    for (const parte of partir(s.texto, 3900)) mal = await enviarPayload(to, { type: 'text', text: { body: parte, preview_url: false } }) || mal;
    return mal;
  }
  if (s.tipo === 'media') {
    const media: any = { link: s.link };
    if (s.caption) media.caption = recortar(s.caption, 1000);
    if (s.clase === 'document') media.filename = s.nombre || 'documento.pdf';
    return await enviarPayload(to, { type: s.clase, [s.clase]: media });
  }
  // Los mensajes interactivos admiten hasta 1024 caracteres: si el texto es
  // más largo va primero como texto común.
  let cuerpo = s.texto;
  if (cuerpo.length > 1024) { mal = await enviar(to, txt(cuerpo)); cuerpo = s.tipo === 'botones' ? '¿Confirmás?' : 'Elegí una opción:'; }
  if (s.tipo === 'botones') {
    return await enviarPayload(to, {
      type: 'interactive',
      interactive: { type: 'button', body: { text: cuerpo }, action: { buttons: s.botones.map(b => ({ type: 'reply', reply: { id: b.id, title: recortar(b.titulo, 20) } })) } },
    }) || mal;
  }
  return await enviarPayload(to, {
    type: 'interactive',
    interactive: {
      type: 'list', body: { text: cuerpo },
      action: { button: recortar(s.boton, 20), sections: [{ title: 'Opciones', rows: s.filas.slice(0, 10).map(f => Object.assign({ id: f.id, title: recortar(f.titulo, 24) }, f.desc ? { description: recortar(f.desc, 72) } : {})) }] },
    },
  }) || mal;
}
async function marcarLeido(id: string): Promise<void> {
  try { await llamarGraph(WA_PHONE_ID + '/messages', { messaging_product: 'whatsapp', status: 'read', message_id: id }); } catch (_) { /* no es grave */ }
}

/* ======================================================================
   Archivos: fotos que llegan por WhatsApp y documentos que se mandan
   ====================================================================== */

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
async function bajarMediaWhatsApp(mediaId: string, formatos: Record<string, string> = EXT, sugerencia = 'Mandá una foto o un PDF.'): Promise<{ bytes: Uint8Array; tipo: string }> {
  const r = await fetch(GRAPH + mediaId, { headers: { 'Authorization': 'Bearer ' + WA_TOKEN } });
  const info = await r.json();
  if (!r.ok || !info.url) throw new Error('No se pudo obtener el archivo de WhatsApp');
  const tipo = String(info.mime_type || 'image/jpeg').split(';')[0];
  if (!formatos[tipo]) throw new Error('Formato no admitido (' + tipo + '). ' + sugerencia);
  const r2 = await fetch(info.url, { headers: { 'Authorization': 'Bearer ' + WA_TOKEN } });
  if (!r2.ok) throw new Error('No se pudo descargar el archivo de WhatsApp');
  return { bytes: new Uint8Array(await r2.arrayBuffer()), tipo };
}
// Con `nombre` la ruta es fija: si ese archivo ya se había subido, se usa el que está.
async function subirMediaWhatsApp(mediaId: string, nombre = ''): Promise<{ id: string; type: string; size: number }> {
  const { bytes, tipo } = await bajarMediaWhatsApp(mediaId);
  const path = new Date().getFullYear() + '/' + (nombre || 'whatsapp-' + crypto.randomUUID()) + '.' + EXT[tipo];
  const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: tipo, upsert: false });
  if (up.error && !(nombre && /already exists|duplicate/i.test(up.error.message))) throw new Error('No se pudo guardar el archivo: ' + up.error.message);
  return { id: path, type: tipo, size: bytes.byteLength };
}
async function linkFirmado(path: string): Promise<string> {
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 600);
  if (error || !data?.signedUrl) throw new Error('No se pudo generar el link del archivo');
  return data.signedUrl;
}

/* ======================================================================
   Menú y ayuda
   ====================================================================== */

function menu(u: Usuario): Salida[] {
  const filas = [
    { id: 'cmd:resumen', titulo: 'Resumen', desc: 'Cómo viene la flota' },
    { id: 'cmd:cobros hoy', titulo: 'Cobros de hoy', desc: 'Lo que entró hoy, auto por auto' },
    { id: 'cmd:quien no pago', titulo: 'Quién no pagó', desc: 'Autos sin pago en su semana actual' },
    { id: 'cmd:top deudores', titulo: 'Los que más deben', desc: 'Los 5 choferes con más deuda' },
    puede(u, 'finanzas')
      ? { id: 'cmd:tablero', titulo: 'Tablero semanal', desc: 'Cobrado, gastos y neto por auto' }
      : { id: 'cmd:esperado', titulo: 'Esperado de la semana', desc: 'Cuánto debería entrar y cuánto entró' },
    { id: 'cmd:flota', titulo: 'Flota', desc: 'Cuántos autos hay en cada estado' },
    { id: 'cmd:vencimientos', titulo: 'Vencimientos', desc: 'Lo que vence en los próximos 30 días' },
    { id: 'cmd:service', titulo: 'Service pendientes', desc: 'Autos con service próximo o vencido' },
    { id: 'cmd:lista de compra', titulo: 'Stock y compras', desc: 'Repuestos bajo mínimo, por proveedor' },
    { id: 'cmd:ayuda cargar', titulo: 'Cómo cargar datos', desc: 'Cobros, gastos, km, service y más' },
  ];
  return [{
    tipo: 'lista', boton: 'Ver opciones', filas,
    texto: '👋 Hola' + (u.nombre ? ' ' + u.nombre : '') + '. Soy el bot de *LD Rental*.\n\nElegí una opción o escribime directamente, por ejemplo:\n• *AB123CD* (ficha de un auto)\n• *deuda Juan*\n• *vencimientos*' + (puede(u, 'recordar') ? '\n• *atrasados* (quién debe, con recordatorio)' : '') + (puede(u, 'cobrar') ? '\n• *cobré 100000 AB123CD*' : ''),
  }];
}
function ayudaCargar(u: Usuario): string {
  if (!puede(u, 'cargar')) return '🔒 Tu número solo puede hacer consultas. Escribí *menú* para ver las opciones.';
  const L = ['✍️ *Cómo cargar datos*', 'Siempre te muestro lo que voy a guardar y lo confirmás con un botón.', ''];
  if (puede(u, 'cobrar')) {
    L.push('💵 *Cobro:* cobré 100000 AB123CD', '   Podés sumar el método (efectivo, transferencia, mp) y la fecha (ayer, 25/09).', '   Si es de un chofer que ya devolvió el auto, sumá su nombre: cobré 100000 AB123CD Juan.');
    L.push('💵 *Pago a cuenta:* a cuenta 50000 AB123CD', '   O "parcial" si es parte de la semana.');
    L.push('🛡️ *Pago de seguro:* cobré seguro 45000 AB123CD');
  }
  if (puede(u, 'cobrar')) L.push('   📎 También podés mandar la foto o el PDF de la transferencia: leo los datos y busco al chofer. Si escribís abajo el chofer, la patente o el monto, uso eso.');
  L.push('🧾 *Gasto:* gasto 25000 aceite AB123CD', '   Sin patente queda como gasto general.', '   Seguro o patente de otro mes, o de varios: gasto 90000 seguro AB123CD noviembre y diciembre.','   🧾 También podés mandar la foto del ticket (o el PDF) y lo cargo solo.');
  L.push('🛣️ *Kilometraje:* km AB123CD 123456');
  L.push('🔧 *Service hecho:* service AB123CD aceite km 123456 45000');
  L.push('📅 *Vencimiento renovado:* vtv AB123CD 15/03/2027', '   También: seguro, impuesto, cédula, oblea, hidráulica, habilitación.');
  L.push('📦 *Usar stock:* usé 4 litros de aceite en AB123CD');
  L.push('⏰ *Recordatorio:* recordame el viernes llamar al gestor');
  if (puede(u, 'contratos')) {
    L.push('🏷️ *Valor semanal:* valor AB123CD 120000');
    L.push('🤝 *Asignar chofer:* asignar AB123CD Juan');
  }
  L.push('', '📷 *Fotos:* mandá una foto con la patente escrita abajo y queda en la bitácora del auto.');
  if (puede(u, 'cobrar')) L.push('   Con "comprobante AB123CD" se guarda en el último cobro de ese auto, y con "cobré 100000 AB123CD" se registra el cobro con la foto.');
  L.push('   Con "poliza AB123CD", "credencial AB123CD", "certificado AB123CD", "vtv AB123CD" o "cédula AB123CD" se guarda como ese documento.');
  L.push('📸 *Fotos de entrega o devolución:* escribí *entrega AB123CD* (o *devolución AB123CD*), mandá las fotos y cerrá con *listo*.', '   Para verlas: *fotos entrega AB123CD*.');
  if (puede(u, 'borrar')) L.push('↩️ *Deshacer:* deshacer', '   Te muestro tu última carga de las últimas ' + HORAS_DESHACER + ' horas y, si confirmás, la deshago.');
  L.push('📄 *Pedir un documento:* doc AB123CD');
  if (VOZ_KEY) L.push('🎤 *Notas de voz:* también podés mandarme cualquiera de estos mensajes hablando.');
  return L.join('\n');
}

/* ======================================================================
   Consultas
   ====================================================================== */

function resumen(D: any, hoy: string): string {
  const sem = sumaPagos(pagosDe(D, lunesDe(hoy), hoy));
  const mes = sumaPagos(pagosDe(D, hoy.slice(0, 8) + '01', hoy));
  let ars = 0, usd = 0;
  for (const c of D.cars) { const d = calc(D, c, hoy).debt; if (c.tipo === 'financiado') usd += d; else ars += d; }
  const v = vencimientosDe(D.cars, hoy, AVISO_WARN);
  const multas = D.multas.filter((x: any) => x.estado === 'pendiente' || x.estado === 'vencida');
  const bajo = stockBajo(D);
  return [
    '📊 *Resumen de la flota*', '',
    'Cobrado esta semana: ' + lineaPesosDolares(sem),
    'Cobrado este mes: ' + lineaPesosDolares(mes),
    'Deuda total: ' + pesos(ars) + (usd ? ' + ' + dolares(usd) : ''),
    'Autos: ' + D.cars.filter(esContrato).length + ' trabajando · ' + D.cars.filter((c: any) => c.tipo === 'disponible').length + ' disponibles · ' + D.cars.filter((c: any) => c.tipo === 'taller').length + ' en taller',
    'Vencimientos en ' + AVISO_WARN + ' días: ' + v.length,
    'Multas pendientes: ' + multas.length,
    bajo.length ? 'Repuestos bajo mínimo: ' + bajo.length : '',
    (() => { const t = choferesActivos(D).reduce((a: number, d: any) => a + seguroPendiente(D, d.id), 0); return t ? 'Seguro a cobrar a choferes: ' + pesos(t) : ''; })(),
    '', 'Escribí *menú* para ver todas las opciones.',
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i > 0)).join('\n');
}

function cobrosHoy(D: any, hoy: string): string {
  const L = pagosDe(D, hoy, hoy).sort((a: any, b: any) => (+b.monto || 0) - (+a.monto || 0));
  if (!L.length) return '💰 Hoy todavía no se registró ningún cobro.';
  const total = sumaPagos(L);
  return ['💰 *Cobros de hoy* — ' + lineaPesosDolares(total), '', ...L.map((p: any) => {
    const c = D.todos.find((x: any) => x.id === p.carId);
    return '• ' + (c ? c.patente : 'auto') + ' ' + (nombreChofer(D, p.choferId) || '') + ': ' + montoDe(p) +
      (p.metodo ? ' (' + metodoLabel(p.metodo) + ')' : '') + (p.aCuenta ? ' · a cuenta' : '') + (p.parcial ? ' · parcial' : '');
  })].join('\n');
}
function cobrosPeriodo(D: any, hoy: string, periodo: 'semana' | 'mes'): string {
  let desde: string, antDesde: string, antHasta: string, titulo: string;
  if (periodo === 'semana') {
    desde = lunesDe(hoy); antDesde = sumarDias(desde, -7); antHasta = sumarDias(hoy, -7);
    titulo = '💰 *Cobros de la semana* (desde el lunes ' + fechaCorta(desde) + ')';
  } else {
    desde = hoy.slice(0, 8) + '01'; antDesde = sumarMeses(desde, -1);
    antHasta = sumarMeses(hoy, -1); if (antHasta.slice(0, 7) !== antDesde.slice(0, 7)) antHasta = sumarDias(desde, -1);
    titulo = '💰 *Cobros de ' + MESES[+hoy.slice(5, 7) - 1] + '* (hasta hoy)';
  }
  const L = pagosDe(D, desde, hoy), A = pagosDe(D, antDesde, antHasta);
  const act = sumaPagos(L), ant = sumaPagos(A);
  const porAuto: Record<string, number> = {};
  L.filter((p: any) => !esEnDolares(p)).forEach((p: any) => { porAuto[p.carId] = (porAuto[p.carId] || 0) + (+p.monto || 0); });
  const top = Object.entries(porAuto).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return [
    titulo + '\n',
    'Total: ' + lineaPesosDolares(act) + ' en ' + plural(L.length, 'pago'),
    'Comparado con el mismo período ' + (periodo === 'semana' ? 'de la semana pasada' : 'del mes pasado') + ': ' + variacion(act.ars, ant.ars),
    ant.usd || act.usd ? 'En dólares: ' + dolares(act.usd) + ' ' + variacion(act.usd, ant.usd).replace(/\$ /g, 'US$ ') : '',
    top.length ? '\nPor auto (pesos):' : '',
    ...top.map(([id, m]) => { const c = D.todos.find((x: any) => x.id === id); return '• ' + (c ? c.patente : 'auto') + ': ' + pesos(m); }),
  ].filter(Boolean).join('\n');
}
function cobrosGeneral(D: any, hoy: string): string {
  return [
    '💰 *Cobrado*', '',
    'Hoy: ' + lineaPesosDolares(sumaPagos(pagosDe(D, hoy, hoy))),
    'Esta semana: ' + lineaPesosDolares(sumaPagos(pagosDe(D, lunesDe(hoy), hoy))),
    'Este mes: ' + lineaPesosDolares(sumaPagos(pagosDe(D, hoy.slice(0, 8) + '01', hoy))),
    '', 'Más detalle: *cobros hoy*, *cobros semana* o *cobros mes*.',
  ].join('\n');
}
function quienNoPago(D: any, hoy: string): string {
  const sinPago: any[] = [], parcial: any[] = [];
  for (const c of D.cars.filter((x: any) => esContrato(x) && x.choferId)) {
    const i = calc(D, c, hoy);
    if (i.debt <= 0) continue;
    const desde = inicioCiclo(D, c, hoy);
    const pagos = pagosDelContrato(c, D.payments).filter((p: any) => p.fecha >= desde);
    (pagos.length ? parcial : sinPago).push({ c, i, desde });
  }
  const seguros = choferesActivos(D).map((d: any) => ({ d, s: seguroPendiente(D, d.id) })).filter((x: any) => x.s > 0);
  const lineaSeguro = seguros.length ? '\n🛡️ *Seguro sin pagar* (' + seguros.length + ')\n' + seguros.map((x: any) => '• ' + x.d.nombre + ': ' + pesos(x.s)).join('\n') : '';
  if (!sinPago.length && !parcial.length) return seguros.length ? '✅ Todos pagaron su semana.\n' + lineaSeguro : '✅ Todos pagaron su semana. Nadie debe nada.';
  const linea = (x: any) => '• ' + x.c.patente + ' ' + nombreChofer(D, x.c.choferId) + ': debe ' + monedaDe(x.c)(x.i.debt) +
    (x.i.late >= 1.05 ? ' (' + semanas(x.i.late) + ')' : '') + ' · paga ' + losDias(x.c.inicio);
  const orden = (a: any, b: any) => b.i.late - a.i.late;
  return [
    sinPago.length ? '🔴 *No pagaron su semana* (' + sinPago.length + ')' : '',
    ...sinPago.sort(orden).map(linea),
    parcial.length ? (sinPago.length ? '\n' : '') + '🟡 *Pagaron una parte* (' + parcial.length + ')' : '',
    ...parcial.sort(orden).map(linea),
    lineaSeguro,
  ].filter(Boolean).join('\n');
}
function listaDeudas(D: any, hoy: string): string {
  const L = D.cars.map((c: any) => ({ c, d: calc(D, c, hoy).debt })).filter((x: any) => x.d > 0).sort((a: any, b: any) => b.d - a.d);
  if (!L.length) return '✅ Nadie te debe nada. Todos al día.';
  const ars = L.filter((x: any) => x.c.tipo !== 'financiado').reduce((a: number, x: any) => a + x.d, 0);
  const usd = L.filter((x: any) => x.c.tipo === 'financiado').reduce((a: number, x: any) => a + x.d, 0);
  return ['🔴 *Deudas* (' + L.length + ')', '',
    ...L.slice(0, 25).map((x: any) => '• ' + x.c.patente + ' — ' + (nombreChofer(D, x.c.choferId) || 'sin chofer') + ': ' + monedaDe(x.c)(x.d)),
    L.length > 25 ? '… y ' + (L.length - 25) + ' más' : '',
    '', 'Total: ' + pesos(ars) + (usd ? ' + ' + dolares(usd) : ''),
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
}
function topDeudores(D: any, hoy: string): string {
  const L = choferesActivos(D).map((d: any) => ({ d, x: deudaChofer(D, d.id, hoy) })).filter((y: any) => y.x.ars > 0 || y.x.usd > 0)
    .sort((a: any, b: any) => (b.x.ars - a.x.ars) || (b.x.usd - a.x.usd)).slice(0, 5);
  if (!L.length) return '✅ Ningún chofer debe plata.';
  return ['🔴 *Los que más deben*', '', ...L.map((y: any, i: number) => (i + 1) + '. ' + y.d.nombre + ': ' + lineaPesosDolares(y.x))].join('\n') +
    '\n\nEscribí *cuenta* y el nombre para ver el estado de cuenta.';
}
// --- Choferes atrasados (solo administrador) ---
// Desde cuándo se debe lo más viejo sin pagar de un contrato ('' si no se puede saber).
function contratoImpagoDesde(c: any, i: any, hoy: string): string {
  const vencen: { desde: string; monto: number }[] = [];
  if (c.tipo === 'alquiler') vencimientosAlquiler(c, hoy).forEach((v: any) => vencen.push({ desde: v.fecha, monto: v.monto }));
  else for (let n = 0; n < i.weeks; n++) {
    const f = sumarDias(c.inicio, n * 7);
    if (!c.registrarPagosDesde || f >= c.registrarPagosDesde) vencen.push({ desde: f, monto: +c.monto });
  }
  return desdeImpago(vencen, i.due - i.debt);
}
function adelantoImpagoDesde(d: any): string {
  const L = d.adelantos || [];
  return desdeImpago(L.filter((x: any) => +x.monto > 0).map((x: any) => ({ desde: x.vence || x.fecha || '', monto: +x.monto })),
    -L.filter((x: any) => +x.monto < 0).reduce((a: number, x: any) => a + +x.monto, 0));
}
// Lo que debe un chofer: los montos de siempre (deudaChofer) más los días de atraso y los autos. null si no debe.
function atrasoChofer(D: any, d: any, hoy: string): any {
  const total = deudaChofer(D, d.id, hoy);
  const ars = Math.max(0, total.ars), usd = Math.max(0, total.usd);
  if (!ars && !usd) return null;
  const contratos = D.todos.filter((c: any) => c.choferId === d.id && esContrato(c)).map((c: any) => ({ c, i: calc(D, c, hoy) }));
  const deben = contratos.filter((x: any) => x.i.debt > 0);
  const adelantos = Math.max(0, saldoAdelantos(D, d.id));
  const diasDesde = (f: string) => f ? Math.max(0, dias(f, hoy)) : 0;
  const diasAdelanto = adelantos ? diasDesde(adelantoImpagoDesde(d)) : 0;
  return {
    d, ars, usd, contratos, deben, adelantos, semAdelanto: Math.floor(diasAdelanto / 7),
    dias: Math.max(diasAdelanto, ...deben.map((x: any) => diasDesde(contratoImpagoDesde(x.c, x.i, hoy)))),
  };
}
function autosTexto(L: any[]): string { return L.map((x: any) => x.c.patente || descAuto(x.c)).filter(Boolean).join(' y '); }
const ATRASADOS_POR_PAGINA = 8;
// Un mensaje por chofer con su botón. Esto solo le responde a quien preguntó: al chofer no le llega nada.
function choferesAtrasados(D: any, hoy: string, pagina = 1): Salida[] {
  const L = choferesActivos(D).map((d: any) => atrasoChofer(D, d, hoy)).filter(Boolean)
    .sort((a: any, b: any) => (b.dias - a.dias) || (b.ars - a.ars) || (b.usd - a.usd));
  if (!L.length) return [txt('✅ Ningún chofer debe alquiler, cuotas ni adelantos.')];
  const paginas = Math.ceil(L.length / ATRASADOS_POR_PAGINA), p = Math.min(Math.max(1, pagina), paginas);
  const total = L.reduce((a: any, x: any) => ({ ars: a.ars + x.ars, usd: a.usd + x.usd }), { ars: 0, usd: 0 });
  const salidas: Salida[] = [txt(['⏰ *Choferes atrasados* (' + L.length + ')' + (paginas > 1 ? ' · página ' + p + ' de ' + paginas : ''),
    'Total: ' + lineaPesosDolares(total), 'Cuenta alquiler, cuotas y adelantos; multas, seguro y otras deudas van aparte.', '',
    PLANTILLA_RECORDATORIO ? 'Si tocás *Recordatorio*, se lo mando al chofer en ese momento. Si no tocás nada, no le llega nada.' : 'Tocá *Recordatorio* y te paso el mensaje listo para mandárselo vos.'].join('\n'))];
  for (const x of L.slice((p - 1) * ATRASADOS_POR_PAGINA, p * ATRASADOS_POR_PAGINA)) {
    const autos = autosTexto(x.contratos);
    salidas.push(botones('👤 *' + (x.d.nombre || 'Chofer sin nombre') + '*' + (autos ? ' — ' + autos : '') + '\nDebe ' + lineaPesosDolares(x) + ' · ' + (x.dias ? plural(x.dias, 'día') + ' de atraso' : 'sin días de atraso') + (x.d.tel ? '' : '\n📵 Sin teléfono cargado'),
      [{ id: idAccion({ a: 'recordar', d: x.d.id }), titulo: 'Recordatorio' }]));
  }
  if (p < paginas) salidas.push(botones('Hay más choferes atrasados.', [botonCmd('atrasados pagina ' + (p + 1), 'Ver más')]));
  return salidas;
}
// El mismo texto que arma la app, con los montos del bot.
function mensajeAtraso(x: any): string {
  const deTipo = (tipo: string) => x.deben.filter((y: any) => y.c.tipo === tipo);
  const late = (L: any[]) => Math.max(0, ...L.map((y: any) => y.i.late));
  const alq = deTipo('alquiler'), cuotas = deTipo('financiado');
  const alquiler = alq.reduce((a: number, y: any) => a + y.i.debt, 0);
  return textoRecordatorio({
    nombre: x.d.nombre, patente: autosTexto(cuotas.length ? cuotas : alq.length ? alq : x.contratos), financiado: cuotas.length > 0, registraPagos: true, portal: '',
    cuota: { debt: x.usd, late: late(cuotas) },
    t: { alquiler, adelantos: x.adelantos, ars: x.ars, late: Math.max(late(alq), x.semAdelanto), atraso: { alquiler: late(alq), adelantos: x.semAdelanto } },
  }, { money: pesos, moneyUSD: dolares, num1: (n: number) => (Math.round(n * 10) / 10).toLocaleString('es-AR') });
}
// Botones ya usados, para que un doble toque no le mande dos veces lo mismo al chofer.
const recordados = new Set<string>();
// El único lugar del bot que le escribe a un chofer. Se llega solo desde ejecutar(), al tocar el botón "Recordatorio".
async function mandarRecordatorio(D: any, a: any, hoy: string): Promise<Salida[]> {
  const d = chofer(D, a.d);
  if (!d) return [txt('No encontré el chofer. Puede que lo hayan borrado.')];
  const nombre = d.nombre || 'El chofer';
  const x = atrasoChofer(D, d, hoy);
  if (!x) return [txt('✅ ' + nombre + ' ya está al día. No le mandé ningún recordatorio.')];
  if (!String(d.tel || '').trim()) return [txt('📵 ' + nombre + ' no tiene teléfono cargado, así que no hay a dónde mandar el recordatorio. Cargalo en su ficha de la app y volvé a tocar el botón.')];
  const internacional = normalizarTelAR(d.tel), tel = internacional.replace(/\D/g, '');
  if (!internacional.startsWith('+') || tel.length < 10) return [txt('📵 El teléfono de ' + nombre + ' (' + d.tel + ') no parece completo. No mandé nada: corregilo en su ficha de la app y volvé a tocar el botón.')];
  const link = 'https://wa.me/' + tel + '?text=' + encodeURIComponent(mensajeAtraso(x));
  const debe = lineaPesosDolares(x);
  if (!PLANTILLA_RECORDATORIO) return [txt('💬 Recordatorio para *' + nombre + '* (debe ' + debe + '). Tocá el link y mandáselo desde tu WhatsApp:\n' + link + '\n\nYo no le mandé nada.')];
  const toque = d.id + ':' + a.ts;
  if (recordados.has(toque)) return [txt('Ese recordatorio ya se lo mandé a ' + nombre + ' 👍 Para mandarle otro, escribí *atrasados* de nuevo.')];
  recordados.add(toque);
  const auto = autosTexto(x.deben.length ? x.deben : x.contratos) || 'sin auto asignado';
  let error = '';
  try { error = await enviarPayload(tel, mensajePlantilla(PLANTILLA_RECORDATORIO, PLANTILLA_IDIOMA, [nombre.split(' ')[0], debe, auto])); }
  catch (e) {
    // Se cortó la conexión: pudo haber salido igual, así que se dice en vez de darlo por fallado.
    console.log('Recordatorio: se cortó la conexión:', String(e));
    recordados.delete(toque);
    return [txt('⚠️ Se cortó la conexión con WhatsApp y no sé si le llegó el recordatorio a ' + nombre + '. Fijate antes de mandarle otro.')];
  }
  if (error) {
    recordados.delete(toque);
    return [txt('⚠️ No se pudo mandar el recordatorio a ' + nombre + '. WhatsApp respondió: ' + recortar(error, 300) + '\n\nSi querés, mandáselo vos:\n' + link)];
  }
  return [txt('✅ Le mandé el recordatorio a ' + nombre + ' (' + internacional + '): debe ' + debe + '.\nWhatsApp lo aceptó, pero si ese número no tiene WhatsApp puede no llegarle.')];
}
function deudaDeAuto(D: any, c: any, hoy: string): string {
  if (!esContrato(c) || !c.choferId) return c.patente + ' no tiene un contrato activo, así que no genera deuda.';
  const i = calc(D, c, hoy), mon = monedaDe(c);
  if (c.tipo === 'financiado' && !c.registrarPagosEnApp) return c.patente + ' está financiado: los pagos se siguen en otra app, así que acá no se calcula deuda.';
  if (i.debt <= 0) return '✅ ' + c.patente + ' (' + nombreChofer(D, c.choferId) + ') está al día.';
  return [
    '🔴 *' + c.patente + '* — ' + nombreChofer(D, c.choferId),
    'Debe ' + mon(i.debt) + ' (' + semanas(i.late) + ' de ' + mon(c.monto) + ')',
    'Paga ' + losDias(c.inicio) + '. Pagó ' + mon(i.paid) + ' de ' + mon(i.due) + ' desde el ' + fecha(c.inicio) + '.',
    i.adelantoAplicado ? 'Se descontaron ' + mon(i.adelantoAplicado) + ' de semana adelantada.' : '',
  ].filter(Boolean).join('\n');
}
function estadoDeCuenta(D: any, d: any, hoy: string): string {
  const autos = D.cars.filter((c: any) => c.choferId === d.id);
  const deuda = deudaChofer(D, d.id, hoy);
  const garantia = desgloseDeposito(D.depositos.filter((x: any) => x.driverId === d.id));
  const adelantada = semanaAdelantadaDisponible(D, d.id, hoy);
  const pagos = D.payments.filter((p: any) => p.choferId === d.id).sort((a: any, b: any) => String(b.fecha).localeCompare(String(a.fecha))).slice(0, 5);
  return [
    '📄 *Estado de cuenta — ' + d.nombre + '*', '',
    ...autos.map((c: any) => 'Auto: ' + tituloAuto(c) + (esContrato(c) && c.monto ? ' · ' + monedaDe(c)(c.monto) + ' por semana' : '')),
    autos.length ? null : 'No tiene auto asignado.',
    'Deuda: ' + (deuda.ars || deuda.usd ? lineaPesosDolares(deuda) : 'al día ✅'),
    saldoAdelantos(D, d.id) ? 'Incluye adelantos pendientes por ' + pesos(saldoAdelantos(D, d.id)) : null,
    otrasDeudas(D, d.id, hoy) ? 'Incluye otras deudas (alquiler de contratos cerrados, daños…) por ' + pesos(otrasDeudas(D, d.id, hoy)) : null,
    'Depósito en garantía: ' + textoSaldoDeposito(garantia, pesos) + (d.depositoObjetivo ? (garantia.custodia < 0 ? ' · objetivo ' : ' de ') + pesos(d.depositoObjetivo) : ''),
    'Semana adelantada disponible: ' + pesos(adelantada),
    seguroPendiente(D, d.id) ? '🛡️ Seguro a pagar: ' + pesos(seguroPendiente(D, d.id)) : null,
    '', pagos.length ? 'Últimos pagos:' : 'Sin pagos registrados.',
    ...pagos.map((p: any) => '• ' + fechaCorta(p.fecha) + ' ' + montoDe(p) + (p.metodo ? ' (' + metodoLabel(p.metodo) + ')' : '') + (p.aCuenta ? ' · a cuenta' : '')),
  ].filter(l => l !== null).filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n');
}
function esperado(D: any, hoy: string): string {
  const lunes = lunesDe(hoy), domingo = sumarDias(lunes, 6);
  let espArs = 0, espUsd = 0;
  for (const c of D.cars.filter((x: any) => esContrato(x) && x.choferId && x.monto && x.inicio && x.inicio <= domingo)) {
    if (c.tipo === 'financiado') { if (!c.cuotas || calc(D, c, hoy).weeks < +c.cuotas || inicioCiclo(D, c, hoy) >= lunes) espUsd += +c.monto; }
    else espArs += +c.monto;
  }
  const cob = sumaPagos(pagosDe(D, lunes, hoy).filter((p: any) => p.tipo === 'alquiler' || p.tipo === 'cuota'));
  return [
    '📅 *Semana del ' + fechaCorta(lunes) + ' al ' + fechaCorta(domingo) + '*', '',
    'Alquileres: esperado ' + pesos(espArs) + ' · cobrado ' + pesos(cob.ars) + ' · falta ' + pesos(Math.max(0, espArs - cob.ars)),
    espUsd || cob.usd ? 'Cuotas: esperado ' + dolares(espUsd) + ' · cobrado ' + dolares(cob.usd) + ' · falta ' + dolares(Math.max(0, espUsd - cob.usd)) : '',
    '', 'Escribí *quien no pago* para ver quiénes faltan.',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
}
function financiados(D: any, hoy: string): string {
  const L = D.cars.filter((c: any) => c.tipo === 'financiado' && c.choferId);
  if (!L.length) return 'No hay autos financiados activos.';
  let saldoTotal = 0;
  const lineas = L.map((c: any) => {
    const i = calc(D, c, hoy); saldoTotal += i.saldo || 0;
    const pagos = c.registrarPagosEnApp ? (' · saldo ' + dolares(i.saldo || 0) + (i.debt > 0 ? ' · debe ' + dolares(i.debt) : ' · al día')) : ' · pagos en otra app';
    const kuotta = lineaKuotta(D, c);
    return '• ' + c.patente + ' ' + nombreChofer(D, c.choferId) + ': cuota ' + Math.min(i.weeks, +c.cuotas || i.weeks) + (c.cuotas ? ' de ' + c.cuotas : '') + pagos + (kuotta ? '\n   ' + kuotta : '');
  });
  return ['🤝 *Financiados* (' + L.length + ')', '', ...lineas, '', 'Saldo total a cobrar: ' + dolares(saldoTotal)].join('\n');
}
function tablero(D: any, hoy: string): string {
  const desde = sumarDias(hoy, -7);
  const L = D.cars.filter((c: any) => c.choferId && esContrato(c))
    .map((c: any): any => ({ ...filaTablero(c, rentabilidadAuto(D, c, hoy), desde, hoy), deuda: calc(D, c, hoy).debt })).sort(peorNetoPrimero);
  if (!L.length) return 'No hay autos trabajando.';
  // Los financiados van aparte: cobran en dólares y gastan en pesos, no se resta una cosa de la otra.
  const T = sumarNetos(L), aparte = L.filter((x: any) => x.neto == null), cuotas = aparte.reduce((a: number, x: any) => a + x.cobradoUSD, 0);
  return ['📋 *Tablero de los últimos 7 días* (peor neto primero)', '',
    ...L.map((x: any) => {
      const mon = monedaDe(x.c), cobrado = x.cobradoARS || x.cobradoUSD ? textoMonedas({ ars: x.cobradoARS, usd: x.cobradoUSD }, pesos, dolares) : mon(0);
      return '• *' + x.c.patente + '* ' + nombreChofer(D, x.c.choferId) + '\n   cobrado ' + cobrado + ' · gastos ' + pesos(x.gasto) + ' · ' + (x.neto == null ? INCOMPLETO : 'neto ' + dosMonedas(x.enUSD.neto, x.neto)) + (x.deuda > 0 ? ' · debe ' + mon(x.deuda) : '');
    }),
    '', T.n ? 'Neto de la semana: ' + dosMonedas(T.enUSD.neto, T.neto) + (T.enUSD.incompleto ? ' · ' + T.enUSD.incompleto : '') : null,
    aparte.length ? 'Financiados, aparte: cuotas ' + dolares(cuotas) + ' · gastos ' + pesos(aparte.reduce((a: number, x: any) => a + x.gasto, 0)) : null,
    notaSinDolar(D, T.enUSD.sinCotizacion > 0),
  ].filter(x => x !== null).join('\n');
}
function flota(D: any): string {
  const cuenta = (f: (c: any) => boolean) => D.cars.filter(f).length;
  return ['🚗 *Flota* (' + D.cars.length + ' autos activos)', '',
    '• Alquilados: ' + cuenta(c => c.tipo === 'alquiler'),
    '• Financiados: ' + cuenta(c => c.tipo === 'financiado'),
    '• Disponibles: ' + cuenta(c => c.tipo === 'disponible') + (cuenta(c => c.tipo === 'disponible' && c.reservado) ? ' (' + cuenta(c => c.tipo === 'disponible' && c.reservado) + ' reservados)' : ''),
    '• En taller: ' + cuenta(c => c.tipo === 'taller'),
    '• Vendidos: ' + D.todos.filter((c: any) => c.vendido).length,
    '', 'Escribí *libres* para ver los disponibles.',
  ].join('\n');
}
function libres(D: any, hoy: string): string {
  const L = D.cars.filter((c: any) => c.tipo === 'disponible')
    .sort((a: any, b: any) => String(a.disponibleDesde || hoy).localeCompare(String(b.disponibleDesde || hoy)));
  if (!L.length) return 'No hay autos disponibles, están todos asignados.';
  return ['🟢 *Disponibles* (' + L.length + ')', '', ...L.map((c: any) => {
    const parado = c.disponibleDesde ? dias(c.disponibleDesde, hoy) : null;
    return '• ' + tituloAuto(c) + '\n   ' + (+c.valorSemanal ? pesos(+c.valorSemanal) + ' por semana' : 'sin valor semanal cargado') +
      (parado != null ? ' · parado hace ' + plural(parado, 'día') : '') + (c.reservado ? ' · reservado' + (c.reservadoPara ? ' para ' + c.reservadoPara : '') : '');
  })].join('\n');
}
function historialAuto(D: any, c: any, hoy: string): string {
  const H = (c.historialChoferes || []).map((h: any) => Object.assign({}, h, { desde: desdeReal(c, h) })).reverse(); // con el inicio real del contrato
  if (!H.length) return c.patente + ' no tiene historial de choferes cargado.';
  return ['🕓 *Choferes de ' + c.patente + '*', '', ...H.map((h: any) =>
    '• ' + (nombreChofer(D, h.choferId) || 'Chofer eliminado') + ': ' + fecha(h.desde) + ' → ' + (h.hasta ? fecha(h.hasta) : 'hoy') + ' (' + plural(dias(h.desde, h.hasta || hoy), 'día') + ')',
  )].join('\n');
}
function rankingPuntualidad(D: any, hoy: string): string {
  const L = choferesActivos(D).map((d: any) => ({ d, s: puntualidad(D, d.id, hoy) })).filter((x: any) => x.s != null).sort((a: any, b: any) => b.s - a.s);
  if (!L.length) return 'Todavía no hay datos de puntualidad.';
  const linea = (x: any) => '• ' + x.d.nombre + ': ' + x.s + '/100';
  if (L.length <= 10) return ['⏱️ *Puntualidad* (100 = siempre al día)', '', ...L.map(linea)].join('\n');
  return ['⏱️ *Puntualidad* (100 = siempre al día)', '', 'Más puntuales:', ...L.slice(0, 5).map(linea), '', 'Menos puntuales:', ...L.slice(-5).reverse().map(linea)].join('\n');
}
function vencimientos(D: any, hoy: string, horizonte: number, c?: any): string {
  const L = vencimientosDe(c ? [c] : D.cars, hoy, c ? 3650 : horizonte);
  if (!L.length) return c ? c.patente + ' no tiene vencimientos cargados.' : '✅ No hay vencimientos en los próximos ' + horizonte + ' días.';
  const icono = (d: number) => d < 0 ? '🔴' : d <= AVISO_WARN ? '🟡' : '⚪';
  return ['📅 *Vencimientos' + (c ? ' de ' + c.patente : ' (próximos ' + horizonte + ' días)') + '*\n',
    ...L.slice(0, 40).map((x: any) => icono(x.d) + ' ' + (c ? '' : x.c.patente + ' ') + x.label + ': ' + fecha(x.fecha) + ' (' + textoDias(x.d) + ')'),
    L.length > 40 ? '… y ' + (L.length - 40) + ' más' : '',
    c ? '' : '\nPara marcar uno renovado: *vtv AB123CD 15/03/2027*',
  ].filter(Boolean).join('\n');
}
function serviceFlota(D: any, hoy: string): string {
  const L: any[] = [];
  for (const c of D.cars) for (const x of servicePendiente(c, hoy)) L.push(Object.assign({ c }, x));
  if (!L.length) return '✅ Ningún auto tiene service pendiente.';
  L.sort((a, b) => ORDEN_CLS[a.e.cls] - ORDEN_CLS[b.e.cls] || (a.e.restanteKm ?? 1e9) - (b.e.restanteKm ?? 1e9));
  const icono: Record<string, string> = { bad: '🔴', warn: '🟡', soft: '⚪' };
  return ['🔧 *Service pendientes*\n', ...L.slice(0, 40).map((x: any) => icono[x.e.cls] + ' ' + x.c.patente + ' ' + (x.p.label || x.p.item) + ': ' + textoRestante(x.e)),
    L.length > 40 ? '… y ' + (L.length - 40) + ' más' : '',
    '\nPara cargar uno hecho: *service AB123CD aceite km 123456 45000*'].filter(Boolean).join('\n');
}
function serviceAuto(c: any, hoy: string): string {
  const plan = (c.mantenimientoPlan || []).filter((p: any) => p.intervaloKm || p.intervaloMeses);
  if (!plan.length) return c.patente + ' no tiene plan de mantenimiento cargado.';
  const icono: Record<string, string> = { bad: '🔴', warn: '🟡', soft: '⚪', ok: '🟢' };
  return ['🔧 *Service de ' + c.patente + '*' + (c.km ? ' (' + num(+c.km) + ' km)' : ''), '',
    ...plan.map((p: any) => ({ p, e: estadoPlanItem(c, p, hoy) })).sort((a: any, b: any) => ORDEN_CLS[a.e.cls] - ORDEN_CLS[b.e.cls])
      .map((x: any) => icono[x.e.cls] + ' ' + (x.p.label || x.p.item) + ': ' + textoRestante(x.e) + (x.p.ultimaFecha ? ' (último ' + fecha(x.p.ultimaFecha) + ')' : '')),
  ].join('\n');
}
function gastosMes(D: any, hoy: string): string {
  const desde = hoy.slice(0, 8) + '01';
  const L = gastosDe(D, desde, hoy);
  const ant = gastosDe(D, sumarMeses(desde, -1), sumarDias(desde, -1)).reduce((a, g) => a + g.costo, 0);
  if (!L.length) return '🧾 No hay gastos cargados este mes.';
  const porCat: Record<string, number> = {};
  L.forEach(g => { porCat[g.cat] = (porCat[g.cat] || 0) + g.costo; });
  const total = L.reduce((a, g) => a + g.costo, 0);
  const label = (k: string) => k === 'mantenimiento' ? 'Mantenimiento (service)' : GASTO_LABEL[k] || k;
  return ['🧾 *Gastos de ' + MESES[+hoy.slice(5, 7) - 1] + '* — ' + pesos(total), '',
    ...Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => '• ' + label(k) + ': ' + pesos(v)),
    '', 'Mes pasado completo: ' + pesos(ant)].join('\n');
}
function gastosAuto(D: any, c: any, hoy: string): string {
  const r = rentabilidadAuto(D, c, hoy);
  const L = r.movimientos.filter((x: any) => x.clase === 'gasto' && x.fecha <= hoy).map((x: any) => ({ fecha: x.fecha, costo: x.monto, cat: x.cat, desc: x.texto }));
  // Los estimados que ya no cuentan se muestran, pero no están en las sumas de arriba.
  const sinSumar = D.gastos.filter((g: any) => g.carId === c.id && g.fecha <= hoy && D.reemplazos.has(g) && !esSeguroRecuperable(g))
    .map((g: any) => ({ fecha: g.fecha, costo: +g.costo || 0, cat: g.categoria, desc: g.descripcion || '', nota: D.reemplazos.get(g).duplicado ? ' (estimado repetido, no suma)' : ' (estimado reemplazado por el recibo, no suma)' }));
  const ult = L.concat(sinSumar).sort((a: any, b: any) => b.fecha.localeCompare(a.fecha)).slice(0, 6);
  return ['🧾 *Gastos de ' + c.patente + '*', '',
    'Este mes: ' + pesos(enPeriodo(r, hoy.slice(0, 8) + '01', hoy).gastos), 'En ' + hoy.slice(0, 4) + ': ' + pesos(enPeriodo(r, hoy.slice(0, 4) + '-01-01', hoy).gastos),
    ult.length ? '\nÚltimos:' : '\nNo tiene gastos cargados.',
    ...ult.map((g: any) => '• ' + fechaCorta(g.fecha) + ' ' + (g.desc || GASTO_LABEL[g.cat] || NOMBRE_CATEGORIA[g.cat as keyof typeof NOMBRE_CATEGORIA] || g.cat) + ': ' + pesos(g.costo) + (g.nota || '')),
  ].join('\n');
}
function rentabilidad(D: any, c: any, hoy: string): string {
  const r = rentabilidadAuto(D, c, hoy), mes = enPeriodo(r, hoy.slice(0, 8) + '01', hoy);
  const dudas = r.revisar.length ? ['', '⚠️ *Datos para revisar* (' + r.revisar.length + ')', ...r.revisar.slice(0, 6).map((x: any) => '• ' + x.texto), r.revisar.length > 6 ? '… y ' + (r.revisar.length - 6) + ' más: están en la app, en Reportes.' : null] : [];
  // En dólares con los pesos al lado. Con cuotas de por medio, cada parte en su moneda.
  const U = r.enUSD, dos = (x: any, k: string) => (r.incompleto ? pesos(x[k]) : dosMonedas(x.enUSD[k], x[k])), pct = (n: number) => String(n).replace('.', ',') + '%';
  const cobros = (x: any) => { const usd = x.usd || x.ingresosUSD; return usd ? textoMonedas({ ars: x.ingresos, usd }, pesos, dolares) : dos(x, 'ingresos'); };
  const recuperos = (x: any) => (x.recuperos ? ' · recuperado del chofer ' + dos(x, 'recuperos') : '');
  const falta = r.falta > 0 || U.falta > 0;
  const desde = r.desde ? 'Desde el ' + fecha(r.desde) : 'Desde que lo tenés';
  return ['📈 *Rentabilidad de ' + c.patente + '*' + (c.tipo === 'financiado' ? ' (financiado)' : ''), '',
    desde + ': ingresos ' + cobros(r) + recuperos(r) + ' · gastos ' + dos(r, 'gastos') + (r.neto == null ? '' : ' · *neto ' + dos(r, 'neto') + '*'),
    'Este mes: ingresos ' + cobros(mes) + recuperos(mes) + ' · gastos ' + dos(mes, 'gastos') + (mes.neto == null ? '' : ' · neto ' + dos(mes, 'neto')),
    r.promedio == null ? null : 'Neto por mes: ' + dos(r, 'promedio') + ' · últimos 6 meses ' + dos(r, 'promedio6'),
    r.roi == null && U.roi == null ? null : 'Invertiste ' + dos(r, 'invertido') + ' · retorno ' + (U.roi == null ? pct(r.roi) + ' en pesos' : pct(U.roi) + ' en dólares' + (r.roi == null ? '' : ' (' + pct(r.roi) + ' en pesos)')) + (falta ? ' · falta recuperar ' + dos(r, 'falta') : ''),
    lineaKuotta(D, c) || null,
    r.incompleto ? '*' + INCOMPLETO + '*' : 'Lo invertido: ' + textoPago(r) + '.',
    !r.incompleto && U.incompleto ? '⚠️ ' + capital(U.incompleto) + '.' : null,
    notaSinDolar(D, U.sinCotizacion > 0),
    r.deposito > 0 ? 'Depósito guardado (no es ingreso): ' + pesos(r.deposito) : null,
    ...dudas,
  ].filter(x => x !== null).join('\n');
}
function rankingRentabilidad(D: any, hoy: string): string {
  const todos = D.cars.map((c: any) => { const r = rentabilidadAuto(D, c, hoy); return { c, neto: r.neto, enUSD: r.enUSD, mes: enPeriodo(r, hoy.slice(0, 8) + '01', hoy), dudas: r.revisar.length }; });
  if (!todos.length) return 'No hay autos para comparar.';
  // Se comparan en dólares. Los que no se pudieron convertir van aparte; si no se pudo ninguno, se comparan en pesos.
  const conNeto = todos.filter((x: any) => x.neto != null).sort(compararNetos), sin = todos.filter((x: any) => x.neto == null);
  const enUSD = conNeto.filter((x: any) => x.enUSD.neto != null), L = enUSD.length ? enUSD : conNeto, sinUSD = enUSD.length ? conNeto.slice(enUSD.length) : [];
  const linea = (x: any, i: number) => (i + 1) + '. ' + x.c.patente + ' ' + descAuto(x.c) + ': ' + dosMonedas(x.enUSD.neto, x.neto) + ' (este mes ' + dosMonedas(x.mes.enUSD.neto, x.mes.neto) + ')' + (x.dudas ? ' ⚠️' : '');
  const pie = [sinUSD.length ? '\nSin comparar:\n' + sinUSD.map((x: any) => '• ' + x.c.patente + ': ' + pesos(x.neto) + ', ' + x.enUSD.incompleto).join('\n') : null, notaSinDolar(D, conNeto.length > enUSD.length), sin.length ? '\n' + sin.map((x: any) => x.c.patente).join(', ') + ': ' + INCOMPLETO : null, L.some((x: any) => x.dudas) ? '\n⚠️ Tiene datos para revisar: escribí *rentabilidad* y la patente.' : null].filter(x => x !== null);
  const titulo = '🏆 *Rentabilidad neta por auto* (desde la compra' + (enUSD.length ? ', en dólares' : ', en pesos') + ')';
  if (L.length <= 8) return [titulo, '', ...L.map(linea), ...pie].join('\n');
  return [titulo, '', 'Los mejores:', ...L.slice(0, 4).map(linea), '', 'Los peores:',
    ...L.slice(-4).reverse().map((x: any, i: number) => linea(x, L.length - 1 - i)), ...pie].join('\n');
}
function stock(D: any): string {
  if (!D.repuestos.length) return '📦 No hay repuestos cargados en el stock.';
  const L = stockBajo(D);
  if (!L.length) return '✅ Todos los repuestos están por encima del mínimo.';
  return ['📦 *Repuestos bajo mínimo* (' + L.length + ')', '', ...L.map((r: any) => '• ' + r.nombre + ': ' + ((+r.stockActual || 0) === 1 ? 'queda ' : 'quedan ') + num(+r.stockActual || 0) + ' ' + unidad(r, +r.stockActual || 0) + ' (mínimo ' + num(+r.stockMinimo || 0) + ')'),
    '', 'Escribí *lista de compra* para verlos por proveedor.'].join('\n');
}
function listaDeCompra(D: any): string {
  const L = stockBajo(D);
  if (!L.length) return '✅ No hay nada para comprar: todo está por encima del mínimo.';
  const grupos: Record<string, any[]> = {};
  L.forEach((r: any) => { const k = r.proveedorId || ''; (grupos[k] = grupos[k] || []).push(r); });
  const nombreProv = (k: string) => k ? ((D.proveedores.find((p: any) => p.id === k) || {}).nombre || 'Proveedor') : 'Sin proveedor asignado';
  const salida = ['🛒 *Lista de compra*'];
  Object.keys(grupos).sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || nombreProv(a).localeCompare(nombreProv(b))).forEach(k => {
    salida.push('', '*' + nombreProv(k) + '*');
    grupos[k].forEach((r: any) => {
      const n = Math.max((+r.stockMinimo || 0) - (+r.stockActual || 0), 0) || 1;
      salida.push('• ' + r.nombre + ': ' + num(n) + ' ' + unidad(r, n));
    });
  });
  return salida.join('\n');
}
function multas(D: any): string {
  const m = D.multas.filter((x: any) => x.estado === 'pendiente' || x.estado === 'vencida').sort((a: any, b: any) => String(b.fecha).localeCompare(String(a.fecha)));
  if (!m.length) return '✅ No hay multas pendientes.';
  const total = m.reduce((a: number, x: any) => a + (+x.monto || 0), 0);
  return ['🚨 *Multas pendientes* (' + m.length + ') — ' + pesos(total), '', ...m.slice(0, 20).map((x: any) => {
    const c = D.todos.find((k: any) => k.id === x.carId);
    return '• ' + (c ? c.patente : 'auto') + ': ' + pesos(+x.monto) + ' (' + fecha(x.fecha) + ')' + (nombreChofer(D, x.choferId) ? ' — ' + nombreChofer(D, x.choferId) : '');
  })].join('\n');
}
function taller(D: any, hoy: string): string {
  const L = D.cars.filter((c: any) => c.tipo === 'taller');
  if (!L.length) return '✅ No hay autos en el taller.';
  return ['🔧 *En taller* (' + L.length + ')', '', ...L.map((c: any) => {
    const h = (c.historialTaller || []).filter((x: any) => !x.hasta).slice(-1)[0];
    return '• ' + tituloAuto(c) + (h ? ' · hace ' + plural(dias(h.desde, hoy), 'día') : '');
  })].join('\n');
}
const PALABRAS_COMANDO = new Set(['buscar', 'busca', 'busco', 'encontrar', 'flota', 'numero', 'nro', 'vencimientos', 'vencimiento', 'venc', 'service', 'mantenimiento', 'gastos', 'gasto', 'historial', 'rentabilidad', 'ganancia', 'doc', 'docs', 'documento', 'documentos', 'deudas', 'dueda', 'debe', 'deben', 'cuanto', 'me', 'mi', 'le', 'lo', 'ver', 'mostrame', 'pasame', 'dame', 'info', 'datos', 'decime', 'sobre', 'cual', 'es', 'tiene', 'tengo']);
function buscarAutosPorTexto(D: any, t: string): any[] {
  const quiereFlota = /\b(flota|numero|nro)\b/.test(t);
  const palabras = sinAcentos(t).split(/[^a-z0-9]+/).filter(w => w.length >= 2 && !PALABRAS_VACIAS.has(w) && !PALABRAS_COMANDO.has(w) && (quiereFlota || !/^\d+$/.test(w)));
  if (!palabras.length) return [];
  return D.cars.filter((c: any) => {
    const campos = [c.marca, c.modelo, c.color, c.numeroFlota, ...(c.tags || [])].map(x => sinAcentos(x == null ? '' : String(x)));
    return palabras.every(w => campos.some(x => x && (x === w || x.split(/\s+/).includes(w) || (w.length >= 4 && x.includes(w)))));
  });
}
function autoUnicoPorTexto(D: any, t: string): any {
  const L = buscarAutosPorTexto(D, t);
  return L.length === 1 ? L[0] : null;
}

async function fichaAuto(D: any, c: any, hoy: string): Promise<Salida[]> {
  await dolarParaKuotta(D, [c], hoy);
  const d = chofer(D, c.choferId), mon = monedaDe(c);
  const pagos = D.payments.filter((p: any) => p.carId === c.id).sort((a: any, b: any) => String(b.fecha).localeCompare(String(a.fecha)));
  const i = calc(D, c, hoy);
  const seguro = c.seguro ? vs(c.seguro, hoy) : null;
  const serv = servicePendiente(c, hoy)[0];
  const venc = vencimientosDe([c], hoy, AVISO_SOFT).filter(x => x.k !== 'seguro');
  const lineas = [
    '🚗 *' + (c.patente || 'Sin patente') + '*' + (descAuto(c) ? ' — ' + descAuto(c) : '') + (c.color ? ' ' + c.color : '') + (c.numeroFlota ? ' · flota ' + c.numeroFlota : '') + '\n',
    'Estado: ' + (TIPOS[c.tipo] || c.tipo || '-') + (esContrato(c) && c.monto ? ' · ' + mon(c.monto) + ' por semana' : (+c.valorSemanal ? ' · valor ' + pesos(+c.valorSemanal) + ' por semana' : '')),
    c.tipo === 'disponible' && c.disponibleDesde ? 'Parado hace ' + plural(dias(c.disponibleDesde, hoy), 'día') : '',
    'Chofer: ' + (d ? d.nombre + (d.tel ? ' (' + d.tel + ')' : '') : 'sin chofer'),
    c.tipo === 'financiado' && !c.registrarPagosEnApp ? 'Pagos: se siguen en otra app (acá no se calcula deuda)' : (esContrato(c) && c.choferId ? 'Deuda: ' + (i.debt > 0 ? mon(i.debt) + ' (' + semanas(i.late) + ')' : 'al día ✅') : ''),
    c.tipo === 'financiado' && c.cuotas ? 'Cuota ' + Math.min(i.weeks, +c.cuotas) + ' de ' + c.cuotas + (c.registrarPagosEnApp ? ' · saldo ' + dolares(i.saldo || 0) : '') : '',
    lineaKuotta(D, c),
    pagos.length ? 'Último pago: ' + montoDe(pagos[0]) + ' el ' + fecha(pagos[0].fecha) : 'Sin pagos registrados',
    c.km ? 'Kilometraje: ' + num(+c.km) + ' km' : '',
    c.seguro || c.aseguradora ? 'Seguro: ' + (c.aseguradora || 'aseguradora sin cargar') + (c.seguro ? ', vence ' + fecha(c.seguro) + ' (' + textoDias(seguro.d) + ')' : '') : '',
    serv ? 'Próximo service: ' + (serv.p.label || serv.p.item) + ' ' + textoRestante(serv.e) : '',
    venc.length ? '\nVencimientos cercanos:\n' + venc.map((x: any) => '• ' + x.label + ': ' + fecha(x.fecha) + ' (' + textoDias(x.d) + ')').join('\n') : '',
  ];
  return [
    txt(lineas.filter(Boolean).join('\n')),
    botones('¿Qué más querés ver de ' + c.patente + '?', [
      botonCmd('vencimientos ' + c.patente, 'Vencimientos'),
      botonCmd('gastos ' + c.patente, 'Gastos'),
      botonCmd('historial ' + c.patente, 'Choferes que tuvo'),
    ]),
  ];
}
function fichaChofer(D: any, d: any, hoy: string, u: Usuario): Salida[] {
  const autos = D.cars.filter((c: any) => c.choferId === d.id);
  const deuda = deudaChofer(D, d.id, hoy);
  const score = puntualidad(D, d.id, hoy);
  const lic = d.licVenc ? vs(d.licVenc, hoy) : null;
  const lineas = [
    '👤 *' + d.nombre + '*' + (d.inactivo ? ' (inactivo)' : '') + (d.prospecto ? ' (prospecto)' : ''), '',
    d.tel ? 'Tel: ' + d.tel : 'Sin teléfono cargado',
    d.tel ? 'Chat: ' + waLink(d.tel) : '',
    autos.length ? autos.map((c: any) => 'Auto: ' + tituloAuto(c) + (esContrato(c) && c.monto ? ' · ' + monedaDe(c)(c.monto) + ' por semana' : '')).join('\n') : 'Sin auto asignado',
    'Deuda: ' + (deuda.ars || deuda.usd ? lineaPesosDolares(deuda) : 'al día ✅'),
    seguroPendiente(D, d.id) ? 'Seguro a pagar: ' + pesos(seguroPendiente(D, d.id)) : '',
    score != null ? 'Puntualidad: ' + score + '/100' : '',
    d.licVenc ? 'Licencia: vence ' + fecha(d.licVenc) + ' (' + textoDias(lic.d) + ')' + (d.tipoLicencia ? ' · ' + d.tipoLicencia : '') : 'Licencia: sin vencimiento cargado',
  ];
  const bs = [botonCmd('cuenta #' + d.id, 'Estado de cuenta'), botonCmd('portal #' + d.id, 'Link del portal')];
  return [txt(lineas.filter(Boolean).join('\n')), botones('¿Qué más querés de ' + d.nombre.split(' ')[0] + '?', bs)];
}
function linkPortal(d: any): string {
  if (!d.portalToken) return d.nombre + ' todavía no tiene link del portal. Generalo desde su ficha en la app (Portal del chofer → Generar link).';
  if (d.portalDesactivado) return 'El acceso al portal de ' + d.nombre + ' está desactivado. Reactivalo desde su ficha en la app.';
  const url = APP_URL + '#/portal/' + d.id + '/' + d.portalToken;
  const msg = 'Hola ' + (d.nombre || '').split(' ')[0] + ', acá podés ver tu estado de cuenta: ' + url;
  return '🔗 *Portal de ' + d.nombre + '*\n' + url + (d.tel ? '\n\nMandáselo con un toque:\n' + waLink(d.tel, msg) : '');
}
async function salidaArchivo(f: any, titulo: string, nombre: string): Promise<Salida> {
  if (f.link) return txt(titulo + ': ' + f.link);
  const link = await linkFirmado(f.id);
  const esImagen = String(f.type || '').startsWith('image/');
  return { tipo: 'media', clase: esImagen ? 'image' : 'document', link, caption: titulo + (f.fecha ? ' · ' + fecha(f.fecha) : ''), nombre: f.name || nombre };
}
async function mandarDocumento(D: any, c: any, t: string): Promise<Salida[]> {
  const files = (c.files || []).slice();
  const cat = buscarCat(sinPatente(t, c), DOC_CATS);
  const labelCat = (k: string) => (DOC_CATS.find(x => x[0] === k) || [0, k === 'otro' ? 'Otro' : k])[1] as string;
  if (!cat) {
    const cats = (Array.from(new Set(files.map((f: any) => f.cat))) as string[]).filter(k => DOC_CATS.some(x => x[0] === k));
    if (!cats.length) return [txt(c.patente + ' no tiene documentos ni fotos cargados.')];
    return [{
      tipo: 'lista', boton: 'Ver documentos', texto: '📄 Documentos de ' + c.patente + '. ¿Cuál te mando?',
      filas: cats.slice(0, 10).map(k => ({ id: 'cmd:doc ' + c.patente + ' ' + (DOC_CATS.find(x => x[0] === k) as any)[2][0], titulo: labelCat(k), desc: plural(files.filter((f: any) => f.cat === k).length, 'archivo') })),
    }];
  }
  const deCat = files.filter((f: any) => f.cat === cat[0]).sort((a: any, b: any) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
  if (!deCat.length) return [txt(c.patente + ' no tiene ' + cat[1].toLowerCase() + ' cargado' + (cat[0] === 'fotos' ? 's' : '') + '.')];
  const elegidos = cat[0] === 'fotos' ? deCat.slice(0, 3) : deCat.slice(0, 1);
  const out: Salida[] = [];
  for (const f of elegidos) out.push(await salidaArchivo(f, cat[1] + ' de ' + c.patente, cat[0] + '-' + c.patente + '.pdf'));
  if (cat[0] === 'fotos' && deCat.length > 3) out.push(txt('Te mandé las 3 más recientes de ' + deCat.length + '. El resto está en la ficha del auto en la app.'));
  return out;
}

/* ======================================================================
   Cargas: arman la confirmación. La escritura se hace en ejecutar().
   ====================================================================== */

function detectarMetodo(t: string): string { const m = buscarCat(t, METODOS); return m ? m[0] : ''; }

function prepararCobro(u: Usuario, D: any, t: string, hoy: string, mediaId?: string): Salida[] {
  if (!puede(u, 'cobrar')) return [txt(sinPermiso())];
  const esSeguro = /\bseguro\b/.test(t);
  const f = leerFecha(t, hoy), fechaPago = f ? f.fecha : hoy;
  // Con la patente, el nombre (si lo escribió) dice de cuál de los que tuvieron ese auto es el pago. Sin patente, el
  // nombre dice de qué contrato es: el actual o uno ya cerrado.
  const c = buscarAuto(D, t) || buscarAuto(D, t, true);
  const nombrados = c ? buscarChoferes(D, sinPatente(t, c), quienesTuvieron(D, c)) : buscarChoferes(D, t, choferesQuePagan(D, fechaPago, hoy));
  const quien = nombrados.length === 1 ? nombrados[0] : null;
  const contratos: Contrato[] = c ? [{ c }] : quien ? contratosDe(D, quien, fechaPago, hoy, esSeguro) : [];
  if (!contratos.length) return [txt('¿De qué auto es el cobro? Escribilo con la patente, por ejemplo: *cobré 100000 AB123CD*')];
  const resto = quitar(sinPatente(t, c), f?.texto);
  const nums = leerNumeros(resto).filter(n => !n.km);
  if (!nums.length) return [txt('Me faltó el monto. Por ejemplo: *cobré 100000 ' + contratos[0].c.patente + '*')];
  const monto = nums[0].valor;
  if (monto <= 0) return [txt('El monto tiene que ser mayor a cero.')];
  if (fechaPago > hoy) return [txt('La fecha del cobro no puede ser futura (' + fecha(fechaPago) + ').')];
  const metodo = detectarMetodo(resto) || metodoPreferido(D, quien ? quien.id : contratos[0].c.choferId) || 'efectivo';
  const aCuenta = /\ba cuenta\b/.test(t), parcial = /\bparcial\b/.test(t);
  const x = { monto, fecha: fechaPago, metodo, seguro: esSeguro, aCuenta, parcial };
  const campos = { i: uid(), ...(mediaId ? { md: mediaId } : {}) };
  if (contratos.length > 1) return [listaContratosCobro(D, x, contratos, campos)];
  return [proponerCobro(D, contratos[0].c, x, hoy, campos, { h: contratos[0].t ? codigoTramo(contratos[0].t.ref) : '', quien: quien ? quien.id : '' })];
}

/* ---------- De qué contrato es un cobro (las reglas están en _shared/imputacion-cierre.js, las mismas de la app) ---------- */
type Contrato = { c: any; t?: any }; // `t`: el tramo, si es un contrato ya cerrado; sin él, el que tiene el auto hoy
function datosCobro(D: any, hoy: string): any { return { drivers: D.drivers, payments: D.payments, hoy }; }
function quienesTuvieron(D: any, c: any): any[] {
  const ids = new Set([c.choferId].concat(tramosCerrados(c).map((t: any) => t.choferId)));
  return D.drivers.filter((d: any) => ids.has(d.id));
}
// Los activos y los que ya devolvieron el auto (aunque estén inactivos) y todavía deben o lo tenían ese día.
function choferesQuePagan(D: any, dia: string, hoy: string): any[] {
  const activos = new Set(choferesActivos(D));
  return D.drivers.filter((d: any) => activos.has(d) || contratosCerradosDe({ cars: D.todos, choferId: d.id, fecha: dia, ...datosCobro(D, hoy) }).length);
}
function contratosDe(D: any, d: any, dia: string, hoy: string, soloActivos = false): Contrato[] {
  const activos = D.cars.filter((c: any) => c.choferId === d.id && esContrato(c));
  return soloActivos ? activos.map((c: any) => ({ c })) : contratosDelPago({ activos, cars: D.todos, choferId: d.id, fecha: dia, ...datosCobro(D, hoy) });
}
function filaContrato(D: any, x: any, k: Contrato, campos: any): { id: string; titulo: string; desc: string } {
  const h = k.t ? codigoTramo(k.t.ref) : DEL_ACTUAL;
  return {
    id: idAccion({ ...accionCobro('cc', x, k.c.id, campos.md), ...(campos.i ? { i: campos.i } : {}), h }, 200),
    titulo: nombreChofer(D, k.t ? k.t.choferId : k.c.choferId) || 'Chofer sin nombre',
    desc: k.t ? (k.c.patente || tituloAuto(k.c)) + ' · contrato cerrado ' + fecha(k.t.desde) + ' – ' + fecha(k.t.hasta) : tituloAuto(k.c) + ' · lo tiene hoy',
  };
}
function listaContratosCobro(D: any, x: any, L: Contrato[], campos: any, lineas: string[] = [], avisos: string[] = []): Salida {
  const A = L.length > 10 ? avisos.concat('Hay más contratos: si no está en la lista, mandalo de nuevo con el nombre del chofer.') : avisos;
  const texto = ['¿De quién es este pago?\n', '💵 ' + (x.moneda === 'USD' ? dolares(x.monto) : x.moneda ? pesos(x.monto) : num(x.monto)) + ' · ' + metodoLabel(x.metodo) + ' · ' + fecha(x.fecha), ...lineas,
    A.length ? '\n' + A.map(y => '⚠️ ' + y).join('\n') : ''].filter(Boolean).join('\n');
  return { tipo: 'lista', boton: 'Elegir contrato', texto, filas: L.slice(0, 10).map(k => filaContrato(D, x, k, campos)) };
}
/* Propone un cobro del auto `c`: al chofer que lo tiene hoy, a un contrato cerrado, o pregunta de quién es.
   `h`: lo que ya se eligió (el código del tramo o DEL_ACTUAL). `quien`: el id del chofer que pagó, si se sabe.
   `leido`: los datos salen de un comprobante, así que se revisan la moneda y los duplicados. */
function proponerCobro(D: any, c: any, x: any, hoy: string, campos: any, { h = '', quien = '', lineas = [], avisos = [], leido = false }: { h?: string; quien?: string; lineas?: string[]; avisos?: string[]; leido?: boolean } = {}): Salida {
  const conContrato = esContrato(c) && Boolean(c.choferId), A = avisos.slice();
  let tramo: any = null;
  if (h && h !== DEL_ACTUAL) {
    tramo = tramoDeCodigo(c, h);
    if (!tramo) return txt(c.patente + ' cambió desde la pregunta. No registré nada: mandá el cobro de nuevo.');
  } else if (!h && !x.seguro) {
    const r: any = destinoDelPago({ c, fecha: x.fecha, choferId: quien, conContrato, ...datosCobro(D, hoy) });
    if (r.va === 'preguntar') {
      const quedan = conContrato ? 9 : 10;
      if (r.tramos.length > quedan) A.push('Hay más contratos: si no está en la lista, mandalo de nuevo con el nombre del chofer.');
      return listaContratosCobro(D, x, r.tramos.slice(0, quedan).map((t: any) => ({ c, t })).concat(conContrato ? [{ c }] : []), campos, lineas, A);
    }
    if (r.va === 'cerrado') tramo = r.tramo;
    if (r.va === 'actual') {
      if (quien) h = DEL_ACTUAL;
      if (r.antes.length) A.push('El ' + fecha(x.fecha) + ' el auto lo tenía ' + r.antes.map((id: string) => nombreChofer(D, id) || 'otro chofer').join(' o ') + ': revisá que el pago sea de ' + nombreChofer(D, c.choferId) + '.');
      else if (!quien && r.otros.length) lineas = lineas.concat('Si es de ' + r.otros.map((t: any) => nombreChofer(D, t.choferId)).filter(Boolean).join(' o ') + ' (contrato cerrado), cancelá y mandalo con su nombre.');
    }
  }
  if (!tramo && !conContrato) return txt(c.patente + ' no tiene un contrato activo con chofer, así que no puedo registrarle un cobro.');
  const choferId = tramo ? tramo.choferId : c.choferId;
  if (leido) {
    // Lo leído está en la moneda del comprobante: no se registra como si fuera la del contrato.
    const enDolares = !tramo && c.tipo === 'financiado' && !x.seguro;
    if (x.moneda && (x.moneda === 'USD') !== enDolares) {
      const moneda = enDolares ? 'dólares' : 'pesos';
      return txt('💱 El comprobante es por ' + (enDolares ? pesos(x.monto) : dolares(x.monto)) + ', pero ' + (x.seguro ? 'el seguro' : 'el contrato') + ' de ' + c.patente + ' (' + nombreChofer(D, choferId) + ') se cobra en ' + moneda +
        '. No registré nada.\n\nMandá el archivo de nuevo con el monto en ' + moneda + ' escrito abajo: *cobré ' + (x.seguro ? 'seguro ' : '') + 'MONTO ' + c.patente + '*');
    }
    const pend = enDolares || x.seguro || tramo ? 0 : seguroPendiente(D, choferId);
    if (pend > 0 && Math.abs(x.monto - pend) < 1 && Math.abs(x.monto - (+c.monto || 0)) >= 1) A.push('Es justo lo que debe de seguro. Si es eso, cancelá y mandá el archivo con *cobré seguro ' + num(x.monto) + ' ' + c.patente + '*.');
  }
  const dup: any = leido || tramo ? buscarCobroDuplicado(cobrosCargados(D.payments, D.depositos), { monto: x.monto, fecha: x.fecha, choferId, ref: x.ref }) : null;
  if (dup) {
    const p: any = dup.pago, de = nombreChofer(D, p.choferId);
    A.push('*Posible duplicado:* ya hay un cobro ' + (dup.porRef ? 'con ese número de operación: ' : 'igual: ') + montoDe(p) + ' del ' + fecha(String(p.fecha || '').slice(0, 10)) + (de ? ' de ' + de : '') + '.');
  }
  const marcas = { ...campos, ...(dup ? { du: 1 } : {}) };
  if (tramo) return confirmarCobroCerrado(D, c, tramo, x, hoy, marcas, lineas, A);
  // `o`: quién lo tenía al preguntar, para no cargárselo a otro si el auto cambia de manos antes de confirmar.
  return confirmarCobro(D, c, x, hoy, { ...marcas, ...(h ? { h } : {}), o: String(c.choferId).slice(-8) }, lineas, A);
}
function planDeCobro(D: any, c: any, tramo: any, monto: number, hoy: string): any {
  return planImputacion({ driver: chofer(D, tramo.choferId), payments: D.payments, c, tramo, monto, hoy, fmt: pesos });
}
// La confirmación de un pago de un contrato ya cerrado: qué saldo baja, y que no toca al que tiene el auto hoy.
function confirmarCobroCerrado(D: any, c: any, tramo: any, x: any, hoy: string, campos: any, lineas: string[], avisos: string[]): Salida {
  const plan = planDeCobro(D, c, tramo, x.monto, hoy), A = plan.aviso ? avisos.concat(capital(plan.aviso)) : avisos;
  const texto = [
    '¿Registro este cobro?\n',
    '🚗 ' + c.patente + ' — ' + (nombreChofer(D, tramo.choferId) || 'Chofer sin nombre'),
    '📁 Contrato cerrado: ' + fecha(tramo.desde) + ' – ' + fecha(tramo.hasta),
    '💵 ' + pesos(x.monto) + ' · ' + metodoLabel(x.metodo) + ' · ' + fecha(x.fecha) + (x.aCuenta ? ' · a cuenta' : '') + (x.parcial ? ' · parcial' : ''),
    ...(campos.md ? ['📎 Con la foto como comprobante'] : []), ...lineas,
    plan.texto ? capital(plan.texto) + '.' : '',
    c.choferId && c.choferId !== tramo.choferId && plan.estado !== 'traspaso' ? 'No cambia la deuda de ' + nombreChofer(D, c.choferId) + ', que tiene el auto hoy.' : '',
    A.length ? '\n' + A.map(y => '⚠️ ' + y).join('\n') : '',
  ].filter(Boolean).join('\n');
  const a: any = { a: 'cobro', c: c.id, h: codigoTramo(tramo.ref), m: x.monto, f: x.fecha, me: x.metodo, ...campos };
  if (x.aCuenta) a.ac = 1; if (x.parcial) a.p = 1;
  return pedirConfirmacion(texto, a, 'Registrar');
}
// La confirmación de un cobro, escrito o leído de un comprobante. `campos` se suma a la acción del botón;
// `lineas` y `avisos`, al mensaje.
function confirmarCobro(D: any, c: any, x: any, hoy: string, campos: any, lineas: string[] = [], avisos: string[] = []): Salida {
  const adjunto = (campos.md ? ['📎 Con la foto como comprobante'] : []).concat(lineas);
  const alPie = avisos.length ? '\n' + avisos.map(y => '⚠️ ' + y).join('\n') : '';
  if (x.seguro) {
    const pend = seguroPendiente(D, c.choferId);
    const textoSeg = ['¿Registro este pago de seguro?\n', '🚗 ' + c.patente + ' — ' + nombreChofer(D, c.choferId),
      '🛡️ ' + pesos(x.monto) + ' · ' + metodoLabel(x.metodo) + ' · ' + fecha(x.fecha), ...adjunto,
      'Seguro pendiente: ' + pesos(pend) + ' → quedaría en ' + pesos(Math.max(0, pend - x.monto)), alPie].filter(Boolean).join('\n');
    return pedirConfirmacion(textoSeg, { a: 'cobro', t: 'seguro', c: c.id, m: x.monto, f: x.fecha, me: x.metodo, ...campos }, 'Registrar');
  }
  const mon = monedaDe(c);
  const i = calc(D, c, hoy);
  const esperado = +c.monto || 0;
  const raro = !x.parcial && !x.aCuenta && esperado && (x.monto > esperado * 1.5 || x.monto < esperado * 0.5);
  const texto = [
    '¿Registro este cobro?\n',
    '🚗 ' + c.patente + ' — ' + nombreChofer(D, c.choferId),
    '💵 ' + mon(x.monto) + ' · ' + metodoLabel(x.metodo) + ' · ' + fecha(x.fecha) + (x.aCuenta ? ' · a cuenta' : '') + (x.parcial ? ' · parcial' : ''),
    ...adjunto,
    i.debt > 0 ? 'Debe hoy: ' + mon(i.debt) + ' → quedaría en ' + mon(Math.max(0, i.debt - x.monto)) : 'Ya está al día: este pago cubre las semanas que vienen.',
    raro ? '\n⚠️ Es muy distinto a lo habitual (' + mon(esperado) + ' por semana). Si es a cuenta, mandalo con "a cuenta".' : '',
    alPie,
  ].filter(Boolean).join('\n');
  const a: any = { a: 'cobro', c: c.id, m: x.monto, f: x.fecha, me: x.metodo, ...campos };
  if (x.aCuenta) a.ac = 1; if (x.parcial) a.p = 1;
  return pedirConfirmacion(texto, a, 'Registrar');
}
// Saca del texto original (con acentos) la fecha que encontró leerFecha en el texto sin acentos.
function quitarFecha(s: string, f: { texto: string } | null): string {
  if (!f) return s;
  return s.replace(new RegExp(f.texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/manana/g, 'ma(?:ñ|n)ana').replace(/miercoles/g, 'mi(?:é|e)rcoles').replace(/sabado/g, 's(?:á|a)bado'), 'i'), ' ');
}
async function prepararGasto(u: Usuario, D: any, t: string, textoOriginal: string, hoy: string): Promise<Salida[]> {
  if (!puede(u, 'cargar')) return [txt(sinPermiso())];
  const c = buscarAuto(D, t);
  const f = leerFecha(t, hoy);
  let resto = quitar(sinPatente(t, c), f?.texto);
  const cat = buscarCat(resto, GASTO_CATS);
  const categoria = cat ? cat[0] : 'otro';
  const dia = f ? f.fecha : hoy;
  const per = c && esCategoriaFija(categoria) ? leerPeriodo(resto, dia) : null;
  if (per) resto = per.resto;
  const nums = leerNumeros(resto).filter(n => !n.km);
  if (!nums.length) return [txt('Me faltó el monto. Por ejemplo: *gasto 25000 aceite AB123CD*')];
  const monto = nums[0].valor;
  // La descripción es lo que queda del mensaje original sin el verbo, el monto, la patente ni la fecha.
  let desc = textoOriginal.replace(/^\s*(gasto|gasté|gaste|gastamos|pagué|pague|pagamos|compré|compre|compramos)(?=[\s:,]|$)[:,\s]*/i, '');
  if (c) desc = sinPatente(desc, c);
  desc = quitarFecha(desc, f);
  if (per) desc = leerPeriodo(desc, dia).resto;
  desc = desc.replace(/\$?\s*\d[\d.,]*\s*(k|mil|millones?)?\b/i, ' ').replace(/^\s*(de|en|por|para)\s+/i, '');
  desc = capital(limpiarEspacios(desc.replace(/\s+(de|en|por|para|al|del)\s*$/i, '')));
  if (f && f.fecha > hoy) return [txt('La fecha del gasto no puede ser futura.')];
  if (c) await cargarDolar(D, hoy);
  const raro = c ? avisoGastoRaro(D, { carId: c.id, categoria, fecha: dia, costo: monto }, per && per.mes, per && per.meses, hoy) : '';
  const texto = ['¿Registro este gasto?\n',
    '🧾 ' + pesos(monto) + ' · ' + (cat ? cat[1] : 'Otro gasto'),
    desc ? '📝 ' + desc : '',
    '🚗 ' + (c ? tituloAuto(c) : 'Gasto general (sin auto)'),
    '📅 ' + fecha(dia), per ? textoPeriodo(dia, per) : '', raro ? '\n⚠️ ' + raro : ''].filter(Boolean).join('\n');
  return [pedirConfirmacion(texto, { a: 'gasto', c: c ? c.id : '', m: monto, f: dia, k: categoria, n: recortar(desc, 90), i: uid(), ...(per && per.mes ? { mc: per.mes } : {}), ...(per && per.meses ? { mm: per.meses } : {}) }, 'Registrar')];
}
// A qué mes queda cargado un seguro o una patente. Si no lo escribió, es el de la fecha: se le dice cómo cambiarlo.
function textoPeriodo(dia: string, per: any): string {
  return '🗓️ Corresponde a ' + textoMeses(mesesDelGasto({ fecha: dia, mesCorresponde: per.mes, mesesCubre: per.meses })) +
    (per.mes || per.meses ? '' : '\n_Si es de otro mes, mandalo de nuevo con el mes (ej: "noviembre" o "2 meses")._');
}
function prepararKm(u: Usuario, D: any, t: string): Salida[] {
  if (!puede(u, 'cargar')) return [txt(sinPermiso())];
  const c = buscarAuto(D, t);
  if (!c) return [txt('¿De qué auto? Por ejemplo: *km AB123CD 123456*')];
  const nums = leerNumeros(sinPatente(t, c));
  if (!nums.length) return [txt('Me faltó el kilometraje. Por ejemplo: *km ' + c.patente + ' 123456*')];
  const km = Math.round(Math.max(...nums.map(n => n.valor)));
  const actual = +c.km || 0;
  if (km <= actual) return [txt('⚠️ ' + c.patente + ' ya tiene ' + num(actual) + ' km cargados. El kilometraje nuevo tiene que ser mayor.')];
  const salto = actual ? km - actual : 0;
  const texto = ['¿Actualizo el kilometraje?\n', '🚗 ' + tituloAuto(c), '🛣️ ' + (actual ? num(actual) + ' km → ' : '') + '*' + num(km) + ' km*',
    salto > 5000 ? '\n⚠️ Son ' + num(salto) + ' km más que lo último cargado. Revisá que esté bien.' : ''].filter(Boolean).join('\n');
  return [pedirConfirmacion(texto, { a: 'km', c: c.id, k: km }, 'Actualizar')];
}
function prepararRecordatorio(u: Usuario, t: string, textoOriginal: string, hoy: string): Salida[] {
  if (!puede(u, 'cargar')) return [txt(sinPermiso())];
  const f = leerFecha(t, hoy);
  let texto = textoOriginal.replace(/^\s*(recordame|recordá|recorda|recordar|recordatorio|acordate)(?=[\s:,]|$)[:,\s]*(que\s+)?/i, '');
  if (f) {
    const patron = f.texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/manana/g, 'ma(?:ñ|n)ana').replace(/miercoles/g, 'mi(?:é|e)rcoles').replace(/sabado/g, 's(?:á|a)bado').replace(/proximo/g, 'pr(?:ó|o)ximo');
    texto = texto.replace(new RegExp(patron, 'i'), ' ');
  }
  texto = capital(limpiarEspacios(texto.replace(/^\s*(que|de)\s+/i, '')));
  if (!texto) return [txt('¿Qué te recuerdo? Por ejemplo: *recordame el viernes llamar al gestor*')];
  const fechaRec = f ? f.fecha : hoy;
  return [pedirConfirmacion('¿Anoto este recordatorio?\n\n⏰ ' + texto + '\n📅 ' + DIAS_SEMANA[diaSemana(fechaRec)] + ' ' + fecha(fechaRec) + '\n\nLo vas a ver en la app, en Vencimientos.', { a: 'rec', n: recortar(texto, 150), f: fechaRec, i: uid() }, 'Anotar')];
}
function prepararStock(u: Usuario, D: any, t: string, hoy: string): Salida[] {
  if (!puede(u, 'cargar')) return [txt(sinPermiso())];
  if (!D.repuestos.length) return [txt('No hay repuestos cargados en el stock de la app.')];
  const c = buscarAuto(D, t);
  const resto = sinPatente(t, c);
  const nums = leerNumeros(resto);
  const cantidad = nums.length ? nums[0].valor : 1;
  if (cantidad <= 0) return [txt('La cantidad tiene que ser mayor a cero.')];
  const ignorar = new Set(['use', 'usamos', 'usaron', 'saque', 'sacamos', 'consumi', 'consumimos', 'descontar', 'descontame', 'litro', 'litros', 'lts', 'unidad', 'unidades', 'juego', 'juegos', 'kilo', 'kilos', 'kg', 'del', 'de', 'en', 'para', 'el', 'la', 'los', 'las', 'stock', 'auto']);
  const palabras = resto.split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !ignorar.has(w) && !/^\d/.test(w));
  // Desempata a favor del repuesto cuyo nombre empieza con lo buscado ("aceite" → "Aceite 5W30", no "Filtro de aceite").
  const puntaje = (r: any) => {
    const n = sinAcentos(r.nombre), primera = n.split(/[^a-z0-9]+/)[0];
    const coinciden = palabras.filter(w => n.includes(w) || n.includes(w.replace(/s$/, '')));
    return coinciden.length + (coinciden.some(w => primera === w || primera === w.replace(/s$/, '')) ? 0.5 : 0);
  };
  const L = D.repuestos.filter((r: any) => !r.inactivo).map((r: any) => ({ r, s: puntaje(r) })).filter((x: any) => x.s > 0);
  const max = Math.max(0, ...L.map((x: any) => x.s));
  const cand = L.filter((x: any) => x.s === max).map((x: any) => x.r);
  if (!cand.length) return [txt('No encontré ese repuesto. Los que tenés cargados son:\n' + D.repuestos.filter((r: any) => !r.inactivo).slice(0, 25).map((r: any) => '• ' + r.nombre).join('\n'))];
  const accion = (r: any) => ({ a: 'stock', r: r.id, q: cantidad, c: c ? c.id : '', f: hoy, i: uid() });
  if (cand.length > 1) {
    return [{
      tipo: 'lista', boton: 'Elegir repuesto', texto: 'Encontré varios repuestos. ¿Cuál usaste? Voy a descontar ' + num(cantidad) + (c ? ' en ' + c.patente : '') + '.',
      filas: cand.slice(0, 10).map((r: any) => ({ id: idAccion(accion(r), 200), titulo: r.nombre, desc: 'Quedan ' + num(+r.stockActual || 0) + ' ' + unidad(r, +r.stockActual || 0) })),
    }];
  }
  const r = cand[0], queda = (+r.stockActual || 0) - cantidad;
  const texto = ['¿Descuento del stock?\n', '📦 ' + num(cantidad) + ' ' + unidad(r, cantidad) + ' de ' + r.nombre,
    c ? '🚗 ' + tituloAuto(c) : '🚗 Sin auto',
    'Quedan ' + num(+r.stockActual || 0) + ' → ' + num(queda) + ' ' + unidad(r, queda) + (queda < 0 ? ' ⚠️ quedaría negativo' : queda <= (+r.stockMinimo || 0) ? ' ⚠️ bajo el mínimo' : '')].join('\n');
  return [pedirConfirmacion(texto, accion(r), 'Descontar')];
}
function semanasCorridas(c: any, hoy: string): number {
  if (c.tipo !== 'alquiler' || !c.inicio || !c.monto) return 0;
  const d = dias(c.inicio, hoy);
  return d < 0 ? 0 : Math.floor(d / 7) + 1;
}
function prepararValor(u: Usuario, D: any, t: string, hoy: string): Salida[] {
  if (!puede(u, 'contratos')) return [txt(sinPermiso())];
  const c = buscarAuto(D, t);
  if (!c) return [txt('¿De qué auto? Por ejemplo: *valor AB123CD 120000*')];
  if (c.tipo === 'financiado') return [txt(c.patente + ' está financiado: la cuota se cambia desde la app, en la solapa Contrato.')];
  const nums = leerNumeros(sinPatente(t, c)).filter(n => !n.km);
  if (!nums.length || nums[0].valor <= 0) return [txt('Me faltó el monto. Por ejemplo: *valor ' + c.patente + ' 120000*')];
  const nuevo = nums[0].valor;
  if (c.tipo !== 'alquiler') {
    return [pedirConfirmacion('¿Cambio el valor semanal de referencia?\n\n🚗 ' + tituloAuto(c) + '\n🏷️ ' + (+c.valorSemanal ? pesos(+c.valorSemanal) + ' → ' : '') + '*' + pesos(nuevo) + '* por semana\n\nSe va a proponer cuando le asignes un chofer.', { a: 'valor', c: c.id, m: nuevo, d: 0, i: uid() }, 'Cambiar')];
  }
  if (nuevo === +c.monto) return [txt(c.patente + ' ya tiene un alquiler de ' + pesos(nuevo) + ' por semana.')];
  const semanas = semanasCorridas(c, hoy);
  const texto = ['¿Cambio el alquiler semanal?\n', '🚗 ' + c.patente + ' — ' + nombreChofer(D, c.choferId), '🏷️ ' + pesos(+c.monto) + ' → *' + pesos(nuevo) + '* por semana',
    semanas ? '\n*Desde la próxima*: las ' + semanas + ' semanas ya corridas quedan con el valor anterior (la deuda de hoy no cambia).\n*Corregir todo*: recalcula todas las semanas con el valor nuevo; usalo solo si el monto estaba mal cargado.' : ''].filter(Boolean).join('\n');
  const base = { a: 'valor', c: c.id, m: nuevo, i: uid() };
  if (!semanas) return [pedirConfirmacion(texto, Object.assign({ d: 0 }, base), 'Cambiar')];
  return [botones(texto, [{ id: idAccion(Object.assign({ d: 1 }, base)), titulo: 'Desde la próxima' }, { id: idAccion(Object.assign({ d: 0 }, base)), titulo: 'Corregir todo' }, { id: 'no', titulo: 'Cancelar' }])];
}
function prepararAsignar(u: Usuario, D: any, t: string, hoy: string): Salida[] {
  if (!puede(u, 'contratos')) return [txt(sinPermiso())];
  const c = buscarAuto(D, t);
  if (!c) return [txt('¿Qué auto? Por ejemplo: *asignar AB123CD Juan*')];
  if (c.tipo === 'financiado') return [txt(c.patente + ' está financiado. Los cambios de chofer de un financiado se hacen desde la app.')];
  const resto = sinPatente(t, c);
  const ch = buscarChoferes(D, resto);
  if (!ch.length) return [txt('No encontré ese chofer. Escribí el nombre como está en la app, por ejemplo: *asignar ' + c.patente + ' Juan Pérez*')];
  if (ch.length > 1) return [txt('Encontré varios choferes:\n' + ch.slice(0, 10).map((d: any) => '• ' + d.nombre).join('\n') + '\n\nEscribí el nombre completo.')];
  const d = ch[0];
  if (c.choferId === d.id) return [txt(d.nombre + ' ya tiene asignado ' + c.patente + '.')];
  const nums = leerNumeros(resto).filter(n => !n.km);
  const monto = nums.length ? nums[0].valor : (+c.valorSemanal || +c.monto || 0);
  if (!monto) return [txt(c.patente + ' no tiene valor semanal cargado. Agregá el monto: *asignar ' + c.patente + ' ' + d.nombre.split(' ')[0] + ' 120000*')];
  const anterior = D.cars.find((x: any) => x.choferId === d.id && x.id !== c.id);
  const queda = (auto: any) => { const debe = alquilerAdeudado(D, auto, hoy); return debe > 0 ? ' Debe ' + pesos(debe) + ' de alquiler: queda anotado como deuda suya.' : ''; };
  const texto = ['¿Asigno el auto?\n', '🚗 ' + tituloAuto(c), '👤 ' + d.nombre, '🏷️ Alquiler de ' + pesos(monto) + ' por semana, desde hoy (' + DIAS_SEMANA[diaSemana(hoy)] + ')',
    c.choferId ? '\n⚠️ Hoy lo tiene ' + nombreChofer(D, c.choferId) + ': deja de tenerlo.' + queda(c) : '',
    anterior ? '⚠️ ' + d.nombre + ' tiene ' + anterior.patente + ': ese auto queda disponible.' + queda(anterior) : ''].filter(Boolean).join('\n');
  // `o`: quién lo tenía al preguntar, para no cerrarle el contrato a otro si cambió mientras tanto.
  return [pedirConfirmacion(texto, { a: 'asignar', c: c.id, d: d.id, m: monto, f: hoy, o: String(c.choferId || '').slice(-8) }, 'Asignar')];
}

/* ---------- Cerrar un contrato (las reglas están en _shared/cierre-contrato.js, las mismas de la app) ---------- */
function alquilerAdeudado(D: any, c: any, hoy: string): number {
  return esAlquilerVigente(c) ? deudaAlquiler(contratoVigente(c), D.payments, hoy).debt : 0;
}
function saldoFinal(D: any, c: any, hoy: string): any {
  const id = c.choferId, suyos = D.depositos.filter((x: any) => x.driverId === id), custodia = saldoDeDeposito(suyos);
  // Con otro auto alquilado no se sabe qué parte del depósito es de este contrato: se mira en la app.
  const conOtro = D.cars.some((x: any) => x.choferId === id && x.id !== c.id && esAlquilerVigente(x));
  return armarSaldo({
    fecha: hoy, alquiler: alquilerAdeudado(D, c, hoy),
    multas: D.multas.filter((m: any) => m.choferId === id && esMultaConDeuda(m)).reduce((a: number, m: any) => a + (+m.monto || 0), 0),
    adelantos: Math.max(0, saldoAdelantos(D, id)), seguro: seguroPendiente(D, id),
    otras: otrasSinEsteCierre(c, chofer(D, id), D.payments.filter((p: any) => p.choferId === id), hoy),
    deposito: conOtro ? 0 : aFavorDeposito(custodia), semanaAdelantada: semanaAdelantadaDisponible(D, id, hoy),
    avisoDeposito: conOtro && custodia > 0 ? 'tiene otro auto alquilado: el depósito se ve en su ficha' : custodia < 0 ? 'el depósito quedó en negativo: revisalo en la ficha del chofer' : '',
  });
}
// Cierra el contrato de `c`: primero anota el alquiler adeudado en el chofer que se va y después guarda el auto, los dos
// sin pisar cambios de otro lado. El cargo tiene un id fijo por contrato: repetirlo no lo duplica. Devuelve qué hizo.
async function cerrarAuto(u: Usuario, D: any, c: any, hoy: string, { inicioNuevo = '', armar = (x: any) => x } = {}): Promise<string> {
  const saliente = chofer(D, c.choferId), ref = refTramoAbierto(c);
  const op = { driver: saliente, pagos: D.payments, saldo: esAlquilerVigente(c) ? saldoFinal(D, c, hoy) : null, hoy, inicioNuevo, usuario: etiquetaUsuario(u) };
  const r: any = cerrarContrato(c, op);
  if (r.cargo) {
    const conCargo = (L: any[]) => (L || []).filter((x: any) => x.id !== r.cargo.id).concat([r.cargo]);
    if (!(await modificar('drivers', saliente.id, (x: any) => Object.assign({}, x, { cargosOtros: conCargo(x.cargosOtros) }), u))) throw new Error('no se pudo anotar la deuda de ' + saliente.nombre);
    await auditar(u, 'drivers', saliente.id);
    saliente.cargosOtros = conCargo(saliente.cargosOtros);
  }
  const ok = await modificar('cars', c.id, (x: any) => {
    const auto = Object.assign({}, x, { id: c.id });
    if (!sigueAbierto(auto, ref, c.choferId)) return null;
    const nuevo = armar(cerrarContrato(auto, op).auto); delete nuevo.id;
    return nuevo;
  }, u);
  if (!ok) throw new Error(c.patente + ' cambió mientras tanto');
  await auditar(u, 'cars', c.id);
  return r.cargo ? '\n' + saliente.nombre + ' quedó debiendo ' + pesos(r.cargo.monto) + ' de alquiler de ' + c.patente + ' (está en sus otras deudas).' : '';
}
function prepararService(u: Usuario, D: any, t: string, hoy: string): Salida[] {
  if (!puede(u, 'cargar')) return [txt(sinPermiso())];
  const c = buscarAuto(D, t);
  if (!c) return [txt('¿De qué auto? Por ejemplo: *service AB123CD aceite km 123456 45000*')];
  const resto = sinPatente(t, c);
  const item = buscarCat(resto, MANT_ITEMS);
  if (!item) return [txt('¿Qué se le hizo? Por ejemplo: *service ' + c.patente + ' aceite km 123456 45000*\nÍtems: aceite, filtro de aire, habitáculo, frenos, batería, correa, refrigerante, líquido de frenos, bujías, alineación, neumáticos, matafuegos.')];
  const f = leerFecha(resto, hoy);
  const nums = leerNumeros(quitar(resto, f?.texto));
  let km = 0, costo = 0;
  const conKm = nums.find(n => n.km);
  if (conKm) { km = conKm.valor; const otro = nums.find(n => n !== conKm); costo = otro ? otro.valor : 0; }
  else if (nums.length >= 2) { const orden = nums.slice().sort((a, b) => b.valor - a.valor); km = orden[0].valor; costo = orden[1].valor; }
  else if (nums.length === 1) {
    const actual = +c.km || 0;
    if (actual && Math.abs(nums[0].valor - actual) < 20000 && nums[0].valor >= 1000) km = nums[0].valor; else costo = nums[0].valor;
  }
  const plan = (c.mantenimientoPlan || []).find((p: any) => p.item === item[0]);
  const texto = ['¿Registro este service?\n', '🚗 ' + tituloAuto(c), '🔧 ' + ((plan && plan.label) || item[1]),
    '🛣️ ' + (km ? num(km) + ' km' : 'sin km (uso el último: ' + num(+c.km || 0) + ')'),
    '💲 ' + (costo ? pesos(costo) : 'sin costo'), '📅 ' + fecha(f ? f.fecha : hoy)].join('\n');
  return [pedirConfirmacion(texto, { a: 'service', c: c.id, k: item[0], km: Math.round(km), m: costo, f: f ? f.fecha : hoy, i: uid() }, 'Registrar')];
}
function prepararVencimiento(u: Usuario, D: any, t: string, hoy: string, venc: [string, string, string[]]): Salida[] {
  if (!puede(u, 'cargar')) return [txt(sinPermiso())];
  const c = buscarAuto(D, t);
  const f = leerFecha(sinPatente(t, c), hoy);
  if (!c || !f) return [txt('Para marcar un vencimiento renovado escribí el tipo, la patente y la nueva fecha. Por ejemplo: *vtv AB123CD 15/03/2027*')];
  const texto = ['¿Actualizo el vencimiento?\n', '🚗 ' + tituloAuto(c), '📅 ' + venc[1] + ': ' + (c[venc[0]] ? fecha(c[venc[0]]) + ' → ' : '') + '*' + fecha(f.fecha) + '*',
    f.fecha <= hoy ? '\n⚠️ La fecha nueva ya pasó. Revisá que esté bien.' : ''].filter(Boolean).join('\n');
  return [pedirConfirmacion(texto, { a: 'venc', c: c.id, k: venc[0], f: f.fecha }, 'Actualizar')];
}

/* ======================================================================
   Ejecutar una acción confirmada
   ====================================================================== */

async function ejecutar(u: Usuario, a: any): Promise<Salida[]> {
  if (!a || !a.a) return [txt('No entendí ese botón. Volvé a mandar el mensaje.')];
  if (a.ts && ahoraMin() - a.ts > CONFIRMACION_MINUTOS) return [txt('⌛ Esa confirmación venció. Mandá el mensaje de nuevo.')];
  const permiso = ['cobro', 'cc', 'cl'].includes(a.a) ? 'cobrar' : a.a === 'recordar' ? 'recordar' : (a.a === 'valor' || a.a === 'asignar') ? 'contratos' : a.a === 'deshacer' ? 'borrar' : 'cargar';
  if (!puede(u, permiso)) return [txt(sinPermiso())];
  const D = await cargar();
  const hoy = hoyAR();
  const c = a.c ? D.todos.find((x: any) => x.id === a.c) : null;
  if (a.c && !c) return [txt('No encontré el auto. Puede que lo hayan borrado.')];
  if (a.a === 'recordar') return await mandarRecordatorio(D, a, hoy);
  if (a.a === 'deshacer') return await deshacerCarga(u, D, String(a.i || ''));

  if (a.a === 'cobro') {
    // Los cobros leídos de un comprobante no llevan id propio: sale del archivo, igual que en los gastos.
    const id = idDeGasto(a);
    if (D.payments.some((p: any) => p.id === id)) return [txt('Ese cobro ya estaba registrado 👍')];
    const deCerrado = Boolean(a.h) && a.h !== DEL_ACTUAL, tramo = deCerrado ? tramoDeCodigo(c, a.h) : null;
    const otraVez = () => [confirmarComprobante(D, cobroDeAccion(a), c, a.md, hoy, [], undefined, a)];
    if (deCerrado && !tramo) return otraVez(); // avisa que el auto cambió
    if (!tramo) {
      if (!c.choferId || !esContrato(c)) return [txt(c.patente + ' ya no tiene contrato activo. No registré el cobro. Mandalo de nuevo si es del chofer que se fue.')];
      if (a.o && a.o !== String(c.choferId).slice(-8)) return [txt(c.patente + ' cambió de chofer desde la pregunta. No registré el cobro: mandalo de nuevo.')];
      // Un botón de antes, que no decía de quién es el pago: si hay dudas, se pregunta.
      if (!a.h && a.t !== 'seguro' && destinoDelPago({ c, fecha: a.f, conContrato: true, ...datosCobro(D, hoy) }).va !== 'actual') return otraVez();
    }
    const choferId = tramo ? tramo.choferId : c.choferId;
    // Si mientras tanto se cargó otro igual (por ejemplo, el mismo comprobante mandado dos veces), avisa y vuelve a preguntar.
    if ((!a.i || tramo) && !a.du && buscarCobroDuplicado(cobrosCargados(D.payments, D.depositos), { monto: a.m, fecha: a.f, choferId, ref: a.r })) return otraVez();
    const files: any[] = [];
    let avisoFoto = '';
    if (a.md) {
      try { const f = await subirMediaWhatsApp(a.md); files.push({ id: f.id, name: 'comprobante-' + c.patente + '-' + a.f + '.' + EXT[f.type], cat: 'comprobante', type: f.type, size: f.size, fecha: hoy }); }
      catch (e) { avisoFoto = '\n⚠️ No pude guardar la foto: ' + (e as Error).message; anotarFallo(u, 'No se pudo guardar la foto', e); }
    }
    const pago: any = { id, carId: c.id, choferId: c.choferId, fecha: a.f, monto: a.m, tipo: a.t === 'seguro' ? 'seguro' : c.tipo === 'alquiler' ? 'alquiler' : 'cuota', metodo: a.me || 'efectivo', parcial: Boolean(a.p), aCuenta: Boolean(a.ac), nota: ['Cargado por WhatsApp', a.r ? 'Op. ' + a.r : '', a.n ? 'de ' + a.n : ''].filter(Boolean).join(' · '), depositado: false, origen: 'whatsapp' };
    if (a.r) pago.comprobanteRef = a.r;
    if (files.length) pago.files = files;
    await conCotizacion(D, pago, hoy);
    const plan = tramo ? planDeCobro(D, c, tramo, a.m, hoy) : null; // con los datos de ahora, no con los de la pregunta
    if (plan) Object.assign(pago, camposCobroCerrado(tramo, plan));
    await guardar(u, 'payments', pago);
    D.payments.push(pago);
    if (plan) {
      const d = chofer(D, choferId), queda = plan.pendiente - plan.aplica;
      return [txt(['✅ Cobro registrado: ' + pesos(a.m) + ' de ' + (d ? d.nombre : 'el chofer') + ' (' + c.patente + '), del contrato cerrado ' + fecha(tramo.desde) + ' – ' + fecha(tramo.hasta) + '.',
        plan.texto ? capital(plan.texto) + '. ' + (queda > 0 ? 'Le queda debiendo ' + pesos(queda) + ' de ese saldo.' : 'Ese saldo quedó pago ✅') : '',
        plan.aviso ? '⚠️ ' + capital(plan.aviso) : '', files.length ? '📎 Comprobante guardado.' : ''].filter(Boolean).join('\n') + avisoFoto)];
    }
    if (a.t === 'seguro') {
      const pend = seguroPendiente(D, c.choferId);
      return [txt('✅ Pago de seguro registrado: ' + pesos(a.m) + ' de ' + nombreChofer(D, c.choferId) + ' (' + c.patente + ').\n' + (pend > 0 ? 'Todavía debe ' + pesos(pend) + ' de seguro.' : 'El seguro quedó al día ✅') + (files.length ? '\n📎 Comprobante guardado.' : '') + avisoFoto)];
    }
    const mon = monedaDe(c), deuda = calc(D, c, hoy).debt;
    const d = chofer(D, c.choferId);
    const aviso = d && d.tel ? '\n\nAvisale a ' + d.nombre.split(' ')[0] + ':\n' + waLink(d.tel, 'Hola ' + d.nombre.split(' ')[0] + ', te confirmamos que registramos tu pago de ' + mon(a.m) + ' del ' + fecha(a.f) + '. ¡Gracias!') : '';
    return [txt('✅ Cobro registrado: ' + mon(a.m) + ' de ' + (d ? d.nombre : 'el chofer') + ' (' + c.patente + ').\n' + (deuda > 0 ? 'Ahora debe ' + mon(deuda) + '.' : 'Quedó al día ✅') + (files.length ? '\n📎 Comprobante guardado.' : '') + avisoFoto + aviso)];
  }
  // Comprobante sin chofer claro: lo eligió en la lista, o pidió ver más.
  if (a.a === 'cc' && c) return [confirmarComprobante(D, cobroDeAccion(a), c, a.md, hoy, [], undefined, a)];
  if (a.a === 'cl') return [listaChoferesCobro(D, cobroDeAccion(a), a.md, hoy, a.o || 0)];
  if (a.a === 'gasto') {
    const id = idDeGasto(a);
    if (D.gastos.some((g: any) => g.id === id)) return [txt('Ese gasto ya estaba registrado 👍')];
    const g: any = { id, carId: a.c || '', categoria: a.k || 'otro', fecha: a.f, costo: a.m, km: a.q || '', proveedor: a.p || '', descripcion: a.n || '', sinFactura: false, reclamoSeguro: false, reclamoEstado: '', origen: 'whatsapp' };
    Object.assign(g, camposPeriodo(g, a.mc, a.mm));
    const aCargo = choferDelSeguro(c, g, hoy);
    if (aCargo) g.recuperaDe = aCargo;
    let avisoFoto = '';
    if (a.md) {
      try { const f = await subirMediaWhatsApp(a.md); g.files = [{ id: f.id, name: 'factura-' + (c && c.patente ? c.patente + '-' : '') + a.f + '.' + EXT[f.type], cat: 'factura', type: f.type, size: f.size, fecha: hoy }]; avisoFoto = '\n📎 Ticket guardado.'; }
      catch (e) { avisoFoto = '\n⚠️ No pude guardar la foto: ' + (e as Error).message; anotarFallo(u, 'No se pudo guardar la foto', e); }
    }
    await guardar(u, 'gastos', await conCotizacion(D, g, hoy));
    D.gastos.push(g); analizar(D);
    const reemplazados = D.gastos.filter((x: any) => D.reemplazos.has(x) && D.reemplazos.get(x).por === g);
    if (reemplazados.length) avisoFoto += '\n🔁 Reemplaza el estimado de ' + reemplazados.map((x: any) => textoMeses(mesesDelGasto(x))).filter((x: string, i: number, L: string[]) => L.indexOf(x) === i).join(', ') + '.';
    D.cargos.filter((x: any) => x.id === g.id && esSeguroRecuperable(x)).forEach((x: any) => { avisoFoto += '\n🛡️ Se le cobra a ' + (nombreChofer(D, x.recuperaDe) || 'su chofer') + ': ' + pesos(+x.costo) + '.'; });
    const listo ='✅ Gasto registrado: ' + pesos(a.m) + ' (' + (GASTO_LABEL[g.categoria] || 'Otro gasto') + ')' + (c ? ' en ' + (c.patente || tituloAuto(c)) : ' como gasto general') + '.' + avisoFoto;
    const kmActual = c ? +c.km || 0 : 0;
    if (!c || !a.q || a.q <= kmActual) return [txt(listo)];
    return [botones(listo + '\n\n🛣️ ¿Actualizo también el kilometraje? ' + (kmActual ? num(kmActual) + ' km → ' : '') + '*' + num(a.q) + ' km*' +
      (kmActual && a.q - kmActual > 5000 ? '\n⚠️ Son ' + num(a.q - kmActual) + ' km más que lo último cargado. Revisá que esté bien.' : ''), [{ id: idAccion({ a: 'km', c: c.id, k: a.q }), titulo: 'Actualizar km' }])];
  }
  // Foto de un ticket sin patente: eligió el auto en la lista, o pidió ver más autos.
  if (a.a === 'ga') { await cargarDolar(D, hoy); return [confirmarGastoFoto(D, gastoDeAccion(a), c, a.md, hoy)]; }
  if (a.a === 'gl') return [listaAutosGasto(D, gastoDeAccion(a), a.md, a.o || 0)];
  if (a.a === 'km') {
    if ((+c.km || 0) >= a.k) return [txt(c.patente + ' ya tiene ' + num(+c.km) + ' km. No hice cambios.')];
    await guardar(u, 'cars', Object.assign({}, c, { km: a.k, kmHistorial: (c.kmHistorial || []).concat([{ fecha: hoy, km: a.k }]) }));
    return [txt('✅ ' + c.patente + ': ' + num(a.k) + ' km.' + avisoServiceKm(Object.assign({}, c, { km: a.k }), hoy))];
  }
  if (a.a === 'rec') {
    if (D.recordatorios.some((r: any) => r.id === a.i)) return [txt('Ese recordatorio ya estaba anotado 👍')];
    await guardar(u, 'recordatorios', { id: a.i, texto: a.n, fecha: a.f, hecho: false });
    return [txt('✅ Anotado para el ' + DIAS_SEMANA[diaSemana(a.f)] + ' ' + fecha(a.f) + ': ' + a.n)];
  }
  if (a.a === 'stock') {
    const r = D.repuestos.find((x: any) => x.id === a.r);
    if (!r) return [txt('No encontré ese repuesto. Puede que lo hayan borrado.')];
    if ((r.movimientos || []).some((m: any) => m.id === a.i)) return [txt('Ya lo había descontado 👍')];
    const mov: any = { id: a.i, tipo: 'salida', cantidad: a.q, fecha: a.f || hoy, nota: 'Por WhatsApp' };
    if (a.c) mov.carId = a.c;
    const stockActual = (+r.stockActual || 0) - a.q;
    await guardar(u, 'repuestos', Object.assign({}, r, { stockActual, movimientos: (r.movimientos || []).concat([mov]) }));
    return [txt('✅ Descontado: ' + num(a.q) + ' ' + unidad(r, a.q) + ' de ' + r.nombre + (c ? ' (' + c.patente + ')' : '') + '. Quedan ' + num(stockActual) + ' ' + unidad(r, stockActual) + '.' +
      (stockActual < 0 ? '\n⚠️ Quedó negativo: revisá la carga del stock.' : stockActual <= (+r.stockMinimo || 0) ? '\n⚠️ Está bajo el mínimo: sumalo a la lista de compra.' : ''))];
  }
  if (a.a === 'valor') {
    if (c.tipo !== 'alquiler') {
      await guardar(u, 'cars', Object.assign({}, c, { valorSemanal: a.m }));
      return [txt('✅ Valor semanal de ' + c.patente + ': ' + pesos(a.m) + '.')];
    }
    if ((c.ajustesDeuda || []).some((x: any) => x.id === a.i) || +c.monto === a.m) return [txt(c.patente + ' ya tiene un alquiler de ' + pesos(a.m) + ' por semana.')];
    const anterior = +c.monto || 0;
    const semanas = semanasCorridas(c, hoy);
    const ajustesDeuda = (c.ajustesDeuda || []).slice();
    // La deuda se calcula como semanas × monto actual; para no reescribir las
    // semanas ya corridas se compensa la diferencia con un ajuste (igual que la app).
    if (a.d && semanas) ajustesDeuda.push({ id: a.i, fecha: hoy, monto: semanas * (a.m - anterior), motivo: 'Cambio de alquiler semanal de ' + pesos(anterior) + ' a ' + pesos(a.m) + ': las ' + semanas + ' semanas ya corridas quedan al valor anterior (por WhatsApp)' });
    await guardar(u, 'cars', Object.assign({}, c, { monto: a.m, valorSemanal: a.m, ajustesDeuda, montoHistorial: actualizarHistorialMonto(c, a.m, hoy) }));
    const nuevo = Object.assign({}, c, { monto: a.m, ajustesDeuda });
    return [txt('✅ ' + c.patente + ' pasa a ' + pesos(a.m) + ' por semana' + (a.d && semanas ? ' desde la próxima semana' : '') + '. Deuda actual: ' + pesos(calc(D, nuevo, hoy).debt) + '.')];
  }
  if (a.a === 'asignar') {
    const d = chofer(D, a.d);
    if (!d) return [txt('No encontré el chofer. Puede que lo hayan borrado.')];
    // El contrato nuevo lleva un id que sale del botón: si Meta reenvía el mensaje (o se toca dos veces) no se repite,
    // aunque después el auto haya cambiado de manos.
    const idTramo = a.ts ? 'wa-' + (+a.ts).toString(36) + '-' + String(d.id).slice(-6) : uid();
    const yaHecho = (x: any) => (x.historialChoferes || []).some((h: any) => h && h.id === idTramo);
    if (yaHecho(c)) return [txt('Ya había asignado ' + c.patente + ' a ' + d.nombre + ' con ese botón 👍 No hice cambios.')];
    if (c.choferId === d.id) return [txt(d.nombre + ' ya tiene asignado ' + c.patente + ' 👍')];
    if (c.tipo === 'financiado') return [txt(c.patente + ' ahora está financiado. Los cambios de chofer de un financiado se hacen desde la app. No hice cambios.')];
    if (a.o !== undefined && a.o !== String(c.choferId || '').slice(-8)) return [txt(c.patente + ' cambió de chofer desde que te pregunté' + (c.choferId ? ' (ahora lo tiene ' + nombreChofer(D, c.choferId) + ')' : '') + '. No hice cambios: mandá *asignar* de nuevo.')];
    const inicio = a.f || hoy, mal = errorInicioNuevo(c, inicio, hoy);
    if (mal) return [txt('⚠️ ' + mal)];
    const abrir = (libre: any) => Object.assign(abrirContratoAlquiler(libre, { nuevoId: d.id, inicio, tarifa: a.m, idTramo }), { total: c.total || 0, cuotas: c.cuotas || 0, montoHistorial: actualizarHistorialMonto(c, a.m, hoy) });
    let hecho = '';
    try {
      for (const otro of D.cars.filter((x: any) => x.choferId === d.id && x.id !== c.id)) hecho += '\n' + otro.patente + ' quedó disponible.' + await cerrarAuto(u, D, otro, hoy);
      if (c.choferId) hecho += await cerrarAuto(u, D, c, hoy, { inicioNuevo: inicio, armar: abrir });
      else {
        const ok = await modificar('cars', c.id, (x: any) => { if (x.choferId) return null; const nuevo = abrir(Object.assign({}, x, { id: c.id })); delete nuevo.id; return nuevo; }, u);
        if (!ok) throw new Error(c.patente + ' cambió mientras tanto');
        await auditar(u, 'cars', c.id);
      }
    } catch (e) {
      // El mismo mensaje llegó dos veces a la vez y el otro ya lo terminó.
      const ahora = (await tabla('cars', true)).find((x: any) => x.id === c.id);
      if (ahora && yaHecho(ahora)) return [txt('Ya había asignado ' + c.patente + ' a ' + d.nombre + ' con ese botón 👍')];
      anotarFallo(u, 'No se terminó de asignar el auto', e);
      return [txt('⚠️ No terminé de asignar ' + c.patente + ' a ' + d.nombre + ': ' + ((e as Error).message || 'error desconocido') + '.' + (hecho ? '\nLo que sí quedó hecho:' + hecho : '') + '\nPodés tocar el botón de nuevo: no se duplica nada.')];
    }
    return [txt('✅ ' + c.patente + ' asignado a ' + d.nombre + ' por ' + pesos(a.m) + ' por semana. Paga ' + losDias(inicio) + '.' + hecho)];
  }
  if (a.a === 'service') {
    if (D.mantenimientos.some((m: any) => m.id === a.i)) return [txt('Ese service ya estaba registrado 👍')];
    const item = MANT_ITEMS.find(x => x[0] === a.k);
    const plan = (c.mantenimientoPlan || []).slice();
    const idx = plan.findIndex((p: any) => p.item === a.k);
    const label = idx >= 0 ? (plan[idx].label || a.k) : (item ? item[1] : a.k);
    const km = a.km || +c.km || 0;
    if (idx >= 0) plan[idx] = Object.assign({}, plan[idx], { ultimoKm: km, ultimaFecha: a.f });
    await guardar(u, 'mantenimientos', await conCotizacion(D, { id: a.i, carId: c.id, item: a.k, label, tipo: 'preventivo', fecha: a.f, km, marca: '', especificacion: '', proveedorId: '', costo: a.m || 0, checklist: {}, garantiaMeses: 0, garantiaKm: 0, sinFactura: false, notas: 'Cargado por WhatsApp', files: [] }, hoy));
    const cambios: any = { mantenimientoPlan: plan };
    if (a.km && a.km > (+c.km || 0)) { cambios.km = a.km; cambios.kmHistorial = (c.kmHistorial || []).concat([{ fecha: hoy, km: a.km }]); }
    await guardar(u, 'cars', Object.assign({}, c, cambios));
    return [txt('✅ Service registrado en ' + c.patente + ': ' + label + (a.m ? ' por ' + pesos(a.m) : '') + '.' + (idx < 0 ? '\n(Ese ítem no está en el plan de mantenimiento del auto, así que no cambia el próximo aviso.)' : ''))];
  }
  if (a.a === 'venc') {
    const v = VENC.find(x => x[0] === a.k);
    if (!v) return [txt('No reconozco ese vencimiento.')];
    const previo = c[a.k] || '';
    if (previo === a.f) return [txt(c.patente + ': ' + v[1] + ' ya vence el ' + fecha(a.f) + ' 👍')];
    await guardar(u, 'cars', Object.assign({}, c, { [a.k]: a.f, vencHistorial: (c.vencHistorial || []).concat([{ tipo: a.k, fechaAnterior: previo, fechaNueva: a.f, cambiado: hoy }]) }));
    return [txt('✅ ' + c.patente + ': ' + v[1] + ' vence el ' + fecha(a.f) + ' (' + textoDias(dias(hoy, a.f)) + ').')];
  }
  return [txt('No reconozco esa acción.')];
}

/* ======================================================================
   Deshacer la última carga (las reglas están en _shared/deshacer-carga.js)
   ====================================================================== */

const NO_DESHICE = '👍 No deshice nada: queda todo como estaba.';

async function leerCargas(u: Usuario): Promise<any[]> {
  const { data, error } = await sb.from('app_settings').select('data').eq('id', idCargas(u.tel)).maybeSingle();
  if (error) throw new Error('No se pudo leer tu última carga: ' + error.message);
  return (data && data.data && data.data.cargas) || [];
}
// Anota lo que guardó este mensaje. Si falla, la carga queda hecha igual: solo que no se puede deshacer desde acá.
async function registrarCarga(u: Usuario): Promise<void> {
  const partes = (u.cambios || []).map(parteDeCambio).filter(Boolean);
  if (!partes.length || !puede(u, 'borrar')) return;
  const id = idCargas(u.tel), carga = { id: uid(), ts: Date.now(), partes };
  const sumar = (x: any) => sumarCarga(x, carga, Date.now());
  try {
    if (await modificar('app_settings', id, sumar)) return;
    const { error } = await sb.from('app_settings').upsert({ id, data: {}, updated_at: new Date().toISOString() }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    await modificar('app_settings', id, sumar);
  } catch (e) { console.log('No se pudo anotar la carga para deshacerla:', String(e)); }
}
// La pregunta "¿la deshago?" vale solo para el mensaje que sigue: cualquier otro la cancela, así un "sí" escrito
// después de pedir otra cosa no deshace nada. Devuelve la carga por la que se preguntó, o ''.
async function tomarPregunta(u: Usuario): Promise<string> {
  if (!puede(u, 'borrar')) return '';
  let carga = '';
  try {
    const tomada = await modificar('app_settings', idCargas(u.tel), (x: any) => { carga = preguntaVigente(x, Date.now()); return x.pide ? Object.assign({}, x, { pide: null }) : null; });
    return tomada ? carga : '';
  } catch (e) { console.log(String(e)); return ''; }
}

const cuando = (ts: number): string => { const x = new Date(ts - 3 * 3600e3).toISOString(); return fecha(x.slice(0, 10)) + ' a las ' + x.slice(11, 16); };
const nombreMes = (m: string): string => MESES[+m.slice(5) - 1] + ' de ' + m.slice(0, 4);

// Qué es cada parte de la carga, con los datos principales y a qué valor vuelve.
function describirParte(D: any, p: any): string {
  const auto = (id: string) => { const c = D.todos.find((x: any) => x.id === id); return c ? c.patente || tituloAuto(c) : 'un auto que ya no está'; };
  const o = p.nuevo;
  if (o) {
    const de = [o.fecha ? '📅 ' + fecha(o.fecha) : '', o.carId ? '🚗 ' + auto(o.carId) : '', o.choferId ? '👤 ' + (nombreChofer(D, o.choferId) || 'un chofer que ya no está') : ''];
    const que = p.col === 'payments' ? '💵 ' + (o.tipo === 'seguro' ? 'Pago de seguro' : 'Cobro') + ' de ' + montoDe(o) + (o.metodo ? ' (' + metodoLabel(o.metodo) + ')' : '')
      : p.col === 'gastos' ? '🧾 Gasto de ' + pesos(+o.costo) + ' (' + (GASTO_LABEL[o.categoria] || 'Otro gasto') + ')' + (o.descripcion ? ': ' + o.descripcion : '') + (o.carId ? '' : ' — gasto general')
      : p.col === 'mantenimientos' ? '🔧 Service: ' + (o.label || o.item) + (+o.costo ? ' por ' + pesos(+o.costo) : '')
      : p.col === 'recordatorios' ? '⏰ Recordatorio: ' + (o.texto || '') : 'Registro nuevo en ' + p.col;
    return [que, ...de].filter(Boolean).join('\n');
  }
  if (p.sinAntes) return p.col === 'cars' ? '🚗 ' + auto(p.id) : 'Un cambio en ' + p.col;
  const campo = (k: string) => p.campos.find((c: any) => c.k === k);
  const vuelve = (k: string, f: (v: any) => string) => { const c = campo(k); return c ? f(c.despues) + ' → vuelve a ' + f(c.antes) : ''; };
  const L: string[] = [];
  if (p.col === 'cars') {
    L.push('🚗 ' + auto(p.id));
    if (campo('choferId')) L.push('🤝 Chofer: ' + vuelve('choferId', v => nombreChofer(D, v) || 'sin chofer') + ' (con el contrato como estaba)');
    if (campo('km')) L.push('🛣️ Kilometraje: ' + vuelve('km', v => (+v ? num(+v) + ' km' : 'sin km')));
    if (campo('monto')) L.push('🏷️ Alquiler semanal: ' + vuelve('monto', v => (+v ? pesos(+v) : 'sin monto')));
    else if (campo('valorSemanal')) L.push('🏷️ Valor semanal: ' + vuelve('valorSemanal', v => (+v ? pesos(+v) : 'sin valor')));
    VENC.filter(v => campo(v[0])).forEach(v => L.push('📅 ' + v[1] + ': ' + vuelve(v[0], x => (x ? fecha(x) : 'sin fecha'))));
    if (campo('mantenimientoPlan')) L.push('🔧 El plan de mantenimiento vuelve al service anterior');
  } else if (p.col === 'repuestos') {
    const r = D.repuestos.find((x: any) => x.id === p.id), m = campo('movimientos')?.sumo?.[0];
    L.push('📦 ' + (r ? r.nombre : 'Repuesto') + (m ? ': ' + num(m.cantidad) + ' ' + unidad(r || {}, m.cantidad) + ' que se descontaron' + (m.carId ? ' para ' + auto(m.carId) : '') : ''));
    if (m && m.fecha) L.push('📅 ' + fecha(m.fecha));
    if (campo('stockActual')) L.push('Stock: ' + vuelve('stockActual', v => num(+v || 0)));
  } else if (p.col === 'drivers') {
    const cargo = campo('cargosOtros')?.sumo?.[0];
    L.push('👤 ' + (nombreChofer(D, p.id) || 'Un chofer') + (cargo ? ': se saca la deuda de ' + pesos(+cargo.monto) + ' que quedó anotada' : ''));
  } else if (p.col === 'payments') {
    const x = D.payments.find((y: any) => y.id === p.id);
    L.push(x ? '💵 Cobro de ' + montoDe(x) + ' del ' + fecha(x.fecha) + (x.carId ? ' (' + auto(x.carId) + ')' : '') : '💵 Un cobro');
  }
  (campo('files')?.sumo || []).forEach((f: any) => L.push('📎 Se saca el archivo ' + (f.name || '')));
  return L.join('\n');
}
const describirCarga = (D: any, carga: any): string => carga.partes.map((p: any) => describirParte(D, p)).join('\n\n');

/* Mira cómo está ahora todo lo que tocó la carga. Se deshace entera o no se toca: `motivo` dice por qué no se puede.
   `pendientes` son las partes que faltan (si una vez quedó a medias, no son todas) y `cerrado`, el mes cerrado que toca. */
async function revisarCarga(u: Usuario, D: any, carga: any): Promise<{ motivo?: string; pendientes: any[]; cerrado: string }> {
  const no = (motivo: string) => ({ motivo, pendientes: [], cerrado: '' });
  if (carga.partes.some((p: any) => p.sinAntes)) return no('⚠️ No pude anotar cómo estaba antes, así que no lo puedo deshacer. Corregilo desde la app.');
  const pendientes: any[] = [], tocados: any[] = [];
  for (const p of carga.partes) {
    const actual = await leerAntes(sb, p.col, p.id);
    if (actual === undefined) throw new Error('no pude leer cómo está ahora');
    const estado = estadoParte(p, actual);
    if (estado === 'cambiada') {
      if (!actual) return no('⚠️ Ese registro lo borraron después de tu carga: no hice cambios.');
      return no('⚠️ Alguien lo cambió después de tu carga, así que no lo toco para no pisar ese cambio. Si hay que corregirlo, hacelo desde la app.');
    }
    if (estado === 'pendiente') { pendientes.push(p); tocados.push({ p, actual }); }
  }
  if (!pendientes.length) return no('Ya no hay nada para deshacer: después lo borraron o lo volvieron a como estaba.');
  // Lo que otros registros usan de esta carga: sacarla los dejaría colgados.
  const usado = pendientes.some(p => p.nuevo && p.col === 'payments' && (D.multas.some((m: any) => m.pagadaConCobro === p.id) || D.depositos.some((x: any) => x.paymentId === p.id) ||
    D.drivers.some((d: any) => (d.adelantos || []).some((x: any) => x.paymentId === p.id))));
  if (usado) return no('⚠️ Ese cobro ya se usó para pagar una multa, un adelanto o un depósito: borralo desde la app, que también corrige eso.');
  if (await hayPlataDespues(carga)) return no('⚠️ Después de esa asignación se cargaron o cambiaron cobros o depósitos de ese auto o de esos choferes, y quedarían en un contrato que ya no existe. Corregilo desde la app.');
  let cerrado = '';
  if (tocados.some(({ p }) => ['payments', 'gastos', 'mantenimientos'].includes(p.col))) {
    const { data, error } = await sb.from('app_settings').select('data').eq('id', 'main').maybeSingle();
    if (error) throw new Error('no pude leer qué meses están cerrados');
    const cerrados = data?.data?.mesesCerrados;
    cerrado = tocados.map(({ p, actual }) => mesCerradoDe(cerrados, p.col, actual)).find(Boolean) || '';
    if (cerrado && !puede(u, 'mesCerrado')) return no('🔒 ' + capital(nombreMes(cerrado)) + ' está cerrado: solo un administrador puede cambiarlo.');
  }
  return { pendientes, cerrado };
}
// Si la carga cambió quién tiene un auto: hay cobros o depósitos de ese auto o de esos choferes guardados después.
async function hayPlataDespues(carga: any): Promise<boolean> {
  const cambios = carga.partes.filter((p: any) => p.col === 'cars' && p.campos?.some((c: any) => c.k === 'choferId'));
  if (!cambios.length) return false;
  const autos = cambios.map((p: any) => p.id);
  const choferes = cambios.flatMap((p: any) => p.campos.filter((c: any) => c.k === 'choferId').flatMap((c: any) => [c.antes, c.despues])).filter(Boolean);
  for (const t of ['payments', 'depositos']) {
    const filas = await leerTabla(sb, t, { columnas: 'id,data,updated_at', opcional: t === 'depositos' });
    if (filas.some((f: any) => Date.parse(f.updated_at) > carga.ts && (autos.includes(f.data?.carId) || choferes.includes(f.data?.choferId || f.data?.driverId)))) return true;
  }
  return false;
}

async function prepararDeshacer(u: Usuario, D: any): Promise<Salida[]> {
  if (!puede(u, 'borrar')) return [txt(sinPermiso())];
  const carga = ultimaCarga(await leerCargas(u), Date.now());
  if (!carga) return [txt('No hay nada para deshacer: no tenés cargas hechas desde este número en las últimas ' + HORAS_DESHACER + ' horas. Lo anterior se corrige desde la app.')];
  const detalle = describirCarga(D, carga) + '\n\n🕐 Lo cargaste el ' + cuando(carga.ts) + '.';
  const { motivo, pendientes, cerrado } = await revisarCarga(u, D, carga);
  if (motivo) return [txt('↩️ Tu última carga:\n\n' + detalle + '\n\n' + motivo)];
  await modificar('app_settings', idCargas(u.tel), (x: any) => Object.assign({}, x, { pide: { i: carga.id, ts: Date.now() } }));
  const texto = ['↩️ ¿Deshago tu última carga?\n', detalle,
    pendientes.some(p => p.nuevo) ? '🗑️ Queda ' + DIAS_PAPELERA + ' días en la papelera de la app, por si lo querés recuperar.' : '',
    cerrado ? '⚠️ ' + capital(nombreMes(cerrado)) + ' está cerrado: queda anotado como cambio en un mes cerrado.' : ''].filter(Boolean).join('\n');
  return [botones(texto, [{ id: idAccion({ a: 'deshacer', i: carga.id }), titulo: 'Sí, deshacer' }, { id: 'no', titulo: 'No' }])];
}

async function deshacerCarga(u: Usuario, D: any, id: string): Promise<Salida[]> {
  const cargas = await leerCargas(u), carga = cargas.find((x: any) => x.id === id), ultima = ultimaCarga(cargas, Date.now());
  if (carga && carga.deshecha) return [txt('Esa carga ya estaba deshecha 👍')];
  if (!carga || !ultima) return [txt('⌛ Esa carga ya no se puede deshacer desde acá: solo las que hiciste desde este número en las últimas ' + HORAS_DESHACER + ' horas. No hice cambios.')];
  if (ultima.id !== id) return [txt('Después de esa hiciste otra carga. No hice cambios: escribí *deshacer* y te muestro cuál es la última.')];
  const { motivo, pendientes, cerrado } = await revisarCarga(u, D, carga);
  if (motivo) return [txt(motivo)];
  const detalle = describirCarga(D, carga);
  let hechas = 0;
  try {
    // De la última a la primera: si se corta, "deshacer" de nuevo sigue con lo que falta.
    for (const p of pendientes.slice().reverse()) {
      if (!(await (p.nuevo ? sacarCreado(u, carga, p) : volverAtras(u, p)))) throw new Error('alguien lo cambió recién');
      hechas++;
    }
  } catch (e) {
    anotarFallo(u, 'No se pudo deshacer la carga', e);
    return [txt('⚠️ No pude deshacer la carga: ' + ((e as Error).message || 'error desconocido') + '.' + (hechas ? ' Quedó a medias: escribí *deshacer* de nuevo para terminar.' : ' No hice cambios.'))];
  }
  // Los mismos avisos que da la app al administrador: cobros borrados, montos de contrato y meses cerrados.
  const sensible = Boolean(cerrado) || pendientes.some(p => (p.nuevo && p.col === 'payments') || (p.col === 'cars' && p.campos.some((c: any) => c.k === 'monto')));
  const resumen = 'deshizo su última carga por WhatsApp: ' + detalle.replace(/\n+/g, ' · ') + (cerrado ? ' (' + nombreMes(cerrado) + ', que estaba cerrado)' : '');
  await auditar(u, carga.partes[0].col, carga.partes[0].id, (sensible ? 'sensible:' : '') + recortar(resumen, 480));
  try { await modificar('app_settings', idCargas(u.tel), (x: any) => marcarDeshecha(x, id, Date.now())); }
  catch (e) { console.log('No se pudo marcar la carga como deshecha:', String(e)); }
  return [txt('↩️ Listo, deshice esta carga:\n\n' + detalle + (pendientes.some(p => p.nuevo) ? '\n\n🗑️ Está en la papelera de la app (' + DIAS_PAPELERA + ' días).' : ''))];
}
// Saca un registro que creó la carga. Primero va a la papelera y recién después se borra, y solo si sigue como se leyó.
async function sacarCreado(u: Usuario, carga: any, p: any): Promise<boolean> {
  const { data: fila, error } = await sb.from(p.col).select('id,data,updated_at').eq('id', p.id).maybeSingle();
  if (error) throw new Error('no pude leer ' + p.col + ': ' + error.message);
  if (!fila) return true; // otro mensaje igual ya lo sacó
  if (estadoParte(p, fila.data) !== 'pendiente') return false;
  const entrada = { id: 'wa-' + carga.id + '-' + p.id, col: p.col, obj: Object.assign({}, fila.data, { id: p.id }), extra: null, borrado: new Date().toISOString(), por: etiquetaUsuario(u) };
  await cambiarPapelera(L => sumarAPapelera(L, entrada, hoyAR()));
  const q = sb.from(p.col).delete().eq('id', p.id);
  const r = await (fila.updated_at ? q.eq('updated_at', fila.updated_at) : q.is('updated_at', null)).select('id');
  if (r.error || !r.data || !r.data.length) {
    // Si el registro sigue estando, no se borró: no tiene que figurar en la papelera.
    if (!(await leerAntes(sb, p.col, p.id))) return !r.error;
    await cambiarPapelera(L => L.filter((x: any) => x.id !== entrada.id));
    if (r.error) throw new Error('no se pudo borrar: ' + r.error.message);
    return false;
  }
  await auditar(u, p.col, p.id, 'eliminado');
  await anotarEnServidor(sb, [{ tabla: p.col, id: p.id, antes: fila.data, despues: null }], quienEs(u));
  return true;
}
async function cambiarPapelera(cambio: (L: any[]) => any[]): Promise<void> {
  if (await modificar('app_settings', 'main', (x: any) => Object.assign({}, x, { papelera: cambio(x.papelera || []) }))) return;
  const { error } = await sb.from('app_settings').upsert({ id: 'main', data: { papelera: cambio([]) }, updated_at: new Date().toISOString() });
  if (error) throw new Error('no pude guardarlo en la papelera: ' + error.message);
}
// Devuelve a su valor anterior los campos que cambió la carga. Lo demás del registro queda como está.
async function volverAtras(u: Usuario, p: any): Promise<boolean> {
  let antes: any = null, despues: any = null;
  const ok = await modificar(p.col, p.id, (x: any) => {
    if (estadoParte(p, x) !== 'pendiente') return null;
    antes = JSON.parse(JSON.stringify(x)); despues = revertir(p, x);
    return despues;
  });
  if (!ok) return false;
  await auditar(u, p.col, p.id);
  await anotarEnServidor(sb, [{ tabla: p.col, id: p.id, antes, despues }], quienEs(u));
  return true;
}

/* ======================================================================
   Fotos y PDF que manda el usuario
   ====================================================================== */

// Lee la foto o el PDF: el esquema "factura" que usa la app y, si es una transferencia, además `comprobante`.
// Devuelve null si no se pudo.
async function leerArchivo(u: Usuario, mediaId: string): Promise<any> {
  if (!ia) return null;
  try {
    const { bytes, tipo } = await bajarMediaWhatsApp(mediaId);
    if (bytes.byteLength > MAX_BYTES || (!IMAGENES.includes(tipo) && tipo !== 'application/pdf')) return null;
    const usaFallback = /^claude-(opus-5|fable-5)/.test(IA_MODEL);
    const params: any = {
      model: IA_MODEL,
      max_tokens: ARCHIVO.maxTokens,
      system: REGLAS,
      messages: [{ role: 'user', content: [adjuntoIA(tipo, aBase64(bytes)), { type: 'text', text: ARCHIVO.instruccion }] }],
      output_config: { format: { type: 'json_schema', schema: ARCHIVO.schema } },
    };
    if (!IA_MODEL.includes('haiku')) params.output_config.effort = 'low';
    if (usaFallback) { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }
    // Leer una imagen tarda más que interpretar un texto.
    const opciones = { timeout: 50000 };
    const r: any = usaFallback ? await ia.beta.messages.create(params, opciones) : await ia.messages.create(params, opciones);
    if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens') { console.log('IA: no pudo leer el archivo:', r.stop_reason); anotarFallo(u, 'La IA no pudo leer el archivo'); return null; }
    return limpiarArchivo(JSON.parse((r.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('')));
  } catch (e) {
    console.log('IA: no se pudo leer el archivo:', String(e));
    anotarFallo(u, 'No se pudo leer el archivo', e);
    return null;
  }
}
// Lo que el usuario escribió junto a la foto: pisa lo que dice el ticket.
function leerTextoGasto(t: string, caption: string, c: any, hoy: string, leido: any): any {
  // "patente AB123CD" señala el auto, no la categoría "Patente / impuesto".
  const sinAuto = (s: string) => {
    let x = c ? sinPatente(s, c) : s;
    const p = patenteEscrita(x);
    if (p) x = x.replace(new RegExp(p, 'i'), ' ');
    return x === s ? s : x.replace(/\bpatente\b/i, ' ');
  };
  const f = leerFecha(sinAuto(t), hoy);
  const resto = quitar(sinAuto(t), f?.texto).replace(/\b\d{4,5}-\d{6,8}\b/g, ' ');
  const cat = buscarCat(resto, GASTO_CATS);
  const delTicket = leido && /^\d{4}-\d{2}-\d{2}$/.test(leido.fecha || '') && leido.fecha <= hoy ? leido.fecha : hoy;
  const per = esCategoriaFija(cat ? cat[0] : leido ? leido.categoria : '') ? leerPeriodo(resto, f ? f.fecha : delTicket) : { mes: '', meses: 0, resto };
  const nums = leerNumeros(per.resto);
  return {
    mes: per.mes, meses: per.meses,
    monto: montoDeTexto(nums.filter(n => !n.km).map(n => n.valor), leido ? leido.total : 0),
    km: (nums.find(n => n.km) || { valor: 0 }).valor,
    fecha: f ? f.fecha : '',
    categoria: cat ? cat[0] : '',
    descripcion: descripcionDeTexto(quitarFecha(sinAuto(caption), f)),
  };
}
function textoGasto(g: any): string[] {
  return ['🧾 ' + pesos(g.monto) + ' · ' + (GASTO_LABEL[g.categoria] || 'Otro gasto'), g.proveedor ? '🏪 ' + g.proveedor : '', g.descripcion ? '📝 ' + g.descripcion : ''];
}
function confirmarGastoFoto(D: any, leido: any, c: any, mediaId: string, hoy: string, avisos: string[] = [], delTicket = false): Salida {
  const id = idAccion(accionGasto('gasto', leido, c ? c.id : '', mediaId));
  // Se muestra lo que realmente va a quedar guardado (el botón pudo acortar proveedor y descripción).
  const g = gastoDeAccion(JSON.parse(id.slice(3)));
  const A = avisos.slice();
  const kmActual = c ? +c.km || 0 : 0;
  if (g.km && kmActual && g.km < kmActual) A.push('Los km del ticket son menos que los ' + num(kmActual) + ' que ya tiene el auto.');
  // Igual al estimado no es un duplicado: es el recibo que lo reemplaza.
  const dup = buscarDuplicado(D.gastos.filter((x: any) => !esEstimado(x)), { ...g, carId: c ? c.id : '' });
  if (dup) A.push('*Posible duplicado:* ya hay un gasto de ' + pesos(+dup.costo) + ' del ' + fecha(String(dup.fecha).slice(0, 10)) + [dup.proveedor, dup.descripcion].filter(Boolean).map((x: string) => ' · ' + recortar(x, 60)).join('') + '.');
  const raro = c ? avisoGastoRaro(D, { carId: c.id, categoria: g.categoria, fecha: g.fecha, costo: g.monto }, (g as any).mes, (g as any).meses, hoy) : '';
  if (raro) A.push(raro);
  const texto = ['¿Registro este gasto?\n', ...textoGasto(g),
    '🚗 ' + (c ? tituloAuto(c) : 'Gasto general (sin auto)') + (delTicket ? ' · patente leída del ticket' : ''),
    '📅 ' + fecha(g.fecha), c && esCategoriaFija(g.categoria) ? textoPeriodo(g.fecha, g) : '', g.km ? '🛣️ ' + num(g.km) + ' km' : '', '📎 Con el ticket adjunto',
    A.length ? '\n' + A.map(x => '⚠️ ' + x).join('\n') : ''].filter(Boolean).join('\n');
  return botones(texto, [{ id, titulo: 'Registrar' }, { id: 'no', titulo: 'Cancelar' }]);
}
function listaAutosGasto(D: any, g: any, mediaId: string, desde = 0, avisos: string[] = []): Salida {
  const pag = paginaDeAutos(D.cars, desde);
  const fila = (paso: string, carId: string, extra: any = {}) => idAccion({ ...accionGasto(paso, g, carId, mediaId), ...extra }, 200);
  const filas: { id: string; titulo: string; desc?: string }[] = pag.autos.map((c: any) => ({
    id: fila('ga', c.id), titulo: c.patente || descAuto(c) || 'Auto sin patente',
    desc: [descAuto(c), c.color, c.choferId ? nombreChofer(D, c.choferId) : 'sin chofer'].filter(Boolean).join(' · '),
  }));
  if (pag.siguiente) filas.push({ id: fila('gl', '', { o: pag.siguiente }), titulo: 'Más autos…', desc: 'Ver el resto de la flota' });
  filas.push({ id: fila('ga', ''), titulo: 'Gasto general (sin auto)' });
  const texto = ['¿De qué auto es este gasto?\n', ...textoGasto(g), '📅 ' + fecha(g.fecha), g.km ? '🛣️ ' + num(g.km) + ' km' : '',
    avisos.length ? '\n' + avisos.map(x => '⚠️ ' + x).join('\n') : ''].filter(Boolean).join('\n');
  return { tipo: 'lista', boton: 'Elegir auto', texto, filas };
}
// Intenta armar el gasto con el archivo. Sin `salidas`, el archivo sigue el camino de siempre
// (bitácora, documento o ayuda); `fallo` dice que la IA está configurada pero no lo pudo leer.
function gastoDesdeArchivo(D: any, leido: any, t: string, caption: string, c: any, mediaId: string, hoy: string, comandoConAuto: boolean): { salidas?: Salida[]; fallo?: boolean } {
  const dice = diceGasto(t);
  const texto = leerTextoGasto(t, caption, c, hoy, leido);
  const gastoEscrito = dice && texto.monto > 0;
  if (!leido && !gastoEscrito) {
    if (c && (!dice || comandoConAuto)) return { fallo: Boolean(ia) };
    return { salidas: [txt('🧾 No pude leer el archivo. Si es un ticket, mandalo escrito: *gasto MONTO concepto PATENTE*, por ejemplo *gasto 25000 aceite AB123CD*.\n\nSi es otra cosa, mandá el archivo de nuevo con la patente escrita abajo.')] };
  }
  if (leido && !leido.esFactura && !gastoEscrito) return {};
  const { gasto, avisos } = armarGasto(leido, texto, hoy);
  if (!gasto.monto) return { salidas: [txt('🧾 Leí el ticket pero no encontré el total. Mandá la foto de nuevo con el monto escrito abajo, por ejemplo: *gasto 25000 ' + (c ? c.patente : 'AB123CD') + '*')] };
  const A: string[] = avisos.map((x: any) => x.tipo === 'monto' ? 'El ticket dice ' + pesos(x.leido) + ': uso el monto que escribiste.' : x.texto);
  const e = elegirAuto({ autos: D.cars, autoTexto: c, general: /\bgasto general\b|\bsin auto\b/.test(t), patenteTexto: patenteEscrita(t), patenteTicket: leido ? leido.patente : '' });
  if (e.desconocida) A.push('La patente ' + e.desconocida + ' no está en la flota.');
  if (e.origen === 'texto' && leido && leido.patente && plano(leido.patente) !== plano(c.patente)) A.push('El ticket dice patente ' + leido.patente + ': uso la que escribiste.');
  if (e.origen === 'lista' && D.cars.length) return { salidas: [listaAutosGasto(D, gasto, mediaId, 0, A)] };
  return { salidas: [confirmarGastoFoto(D, gasto, e.auto, mediaId, hoy, A, e.origen === 'ticket')] };
}

/* ---------- Comprobantes de transferencia ---------- */

const PALABRAS_COBRO = new Set(['cobramos', 'pagaron', 'comprobante', 'transferencia', 'transfirio', 'transf', 'recibo', 'mercado', 'mercadopago', 'efectivo', 'tarjeta', 'credito', 'alias', 'cbu', 'seguro', 'parcial', 'foto', 'patente', 'alquiler', 'cuota', 'cuotas', 'semanas', 'mil', 'pesos', 'dolares', 'gracias', 'hola', 'paso', 'mando', 'operacion']);
// Lo que el usuario escribió junto al comprobante: pisa lo que leyó la IA.
function leerTextoCobro(t: string, c: any, hoy: string, montoLeido: number): any {
  const p = patenteEscrita(t);
  const limpio = c ? sinPatente(t, c) : p ? t.replace(new RegExp(p, 'i'), ' ') : t;
  const f = leerFecha(limpio, hoy);
  // Los números muy largos son de operación, CUIT o CBU, no montos.
  const resto = limpiarEspacios(quitar(limpio, f?.texto).replace(/\b\d{9,}\b/g, ' '));
  const nums = leerNumeros(resto).filter(n => !n.km).map(n => n.valor);
  return {
    monto: montoExplicito(resto) ? nums[0] || 0 : montoDeTexto(nums, montoLeido),
    fecha: f ? f.fecha : '',
    metodo: detectarMetodo(resto),
    seguro: /\bseguro\b/.test(t), aCuenta: /\ba cuenta\b/.test(t), parcial: /\bparcial\b/.test(t),
    palabras: palabrasDeNombre(resto).filter((w: string) => w.length >= 3 && !PALABRAS_VACIAS.has(w) && !PALABRAS_COBRO.has(w)),
  };
}
function contratosConChofer(D: any): any[] {
  return D.cars.filter((c: any) => esContrato(c) && chofer(D, c.choferId))
    .sort((a: any, b: any) => nombreChofer(D, a.choferId).localeCompare(nombreChofer(D, b.choferId)) || String(a.patente || '').localeCompare(String(b.patente || '')));
}
function lineasPago(x: any, dePago?: string): string[] {
  return [dePago || (x.pagador ? '👤 Lo pagó ' + x.pagador : ''), x.ref ? '🔢 Op. ' + x.ref : ''].filter(Boolean);
}
// Confirma con el flujo de siempre, sumando quién pagó, el número de operación y si parece repetido. `op`: lo ya elegido
// (`h`), el id propio si el cobro se escribió a mano (`i`) y quién pagó, si se sabe (`quien`).
function confirmarComprobante(D: any, x: any, c: any, mediaId: string, hoy: string, avisos: string[] = [], dePago?: string, op: { h?: string; i?: string; quien?: string } = {}): Salida {
  const campos: any = { ...(op.i ? { i: op.i } : {}), ...(mediaId ? { md: mediaId } : {}) };
  if (x.ref) campos.r = x.ref;
  if (x.pagador) campos.n = recortar(x.pagador, 40);
  return proponerCobro(D, c, x, hoy, campos, { h: op.h, quien: op.quien, lineas: lineasPago(x, dePago), avisos, leido: true });
}
// Una fila por contrato (chofer y auto): los activos y los cerrados de quienes ya no tienen auto y deben o lo tenían ese
// día. `sugeridos`: los más probables; con ellos, la última fila muestra a todos.
function listaChoferesCobro(D: any, x: any, mediaId: string, hoy: string, desde = 0, sugeridos: Contrato[] = [], avisos: string[] = [], dePago?: string): Salida {
  const activos = contratosConChofer(D), conAuto = new Set(activos.map((c: any) => c.choferId));
  const cerrados = x.seguro ? [] : choferesQuePagan(D, x.fecha, hoy).filter((d: any) => !conAuto.has(d.id)).flatMap((d: any) => contratosDe(D, d, x.fecha, hoy));
  const todos: Contrato[] = activos.map((c: any): Contrato => ({ c })).concat(cerrados);
  if (!todos.length) return txt('No hay ningún chofer con contrato activo, así que no puedo registrar el cobro.');
  const id = (paso: string, carId: string, extra: any = {}) => idAccion({ ...accionCobro(paso, x, carId, mediaId), ...extra }, 200);
  const pag = sugeridos.length ? { filas: sugeridos.slice(0, 9), siguiente: 0 } : paginaDeFilas(todos, desde);
  const filas: { id: string; titulo: string; desc?: string }[] = pag.filas.map((k: Contrato) => k.t ? filaContrato(D, x, k, { md: mediaId }) : { ...filaContrato(D, x, k, { md: mediaId }), desc: tituloAuto(k.c) });
  const mismo = (a: Contrato, b: Contrato) => a.c === b.c && (a.t || {}).ref === (b.t || {}).ref;
  if (sugeridos.length && todos.some(k => !pag.filas.some((s: Contrato) => mismo(k, s)))) filas.push({ id: id('cl', '', { o: 0 }), titulo: 'Otro chofer…', desc: 'Ver todos los choferes' });
  else if (pag.siguiente) filas.push({ id: id('cl', '', { o: pag.siguiente }), titulo: 'Más choferes…', desc: 'Ver el resto' });
  const texto = ['¿De qué chofer es este pago?\n', '💵 ' + (x.moneda === 'USD' ? dolares(x.monto) : x.moneda ? pesos(x.monto) : num(x.monto)) + ' · ' + metodoLabel(x.metodo) + ' · ' + fecha(x.fecha), ...lineasPago(x, dePago),
    avisos.length ? '\n' + avisos.map(y => '⚠️ ' + y).join('\n') : ''].filter(Boolean).join('\n');
  return { tipo: 'lista', boton: 'Elegir chofer', texto, filas };
}
function cobroDesdeArchivo(D: any, leido: any, t: string, enFlota: any, mediaId: string, hoy: string): Salida[] {
  const c = enFlota || buscarAuto(D, t, true); // también un auto vendido, si es de quien lo tuvo
  // Dijo que es un cobro pero la IA no vio una transferencia: vale lo que escribió y el total que se lea.
  const pago = leido.comprobante || { monto: leido.total, moneda: 'ARS', fecha: leido.fecha };
  const texto = leerTextoCobro(t, c, hoy, pago.monto);
  const { cobro, avisos } = armarCobro(pago, texto, hoy);
  if (!cobro.monto) return [txt('💵 No encontré el monto en el archivo. Mandalo de nuevo con el monto escrito abajo, por ejemplo: *cobré 100000 ' + (c ? c.patente : 'AB123CD') + '*')];
  const x = { ...cobro, seguro: texto.seguro, aCuenta: texto.aCuenta, parcial: texto.parcial };
  const A: string[] = avisos.map((y: any) => y.tipo === 'monto' ? 'El comprobante dice ' + (y.moneda === 'USD' ? dolares : pesos)(y.leido) + ': uso el monto que escribiste.' : y.texto);
  if (!leido.comprobante) A.unshift('El archivo no parece un comprobante de transferencia.');
  const quien = [pago.pagador, pago.cuit ? 'CUIT/DNI ' + pago.cuit : '', pago.cuenta].filter(Boolean).join(' · ');
  const dePago = [quien ? '👤 Lo pagó ' + quien : '', pago.destinatario ? '🏦 A ' + pago.destinatario : ''].filter(Boolean).join('\n');
  // `quien`: el chofer que pagó, si se sabe por el nombre escrito o por el comprobante.
  const confirmar = (k: Contrato, quien: any) => {
    const d = quien || chofer(D, k.c.choferId);
    const otro = d && (pago.pagador || pago.cuit) && !esElPagador(d, pago);
    return [confirmarComprobante(D, x, k.c, mediaId, hoy, otro ? A.concat('No parece haberlo pagado ' + d.nombre + ': revisá que sea de ese chofer.') : A, dePago, { h: k.t ? codigoTramo(k.t.ref) : '', quien: quien ? quien.id : '' })];
  };
  // Con la patente, el pago puede ser del que tiene el auto hoy o de uno que ya lo devolvió.
  if (c) return confirmar({ c }, x.seguro ? null : elegirChofer({ choferes: quienesTuvieron(D, c), palabras: texto.palabras, pago }).chofer);
  const desconocida = patenteEscrita(t);
  if (desconocida) A.push('La patente ' + desconocida + ' no está en la flota.');
  const e = elegirChofer({ choferes: x.seguro ? choferesActivos(D) : choferesQuePagan(D, x.fecha, hoy), palabras: texto.palabras, pago });
  const suyosDe = (d: any) => contratosDe(D, d, x.fecha, hoy, x.seguro);
  if (e.chofer) {
    const suyos = suyosDe(e.chofer);
    // Con una patente mal escrita no se adivina: se pregunta, con ese chofer primero.
    if (suyos.length === 1 && !desconocida) return confirmar(suyos[0], e.chofer);
    if (!suyos.length) A.push(e.chofer.nombre + ' no tiene un contrato activo.');
    return [listaChoferesCobro(D, x, mediaId, hoy, 0, suyos, A, dePago)];
  }
  return [listaChoferesCobro(D, x, mediaId, hoy, 0, e.posibles.flatMap(suyosDe), A, dePago)];
}

/* ---------- Fotos de entrega y devolución ---------- */

type TipoFoto = 'entrega' | 'devolucion';
const MAX_FOTOS_ENVIO = 10;
function nombreTipo(s: any): string { return NOMBRE_TIPO[s.tipo as TipoFoto]; }
function autoDe(D: any, s: any): any { return D.todos.find((x: any) => x.id === s.carId); }
function tituloSesion(D: any, s: any): string {
  const c = autoDe(D, s);
  return nombreTipo(s) + ' de ' + (c ? c.patente || tituloAuto(c) : 'un auto que ya no está');
}
function cuantasFotos(D: any, s: any): number { return fotosDeSesion((autoDe(D, s) || {}).files, s.sid).length; }
function textoFotos(n: number): string { return n ? (n === 1 ? 'se guardó ' : 'se guardaron ') + plural(n, 'foto') : 'no se guardó ninguna foto'; }
async function leerSesion(u: Usuario): Promise<any> {
  const { data, error } = await sb.from('app_settings').select('data').eq('id', idSesion(u.tel)).maybeSingle();
  if (error) throw new Error('No se pudo leer la sesión de fotos: ' + error.message);
  return (data && data.data) || null;
}
// El auto puede venir por patente, por modelo ("el Onix blanco") o por el chofer que lo tiene.
function autoDeSesion(D: any, t: string): any {
  const c = buscarAuto(D, t);
  if (c || patenteEscrita(t)) return c;
  const resto = t.replace(/\b(entregas?|devoluci(on|ones)|ultimas?|fotos?)\b/g, ' ');
  const porTexto = autoUnicoPorTexto(D, resto);
  if (porTexto) return porTexto;
  const ch = buscarChoferes(D, resto);
  return ch.length === 1 ? autoDeChofer(D, ch[0]) : null;
}
function faltaAuto(t: string, ejemplo: string): Salida {
  const p = patenteEscrita(t);
  return txt((p ? 'No encontré ' + p + ' en la flota.' : '¿De qué auto?') + ' Escribilo con la patente, por ejemplo: *' + ejemplo + ' AB123CD*');
}
async function abrirSesion(u: Usuario, D: any, tipo: string, c: any): Promise<{ sesion: any; salidas: Salida[] }> {
  const ahora = Date.now();
  const previa = await leerSesion(u);
  const abierta = estadoSesion(previa, ahora) === 'abierta' && !previa.cerrada;
  const sigue = abierta && previa.tipo === tipo && previa.carId === c.id;
  const sesion = { sid: sigue ? previa.sid : uid(), tipo, carId: c.id, ultima: ahora };
  const { error } = await sb.from('app_settings').upsert({ id: idSesion(u.tel), data: sesion, updated_at: new Date().toISOString() });
  if (error) throw new Error('No se pudo abrir la sesión de fotos: ' + error.message);
  const llevadas = sigue ? cuantasFotos(D, sesion) : 0;
  const texto = [
    abierta && !sigue ? 'Cerré la sesión anterior (' + tituloSesion(D, previa) + '): ' + textoFotos(cuantasFotos(D, previa)) + '.\n' : '',
    '📸 *' + capital(tituloSesion(D, sesion)) + '*' + (sigue ? ' (ya estaba abierta' + (llevadas ? ', con ' + plural(llevadas, 'foto') : '') + ')' : ''),
    '👤 ' + (nombreChofer(D, c.choferId) || 'Sin chofer asignado'),
    '\nMandame las fotos: las próximas quedan guardadas en ese auto. Cuando termines, escribí *listo*.',
    'Si pasan ' + MINUTOS_SESION + ' minutos sin fotos, se cierra sola.',
  ].filter(Boolean).join('\n');
  return { sesion, salidas: [botones(texto, [botonCmd('listo', 'Listo')])] };
}
async function cerrarSesion(u: Usuario): Promise<Salida[]> {
  let s: any = null, estado = '';
  await modificar('app_settings', idSesion(u.tel), (x: any) => {
    s = x; estado = estadoSesion(x, Date.now());
    return x.cerrada || !estado ? null : Object.assign({}, x, { cerrada: Date.now() });
  });
  if (!s || !estado || s.cerrada) return [txt('No hay ninguna sesión de fotos abierta. Para empezar una escribí *entrega AB123CD* o *devolución AB123CD*.')];
  // Los autos se leen después de cerrar, para contar también las últimas fotos.
  const D = await cargar();
  const n = cuantasFotos(D, s), c = autoDe(D, s);
  return [txt((n ? '✅ ' : '') + capital(tituloSesion(D, s)) + ': ' + textoFotos(n) + '.' + (estado === 'vencida' ? ' La sesión ya se había cerrado sola.' : '') +
    (n && c.patente ? '\nPara verlas: *fotos ' + nombreTipo(s) + ' ' + c.patente + '*' : ''))];
}
async function guardarFotoSesion(u: Usuario, D: any, s: any, mediaId: string, caption: string): Promise<Salida[]> {
  const f = await subirMediaWhatsApp(mediaId, rutaFoto(s.sid, mediaId));
  const hoy = hoyAR();
  let n = 0, repetida = false, patente = '';
  const guardada = await modificar('cars', s.carId, (data: any) => {
    const files = data.files || [];
    patente = data.patente || 'auto sin patente';
    repetida = files.some((x: any) => x.id === f.id);
    if (repetida) return null;
    n = fotosDeSesion(files, s.sid).length + 1;
    const nombre = nombreChofer(D, data.choferId);
    const escrito = limpiarEspacios(sinPatente(caption, data)).replace(/^(fotos?\s+)?(de\s+)?(la\s+)?(entrega|devoluci[oó]n)(?=\s|$)/i, '').trim();
    const nota = ['Chofer: ' + (nombre || 'sin asignar'), recortar(escrito, 150)].filter(Boolean).join(' · ');
    return Object.assign({}, data, { files: files.concat([{ id: f.id, name: nombreFoto({ tipo: s.tipo, fecha: hoy, patente: data.patente, chofer: nombre, numero: n, ext: EXT[f.type] }), cat: 'fotos', type: f.type, size: f.size, fecha: hoy, nota }]) });
  }, u);
  if (repetida) return [];
  if (!guardada) return [txt('No encontré el auto de la sesión. Puede que lo hayan borrado: no guardé la foto.')];
  await auditar(u, 'cars', s.carId);
  // Cada foto estira la sesión, salvo que mientras tanto la hayan cerrado o abierto otra.
  let abierta = false;
  try { abierta = await modificar('app_settings', idSesion(u.tel), (x: any) => x.sid === s.sid && !x.cerrada ? Object.assign({}, x, { ultima: Math.max(x.ultima, Date.now()) }) : null); }
  catch (e) { console.log('No se pudo extender la sesión de fotos:', String(e)); }
  return [txt('📸 Foto ' + n + ' guardada (' + nombreTipo(s) + ' de ' + patente + ').' + (abierta ? ' Al terminar, escribí *listo*.' : ''))];
}
async function verFotos(c: any, tipo: string): Promise<Salida[]> {
  const nombre = nombreTipo({ tipo });
  const L = fotosDeTipo(c.files, tipo);
  if (!L.length) return [txt(c.patente + ' no tiene fotos de ' + nombre + '. Para cargarlas escribí *' + nombre + ' ' + c.patente + '*.')];
  const out: Salida[] = []; let fallaron = 0;
  for (const f of L.slice(0, MAX_FOTOS_ENVIO)) {
    try {
      const x = await salidaArchivo(f, capital(nombre) + ' de ' + c.patente, f.name);
      if (x.tipo === 'media' && f.nota) x.caption += ' · ' + f.nota;
      out.push(x);
    } catch (e) { fallaron++; console.log('No se pudo mandar la foto:', String(e)); }
  }
  if (fallaron) out.push(txt('⚠️ No pude abrir ' + plural(fallaron, 'foto') + '.'));
  if (L.length > MAX_FOTOS_ENVIO) out.push(txt('Son las ' + MAX_FOTOS_ENVIO + ' más recientes de ' + L.length + '. El resto está en la ficha del auto en la app.'));
  return out;
}
// La foto va a la sesión si hay una abierta (o si el texto la abre). Si no, sigue el camino de siempre y
// `previas` lleva el aviso de que la sesión venció.
async function fotoDeSesion(u: Usuario, D: any, m: any, t: string, c: any, caption: string): Promise<{ salidas?: Salida[]; previas: Salida[] }> {
  const media = m.image || m.document;
  if (!m.image && !String(media.mime_type || '').startsWith('image/')) return { previas: [] };
  const tipo = pideSesion(t) || pideVerFotos(t);
  if (tipo && c) {
    const { sesion, salidas } = await abrirSesion(u, D, tipo, c);
    return { salidas: salidas.concat(await guardarFotoSesion(u, D, sesion, media.id, caption)), previas: [] };
  }
  let s: any = null;
  // Si no se puede leer la sesión, las fotos siguen funcionando como siempre.
  try { s = await leerSesion(u); } catch (e) { console.log(String(e)); return { previas: [] }; }
  const estado = estadoSesion(s, (+m.timestamp || 0) * 1000 || Date.now());
  if (estado !== 'abierta' && estado !== 'vencida') return { previas: [] };
  // Un pedido explícito gana: "gasto 25000 aceite", otra patente o "poliza AB123CD".
  const documento = c && buscarCat(limpiarEspacios(sinPatente(t, c)).split(' ')[0], DOC_CATS.filter(x => x[0] !== 'fotos' && x[0] !== 'patente'));
  if (esOtroComando(t) || documento || (c && c.id !== s.carId)) return { previas: [] };
  if (estado === 'abierta') return { salidas: await guardarFotoSesion(u, D, s, media.id, caption), previas: [] };
  // Avisa una sola vez, aunque lleguen varias fotos juntas.
  let aviso = false;
  try { aviso = await modificar('app_settings', idSesion(u.tel), (x: any) => x.sid === s.sid && !x.avisada && !x.cerrada ? Object.assign({}, x, { avisada: true }) : null); }
  catch (e) { console.log(String(e)); }
  if (!aviso) return { previas: [] };
  return { previas: [txt('⌛ La sesión de fotos (' + tituloSesion(D, s) + ') se cerró sola por pasar ' + MINUTOS_SESION + ' minutos sin fotos: ' + textoFotos(cuantasFotos(D, s)) +
    '.\nEsta foto no quedó ahí. Si era de la ' + nombreTipo(s) + ', abrí la sesión de nuevo y volvé a mandarla.')] };
}

async function recibirArchivo(u: Usuario, m: any): Promise<Salida[]> {
  const media = m.image || m.document;
  if (!media || !media.id) return [txt('No pude leer el archivo.')];
  if (!puede(u, 'cargar')) return [txt(sinPermiso())];
  const caption = String(media.caption || '');
  const t = sinAcentos(caption).trim();
  const D = await cargar();
  const c = buscarAuto(D, t);
  const { salidas, previas } = await fotoDeSesion(u, D, m, t, c, caption);
  return salidas || previas.concat(await archivoSuelto(u, D, m, caption, t, c));
}
// Un archivo fuera de una sesión de fotos: gasto, cobro, comprobante, documento o bitácora.
async function archivoSuelto(u: Usuario, D: any, m: any, caption: string, t: string, c: any): Promise<Salida[]> {
  const media = m.image || m.document;
  const hoy = hoyAR();
  const esCobro = /^(cobre|cobro|cobramos|me pago|me pagaron|pago|pagaron|a cuenta)\b/.test(t);
  const cobrado = esCobro ? c || buscarAuto(D, t, true) : null; // un auto vendido también puede tener un pago atrasado
  if (cobrado && leerNumeros(sinPatente(t, cobrado)).length) return prepararCobro(u, D, t, hoy, media.id);
  // Sin un comando conocido en el texto (o si dice que es un gasto), se fija si es un ticket.
  const conComando = esCobro || /\b(comprobante|transferencia|recibo)\b/.test(t) || Boolean(buscarCat(c ? sinPatente(t, c) : t, DOC_CATS));
  // Habla de un pago pero no alcanza con lo escrito (falta el monto o el auto): se lee el comprobante.
  // "pago seguro AB123CD" sigue guardando la póliza, como siempre; "cobré seguro AB123CD" es un cobro.
  const esDocumento = Boolean(buscarCat(c ? sinPatente(t, c) : t, c && !/^(cobr|me pag)/.test(t) ? DOC_CATS : DOC_CATS.filter(x => x[0] !== 'fotos' && x[0] !== 'seguro')));
  const pideCobro = Boolean(ia) && !diceGasto(t) && !esDocumento && (esCobro || (!c && /\b(comprobante|transferencia|recibo)\b/.test(t)));
  if (pideCobro && esCobro && !puede(u, 'cobrar')) return [txt(sinPermiso())];
  let nota = '';
  if (diceGasto(t) || !conComando || pideCobro) {
    const leido = await leerArchivo(u, media.id);
    if (pideCobro && !leido) return [txt('💵 No pude leer el comprobante. Mandá el archivo de nuevo con el monto y la patente escritos abajo, por ejemplo: *cobré 100000 ' + (c ? c.patente : 'AB123CD') + '*')];
    if (leido && !diceGasto(t) && (leido.comprobante || (pideCobro && esCobro))) return puede(u, 'cobrar') ? cobroDesdeArchivo(D, leido, t, c, media.id, hoy) : [txt(sinPermiso())];
    // Dijo que es un gasto y mandó la transferencia con la que lo pagó: los datos salen de ahí.
    const p = leido && leido.comprobante;
    if (p && p.moneda === 'ARS' && !leido.esFactura) Object.assign(leido, { esFactura: true, total: leido.total || p.monto, fecha: leido.fecha || p.fecha, proveedor: leido.proveedor || p.destinatario });
    await cargarDolar(D, hoy);
    const r = gastoDesdeArchivo(D, leido, t, caption, c, media.id, hoy, conComando);
    if (r.salidas) return r.salidas;
    if (r.fallo) nota = '\n(No pude fijarme si era un ticket. Si lo era, mandalo escrito: *gasto MONTO concepto ' + c.patente + '*)';
  }
  if (!c) {
    return [txt('📷 Recibí el archivo, pero no sé de qué auto es. Mandalo de nuevo con la patente escrita abajo, por ejemplo:\n• *AB123CD* (fotos del auto)\n• *comprobante AB123CD* (se guarda en el último cobro)\n• *cobré 100000 AB123CD* (registra el cobro con la foto)\n• *seguro AB123CD* (póliza del seguro)')];
  }
  if (/\b(comprobante|transferencia|recibo)\b/.test(t)) {
    if (!puede(u, 'cobrar')) return [txt(sinPermiso())];
    const p = D.payments.filter((x: any) => x.carId === c.id && !esCobroConDeposito(x)).sort((a: any, b: any) => (String(b.fecha) + b.id).localeCompare(String(a.fecha) + a.id))[0];
    if (!p) return [txt(c.patente + ' no tiene cobros. Mandá la foto con *cobré MONTO ' + c.patente + '* para registrar el cobro con el comprobante.')];
    const f = await subirMediaWhatsApp(media.id);
    const files = (p.files || []).concat([{ id: f.id, name: 'comprobante-' + c.patente + '-' + p.fecha + '.' + EXT[f.type], cat: 'comprobante', type: f.type, size: f.size, fecha: hoy }]);
    await guardar(u, 'payments', Object.assign({}, p, { files }));
    return [txt('📎 Guardé el comprobante en el cobro de ' + montoDe(p) + ' del ' + fecha(p.fecha) + ' (' + c.patente + ').')];
  }
  const cat = buscarCat(sinPatente(t, c), DOC_CATS.filter(x => x[0] !== 'fotos')) as any;
  const categoria = cat ? cat[0] : 'fotos';
  if (categoria === 'fotos' && m.document && !String(m.document.mime_type || '').startsWith('image/')) {
    return [txt('Recibí un PDF para ' + c.patente + '. Decime qué es escribiéndolo abajo del archivo: *seguro ' + c.patente + '*, *cedula ' + c.patente + '*, *vtv ' + c.patente + '*, *titulo ' + c.patente + '* o *contrato ' + c.patente + '*.')];
  }
  const f = await subirMediaWhatsApp(media.id);
  const nombre = (m.document && m.document.filename) || ((categoria === 'fotos' ? 'foto' : categoria) + '-' + c.patente + '-' + hoy + '.' + EXT[f.type]);
  const files = (c.files || []).concat([{ id: f.id, name: nombre, cat: categoria, type: f.type, size: f.size, fecha: hoy }]);
  await guardar(u, 'cars', Object.assign({}, c, { files }));
  return [txt((categoria === 'fotos' ? '📷 Guardada en la bitácora de fotos de ' + c.patente + '.' : '📄 Guardado como ' + cat[1].toLowerCase() + ' de ' + c.patente + '.') + nota)];
}

/* ======================================================================
   Interpretar mensajes en lenguaje libre con Claude (opcional)
   ====================================================================== */

const ia = IA_KEY ? new Anthropic({ apiKey: IA_KEY, maxRetries: 1, timeout: 25000 }) : null;

const PROMPT_IA = `Sos el intérprete del bot de WhatsApp de LD Rental, una empresa que alquila y financia autos a choferes de aplicaciones de viaje en Argentina.
Tu única tarea es traducir el mensaje del usuario a UNO de los comandos de abajo y llamar a la herramienta "comando" con el texto exacto del comando. No respondas con datos ni cálculos: el bot los saca de la base de datos después.
Si el mensaje no se puede expresar con un comando, o falta un dato imprescindible (un monto, qué auto), no llames a la herramienta: respondé en texto, en una o dos oraciones en castellano rioplatense, pidiendo lo que falta o diciendo qué sí podés hacer. Nunca inventes montos, patentes, fechas ni nombres.
Usá las patentes y los nombres del catálogo de la flota. Si el usuario menciona un auto por su modelo, color, número de flota o chofer ("el Onix blanco", "el de Juan"), usá la patente correspondiente. Si hay más de un auto posible, preguntá cuál.
Las cargas de datos se confirman con un botón antes de guardarse, así que traducí también los pedidos de carga.

Comandos (PATENTE = patente del catálogo; NOMBRE = nombre del chofer como figura en el catálogo; MONTO = número sin puntos; FECHA = dd/mm/aaaa):
- resumen
- cobros hoy | cobros semana | cobros mes
- quien no pago
- deudas | top deudores | deuda PATENTE | deuda NOMBRE
- atrasados   (choferes que deben, con los días de atraso y un botón para recordarles el pago; solo lista, no le manda nada a nadie)
- cuenta NOMBRE   (estado de cuenta del chofer)
- esperado | financiados | tablero | flota | libres | puntualidad | multas | taller
- PATENTE   (ficha del auto)
- NOMBRE   (ficha del chofer)
- historial PATENTE   (choferes que tuvo el auto)
- portal NOMBRE   (link del portal del chofer)
- vencimientos | vencimientos DIAS | vencimientos PATENTE
- service | service PATENTE
- gastos mes | gastos PATENTE | rentabilidad PATENTE | ranking rentabilidad
- stock | lista de compra
- doc PATENTE | doc PATENTE CATEGORIA   (CATEGORIA: cedula, titulo, poliza, credencial, certificado, vtv, patente, contrato, manual, fotos)
- entrega PATENTE | devolucion PATENTE   (empieza a guardar las fotos que se manden de la entrega o la devolución del auto)
- listo   (terminó de mandar las fotos de la entrega o la devolución)
- fotos entrega PATENTE | fotos devolucion PATENTE   (muestra las últimas fotos guardadas de ese tipo)
- buscar TEXTO   (marca, modelo, color o número de flota)
- cobre MONTO PATENTE [efectivo|transferencia|mp] [FECHA]   (registra un cobro; agregá "a cuenta" o "parcial" si corresponde, y el nombre del chofer si lo dice)
- cobre seguro MONTO PATENTE   (el chofer pagó el seguro del auto, que se cobra aparte en pesos)
- gasto MONTO DESCRIPCION [PATENTE] [FECHA]   (si es seguro o patente y dice el mes o cuántos meses cubre, agregalo al final: "noviembre", "noviembre y diciembre", "2 meses")
- km PATENTE KILOMETROS
- recordame FECHA TEXTO
- use CANTIDAD NOMBRE_DEL_REPUESTO [PATENTE]   (descuenta stock)
- valor PATENTE MONTO   (cambia el alquiler semanal)
- asignar PATENTE NOMBRE [MONTO]
- service PATENTE ITEM km KILOMETROS MONTO   (ITEM: aceite, filtro de aire, habitaculo, frenos, bateria, correa, refrigerante, liquido de frenos, bujias, alineacion, neumaticos, matafuegos)
- vtv|seguro|impuesto|cedula|oblea|hidraulica|habilitacion PATENTE FECHA   (vencimiento renovado)
- deshacer   (deshace la última carga que hizo la persona por WhatsApp: "borrá lo último que cargué", "me equivoqué, sacalo"; muestra cuál es y pide confirmación)
- ayuda`;

function catalogoIA(D: any, hoy: string): string {
  const autos = D.cars.map((c: any) => '- ' + (c.patente || 'sin patente') + ': ' + [descAuto(c), c.color, c.numeroFlota ? 'flota ' + c.numeroFlota : '', (TIPOS[c.tipo] || c.tipo || '').toLowerCase(), c.choferId ? 'chofer ' + nombreChofer(D, c.choferId) : 'sin chofer'].filter(Boolean).join(', '));
  const choferes = choferesActivos(D).map((d: any) => d.nombre);
  return 'Hoy es ' + DIAS_SEMANA[diaSemana(hoy)] + ' ' + fecha(hoy) + '.\n\nAutos de la flota:\n' + (autos.join('\n') || '(ninguno)') + '\n\nChoferes activos: ' + (choferes.join(', ') || '(ninguno)') +
    '\n\nRepuestos en stock: ' + (D.repuestos.filter((r: any) => !r.inactivo).map((r: any) => r.nombre).join(', ') || '(ninguno)');
}
async function interpretarConIA(u: Usuario, D: any, texto: string, hoy: string): Promise<{ comando?: string; respuesta?: string } | null> {
  if (!ia) return null;
  const usaFallback = /^claude-(opus-5|fable-5)/.test(IA_MODEL);
  const params: any = {
    model: IA_MODEL,
    max_tokens: 4000,
    system: [
      { type: 'text', text: PROMPT_IA, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: catalogoIA(D, hoy) },
    ],
    tools: [{
      name: 'comando',
      description: 'Ejecuta un comando del bot de LD Rental. Recibe el comando exacto, con la sintaxis de la lista.',
      strict: true,
      input_schema: { type: 'object', properties: { comando: { type: 'string', description: 'El comando, por ejemplo "deuda AB123CD" o "cobre 100000 AB123CD transferencia".' } }, required: ['comando'], additionalProperties: false },
    }],
    tool_choice: { type: 'auto' },
    messages: [{ role: 'user', content: texto }],
  };
  if (!IA_MODEL.includes('haiku')) params.output_config = { effort: 'low' };
  if (usaFallback) { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }
  try {
    const r: any = usaFallback ? await ia.beta.messages.create(params) : await ia.messages.create(params);
    if (r.stop_reason === 'refusal') return null;
    for (const b of r.content || []) if (b.type === 'tool_use' && b.name === 'comando' && b.input && typeof b.input.comando === 'string') return { comando: b.input.comando };
    const respuesta = (r.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
    return respuesta ? { respuesta } : null;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) console.log('IA: la clave ANTHROPIC_API_KEY no es válida');
    else if (e instanceof Anthropic.RateLimitError) console.log('IA: límite de uso alcanzado');
    else if (e instanceof Anthropic.APIError) console.log('IA: error ' + e.status + ': ' + e.message);
    else console.log('IA: no se pudo consultar:', String(e));
    anotarFallo(u, 'La IA no pudo interpretar el mensaje', e);
    return null;
  }
}

/* ======================================================================
   Responder un mensaje de texto
   ====================================================================== */

async function responder(u: Usuario, D: any, texto: string, desdeIA = false): Promise<Salida[]> {
  const hoy = hoyAR();
  const sinSaludo = texto.replace(/^\s*(hola|holis|buenas|buen d[ií]a|buenos d[ií]as|buenas tardes|buenas noches)\b[\s,.!]*/i, '');
  if (sinSaludo.trim().length > 2) texto = sinSaludo;
  const t = limpiarEspacios(sinAcentos(texto).replace(/[¿?¡!]/g, ' '));
  const conFinanzas = (f: () => string) => puede(u, 'finanzas') ? [txt(f())] : [txt(sinPermiso())];

  if (!t || /^(hola|holis|buenas|buen dia|buenos dias|buenas tardes|buenas noches|menu|inicio|opciones|help|comandos|start)\b/.test(t)) return menu(u);
  if (/^ayuda\b/.test(t)) return /cargar|carga/.test(t) ? [txt(ayudaCargar(u))] : menu(u);
  if (/^(como cargo|cargar datos|ayuda cargar|como cargar)\b/.test(t)) return [txt(ayudaCargar(u))];

  // --- Deshacer la última carga --- (un "sí" suelto solo vale si lo último que preguntó el bot fue eso)
  if (u.pide && !desdeIA && diceSi(t)) return await ejecutar(u, { a: 'deshacer', i: u.pide });
  if (u.pide && !desdeIA && diceNo(t)) return [txt(NO_DESHICE)];
  if (pideDeshacer(t)) return await prepararDeshacer(u, D);

  // --- Fotos de entrega y devolución ---
  const tipoVer = pideVerFotos(t);
  if (tipoVer) { const c = autoDeSesion(D, t); return c ? await verFotos(c, tipoVer) : [faltaAuto(t, 'fotos ' + nombreTipo({ tipo: tipoVer }))]; }
  const tipoSesion = pideSesion(t);
  if (tipoSesion) {
    if (!puede(u, 'cargar')) return [txt(sinPermiso())];
    const c = autoDeSesion(D, t);
    return c ? (await abrirSesion(u, D, tipoSesion, c)).salidas : [faltaAuto(t, nombreTipo({ tipo: tipoSesion }))];
  }
  if (diceListo(t)) return puede(u, 'cargar') ? await cerrarSesion(u) : [txt(sinPermiso())];

  // --- Cargas (empiezan con un verbo) ---
  if (/^(registra(r)?\s+)?(un\s+)?(cobre|cobro|cobramos|cobrar|me pago|me pagaron|pago|pagaron|abono|a cuenta|pago a cuenta)\b/.test(t) && leerNumeros(t).length) return prepararCobro(u, D, t, hoy);
  if (/^(gasto|gaste|gastamos|pague|pagamos|compre|compramos)\b/.test(t)) return prepararGasto(u, D, t, texto, hoy);
  if (/^(km|kms|kilometraje|kilometros)\b/.test(t) && buscarAuto(D, t)) return prepararKm(u, D, t);
  if (/^(recordame|recorda|recordar|recordatorio|acordate)\b/.test(t)) return prepararRecordatorio(u, t, texto, hoy);
  if (/^(use|usamos|usaron|saque|sacamos|consumi|consumimos|descontar|descontame|descontá)\b/.test(t)) return prepararStock(u, D, t, hoy);
  if (/^(valor|nuevo valor|alquiler semanal|precio semanal|subir alquiler|subile|bajale)\b/.test(t) && leerNumeros(sinPatente(t, buscarAuto(D, t))).length) return prepararValor(u, D, t, hoy);
  if (/^(asignar|asigna|asignale|asignarle|entregar|entregale)\b/.test(t)) return prepararAsignar(u, D, t, hoy);
  if (/^(service|hice|hicimos|se hizo|cambie|cambiamos|se cambio|cambio de)\b/.test(t)) {
    const c = buscarAuto(D, t);
    if (c && (buscarCat(sinPatente(t, c), MANT_ITEMS) || leerNumeros(sinPatente(t, c)).length)) return prepararService(u, D, t, hoy);
  }
  const vencCmd = VENC.find(v => v[2].some(p => new RegExp('^' + p + 's?\\b').test(t)));
  if (vencCmd) { const c = buscarAuto(D, t); if (c && leerFecha(sinPatente(t, c), hoy)) return prepararVencimiento(u, D, t, hoy, vencCmd); }
  if (/^(doc|docs|documento|documentos|mandame|pasame|enviame)\b/.test(t)) {
    const c = buscarAuto(D, t);
    if (c) return await mandarDocumento(D, c, t);
    if (/^(doc|docs|documento|documentos)\b/.test(t)) return [txt('¿De qué auto? Por ejemplo: *doc AB123CD* o *doc AB123CD seguro*')];
  }

  // --- Consultas ---
  const atrasados = t.match(/^(?:(?:ver|lista de|listar|quienes estan|los|choferes) )*atrasados(?: pagina (\d+))?[.,]*$/);
  if (atrasados) return puede(u, 'recordar') ? choferesAtrasados(D, hoy, +(atrasados[1] || 1)) : [txt(sinPermiso())];
  const c = buscarAuto(D, t) || autoUnicoPorTexto(D, t);
  const choferesEn = () => buscarChoferes(D, c ? sinPatente(t, c) : t);
  const unChofer = (f: (d: any) => Salida[] | string): Salida[] => {
    const L = choferesEn();
    if (L.length === 1) { const r = f(L[0]); return typeof r === 'string' ? [txt(r)] : r; }
    if (L.length > 1) return [txt('Encontré varios choferes:\n' + L.slice(0, 10).map((d: any) => '• ' + d.nombre).join('\n') + '\n\nEscribí el nombre completo.')];
    return [];
  };

  if (/^resumen\b/.test(t) || (/como viene|como va|como estamos/.test(t) && !c && !choferesEn().length)) return [txt(resumen(D, hoy))];
  if (/\btop\b|mas deben|debe mas|deben mas|mayores deudores|peores pagadores|los que mas/.test(t)) return [txt(topDeudores(D, hoy))];
  if (/(quien|quienes).*(no pag|falta)|no pag(o|aron)|faltan pagar|falta pagar|pendientes de pago/.test(t)) return [txt(quienNoPago(D, hoy))];
  if (/\bespera(do|mos)?\b|deberia entrar|tendria que entrar|falta cobrar|proyeccion/.test(t)) return [txt(esperado(D, hoy))];
  if (/\bcuenta\b|estado de cuenta|saldo de/.test(t) && !/a cuenta/.test(t)) {
    const r = unChofer(d => estadoDeCuenta(D, d, hoy)); if (r.length) return r;
    if (c && c.choferId) return [txt(estadoDeCuenta(D, chofer(D, c.choferId), hoy))];
  }
  if (/\b(deuda|debe|deben|mora|atrasad|morosos|deudas)/.test(t)) {
    if (c) return [txt(deudaDeAuto(D, c, hoy))];
    const r = unChofer(d => {
      const autos = D.cars.filter((x: any) => x.choferId === d.id && esContrato(x));
      return autos.length ? autos.map((x: any) => deudaDeAuto(D, x, hoy)).join('\n\n') : d.nombre + ' no tiene auto con contrato activo.';
    });
    return r.length ? r : [txt(listaDeudas(D, hoy))];
  }
  if (/\bcobr|\bingres|entro|\brecaud|factur/.test(t)) {
    if (/\bhoy\b/.test(t)) return [txt(cobrosHoy(D, hoy))];
    if (/\bsemana/.test(t)) return [txt(cobrosPeriodo(D, hoy, 'semana'))];
    if (/\bmes\b/.test(t)) return [txt(cobrosPeriodo(D, hoy, 'mes'))];
    return [txt(cobrosGeneral(D, hoy))];
  }
  if (/financiad/.test(t)) { await dolarParaKuotta(D, D.cars, hoy); return [txt(financiados(D, hoy))]; }
  if (/tablero/.test(t)) {
    if (puede(u, 'finanzas')) await cargarDolar(D, hoy);
    return conFinanzas(() => tablero(D, hoy));
  }
  if (/rentab|ganancia|\brinde\b|rendimiento|mas rentable|\bneto\b/.test(t)) {
    if (!puede(u, 'finanzas')) return [txt(sinPermiso())];
    await cargarDolar(D, hoy);
    if (c) return [txt(rentabilidad(D, c, hoy))];
    return [txt(rankingRentabilidad(D, hoy))];
  }
  if (/^flota\b|cuantos autos/.test(t)) return [txt(flota(D))];
  if (/libre|disponib|sin chofer|parados/.test(t)) return [txt(libres(D, hoy))];
  if (/historial|choferes que tuvo|quien lo tuvo/.test(t) && c) return [txt(historialAuto(D, c, hoy))];
  if (/\bportal\b/.test(t)) {
    const r = unChofer(d => linkPortal(d)); if (r.length) return r;
    if (c && c.choferId) return [txt(linkPortal(chofer(D, c.choferId)))];
    return [txt('¿De qué chofer? Por ejemplo: *portal Juan*')];
  }
  if (/puntual/.test(t)) {
    const r = unChofer(d => { const s = puntualidad(D, d.id, hoy); return s == null ? d.nombre + ' todavía no tiene datos de puntualidad.' : '⏱️ Puntualidad de ' + d.nombre + ': ' + s + '/100'; });
    return r.length ? r : [txt(rankingPuntualidad(D, hoy))];
  }
  if (/venc/.test(t)) {
    if (c) return [txt(vencimientos(D, hoy, 0, c))];
    const n = leerNumeros(t)[0];
    return [txt(vencimientos(D, hoy, n && n.valor > 0 && n.valor <= 365 ? Math.round(n.valor) : AVISO_SOFT))];
  }
  if (/service|mantenimiento/.test(t)) return [txt(c ? serviceAuto(c, hoy) : serviceFlota(D, hoy))];
  if (/gasto/.test(t)) return [txt(c ? gastosAuto(D, c, hoy) : gastosMes(D, hoy))];
  if (/lista de compra|que comprar|que hay que comprar|compras/.test(t)) return [txt(listaDeCompra(D))];
  if (/stock|repuesto/.test(t)) return [txt(stock(D))];
  if (/multa/.test(t)) return [txt(multas(D))];
  if (/taller/.test(t)) return [txt(taller(D, hoy))];
  if (/^(buscar|busca|busco|encontrar)\b/.test(t)) {
    const L = buscarAutosPorTexto(D, t);
    if (L.length === 1) return fichaAuto(D, L[0], hoy);
    if (L.length) return [txt('🔎 Encontré ' + L.length + ' autos:\n' + L.slice(0, 20).map((x: any) => '• ' + tituloAuto(x) + (x.color ? ' ' + x.color : '') + (x.choferId ? ' — ' + nombreChofer(D, x.choferId) : '')).join('\n'))];
    return [txt('No encontré autos con "' + t.replace(/^(buscar|busca|busco|encontrar)\s*/, '') + '".')];
  }
  if (/^(whatsapp|wa|chat|telefono|tel)\b/.test(t)) {
    const r = unChofer(d => d.tel ? 'Chat con ' + d.nombre + ': ' + waLink(d.tel) : d.nombre + ' no tiene teléfono cargado.'); if (r.length) return r;
  }

  const conIA = async (): Promise<Salida[] | null> => {
    if (desdeIA || !ia) return null;
    const r = await interpretarConIA(u, D, texto, hoy);
    if (r && r.comando) {
      const salida = await responder(u, D, r.comando, true);
      if (salida.length) return salida;
    }
    return r && r.respuesta ? [txt(r.respuesta)] : null;
  };
  // "Voy a sacar las fotos de la entrega del AB123CD": con la patente sola se iría a la ficha.
  const deEntrega = hablaDeEntrega(t);
  if (deEntrega) { const salida = await conIA(); if (salida) return salida; }

  // --- Fichas ---
  if (c) return fichaAuto(D, c, hoy);
  const ch = choferesEn();
  if (ch.length === 1) return fichaChofer(D, ch[0], hoy, u);
  if (ch.length > 1) return [txt('Encontré varios choferes:\n' + ch.slice(0, 10).map((d: any) => '• ' + d.nombre).join('\n') + '\n\nEscribí el nombre completo.')];
  const porModelo = buscarAutosPorTexto(D, t);
  if (porModelo.length === 1) return fichaAuto(D, porModelo[0], hoy);
  if (porModelo.length > 1 && porModelo.length <= 10 && t.split(' ').length <= 3) {
    return [{ tipo: 'lista', boton: 'Ver autos', texto: 'Encontré ' + porModelo.length + ' autos. ¿Cuál?', filas: porModelo.map((x: any) => ({ id: 'cmd:' + x.patente, titulo: x.patente, desc: [descAuto(x), x.color, x.choferId ? nombreChofer(D, x.choferId) : 'sin chofer'].filter(Boolean).join(' · ') })) }];
  }

  // --- Lenguaje libre ---
  const salida = deEntrega ? null : await conIA();
  if (salida) return salida;
  return [txt('No te entendí 🤔\nEscribí *menú* para ver las opciones' + (puede(u, 'cargar') ? ' o *ayuda cargar* para ver cómo cargar datos.' : '.'))];
}

/* ======================================================================
   Notas de voz (opcional)
   ====================================================================== */

// Pasa el audio a texto con OpenAI. Devuelve '' si no se escucha nada o si la API falla.
async function transcribir(u: Usuario, mediaId: string): Promise<string> {
  const { bytes, tipo } = await bajarMediaWhatsApp(mediaId, AUDIOS, 'Mandá una nota de voz o escribime el mensaje.');
  try {
    const r = await fetch(URL_TRANSCRIPCION, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + VOZ_KEY },
      body: pedidoTranscripcion(bytes, tipo, VOZ_MODEL),
      signal: AbortSignal.timeout(50000),
    });
    if (!r.ok) { console.log('Voz: error ' + r.status + ':', await r.text()); anotarFallo(u, 'No se pudo pasar el audio a texto: error ' + r.status); return ''; }
    return limpiarTranscripcion(await r.json());
  } catch (e) {
    console.log('Voz: no se pudo transcribir:', String(e));
    anotarFallo(u, 'No se pudo pasar el audio a texto', e);
    return '';
  }
}
async function recibirAudio(u: Usuario, m: any): Promise<Salida[]> {
  if (!VOZ_KEY) return [txt('🎧 Las notas de voz todavía no están habilitadas, perdón. Escribime el mensaje y te ayudo, o mandá *menú* para ver las opciones.')];
  if (!m.audio?.id) return [txt('No pude leer el audio.')];
  const texto = await transcribir(u, m.audio.id);
  if (!texto) return [txt('🎧 No pude entender el audio. Probá de nuevo o escribime el mensaje.')];
  u.entendido = texto;
  // Se manda antes de procesar: si después algo falla, igual se ve qué se entendió.
  await enviar(m.from, txt('Entendí: ' + texto));
  return await responder(u, await cargar(), texto);
}

/* ======================================================================
   Webhook
   ====================================================================== */

// Meta puede reenviar el mismo mensaje si tardamos: se ignoran los repetidos.
const vistos = new Set<string>();
function yaVisto(id: string): boolean {
  if (!id) return false;
  if (vistos.has(id)) return true;
  vistos.add(id);
  if (vistos.size > 500) vistos.delete(vistos.values().next().value as string);
  return false;
}

// Meta firma el cuerpo exacto: "sha256=" + HMAC-SHA256 en hex con el App Secret.
// crypto.subtle.verify recalcula la firma y la compara en tiempo constante.
async function firmaValida(cuerpo: ArrayBuffer, firma: string | null): Promise<boolean> {
  const hex = /^sha256=([0-9a-f]{64})$/i.exec(firma || '')?.[1];
  if (!hex) return false;
  const bytes = Uint8Array.from(hex.match(/../g)!, x => parseInt(x, 16));
  const clave = await crypto.subtle.importKey('raw', new TextEncoder().encode(APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return await crypto.subtle.verify('HMAC', clave, bytes, cuerpo);
}

async function procesar(m: any): Promise<void> {
  const autorizado = USUARIOS.find(x => x.tel === normTel(m.from));
  if (!autorizado) { console.log('Ignorado, número no autorizado:', m.from); return; }
  if (yaVisto(m.id)) return;
  await marcarLeido(m.id);
  const u: Usuario = { ...autorizado, cambios: [], fallos: [], pide: await tomarPregunta(autorizado) };
  let salidas: Salida[] = [];
  try {
    if (m.type === 'text') {
      salidas = await responder(u, await cargar(), m.text?.body || '');
    } else if (m.type === 'interactive') {
      const r = m.interactive?.button_reply || m.interactive?.list_reply || {};
      const id = String(r.id || '');
      if (id === 'no') salidas = [txt(u.pide ? NO_DESHICE : 'Cancelado 👍 No guardé nada.')];
      else if (id.startsWith('ok:')) { let a: any = null; try { a = JSON.parse(id.slice(3)); } catch (_) { /* id inválido */ } salidas = await ejecutar(u, a); }
      else if (id.startsWith('cmd:')) salidas = await responder(u, await cargar(), id.slice(4));
      else salidas = [txt('No entendí esa opción. Escribí *menú*.')];
    } else if (m.type === 'button') {
      salidas = await responder(u, await cargar(), m.button?.text || '');
    } else if (m.type === 'image' || m.type === 'document') {
      salidas = await recibirArchivo(u, m);
    } else if (m.type === 'audio') {
      salidas = await recibirAudio(u, m);
    } else {
      salidas = [txt('Por ahora entiendo texto, ' + (VOZ_KEY ? 'notas de voz, ' : '') + 'fotos y PDF. Escribí *menú* para ver las opciones.')];
    }
  } catch (err) {
    console.log('Error respondiendo:', String(err));
    anotarFallo(u, textoError(err));
    salidas = [txt('Tuve un problema: ' + ((err as Error).message || 'error desconocido') + '. Probá de nuevo en un rato.')];
  }
  await registrarCarga(u); // también si algo falló en el medio: lo que llegó a guardarse se puede deshacer
  // Si la respuesta no sale, quien escribió no se entera de nada: también queda anotado. Los demás mensajes siguen.
  try {
    for (const s of salidas) { const mal = await enviar(m.from, s); if (mal) anotarFallo(u, 'WhatsApp no aceptó la respuesta del bot: ' + mal); }
  } catch (e) {
    console.log('No se pudo mandar la respuesta:', String(e));
    anotarFallo(u, 'No se pudo mandar la respuesta del bot', e);
  }
  await guardarFallo(u, m);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    if (!VERIFY_TOKEN) {
      console.warn('Webhook: falta el secret WHATSAPP_VERIFY_TOKEN, no se puede verificar la dirección en Meta.');
      return new Response('Forbidden', { status: 403 });
    }
    const ok = url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === VERIFY_TOKEN;
    const challenge = url.searchParams.get('hub.challenge');
    return ok && challenge ? new Response(challenge, { status: 200 }) : new Response('Forbidden', { status: 403 });
  }
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  // El cuerpo se lee una sola vez y crudo: la firma es sobre los bytes exactos.
  let cuerpo: ArrayBuffer;
  try { cuerpo = await req.arrayBuffer(); } catch (_) { return new Response('OK', { status: 200 }); }
  if (!APP_SECRET) {
    console.warn('Webhook: falta el secret WHATSAPP_APP_SECRET, NO se está validando la firma de Meta.');
  } else if (!await firmaValida(cuerpo, req.headers.get('X-Hub-Signature-256'))) {
    console.warn('Webhook: pedido rechazado, la firma de Meta falta o no es válida.');
    return new Response('Forbidden', { status: 403 });
  }

  let payload: any = null;
  try { payload = JSON.parse(new TextDecoder().decode(cuerpo)); } catch (_) { return new Response('OK', { status: 200 }); }
  const mensajes: any[] = [];
  for (const e of payload?.entry || []) for (const ch of e.changes || []) for (const m of ch.value?.messages || []) mensajes.push(m);

  // Se responde enseguida a Meta y el trabajo sigue en segundo plano, así Meta
  // no reintenta mientras se consulta la base o la IA.
  const trabajo = (async () => { for (const m of mensajes) await procesar(m); })();
  const runtime = (globalThis as any).EdgeRuntime;
  if (runtime && typeof runtime.waitUntil === 'function') runtime.waitUntil(trabajo);
  else await trabajo;
  return new Response('EVENT_RECEIVED', { status: 200 });
});
