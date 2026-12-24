import { S } from './state.js';
import { money, moneyUSD, fdate, today } from './utils.js';
import { settings } from './settings.js';
import { toast } from './modal.js';
import { gastosSinAuto, rentabilidadAuto, resumenGeneral, resumenAnual, rankingRoiAutos, autosSinRoiEnDolares, porcentajePerdidaGanancia, alertasTendencia, proyeccionRentabilidadTendencia, saludChoferes, activeCars, valorStock, repuestosBajoStock } from './calc.js';
import { saldoAutoseguro } from './autoseguro.js';
import { INCOMPLETO, sumarNetos } from '../supabase/functions/_shared/rentabilidad.js';
import { dosMonedas } from './rentabilidad-ui.js';
import { membrete, pies, proximoNumero } from './membrete.js';

export async function descargarReporteEjecutivo() {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 20;
  const linea = (label, val) => { doc.text(label, 14, y); doc.text(String(val), 110, y); y += 7; };
  const titulo = (t) => { y += 4; doc.setFontSize(13); doc.setFont(undefined, 'bold'); doc.text(t, 14, y); doc.setFont(undefined, 'normal'); doc.setFontSize(10); y += 8; };

  y = membrete(doc, { titulo: 'Reporte ejecutivo' });

  const r = resumenGeneral();
  titulo('Resumen general');
  linea('Cobrado total (alquileres)', money(r.cobrado));
  if (r.cobradoUSD) linea('Cobrado total (financiados)', moneyUSD(r.cobradoUSD));
  linea('Gastos totales', money(r.gastos));
  linea('Cobrado menos gastos (toda la flota)', money(r.neta));
  linea('Deuda de choferes', money(r.deudaTotal));
  if (r.deudaTotalUSD) linea('Deuda de financiados', moneyUSD(r.deudaTotalUSD));
  linea('Autos activos', r.autosActivos);
  linea('Choferes activos', r.choferesActivos);

  const anio = today().getFullYear();
  const act = resumenAnual(anio), ant = resumenAnual(anio - 1);
  if (act.cobrado || ant.cobrado) {
    titulo('Resumen anual');
    linea(String(anio - 1), money(ant.neta));
    linea(String(anio), money(act.neta));
  }

  const p = proyeccionRentabilidadTendencia();
  if (p.promedioMensual) {
    titulo('Proyección según tendencia');
    linea('Promedio mensual (últimos 3 meses)', money(p.promedioMensual));
    linea('A 6 meses', money(p.proyeccion6));
    linea('A 12 meses', money(p.proyeccion12));
  }

  const rent = activeCars().map(c => rentabilidadAuto(c)), completos = rent.filter(x => x.neto != null), sinAuto = gastosSinAuto();
  if (rent.length) {
    titulo('Resultado de los autos activos');
    const T = sumarNetos(rent);
    linea('Neto de ' + completos.length + (completos.length === 1 ? ' auto' : ' autos'), T.neto == null ? T.incompleto : dosMonedas(T.enUSD.neto, T.neto));
    if (T.neto != null && T.enUSD.neto == null) linea('En dólares', T.enUSD.incompleto);
    if (sinAuto.total) linea('Gastos generales (aparte, sin repartir)', money(sinAuto.total));
    if (completos.length < rent.length) linea('Financiados: ' + (rent.length - completos.length), INCOMPLETO);
    const dudas = rent.reduce((a, x) => a + x.revisar.length, 0);
    if (dudas) linea('Datos para revisar', dudas + ' (detalle en Reportes)');
  }

  const pg = porcentajePerdidaGanancia();
  if (pg) {
    titulo('Flota en ganancia vs. pérdida');
    linea('En ganancia', pg.ganancia + ' de ' + pg.total + ' (' + pg.pctGanancia + '%)');
    if (pg.perdida) linea('En pérdida', pg.perdida + ' de ' + pg.total);
  }

  const totalesAuto = activeCars().map(c => ({ c, total: rentabilidadAuto(c).ingresos })).filter(x => x.total > 0).sort((a, b) => b.total - a.total).slice(0, 10);
  if (totalesAuto.length) {
    titulo('Total histórico de alquileres y anticipos por auto (pesos)');
    totalesAuto.forEach(x => linea(x.c.patente || 'Auto', money(x.total)));
  }

  const roi = rankingRoiAutos().slice(0, 5);
  if (roi.length) {
    titulo('Top 5 autos por retorno de inversión (en dólares)');
    roi.forEach(x => linea(x.c.patente || 'Auto', x.roi + '%' + (x.roiPesos != null ? ' (' + x.roiPesos + '% en pesos)' : '')));
  }
  const sinRoi = autosSinRoiEnDolares();
  if (sinRoi.length) {
    if (!roi.length) titulo('Retorno de inversión');
    linea('Sin retorno en dólares', sinRoi.length + (sinRoi.length === 1 ? ' auto' : ' autos') + ' con movimientos sin cotización');
  }

  const alertas = alertasTendencia();
  if (alertas.length) {
    titulo('Alertas de tendencia');
    alertas.forEach(a => { doc.text('• ' + a.t, 14, y, { maxWidth: 180 }); y += 8; });
  }

  const deudores = saludChoferes().filter(x => x.deuda > 0).sort((a, b) => b.deuda - a.deuda).slice(0, 5);
  if (deudores.length) {
    titulo('Top 5 choferes con deuda');
    deudores.forEach(x => linea(x.nombre, x.textoDeuda));
  }

  titulo('Fondo de autoseguro');
  linea('Saldo actual', money(saldoAutoseguro()));

  const bajos = repuestosBajoStock();
  if (valorStock() || bajos.length) {
    titulo('Stock de repuestos');
    linea('Valor del stock', money(valorStock()));
    linea('Ítems bajo el mínimo', bajos.length);
  }

  pies(doc, '');
  doc.save('reporte-ejecutivo-' + today().toISOString().slice(0, 10) + '.pdf');
  toast('Reporte descargado');
}
