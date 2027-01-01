import { botonCambiosCobros } from '../forms/historial-cambios-ui.js';
import { conExplicacion } from '../explicacion.js';
import { telWa } from '../telefono.js';
import { S, ui } from '../state.js';
import { esc, money, moneyUSD, fdate, num1, parse, today, days, iso } from '../utils.js';
import { isContract, calc, carById, badge, plate, driverName, proyeccionFlujoCaja, badgeDeuda, badgeEstadoPago, estadoPlan, siguePagosEnApp } from '../calc.js';
import { avatarChofer } from '../avatar.js';
import { linkRecordatorio } from '../recordatorio-wa.js';
import { METODOS_COBRO, nombreMetodo } from '../constants.js';
import { conceptoCobro, medioCobro, notaContradice, separarNota } from '../nota-cobro.js';
import { paraMarcar, sinDepositar } from '../forms/depositar-cobros.js';
import { canDelete, canVerFinanzas, puedeEditarCobro, puedeModificarCobro } from '../roles.js';
import { de } from '../memo.js';
import { pagaSaldoAlquiler } from '../imputacion-cierre.js';
import { esCobroConDeposito } from '../../supabase/functions/_shared/depositos.js';
import { sumarPorMoneda } from '../../supabase/functions/_shared/dolar.js';
import { botonFactura } from '../forms/arca.js';
import { proximoCobro } from '../../supabase/functions/_shared/tarifas.js';

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const ORDEN_SEMANA = [1, 2, 3, 4, 5, 6, 0];

function calendarioCobros(act) {
  const hoy = today().getDay();
  const porDia = Array.from({ length: 7 }, () => []);
  act.forEach(x => { if (!x.c.inicio) return; porDia[parse(x.c.inicio).getDay()].push(x); });
  return '<h2>Calendario de la semana</h2><div class="semana7">' + ORDEN_SEMANA.map(wd => {
    const items = porDia[wd], esHoy = wd === hoy;
    return '<div class="card" style="' + (esHoy ? 'border-color:var(--info)' : '') + '">' +
      '<div class="small" style="text-align:center;font-weight:' + (esHoy ? '700' : '400') + (esHoy ? ';color:var(--info)' : ';color:var(--muted)') + '">' + DIAS[wd] + '</div>' +
      (items.length ? items.map(x => '<div class="small tap pat" style="margin-top:4px;text-align:center;' + (x.i.debt > 0 ? 'color:var(--bad)' : '') + '" onclick="payForm(\'' + x.c.id + '\')" title="' + esc(x.c.patente) + '">' + esc(x.c.patente || '') + '</div>').join('') : '<div class="small muted" style="text-align:center;margin-top:4px">–</div>') +
      '</div>';
  }).join('') + '</div>';
}

function recordatorioWa(c, i, d) {
  const mon = c.tipo === 'financiado' ? moneyUSD : money;
  if (i.debt > 0 && d && d.tel) {
    const link = linkRecordatorio(d, c);
    return link ? { tipo: 'atrasado', link: '<a class="btn sec sm" target="_blank" rel="noopener" href="' + link + '">WhatsApp</a>' } : null;
  }
  if (i.debt === 0 && d && d.tel && c.inicio) {
    // Alquiler: se cobra los miércoles. Financiado: semana a semana desde el inicio.
    const prox = c.tipo === 'alquiler' ? parse(proximoCobro(iso(today()))) : parse(c.inicio); if (c.tipo !== 'alquiler') prox.setDate(prox.getDate() + i.weeks * 7);
    const faltan = days(today(), prox);
    if (faltan >= 0 && faltan <= 2) {
      const msg = 'Hola ' + d.nombre.split(' ')[0] + ', te recuerdo que se acerca el pago de ' + (c.tipo === 'alquiler' ? 'alquiler' : 'cuota') + ' del auto ' + c.patente + ' (' + mon(c.monto) + '), vence el ' + fdate(prox.getFullYear() + '-' + String(prox.getMonth() + 1).padStart(2, '0') + '-' + String(prox.getDate()).padStart(2, '0')) + '. ¡Cualquier cosa avisame!';
      return { tipo: 'proximo', link: '<a class="btn sec sm" target="_blank" rel="noopener" href="https://wa.me/' + telWa(d.tel) + '?text=' + encodeURIComponent(msg) + '">Recordar</a>' };
    }
  }
  return null;
}
function seccionProyeccion() {
  const P = proyeccionFlujoCaja(6);
  if (!P.some(x => x.ars || x.usd)) return '';
  return '<h2>Proyección de cobros (próximas 6 semanas)</h2><div class="small muted" style="margin:-4px 0 8px">Lo que se espera cobrar según los contratos. No es plata ya cobrada.</div><div class="proy6">' +
    P.map(x => '<div class="card">' +
    '<div class="small muted" style="text-align:center">' + fdate(x.fecha) + '</div>' +
    (x.ars ? '<div class="small" style="text-align:center;font-weight:600">' + money(x.ars) + '</div>' : '') +
    (x.usd ? '<div class="small" style="text-align:center;color:var(--muted)">' + moneyUSD(x.usd) + '</div>' : '') +
    '</div>').join('') + '</div>';
}
function seccionSinDepositar() {
  const P = sinDepositar();
  if (!P.length) return '';
  const { ars, usd } = sumarPorMoneda(P);
  return '<div class="card row between" style="margin-bottom:12px;flex-wrap:wrap"><div><div class="muted small">Sin depositar</div><div>' + (ars ? money(ars) : '') + (ars && usd ? ' · ' : '') + (usd ? moneyUSD(usd) : '') + '</div></div><div class="small muted">' + P.length + ' cobro' + (P.length === 1 ? '' : 's') + '</div>' +
    (paraMarcar().length ? '<button class="btn sec sm" onclick="depositarCobrosForm()">Marcar como depositados</button>' : '') + '</div>';
}
// Concepto, medio y nota, siempre en el mismo orden. Separar el medio de la nota es solo para mostrar.
function datosDelCobro(p) {
  const { nota } = separarNota(p.nota), dice = notaContradice(p), linea = '<div class="small" style="overflow-wrap:anywhere"><span class="muted">';
  return linea + 'Concepto:</span> ' + esc(conceptoCobro(p)) + ' · <span class="muted">Medio:</span> ' + esc(medioCobro(p)) + '</div>' +
    (nota ? linea + 'Nota:</span> ' + esc(nota) + '</div>' : '') +
    (dice ? '<div class="small" style="color:var(--warn)">Para revisar: la nota dice "' + dice + '" y el concepto es ' + esc(conceptoCobro(p)) + '.</div>' : '');
}
export function viewCobros() {
  // Sin autos vendidos ni de choferes inactivos.
  const act = S.cars.filter(c => isContract(c) && c.choferId && !c.vendido && siguePagosEnApp(c) && !(de('drivers', 'id', c.choferId)[0] || {}).inactivo).map(c => ({ c, i: calc(c) })).sort((a, b) => b.i.debt - a.i.debt);
  const finSinPagos = S.cars.filter(c => c.tipo === 'financiado' && c.choferId && !c.vendido && !siguePagosEnApp(c) && !(de('drivers', 'id', c.choferId)[0] || {}).inactivo);
  let h = '<h1>Cobros</h1><p class="sub">Cobro semanal por auto</p><div class="bar"><button class="btn grow" onclick="payForm()">Registrar cobro</button>' + '<button class="btn sec" onclick="exportCSV()">Exportar</button>' + '</div>' +
    (canVerFinanzas() ? '<div class="small" style="margin:-4px 0 10px"><a class="tap" style="text-decoration:underline" onclick="goMas(\'cruce\');go(\'mas\')">Cruzar con el resumen de Mercado Pago o del banco</a></div>' : '');
  h += seccionSinDepositar();
  if (act.length) h += calendarioCobros(act);
  h += seccionProyeccion();
  // Estado de cada auto y, en el mismo lugar, a quién hay que avisarle hoy por WhatsApp
  // (antes era otra lista aparte que repetía los mismos autos).
  const filas = act.map(x => ({ ...x, d: de('drivers', 'id', x.c.choferId)[0] })).map(x => ({ ...x, r: recordatorioWa(x.c, x.i, x.d) }));
  const prioridad = x => x.i.debt > 0 ? 0 : x.r ? 1 : 2;
  filas.sort((a, b) => prioridad(a) - prioridad(b) || b.i.debt - a.i.debt);
  const nAvisar = filas.filter(x => x.r).length;
  h += '<h2>Estado de cada auto</h2>';
  if (nAvisar) h += '<div class="small muted" style="margin:-4px 0 8px">' + nAvisar + (nAvisar === 1 ? ' chofer para avisarle hoy' : ' choferes para avisarles hoy') + ' por WhatsApp: tienen el botón de WhatsApp al lado de Cobrar.</div>';
  if (!act.length && !finSinPagos.length) h += '<div class="card empty">Cuando tengas autos alquilados o financiados con chofer, van a aparecer acá.</div>';
  if (finSinPagos.length) h += '<div class="card small muted" style="margin-bottom:10px">' + conExplicacion('<span>' + finSinPagos.length + (finSinPagos.length === 1 ? ' financiado no entra' : ' financiados no entran') + ' en esta lista</span>',
    'Sus pagos se siguen en otra app. En la ficha del auto podés prender "Registrar pagos en esta app" cuando quieras llevarlos acá.') + '</div>';
  filas.forEach(x => {
    const c = x.c, i = x.i, d = x.d, r = x.r;
    const mon = c.tipo === 'financiado' ? moneyUSD : money;
    const estado = i.debt > 0 ? badgeDeuda('Debe ' + mon(i.debt), i.late) : r ? badge('warn', 'Paga en breve') : badge('ok', 'Al día');
    const plan = d && i.late > 4 && canVerFinanzas() ? '<button class="btn sec sm" onclick="' + (estadoPlan(d) ? 'cuentaCorrienteView' : 'planPagosForm') + '(\'' + d.id + '\')">' + (estadoPlan(d) ? 'Ver plan de pagos' : 'Plan de pagos') + '</button>' : '';
    h += '<div class="card"><div class="row between"><div class="row" style="gap:0;min-width:0">' + avatarChofer(d) + '<div style="min-width:0"><div class="hoy-n">' + esc(d ? d.nombre : '') + '</div>' + plate(c.patente) + '</div></div>' + estado + '</div>' +
    '<div class="row between small muted" style="margin-top:6px"><div>' + (c.tipo === 'alquiler' ? 'Alquiler' : 'Cuota') + ' ' + mon(c.monto) + ' por semana' + (i.debt > 0 ? ' · ' + num1(i.late) + ' sem. de atraso' : '') + '</div></div>' +
    '<div class="row" style="margin-top:8px"><button class="btn sm" onclick="payForm(\'' + c.id + '\')">Cobrar</button>' + (r ? r.link.replace('class="btn sec sm"', 'class="btn sm wa"') : '') + plan + '</div></div>';
  });
  h += '<h2>Historial</h2><div class="bar filtros"><select onchange="ui.filterCar=this.value;render()"><option value="">Todos los autos</option>' + S.cars.map(c => '<option value="' + c.id + '"' + (ui.filterCar === c.id ? ' selected' : '') + '>' + esc(c.patente) + '</option>').join('') + '</select>' +
  '<select onchange="ui.filtroCobrosMetodo=this.value;render()"><option value="">Todos los métodos</option>' + METODOS_COBRO.map(m => '<option value="' + m[0] + '"' + (ui.filtroCobrosMetodo === m[0] ? ' selected' : '') + '>' + m[1] + '</option>').join('') + '</select></div>';
  h += botonCambiosCobros(); // historial de cambios de los cobros (admin y operador)
  const P = S.payments.filter(p => (!ui.filterCar || p.carId === ui.filterCar) && (!ui.filtroCobrosMetodo || p.metodo === ui.filtroCobrosMetodo)).sort((a, b) => (a.fecha === b.fecha ? (b.id > a.id ? 1 : b.id < a.id ? -1 : 0) : b.fecha > a.fecha ? 1 : -1));
  if (!P.length) h += '<div class="card muted">Todavía no hay cobros registrados' + (ui.filterCar || ui.filtroCobrosMetodo ? ' con estos filtros' : '') + '.' + (!S.payments.length && act.some(x => x.i.debt > 0) ? conExplicacion('<span class="small muted">Por qué ya figura deuda</span>', 'La deuda de cada auto (arriba y en el Panel) es todo el alquiler esperado desde el inicio de su contrato. Si los contratos no empezaron en esa fecha, corregila en Más → Cobros y facturación → Inicio de los contratos.') : '') + '</div>';
  P.slice(0, 40).forEach(p => {
    const c = carById(p.carId);
    const editable = puedeEditarCobro(p);
    h += '<div class="card row"><div class="grow"><div>' + (p.tipo === 'cuota' ? moneyUSD(p.monto) : money(p.monto)) + (p.parcial ? ' ' + badge('warn', 'Parcial') : '') + (p.aCuenta ? ' ' + badge('info', 'A cuenta') : '') + (p.montoDistinto && !p.parcial && !p.aCuenta ? ' ' + badge('warn', 'Correspondía ' + (p.tipo === 'cuota' ? moneyUSD(p.montoEsperado) : money(p.montoEsperado))) : '') + (esCobroConDeposito(p) ? ' ' + badge('info', nombreMetodo(p.metodo)) : p.depositado ? ' ' + badge('ok', 'Depositado') : '') + (p.conciliado ? ' ' + badge('ok', '✓ Banco') : '') + (p.imputacionDeposito ? ' ' + badge('info', 'Parte al depósito') : '') + (pagaSaldoAlquiler(p) ? ' ' + badge('info', 'Al saldo de alquiler del contrato cerrado') + (p.imputadoACargo.excedente ? ' ' + badge('warn', money(p.imputadoACargo.excedente) + ' sin imputar: revisar') : '') : '') + '</div><div class="small muted">' + fdate(p.fecha) + ' · ' + esc(c ? c.patente : 'auto eliminado') + (p.choferId && driverName(p.choferId) ? ' · ' + esc(driverName(p.choferId)) : '') + (p.files || []).filter(f => f.cat === 'comprobante').map(f => ' · <a class="tap" style="text-decoration:underline" onclick="viewFile(\'' + esc(f.id) + '\',\'' + esc(f.name || 'comprobante') + '\')">ver comprobante</a>').join('') + (!editable ? '<div class="small muted">Cobro antiguo: solo un admin puede editarlo o borrarlo</div>' : '') + '</div>' + datosDelCobro(p) + '</div>' + (canVerFinanzas() ? (editable && !esCobroConDeposito(p) ? '<button class="btn sec sm" onclick="toggleDepositado(\'' + p.id + '\')">' + (p.depositado ? 'Sin depositar' : 'Depositado') + '</button>' : '') + (p.tipo === 'alquiler' && (!c || c.tipo !== 'financiado') && editable ? (p.imputacionDeposito ? '<button class="btn sec sm" onclick="deshacerImputarDeposito(\'' + p.id + '\')">Deshacer depósito</button>' : '<button class="btn sec sm" onclick="imputarDepositoForm(\'' + p.id + '\')">Imputar parte al depósito</button>') : '') + '<button class="btn sec sm" onclick="reciboPDF(\'' + p.id + '\')">Recibo</button><button class="btn sec sm" onclick="reciboCompartir(\'' + p.id + '\')">Compartir</button>' + botonFactura(p) : '') + (puedeModificarCobro(p) ? '<button class="btn sec sm" onclick="editarCobroForm(\'' + p.id + '\')">Editar</button>' : '') + (canDelete() && editable ? '<button class="btn danger sm" onclick="confirmDel(this,()=>delPay(\'' + p.id + '\'))">Borrar</button>' : '') + '</div>';
  });
  if (P.length > 40) h += '<div class="small muted" style="text-align:center">Se muestran los últimos 40. Exportá para ver todos.</div>';
  return h;
}
