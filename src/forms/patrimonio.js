// Patrimonio de la empresa: lo que vale todo lo que tenés menos lo que debés, mes a mes.
// Autos a valor de mercado (o a lo que costaron si falta el valor), lo que te deben los
// choferes y las financiaciones (las que se cobran en Kuotta, con el saldo de Kuotta: src/saldo-financiados.js),
// la plata disponible que anotes y la caja chica,
// menos las garantías que tenés que devolver, la patente adeudada y otras deudas que anotes.
import { S } from '../state.js';
import { esc, val, iso, today, money, moneyUSD, fdate } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { isContract, calc, plate, registraPagosEnApp, totalDepositosFlota } from '../calc.js';
import { settings, saveSettings } from '../settings.js';
import { cotizacion, enPesos, textoCotizacion } from '../dolar.js';
import { CONFIRMA_MONEDA, costoHoy } from '../moneda-ui.js';
import { totalCajaChica } from './caja-chica.js';
import { modoConsultaActivo } from '../consulta.js';
import { alTerminarKuottaVivo, fechaHora, kuottaVivoAhora, pedirKuottaVivo } from '../kuotta-vivo.js';
import { saldosFinanciados } from '../saldo-financiados.js';
import { textoMonedas } from '../../supabase/functions/_shared/dolar.js';

export function patrimonio() {
  const autos = S.cars.filter(c => !c.vendido);
  let valorAutos = 0, sinValor = 0, porCosto = 0, porCostoUSD = 0, sinDolar = 0, sinConfirmar = 0;
  const financiados = [];
  autos.forEach(c => {
    if (c.tipo === 'financiado' && isContract(c)) { financiados.push(c); return; }
    if (+c.valorMercado > 0) valorAutos += +c.valorMercado;
    else {
      // Lo que costó en dólares va al dólar de hoy; lo que costó en pesos, como está.
      const k = costoHoy(c);
      if (!k.hay) sinValor++;
      else if (k.pesos == null) sinDolar++;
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
  const garantias = totalDepositosFlota();
  const patentes = autos.filter(c => c.consultaPatente && c.consultaPatente.resultado === 'debe').reduce((s, c) => s + (+c.consultaPatente.monto || 0), 0);
  const otrasDeudas = +settings.patrimonioDeudas || 0;
  const activo = valorAutos + deudaAlquileres + saldoFin + caja + cajaChica;
  const pasivo = garantias + patentes + otrasDeudas;
  return { valorAutos, sinValor, porCosto, porCostoUSD, sinDolar, sinConfirmar, deudaAlquileres, saldoFinUSD, saldoFinARS, saldoFin, fin, finKuotta, kuotta, caja, cajaChica, garantias, patentes, otrasDeudas, activo, pasivo, total: activo - pasivo, nFinanciados: financiados.length };
}

/* Guarda la foto del mes actual (se actualiza cada vez que se abre en el mes). `kuotta`: los pesos que vienen de Kuotta (las
   fotos viejas no lo tienen: contaban esos autos como 0). `vivo` y `sinDato`: cuántos autos usaron Kuotta en vivo y cuántos no suman.
   Una cifra a medias no se guarda: mientras se consulta Kuotta, o si hay dólares y ninguna cotización. Y si Kuotta no
   respondió, no pisa una foto de este mes que sí tenía sus datos. */
function anotarMes(p) {
  if (modoConsultaActivo() || p.kuotta.buscando || (p.saldoFinUSD && !cotizacion())) return;
  const mes = iso(today()).slice(0, 7);
  const H = (settings.patrimonioHistorial || []).filter(x => x.mes !== mes);
  const nuevo = { mes, total: Math.round(p.total), activo: Math.round(p.activo), pasivo: Math.round(p.pasivo), kuotta: p.finKuotta };
  if (p.fin.fuentes.vivo.n) nuevo.vivo = p.fin.fuentes.vivo.n;
  if (p.fin.sinDato) nuevo.sinDato = p.fin.sinDato;
  const prev = (settings.patrimonioHistorial || []).find(x => x.mes === mes);
  if (prev && prev.vivo && !p.kuotta.autos) return;
  if (!prev || ['total', 'activo', 'sinDato', 'vivo'].some(k => prev[k] !== nuevo[k])) saveSettings({ patrimonioHistorial: H.concat([nuevo]).sort((a, b) => a.mes.localeCompare(b.mes)).slice(-36) });
}
const mesLabel = k => new Date(k + '-02').toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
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

// Todo menos lo que se escribe: se vuelve a dibujar cuando llega lo de Kuotta, sin borrar lo que se esté anotando.
function numerosHtml(p) {
  const fila = (t, v, nota, signo) => '<div class="row between" style="padding:4px 0;gap:10px"><span style="min-width:0">' + esc(t) + (nota ? '<div class="small muted">' + nota + '</div>' : '') + '</span><b style="white-space:nowrap">' + (signo || '') + (v == null ? 'Sin dato' : money(v)) + '</b></div>';
  let h = '<div class="card" style="text-align:center;margin-bottom:10px"><div class="small muted">Lo que vale hoy la empresa</div><div style="font-size:30px;font-weight:600">' + money(p.total) + '</div>' +
    '<div class="small muted">Tenés ' + money(p.activo) + ' y debés ' + money(p.pasivo) + '</div></div>';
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
    fila('Garantías de choferes para devolver', p.garantias, 'Es plata de ellos. Incluye a los inactivos con saldo.', '−') +
    (p.patentes ? fila('Patente adeudada', p.patentes, 'De la consulta de deuda de patente.', '−') : '') +
    fila('Otras deudas (créditos, prendas, proveedores)', p.otrasDeudas, 'La anotás vos abajo.', '−') + '</div>';
  const H = (settings.patrimonioHistorial || []).slice().reverse();
  if (H.length) h += '<div class="sec-t">Mes a mes</div><div class="card">' + H.map((x, i) => {
    const ant = H[i + 1]; const dif = ant ? x.total - ant.total : null;
    const notas = [x.kuotta && ant && ant.kuotta == null ? 'Incluye ' + money(x.kuotta) + ' de saldos de Kuotta que antes no se contaban.' : '',
      x.sinDato ? 'Sin el saldo de ' + nAutos(x.sinDato) + (x.sinDato === 1 ? ' financiado.' : ' financiados.') : ''].filter(Boolean).join(' ');
    return '<div class="row between small" style="padding:3px 0"><span>' + esc(mesLabel(x.mes)) + '</span><span><b>' + money(x.total) + '</b>' + (dif != null ? ' <span style="color:' + (dif >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + (dif >= 0 ? '+' : '−') + money(Math.abs(dif)) + '</span>' : '') + '</span></div>' +
      (notas ? '<div class="small muted" style="padding-bottom:3px">' + notas + '</div>' : '');
  }).join('') + '<div class="small muted" style="margin-top:4px">Se guarda una foto por mes, la última vez que abriste esta pantalla en ese mes.</div></div>';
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
  const p = patrimonio(), abierto = Boolean(el.querySelector('#pt_saldo[open]'));
  anotarMes(p);
  el.innerHTML = numerosHtml(p);
  const detalle = el.querySelector('#pt_saldo');
  if (abierto && detalle) detalle.setAttribute('open', '');
});
export function guardarPatrimonio() {
  saveSettings({ patrimonioCaja: Math.max(0, +val('pt_caja') || 0), patrimonioDeudas: Math.max(0, +val('pt_deudas') || 0) });
  toast('Guardado'); setTimeout(patrimonioView, 50);
}
