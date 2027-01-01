// Patrimonio de la empresa: lo que vale todo lo que tenés menos lo que debés, mes a mes.
// Autos a valor de mercado (o a lo que costaron si falta el valor), lo que te deben los
// choferes y las financiaciones (las que se cobran en Kuotta, con el saldo de Kuotta: src/saldo-financiados.js),
// la plata disponible que anotes y la caja chica,
// menos las garantías que tenés que devolver, la patente adeudada y otras deudas que anotes.
import { S } from '../state.js';
import { esc, val, iso, today, money, moneyUSD, fdate } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { badge, isContract, calc, plate, registraPagosEnApp, depositosEnCustodia } from '../calc.js';
import { notaHuerfanos } from '../depositos-ui.js';
import { settings, saveSettings } from '../settings.js';
import { cotizacion, enPesos, textoCotizacion } from '../dolar.js';
import { CONFIRMA_MONEDA, costoHoy } from '../moneda-ui.js';
import { totalCajaChica } from './caja-chica.js';
import { modoConsultaActivo } from '../consulta.js';
import { isAdmin, puedeVer } from '../roles.js';
import { alTerminarKuottaVivo, fechaHora, kuottaVivoAhora, pedirKuottaVivo } from '../kuotta-vivo.js';
import { saldosFinanciados } from '../saldo-financiados.js';
import { textoMonedas } from '../../supabase/functions/_shared/dolar.js';

export function patrimonio() {
  const autos = S.cars.filter(c => !c.vendido);
  let valorAutos = 0, sinValor = 0, porCosto = 0, porCostoUSD = 0, sinDolar = 0, sinConfirmar = 0;
  const financiados = [], autosSinValor = [], autosSinDolar = [];
  autos.forEach(c => {
    if (c.tipo === 'financiado' && isContract(c)) { financiados.push(c); return; }
    if (+c.valorMercado > 0) valorAutos += +c.valorMercado;
    else {
      // Lo que costó en dólares va al dólar de hoy; lo que costó en pesos, como está.
      const k = costoHoy(c);
      if (!k.hay) { sinValor++; autosSinValor.push(c); }
      else if (k.pesos == null) { sinDolar++; autosSinDolar.push(c); }
      else { valorAutos += k.pesos; porCosto++; if (k.alDolar) porCostoUSD++; if (k.confirmar) sinConfirmar++; }
    }
  });
  const deudaAlquileres = autos.filter(c => isContract(c) && c.tipo !== 'financiado').reduce((s, c) => s + (calc(c).debt || 0), 0);
  // Lo que está en dólares va al dólar de hoy; lo que Kuotta tiene en pesos, como está.
  const kuotta = kuottaVivoAhora(), fin = saldosFinanciados(financiados, kuotta.autos);
  const aPesos = x => (enPesos(x.usd) || 0) + Math.round(x.ars);
  const saldoFinUSD = fin.usd, saldoFinARS = fin.ars, saldoFin = aPesos(fin);
  const finKuotta = aPesos(fin.fuentes.vivo) + aPesos(fin.fuentes.manual);
  const caja = +settings.patrimonioCaja || 0;
  const cajaChica = totalCajaChica();
  const { custodia: garantias, huerfanos } = depositosEnCustodia();
  const patentes = autos.filter(c => c.consultaPatente && c.consultaPatente.resultado === 'debe').reduce((s, c) => s + (+c.consultaPatente.monto || 0), 0);
  const otrasDeudas = +settings.patrimonioDeudas || 0;
  const activo = valorAutos + deudaAlquileres + saldoFin + caja + cajaChica;
  const pasivo = garantias + patentes + otrasDeudas;
  const finSinCotizar = saldoFinUSD > 0 && !cotizacion();
  return { incompleto: Boolean(sinValor || sinDolar || fin.sinDato || finSinCotizar), autosSinValor, autosSinDolar, finSinCotizar, valorAutos, sinValor, porCosto, porCostoUSD, sinDolar, sinConfirmar, deudaAlquileres, saldoFinUSD, saldoFinARS, saldoFin, fin, finKuotta, kuotta, caja, cajaChica, garantias, huerfanos, patentes, otrasDeudas, activo, pasivo, total: activo - pasivo, nFinanciados: financiados.length };
}

/* Guarda la foto del mes actual (se actualiza cada vez que se abre en el mes). `kuotta`: los pesos que vienen de Kuotta (las
   fotos viejas no lo tienen: contaban esos autos como 0). `vivo` y `sinDato`: cuántos autos usaron Kuotta en vivo y cuántos no suman.
   `sinValor` va siempre, aunque sea 0: así se sabe que la foto registró si faltaban datos (las viejas no lo tienen). `sinDolar`: autos
   en dólares sin cotización. `faltan`: los id de todos los autos que no suman, para saber si de un mes a otro son los mismos.
   Una cifra a medias no se guarda: mientras se consulta Kuotta, o si hay dólares y ninguna cotización. Y si Kuotta no
   respondió, no pisa una foto de este mes que sí tenía sus datos. */
function anotarMes(p) {
  if (modoConsultaActivo() || p.kuotta.buscando || (p.saldoFinUSD && !cotizacion())) return;
  const mes = iso(today()).slice(0, 7);
  const H = (settings.patrimonioHistorial || []).filter(x => x.mes !== mes);
  const nuevo = { mes, total: Math.round(p.total), activo: Math.round(p.activo), pasivo: Math.round(p.pasivo), kuotta: p.finKuotta };
  if (p.fin.fuentes.vivo.n) nuevo.vivo = p.fin.fuentes.vivo.n;
  if (p.fin.sinDato) nuevo.sinDato = p.fin.sinDato;
  nuevo.sinValor = p.sinValor;
  if (p.sinDolar) nuevo.sinDolar = p.sinDolar;
  if (p.sinValor || p.sinDolar || p.fin.sinDato) nuevo.faltan = p.autosSinValor.concat(p.autosSinDolar, financiadosSinDato(p).map(x => x.c)).map(c => c.id).sort();
  const prev = (settings.patrimonioHistorial || []).find(x => x.mes === mes);
  if (prev && prev.vivo && !p.kuotta.autos) return;
  if (!prev || ['total', 'activo', 'sinDato', 'vivo', 'sinValor', 'sinDolar', 'faltan'].some(k => String(prev[k]) !== String(nuevo[k]))) saveSettings({ patrimonioHistorial: H.concat([nuevo]).sort((a, b) => a.mes.localeCompare(b.mes)).slice(-36) });
}
const mesLabel = k => new Date(k + '-02').toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
const financiadosSinDato = p => p.fin.filas.filter(x => !x.fuente);

/* ---------- Comparar un mes con el anterior ---------- */
const leFaltan = x => Boolean(x.sinValor || x.sinDolar || x.sinDato);
const queFalta = x => [x.sinValor || 0, x.sinDolar || 0, x.sinDato || 0, x.faltan || ''].join('|');
/* Por qué no se puede comparar la foto `x` con la anterior, o '' si se puede: solo si les falta lo mismo a las dos. Una foto vieja
   (sin `sinValor`) no dice si le faltaban datos: no se compara con una nueva. Entre dos viejas se usa lo poco que se sabe. */
export function porQueNoSeCompara(x, ant) {
  const mes = mesLabel(ant.mes);
  if (x.kuotta && ant.kuotta == null) return 'cambió lo que se cuenta';
  if (x.sinValor != null && ant.sinValor == null) return (leFaltan(x) ? 'a este mes le faltan datos y ' : '') + 'la foto de ' + mes + ' no guardó si faltaba algo';
  if (queFalta(x) === queFalta(ant)) return '';
  if (!leFaltan(ant)) return 'a este mes le faltan datos' + (ant.sinValor == null ? '' : ' y ' + mes + ' estaba completo');
  return leFaltan(x) ? 'no faltan los mismos datos que en ' + mes : 'a ' + mes + ' le faltaban datos';
}
const nAutos = n => n + (n === 1 ? ' auto' : ' autos');
const aviso = t => '<span style="color:var(--warn)">' + t + '</span>';
const enSusMonedas = x => (x.usd || x.ars ? textoMonedas(x, money, moneyUSD) : moneyUSD(0));

/* ---------- Saldo de las financiaciones: la nota y, al tocar, auto por auto ---------- */
function fechasManual(filas) {
  const F = filas.map(x => x.fecha).sort(), a = F[0], b = F[F.length - 1];
  return a === b ? 'dato del ' + fdate(a) : 'datos del ' + fdate(a) + ' al ' + fdate(b);
}
function notaSaldo(p) {
  const { ld, vivo, manual } = p.fin.fuentes, L = [];
  const fuente = (nombre, x, extra) => { if (x.n) L.push(nombre + ': ' + enSusMonedas(x) + ' (' + nAutos(x.n) + (extra ? ', ' + extra : '') + ')'); };
  if (p.saldoFinUSD) L.push(moneyUSD(p.saldoFinUSD) + (cotizacion() ? ' al ' + esc(textoCotizacion()) : ' · ' + aviso('sin cotización del dólar: no suma')));
  if (p.saldoFinUSD && p.saldoFinARS) L.push('Más ' + money(p.saldoFinARS) + ' que ya están en pesos');
  fuente('Registrado en LD', ld); fuente('Kuotta en vivo', vivo); fuente('Kuotta cargado a mano', manual, manual.n && fechasManual(manual.filas));
  if (p.fin.sinDato) L.push(aviso('Sin dato: ' + nAutos(p.fin.sinDato) + (p.fin.sinDato === 1 ? ' no suma.' : ' no suman.')));
  if (p.kuotta.buscando) L.push('Buscando en Kuotta…');
  else if (p.kuotta.aviso) L.push(esc(p.kuotta.aviso));
  return L.map(t => '<div>' + t + '</div>').join('');
}
function origen(x) {
  if (x.fuente === 'ld') return 'Registrado en LD';
  if (x.fuente === 'manual') return 'Kuotta cargado a mano · dato del ' + fdate(x.fecha);
  if (!x.fuente) return 'No suma: ' + x.motivo;
  const cuando = fechaHora(x.actualizadoEn);
  return 'Kuotta en vivo' + (x.n > 1 ? ' · ' + x.n + ' financiaciones' : '') + (cuando ? ' · actualizado ' + cuando : '');
}
const detalleSaldo = p => '<details id="pt_saldo" style="margin:0 0 6px"><summary class="small" style="cursor:pointer">De dónde sale, auto por auto</summary>' +
  '<div class="small muted" style="margin:4px 0">Lo que falta cobrar de cada financiado. Si los pagos se registran en esta app, es el saldo de LD. Si se cobran en Kuotta, es lo que informa Kuotta en vivo; si no está, lo que cargaste a mano en la ficha del auto. ' +
  'Cada auto usa una sola fuente. Los dólares se pasan a pesos al dólar de hoy; lo que está en pesos va como está.</div>' +
  p.fin.filas.map(x => '<div class="row between small" data-saldo="' + esc(x.c.id) + '" style="padding:6px 0;gap:10px;border-top:1px solid var(--border)"><div class="grow" style="min-width:0;overflow-wrap:anywhere">' + plate(x.c.patente) +
    '<div class="muted">' + esc(origen(x)) + '</div></div><span style="text-align:right">' + (x.fuente ? enSusMonedas(x) : aviso('Sin dato')) + '</span></div>').join('') + '</details>';

/* ---------- Qué falta para que el total esté completo, y dónde se carga ---------- */
const boton = (texto, accion) => '<button class="btn sec sm" onclick="' + accion + '">' + texto + '</button>';
const filaFalta = (c, nota, tab) => '<div class="row between small" style="padding:6px 0;gap:10px;border-top:1px solid var(--border)"><div class="grow" style="overflow-wrap:anywhere">' + plate(c.patente) +
  (nota ? '<div class="muted">' + esc(nota) + '</div>' : '') + '</div>' + boton('Abrir auto', "carForm('" + esc(c.id) + "')" + (tab ? ";setTabAuto('" + tab + "')" : '')) + '</div>';
const grupoFalta = (id, titulo, ayuda, accion, filas) => '<details id="' + id + '" style="padding:6px 0"><summary class="small" style="cursor:pointer">' + aviso(titulo) + '</summary>' +
  '<div class="small muted" style="margin:4px 0">' + ayuda + '</div>' + (accion ? '<div style="margin:6px 0">' + accion + '</div>' : '') + filas.join('') + '</details>';
function faltaHtml(p) {
  if (!p.incompleto) return '';
  const puedeCargar = !modoConsultaActivo(), F = financiadosSinDato(p), nF = F.length;
  let h = '';
  if (p.sinValor) h += grupoFalta('pt_falta_valor', p.sinValor === 1 ? 'Falta 1 auto sin valor ni costo' : 'Faltan ' + p.sinValor + ' autos sin valor ni costo',
    'Cargá el valor de mercado de todos juntos, o abrí cada auto y completá "Compra, valor y costos".',
    puedeCargar && puedeVer('compras') ? boton('Cargar valores de mercado', "anotarPaginaMas('valores-de-mercado');valoresMercadoView()") : '', p.autosSinValor.map(c => filaFalta(c)));
  if (nF && p.kuotta.buscando) h += '<div class="small muted" style="padding:6px 0">Buscando en Kuotta el saldo de ' + nF + (nF === 1 ? ' financiado…' : ' financiados…') + '</div>';
  else if (nF) h += grupoFalta('pt_falta_saldo', nF + (nF === 1 ? ' financiado sin saldo' : ' financiados sin saldo'),
    'Abrí cada auto: en la pestaña Contrato, "Totales de Kuotta", poné lo que falta cobrar. Si los pagos se registran en esta app, revisá los datos del contrato.', '', F.map(x => filaFalta(x.c, x.motivo, 'contrato')));
  if (p.sinDolar || p.finSinCotizar) h += '<div class="small" style="padding:6px 0">' + aviso('Falta la cotización del dólar: no se suma ' +
    [p.sinDolar ? 'el costo de ' + nAutos(p.sinDolar) : '', p.finSinCotizar ? moneyUSD(p.saldoFinUSD) + ' de financiaciones' : ''].filter(Boolean).join(' ni ')) +
    (puedeCargar && isAdmin() ? '<div style="margin-top:6px">' + boton('Ir a Ajustes', "closeModal(true);goMas('ajustes')") + '</div>' : '') + '</div>';
  return '<div class="card" id="pt_falta"><b>Qué falta para completar el total</b><div class="small muted">Lo que falta no está sumado: el patrimonio real es otro.</div>' + h + '</div>';
}

// Una foto del mes a mes, con la variación contra la anterior solo si se pueden comparar.
function mesHtml(x, ant) {
  const motivo = ant ? porQueNoSeCompara(x, ant) : '', dif = ant && !motivo ? Math.round(x.total - ant.total) : null;
  const falta = [x.sinValor ? 'Sin valor ni costo: ' + nAutos(x.sinValor) + '.' : '', x.sinDolar ? 'Sin cotización del dólar: ' + nAutos(x.sinDolar) + '.' : '',
    x.sinDato ? 'Sin el saldo de ' + nAutos(x.sinDato) + (x.sinDato === 1 ? ' financiado.' : ' financiados.') : ''].filter(Boolean);
  const notas = [falta.length ? 'Incompleto. ' + falta.join(' ') : '', motivo ? 'No comparable: ' + motivo + '.' : '',
    x.kuotta && ant && ant.kuotta == null ? 'Incluye ' + money(x.kuotta) + ' de saldos de Kuotta que antes no se contaban.' : ''].filter(Boolean).join(' ');
  const variacion = motivo ? ' <span class="muted">no comparable</span>' : dif == null ? '' : dif === 0 ? ' <span class="muted">sin cambios</span>'
    : ' <span style="color:' + (dif > 0 ? 'var(--ok)' : 'var(--bad)') + '">' + (dif > 0 ? '+' : '−') + money(Math.abs(dif)) + '</span>';
  return '<div class="row between small" data-mes="' + esc(x.mes) + '" style="padding:3px 0"><span>' + esc(mesLabel(x.mes)) + '</span><span class="right"><b>' + money(x.total) + '</b>' + variacion + '</span></div>' +
    (notas ? '<div class="small muted" style="padding-bottom:3px">' + notas + '</div>' : '');
}

// Todo menos lo que se escribe: se vuelve a dibujar cuando llega lo de Kuotta, sin borrar lo que se esté anotando.
function numerosHtml(p) {
  const fila = (t, v, nota, signo) => '<div class="row between" style="padding:4px 0;gap:10px"><span style="min-width:0">' + esc(t) + (nota ? '<div class="small muted">' + nota + '</div>' : '') + '</span><b style="white-space:nowrap">' + (Math.round(v) ? signo || '' : '') + (v == null ? 'Sin dato' : money(v)) + '</b></div>';
  let h = '<div class="card" style="text-align:center;margin-bottom:10px"><div class="small muted">Lo que vale hoy la empresa</div><div class="pt-total">' + money(p.total) + '</div>' +
    (p.incompleto ? '<div style="margin-bottom:6px">' + badge('warn', 'Incompleto') + '</div>' : '') +
    '<div class="small muted">Tenés ' + money(p.activo) + ' y debés ' + money(p.pasivo) + '</div></div>' + faltaHtml(p);
  h += '<div class="card"><b>Lo que tenés</b>' +
    fila('Autos', p.valorAutos, (p.porCosto ? p.porCosto + (p.porCosto === 1 ? ' auto sin valor de mercado: va lo que costó' : ' autos sin valor de mercado: va lo que costaron') + '. ' : '') +
      (p.porCostoUSD ? p.porCostoUSD + (p.porCostoUSD === 1 ? ' se compró en dólares y va' : ' se compraron en dólares y van') + ' al dólar de hoy (' + esc(textoCotizacion()) + '). ' : '') +
      (p.sinDolar ? aviso(p.sinDolar + (p.sinDolar === 1 ? ' auto comprado' : ' autos comprados') + ' en dólares sin cotización: no suma' + (p.sinDolar === 1 ? '' : 'n') + '. ') : '') +
      (p.sinConfirmar ? aviso('Se toma en pesos el costo de ' + p.sinConfirmar + (p.sinConfirmar === 1 ? ' auto' : ' autos') + ': ' + CONFIRMA_MONEDA + ' en la ficha. ') : '') + (p.sinValor ? '<span style="color:var(--warn)">' + p.sinValor + (p.sinValor === 1 ? ' auto sin valor ni costo: no suma.' : ' autos sin valor ni costo: no suman.') + '</span>' : '')) +
    fila('Te deben los choferes (alquileres)', p.deudaAlquileres) +
    (p.nFinanciados ? fila('Saldo de las financiaciones', p.fin.sinDato === p.nFinanciados ? null : p.saldoFin, notaSaldo(p)) + detalleSaldo(p) : '') +
    fila('Plata disponible (cuentas y efectivo)', p.caja, 'La anotás vos abajo.') +
    (p.cajaChica ? fila('En la caja chica del equipo', p.cajaChica) : '') + '</div>';
  h += '<div class="card"><b>Lo que debés</b>' +
    fila('Garantías de choferes para devolver', p.garantias, 'Es plata de ellos. Incluye a los inactivos con saldo.' + (p.huerfanos.custodia ? '<div id="pt_huerfanos">' + notaHuerfanos(p.huerfanos) + '</div>' : ''), '−') +
    (p.patentes ? fila('Patente adeudada', p.patentes, 'De la consulta de deuda de patente.', '−') : '') +
    fila('Otras deudas (créditos, prendas, proveedores)', p.otrasDeudas, 'La anotás vos abajo.', '−') + '</div>';
  // Si la foto de este mes todavía es de las viejas (en modo consulta no se vuelve a guardar), se mira lo que falta hoy. No se guarda.
  const mes = iso(today()).slice(0, 7), fotos = settings.patrimonioHistorial || [], viejas = fotos.filter(x => x.sinValor == null && x.mes !== mes);
  const H = fotos.map(x => (x.mes === mes && x.sinValor == null ? { ...x, sinValor: p.sinValor, sinDolar: p.sinDolar } : x)).reverse();
  if (H.length) h += '<div class="sec-t">Mes a mes</div><div class="card">' + H.map((x, i) => mesHtml(x, H[i + 1])).join('') +
    '<div class="small muted" style="margin-top:4px">Se guarda una foto por mes, la última vez que abriste esta pantalla en ese mes.' +
    (viejas.length > 1 ? ' Las fotos más viejas no guardaron si faltaban datos: la variación entre ellas puede no ser real.' : '') + '</div></div>';
  return h;
}
export function patrimonioView() {
  if (S.cars.some(c => !c.vendido && c.tipo === 'financiado' && !registraPagosEnApp(c))) pedirKuottaVivo();
  const p = patrimonio();
  anotarMes(p);
  let h = '<h3>Patrimonio de la empresa</h3><div id="pt_numeros">' + numerosHtml(p) + '</div>';
  h += '<div class="sec-t">Lo que anotás vos</div><div class="two"><label class="f"><span>Plata disponible</span><input id="pt_caja" inputmode="decimal" value="' + (p.caja || '') + '"></label>' +
    '<label class="f"><span>Otras deudas</span><input id="pt_deudas" inputmode="decimal" value="' + (p.otrasDeudas || '') + '"></label></div>' +
    '<div class="row"><button class="btn grow" onclick="guardarPatrimonio()">Guardar</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>' +
    '<div class="small muted" style="margin-top:8px">Para que el número sea más real, cargá el valor de mercado de cada auto (Más → Valores de mercado).</div>';
  openModal(h);
}
// Terminó la consulta a Kuotta. Si la ventana sigue abierta se actualizan los números, y recién ahí se guarda la foto del mes.
alTerminarKuottaVivo(() => {
  const el = document.getElementById('pt_numeros');
  if (!el) return;
  const p = patrimonio(), abiertos = [...el.querySelectorAll('details[open]')].map(x => x.id);
  anotarMes(p);
  el.innerHTML = numerosHtml(p);
  abiertos.forEach(id => { const x = document.getElementById(id); if (x) x.setAttribute('open', ''); });
});
export function guardarPatrimonio() {
  saveSettings({ patrimonioCaja: Math.max(0, +val('pt_caja') || 0), patrimonioDeudas: Math.max(0, +val('pt_deudas') || 0) });
  toast('Guardado'); setTimeout(patrimonioView, 50);
}
