// Junta los ajustes compartidos cuando dos celulares los cambian a la vez. Compara tres versiones de cada clave:
// `antes` (lo último que este celular vio en el servidor), `servidor` (lo que hay ahora) y `mio` (lo de este celular).
// Lo que cambió uno solo se conserva; si los dos cambiaron lo mismo, gana el cambio más nuevo y se informa el choque.
import { igual } from '../supabase/functions/_shared/historial-cambios.js';

// Listas: se juntan elemento por elemento, reconociéndolos por este campo. Cada elemento va entero, así no se mezclan
// mitades de dos ediciones. Las listas que no están acá, o con elementos sin ese campo, se tratan como un solo valor.
const LISTAS = {
  papelera: 'id', autoseguroFondo: 'id', cajaChica: 'id', anuncios: 'id', desafiosMes: 'id', kitsPanol: 'id', inventariosPanol: 'id',
  bitacoraDecisiones: 'id', mensajesProgramados: 'id', candidatosCompra: 'id', checklistsTrabajo: 'id', gpsZonas: 'id', guiasChofer: 'id',
  multasJurisdicciones: 'id', patenteLugares: 'id', metasFlota: 'tipo', indiceSaludHistorial: 'mes', patrimonioHistorial: 'mes', chequeosNegocio: 'fecha',
};
const LISTAS_SIMPLES = ['mesesCerrados', 'featuresMostradas'];
// Grupos de datos: se juntan dato por dato. El modelo de contrato y la configuración de ARCA no están a propósito:
// son datos que se revisan juntos y no se pueden mezclar.
const GRUPOS = ['docNumeros', 'cierresSesion', 'mesesCerradosPor', 'fichasModelo', 'permisosSecciones', 'sitioEmpresa', 'gpsConfig'];
// Los que además se juntan por dentro: qué ve cada rol, y a qué choferes ya se les mandó cada mensaje.
const POR_DENTRO = ['permisosSecciones', 'mensajesProgramados'];

const esObjeto = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function juntarUno(antes, servidor, mio, ctx, porDentro) {
  if (igual(mio, antes) || igual(mio, servidor)) return servidor;
  if (igual(servidor, antes)) return mio;
  if (porDentro && esObjeto(servidor) && esObjeto(mio)) return juntarGrupo(antes, servidor, mio, ctx, true);
  return ctx.elegir(servidor, mio);
}
function juntarGrupo(antes, servidor, mio, ctx, porDentro) {
  const a = antes || {}, out = {};
  new Set(Object.keys(servidor).concat(Object.keys(mio))).forEach(k => {
    const v = juntarUno(a[k], servidor[k], mio[k], ctx, porDentro);
    if (v !== undefined) out[k] = v;
  });
  return out;
}
// Lista -> Map por identidad, o null si algún elemento no la tiene o está repetida.
function indexar(lista, idDe) {
  const m = new Map();
  for (const x of lista) {
    const id = idDe(x);
    if (id == null || id === '' || m.has(id)) return null;
    m.set(id, x);
  }
  return m;
}
function juntarLista(antes, servidor, mio, idDe, ctx, porDentro) {
  const A = indexar(antes || [], idDe), D = indexar(servidor, idDe), M = indexar(mio, idDe);
  if (!A || !D || !M) return ctx.elegir(servidor, mio);
  // Lo que agregó este celular va adelante o atrás, según dónde lo pone cada pantalla.
  const mios = [...M.keys()], primero = mios.findIndex(id => D.has(id));
  const delante = mios.slice(0, Math.max(0, primero)), detras = mios.slice(Math.max(0, primero)).filter(id => !D.has(id));
  return delante.concat([...D.keys()], detras)
    .map(id => juntarUno(A.get(id), D.get(id), M.get(id), ctx, porDentro)).filter(x => x !== undefined);
}

// Devuelve { valor, choque }: `choque` es true si los dos cambiaron lo mismo y hubo que elegir (`ganaMio`).
export function juntarAjuste(clave, antes, servidor, mio, ganaMio) {
  if (servidor === undefined) return { valor: mio, choque: false }; // el servidor todavía no tiene ese ajuste
  const ctx = { choque: false, elegir: (s, m) => { ctx.choque = true; return ganaMio ? m : s; } };
  // Numeración de documentos: queda el número más alto, para no repetir uno ya usado. No hay nada que avisar.
  if (clave === 'docNumeros') ctx.elegir = (s, m) => Math.max(+s || 0, +m || 0);
  const dentro = POR_DENTRO.includes(clave), listas = Array.isArray(servidor) && Array.isArray(mio);
  let valor;
  if (igual(mio, antes) || igual(mio, servidor)) valor = servidor;
  else if (igual(servidor, antes)) valor = mio;
  else if (GRUPOS.includes(clave) && esObjeto(servidor) && esObjeto(mio)) valor = juntarGrupo(antes, servidor, mio, ctx, dentro);
  else if (listas && LISTAS_SIMPLES.includes(clave)) valor = juntarLista(antes, servidor, mio, x => x, ctx).slice().sort();
  else if (listas && LISTAS[clave]) {
    const campo = LISTAS[clave];
    valor = juntarLista(antes, servidor, mio, x => x && x[campo], ctx, dentro);
    if (campo === 'mes' || campo === 'fecha') valor = valor.slice().sort((a, b) => String(a[campo]).localeCompare(String(b[campo])));
  } else valor = ctx.elegir(servidor, mio);
  return { valor, choque: ctx.choque };
}

const NOMBRES = {
  companyName: 'nombre de la empresa', companyLogo: 'logo', companyPhone: 'teléfono de la empresa', telefonoEmergencia: 'teléfono de emergencia', protocoloEmergencia: 'protocolo de emergencia',
  anuncios: 'anuncios', tipoDolar: 'dólar', dolarPrecio: 'dólar', dolarManual: 'dólar', pagoAlias: 'alias de pago', pagoCbu: 'CBU', pagoTitular: 'titular de la cuenta', pagoCuit: 'CUIT', pagoBanco: 'banco', pagoNota: 'aclaración de pago',
  notaInterna: 'nota interna', kitsPanol: 'kits del pañol', bitacoraDecisiones: 'bitácora de decisiones', metasFlota: 'metas de la flota', aprobacionUmbral: 'monto de aprobación', valorHoraMecanico: 'valor de la hora',
  mensajesProgramados: 'mensajes programados', candidatosCompra: 'autos para comprar', checklistsTrabajo: 'checklists', gpsConfig: 'GPS', bienvenidaTexto: 'mensaje de bienvenida', bienvenidaReglas: 'reglas de bienvenida',
  guiasChofer: 'guías para el chofer', fichasModelo: 'fichas por modelo', sitioEmpresa: 'página de la empresa', permisosSecciones: 'qué ve cada rol', contratoModelo: 'modelo de contrato', arca: 'ARCA',
  multasJurisdicciones: 'dónde consultar multas', patrimonioCaja: 'caja del patrimonio', patrimonioDeudas: 'deudas del patrimonio', avisosErrores: 'avisos cuando algo falla',
};
export const nombresAjustes = claves => [...new Set([...claves].map(k => NOMBRES[k] || 'otros ajustes'))].join(', ');
