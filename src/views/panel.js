import { S, ui } from '../state.js';
import { money, moneyUSD, today, esc, num1, iso, fdate } from '../utils.js';
import { sinPersonaTexto } from '../personas.js';
import { resumenParaCorregir } from '../forms/para-corregir-ui.js';
import { isContract, calc, urgent, driverName, plate, cobradoDelMes, cobradoDelMesUSD, cobradoDelMesPorMetodo, cobrosDelMesEnDosMonedas, deudaDeChoferes, ocupacionFlota, resultadoPorMes, alDolarDeHoy, financiacionesProximas, financiacionesCompletadasSinTransferir, resumenEstadoFlota, badge, gastosFijosFlotaMensual, semanaAdelantadaDisponible, badgeDeuda, estadoPlan, deudaPorTipo, textoDesglose, TIPOS_DEUDA, desdeMulta, sinContratoRevisar, registraPagosEnApp, deudaAlquilerAuto } from '../calc.js';
import { nombreMetodo, TIPOS } from '../constants.js';
import { settings, verHerramientasAvanzadas } from '../settings.js';
import { alertRow } from './shared.js';
import { isSnoozed, snooze } from '../snooze.js';
import { render } from '../nav.js';
import { toast } from '../modal.js';
import { tarjetaMetas } from '../forms/control.js';
import { tarjetaMisTareas } from '../forms/recordatorio.js';
import { tarjetaMetaSemanal, metaSemanal, diasDeLaSemana } from '../forms/meta-semanal.js';
import { cobroEnFecha } from '../forms/agenda.js';
import { avatarChofer } from '../avatar.js';
import { linkRecordatorio } from '../recordatorio-wa.js';
import { de } from '../memo.js';
import { canVerFinanzas, puedeVer } from '../roles.js';
import { dosMonedasHtml, netoHtml, totalTocable } from '../rentabilidad-ui.js';
import { depositosPorCobrarTotal, panelDepositos, parteDeposito } from '../depositos-contrato.js';
import { textoCotizacion } from '../dolar.js';
import { textoMonedas } from '../../supabase/functions/_shared/dolar.js';
import { textoSaldoDeposito } from '../../supabase/functions/_shared/depositos.js';

// Los seis números del dueño: administrador y supervisor. Resultado y depósitos son pantallas de Reportes: si el administrador
// le ocultó esa sección al supervisor, el Panel le queda como siempre.
const veSeisNumeros = () => canVerFinanzas() && puedeVer('reportes');

export function viewPanel() {
  const O = ocupacionFlota(), { flota, enCalle } = O;
  const act = flota.filter(c => isContract(c) && c.choferId);
  const t0 = today();
  const cobMes = cobradoDelMes(0);
  const cobMesUSD = cobradoDelMesUSD(0);
  const cobMesAnt = cobradoDelMes(1);
  const deltaMes = cobMesAnt > 0 ? Math.round((cobMes - cobMesAnt) / cobMesAnt * 100) : (cobMes > 0 ? 100 : null);
  const esperado = act.filter(c => c.tipo !== 'financiado').reduce((a, c) => a + (+c.monto || 0), 0);
  const esperadoUSD = act.filter(c => c.tipo === 'financiado').reduce((a, c) => a + (+c.monto || 0), 0);
  const infos = act.map(c => ({ c, i: calc(c) }));
  // Deuda de choferes: el total de cada uno (alquiler + multas + adelantos + seguro + otras), en pesos.
  const { deudores, total: deuda } = deudaDeChoferes();
  const totDeuda = ['alquiler', 'multas', 'adelantos', 'seguro', 'otras'].reduce((o, k) => { o[k] = deudores.reduce((a, x) => a + x.t[k], 0); return o; }, { cuotas: 0 });
  const depPorCobrar = depositosPorCobrarTotal();
  const saldoFin = flota.filter(c => c.tipo === 'financiado' && calc(c).saldo != null).reduce((a, c) => a + (calc(c).saldo || 0), 0);
  const disponibles = flota.filter(c => c.tipo === 'disponible').length;
  // En la calle: alquilados con chofer y todos los financiados activos (el auto lo tiene quien lo compra en cuotas).
  const nAlq = O.alquilados.length, nFin = O.financiados.length;
  const urg = urgent();
  if (!S.cars.length && !S.drivers.length) {
    return '<h1>Panel</h1><p class="sub">Autos, choferes, cobros y vencimientos en un solo lugar.</p>' +
    '<div class="card empty"><b>Empecemos por lo básico</b>Cargá tus choferes y tus autos. Después registrás cada cobro semanal y la app te dice quién debe y qué vence.<div style="margin-top:16px" class="row" ><button class="btn grow" onclick="altaRapidaChoferForm()">Cargar chofer</button><button class="btn grow" onclick="altaRapidaAutoForm()">Cargar auto</button></div></div>';
  }
  const morosos = infos.filter(x => x.i.debt > 0 && x.c.tipo !== 'financiado').sort((a, b) => b.i.debt - a.i.debt).slice(0, 5);
  let h = '<h1>Panel</h1><p class="sub">' + saludo(t0, morosos.length, urg.length) + '</p>';
  // ---- Estilo "Precisión": 4 tarjetas, "Para hacer hoy", cobranza por auto y tabla de flota ----
  const ms = metaSemanal();
  const pctSem = ms.esperado > 0 ? Math.min(100, Math.round(ms.cobrado / ms.esperado * 100)) : (ms.cobrado > 0 ? 100 : 0);
  const nDeudores = deudores.length;
  const detalleDeuda = '<div class="small muted" style="margin-top:6px">' + (nDeudores ? nDeudores + (nDeudores === 1 ? ' chofer debe' : ' choferes deben') : 'Nadie debe') + '</div>' + (deuda > 0 ? '<div class="small muted" style="margin-top:2px">' + esc(textoDesglose(totDeuda)) + '</div>' : '') + (depPorCobrar > 0 ? '<div class="small muted" style="margin-top:2px">Depósitos por cobrar ' + money(depPorCobrar) + '</div>' : '');
  const detalleCalle = '<div class="small muted" style="margin-top:6px">' + nAlq + (nAlq === 1 ? ' alquilado' : ' alquilados') + ' · ' + nFin + (nFin === 1 ? ' financiado' : ' financiados') + ' · ' + disponibles + (disponibles === 1 ? ' disponible' : ' disponibles') + (flota.length - enCalle.length ? ' · <a class="tap" onclick="event.stopPropagation();autosParadosView()">ver parados</a>' : '') + '</div>';
  const deltaHtml = deltaMes != null ? ' <span style="color:' + (deltaMes >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + (deltaMes >= 0 ? '▲' : '▼') + Math.abs(deltaMes) + '%</span>' : '';
  // Con los seis números arriba, la deuda, los autos en la calle y lo cobrado en el mes no se repiten abajo.
  const seis = veSeisNumeros();
  if (seis) h += seisNumeros({ O, deuda, detalleDeuda, detalleCalle, deltaHtml }) + (ui.showDesgloseCobrado ? cobradoPorMetodo() : '');
  const cardCobrado = '<div class="kpi kpi-principal"><div class="l" style="margin:0 0 6px">Cobrado esta semana</div><div class="n">' + totalTocable(money(ms.cobrado), 'semana', '', ms.cobrado || ms.cobradoUSD) + '</div>' +
    '<div class="progreso" style="margin:10px 0 6px"><i style="width:' + pctSem + '%"></i></div><div class="small muted">' + pctSem + '% de ' + money(ms.esperado) + ' esperado' + (ms.esperadoUSD ? ' · cuotas ' + moneyUSD(ms.cobradoUSD) + ' de ' + moneyUSD(ms.esperadoUSD) : '') + '</div>' +
    (seis ? '' : '<div class="datos-chicos solo-celu-grid">' +
      '<div class="tap" onclick="go(\'cobros\')"><div class="dc-n" style="color:' + (deuda > 0 ? 'var(--debt)' : 'inherit') + '">' + money(deuda) + '</div><div class="dc-l">Deuda</div></div>' +
      '<div class="tap" onclick="go(\'autos\')"><div class="dc-n">' + enCalle.length + '/' + flota.length + '</div><div class="dc-l">En la calle</div></div>' +
      '<div class="tap" onclick="go(\'venc\')"><div class="dc-n" style="color:' + (urg.length ? 'var(--warn)' : 'inherit') + '">' + urg.length + '</div><div class="dc-l">Vencimientos</div></div>' +
    '</div>') + '</div>';
  h += '<div class="grid kpis4' + (seis ? ' kpis2' : '') + '">' + cardCobrado + (seis ? '' :
    '<div class="kpi tap solo-compu-block" onclick="go(\'cobros\')"><div class="l" style="margin:0 0 6px">Deuda de choferes</div><div class="n" style="color:' + (deuda > 0 ? 'var(--debt)' : 'inherit') + '">' + money(deuda) + '</div>' + detalleDeuda + '</div>' +
    '<div class="kpi tap solo-compu-block" onclick="go(\'autos\')"><div class="l" style="margin:0 0 6px">Autos en la calle</div><div class="n">' + enCalle.length + ' <span class="muted" style="font-size:15px;letter-spacing:0">de ' + flota.length + '</span></div>' + detalleCalle + '</div>') +
    '<div class="kpi tap' + (seis ? '' : ' solo-compu-block') + '" onclick="go(\'venc\')"><div class="l" style="margin:0 0 6px">Vencimientos</div><div class="n" style="color:' + (urg.length ? 'var(--warn)' : 'inherit') + '">' + urg.length + '</div><div class="small muted" style="margin-top:6px">' + (urg.length ? 'urgentes para atender' : 'nada urgente') + '</div></div>' +
  '</div>';
  // En el celular, el cobro va como botón a lo ancho (en la compu está arriba a la derecha).
  h += '<div class="solo-celu-block" style="margin:10px 0 14px"><button class="btn block" onclick="payForm()">+ Registrar cobro</button>' +
    '<div class="grid" style="grid-template-columns:1fr 1fr;margin-top:8px"><button class="btn sec sm" onclick="payFormACuenta()">A cuenta</button><button class="btn sec sm" onclick="gastoGeneralForm()">Gasto</button></div></div>';
  const kpis = {
    cobrado: '<div class="kpi tap" onclick="ui.showDesgloseCobrado=!ui.showDesgloseCobrado;render()"><div class="n">' + totalTocable(money(cobMes) + (cobMesUSD ? '<div class="small">+ ' + moneyUSD(cobMesUSD) + '</div>' : ''), 'mes', '0', cobMes || cobMesUSD) + '</div><div class="l">Cobrado este mes' + deltaHtml + '</div></div>',
    esperado: '<div class="kpi"><div class="n">' + money(esperado) + (esperadoUSD ? '<div class="small">+ ' + moneyUSD(esperadoUSD) + '</div>' : '') + '</div><div class="l">Esperado por semana</div></div>',
    deuda: '<div class="kpi ' + (deuda > 0 ? 'bad' : '') + '"><div class="n">' + money(deuda) + '</div><div class="l">Deuda de choferes</div></div>',
    saldoFin: '<div class="kpi"><div class="n">' + moneyUSD(saldoFin) + '</div><div class="l">Falta cobrar de financiados</div></div>',
    autosCalle: '<div class="kpi"><div class="n">' + enCalle.length + ' de ' + flota.length + '</div><div class="l">Autos en la calle</div></div>',
    vencUrgentes: '<div class="kpi ' + (urg.length ? 'warn' : '') + ' tap" onclick="go(\'venc\')"><div class="n">' + urg.length + '</div><div class="l">Vencimientos urgentes</div></div>',
    autosDisponibles: '<div class="kpi tap" onclick="ui.filtroAutoTipo=\'disponible\';go(\'autos\')"><div class="n">' + disponibles + '</div><div class="l">Autos disponibles</div></div>',
    gastosFijos: '<div class="kpi"><div class="n">' + money(gastosFijosFlotaMensual()) + '</div><div class="l">Gastos fijos mensuales</div></div>',
  };
  // Los demás indicadores elegidos en Ajustes van en una línea aparte, más chica.
  const principales = ['deuda', 'autosCalle', 'vencUrgentes', 'autosDisponibles'];
  const extras = ((settings.panelKpis && settings.panelKpis.length) ? settings.panelKpis : Object.keys(kpis)).filter(k => kpis[k] && !principales.includes(k) && !(seis && k === 'cobrado'));
  const avanzadas = verHerramientasAvanzadas();
  const filaExtras = cls => avanzadas && extras.length ? '<div class="kpis-extra ' + cls + '">' + extras.map(k => kpis[k]).join('') + '</div>' : '';
  h += filaExtras('solo-compu-flex');
  if (ui.showDesgloseCobrado && !seis) h += cobradoPorMetodo();
  h += '<div class="dos-col">' + paraHacerHoy(deudores, urg) + cobranzaPorAuto(act) + '</div>';
  h += filaExtras('solo-celu-flex');
  h += tablaFlota(flota);
  // Panel simple: lo de abajo (tablero, metas, nota interna, semana adelantada, flota de un vistazo, agenda)
  // se ve solo con las herramientas avanzadas activadas (Más → Mostrar las herramientas avanzadas).
  if (avanzadas) h += '<div class="card tap row between" style="margin:12px 0" onclick="goMas(\'tablero\')"><div><b>Tablero semanal por auto</b><div class="small muted">Cobrado, gasto y ganancia de los últimos 7 días</div></div><span class="muted">›</span></div>';
  if (avanzadas) h += tarjetaMetas() + notaInternaCard() + seccionSemanaAdelantada(act);
  const ef = avanzadas ? resumenEstadoFlota() : { total: 0 };
  if (ef.total) {
    h += '<div class="card" style="margin-bottom:12px"><div class="small muted" style="margin-bottom:6px">Flota de un vistazo · ' + ef.total + ' auto' + (ef.total === 1 ? '' : 's') + '</div>' +
    '<div class="row" style="flex-wrap:wrap;gap:6px 12px">' + Object.keys(TIPOS).filter(k => ef.porTipo[k]).map(k => '<span class="small">' + ef.porTipo[k] + ' ' + esc(TIPOS[k].toLowerCase()) + '</span>').join('') + '</div>' +
    '<div class="row" style="flex-wrap:wrap;gap:6px 12px;margin-top:6px">' +
    (ef.porEstado.ok + ef.porEstado.soft ? '<span class="small" style="color:var(--ok)">● ' + (ef.porEstado.ok + ef.porEstado.soft) + ' al día</span>' : '') +
    (ef.porEstado.warn ? '<span class="small" style="color:var(--warn)">● ' + ef.porEstado.warn + ' con pendientes</span>' : '') +
    (ef.porEstado.bad ? '<span class="small" style="color:var(--bad)">● ' + ef.porEstado.bad + ' vencidos</span>' : '') +
    '</div></div>';
  }
  if (avanzadas) h += tarjetaMetaSemanal() + tarjetaMisTareas() + '<button class="btn sec block" style="margin-bottom:12px" onclick="agendaView()">Agenda de hoy y mañana</button>';
  const finProx = financiacionesProximas(4);
  if (finProx.length) {
    h += '<h2>Financiaciones por terminar</h2>' + finProx.map(x => '<div class="card tap row between" onclick="carForm(\'' + x.c.id + '\')"><div><div>' + plate(x.c.patente) + '</div><div class="small muted">' + esc(driverName(x.c.choferId)) + '</div></div><div class="right"><b>' + x.restantes + '</b><div class="small muted">' + (x.restantes === 1 ? 'cuota' : 'cuotas') + '</div></div></div>').join('');
  }
  const finSinTransferir = financiacionesCompletadasSinTransferir();
  if (finSinTransferir.length) {
    h += '<h2>Pagadas, falta transferir titularidad</h2>' + finSinTransferir.map(c => '<div class="card tap row between" onclick="carForm(\'' + c.id + '\')"><div><div>' + plate(c.patente) + '</div><div class="small muted">' + esc(driverName(c.choferId)) + '</div></div>' + badge('warn', 'Pendiente') + '</div>').join('');
  }
  return h;
}
/* Los seis números al abrir. Acá no se suma nada: salen de las mismas cuentas que Reportes, Resultado por mes y Depósitos en
   custodia, y cada uno abre la lista que lo forma (src/forms/detalle-total.js). Lo del mes va al dólar de cada día; lo atrasado
   y los depósitos, que son saldos de hoy, al dólar de hoy. */
function seisNumeros({ O, deuda, detalleDeuda, detalleCalle, deltaHtml }) {
  const mes = iso(today()).slice(0, 7), R = resultadoPorMes().meses.get(mes), D = panelDepositos().total, C = cobrosDelMesEnDosMonedas(0);
  const cobrado = C.usd == null || C.ars == null ? textoMonedas({ ars: cobradoDelMes(0), usd: cobradoDelMesUSD(0) }, money, moneyUSD) : dosMonedasHtml(C.usd, C.ars);
  const custodia = D.custodia < 0 ? textoSaldoDeposito(D, money) : dosMonedasHtml(alDolarDeHoy(D.custodia), D.custodia);
  const de2 = k => dosMonedasHtml(R[k].usd, R[k].ars), cero = dosMonedasHtml(0, 0), dolarHoy = textoCotizacion();
  const nota = t => '<div class="small muted" style="margin-top:6px">' + t + '</div>';
  const tarjeta = (clave, titulo, numero, detalle, ir) => '<div class="kpi' + (ir ? ' tap" onclick="go(\'' + ir + '\')' : '') + '" data-numero="' + clave + '"><div class="l">' + titulo + '</div><div class="n">' + numero + '</div>' + detalle + '</div>';
  return '<div class="grid seis">' +
    tarjeta('cobrado', 'Cobrado este mes' + deltaHtml, totalTocable(cobrado, 'panel', 'cobrado', C.filas.length), nota('<a class="tap" onclick="ui.showDesgloseCobrado=!ui.showDesgloseCobrado;render()">por método de pago</a>')) +
    tarjeta('atrasado', 'Atrasado', '<span' + (deuda > 0 ? ' style="color:var(--debt)"' : '') + '>' + totalTocable(dosMonedasHtml(alDolarDeHoy(deuda), deuda), 'panel', 'atrasado', deuda) + '</span>', detalleDeuda, 'cobros') +
    tarjeta('ocupacion', 'Ocupación', totalTocable(O.enCalle.length + ' <span class="muted" style="font-size:15px;letter-spacing:0">de ' + O.flota.length + '</span>', 'panel', 'ocupacion', O.flota.length), detalleCalle, 'autos') +
    tarjeta('gastos', 'Gastos del mes', R ? totalTocable(dosMonedasHtml(R.quedo.enUSD.gastos, R.quedo.gastos), 'resultado-gastos', mes, R.salio.movimientos.length + R.generales.movimientos.length) : cero,
      R ? nota('De autos: ' + de2('salio')) + '<div class="small muted">Generales: ' + de2('generales') + '</div>' : nota('Sin gastos cargados')) +
    tarjeta('resultado', 'Resultado del mes', R ? totalTocable(netoHtml(R.quedo), 'resultado-quedo', mes, R.quedo.movimientos.length) : cero,
      (R ? nota('Entró ' + de2('entro') + ', menos los gastos') : nota('Sin movimientos')) + (R && R.sinPesos ? '<div class="small" style="color:var(--warn)">Pesos incompletos: ' + R.sinPesos + ' sin cotización</div>' : '')) +
    tarjeta('depositos', 'Depósitos en custodia', totalTocable(custodia, 'panel', 'depositos', D.movimientos.some(m => parteDeposito(m, 'custodia'))), nota('Es plata de los choferes')) +
    '</div><div class="small muted" style="margin:6px 2px 12px">' + (dolarHoy ? 'Atrasado y depósitos, al valor de hoy (' + esc(dolarHoy) + '). ' : '') +
    'Lo que entró puede no ser igual a lo cobrado: la semana adelantada, los adelantos devueltos, el seguro a cargo del chofer y las ventas del pañol no son ingreso.</div>';
}
function cobradoPorMetodo() {
  const porMetodo = cobradoDelMesPorMetodo(0);
  const metodoLabel = m => m === 'sin_especificar' ? 'Sin especificar' : nombreMetodo(m) || m;
  return '<div class="card" style="margin-bottom:12px"><div class="small muted" style="margin-bottom:6px">Cobrado este mes por método de pago</div>' +
    (Object.keys(porMetodo).length ? Object.entries(porMetodo).sort((a, b) => b[1] - a[1]).map(([m, monto]) => '<div class="row between small" style="padding:2px 0"><span>' + esc(metodoLabel(m)) + '</span><b>' + money(monto) + '</b></div>').join('') : '<div class="small muted">Sin cobros este mes.</div>') + '</div>';
}
function saludo(t0, cantMorosos, cantUrg) {
  // t0 es today(), que viene a las 00:00; la hora real sale de un Date nuevo.
  const hora = new Date().getHours();
  const finde = t0.getDay() === 0 || t0.getDay() === 6;
  const momento = hora < 6 ? 'Buenas noches' : hora < 12 ? 'Buen día' : hora < 20 ? 'Buenas tardes' : 'Buenas noches';
  const fecha = t0.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
  const pend = [];
  if (cantMorosos) pend.push(cantMorosos + ' cobro' + (cantMorosos === 1 ? '' : 's') + ' pendiente' + (cantMorosos === 1 ? '' : 's'));
  if (cantUrg) pend.push(cantUrg + ' vencimiento' + (cantUrg === 1 ? '' : 's') + ' urgente' + (cantUrg === 1 ? '' : 's'));
  if (!pend.length) return momento + ' · ' + fecha + (finde ? ' · disfrutá, no hay nada urgente' : ' · todo al día');
  return momento + ' · ' + fecha + ' · ' + (finde ? 'para cuando quieras: ' : 'hoy tenés ') + pend.join(' y ');
}
function seccionSemanaAdelantada(act) {
  const vistos = new Set();
  const filas = [];
  act.forEach(c => {
    if (!c.choferId || vistos.has(c.choferId)) return;
    vistos.add(c.choferId);
    const saldo = semanaAdelantadaDisponible(c.choferId);
    if (saldo > 0) filas.push({ choferId: c.choferId, saldo, moneda: c.tipo === 'financiado' ? 'USD' : 'ARS' });
  });
  if (!filas.length) return '';
  return '<div class="card" style="margin-bottom:12px"><div class="small muted" style="margin-bottom:6px">Choferes con semana adelantada activa — no haría falta cobrarles esta semana</div>' +
  filas.map(f => '<div class="row between small" style="padding:2px 0"><span>' + esc(driverName(f.choferId)) + '</span><b>' + (f.moneda === 'USD' ? moneyUSD(f.saldo) : money(f.saldo)) + '</b></div>').join('') + '</div>';
}
function seccionSugerenciasHoy(morosos, urg) {
  const sugerencias = [];
  if (morosos.length) sugerencias.push({ key: 'sug:cobro:' + morosos[0].c.id, t: 'Llamá a ' + driverName(morosos[0].c.choferId) + ': debe ' + money(morosos[0].i.debt), accion: "payForm('" + morosos[0].c.id + "')", cta: 'Cobrar' });
  const venc = urg.filter(a => a.cls === 'bad').concat(urg.filter(a => a.cls === 'warn'))[0];
  if (venc) sugerencias.push({ key: 'sug:venc:' + venc.kind + ':' + venc.id, t: (venc.sub || 'Vencimiento') + ' de ' + venc.who + ': ' + venc.t, accion: venc.kind === 'car' ? "carForm('" + venc.id + "')" : "driverForm('" + venc.id + "')", cta: 'Ver' });
  if (morosos.length > 1) sugerencias.push({ key: 'sug:cobro:' + morosos[1].c.id, t: 'También debe ' + driverName(morosos[1].c.choferId) + ': ' + money(morosos[1].i.debt), accion: "payForm('" + morosos[1].c.id + "')", cta: 'Cobrar' });
  const vigentes = sugerencias.filter(s => !isSnoozed(s.key));
  if (!vigentes.length) return '';
  return '<div class="card" style="margin-bottom:12px"><div class="small muted" style="margin-bottom:6px">Sugerido para hoy</div>' +
  vigentes.slice(0, 3).map(s => '<div class="row between" style="padding:4px 0"><span class="small">' + esc(s.t) + '</span><span class="row" style="gap:6px"><button class="btn sec sm" onclick="resolverSugerencia(\'' + s.key + '\');' + s.accion + '">' + s.cta + '</button><button class="btn sec sm" onclick="posponerSugerencia(\'' + s.key + '\')" title="Posponer">···</button></span></div>').join('') + '</div>';
}
export function posponerSugerencia(key) {
  snooze(key, 3);
  toast('Pospuesto por 3 días'); render();
}
export function resolverSugerencia(key) {
  snooze(key, 1);
}
function notaInternaCard() {
  if (ui.editandoNota) {
    return '<div class="card" style="margin-bottom:12px;background:#fff8c4;border-color:#e8d47a"><div class="small muted" style="margin-bottom:6px">Nota interna <small>la ve todo el equipo</small></div>' +
    '<textarea id="pn_nota" placeholder="ej: el sábado no hay atención, avisar a los choferes...">' + esc(settings.notaInterna) + '</textarea>' +
    '<div class="row" style="margin-top:8px"><button class="btn sec sm" onclick="guardarNotaInterna()">Guardar</button><button class="btn sec sm" onclick="ui.editandoNota=false;render()">Cancelar</button></div></div>';
  }
  if (!settings.notaInterna) {
    return '<div class="card tap" style="margin-bottom:12px" onclick="ui.editandoNota=true;render()"><span class="small muted">+ Agregar nota interna para el equipo</span></div>';
  }
  return '<div class="card tap" style="margin-bottom:12px;background:#fff8c4;border-color:#e8d47a" onclick="ui.editandoNota=true;render()"><div class="small muted" style="margin-bottom:4px">Nota interna</div><div style="white-space:pre-wrap">' + esc(settings.notaInterna) + '</div></div>';
}

// Indicadores sin huecos: en compu 4 columnas (3 si son 5, 6 o 9) y en el celu 2; si la última
// fila queda incompleta, el último indicador se estira hasta el final.
export function columnasKpis(n) { return [5, 6, 9].includes(n) ? 3 : Math.min(4, Math.max(1, n)); }
export function estiramientoUltimo(n, cols) { const r = n % cols; return r ? cols - r + 1 : 1; }
function grillaKpis(L) {
  const n = L.length, cd = columnasKpis(n);
  const sd = estiramientoUltimo(n, cd), sm = estiramientoUltimo(n, Math.min(2, n));
  return '<div class="grid kpis" style="--cols-d:' + cd + '">' + L.map((k, i) => i === n - 1 && (sd > 1 || sm > 1) ? k.replace('<div class="kpi', '<div style="--span-d:' + sd + ';--span-m:' + sm + '" class="kpi ult') : k).join('') + '</div>';
}

// Hueco fijo a la derecha: el "⋯" o un espacio vacío para que Cobrar quede en la misma columna.
function hoyMas(conMas) {
  return conMas
    ? '<button class="btn sec sm desliza-mas" aria-label="Más acciones" aria-expanded="false" onclick="toggleDesliza(this)">⋯</button>'
    : '<span class="hoy-mas" aria-hidden="true"></span>';
}
// "Para hacer hoy": quién debe (con Cobrar), vencimientos urgentes y multas por pagar (con Ver).
function paraHacerHoy(deudores, urg) {
  const filas = [], vence = [];
  // Una fila por chofer con lo que debe en total (alquiler, multas, adelantos, seguro, otras) y el desglose abajo.
  // El color de la pastilla sigue las semanas de atraso del alquiler. En el celular se desliza para
  // Llamar, WhatsApp o Plan de pagos; el botón "⋯" hace lo mismo.
  deudores.forEach(x => {
    const d = x.d, c = x.c, t = x.t;
    const wa = linkRecordatorio(d, c);
    const acc = (d.tel ? '<a class="btn sec sm" href="tel:' + esc(d.tel) + '">Llamar</a>' : '') + (wa ? '<a class="btn sec sm" target="_blank" rel="noopener" href="' + wa + '">WhatsApp</a>' : '') +
      (t.late > 4 && canVerFinanzas() ? '<button class="btn sec sm" onclick="' + (estadoPlan(d) ? 'cuentaCorrienteView' : 'planPagosForm') + '(\'' + d.id + '\')">' + (estadoPlan(d) ? 'Ver plan' : 'Plan de pagos') + '</button>' : '');
    const desglose = textoDesglose(t, true);
    const soloAlquiler = TIPOS_DEUDA.every(([k]) => k === 'alquiler' || !(t[k] > 0)) && !(t.cuotas > 0);
    const lineas = lineasDeuda(t, c);
    filas.push('<div class="desliza">' + (acc ? '<div class="desliza-acc">' + acc + '</div>' : '') + '<div class="hoy-fila desliza-fila">' + avatarChofer(d) + '<div class="hoy-t"><div class="hoy-n">' + esc(d.nombre || 'Sin nombre') + '</div>' +
      '<div class="hoy-d">' + (c ? '<span class="plate">' + esc(c.patente) + '</span>' : '') + '<span class="tap" title="' + esc(desglose) + '" onclick="desgloseDeudaView(\'' + d.id + '\')">' + badgeDeuda((soloAlquiler ? 'Alquiler ' : 'Total del chofer ') + money(t.ars), t.late) + '</span>' + (t.late >= 1 ? '<span class="small muted">' + num1(t.late) + ' sem.</span>' : '') + '</div>' +
      (!soloAlquiler ? '<div class="hoy-s small muted deuda-desglose">' + lineas.map(esc).join('<br>') + '</div>' : '') + '</div>' +
      '<button class="btn sm hoy-cobrar" onclick="payForm(' + (c ? '\'' + c.id + '\'' : '') + ')">Cobrar</button>' + hoyMas(acc) + '</div></div>');
  });
  // Multas asignadas que vencen ante el organismo en los próximos 7 días: cobrárselas al chofer antes del recargo.
  multasPorVencer().forEach(({ m, d, c, dias }) => vence.push('<div class="hoy-fila">' + avatarChofer(d) + '<div class="hoy-t"><div class="hoy-n">' + esc(d.nombre) + '</div>' +
    '<div class="hoy-s small muted">Multa' + (m.numeroActa ? ' acta ' + esc(m.numeroActa) : '') + ' vence ' + (dias === 0 ? 'hoy' : dias === 1 ? 'mañana' : 'el ' + fdate(m.fechaLimitePago)) + ': cobrásela antes del recargo</div>' +
    '<div class="hoy-d"><span class="badge b-warn">' + money(m.monto) + '</span></div></div>' +
    '<button class="btn sm hoy-cobrar" onclick="cobrarMulta(' + (c ? '\'' + c.id + '\'' : 'null') + ',' + (+m.monto || 0) + ')">Cobrar</button>' + hoyMas(false) + '</div>'));
  const abrir = a => a.accion ? a.accion : a.kind === 'car' ? "carForm('" + a.id + "')" : a.kind === 'multa' ? "multaForm('" + a.carId + "','" + a.id + "')" : a.kind === 'driver' ? "driverForm('" + a.id + "')" : "go('venc')";
  urg.filter(a => a.kind !== 'driver' || !deudores.some(m => m.d.id === a.id)).slice(0, 6).forEach(a => vence.push('<div class="hoy-fila"><span class="hoy-av" aria-hidden="true"></span><div class="hoy-t"><div class="hoy-n">' + esc(a.who) + '</div>' +
    (a.sub ? '<div class="hoy-s small muted" title="' + esc(a.sub) + '">' + esc(a.sub) + '</div>' : '') +
    '<div class="hoy-d"><span class="badge b-' + (a.cls === 'bad' ? 'bad' : 'warn') + '">' + esc(a.t) + '</span></div></div>' +
    '<button class="btn sec sm hoy-cobrar" onclick="' + abrir(a) + '">Ver</button>' + hoyMas(false) + '</div>'));
  const nDeben = deudores.length, totalDeben = deudores.reduce((a, x) => a + x.t.ars, 0);
  // Tres bloques: quién debe, qué vence esta semana y qué falta completar (sin repetir avisos).
  const corregir = resumenParaCorregir();
  const completar = corregir ? ['<div class="hoy-fila tap" onclick="goMas(\'paracorregir\')"><span class="hoy-av" aria-hidden="true"></span><div class="hoy-t"><div class="hoy-n">' + corregir.titulo + '</div>' +
    '<div class="hoy-s small muted">' + corregir.detalle + '</div>' + (corregir.nuevos ? '<div class="hoy-d"><span class="badge b-warn">' + corregir.nuevos + '</span></div>' : '') + '</div><button class="btn sec sm hoy-cobrar" onclick="event.stopPropagation();goMas(\'paracorregir\')">Ver</button>' + hoyMas(false) + '</div>'] : [];
  const bloque = (titulo, L) => (L.length ? '<div class="sec-t hoy-sec" style="margin:10px 0 2px">' + titulo + '</div>' + L.join('') : '');
  return '<div class="card"><div class="row between" style="margin-bottom:2px"><b>Para hacer hoy</b>' + (urg.length > 6 ? '<a class="tap small" onclick="go(\'venc\')">Ver los ' + urg.length + ' avisos</a>' : '') + '</div>' +
    (nDeben ? '<div class="small muted" style="margin-bottom:6px">' + nDeben + (nDeben === 1 ? ' chofer debe ' : ' choferes deben ') + '<b style="color:var(--debt)">' + money(totalDeben) + '</b></div>' : '<div style="height:6px"></div>') +
    (filas.length || vence.length || completar.length
      ? bloque('Quién debe', filas) + bloque('Vencido o vence esta semana', vence) + bloque('Para completar', completar)
      : '<div class="small muted" style="padding:8px 0">Nada pendiente: todos al día y sin vencimientos urgentes.</div>') + '</div>';
}
// Líneas visibles (sin pasar el mouse, en el celular no hay tooltip) para un chofer que debe más que el
// alquiler: "Alquiler LHD404: $9.000.000" (lo mismo que la ficha) y "Otras deudas del chofer: Multas $210.000".
export function lineasDeuda(t, c) {
  const L = [];
  const alq = c && c.tipo === 'alquiler' ? deudaAlquilerAuto(c) : t.alquiler || 0;
  if (alq > 0) L.push('Alquiler' + (c ? ' ' + c.patente : '') + ': ' + money(alq));
  const otras = TIPOS_DEUDA.filter(([k]) => k !== 'alquiler' && t[k] > 0).map(([k, n]) => n + ' ' + money(t[k]));
  if (otras.length) L.push('Otras deudas del chofer: ' + otras.join(' · '));
  if (t.cuotas > 0) L.push('Cuotas: ' + moneyUSD(t.cuotas));
  return L;
}
// Cobranza por auto: lo cobrado esta semana contra lo que vence en la semana, con barras.
function cobranzaPorAuto(act) {
  const dias = diasDeLaSemana();
  const F = act.map(c => {
    let esperado = 0; dias.forEach(f => { if (cobroEnFecha(c, f)) esperado += +c.monto || 0; });
    const tipo = c.tipo === 'financiado' ? 'cuota' : 'alquiler';
    const cobrado = S.payments.filter(p => p.carId === c.id && p.tipo === tipo && p.fecha >= dias[0] && p.fecha <= dias[6]).reduce((s, p) => s + (+p.monto || 0), 0);
    return { c, esperado, cobrado };
  }).sort((a, b) => (b.esperado - b.cobrado) - (a.esperado - a.cobrado));
  if (!F.length) return '<div class="card solo-compu-block"><b>Cobranza por auto</b><div class="small muted" style="margin-top:8px">Cuando tengas autos alquilados o financiados, vas a ver acá lo cobrado en la semana.</div></div>';
  return '<div class="card solo-compu-block"><div class="row between" style="margin-bottom:6px"><b>Cobranza por auto</b><span class="small muted">esta semana</span></div>' + F.map(x => {
    const mon = x.c.tipo === 'financiado' ? moneyUSD : money;
    const p = x.esperado > 0 ? Math.min(100, Math.round(x.cobrado / x.esperado * 100)) : (x.cobrado > 0 ? 100 : 0);
    return '<div class="cpa tap" onclick="carForm(\'' + x.c.id + '\')"><span class="plate">' + esc(x.c.patente) + '</span><div class="progreso grow"><i style="width:' + p + '%"></i></div><span class="small num">' + mon(x.cobrado) + '<span class="muted"> / ' + (x.esperado ? mon(x.esperado) : 'no vence') + '</span></span></div>';
  }).join('') + '</div>';
}
// Tabla de la flota (en la compu): patente, modelo, chofer, un solo estado, valor semanal y deuda.
function tablaFlota(flota) {
  if (!flota.length) return '';
  const filas = flota.slice().sort((a, b) => String(a.patente).localeCompare(String(b.patente))).map(c => {
    const i = isContract(c) && c.choferId ? calc(c) : null;
    const mon = c.tipo === 'financiado' ? moneyUSD : money;
    // Deuda total del chofer (alquiler + multas + adelantos + seguro + otras), color por lo más viejo.
    const t = c.choferId ? deudaPorTipo(c.choferId) : null;
    const total = t ? t.ars : 0;
    // Deuda de alquiler de ESTE auto (la misma de la ficha) y, aparte y rotuladas, las otras deudas del chofer.
    const alq = c.tipo === 'alquiler' ? deudaAlquilerAuto(c) : 0;
    const otras = t ? (t.multas || 0) + (t.adelantos || 0) + (t.seguro || 0) + (t.otras || 0) : 0;
    const estado = sinContratoRevisar(c) ? badge('warn', 'Sin contrato / revisar') : total > 0 ? badgeDeuda('Debe', t.late) : t && t.cuotas > 0 ? badgeDeuda('Debe ' + moneyUSD(t.cuotas), t.atraso.cuotas) : c.tipo === 'financiado' && i && !registraPagosEnApp(c) ? badge('mute', 'Financiado') : i ? badge('ok', 'Al día') : badge('mute', TIPOS[c.tipo] || c.tipo || '');
    const sem = sinContratoRevisar(c) ? 0 : isContract(c) ? +c.monto || 0 : +c.valorSemanal || 0;
    const ch = c.choferId ? driverName(c.choferId) : '';
    return '<tr class="tap" onclick="carForm(\'' + c.id + '\')"><td><span class="plate">' + esc(c.patente) + '</span></td><td>' + esc([c.marca, c.modelo].filter(Boolean).join(' ')) + '</td>' +
      '<td>' + (ch ? avatarChofer(de('drivers', 'id', c.choferId)[0], true) + esc(ch) : '<span class="muted">' + sinPersonaTexto(c) + '</span>') + (ch && c.tipo === 'financiado' ? ' <span class="small muted">(comprador)</span>' : '') + '</td>' +
      '<td>' + estado + '</td><td class="num">' + (sem ? mon(sem) : '<span class="muted">—</span>') + '</td><td class="num"' + (alq > 0 ? ' style="color:var(--debt)"' : '') + '>' + (t ? money(alq) + (otras > 0 ? '<div class="small muted">+ ' + money(otras) + ' otras deudas del chofer</div>' : '') + (t.cuotas > 0 ? '<div class="small muted">+ ' + moneyUSD(t.cuotas) + '</div>' : '') : '<span class="muted">—</span>') + '</td></tr>';
  }).join('');
  return '<div class="card solo-compu-block" style="margin-top:12px"><div class="row between" style="margin-bottom:10px"><b>Flota</b><a class="tap small" onclick="go(\'autos\')">Ver autos</a></div>' +
    '<div style="overflow-x:auto"><table class="tabla"><thead><tr><th>Patente</th><th>Modelo</th><th>Chofer / comprador</th><th>Estado</th><th class="num">Semanal</th><th class="num">Deuda de alquiler</th></tr></thead><tbody>' + filas + '</tbody></table></div></div>';
}

// Multas asignadas a un chofer, sin pagar, que vencen ante el organismo entre hoy y 7 días.
export function multasPorVencer() {
  const hoy = iso(today()), lim = new Date(today()); lim.setDate(lim.getDate() + 7);
  const hasta = iso(lim);
  return S.multas.filter(m => m.choferId && (m.estado === 'pendiente' || m.estado === 'vencida') && !m.descontada && !m.descontadaDeposito && m.fechaLimitePago && m.fechaLimitePago >= hoy && m.fechaLimitePago <= hasta)
    .map(m => ({ m, d: de('drivers', 'id', m.choferId)[0], c: de('cars', 'choferId', m.choferId).find(x => x.choferId === m.choferId && isContract(x)) || null, dias: Math.round((new Date(m.fechaLimitePago + 'T12:00:00') - new Date(hoy + 'T12:00:00')) / 864e5) }))
    .filter(x => x.d).sort((a, b) => a.m.fechaLimitePago.localeCompare(b.m.fechaLimitePago));
}
