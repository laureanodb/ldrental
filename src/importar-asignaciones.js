// Importación del historial desde planillas (CSV o Excel). Cuatro planillas:
//   tramos:  patente, chofer, inicio, fin, tarifa semanal, tarifa desde, depósito, semana adelantada, observaciones
//   tarifas: patente, chofer, tarifa, vigente desde
//   deudas:  chofer, patente, descripción, monto total, cantidad de cuotas, inicio
//   pagos:   patente, chofer, fecha, monto, concepto, medio de pago, observaciones
// Primero se arma un plan (vista previa con errores y avisos) y recién al confirmar se guarda.
// No duplica: lo que ya está cargado (mismo chofer, auto y fecha) se saltea.
// Sin DOM ni base de datos: planificar() es puro; aplicarPlan() recibe la función de guardar.
import { normTexto, normPatente } from '../supabase/functions/_shared/multas-csv.js';
import { agregarTarifa, tarifasContrato } from '../supabase/functions/_shared/tarifas.js';
import { cerrarTramosViejos } from './asignaciones.js';
import { leerFechaTexto, fechaAmbigua, revisarOrdenFechas, fechaDMA, textoConFechasDMA } from './fechas.js';
import { desdeReal, tramoContiene } from './tramos.js';
import { tramosCerrados, tramosCerradosEnFecha, mejorTramo, fueAlquiler, planImputacion, camposCobroCerrado, marcaDeAjeno } from './imputacion-cierre.js';
import { esCobroConDeposito } from '../supabase/functions/_shared/depositos.js';
import { buscarCobroDuplicado, cobrosCargados, mismaOperacion, refsDeCobro } from '../supabase/functions/_shared/cobro-duplicado.js';

export const PLANILLAS = {
  tramos: { titulo: 'Tramos de choferes por auto', columnas: ['patente', 'chofer', 'inicio', 'fin', 'tarifa_semanal', 'tarifa_desde', 'deposito', 'semana_adelantada', 'observaciones'], obligatorias: ['patente', 'chofer', 'inicio'] },
  tarifas: { titulo: 'Cambios de tarifa', columnas: ['patente', 'chofer', 'tarifa', 'vigente_desde'], obligatorias: ['patente', 'tarifa', 'vigente_desde'] }, // sin chofer: el que hoy tiene el auto
  deudas: { titulo: 'Cuotas / otras deudas', columnas: ['chofer', 'patente', 'descripcion', 'monto_total', 'cantidad_de_cuotas', 'inicio'], obligatorias: ['chofer', 'descripcion', 'monto_total'] },
  pagos: { titulo: 'Pagos', columnas: ['patente', 'chofer', 'fecha', 'monto', 'concepto', 'medio_de_pago', 'observaciones'], obligatorias: ['patente', 'chofer', 'fecha', 'monto', 'concepto'] },
};
// Encabezados con otras palabras que también se aceptan.
const SINONIMOS = { tarifa: 'tarifa_semanal', monto_semanal: 'tarifa_semanal', semanal: 'tarifa_semanal', desde: 'vigente_desde', vigencia: 'vigente_desde', deposito_garantia: 'deposito', adelanto: 'semana_adelantada', notas: 'observaciones', obs: 'observaciones', medio: 'medio_de_pago', metodo: 'medio_de_pago', cuotas: 'cantidad_de_cuotas', monto: 'monto_total', descripción: 'descripcion' };
export const normCab = s => normTexto(s).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
export function normalizarFila(fila, tipo) {
  const cols = PLANILLAS[tipo].columnas, out = {};
  Object.entries(fila).forEach(([k, v]) => {
    if (k === '_fila') { out._fila = v; return; }
    let c = normCab(k);
    if (!cols.includes(c) && SINONIMOS[c] && cols.includes(SINONIMOS[c])) c = SINONIMOS[c];
    if (tipo === 'pagos' && normCab(k) === 'monto') c = 'monto';
    if (tipo === 'tarifas' && normCab(k) === 'tarifa') c = 'tarifa';
    if (cols.includes(c)) out[c] = String(v == null ? '' : v).trim();
  });
  return out;
}

// Fechas: AAAA-MM-DD, DD/MM/AAAA o DD-MM-AAAA (también año de 2 cifras). Vacío → ''.
export const leerFecha = leerFechaTexto;
const COLUMNAS_FECHA = ['inicio', 'fin', 'tarifa_desde', 'vigente_desde', 'fecha'];
const fechasDeFila = f => COLUMNAS_FECHA.map(k => f[k]).filter(Boolean);
// Montos: 350000, 350.000, $ 350.000, 350000,50. Vacío → 0.
export function leerPlata(s) {
  let t = String(s || '').replace(/[$\s]/g, '');
  if (!t) return { valor: 0 };
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { error: 'monto inválido ("' + s + '")' };
  return { valor: Math.round(+t * 100) / 100 };
}
const CONCEPTOS_PAGO = [['semana', /semana|alquiler/], ['deposito', /deposito|garantia/], ['adelanto', /adelant/], ['cargo', /cuota|otra|deuda/], ['multa', /multa/]];
export function leerConcepto(s) {
  const t = normTexto(s);
  const k = (CONCEPTOS_PAGO.find(([, re]) => re.test(t)) || [])[0];
  return k ? { valor: k } : { error: 'concepto desconocido ("' + s + '"): usá semana, depósito, adelanto, cuota de otra deuda o multa' };
}
const MEDIOS = [['transferencia', /transf|banco|cbu|alias/], ['mercadopago', /mercado|mp/], ['efectivo', /efectivo|cash/], ['credito', /tarjeta|credito/]];
const leerMedio = s => (MEDIOS.find(([, re]) => re.test(normTexto(s))) || ['otro'])[0];

// Lo que se muestra de cada fila en el resumen y en el CSV de detalle.
const datosFila = f => ({ patente: f.patente || '', chofer: f.chofer || '', fecha: textoConFechasDMA(f.fecha || f.inicio || f.vigente_desde), monto: f.monto || f.monto_total || f.tarifa || f.tarifa_semanal || '', concepto: f.concepto || f.descripcion || (f.fin !== undefined ? 'tramo' : f.tarifa !== undefined ? 'tarifa' : '') });

/* ctx: { cars, drivers, payments, depositos, multas, hoy, uid }  →  plan */
export function planificar(tipo, filasCrudas, ctx) {
  const P = PLANILLAS[tipo];
  if (!P) throw new Error('planilla desconocida: ' + tipo);
  const filas = filasCrudas.map(f => normalizarFila(f, tipo));
  const errores = [], avisos = [], acciones = [], nuevos = new Map();
  const uid = ctx.uid;
  // Choferes por nombre (sin acentos ni mayúsculas). Si no existe, se propone crearlo (uno por nombre).
  const porNombre = new Map(); ctx.drivers.forEach(d => { const k = normTexto(d.nombre); if (k && !porNombre.has(k)) porNombre.set(k, d); });
  const chofer = nombre => {
    const k = normTexto(nombre); if (!k) return null;
    if (porNombre.has(k)) return { id: porNombre.get(k).id, nombre: porNombre.get(k).nombre, existe: true };
    if (!nuevos.has(k)) nuevos.set(k, { id: uid(), nombre: String(nombre).trim().replace(/\s+/g, ' ') });
    return Object.assign({ existe: false }, nuevos.get(k));
  };
  const autoPorPatente = new Map(); ctx.cars.forEach(c => autoPorPatente.set(normPatente(c.patente), c));
  // Copia de trabajo de los autos y choferes que se tocan (para detectar duplicados dentro del mismo archivo).
  const autos = new Map(), choferes = new Map();
  const auto = c => { if (!autos.has(c.id)) autos.set(c.id, JSON.parse(JSON.stringify(c))); return autos.get(c.id); };
  const ficha = id => { if (!choferes.has(id)) { const d = ctx.drivers.find(x => x.id === id); choferes.set(id, d ? JSON.parse(JSON.stringify(d)) : null); } return choferes.get(id); };
  const vistos = new Set();
  const err = (f, msg) => errores.push({ fila: f._fila, msg, datos: datosFila(f) });
  const aviso = (f, msg, extra) => avisos.push(Object.assign({ fila: f._fila, msg, datos: datosFila(f) }, extra || {}));
  // Registros que ya estaban en la base: cada uno cubre una sola fila (dos cobros iguales reales se respetan).
  const usados = new Set();
  const posiblesDuplicados = [], operaciones = []; // operaciones: las filas del archivo que traen número de operación
  const planDe = (choferId, c, tramo, monto, payments) => planImputacion({ driver: ctx.drivers.find(d => d.id === choferId), payments, c, tramo, monto, hoy: ctx.hoy });
  // Fechas que podrían estar en mes/día: lo dice el archivo entero, no una fila suelta.
  const orden = revisarOrdenFechas(filas.flatMap(fechasDeFila));

  filas.forEach(f => {
    const falta = P.obligatorias.filter(k => !f[k]);
    if (falta.length) { err(f, 'falta ' + falta.join(', ').replace(/_/g, ' ')); return; }
    const dudosa = orden.error && fechasDeFila(f).find(fechaAmbigua);
    if (dudosa) { err(f, orden.error(dudosa)); return; }
    const c = f.patente ? autoPorPatente.get(normPatente(f.patente)) : null;
    if (f.patente && !c) { err(f, 'no hay ningún auto con la patente ' + f.patente); return; }
    // En cambios de tarifa, sin chofer se entiende el que hoy tiene el auto.
    const ch = !f.chofer && tipo === 'tarifas' && c && c.choferId ? (d => ({ id: d.id, nombre: d.nombre, existe: true }))(ctx.drivers.find(d => d.id === c.choferId) || { id: c.choferId, nombre: 'el chofer actual' }) : chofer(f.chofer);
    if (!ch) { err(f, 'falta el chofer'); return; }

    if (tipo === 'tramos') {
      const ini = leerFecha(f.inicio), fin = leerFecha(f.fin), tar = leerPlata(f.tarifa_semanal), tdesde = leerFecha(f.tarifa_desde), dep = leerPlata(f.deposito), sem = leerPlata(f.semana_adelantada);
      const e = [ini, fin, tar, tdesde, dep, sem].find(x => x.error); if (e) { err(f, e.error); return; }
      if (fin.valor && fin.valor < ini.valor) { err(f, 'el fin es anterior al inicio'); return; }
      const a = auto(c), H = a.historialChoferes || (a.historialChoferes = []);
      if (fin.valor && (H.some(h => h.choferId === ch.id && (h.desde === ini.valor || (h.hasta && desdeReal(a, h) === ini.valor))) || vistos.has(['t', c.id, ch.id, ini.valor].join('|')))) { avisos.push({ fila: f._fila, msg: c.patente + ' · ' + ch.nombre + ' desde ' + ini.valor + ': ya estaba cargado, se saltea' }); return; }
      vistos.add(['t', c.id, ch.id, ini.valor].join('|'));
      const extra = Object.assign({}, dep.valor ? { deposito: dep.valor, depositoAcordado: dep.valor } : {}, sem.valor ? { semanaAdelantada: sem.valor } : {}, f.observaciones ? { notas: f.observaciones } : {});
      if (!fin.valor) {
        // Tramo abierto: tiene que ser el chofer que hoy tiene el auto (para cambiarlo está "Finalizar contrato y asignar otro").
        if (a.choferId !== ch.id) { err(f, c.patente + ' hoy lo tiene ' + (ctx.drivers.find(d => d.id === a.choferId) || {}).nombre + '; un tramo sin fin solo puede ser del chofer actual. Poné la fecha de fin o usá "Finalizar contrato y asignar otro".'); return; }
        const antes = JSON.stringify([H, a.tarifas || null]);
        // Tramo viejo de otro chofer que quedó abierto: se muestra y se cierra el día antes de este inicio (o queda para revisar).
        const cv = cerrarTramosViejos(H, ch.id, ini.valor);
        cv.cambios.forEach(x => avisos.push({ fila: f._fila, msg: c.patente + ': tramo viejo sin cerrar de ' + ((ctx.drivers.find(d => d.id === x.choferId) || {}).nombre || 'otro chofer') + ' desde ' + (x.desde || '?') + (x.revisar ? ' → queda para revisar (' + x.motivo + ')' : ' → se cierra el ' + x.hasta) }));
        H.splice(0, H.length, ...cv.H);
        let act = H.find(h => !h.hasta && h.choferId === ch.id);
        if (!act) { act = { id: uid(), choferId: ch.id, desde: ini.valor, hasta: null, estado: 'activa' }; H.push(act); }
        if (!act.id) act.id = uid();
        Object.assign(act, extra);
        if (tar.valor && a.tipo === 'alquiler' && a.inicio === ini.valor && !(a.tarifasInicio === a.inicio && (a.tarifas || []).length)) Object.assign(a, { tarifas: [{ desde: tdesde.valor || ini.valor, monto: tar.valor }], tarifasInicio: a.inicio });
        else if (tar.valor && a.inicio !== ini.valor) avisos.push({ fila: f._fila, msg: c.patente + ': el inicio de la planilla (' + ini.valor + ') no coincide con el del contrato (' + (a.inicio || 'sin inicio') + '); la tarifa no se tocó' });
        if (JSON.stringify([H, a.tarifas || null]) === antes) { avisos.push({ fila: f._fila, msg: c.patente + ' · ' + ch.nombre + ': la asignación actual ya tenía esos datos, se saltea' }); return; }
        acciones.push({ tipo: 'tramo-activo', fila: f._fila, datos: datosFila(f), carId: c.id, texto: c.patente + ' · ' + ch.nombre + ' desde ' + ini.valor + ' (asignación actual)' });
      } else {
        const solapa = H.find(h => h.choferId !== ch.id && h.desde && h.desde <= fin.valor && (!h.hasta || h.hasta >= ini.valor));
        if (solapa) avisos.push({ fila: f._fila, msg: c.patente + ': el tramo de ' + ch.nombre + ' se superpone con otro chofer; revisá las fechas' });
        H.push(Object.assign({ id: uid(), choferId: ch.id, desde: ini.valor, hasta: fin.valor, estado: 'cerrada', importada: true, tarifas: tar.valor ? [{ desde: tdesde.valor || ini.valor, monto: tar.valor }] : [] }, extra));
        H.sort((x, y) => String(x.desde || '').localeCompare(String(y.desde || '')));
        acciones.push({ tipo: 'tramo', fila: f._fila, datos: datosFila(f), carId: c.id, texto: c.patente + ' · ' + ch.nombre + ' del ' + ini.valor + ' al ' + fin.valor + (tar.valor ? ' a ' + tar.valor : '') });
      }
      return;
    }

    if (tipo === 'tarifas') {
      const tar = leerPlata(f.tarifa), desde = leerFecha(f.vigente_desde);
      const e = [tar, desde].find(x => x.error); if (e) { err(f, e.error); return; }
      if (!tar.valor) { err(f, 'la tarifa tiene que ser mayor a 0'); return; }
      const a = auto(c);
      const contratoActual = a.tipo === 'alquiler' && a.choferId === ch.id && a.inicio;
      const tramoCerrado = (a.historialChoferes || []).find(x => x.choferId === ch.id && x.hasta && tramoContiene(a, x, desde.valor));
      // Una tarifa del chofer actual con fecha anterior al inicio del contrato en la app es la que regía
      // al empezar el contrato: se guarda desde el inicio (si hay varias así, queda la más nueva).
      const antesDelInicio = contratoActual && desde.valor < a.inicio && !tramoCerrado;
      if (contratoActual && (desde.valor >= a.inicio || antesDelInicio)) {
        const f0 = antesDelInicio ? a.inicio : desde.valor;
        if (tarifasContrato(a).some(t => t.desde === f0 && t.monto === tar.valor) && !(a.tarifasInicio !== a.inicio && antesDelInicio)) { avisos.push({ fila: f._fila, msg: c.patente + ': la tarifa ' + tar.valor + ' desde ' + f0 + ' ya estaba, se saltea' }); return; }
        if (antesDelInicio) avisos.push({ fila: f._fila, msg: c.patente + ': el contrato en la app empieza el ' + a.inicio + '; la tarifa ' + tar.valor + ' (desde ' + desde.valor + ') queda como tarifa inicial' });
        Object.assign(a, agregarTarifa(a, tar.valor, f0, ctx.hoy));
        a.valorSemanal = a.monto;
        acciones.push({ tipo: 'tarifa', fila: f._fila, datos: datosFila(f), carId: c.id, texto: c.patente + ' · ' + ch.nombre + ': ' + tar.valor + ' desde ' + f0 });
        return;
      }
      // Tarifa de un tramo anterior (ya cerrado): se guarda en ese tramo.
      const h = tramoCerrado;
      if (!h) { err(f, c.patente + ': ' + ch.nombre + ' no tenía el auto el ' + desde.valor + ' (cargá primero el tramo)'); return; }
      const L = (h.tarifas || []).filter(t => t.desde !== desde.valor);
      if ((h.tarifas || []).some(t => t.desde === desde.valor && +t.monto === tar.valor)) { avisos.push({ fila: f._fila, msg: 'ya estaba, se saltea' }); return; }
      h.tarifas = L.concat([{ desde: desde.valor, monto: tar.valor }]).sort((x, y) => x.desde.localeCompare(y.desde));
      acciones.push({ tipo: 'tarifa', fila: f._fila, datos: datosFila(f), carId: c.id, texto: c.patente + ' · ' + ch.nombre + ' (tramo anterior): ' + tar.valor + ' desde ' + desde.valor });
      return;
    }

    if (tipo === 'deudas') {
      const tot = leerPlata(f.monto_total), ini = leerFecha(f.inicio), n = Math.floor(+String(f.cantidad_de_cuotas || '').replace(/\D/g, '') || 0);
      const e = [tot, ini].find(x => x.error); if (e) { err(f, e.error); return; }
      if (!tot.valor) { err(f, 'el monto total tiene que ser mayor a 0'); return; }
      const fecha = ini.valor || ctx.hoy;
      const d = ch.existe ? ficha(ch.id) : null;
      const clave = ['d', ch.id, normTexto(f.descripcion), tot.valor, fecha].join('|');
      if ((d && (d.cargosOtros || []).some(x => normTexto(x.concepto) === normTexto(f.descripcion) && +x.monto === tot.valor && x.fecha === fecha)) || vistos.has(clave)) { avisos.push({ fila: f._fila, msg: ch.nombre + ' · ' + f.descripcion + ': ya estaba cargada, se saltea' }); return; }
      vistos.add(clave);
      acciones.push({ tipo: 'deuda', fila: f._fila, datos: datosFila(f), driverId: ch.id, cargo: Object.assign({ id: uid(), fecha, monto: tot.valor, concepto: f.descripcion, nota: c ? 'Auto ' + c.patente : '', importada: true }, n > 1 ? { cuotas: n, frecuenciaCuotas: 'semanal' } : {}), texto: ch.nombre + ' · ' + f.descripcion + ': ' + tot.valor + (n > 1 ? ' en ' + n + ' cuotas' : '') });
      return;
    }

    if (tipo === 'pagos') {
      const fecha = leerFecha(f.fecha), monto = leerPlata(f.monto), conc = leerConcepto(f.concepto);
      const e = [fecha, monto, conc].find(x => x.error); if (e) { err(f, e.error); return; }
      if (!monto.valor) { err(f, 'el monto tiene que ser mayor a 0'); return; }
      const metodo = leerMedio(f.medio_de_pago), nota = f.observaciones || '';
      const a = auto(c);
      // Pago de un contrato ya cerrado de ese chofer en ese auto (para imputarlo a su saldo; se resuelve al final).
      const cerrado = conc.valor === 'semana' ? mejorTramo(tramosCerradosEnFecha(a, fecha.valor, ch.id), t => planDe(ch.id, a, t, 1, ctx.payments).estado) : null;
      // Vale el tipo de ese contrato, no el que tiene el auto hoy.
      const deCuotas = (cerrado && cerrado.financiado) || (c.tipo === 'financiado' && !(cerrado && fueAlquiler(cerrado)));
      const tipoPago = { semana: deCuotas ? 'cuota' : 'alquiler', cargo: 'cargo', multa: 'multa' }[conc.valor];
      const tipoDep = { deposito: 'garantia', adelanto: 'semana_adelantada' }[conc.valor];
      // Ya cargado: el mismo auto, chofer, fecha, monto y tipo (si hay varios, se prefiere el del mismo medio).
      // Los depósitos viejos no guardaban el auto: se aceptan sin auto o con el mismo auto.
      // Con números de operación distintos son dos transferencias, aunque coincida todo lo demás.
      const propia = { nota }, conNumero = refsDeCobro(propia).length > 0, otraOperacion = p => conNumero && refsDeCobro(p).length > 0 && !mismaOperacion(p, propia);
      const candidatos = (tipoPago
        ? ctx.payments.filter(p => !usados.has('p' + p.id) && p.carId === c.id && p.choferId === ch.id && p.fecha === fecha.valor && +p.monto === monto.valor && !esCobroConDeposito(p) && (p.tipo === tipoPago || (tipoPago === 'alquiler' && p.imputadoACargo)))
        : ctx.depositos.filter(x => !usados.has('d' + x.id) && x.driverId === ch.id && (!x.carId || x.carId === c.id) && x.fecha === fecha.valor && +x.monto === monto.valor && (x.tipo || 'garantia') === tipoDep)).filter(p => !otraOperacion(p));
      // Repetida dentro del mismo archivo (mismo auto, chofer, fecha, monto y concepto): puede ser un pago
      // real repetido (ej. mismo día, otro medio) o una fila copiada dos veces. No se saltea en silencio:
      // queda como "posible duplicado" y el administrador decide si la carga.
      const clave = ['p', c.id, ch.id, fecha.valor, monto.valor, conc.valor].join('|');
      const repetida = vistos.has(clave);
      vistos.add(clave);
      // El mismo número en otra fila es una transferencia repartida en varios conceptos; si cambia el chofer o la
      // fecha, o se repite el concepto, decide el administrador.
      const mismaOp = operaciones.find(o => mismaOperacion(o, propia) && (o.choferId !== ch.id || o.fecha !== fecha.valor || (o.carId === c.id && o.conc === conc.valor)));
      if (conNumero) operaciones.push({ nota, choferId: ch.id, fecha: fecha.valor, carId: c.id, conc: conc.valor, fila: f._fila });
      const ya = candidatos.find(p => mismaOperacion(p, propia)) || candidatos.find(p => p.metodo === metodo) || candidatos[0];
      if (ya) { usados.add((tipoPago ? 'p' : 'd') + ya.id); aviso(f, c.patente + ' · ' + ch.nombre + ' ' + fecha.valor + ' ' + monto.valor + ': ya estaba cargado, se saltea', { ya: true }); return; }
      // Tramo del chofer en ese auto en la fecha del pago (para atar el cobro a su asignación).
      const delChofer = cerrado ? [cerrado.h] : (a.historialChoferes || []).filter(h => h.choferId === ch.id && (h.desde ? tramoContiene(a, h, fecha.valor) : !h.hasta || fecha.valor <= h.hasta));
      const tramo = delChofer.find(h => h.id);
      const yaCerro = !delChofer.length && a.choferId !== ch.id && tramosCerrados(a).some(t => t.choferId === ch.id && t.hasta < fecha.valor && (t.h.saldoFinal || {}).alquilerPasadoAOtras);
      if (!tramo && delChofer.length) aviso(f, c.patente + ': el tramo de ' + ch.nombre + ' de esa fecha no tiene id (historial viejo); el cobro se guarda sin asignación. Revisalo en "Revisar tramos del historial".');
      else if (!delChofer.length && a.choferId !== ch.id) aviso(f, c.patente + ': ' + ch.nombre + ' no figura con el auto el ' + fecha.valor + '; el pago se guarda igual' + (yaCerro && tipoPago === 'alquiler' ? ', sin imputar. Su contrato ya había terminado: si es para el saldo pasado a otras deudas, poné el concepto "cuota de otra deuda"' : ''));
      let accion;
      if (tipoDep) {
        accion = { tipo: 'deposito', fila: f._fila, datos: datosFila(f), deposito: Object.assign({ id: uid(), driverId: ch.id, carId: c.id, fecha: fecha.valor, monto: monto.valor, tipo: tipoDep, nota: nota || 'Importado', metodo, importado: true }, tramo ? { asignacionId: tramo.id } : {}), texto: c.patente + ' · ' + ch.nombre + ' ' + fecha.valor + ': ' + (tipoDep === 'garantia' ? 'depósito' : 'semana adelantada') + ' ' + monto.valor };
      } else {
        const pago = Object.assign({ id: uid(), carId: c.id, choferId: ch.id, fecha: fecha.valor, monto: monto.valor, tipo: tipoPago, metodo, nota, depositado: false, importado: true }, tramo ? { asignacionId: tramo.id } : {}, conc.valor === 'semana' ? marcaDeAjeno(a, ch.id) : {});
        if (tipoPago === 'multa') {
          // Las multas se pagan enteras: se marcan las pendientes del chofer, la más vieja primero, si el monto cierra justo.
          let resto = monto.valor; const ids = [];
          ctx.multas.filter(m => m.choferId === ch.id && (m.estado === 'pendiente' || m.estado === 'vencida') && !vistos.has('m|' + m.id)).sort((x, y) => String(x.fecha).localeCompare(String(y.fecha)))
            .forEach(m => { if (resto >= +m.monto && +m.monto > 0) { resto -= +m.monto; ids.push(m.id); } });
          if (resto > 0) { err(f, 'el pago de multas (' + monto.valor + ') no cierra con las multas pendientes de ' + ch.nombre + '; cargalo desde Multas'); return; }
          ids.forEach(id => vistos.add('m|' + id)); pago.multaIds = ids;
        }
        accion = { tipo: 'pago', fila: f._fila, datos: datosFila(f), pago, texto: c.patente + ' · ' + ch.nombre + ' ' + fecha.valor + ': ' + { alquiler: 'semana', cuota: 'cuota', cargo: 'cuota de otra deuda', multa: 'multa' }[tipoPago] + ' ' + monto.valor };
        if (cerrado && tipoPago === 'alquiler') accion.cierre = { tramo: cerrado, car: a, fila: f };
      }
      if (mismaOp) { posiblesDuplicados.push({ fila: f._fila, datos: datosFila(f), accion, msg: accion.texto + ': mismo número de operación que la fila ' + mismaOp.fila + ' del archivo' }); return; }
      if (repetida) { posiblesDuplicados.push({ fila: f._fila, datos: datosFila(f), accion, msg: c.patente + ' · ' + ch.nombre + ' ' + fecha.valor + ' ' + monto.valor + ' (' + conc.valor + ', ' + metodo + '): igual a otra fila del archivo' }); return; }
      acciones.push(accion);
    }
  });
  // Lo que ya está cargado de otra forma (otro monto, auto o concepto, o como cobro repartido), con la regla de toda la app.
  // No se mira lo que ya corresponde a otra fila del archivo. Mismo número de operación: no se carga salvo que se tilde.
  // Solo mismo monto, fecha y chofer: se avisa, porque puede ser otro pago.
  if (tipo === 'pagos') {
    const libres = cobrosCargados(ctx.payments, ctx.depositos).filter(p => !usados.has((p.deDeposito ? 'd' : 'p') + p.id));
    acciones.splice(0).forEach(a => {
      const o = a.pago || a.deposito, dup = buscarCobroDuplicado(libres, { monto: o.monto, fecha: o.fecha, choferId: o.choferId || o.driverId, nota: o.nota });
      if (!dup) { acciones.push(a); return; }
      const p = dup.pago, quien = (ctx.drivers.find(d => d.id === p.choferId) || {}).nombre;
      const msg = a.texto + ': ya hay un cobro ' + (dup.porRef ? 'con ese número de operación' : 'por el mismo monto') + ' (' + p.monto + ' del ' + String(p.fecha || '').slice(0, 10) + (quien ? ' de ' + quien : '') + ')';
      if (dup.porRef || p.partes || (p.carId === o.carId && p.tipo === o.tipo)) posiblesDuplicados.push({ fila: a.fila, datos: a.datos, accion: a, msg });
      else { acciones.push(a); avisos.push({ fila: a.fila, datos: a.datos, msg: msg + '. Se carga igual: revisá que no sea el mismo' }); }
    });
    posiblesDuplicados.sort((a, b) => (+a.fila || 0) - (+b.fila || 0));
  }
  // Pagos de contratos cerrados: cada uno baja el saldo que pasó a otras deudas, en el orden del archivo y sin
  // pasarse (cuentan los cobros guardados y los de las otras filas a otras deudas). Los posibles duplicados van al final.
  const aOtras = acciones.filter(x => x.pago && x.pago.tipo === 'cargo').map(x => x.pago);
  acciones.concat(posiblesDuplicados.map(d => d.accion)).filter(x => x.cierre).forEach(x => {
    const { tramo, car, fila } = x.cierre; delete x.cierre;
    const pl = planDe(x.pago.choferId, car, tramo, x.pago.monto, ctx.payments.concat(aOtras));
    Object.assign(x.pago, camposCobroCerrado(tramo, pl));
    if (pl.estado === 'imputa') {
      aOtras.push(x.pago);
      x.texto += ' → ' + pl.texto;
    }
    // Un tramo del historial importado nunca tuvo un saldo en la app: ahí no hay nada que avisar.
    if (pl.aviso && !(pl.estado === 'sin-saldo-final' && tramo.h.importada)) { x.motivo = pl.aviso; aviso(fila, car.patente + ' ' + x.pago.fecha + ': ' + pl.aviso); }
  });
  // Los textos se arman con la fecha como se guarda; acá pasan todos a día/mes/año (vista previa, resultado y CSV).
  acciones.concat(posiblesDuplicados.map(d => d.accion)).forEach(x => { x.texto = textoConFechasDMA(x.texto); });
  errores.concat(avisos, posiblesDuplicados).forEach(x => { x.msg = textoConFechasDMA(x.msg); });
  const autosTocados = [...autos.values()].filter(a => acciones.some(x => x.carId === a.id));
  // Solo se proponen los choferes nuevos que usa alguna fila sin error.
  const usadosCh = new Set(acciones.concat(posiblesDuplicados.map(x => x.accion)).flatMap(x => [x.driverId, x.pago && x.pago.choferId, x.deposito && x.deposito.driverId]).concat(autosTocados.flatMap(a => (a.historialChoferes || []).map(h => h.choferId))).filter(Boolean));
  return { tipo, acciones, errores, avisos, avisoFechas: orden.aviso || '', posiblesDuplicados, choferesNuevos: [...nuevos.values()].filter(d => usadosCh.has(d.id)), autos: autosTocados };
}

// Cuántas filas van a cada tabla (para la vista previa).
export function destinosDelPlan(plan, acciones) {
  const L = acciones || plan.acciones, n = t => L.filter(x => x.tipo === t).length;
  return { payments: n('pago'), depositos: n('deposito'), autos: n('tramo') + n('tramo-activo') + n('tarifa'), deudas: n('deuda') };
}
// Firma del plan, para saber si cambió entre la vista previa y el clic en "Cargar".
export const firmaPlan = plan => JSON.stringify([plan.acciones.map(x => [x.tipo, x.fila].concat(x.pago && x.pago.imputadoACargo ? [x.pago.imputadoACargo.cargoId, x.pago.imputadoACargo.monto] : [])), plan.errores.map(x => x.fila), (plan.posiblesDuplicados || []).map(x => x.fila)]);
export const nuevoLote = (ahora = new Date()) => 'imp-' + ahora.getFullYear() + String(ahora.getMonth() + 1).padStart(2, '0') + String(ahora.getDate()).padStart(2, '0') + '-' + String(ahora.getHours()).padStart(2, '0') + String(ahora.getMinutes()).padStart(2, '0') + '-' + Math.random().toString(36).slice(2, 6);

/* Guarda el plan, fila por fila, sin cortar ante el primer error.
   guardar(col, obj) devuelve { estado: 'ok' | 'error' | 'sin_conexion', motivo, pasajero } (o true/false).
   - Errores pasajeros (red, timeout, 5xx, 429): se reintenta cada fila hasta `reintentos` veces con espera creciente.
   - Una fila que falla queda anotada (fila, motivo) y se sigue con las demás.
   - Sin conexión: se corta y lo que falta queda "no intentada".
   - Cada registro creado lleva importado: true y loteImportacion (para poder deshacer la importación).
   Con crearChoferes=false, las filas de choferes nuevos no se guardan (quedan "salteadas").
   Devuelve { ok, cortado, motivoCorte, resultados: [{ fila, accion, resultado, motivo }], cargadas, fallidas, noIntentadas, salteadas, lote }. */
export async function aplicarPlan(plan, opts) {
  const { guardar, ctx, crearChoferes, extra = [], reintentos = 3, onProgreso } = opts;
  const lote = opts.lote || nuevoLote();
  const esperar = opts.esperar || (ms => new Promise(r => setTimeout(r, ms)));
  const acciones = plan.acciones.concat(extra);
  const nuevosIds = new Set(plan.choferesNuevos.map(d => d.id));
  const choferDe = x => x.driverId || (x.pago && x.pago.choferId) || (x.deposito && x.deposito.driverId) || '';
  const res = new Map();
  const anotar = (x, resultado, motivo) => res.set(x, { fila: x.fila, accion: x, resultado, motivo: motivo || '' });
  let cortado = false, motivoCorte = '', hechas = 0;
  const progreso = () => { hechas++; if (onProgreso) onProgreso(Math.min(hechas, acciones.length), acciones.length); };
  async function intentar(col, obj) {
    let r;
    for (let k = 0; k < Math.max(1, reintentos); k++) {
      try { r = await guardar(col, obj); } catch (e) { r = { estado: 'error', motivo: (e && e.message) || 'error al guardar', pasajero: true }; }
      if (r === true || r == null) r = { estado: 'ok' };
      else if (r === false) r = { estado: 'error', motivo: 'no se pudo guardar' };
      if (r.estado === 'ok' || r.estado === 'sin_conexion' || !r.pasajero) break;
      if (k < reintentos - 1) await esperar(400 * 2 ** k);
    }
    if (r.estado === 'sin_conexion') { cortado = true; motivoCorte = r.motivo || 'sin conexión'; }
    return r;
  }
  // 1) Choferes nuevos.
  const choferFallido = new Map(), fichas = new Map();
  if (crearChoferes) for (const d of plan.choferesNuevos) {
    if (cortado) { choferFallido.set(d.id, 'no intentado: ' + motivoCorte); continue; }
    const o = { id: d.id, nombre: d.nombre, tel: '', docs: {}, importado: true, loteImportacion: lote };
    const r = await intentar('drivers', o);
    if (r.estado === 'ok') fichas.set(d.id, o); else choferFallido.set(d.id, 'no se pudo crear el chofer ' + d.nombre + ': ' + (r.motivo || 'error'));
  }
  // 2) Autos (tramos y tarifas): un guardado por auto. Los tramos nuevos llevan el lote.
  for (const a of plan.autos) {
    const delAuto = acciones.filter(x => x.carId === a.id);
    if (cortado) { delAuto.forEach(x => { anotar(x, 'no_intentada', motivoCorte); progreso(); }); continue; }
    const orig = new Set(((ctx.cars.find(c => c.id === a.id) || {}).historialChoferes || []).map(h => h && h.id).filter(Boolean));
    const sinCrear = h => nuevosIds.has(h.choferId) && (!crearChoferes || choferFallido.has(h.choferId));
    const o = Object.assign({}, a, { historialChoferes: (a.historialChoferes || []).filter(h => !sinCrear(h)).map(h => (h.id && !orig.has(h.id) && !h.loteImportacion ? Object.assign({}, h, { loteImportacion: lote }) : h)) });
    const r = await intentar('cars', o);
    delAuto.forEach(x => { anotar(x, r.estado === 'ok' ? 'cargada' : cortado ? 'no_intentada' : 'fallida', r.estado === 'ok' ? '' : r.motivo); progreso(); });
  }
  // 3) Deudas, depósitos y cobros: uno por fila.
  for (const x of acciones) {
    if (x.tipo === 'tramo' || x.tipo === 'tramo-activo' || x.tipo === 'tarifa') continue;
    const ch = choferDe(x);
    if (cortado) { anotar(x, 'no_intentada', motivoCorte); progreso(); continue; }
    if (nuevosIds.has(ch) && !crearChoferes) { anotar(x, 'salteada', 'chofer nuevo sin crear'); progreso(); continue; }
    if (choferFallido.has(ch)) { anotar(x, 'fallida', choferFallido.get(ch)); progreso(); continue; }
    let r;
    if (x.tipo === 'deuda') {
      // Se acumula sobre la ficha ya actualizada, por si el mismo chofer tiene varias deudas en la planilla.
      const nuevo = plan.choferesNuevos.find(z => z.id === x.driverId);
      const actual = fichas.get(x.driverId) || ctx.drivers.find(z => z.id === x.driverId) || { id: nuevo.id, nombre: nuevo.nombre, tel: '', docs: {}, importado: true };
      const o = Object.assign({}, actual, { cargosOtros: (actual.cargosOtros || []).concat([Object.assign({}, x.cargo, { loteImportacion: lote })]) });
      r = await intentar('drivers', o);
      if (r.estado === 'ok') fichas.set(x.driverId, o);
    } else if (x.tipo === 'deposito') r = await intentar('depositos', Object.assign({}, x.deposito, { loteImportacion: lote }));
    else if (x.tipo === 'pago') {
      r = await intentar('payments', Object.assign({}, x.pago, { loteImportacion: lote }));
      if (r.estado === 'ok') {
        const sinMarcar = [];
        for (const id of x.pago.multaIds || []) {
          const m = ctx.multas.find(z => z.id === id); if (!m) continue;
          const rm = await intentar('multas', Object.assign({}, m, { estado: 'pagada', fechaPago: x.pago.fecha, pagadaConCobro: x.pago.id, estadoAntesCobro: m.estado }));
          if (rm.estado !== 'ok') sinMarcar.push(m.numeroActa || id);
        }
        if (sinMarcar.length) r = { estado: 'ok', motivo: 'el cobro entró pero no se pudo marcar como pagada la multa ' + sinMarcar.join(', ') };
      }
    }
    anotar(x, r.estado === 'ok' ? 'cargada' : cortado ? 'no_intentada' : 'fallida', r.motivo || (r.estado === 'ok' ? x.motivo : ''));
    progreso();
  }
  const resultados = acciones.map(x => res.get(x) || { fila: x.fila, accion: x, resultado: 'no_intentada', motivo: '' }).sort((p, q) => (+p.fila || 0) - (+q.fila || 0));
  const n = t => resultados.filter(r => r.resultado === t).length;
  const out = { lote, cortado, motivoCorte, resultados, cargadas: n('cargada'), fallidas: n('fallida'), noIntentadas: n('no_intentada'), salteadas: n('salteada') };
  return Object.assign(out, { ok: !cortado && !out.fallidas && !out.noIntentadas, hechos: out.cargadas, salteados: out.salteadas });
}

const ETIQUETA = { cargada: 'cargada', fallida: 'fallida', no_intentada: 'no intentada', salteada: 'salteada', ya: 'ya estaba', error: 'con error', duplicado: 'posible duplicado (no se cargó)' };
// Detalle por fila de una importación: lo cargado, lo que falló, lo que ya estaba, lo que tenía error y los
// posibles duplicados que no se eligieron.
export function detalleImportacion(plan, resultado) {
  const filas = (resultado ? resultado.resultados : []).map(r => ({ fila: r.fila, datos: r.accion.datos || {}, resultado: r.resultado, motivo: r.motivo || '' }))
    .concat(plan.avisos.filter(a => a.ya || /ya estaba|ya tenía/.test(a.msg)).map(a => ({ fila: a.fila, datos: a.datos || {}, resultado: 'ya', motivo: a.msg })))
    .concat(plan.errores.map(e => ({ fila: e.fila, datos: e.datos || {}, resultado: 'error', motivo: e.msg })))
    .concat((plan.posiblesDuplicados || []).filter(d => !(resultado && resultado.resultados.some(r => r.accion === d.accion))).map(d => ({ fila: d.fila, datos: d.datos || {}, resultado: 'duplicado', motivo: d.msg })));
  return filas.sort((a, b) => (+a.fila || 0) - (+b.fila || 0));
}
export function resumenImportacion(plan, resultado) {
  const d = detalleImportacion(plan, resultado), n = t => d.filter(x => x.resultado === t).length;
  return { cargadas: n('cargada'), yaEstaban: n('ya'), fallidas: n('fallida'), noIntentadas: n('no_intentada'), salteadas: n('salteada'), conError: n('error'), posiblesDuplicados: n('duplicado'), detalle: d };
}
export function csvDetalleImportacion(plan, resultado) {
  return csvDe([['fila', 'patente', 'chofer', 'fecha', 'monto', 'concepto', 'resultado', 'motivo']]
    .concat(detalleImportacion(plan, resultado).map(x => [x.fila, x.datos.patente || '', x.datos.chofer || '', x.datos.fecha || '', x.datos.monto || '', x.datos.concepto || '', ETIQUETA[x.resultado] || x.resultado, x.motivo])));
}

/* ---------- Deshacer una importación ----------
   Borra (a la papelera) solo los registros creados por ese lote y saca de los autos y fichas lo que el lote
   agregó. Las multas que esos cobros marcaron como pagadas vuelven a como estaban. Los choferes creados por el
   lote se borran solo si no quedan usados en otra cosa. No toca nada de otros lotes ni cargado a mano.
   Lo que no se puede deshacer solo: cambios en la asignación actual o en tarifas (se avisa). */
const deLote = (o, lote) => o && o.loteImportacion === lote;
export function lotesDeImportacion({ cars = [], drivers = [], payments = [], depositos = [] }) {
  const M = new Map();
  const sumar = (lote, k) => { if (!lote) return; const x = M.get(lote) || { lote, pagos: 0, depositos: 0, choferes: 0, deudas: 0, tramos: 0 }; x[k]++; M.set(lote, x); };
  payments.forEach(p => sumar(p.loteImportacion, 'pagos'));
  depositos.forEach(p => sumar(p.loteImportacion, 'depositos'));
  drivers.forEach(d => { sumar(d.loteImportacion, 'choferes'); (d.cargosOtros || []).forEach(x => sumar(x.loteImportacion, 'deudas')); });
  cars.forEach(c => (c.historialChoferes || []).forEach(h => sumar(h && h.loteImportacion, 'tramos')));
  return [...M.values()].map(x => Object.assign(x, { fecha: /^imp-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.test(x.lote) ? x.lote.replace(/^imp-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2}).*/, '$3/$2/$1 $4:$5') : '' })).sort((a, b) => b.lote.localeCompare(a.lote));
}
export function planDeshacerLote(lote, { cars = [], drivers = [], payments = [], depositos = [], multas = [] }) {
  const borrar = [], guardar = [];
  const pagos = payments.filter(p => deLote(p, lote)), idsPagos = new Set(pagos.map(p => p.id));
  multas.filter(m => idsPagos.has(m.pagadaConCobro)).forEach(m => {
    const o = Object.assign({}, m, { estado: m.estadoAntesCobro || 'pendiente' }); delete o.fechaPago; delete o.pagadaConCobro; delete o.estadoAntesCobro;
    guardar.push({ col: 'multas', obj: o, texto: 'multa ' + (m.numeroActa || m.id) + ' vuelve a ' + o.estado });
  });
  pagos.forEach(p => borrar.push({ col: 'payments', id: p.id, texto: 'cobro ' + fechaDMA(p.fecha) + ' ' + p.monto + (p.imputadoACargo ? ' (vuelve al saldo de otras deudas)' : '') }));
  const deps = depositos.filter(d => deLote(d, lote));
  deps.forEach(d => borrar.push({ col: 'depositos', id: d.id, texto: 'depósito ' + fechaDMA(d.fecha) + ' ' + d.monto }));
  const carsNuevos = cars.filter(c => (c.historialChoferes || []).some(h => deLote(h, lote))).map(c => Object.assign({}, c, { historialChoferes: c.historialChoferes.filter(h => !deLote(h, lote)) }));
  carsNuevos.forEach(c => guardar.push({ col: 'cars', obj: c, texto: (c.patente || 'auto') + ': se sacan los tramos importados' }));
  const idsDeps = new Set(deps.map(d => d.id));
  drivers.forEach(d => {
    if (deLote(d, lote)) {
      // Chofer creado por la importación: se borra solo si no queda usado en otra cosa.
      const usado = payments.some(p => p.choferId === d.id && !idsPagos.has(p.id)) || depositos.some(x => x.driverId === d.id && !idsDeps.has(x.id)) ||
        cars.some(c => c.choferId === d.id) || carsNuevos.concat(cars.filter(c => !carsNuevos.some(z => z.id === c.id))).some(c => (c.historialChoferes || []).some(h => h && h.choferId === d.id)) ||
        multas.some(m => m.choferId === d.id) || (d.cargosOtros || []).some(x => !deLote(x, lote));
      if (!usado) borrar.push({ col: 'drivers', id: d.id, texto: 'chofer ' + d.nombre + ' (creado por la importación)' });
      else if ((d.cargosOtros || []).some(x => deLote(x, lote))) guardar.push({ col: 'drivers', obj: Object.assign({}, d, { cargosOtros: d.cargosOtros.filter(x => !deLote(x, lote)) }), texto: d.nombre + ': se sacan las deudas importadas (el chofer queda porque se usa en otra cosa)' });
      return;
    }
    if ((d.cargosOtros || []).some(x => deLote(x, lote))) guardar.push({ col: 'drivers', obj: Object.assign({}, d, { cargosOtros: d.cargosOtros.filter(x => !deLote(x, lote)) }), texto: d.nombre + ': se sacan las deudas importadas' });
  });
  return { lote, borrar, guardar };
}

// Plantillas de ejemplo con los casos reales (lo que no se sabe queda vacío para completar).
export const PLANTILLAS = {
  tramos: [
    ['patente', 'chofer', 'inicio', 'fin', 'tarifa semanal', 'tarifa desde', 'deposito', 'semana adelantada', 'observaciones'],
    ['OOK915', 'Juan Bielli', '', '18/09/2026', '280000', '', '', '', 'Completar la fecha de inicio'],
    ['OOK915', 'Omar Díaz Martínez', '19/09/2026', '25/11/2026', '280000', '19/09/2026', '', '', ''],
    ['OOK915', 'Edwin Alexander Yriarte', '26/11/2026', '', '330000', '26/11/2026', '', '', 'Asignación actual'],
  ],
  tarifas: [
    ['patente', 'chofer', 'tarifa', 'vigente desde'],
    ['OOK915', 'Omar Díaz Martínez', '330000', ''],
    ['AA199WE', '', '350000', ''],
    ['AA199WE', '', '380000', '18/11/2026'],
    ['LNS037', '', '300000', ''],
    ['LNS037', '', '340000', ''],
  ],
  deudas: [
    ['chofer', 'patente', 'descripcion', 'monto total', 'cantidad de cuotas', 'inicio'],
    ['Javier Ioppolo', 'LHD404', '', '', '', ''],
  ],
  pagos: [
    ['patente', 'chofer', 'fecha', 'monto', 'concepto', 'medio de pago', 'observaciones'],
    ['OOK915', 'Edwin Alexander Yriarte', '26/11/2026', '330000', 'semana', 'transferencia', ''],
    ['OOK915', 'Edwin Alexander Yriarte', '26/11/2026', '', 'depósito', 'transferencia', 'Completar el monto'],
    ['LHD404', 'Javier Ioppolo', '', '', 'cuota de otra deuda', 'transferencia', ''],
  ],
};
export const csvDe = filas => '\ufeff' + filas.map(f => f.map(v => (/[",;\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v))).join(',')).join('\r\n') + '\r\n';
