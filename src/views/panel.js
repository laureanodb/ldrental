import { S, ui } from '../state.js';
import { icono } from '../iconos.js';
import { desglose, flecha, renglon, seccion } from '../modulos.js';
import { money, moneyUSD, today, esc, num1, iso } from '../utils.js';
import { sinPersonaTexto } from '../personas.js';
import { resumenParaCorregir } from '../forms/para-corregir-ui.js';
import { isContract, calc, driverName, plate, cobradoDelMes, cobradoDelMesUSD, cobradoDelMesPorMetodo, comparacionCobrado, cobrosDelMesEnDosMonedas, deudaDeChoferes, ocupacionFlota, resultadoPorMes, depositosEnCustodia, alDolarDeHoy, financiacionesProximas, financiacionesCompletadasSinTransferir, resumenEstadoFlota, badge, gastosFijosFlotaMensual, semanaAdelantadaDisponible, badgeDeuda, carById, estadoPlan, deudaPorTipo, textoDesglose, TIPOS_DEUDA, desdeMulta, sinContratoRevisar, registraPagosEnApp, deudaAlquilerAuto } from '../calc.js';
import { nombreMetodo, TIPOS } from '../constants.js';
import { settings, verHerramientasAvanzadas } from '../settings.js';
import { alertRow } from './shared.js';
import { resumenMultas } from './multas.js';
import { pestanaDeAviso, urgentesVenc } from '../vencimientos.js';
import { isSnoozed, snooze } from '../snooze.js';
import { render } from '../nav.js';
import { toast } from '../modal.js';
import { tarjetaMetas } from '../forms/control.js';
import { tarjetaAvisosTareas, tarjetaMisTareas } from '../forms/recordatorio.js';
import { tarjetaMetaSemanal, metaSemanal, cuotasDeLaSemana, diasDeLaSemana, estadoSemana, notaSemanaCruzada } from '../forms/meta-semanal.js';
import { cobroEnFecha } from '../forms/agenda.js';
import { avatarChofer } from '../avatar.js';
import { linkRecordatorio } from '../recordatorio-wa.js';
import { de } from '../memo.js';
import { canVerFinanzas, puedeVer } from '../roles.js';
import { dosMonedasHtml, netoHtml, totalTocable } from '../rentabilidad-ui.js';
import { depositosPorCobrarTotal } from '../depositos-contrato.js';
import { notaHuerfanos } from '../depositos-ui.js';
import { textoCotizacion } from '../dolar.js';
import { textoMonedas } from '../../supabase/functions/_shared/dolar.js';
import { selectorMonedaVista } from '../moneda-vista.js';
import { selectorVistaInicio, vistaInicio } from '../inicio-vista.js';
import { cajaTotal, choferesAtrasados, choferesQueSeFueron, gananciaPorAuto } from '../cinco-numeros.js';

// "11 alquilado" no: el nombre del estado en plural cuando hay más de uno ("en taller" y "de baja" no cambian).
const PLURAL_TIPO = { alquiler: 'alquilados', financiado: 'financiados', disponible: 'disponibles' };
export const pluralTipo = (k, n) => (n === 1 || !PLURAL_TIPO[k] ? TIPOS[k].toLowerCase() : PLURAL_TIPO[k]);

// Los seis números del dueño: administrador y supervisor. Resultado y depósitos son pantallas de Reportes: si el administrador
// le ocultó esa sección al supervisor, el Panel le queda como siempre.
const veSeisNumeros = () => canVerFinanzas() && puedeVer('reportes');

// De las multas, en Inicio va solo el total: el detalle está en su sección.
function renglonMultas() {
  if (!S.multas.length || !puedeVer('multas')) return '';
  const { adeudado, pendientes } = resumenMultas(S.multas);
  return renglon({ ico: 'multas', titulo: 'Multas', chico: pendientes ? pendientes + ' sin pagar' : 'Ninguna pendiente', der: '<span class="v' + (adeudado > 0 ? ' malo' : '') + '">' + money(adeudado) + '</span>', accion: "goMas('multas')", attrs: 'id="inicio_multas"' });
}

export function viewPanel() {
  const O = ocupacionFlota(), { flota, enCalle } = O;
  const act = flota.filter(c => isContract(c) && c.choferId);
  const t0 = today();
  const cobMes = cobradoDelMes(0);
  const cobMesUSD = cobradoDelMesUSD(0);
  const compara = comparacionCobrado(), deltaMes = compara.pct;
  const esperado = act.filter(c => c.tipo !== 'financiado').reduce((a, c) => a + (+c.monto || 0), 0);
  const esperadoUSD = act.filter(c => c.tipo === 'financiado').reduce((a, c) => a + (+c.monto || 0), 0);
  // Deuda de choferes: el total de cada uno (alquiler + multas + adelantos + seguro + otras), en pesos.
  const { deudores, total: deuda } = deudaDeChoferes();
  const totDeuda = ['alquiler', 'multas', 'adelantos', 'seguro', 'otras'].reduce((o, k) => { o[k] = deudores.reduce((a, x) => a + x.t[k], 0); return o; }, { cuotas: 0 });
  const depPorCobrar = depositosPorCobrarTotal();
  const disponibles = flota.filter(c => c.tipo === 'disponible').length;
  // En la calle: alquilados con chofer y todos los financiados activos (el auto lo tiene quien lo compra en cuotas).
  const nAlq = O.alquilados.length, nFin = O.financiados.length;
  const urg = urgentesVenc();
  if (!S.cars.length && !S.drivers.length) {
    return '<h1>Inicio</h1><p class="sub">Autos, choferes, cobros y vencimientos en un solo lugar.</p>' + tarjetaAvisosTareas() +
    '<div class="card empty"><b>Empecemos por lo básico</b>Cargá tus choferes y tus autos. Después registrás cada cobro semanal y la app te dice quién debe y qué vence.<div style="margin-top:16px" class="row" ><button class="btn grow" onclick="altaRapidaChoferForm()">Cargar chofer</button><button class="btn grow" onclick="altaRapidaAutoForm()">Cargar auto</button></div></div>';
  }
  let h = '<div class="titulo"><h1>Inicio</h1>' + (canVerFinanzas() ? selectorMonedaVista() : '') + '</div><p class="sub">' + fechaDeHoy(t0) + '</p>' + tarjetaAvisosTareas();
  // En el celular, lo que más se usa va arriba de todo (en la compu estos botones están en el encabezado).
  h += '<div class="acciones solo-celu-grid"><button class="btn" onclick="payForm()">+ Registrar cobro</button><button class="btn sec" onclick="payFormACuenta()">A cuenta</button><button class="btn sec" onclick="gastoRapidoForm()">Gasto</button></div>';
  const ms = metaSemanal(), cuotasSem = cuotasDeLaSemana(ms), notasSem = [cuotasSem.nota, notaSemanaCruzada(ms)].filter(Boolean);
  const pctSem = ms.esperado > 0 ? Math.min(100, Math.round(ms.cobrado / ms.esperado * 100)) : (ms.cobrado > 0 ? 100 : 0);
  const nDeudores = deudores.length;
  const partesDeuda = TIPOS_DEUDA.filter(([k]) => totDeuda[k] > 0).map(([k, l]) => [l, money(totDeuda[k])]).concat(depPorCobrar > 0 ? [['Depósitos por cobrar', money(depPorCobrar)]] : []);
  const enLaCalle = [[nAlq === 1 ? 'Alquilado' : 'Alquilados', nAlq], [nFin === 1 ? 'Financiado' : 'Financiados', nFin]];
  const nParados = flota.length - enCalle.length;
  const parados = nParados ? '<a class="enlace" onclick="event.stopPropagation();autosParadosView()">' + nParados + (nParados === 1 ? ' auto parado' : ' autos parados') + '</a>' : '';
  const delta = deltaMes != null ? '<span class="' + (deltaMes >= 0 ? 'bien' : 'malo') + '">' + (deltaMes >= 0 ? '▲' : '▼') + ' ' + Math.abs(deltaMes) + '%</span>' : '';
  const semana = titulo => tarjetaNumero({ titulo, der: pctSem + '%', numero: totalTocable(money(ms.cobrado), 'semana', '', ms.cobrado || ms.cobradoUSD), clase: 'kpi-principal entera',
    pie: '<div class="progreso"><i style="width:' + pctSem + '%"></i></div>' + desglose([['Esperado de alquileres', money(ms.esperado)]].concat(cuotasSem.filas), 'junto') + notasSem.map(t => '<div class="small muted" style="margin-top:4px">' + t + '</div>').join('') });
  // Con los números agrupados, la deuda, los autos en la calle y lo cobrado en el mes no se repiten abajo.
  const seis = veSeisNumeros(), enLinea = seis && vistaInicio() === 'cinco'; // `enLinea`: en lugar de los seis, cinco en una línea
  if (seis) h += selectorVistaInicio() + (enLinea ? cincoNumeros(O) : seisNumeros({ O, deuda, nDeudores, partesDeuda, enLaCalle, parados, delta, compara, urg })) + seccion('Esta semana', semana('Cobrado'));
  else {
    const multas = renglonMultas();
    h += '<section class="seccion"><div class="grid kpis4">' + semana('Cobrado esta semana').replace(/<\/div>$/, '<div class="datos-chicos solo-celu-grid">' +
      '<div class="tap" onclick="go(\'cobros\')"><div class="dc-n' + (deuda > 0 ? ' malo' : '') + '">' + money(deuda) + '</div><div class="dc-l">Deuda</div></div>' +
      '<div class="tap" onclick="go(\'autos\')"><div class="dc-n">' + enCalle.length + '/' + flota.length + '</div><div class="dc-l">En la calle</div></div>' +
      '<div class="tap" onclick="go(\'venc\')"><div class="dc-n' + (urg.length ? ' ojo' : '') + '">' + urg.length + '</div><div class="dc-l">Vencimientos</div></div>' +
    '</div></div>') +
    tarjetaNumero({ titulo: 'Deuda de choferes', der: textoDeudores(nDeudores), numero: money(deuda), color: deuda > 0 ? 'malo' : '', pie: desglose(partesDeuda), clase: 'solo-compu-block', ir: 'cobros' }) +
    tarjetaNumero({ titulo: 'Autos en la calle', der: parados, numero: enCalle.length + ' <span class="de">de ' + flota.length + '</span>', pie: desglose(enLaCalle), clase: 'solo-compu-block', ir: 'autos' }) +
    tarjetaNumero({ titulo: 'Vencimientos', numero: String(urg.length), color: urg.length ? 'ojo' : '', pie: '<div class="small muted">' + (urg.length ? 'urgentes para atender' : 'nada urgente') + '</div>', clase: 'solo-compu-block', ir: 'venc' }) +
    '</div>' + (multas ? '<div class="card lista">' + multas + '</div>' : '') + '</section>';
  }
  const kpis = {
    cobrado: '<div class="kpi tap" onclick="ui.showDesgloseCobrado=!ui.showDesgloseCobrado;render()"><div class="n">' + totalTocable(money(cobMes) + (cobMesUSD ? '<div class="small">+ ' + moneyUSD(cobMesUSD) + '</div>' : ''), 'mes', '0', cobMes || cobMesUSD) + '</div><div class="l">Cobrado este mes ' + delta + '<div>' + compara.texto + '</div></div></div>',
    esperado: '<div class="kpi"><div class="n">' + money(esperado) + (esperadoUSD ? '<div class="small">+ ' + moneyUSD(esperadoUSD) + '</div>' : '') + '</div><div class="l">Esperado por semana' + (esperadoUSD ? '<div>Alquileres + cuotas, según los contratos</div>' : '') + '</div></div>',
    deuda: '<div class="kpi ' + (deuda > 0 ? 'bad' : '') + '"><div class="n">' + money(deuda) + '</div><div class="l">Deuda de choferes</div></div>',
    saldoFin: saldoFinanciados(flota.filter(c => c.tipo === 'financiado')),
    autosCalle: '<div class="kpi"><div class="n">' + enCalle.length + ' de ' + flota.length + '</div><div class="l">Autos en la calle</div></div>',
    vencUrgentes: '<div class="kpi ' + (urg.length ? 'warn' : '') + ' tap" onclick="go(\'venc\')"><div class="n">' + urg.length + '</div><div class="l">Vencimientos urgentes</div></div>',
    autosDisponibles: '<div class="kpi tap" onclick="ui.filtroAutoTipo=\'disponible\';go(\'autos\')"><div class="n">' + disponibles + '</div><div class="l">Autos disponibles</div></div>',
    gastosFijos: '<div class="kpi"><div class="n">' + money(gastosFijosFlotaMensual()) + '</div><div class="l">Gastos fijos mensuales</div></div>',
  };
  // Los demás indicadores elegidos en Ajustes van en una línea aparte, más chica.
  const principales = ['deuda', 'autosCalle', 'vencUrgentes', 'autosDisponibles'];
  const extras = ((settings.panelKpis && settings.panelKpis.length) ? settings.panelKpis : Object.keys(kpis)).filter(k => kpis[k] && !principales.includes(k) && !(seis && !enLinea && k === 'cobrado'));
  const avanzadas = verHerramientasAvanzadas();
  const filaExtras = cls => avanzadas && extras.length ? '<div class="kpis-extra ' + cls + '">' + extras.map(k => kpis[k]).join('') + '</div>' : '';
  h += filaExtras('solo-compu-flex');
  if (ui.showDesgloseCobrado && (!seis || enLinea)) h += '<div class="seccion">' + cobradoPorMetodo() + '</div>';
  h += '<div class="dos-col">' + paraHacerHoy(deudores, urg) + cobranzaPorAuto(act) + '</div>';
  h += filaExtras('solo-celu-flex');
  h += tablaFlota(flota);
  // Panel simple: lo de abajo (tablero, metas, nota interna, semana adelantada, flota de un vistazo, agenda)
  // se ve solo con las herramientas avanzadas activadas (Más → Mostrar las herramientas avanzadas).
  if (avanzadas) h += '<div class="card lista" style="margin-top:24px">' + renglon({ ico: 'reportes', titulo: 'Tablero semanal por auto', chico: 'Cobrado, gasto y ganancia de los últimos 7 días', accion: "goMas('tablero')" }) + '</div>';
  if (avanzadas) h += tarjetaMetas() + notaInternaCard() + seccionSemanaAdelantada(act);
  const ef = avanzadas ? resumenEstadoFlota() : { total: 0 };
  if (ef.total) {
    h += '<div class="card" style="margin-bottom:12px"><div class="small muted" style="margin-bottom:6px">Flota de un vistazo · ' + ef.total + ' auto' + (ef.total === 1 ? '' : 's') + '</div>' +
    '<div class="row" style="flex-wrap:wrap;gap:6px 12px">' + Object.keys(TIPOS).filter(k => ef.porTipo[k]).map(k => '<span class="small">' + ef.porTipo[k] + ' ' + esc(pluralTipo(k, ef.porTipo[k])) + '</span>').join('') + '</div>' +
    '<div class="row" style="flex-wrap:wrap;gap:6px 12px;margin-top:6px">' +
    (ef.porEstado.ok + ef.porEstado.soft ? '<span class="small" style="color:var(--ok)">● ' + (ef.porEstado.ok + ef.porEstado.soft) + ' al día</span>' : '') +
    (ef.porEstado.warn ? '<span class="small" style="color:var(--warn)">● ' + ef.porEstado.warn + ' con pendientes</span>' : '') +
    (ef.porEstado.bad ? '<span class="small" style="color:var(--bad)">● ' + ef.porEstado.bad + (ef.porEstado.bad === 1 ? ' vencido' : ' vencidos') + '</span>' : '') +
    '</div></div>';
  }
  if (avanzadas) h += tarjetaMetaSemanal() + tarjetaMisTareas() + '<button class="btn sec block" style="margin-bottom:12px" onclick="agendaView()">Agenda de hoy y mañana</button>';
  const finProx = financiacionesProximas(4);
  if (finProx.length) {
    h += seccion('Financiaciones por terminar', '<div class="card lista">' + finProx.map(x => filaAuto(x.c, '<span class="v">' + x.restantes + (x.restantes === 1 ? ' cuota' : ' cuotas') + '</span>')).join('') + '</div>');
  }
  const finSinTransferir = financiacionesCompletadasSinTransferir();
  if (finSinTransferir.length) {
    h += seccion('Pagadas, falta transferir titularidad', '<div class="card lista">' + finSinTransferir.map(c => filaAuto(c, badge('warn', 'Pendiente'))).join('') + '</div>');
  }
  return h;
}
/* Lo que falta cobrar de los contratos financiados hasta el final (no de esta semana). calc() da `saldo: null` si los pagos se
   cargan en Kuotta o si al contrato le falta un dato: ahí no se sabe cuánto falta, y un US$ 0 diría que ya está todo cobrado. */
function saldoFinanciados(F) {
  const saldos = F.map(c => calc(c).saldo).filter(s => s != null), enKuotta = F.filter(c => !registraPagosEnApp(c)).length, sinDato = F.length - saldos.length - enKuotta;
  const autos = n => n + (n === 1 ? ' auto' : ' autos');
  const notas = [
    saldos.length ? 'Total de los contratos, no solo esta semana' : '',
    enKuotta ? (saldos.length ? 'Sin contar ' + autos(enKuotta) + (enKuotta === 1 ? ' que se cobra en Kuotta' : ' que se cobran en Kuotta') : 'Los pagos de ' + autos(enKuotta) + ' se cargan en Kuotta: el saldo se ve ahí') : '',
    sinDato ? autos(sinDato) + ' sin saldo calculado en LD' : '',
  ].filter(Boolean);
  const numero = saldos.length || !F.length ? moneyUSD(saldos.reduce((a, s) => a + s, 0)) : enKuotta ? 'En Kuotta' : 'Sin dato';
  return '<div class="kpi"><div class="n">' + numero + '</div><div class="l">Falta cobrar de financiados' + notas.map(t => '<div>' + t + '</div>').join('') + '</div></div>';
}
const filaAuto = (c, der) => renglon({ titulo: plate(c.patente), chico: esc(driverName(c.choferId)), der, accion: "carForm('" + c.id + "')" });
// Una tarjeta con un número: rótulo (y algo a la derecha), la cifra y abajo el desglose. `ir`: a qué pantalla lleva la tarjeta.
const tarjetaNumero = ({ titulo, der, numero, color, pie, clase, ir, clave }) => '<div class="kpi num-t' + (clase ? ' ' + clase : '') + (ir ? ' tap" onclick="go(\'' + ir + '\')' : '') + '"' + (clave ? ' data-numero="' + clave + '"' : '') + '>' +
  '<div class="l"><span>' + titulo + '</span>' + (der ? '<span class="der">' + der + '</span>' : '') + '</div><div class="n' + (color ? ' ' + color : '') + '">' + numero + '</div>' + (pie || '') + '</div>';
const textoDeudores = n => (n ? n + (n === 1 ? ' chofer' : ' choferes') : 'Nadie debe');
const seToca = html => html.includes('ver-total');
/* Los seis números al abrir. Acá no se suma nada: salen de las mismas cuentas que Reportes, Resultado por mes y Depósitos en
   custodia, y cada uno abre la lista que lo forma (src/forms/detalle-total.js). Lo del mes va al dólar de cada día; lo atrasado
   y los depósitos, que son saldos de hoy, al dólar de hoy.
   Cobrado, Gastos, Resultado y Depósitos: toda la tarjeta abre la lista. Atrasado y Ocupación tienen dos destinos: el número
   abre la lista y el resto de la tarjeta lleva a Cobros o a Flota. */
function seisNumeros({ O, deuda, nDeudores, partesDeuda, enLaCalle, parados, delta, compara, urg }) {
  const mes = iso(today()).slice(0, 7), R = resultadoPorMes().meses.get(mes), D = depositosEnCustodia(), C = cobrosDelMesEnDosMonedas(0);
  const cobrado = C.usd == null || C.ars == null ? textoMonedas({ ars: cobradoDelMes(0), usd: cobradoDelMesUSD(0) }, money, moneyUSD) : dosMonedasHtml(C.usd, C.ars);
  const custodia = totalTocable(dosMonedasHtml(alDolarDeHoy(D.custodia), D.custodia), 'panel', 'depositos', D.enCustodia.length);
  const de2 = k => dosMonedasHtml(R[k].usd, R[k].ars), cero = dosMonedasHtml(0, 0), dolarHoy = textoCotizacion();
  const gastosHtml = R && dosMonedasHtml(R.quedo.enUSD.gastos, R.quedo.gastos);
  const gastos = R ? totalTocable(gastosHtml, 'resultado-gastos', mes, R.salio.movimientos.length + R.generales.movimientos.length) : cero;
  const resultado = R ? totalTocable(netoHtml(R.quedo, true), 'resultado-quedo', mes, R.quedo.movimientos.length) : cero;
  const abre = html => (seToca(html) ? flecha() : '');
  const nota = t => '<div class="nota-pto">' + esc(t) + '</div>';
  const multas = renglonMultas();
  return seccion('Este mes', '<div class="grid num-mes">' +
      tarjetaNumero({ clave: 'cobrado', clase: 'kpi-principal entera', titulo: 'Cobrado', der: delta, numero: totalTocable(cobrado, 'panel', 'cobrado', C.filas.length),
        pie: '<div class="small muted" style="margin-top:4px">' + compara.texto + '</div><div class="small" style="margin-top:4px"><a class="enlace" onclick="ui.showDesgloseCobrado=!ui.showDesgloseCobrado;render()">Por método de pago</a></div>' }) +
      (ui.showDesgloseCobrado ? cobradoPorMetodo() : '') +
      tarjetaNumero({ clave: 'gastos', clase: 'entera', titulo: 'Gastos', der: abre(gastos), numero: gastos, pie: R ? desglose([['De autos', de2('salio')], ['Generales', de2('generales')]]) : '' }) +
      tarjetaNumero({ clave: 'resultado', clase: 'entera', titulo: 'Resultado', der: abre(resultado), numero: resultado, pie: R ? desglose([['Entró', de2('entro')], ['Gastos', gastosHtml]]) : '' }) + '</div>' +
      (R && R.quedo.neto != null ? notaDolares(R.quedo.enUSD, nota) : '') + (R && R.sinPesos ? nota('Pesos incompletos: ' + R.sinPesos + ' sin cotización') : ''),
    { ayuda: 'Lo que entró puede no ser igual a lo cobrado: la semana adelantada, los adelantos devueltos, el seguro a cargo del chofer y las ventas del pañol no son ingreso.' +
      (dolarHoy ? ' Lo del mes va al dólar de cada día; lo atrasado y los depósitos, al valor de hoy (' + esc(dolarHoy) + ').' : '') }) +
    seccion('Al día de hoy', '<div class="grid num-hoy">' +
      tarjetaNumero({ clave: 'atrasado', titulo: 'Atrasado', der: textoDeudores(nDeudores), color: deuda > 0 ? 'malo' : '', numero: totalTocable(dosMonedasHtml(alDolarDeHoy(deuda), deuda), 'panel', 'atrasado', deuda), pie: desglose(partesDeuda), ir: 'cobros' }) +
      tarjetaNumero({ clave: 'ocupacion', titulo: 'Ocupación', der: parados, numero: totalTocable(O.enCalle.length + ' <span class="de">de ' + O.flota.length + '</span>', 'panel', 'ocupacion', O.flota.length), pie: desglose(enLaCalle), ir: 'autos' }) +
      '<div class="card lista">' +
        renglon({ ico: 'deposito', titulo: 'Depósitos en custodia', chico: 'Es plata de los choferes', attrs: 'data-numero="depositos"', clase: seToca(custodia) ? 'entera tap' : '', der: '<span class="v n">' + custodia + '</span>' + (abre(custodia) || '<span class="hueco"></span>') }) +
        multas + renglon({ ico: 'venc', titulo: 'Vencimientos', chico: urg.length ? 'Urgentes' : 'Nada urgente', der: '<span class="v' + (urg.length ? ' ojo' : '') + '">' + urg.length + '</span>', accion: "go('venc')" }) +
      '</div></div>' + (D.huerfanos.custodia ? '<div class="nota-pto" id="inicio_huerfanos"><span>' + notaHuerfanos(D.huerfanos) + '</span></div>' : ''), { der: dolarHoy ? '<span class="der">' + esc(dolarHoy) + '</span>' : '' });
}
/* Los cinco números clave, en una línea (en el celular se desliza de costado). Las cuentas están en src/cinco-numeros.js; toda la
   tarjeta abre de dónde sale el número, con su definición. */
function cincoNumeros(O) {
  const A = choferesAtrasados(), G = gananciaPorAuto(), B = choferesQueSeFueron(), C = cajaTotal();
  const pesos = ars => dosMonedasHtml(alDolarDeHoy(ars), ars);
  const tarjeta = (clave, titulo, numero, pie, color) => tarjetaNumero({ clave, clase: 'entera', titulo, color, numero: totalTocable(numero, 'panel', clave), pie: '<div class="small muted">' + pie + '</div>' });
  return seccion('Números clave', '<div class="num-linea">' +
    tarjeta('ocupacion', 'Ocupación', O.enCalle.length + ' <span class="de">de ' + O.flota.length + '</span>', 'autos en la calle') +
    tarjeta('atrasados', 'Atrasados', A.pct == null ? '—' : A.pct + '%', A.pct == null ? 'Sin choferes con auto' : A.atrasados.length + ' de ' + A.activos.length + ' choferes con auto', A.atrasados.length ? 'malo' : '') +
    tarjeta('promedio', 'Ganancia por auto', G.promedio ? netoHtml(G.promedio, true) : '—', G.promedio ? 'Promedio del mes, ' + G.autos + (G.autos === 1 ? ' auto' : ' autos') + (G.R && G.R.sinPesos ? '. <span class="ojo">Pesos incompletos</span>' : '') : 'Sin autos activos') +
    tarjeta('bajas', 'Se fueron', String(B.delMes.length), 'choferes este mes' + (B.sinFecha.length ? '. ' + B.sinFecha.length + ' sin fecha de baja' : '')) +
    tarjeta('caja', 'Caja', C.total == null ? 'Sin cargar' : pesos(C.total), (C.total == null ? 'Falta la plata disponible. Caja chica: ' + money(C.chica) : 'Disponible + caja chica') + (C.leida ? '' : '. <span class="ojo">Falta leer la caja chica</span>')) +
    '</div>', { ayuda: 'Tocá cada número para ver cómo se calcula y de dónde sale.' });
}
// Si faltan cotizaciones no hay resultado en dólares: cuántos movimientos faltan, en un renglón.
function notaDolares(enUSD, nota) {
  if (enUSD.neto != null || !enUSD.incompleto) return '';
  const n = /(\d+) movimientos? sin cotización/.exec(enUSD.incompleto);
  return nota('Resultado en US$ incompleto' + (n ? ': ' + n[1] + ' sin cotización' : ''));
}
function cobradoPorMetodo() {
  const porMetodo = cobradoDelMesPorMetodo(0);
  const metodoLabel = m => m === 'sin_especificar' ? 'Sin especificar' : nombreMetodo(m) || m;
  return '<div class="card metodo"><div class="small muted" style="margin-bottom:6px">Cobrado este mes por método de pago</div>' +
    (Object.keys(porMetodo).length ? Object.entries(porMetodo).sort((a, b) => b[1] - a[1]).map(([m, monto]) => '<div class="row between small" style="padding:2px 0"><span>' + esc(metodoLabel(m)) + '</span><b>' + money(monto) + '</b></div>').join('') : '<div class="small muted">Sin cobros este mes.</div>') + '</div>';
}
// "Viernes 25 de diciembre". Lo pendiente no se cuenta acá: se ve más abajo.
function fechaDeHoy(t0) {
  const f = t0.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
  return f.charAt(0).toUpperCase() + f.slice(1);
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

// Una fila de "Para hacer hoy": círculo, nombre, un dato, los botones siempre en la misma columna y abajo el detalle.
const filaHoy = ({ av, nombre, linea, botones, detalle, clase, attrs }) => '<div class="hoy' + (clase ? ' ' + clase : '') + '"' + (attrs || '') + '>' + av + '<div class="hoy-t"><div class="hoy-n">' + nombre + '</div>' +
  (linea ? '<div class="hoy-l">' + linea + '</div>' : '') + '</div><div class="hoy-b">' + botones + '</div>' + (detalle ? '<div class="hoy-x">' + detalle + '</div>' : '') + '</div>';
const circulo = ico => '<span class="avatar gris" aria-hidden="true">' + icono(ico, 16) + '</span>';
const icoAviso = a => (/seguro|póliza/i.test(a.sub || '') ? 'seguro' : a.kind === 'driver' ? 'choferes' : ({ docs: 'multas', pagos: 'cobros' })[pestanaDeAviso(a)] || 'venc');
const enDias = t => t.replace(/\b(\d+) d\b/g, (_, n) => n + (n === '1' ? ' día' : ' días'));
// "Para hacer hoy": quién debe (con Cobrar) y vencimientos urgentes (con Ver). Las multas están en su sección.
function paraHacerHoy(deudores, urg) {
  // Una fila por chofer con lo que debe en total (alquiler, multas, adelantos, seguro, otras) y el desglose abajo.
  // Al tocar el monto se abre el desglose completo. En el celular se desliza para Llamar, WhatsApp o Plan de pagos;
  // el botón "⋯" hace lo mismo.
  const filas = deudores.map(x => {
    const d = x.d, c = x.c, t = x.t;
    const wa = linkRecordatorio(d, c);
    const acc = (d.tel ? '<a class="btn sec sm" href="tel:' + esc(d.tel) + '">Llamar</a>' : '') + (wa ? '<a class="btn sec sm" target="_blank" rel="noopener" href="' + wa + '">WhatsApp</a>' : '') +
      (t.late > 4 && canVerFinanzas() ? '<button class="btn sec sm" onclick="' + (estadoPlan(d) ? 'cuentaCorrienteView' : 'planPagosForm') + '(\'' + d.id + '\')">' + (estadoPlan(d) ? 'Ver plan' : 'Plan de pagos') + '</button>' : '');
    return '<div class="desliza">' + (acc ? '<div class="desliza-acc">' + acc + '</div>' : '') + filaHoy({ clase: 'desliza-fila', av: avatarChofer(d), nombre: esc(d.nombre || 'Sin nombre'),
      linea: (c ? plate(c.patente) : '') + '<b class="malo tap" title="' + esc(lineasDeuda(t, c).join(' · ')) + '" onclick="desgloseDeudaView(\'' + d.id + '\')">' + money(t.ars) + '</b>',
      botones: '<button class="btn sm' + (acc ? '' : ' solo') + '" onclick="payForm(' + (c ? '\'' + c.id + '\'' : '') + ')">Cobrar</button>' + (acc ? '<button class="btn sec sm desliza-mas" aria-label="Más acciones" aria-expanded="false" onclick="toggleDesliza(this)">⋯</button>' : ''),
      detalle: esc(textoDesglose(t)) + (t.late >= 1 ? ' · ' + num1(t.late) + (num1(t.late) === '1' ? ' semana' : ' semanas') : '') }) + '</div>';
  });
  const abrir = a => a.accion ? a.accion : a.kind === 'car' ? "carForm('" + a.id + "')" : a.kind === 'driver' ? "driverForm('" + a.id + "')" : "go('venc')";
  const ver = accion => '<button class="btn sec sm solo" onclick="' + accion + '">Ver</button>';
  const vence = urg.filter(a => a.kind !== 'driver' || !deudores.some(m => m.d.id === a.id)).slice(0, 6).map(a => {
    const [que, ...resto] = String(a.t).split(' · ');
    const auto = a.kind === 'car' && carById(a.id);
    return filaHoy({ av: circulo(icoAviso(a)), nombre: esc(a.sub === 'Seguro: renovación' ? 'Renovar seguro' : a.sub || a.who), linea: !a.sub ? '' : auto && auto.patente === a.who ? plate(a.who) : esc(a.who), botones: ver(abrir(a)),
      detalle: '<span class="' + (a.cls === 'bad' ? 'malo' : 'ojo') + '">' + esc(enDias(que)) + '</span>' + resto.map(x => ' · ' + esc(x)).join('') });
  });
  // Tres tarjetas: quién debe, qué vence esta semana y qué falta completar (sin repetir avisos).
  const corregir = resumenParaCorregir();
  const completar = corregir ? [filaHoy({ clase: 'tap', attrs: ' onclick="goMas(\'paracorregir\')"', av: circulo('corregir'), nombre: corregir.titulo, linea: corregir.afecta, botones: ver('event.stopPropagation();goMas(\'paracorregir\')'),
    detalle: corregir.revisado + (corregir.nuevos ? (corregir.revisado ? ' · ' : '') + '<span class="ojo">' + corregir.nuevos + '</span>' : '') })] : [];
  const tarjeta = (titulo, L, der) => (L.length ? '<div class="card lista"><div class="cab"><b>' + titulo + '</b>' + (der || '') + '</div>' + L.join('') + '</div>' : '');
  const h = tarjeta('Quién debe', filas, '<b class="malo">' + money(deudores.reduce((a, x) => a + x.t.ars, 0)) + '</b>') + tarjeta('Vencido o vence esta semana', vence) + tarjeta('Para completar', completar);
  return seccion('Para hacer hoy', h || '<div class="card small muted">Nada pendiente: todos al día y sin vencimientos urgentes.</div>',
    { der: urg.length > 6 ? '<a class="der enlace" onclick="go(\'venc\')">Ver los ' + urg.length + ' avisos</a>' : '' });
}
// El detalle largo de lo que debe un chofer (al pasar el mouse por el monto): "Alquiler LHD404: $9.000.000" (lo mismo que la ficha) y "Otras deudas del chofer: Multas $210.000".
export function lineasDeuda(t, c) {
  const L = [];
  const alq = c && c.tipo === 'alquiler' ? deudaAlquilerAuto(c) : t.alquiler || 0;
  if (alq > 0) L.push('Alquiler' + (c ? ' ' + c.patente : '') + ': ' + money(alq));
  const otras = TIPOS_DEUDA.filter(([k]) => k !== 'alquiler' && t[k] > 0).map(([k, n]) => n + ' ' + money(t[k]));
  if (otras.length) L.push('Otras deudas del chofer: ' + otras.join(' · '));
  if (t.cuotas > 0) L.push('Cuotas: ' + moneyUSD(t.cuotas));
  return L;
}
// La semana pagada no quiere decir que el chofer esté al día: lo que debe de antes va al lado, con el monto.
function etiquetasSemana(c, dias) {
  const e = estadoSemana(c, dias), mon = c.tipo === 'financiado' ? moneyUSD : money, debe = e.deAntes > 0 || e.otras > 0;
  const L = [e.pagada ? badge(debe ? 'mute' : 'ok', 'Semana pagada') : '', e.deAntes > 0 ? badge('bad', 'Debe de antes ' + mon(e.deAntes)) : '', e.otras > 0 ? '<span class="small muted">+ ' + money(e.otras) + ' otras deudas del chofer</span>' : ''].filter(Boolean);
  return L.length ? '<div class="cpa-e">' + L.join('') + '</div>' : '';
}
// Cobranza por auto: lo cobrado esta semana contra lo que vence en la semana, con barras.
function cobranzaPorAuto(act) {
  const dias = diasDeLaSemana();
  const F = act.map(c => {
    let esperado = 0; dias.forEach(f => { if (cobroEnFecha(c, f)) esperado += +c.monto || 0; });
    const tipo = c.tipo === 'financiado' ? 'cuota' : 'alquiler';
    const cobrado = S.payments.filter(p => p.carId === c.id && p.tipo === tipo && p.fecha >= dias[0] && p.fecha <= dias[6]).reduce((s, p) => s + (+p.monto || 0), 0);
    return { c, esperado, cobrado, enKuotta: c.tipo === 'financiado' && !registraPagosEnApp(c) };
  }).sort((a, b) => (b.esperado - b.cobrado) - (a.esperado - a.cobrado));
  if (!F.length) return seccion('Cobranza por auto', '<div class="card small muted">Cuando tengas autos alquilados o financiados, vas a ver acá lo cobrado en la semana.</div>', { clase: 'solo-compu-block' });
  return seccion('Cobranza por auto', '<div class="card">' + F.map(x => {
    const mon = x.c.tipo === 'financiado' ? moneyUSD : money;
    const p = x.esperado > 0 ? Math.min(100, Math.round(x.cobrado / x.esperado * 100)) : (x.cobrado > 0 ? 100 : 0);
    return '<div class="cpa tap" onclick="carForm(\'' + x.c.id + '\')"><span class="plate">' + esc(x.c.patente) + '</span><div class="progreso grow"><i style="width:' + p + '%"></i></div><span class="small num">' + (x.enKuotta && x.esperado && !x.cobrado ? '<span class="muted">vence ' + mon(x.esperado) + ' · en Kuotta</span>' : mon(x.cobrado) + '<span class="muted"> / ' + (x.esperado ? mon(x.esperado) : 'no vence') + '</span>') + '</span>' + etiquetasSemana(x.c, dias) + '</div>';
  }).join('') + '</div>', { clase: 'solo-compu-block', der: '<span class="der">Esta semana</span>' });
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
  return seccion('Flota', '<div class="card"><div style="overflow-x:auto"><table class="tabla"><thead><tr><th>Patente</th><th>Modelo</th><th>Chofer / comprador</th><th>Estado</th><th class="num">Semanal</th><th class="num">Deuda de alquiler</th></tr></thead><tbody>' + filas + '</tbody></table></div></div>', { clase: 'solo-compu-block', der: '<a class="der enlace" onclick="go(\'autos\')">Ver autos</a>' });
}
