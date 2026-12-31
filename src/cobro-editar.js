// Editar un cobro ya registrado: qué se puede cambiar, qué no (y por qué) y qué más hay que tocar para que todo quede
// como si se hubiera cargado bien desde el principio. Acá no se guarda ni se dibuja nada (eso está en
// src/forms/editar-cobro.js). Los saldos no se tocan: siempre se calculan mirando los cobros.
//
// Lo que está atado a otra cosa (depósito, factura, saldo de un contrato cerrado, multas) no se adivina: se frena
// con el motivo. Un cobro repartido cambia nota, método y fecha en todas sus partes; monto y concepto no se tocan.
import { S } from './state.js';
import { de } from './memo.js';
import { iso, today, money } from './utils.js';
import { carById, saldoAdelantos } from './calc.js';
import { asignacionDePago, idAsignacionActiva } from './asignaciones.js';
import { actualEnFecha, detalleOtras, esImputado, pendienteOtras } from './imputacion-cierre.js';
import { esMensual, montoMensual } from './financiados.js';
import { RECARGO_CONCEPTO, esRecargo } from './recargo.js';
import { contratoVigente, deudaAlquiler } from '../supabase/functions/_shared/cierre-contrato.js';
import { pagosDelContrato } from '../supabase/functions/_shared/cobros-contrato.js';
import { tarifaEnFecha } from '../supabase/functions/_shared/tarifas.js';
import { esCobroConDeposito } from '../supabase/functions/_shared/depositos.js';

export const CONCEPTOS_COBRO = [['alquiler', 'Alquiler'], ['cuota', 'Cuota de financiación (en dólares)'], ['seguro', 'Seguro'], ['multa', 'Multas'], ['adelanto', 'Devolución de adelanto'], ['cargo', 'Otras deudas'], ['otro', 'Otro (anticipo, seña, etc.)']];
// Entre estos se puede cambiar: son en pesos y no dejan marcas en otros registros.
export const CONCEPTOS_EDITABLES = ['alquiler', 'seguro', 'cargo', 'otro'];
const DE_CONTRATO = ['alquiler', 'cuota'];
const RECARGAR = ' Si está mal, borralo y volvé a cargarlo.';
const cent = n => Math.round(n * 100) / 100;
const tipoDe = p => p.tipo || 'otro';
const driverDe = p => de('drivers', 'id', p.choferId)[0];
const adelantoDe = p => ((driverDe(p) || {}).adelantos || []).find(x => x.paymentId === p.id);
const otrosPagosDelChofer = p => S.payments.filter(x => x.choferId === p.choferId && x.id !== p.id);

/* ---------- Las partes de un cobro repartido ---------- */
export function partesDelCobro(p) {
  if (!p.grupoCobro || esCobroConDeposito(p)) return { pagos: [p], depositos: [] };
  return { pagos: S.payments.filter(x => x.grupoCobro === p.grupoCobro && !esCobroConDeposito(x)), depositos: S.depositos.filter(x => x.grupoCobro === p.grupoCobro) };
}
export function cantidadDePartes(p) { const x = partesDelCobro(p); return x.pagos.length + x.depositos.length; }
// La parte del recargo lleva el concepto adelante de la nota: se edita solo lo que escribió la persona.
const esParteRecargo = p => p.tipo === 'cargo' && Boolean(p.grupoCobro) && (p.nota === RECARGO_CONCEPTO || String(p.nota || '').startsWith(RECARGO_CONCEPTO + ' · '));
export const notaEditable = p => (esParteRecargo(p) ? p.nota.slice(RECARGO_CONCEPTO.length + 3) : p.nota || '');
const notaPara = (p, nota) => (esParteRecargo(p) ? RECARGO_CONCEPTO + (nota ? ' · ' + nota : '') : nota);

/* ---------- Qué no se puede cambiar ---------- */
// El alquiler de un contrato que ya se cerró: su saldo final se calculó con este cobro y no se vuelve a hacer solo.
function deContratoCerrado(p) {
  const c = carById(p.carId);
  if (!c || !DE_CONTRATO.includes(p.tipo)) return false;
  if (p.fueraDeContrato) return true;
  const a = asignacionDePago(p);
  return Boolean(a && a.estado === 'cerrada' && !pagosDelContrato(contratoVigente(c), [p]).length);
}
// "Si sobra plata, generar semana adelantada" guarda el resto aparte, sin un vínculo con el cobro.
const generoAdelanto = p => DE_CONTRATO.includes(p.tipo) && S.depositos.some(x => x.tipo === 'semana_adelantada' && x.nota === 'Generado desde un cobro' && x.driverId === p.choferId && x.fecha === p.fecha);
const saldoDelCargo = p => {
  const fila = detalleOtras((driverDe(p) || {}).cargosOtros, otrosPagosDelChofer(p), iso(today())).find(r => r.x.id === p.imputadoACargo.cargoId);
  return fila ? fila.saldo : 0;
};
// { monto, tipo, fecha, metodo }: el motivo por el que ese dato no se puede cambiar. Lo que no figura, se puede.
export function bloqueosDeCobro(p) {
  const out = {};
  const frenar = (campos, motivo) => campos.forEach(k => { if (!out[k]) out[k] = motivo; });
  const plata = ['monto', 'tipo'];
  if (esCobroConDeposito(p)) { frenar(['monto', 'tipo', 'fecha', 'metodo'], 'Este cobro se hizo con el depósito y va junto con ese movimiento: acá solo se puede cambiar la nota.' + RECARGAR); return out; }
  if (p.imputacionDeposito) frenar(plata, 'Una parte de este cobro (' + money(p.imputacionDeposito.monto) + ') pasó al depósito. Para cambiarlo, primero tocá "Deshacer depósito" en la lista de Cobros.');
  if (cantidadDePartes(p) > (p.imputacionDeposito ? 2 : 1)) frenar(plata, 'Es parte de un cobro repartido: el monto y el concepto no se cambian de a una parte.' + ' Si están mal, borrá sus partes y volvé a cargarlo.');
  if (p.factura && p.factura.cae) frenar(plata, 'Este cobro ya tiene factura de ARCA y tienen que coincidir.');
  if (deContratoCerrado(p)) frenar(plata, 'Es de un contrato que ya se cerró, y su saldo final se calculó aparte.' + RECARGAR);
  if (generoAdelanto(p)) frenar(plata.concat('fecha'), 'Ese día se generó una semana adelantada con lo que sobró de un cobro de este chofer, y tienen que coincidir. Si está mal, borrá las dos cosas y volvé a cargar el cobro.');
  if (p.origen === 'panol') frenar(plata, 'Viene de una venta del Pañol y tiene que coincidir con ella.');
  if (p.tipo === 'multa') frenar(plata, 'Con este cobro se pagaron multas enteras.' + RECARGAR);
  if (p.tipo === 'adelanto') {
    frenar(['tipo'], 'Este cobro está anotado en los adelantos del chofer.' + RECARGAR);
    if (!adelantoDe(p)) frenar(['monto'], 'No se encontró este cobro en los adelantos del chofer.' + RECARGAR);
  }
  if (p.tipo === 'cuota') frenar(['tipo'], 'Las cuotas van en dólares y los demás conceptos en pesos: no se puede pasar de uno a otro.' + RECARGAR);
  if (esImputado(p)) {
    frenar(['tipo'], 'Este cobro baja el saldo de alquiler de un contrato cerrado.' + RECARGAR);
    if (!(saldoDelCargo(p) > 0)) frenar(['monto'], 'No se encontró saldo pendiente del contrato cerrado al que va este cobro.' + RECARGAR);
  }
  return out;
}

/* ---------- Controles ---------- */
// Con otra fecha, un pago de alquiler o cuota puede ser de otro contrato (y de otro chofer): eso no se cambia acá.
function errorFecha(p, fecha) {
  const c = carById(p.carId);
  if (!c || !DE_CONTRATO.includes(p.tipo) || p.fueraDeContrato) return '';
  const a = asignacionDePago(p); if (!a) return '';
  const fuera = a.estado === 'activa' ? fecha < (c.inicio || '') || !actualEnFecha(c, fecha) : fecha < a.desde || fecha > a.hasta;
  return fuera ? 'Con esa fecha el cobro queda fuera del contrato al que pertenece. Si es de otro contrato, borralo y volvé a cargarlo.' : '';
}
function errorConcepto(p, tipo, fecha) {
  if (!CONCEPTOS_EDITABLES.includes(tipo)) return tipo === 'cuota' ? 'Las cuotas van en dólares: borrá este cobro y volvé a cargarlo como cuota.' : 'Para pasarlo a ese concepto, borrá el cobro y volvé a cargarlo: así quedan marcadas las multas o el adelanto que paga.';
  if (tipo !== 'alquiler') return '';
  const c = carById(p.carId), k = contratoVigente(c);
  if (!c || k.tipo !== 'alquiler' || !p.choferId || p.choferId !== c.choferId || p.fueraDeContrato || fecha < (c.inicio || '') || !actualEnFecha(c, fecha)) return 'Para que sea de alquiler, el chofer tiene que tener el auto alquilado en esa fecha. Borrá el cobro y volvé a cargarlo en el contrato que corresponda.';
  return '';
}
// Las marcas "Parcial", "A cuenta" y "Correspondía…": lo que se debía ese día, sin contar este cobro.
function marcasDeMonto(p, o) {
  const nada = { parcial: p.parcial ? false : p.parcial, aCuenta: p.aCuenta ? false : p.aCuenta, montoDistinto: undefined, montoEsperado: undefined };
  if (!DE_CONTRATO.includes(o.tipo)) return nada;
  const c = contratoVigente(carById(o.carId)), a = c && asignacionDePago(o);
  if (!c || !a || a.estado !== 'activa') return {};
  const semanal = c.tipo === 'alquiler' ? tarifaEnFecha(c, o.fecha) : esMensual(c) ? montoMensual(c) : +c.monto || 0;
  if (!semanal) return {};
  const debia = c.tipo === 'alquiler' ? deudaAlquiler(c, S.payments.filter(x => x.carId === c.id && x.id !== p.id && x.fecha <= o.fecha), o.fecha).debt : +p.montoEsperado || 0;
  const corresponde = debia > 0 ? debia : semanal;
  return [semanal, corresponde].some(x => Math.abs(o.monto - x) <= Math.max(1, x * 0.02)) ? nada : { montoDistinto: true, montoEsperado: corresponde };
}

/* ---------- Armar la edición ---------- */
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Pone en `o` lo que dice el parche; un valor undefined saca el campo.
export function conParche(o, parche) {
  const out = Object.assign({}, o);
  Object.entries(parche).forEach(([k, v]) => { if (v === undefined) delete out[k]; else out[k] = v; });
  return out;
}
/* `datos`: { nota, fecha, monto, metodo, tipo, pesos, cotizacion }; lo que no viene queda como está.
   Devuelve { error } o { parche, pasos, avisos, conRecibo }:
   - parche: los campos que cambian en este cobro, y nada más;
   - pasos: [{ col, id, cambiar }] en el orden en que se guardan (primero este cobro, después lo que va atado);
   - conRecibo: cambió algo que hace que el recibo ya entregado quede viejo. */
export function armarEdicion(p, datos) {
  const B = bloqueosDeCobro(p), parche = {}, avisos = [];
  const poner = campos => Object.entries(campos).forEach(([k, v]) => { if (igual(v, p[k])) delete parche[k]; else parche[k] = v; });
  const vino = k => datos[k] !== undefined;
  const nota = vino('nota') ? String(datos.nota).trim() : notaEditable(p), cambiaNota = nota !== notaEditable(p);
  const fecha = vino('fecha') ? datos.fecha : p.fecha, cambiaFecha = fecha !== p.fecha;
  const tipo = vino('tipo') ? datos.tipo : tipoDe(p), cambiaTipo = tipo !== tipoDe(p);
  const metodo = vino('metodo') ? datos.metodo : p.metodo || '', cambiaMetodo = metodo !== (p.metodo || '');
  let monto = vino('monto') ? +datos.monto : +p.monto;
  if (+p.pesos > 0) { // cuota pagada en pesos: los dólares salen de los pesos y del dólar que se tomó
    const pesos = vino('pesos') ? +datos.pesos : +p.pesos, cot = vino('cotizacion') ? +datos.cotizacion : +p.cotizacion;
    if (pesos !== +p.pesos || cot !== +p.cotizacion) {
      if (!(pesos > 0) || !(cot > 0)) return { error: 'Poné los pesos que te dio y a cuánto tomaste el dólar' };
      monto = cent(pesos / cot);
      poner({ pesos, cotizacion: cot });
      if (cot !== +p.cotizacion) poner({ cotizacionNombre: 'Dólar a mano' });
    } else if (monto !== +p.monto) return { error: 'Esta cuota se pagó en pesos: cambiá los pesos o el dólar, y los dólares se calculan solos' };
  }
  const cambiaMonto = monto !== +p.monto;
  if (!cambiaNota && !cambiaFecha && !cambiaTipo && !cambiaMetodo && !cambiaMonto && !Object.keys(parche).length) return { error: 'No cambiaste nada', sinCambios: true };

  if (cambiaMonto || cambiaMontoEnPesos(parche)) { if (B.monto) return { error: B.monto }; if (!(monto > 0) || !Number.isFinite(monto)) return { error: 'Poné el monto cobrado' }; }
  if (cambiaTipo) { const e = B.tipo || errorConcepto(p, tipo, fecha); if (e) return { error: e }; }
  if (cambiaMetodo && (B.metodo || !metodo || metodo === 'deposito')) return { error: B.metodo || 'Elegí el método de pago' };
  const { pagos, depositos } = partesDelCobro(p);
  if (cambiaFecha) {
    if (B.fecha) return { error: B.fecha };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) return { error: 'Poné la fecha' };
    const e = pagos.map(x => errorFecha(x.id === p.id ? Object.assign({}, x, { tipo }) : x, fecha)).find(Boolean); if (e) return { error: e };
  }
  if (tipo === 'cargo' && !esImputado(p) && (cambiaTipo || monto > +p.monto)) {
    const debe = pendienteOtras((driverDe(p) || {}).cargosOtros, otrosPagosDelChofer(p), iso(today()));
    if (monto > debe + 0.5) return { error: 'De otras deudas el chofer debe ' + money(debe) + ' (sin contar este cobro): sobran ' + money(monto - debe) + '.' };
  }
  if (tipo === 'adelanto' && cambiaMonto) {
    const debe = saldoAdelantos(p.choferId) - (+adelantoDe(p).monto || 0);
    if (monto > debe + 0.5) return { error: 'De adelantos el chofer debe ' + money(debe) + ' (sin contar este cobro): sobran ' + money(monto - debe) + '.' };
  }

  if (cambiaNota) poner({ nota: notaPara(p, nota) });
  if (cambiaFecha) poner({ fecha });
  if (cambiaMetodo) poner({ metodo });
  if (cambiaMonto) poner({ monto });
  if (cambiaTipo) { poner({ tipo }); const id = tipo === 'alquiler' && idAsignacionActiva(carById(p.carId)); if (id) poner({ asignacionId: id }); }
  if (cambiaMonto && esImputado(p)) {
    const aplica = Math.min(monto, saldoDelCargo(p)), i = Object.assign({}, p.imputadoACargo, { monto: aplica });
    delete i.excedente; if (cent(monto - aplica) > 0) i.excedente = cent(monto - aplica);
    poner({ imputadoACargo: i });
    if (i.excedente) avisos.push('El pago supera lo que falta del saldo del contrato cerrado: ' + money(i.excedente) + ' quedan sin imputar, para revisar.');
  }
  if (cambiaMonto || cambiaTipo || (cambiaFecha && p.montoDistinto && !p.imputacionDeposito)) poner(marcasDeMonto(p, Object.assign({}, p, { monto, tipo, fecha }, parche.asignacionId ? { asignacionId: parche.asignacionId } : {})));
  // Otro monto u otro medio ya no es el movimiento del banco con el que se había cruzado.
  const sinCruce = x => (x.conciliado ? { conciliado: undefined, conciliadoFecha: undefined, conciliadoRef: undefined } : {});
  if (cambiaMonto || cambiaMetodo) {
    if (pagos.some(x => x.conciliado)) avisos.push('Se sacó la marca "✓ Banco": volvé a cruzarlo con el resumen.');
    if (p.conciliado) Object.assign(parche, sinCruce(p));
  }

  /* ---------- Lo que va atado ---------- */
  const pasos = [{ col: 'payments', id: p.id, cambiar: o => conParche(o, parche) }];
  const comun = Object.assign({}, cambiaFecha ? { fecha } : {}, cambiaMetodo ? { metodo } : {});
  pagos.filter(x => x.id !== p.id).forEach(x => pasos.push({ col: 'payments', id: x.id, cambiar: o => conParche(o, Object.assign({}, comun, cambiaNota ? { nota: notaPara(x, nota) } : {}, cambiaMetodo ? sinCruce(x) : {})) }));
  const imputados = pagos.map(x => (x.imputacionDeposito || {}).depositoId);
  depositos.forEach(x => pasos.push({ col: 'depositos', id: x.id, cambiar: o => conParche(o, Object.assign({}, comun, cambiaNota && !imputados.includes(x.id) ? { nota: nota || 'Cobro repartido' } : {})) }));
  pagos.forEach(x => {
    if (cambiaFecha) S.multas.filter(m => m.pagadaConCobro === x.id).forEach(m => pasos.push({ col: 'multas', id: m.id, cambiar: o => conParche(o, { fechaPago: fecha }) }));
    if (adelantoDe(x) && (cambiaFecha || (cambiaMonto && x.id === p.id))) {
      const nuevo = Object.assign(cambiaFecha ? { fecha } : {}, cambiaMonto && x.id === p.id ? { monto: -monto } : {});
      pasos.push({ col: 'drivers', id: x.choferId, cambiar: d => Object.assign({}, d, { adelantos: (d.adelantos || []).map(a => (a.paymentId === x.id ? Object.assign({}, a, nuevo) : a)) }) });
    }
    // El recargo que se anotó como deuda al cobrarlo. Si no se sabe cuál es, no se toca: el total no cambia.
    if (esParteRecargo(x) && (cambiaFecha || cambiaNota)) {
      const suyos = ((driverDe(x) || {}).cargosOtros || []).filter(k => esRecargo(k) && k.fecha === x.fecha && +k.monto === +x.monto && (k.nota || '') === notaEditable(x));
      if (suyos.length === 1) pasos.push({ col: 'drivers', id: x.choferId, cambiar: d => Object.assign({}, d, { cargosOtros: (d.cargosOtros || []).map(k => (k.id === suyos[0].id ? Object.assign({}, k, { fecha, nota }) : k)) }) });
    }
  });
  return { parche, pasos, avisos, conRecibo: cambiaMonto || cambiaFecha || cambiaTipo };
}
const cambiaMontoEnPesos = parche => 'pesos' in parche || 'cotizacion' in parche;
