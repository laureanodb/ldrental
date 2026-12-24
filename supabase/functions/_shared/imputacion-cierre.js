// Pagos de alquiler que entran después de cerrar el contrato de un chofer: de qué contrato son y qué deuda bajan.
// Mismo archivo para la app (Registrar cobro, cobro repartido, importación, comprobante del portal; lo reexporta
// src/imputacion-cierre.js) y para el bot de WhatsApp. Puro: no guarda nada y recibe los datos que usa.
//
// Al cerrar, el alquiler adeudado pasa a "Cuotas / otras deudas" como un cargo "Saldo de alquiler". Un pago de ese
// contrato baja ESE cargo, y nada más. Se guarda como un solo cobro, con el monto entero y tipo 'cargo' (así ninguna
// cuenta de alquiler lo suma), más:
//   imputadoACargo: { driverId, cargoId, monto, excedente?, tipoAntes: 'alquiler' }
//   fueraDeContrato: true   → nunca cuenta para el contrato que tenga el auto (ver cobros-contrato.js)
// La imputación no se copia a ningún otro lado: el saldo se calcula mirando los cobros. Por eso borrar el cobro o
// deshacer la importación devuelve el saldo solo, y no puede descontarse dos veces.
import { detalleOtras } from './cobros-contrato.js';
import { CONCEPTO_SALDO } from './cierre-contrato.js';
import { desdeReal, tramoContiene } from './tramos.js';

const historial = c => ((c && c.historialChoferes) || []);
const refTramo = (c, h, i) => h.id || (c.id + ':h' + i);
const porFin = (a, b) => String(b.hasta).localeCompare(String(a.hasta));

/* ---------- Tramos cerrados ---------- */
// { ref, id (solo si es propio), h, choferId, desde (real), hasta, financiado }.
export function tramosCerrados(c) {
  return historial(c).map((h, i) => ({ h, i })).filter(x => x.h && x.h.choferId && x.h.hasta)
    .map(({ h, i }) => ({ ref: refTramo(c, h, i), id: h.id || '', h, choferId: h.choferId, desde: desdeReal(c, h), hasta: h.hasta, financiado: h.tipoContrato === 'financiado' }));
}
// Los que corrían en esa fecha (de ese chofer o de cualquiera). Si ese día también corre un tramo abierto del mismo
// chofer, manda el abierto: ese pago es de su contrato actual.
export function tramosCerradosEnFecha(c, fecha, choferId) {
  const abiertos = new Set(historial(c).filter(h => h && !h.hasta && h.choferId === c.choferId && tramoContiene(c, h, fecha)).map(h => h.choferId));
  return tramosCerrados(c).filter(t => (!choferId || t.choferId === choferId) && !abiertos.has(t.choferId) && tramoContiene(c, t.h, fecha));
}
// El tramo terminó pero el contrato siguió con otro chofer (traspaso): no es un cierre. Devuelve con quién siguió.
export function siguioPorTraspaso(c, h) {
  if (!h.hasta || h.contratoCerrado || h.saldoFinal || !h.inicioContrato) return '';
  if (c.choferId && c.choferId !== h.choferId && c.inicio === h.inicioContrato) return c.choferId;
  const o = historial(c).find(x => x && x !== h && x.choferId !== h.choferId && x.inicioContrato === h.inicioContrato && (x.desde || '') >= h.hasta);
  return o ? o.choferId : '';
}
// ¿El chofer que hoy tiene el auto ya lo tenía ese día?
export function actualEnFecha(c, fecha) {
  if (!c || !c.choferId) return false;
  const h = historial(c).find(x => x && !x.hasta && x.choferId === c.choferId), desde = h ? desdeReal(c, h) : c.inicio;
  return !desde || !fecha || desde <= fecha;
}

/* ---------- La deuda de ese contrato ---------- */
// El cargo "Saldo de alquiler" de ese tramo. Los cierres nuevos guardan cuál es; la deuda anotada después (Revisar
// tramos) se reconoce por el auto y el tramo; en los cierres viejos, por el concepto, el monto y el auto o la fecha.
export function cargoDelTramo(driver, c, t) {
  const s = t.h.saldoFinal, L = ((driver && driver.cargosOtros) || []).filter(Boolean);
  if (s && s.cargoId) return L.find(x => x.id === s.cargoId) || null;
  const suyo = L.find(x => x.concepto === CONCEPTO_SALDO && x.carId === c.id && (t.id ? x.asignacionId === t.id : x.fecha === t.hasta));
  if (suyo) return suyo;
  if (!s || !s.alquilerPasadoAOtras) return null;
  const iguales = L.filter(x => x.concepto === CONCEPTO_SALDO && !x.asignacionId && Math.abs((+x.monto || 0) - (+s.alquiler || 0)) < 1);
  const delAuto = c.patente ? iguales.filter(x => String(x.nota || '').includes(c.patente)) : [];
  const mismaFecha = (delAuto.length ? delAuto : iguales).filter(x => x.fecha === t.hasta);
  const cand = mismaFecha.length ? mismaFecha : delAuto;
  return cand.length === 1 ? cand[0] : null;
}

/* A qué se imputa un pago de `monto` de ese tramo. Devuelve { estado, cargo, pendiente, aplica, excedente, texto, aviso }.
   estado: 'imputa' (aunque sobre) | 'saldado' | 'sin-pasar' | 'sin-deuda' | 'sin-cargo' | 'sin-saldo-final' (cierre viejo,
   sin deuda anotada) | 'traspaso' (el contrato sigue, hoy con otro chofer) | 'traspaso-cerrado'.
   `payments`: los de toda la base (o los del chofer). `fmt`: el formato de plata de cada lado. */
export function planImputacion({ driver, payments, c, tramo, monto, hoy, fmt = String }) {
  const nombre = (driver && driver.nombre) || 'el chofer', s = tramo.h.saldoFinal;
  const nada = (estado, aviso) => ({ estado, cargo: null, pendiente: 0, aplica: 0, excedente: 0, texto: '', aviso });
  const quedaAsi = 'El pago se guarda en su contrato, pero no baja ninguna deuda.';
  const cargo = cargoDelTramo(driver, c, tramo);
  if (!cargo) {
    const siguio = siguioPorTraspaso(c, tramo.h);
    if (siguio && siguio === c.choferId && c.inicio === tramo.h.inicioContrato) return nada('traspaso', 'el contrato de ' + nombre + ' no se cerró: siguió con otro chofer por un traspaso. El pago queda a nombre de ' + nombre + ' y cuenta para ese mismo contrato, que hoy tiene el otro chofer.');
    if (siguio) return nada('traspaso-cerrado', 'el contrato de ' + nombre + ' siguió con otro chofer por un traspaso y después terminó. ' + quedaAsi + ' Revisalo.');
    if (!s) return nada('sin-saldo-final', 'el contrato de ' + nombre + ' se cerró sin anotar deuda. ' + quedaAsi + ' Un administrador la puede anotar en "Revisar tramos".');
    if (!s.alquilerPasadoAOtras) {
      return +s.alquiler > 0 ? nada('sin-pasar', 'al cerrar el contrato de ' + nombre + ' no se pasó a otras deudas el alquiler adeudado (' + fmt(s.alquiler) + '). ' + quedaAsi)
        : nada('sin-deuda', 'el contrato de ' + nombre + ' se cerró sin alquiler adeudado. ' + quedaAsi);
    }
    return nada('sin-cargo', 'no se encontró el saldo de alquiler de ' + nombre + ' en otras deudas (puede haberse borrado). ' + quedaAsi);
  }
  const fila = detalleOtras(driver.cargosOtros, (payments || []).filter(p => p.choferId === driver.id), hoy).find(r => r.x === cargo);
  const pendiente = fila.saldo;
  if (!(pendiente > 0)) return Object.assign(nada('saldado', 'el saldo de alquiler de ' + nombre + ' pasado a otras deudas ya está pago: ' + fmt(monto) + ' quedan sin imputar, para revisar.'), { cargo, excedente: monto });
  const aplica = Math.min(monto, pendiente), excedente = Math.round((monto - aplica) * 100) / 100;
  return {
    estado: 'imputa', cargo, pendiente, aplica, excedente,
    texto: 'se imputa al saldo de alquiler de ' + nombre + ' pasado a otras deudas (' + fmt(aplica) + ' de ' + fmt(pendiente) + ')',
    aviso: excedente > 0 ? 'el pago supera lo que falta del saldo de alquiler de ' + nombre + ' (' + fmt(pendiente) + '): ' + fmt(excedente) + ' quedan sin imputar, para revisar.' : '',
  };
}
// ¿Ese tramo cerrado fue un alquiler? (los de antes no guardaban el tipo: se sabe por el cierre o por sus tarifas)
export const fueAlquiler = t => !t.financiado && Boolean(t.h.contratoCerrado || t.h.saldoFinal || (t.h.tarifas || []).length);
// Los campos que se agregan al cobro (o {} si no hay a qué imputarlo: queda como alquiler, sin inventar).
export function camposImputacion(plan, driverId) {
  if (!plan || plan.estado !== 'imputa') return {};
  return { tipo: 'cargo', imputadoACargo: Object.assign({ driverId, cargoId: plan.cargo.id, monto: plan.aplica, tipoAntes: 'alquiler' }, plan.excedente > 0 ? { excedente: plan.excedente } : {}) };
}
// Todo lo que lleva un cobro de un contrato cerrado: su chofer, su tramo, la imputación y la marca que impide que
// baje la deuda del que hoy tiene el auto. En un traspaso el contrato es el mismo: ahí sí cuenta.
export function camposCobroCerrado(tramo, plan) {
  return Object.assign({ choferId: tramo.choferId, tipo: 'alquiler' }, tramo.id ? { asignacionId: tramo.id } : {},
    plan.estado === 'traspaso' ? {} : { fueraDeContrato: true }, camposImputacion(plan, tramo.choferId));
}

/* Un pago de alguien que no tiene el auto y que no cae en ningún contrato suyo tampoco es del chofer actual. Solo cuenta
   para el contrato de hoy si es el mismo, que siguió por un traspaso. */
export function marcaDeAjeno(c, choferId) {
  if (!choferId || choferId === c.choferId) return {};
  const mismo = historial(c).some(h => h && h.choferId === choferId && c.inicio === h.inicioContrato && siguioPorTraspaso(c, h) === c.choferId);
  return c.choferId && mismo ? {} : { fueraDeContrato: true };
}

/* ---------- ¿De quién es el pago? ---------- */
// Entre varios tramos del mismo chofer en la misma fecha, el que todavía debe; si no, el que tiene saldo final.
export function mejorTramo(L, estadoDe) {
  const puntos = t => (estadoDe(t) === 'imputa' ? 2 : 0) + (t.h.saldoFinal ? 1 : 0);
  return L.slice().sort((a, b) => puntos(b) - puntos(a) || porFin(a, b))[0] || null;
}
/* Contratos cerrados de `c` a los que puede ir un pago de alquiler de esa fecha. `choferId`: quién pagó, si se sabe.
   - enFecha: los que corrían ese día (uno por chofer).
   - tramos: esos y los que todavía deben su saldo (los del chofer que pagó van siempre).
   - obligatorio: no alcanza con suponer que es del chofer actual; hay que elegir.
   - sugerido: el único que puede ser, o null. */
export function opcionesDePago({ c, fecha, drivers, payments, hoy, choferId = '' }) {
  const nada = { enFecha: [], tramos: [], obligatorio: false, sugerido: null };
  if (!c) return nada;
  const estados = new Map();
  const estadoDe = t => {
    if (!estados.has(t.ref)) estados.set(t.ref, planImputacion({ driver: (drivers || []).find(d => d.id === t.choferId), payments, c, tramo: t, monto: 1, hoy }).estado);
    return estados.get(t.ref);
  };
  const todos = tramosCerrados(c).filter(t => !t.financiado), ajeno = Boolean(choferId && choferId !== c.choferId);
  const deEseDia = fecha ? tramosCerradosEnFecha(c, fecha).filter(t => !t.financiado && (t.choferId !== c.choferId || fecha < (c.inicio || ''))) : [];
  const enFecha = [...new Set(deEseDia.map(t => t.choferId))].map(id => mejorTramo(deEseDia.filter(t => t.choferId === id), estadoDe));
  const conSaldo = todos.filter(t => t.choferId !== c.choferId && estadoDe(t) === 'imputa');
  const suyos = ajeno ? todos.filter(t => t.choferId === choferId) : [];
  // Auto sin chofer: el último que lo tuvo siempre es una opción, aunque su cierre no tenga deuda anotada.
  const ultimo = c.choferId ? [] : todos.slice().sort(porFin).slice(0, 1);
  const tramos = [];
  enFecha.concat(conSaldo, suyos, ultimo).forEach(t => { if (!tramos.some(x => x.ref === t.ref)) tramos.push(t); });
  if (!tramos.length) return nada;
  const estaba = actualEnFecha(c, fecha), unico = L => (L.length === 1 ? L[0] : null);
  let sugerido = null;
  if (ajeno) sugerido = enFecha.find(t => t.choferId === choferId) || unico(suyos.filter(t => estadoDe(t) === 'imputa')) || unico(suyos);
  else if (!choferId && !estaba) sugerido = unico(enFecha);
  return { enFecha, tramos, obligatorio: Boolean(enFecha.length || !c.choferId || !estaba || ajeno), sugerido };
}
// Los contratos cerrados de un chofer, en cualquier auto: el que corría ese día en cada uno y los que todavía deben.
export function contratosCerradosDe({ cars, choferId, fecha, drivers, payments, hoy }) {
  const driver = (drivers || []).find(d => d.id === choferId);
  return (cars || []).flatMap(c => {
    const L = tramosCerrados(c).filter(t => t.choferId === choferId && !t.financiado);
    if (!L.length) return [];
    const estadoDe = t => planImputacion({ driver, payments, c, tramo: t, monto: 1, hoy }).estado;
    const deEseDia = mejorTramo(tramosCerradosEnFecha(c, fecha, choferId).filter(t => !t.financiado), estadoDe);
    return L.map(t => ({ c, t, enFecha: Boolean(deEseDia && deEseDia.ref === t.ref), debe: estadoDe(t) === 'imputa' })).filter(x => x.enFecha || x.debe);
  });
}

/* ---------- Para el bot, que no tiene un formulario donde elegir ---------- */
// En los botones de WhatsApp no entra la referencia entera de un tramo: viaja un código corto que sale de ella.
export const DEL_ACTUAL = '-'; // se eligió al chofer que tiene el auto hoy
export function codigoTramo(ref) {
  let n = 5381;
  for (const l of String(ref)) n = (Math.imul(n, 33) ^ l.codePointAt(0)) >>> 0;
  return n.toString(36).padStart(5, '0').slice(-5);
}
export function tramoDeCodigo(c, codigo) {
  const L = tramosCerrados(c).filter(t => codigoTramo(t.ref) === codigo);
  return L.length === 1 ? L[0] : null;
}
/* Un pago cargado con la patente. `choferId`: quién pagó, si se sabe. `conContrato`: el que tiene el auto hoy tiene un
   contrato activo. Devuelve { va, tramo, tramos, otros, antes }:
   - va: 'actual' | 'cerrado' (a `tramo`) | 'preguntar' (entre `tramos` y el actual) | 'nadie';
   - otros: contratos cerrados que también deben, para mencionarlos;
   - antes: los choferes que tenían el auto ese día, si el actual todavía no lo tenía. */
export function destinoDelPago({ c, fecha, choferId = '', conContrato, drivers, payments, hoy }) {
  const op = opcionesDePago({ c, fecha, choferId, drivers, payments, hoy });
  const elegirEntre = L => (L.length === 1 ? { va: 'cerrado', tramo: L[0] } : { va: L.length ? 'preguntar' : 'nadie', tramos: L });
  if (choferId && choferId !== c.choferId) return elegirEntre(op.sugerido ? [op.sugerido] : op.tramos.filter(t => t.choferId === choferId));
  if (!conContrato) return elegirEntre(c.choferId ? [] : op.tramos);
  // Se sabe que es del que lo tiene hoy: solo queda la duda si ese día corría otro contrato suyo.
  const enDuda = choferId ? op.enFecha.filter(t => t.choferId === choferId) : op.tramos;
  if (enDuda.length && op.obligatorio) return { va: 'preguntar', tramos: enDuda };
  const antes = actualEnFecha(c, fecha) ? [] : tramosCerradosEnFecha(c, fecha).map(t => t.choferId).filter(id => id !== c.choferId);
  return { va: 'actual', otros: op.tramos, antes: [...new Set(antes)] };
}
/* Un pago cargado con el nombre del chofer, sin patente: los contratos a los que puede ir, [{ c, t }] (sin `t`, el que
   tiene hoy; `activos` son esos autos). Manda la fecha: si ese día corría uno cerrado, ese; si no, el actual; y si no
   tiene ninguno activo, los que todavía debe. */
export function contratosDelPago({ activos, cars, choferId, fecha, drivers, payments, hoy }) {
  const cerrados = contratosCerradosDe({ cars, choferId, fecha, drivers, payments, hoy }), enFecha = cerrados.filter(x => x.enFecha);
  const hoyLosTiene = enFecha.length ? activos.filter(c => actualEnFecha(c, fecha)) : activos;
  return hoyLosTiene.map(c => ({ c, t: null })).concat((enFecha.length ? enFecha : activos.length ? [] : cerrados).map(({ c, t }) => ({ c, t })));
}
