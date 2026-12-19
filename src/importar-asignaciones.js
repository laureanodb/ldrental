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
export function leerFecha(s) {
  const t = String(s || '').trim();
  if (!t) return { valor: '' };
  let y, m, d, r;
  if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t))) [, y, m, d] = r;
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t))) { [, d, m, y] = r; if (y.length === 2) y = '20' + y; }
  else return { error: 'fecha inválida ("' + t + '"): usá DD/MM/AAAA' };
  const f = new Date(+y, +m - 1, +d);
  if (f.getFullYear() !== +y || f.getMonth() !== +m - 1 || f.getDate() !== +d || +y < 2000 || +y > 2100) return { error: 'fecha inválida ("' + t + '")' };
  return { valor: y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') };
}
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
  const err = (f, msg) => errores.push({ fila: f._fila, msg });

  filas.forEach(f => {
    const falta = P.obligatorias.filter(k => !f[k]);
    if (falta.length) { err(f, 'falta ' + falta.join(', ').replace(/_/g, ' ')); return; }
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
      if (fin.valor && (H.some(h => h.choferId === ch.id && h.desde === ini.valor) || vistos.has(['t', c.id, ch.id, ini.valor].join('|')))) { avisos.push({ fila: f._fila, msg: c.patente + ' · ' + ch.nombre + ' desde ' + ini.valor + ': ya estaba cargado, se saltea' }); return; }
      vistos.add(['t', c.id, ch.id, ini.valor].join('|'));
      const extra = Object.assign({}, dep.valor ? { deposito: dep.valor } : {}, sem.valor ? { semanaAdelantada: sem.valor } : {}, f.observaciones ? { notas: f.observaciones } : {});
      if (!fin.valor) {
        // Tramo abierto: tiene que ser el chofer que hoy tiene el auto (para cambiarlo está "Cerrar y asignar otro").
        if (a.choferId !== ch.id) { err(f, c.patente + ' hoy lo tiene ' + (ctx.drivers.find(d => d.id === a.choferId) || {}).nombre + '; un tramo sin fin solo puede ser del chofer actual. Poné la fecha de fin o usá "Cerrar y asignar otro".'); return; }
        const antes = JSON.stringify([H, a.tarifas || null]);
        let act = H.find(h => !h.hasta && h.choferId === ch.id);
        if (!act) { act = { id: uid(), choferId: ch.id, desde: ini.valor, hasta: null, estado: 'activa' }; H.push(act); }
        if (!act.id) act.id = uid();
        Object.assign(act, extra);
        if (tar.valor && a.tipo === 'alquiler' && a.inicio === ini.valor && !(a.tarifasInicio === a.inicio && (a.tarifas || []).length)) Object.assign(a, { tarifas: [{ desde: tdesde.valor || ini.valor, monto: tar.valor }], tarifasInicio: a.inicio });
        else if (tar.valor && a.inicio !== ini.valor) avisos.push({ fila: f._fila, msg: c.patente + ': el inicio de la planilla (' + ini.valor + ') no coincide con el del contrato (' + (a.inicio || 'sin inicio') + '); la tarifa no se tocó' });
        if (JSON.stringify([H, a.tarifas || null]) === antes) { avisos.push({ fila: f._fila, msg: c.patente + ' · ' + ch.nombre + ': la asignación actual ya tenía esos datos, se saltea' }); return; }
        acciones.push({ tipo: 'tramo-activo', fila: f._fila, carId: c.id, texto: c.patente + ' · ' + ch.nombre + ' desde ' + ini.valor + ' (asignación actual)' });
      } else {
        const solapa = H.find(h => h.choferId !== ch.id && h.desde && h.desde <= fin.valor && (!h.hasta || h.hasta >= ini.valor));
        if (solapa) avisos.push({ fila: f._fila, msg: c.patente + ': el tramo de ' + ch.nombre + ' se superpone con otro chofer; revisá las fechas' });
        H.push(Object.assign({ id: uid(), choferId: ch.id, desde: ini.valor, hasta: fin.valor, estado: 'cerrada', importada: true, tarifas: tar.valor ? [{ desde: tdesde.valor || ini.valor, monto: tar.valor }] : [] }, extra));
        H.sort((x, y) => String(x.desde || '').localeCompare(String(y.desde || '')));
        acciones.push({ tipo: 'tramo', fila: f._fila, carId: c.id, texto: c.patente + ' · ' + ch.nombre + ' del ' + ini.valor + ' al ' + fin.valor + (tar.valor ? ' a ' + tar.valor : '') });
      }
      return;
    }

    if (tipo === 'tarifas') {
      const tar = leerPlata(f.tarifa), desde = leerFecha(f.vigente_desde);
      const e = [tar, desde].find(x => x.error); if (e) { err(f, e.error); return; }
      if (!tar.valor) { err(f, 'la tarifa tiene que ser mayor a 0'); return; }
      const a = auto(c);
      if (a.tipo === 'alquiler' && a.choferId === ch.id && a.inicio && desde.valor >= a.inicio) {
        if (tarifasContrato(a).some(t => t.desde === desde.valor && t.monto === tar.valor)) { avisos.push({ fila: f._fila, msg: c.patente + ': la tarifa ' + tar.valor + ' desde ' + desde.valor + ' ya estaba, se saltea' }); return; }
        Object.assign(a, agregarTarifa(a, tar.valor, desde.valor, ctx.hoy));
        a.valorSemanal = a.monto;
        acciones.push({ tipo: 'tarifa', fila: f._fila, carId: c.id, texto: c.patente + ' · ' + ch.nombre + ': ' + tar.valor + ' desde ' + desde.valor });
        return;
      }
      // Tarifa de un tramo anterior (ya cerrado): se guarda en ese tramo.
      const h = (a.historialChoferes || []).find(x => x.choferId === ch.id && x.hasta && x.desde <= desde.valor && desde.valor <= x.hasta);
      if (!h) { err(f, c.patente + ': ' + ch.nombre + ' no tenía el auto el ' + desde.valor + ' (cargá primero el tramo)'); return; }
      const L = (h.tarifas || []).filter(t => t.desde !== desde.valor);
      if ((h.tarifas || []).some(t => t.desde === desde.valor && +t.monto === tar.valor)) { avisos.push({ fila: f._fila, msg: 'ya estaba, se saltea' }); return; }
      h.tarifas = L.concat([{ desde: desde.valor, monto: tar.valor }]).sort((x, y) => x.desde.localeCompare(y.desde));
      acciones.push({ tipo: 'tarifa', fila: f._fila, carId: c.id, texto: c.patente + ' · ' + ch.nombre + ' (tramo anterior): ' + tar.valor + ' desde ' + desde.valor });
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
      acciones.push({ tipo: 'deuda', fila: f._fila, driverId: ch.id, cargo: Object.assign({ id: uid(), fecha, monto: tot.valor, concepto: f.descripcion, nota: c ? 'Auto ' + c.patente : '', importada: true }, n > 1 ? { cuotas: n, frecuenciaCuotas: 'semanal' } : {}), texto: ch.nombre + ' · ' + f.descripcion + ': ' + tot.valor + (n > 1 ? ' en ' + n + ' cuotas' : '') });
      return;
    }

    if (tipo === 'pagos') {
      const fecha = leerFecha(f.fecha), monto = leerPlata(f.monto), conc = leerConcepto(f.concepto);
      const e = [fecha, monto, conc].find(x => x.error); if (e) { err(f, e.error); return; }
      if (!monto.valor) { err(f, 'el monto tiene que ser mayor a 0'); return; }
      const metodo = leerMedio(f.medio_de_pago), nota = f.observaciones || '';
      const clave = ['p', c.id, ch.id, fecha.valor, monto.valor, conc.valor].join('|');
      const tipoPago = { semana: c.tipo === 'financiado' ? 'cuota' : 'alquiler', cargo: 'cargo', multa: 'multa' }[conc.valor];
      const yaPago = tipoPago && ctx.payments.some(p => p.carId === c.id && p.choferId === ch.id && p.fecha === fecha.valor && +p.monto === monto.valor && p.tipo === tipoPago);
      const tipoDep = { deposito: 'garantia', adelanto: 'semana_adelantada' }[conc.valor];
      const yaDep = tipoDep && ctx.depositos.some(x => x.driverId === ch.id && x.fecha === fecha.valor && +x.monto === monto.valor && (x.tipo || 'garantia') === tipoDep);
      if (yaPago || yaDep || vistos.has(clave)) { avisos.push({ fila: f._fila, msg: c.patente + ' · ' + ch.nombre + ' ' + fecha.valor + ' ' + monto.valor + ': ya estaba cargado, se saltea' }); return; }
      vistos.add(clave);
      // Tramo del chofer en ese auto en la fecha del pago (para atar el cobro a su asignación).
      const a = auto(c);
      const tramo = (a.historialChoferes || []).find(h => h.choferId === ch.id && h.id && (h.desde || '') <= fecha.valor && (!h.hasta || fecha.valor <= h.hasta));
      if (!tramo && !(a.choferId === ch.id)) avisos.push({ fila: f._fila, msg: c.patente + ': ' + ch.nombre + ' no figura con el auto el ' + fecha.valor + '; el pago se guarda igual' });
      if (tipoDep) { acciones.push({ tipo: 'deposito', fila: f._fila, deposito: { id: uid(), driverId: ch.id, fecha: fecha.valor, monto: monto.valor, tipo: tipoDep, nota: nota || 'Importado', metodo, importado: true }, texto: c.patente + ' · ' + ch.nombre + ' ' + fecha.valor + ': ' + (tipoDep === 'garantia' ? 'depósito' : 'semana adelantada') + ' ' + monto.valor }); return; }
      const pago = Object.assign({ id: uid(), carId: c.id, choferId: ch.id, fecha: fecha.valor, monto: monto.valor, tipo: tipoPago, metodo, nota, depositado: false, importado: true }, tramo ? { asignacionId: tramo.id } : {});
      if (tipoPago === 'multa') {
        // Las multas se pagan enteras: se marcan las pendientes del chofer, la más vieja primero, si el monto cierra justo.
        let resto = monto.valor; const ids = [];
        ctx.multas.filter(m => m.choferId === ch.id && (m.estado === 'pendiente' || m.estado === 'vencida') && !vistos.has('m|' + m.id)).sort((x, y) => String(x.fecha).localeCompare(String(y.fecha)))
          .forEach(m => { if (resto >= +m.monto && +m.monto > 0) { resto -= +m.monto; ids.push(m.id); } });
        if (resto > 0) { err(f, 'el pago de multas (' + monto.valor + ') no cierra con las multas pendientes de ' + ch.nombre + '; cargalo desde Multas'); return; }
        ids.forEach(id => vistos.add('m|' + id)); pago.multaIds = ids;
      }
      acciones.push({ tipo: 'pago', fila: f._fila, pago, texto: c.patente + ' · ' + ch.nombre + ' ' + fecha.valor + ': ' + { alquiler: 'semana', cuota: 'cuota', cargo: 'cuota de otra deuda', multa: 'multa' }[tipoPago] + ' ' + monto.valor });
    }
  });
  const autosTocados = [...autos.values()].filter(a => acciones.some(x => x.carId === a.id));
  // Solo se proponen los choferes nuevos que usa alguna fila sin error.
  const usados = new Set(acciones.flatMap(x => [x.driverId, x.pago && x.pago.choferId, x.deposito && x.deposito.driverId]).concat(autosTocados.flatMap(a => (a.historialChoferes || []).map(h => h.choferId))).filter(Boolean));
  return { tipo, acciones, errores, avisos, choferesNuevos: [...nuevos.values()].filter(d => usados.has(d.id)), autos: autosTocados };
}

// Guarda el plan. guardar(col, obj) devuelve true/false. Con crearChoferes=false, las filas de choferes nuevos no se guardan.
export async function aplicarPlan(plan, { guardar, ctx, crearChoferes }) {
  const nuevosIds = new Set(plan.choferesNuevos.map(d => d.id));
  const usaNuevo = x => nuevosIds.has(x.driverId || (x.pago && x.pago.choferId) || (x.deposito && x.deposito.driverId) || '');
  let hechos = 0, salteados = 0;
  const fichas = new Map();
  if (crearChoferes) for (const d of plan.choferesNuevos) { const o = { id: d.id, nombre: d.nombre, tel: '', docs: {}, importado: true }; if (!(await guardar('drivers', o))) return { ok: false, hechos }; fichas.set(d.id, o); }
  // Autos (tramos y tarifas): un guardado por auto. Los tramos con choferes nuevos se sacan si no se crean.
  for (const a of plan.autos) {
    const o = Object.assign({}, a);
    if (!crearChoferes) o.historialChoferes = (o.historialChoferes || []).filter(h => !nuevosIds.has(h.choferId));
    if (!(await guardar('cars', o))) return { ok: false, hechos };
    hechos += plan.acciones.filter(x => x.carId === a.id).length;
  }
  for (const x of plan.acciones) {
    if (x.tipo === 'tramo' || x.tipo === 'tramo-activo' || x.tipo === 'tarifa') continue;
    if (!crearChoferes && usaNuevo(x)) { salteados++; continue; }
    if (x.tipo === 'deuda') {
      // Se acumula sobre la ficha ya actualizada, por si el mismo chofer tiene varias deudas en la planilla.
      const nuevo = plan.choferesNuevos.find(z => z.id === x.driverId);
      const actual = fichas.get(x.driverId) || ctx.drivers.find(z => z.id === x.driverId) || { id: nuevo.id, nombre: nuevo.nombre, tel: '', docs: {}, importado: true };
      const o = Object.assign({}, actual, { cargosOtros: (actual.cargosOtros || []).concat([x.cargo]) });
      if (!(await guardar('drivers', o))) return { ok: false, hechos };
      fichas.set(x.driverId, o);
    } else if (x.tipo === 'deposito') { if (!(await guardar('depositos', x.deposito))) return { ok: false, hechos }; }
    else if (x.tipo === 'pago') {
      if (!(await guardar('payments', x.pago))) return { ok: false, hechos };
      for (const id of x.pago.multaIds || []) { const m = ctx.multas.find(z => z.id === id); if (m) await guardar('multas', Object.assign({}, m, { estado: 'pagada', fechaPago: x.pago.fecha, pagadaConCobro: x.pago.id, estadoAntesCobro: m.estado })); }
    }
    hechos++;
  }
  return { ok: true, hechos, salteados };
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
