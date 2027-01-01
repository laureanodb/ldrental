// "Revisar datos": busca inconsistencias en lo ya cargado. Solo lectura: no guarda, no corrige y no borra.
// Sin DOM ni base de datos. Devuelve [{ tipo, gravedad, entidad, id, titulo, detalle, carId?, driverId?, corrige? }]:
//   gravedad: 'alta' | 'media' | 'baja'     corrige: 'tramos' | 'depositos' (pantalla donde se arregla)
//   carId / driverId: la ficha que conviene abrir (solo si existe).
//   plata: true en las fechas del contrato, los tramos y la compra (cambian la deuda o la rentabilidad).
// Con `completo` también trae, para confirmar, lo que "Revisar tramos" lista aunque suela estar bien: el cambio de
// chofer en el mismo día, los traspasos y los tramos viejos cerrados (lo usa "Para corregir").
//
// Los chequeos que ya existían se reutilizan: revisarAuto (tramos, cobros e imputación), revisarDepositos y
// saludDeDatos. Los dos últimos leen las colecciones de S, así que hay que pasar las mismas listas de S.
import { VENC } from './constants.js';
import { days, parse, iso, today, fdate, money } from './utils.js';
import { fechaDudosa, finFinanciado, saludDeDatos } from './calc.js';
import { asignacionesDeAuto } from './asignaciones.js';
import { revisarAuto } from './revisar-tramos.js';
import { periodosPorChofer, avisosHistorial } from './historial-chofer.js';
import { revisarDepositos, asignacionDeDeposito, numerosDeposito, textoEstadoDeposito } from './depositos-contrato.js';
import { tramosCerrados, planImputacion, cargoDelTramo } from './imputacion-cierre.js';
import { desdeReal, tramoContiene } from './tramos.js';
import { esperadoAlquiler } from '../supabase/functions/_shared/tarifas.js';
import { analizarGastos, esCategoriaFija, mesesDelGasto, sumarMes, textoMeses } from '../supabase/functions/_shared/gastos-vigentes.js';

export const TIPOS_REVISION = [
  ['tramos', 'Tramos del historial'],
  ['depositos', 'Depósitos'],
  ['fechas', 'Fechas imposibles o dudosas'],
  ['pagos', 'Cobros sin chofer o sin tramo'],
  ['cierre', 'Pagos que no bajaron una deuda pasada a otras deudas'],
  ['contratos', 'Autos y contratos que no cierran'],
  ['gastos', 'Seguro y patente: meses sin cargar'],
];
const ORDEN = { alta: 0, media: 1, baja: 2 };
const DIAS_MUY_ANTES = 30;
const FIN = '9999-12-31';

/* ---------- Fechas ---------- */
const conFormato = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f));
// Con formato AAAA-MM-DD y que exista en el calendario (31/02 no existe).
export function fechaValida(f) {
  if (!conFormato(f)) return false;
  const [y, m, d] = String(f).split('-').map(Number), x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
}
// La misma fecha con el día y el mes al revés, o '' si no se puede dar vuelta (o queda igual).
export function fechaInvertida(f) {
  if (!fechaValida(f)) return '';
  const [y, m, d] = f.split('-'), x = [y, d, m].join('-');
  return x !== f && fechaValida(x) ? x : '';
}
const ver = f => (conFormato(f) ? fdate(f) : '"' + f + '"');
const rango = t => (t.desde ? ver(t.desde) : '¿?') + ' – ' + (t.hasta ? ver(t.hasta) : 'actual');
const contiene = (t, f) => Boolean(t.desde) && t.desde <= f && (!t.hasta || f <= t.hasta);
// Se pisan más de un día: el auto se entrega el mismo día que se devuelve, y eso está bien.
const sePisan = (a, b) => Boolean(a.desde && b.desde) && a.desde < (b.hasta || FIN) && b.desde < (a.hasta || FIN);

export function revisarDatos({ cars = [], drivers = [], payments = [], depositos = [], multas = [], gastos = null, mantenimientos = [], hoy = iso(today()), completo = false } = {}) {
  const out = [];
  const autos = new Map(cars.map(c => [c.id, c])), choferes = new Map(drivers.map(d => [d.id, d]));
  const patente = id => (autos.get(id) || {}).patente || 'Auto';
  const nombre = id => (choferes.get(id) || {}).nombre || 'chofer sin nombre';
  const poner = (tipo, gravedad, entidad, o, titulo, detalle, extra) => {
    const x = Object.assign({ tipo, gravedad, entidad, id: o.id, titulo, detalle }, extra);
    if (!autos.has(x.carId)) delete x.carId;
    if (!choferes.has(x.driverId)) delete x.driverId;
    out.push(x);
  };
  const tramosDe = new Map(cars.map(c => [c.id, asignacionesDeAuto(c)]));
  const futura = f => fechaValida(f) && f > hoy;

  // Avisa por cada fecha que no existe, no tiene el formato o es dudosa. La misma fecha en varios campos es un
  // solo aviso. `campos`: [[nombre, fecha, ¿mirar si es dudosa?, ¿cambia las cuentas?]].
  const mirarFechas = (entidad, o, titulo, campos, extra) => {
    const por = new Map();
    campos.filter(x => x[1]).forEach(([campo, f, dudas, plata]) => {
      const e = por.get(f) || { campos: [], dudas: false, plata: false };
      if (!e.campos.includes(campo)) e.campos.push(campo);
      e.dudas = e.dudas || Boolean(dudas);
      e.plata = e.plata || Boolean(plata);
      por.set(f, e);
    });
    por.forEach((e, f) => {
      const donde = e.campos.join(', ') + ': ' + ver(f), mas = e.plata ? Object.assign({ plata: true }, extra) : extra;
      if (!fechaValida(f)) poner('fechas', 'alta', entidad, o, titulo, donde + (conFormato(f) ? ' no existe en el calendario' : ' no tiene el formato correcto: volvé a cargarla'), mas);
      else if (e.dudas && fechaDudosa(f)) poner('fechas', 'baja', entidad, o, titulo, donde + ' es una fecha dudosa (hace más de 3 años o dentro de más de 15): revisá el año', mas);
    });
  };

  /* ---------- Autos: tramos y fechas ---------- */
  const cobrosDeTramos = new Map(); // cobros que ya detecta "Revisar tramos"
  cars.forEach(c => {
    const pat = c.patente || 'Auto', L = tramosDe.get(c.id), H = (c.historialChoferes || []).filter(h => h && h.choferId);
    const enAuto = { carId: c.id }, enTramos = { carId: c.id, corrige: 'tramos' }, enFechas = { carId: c.id, plata: true };
    const r = revisarAuto(c, { payments, drivers, hoy });

    r.tramos.forEach(t => {
      const real = L.find(a => a.id === t.ref) || t;
      const choca = t.superponeCon.filter(b => sePisan(real, b));
      const motivos = t.motivos.filter(m => choca.length || !m.startsWith('se superpone'));
      const soloViejo = motivos.every(m => m === 'sin id' || m === 'viene del historial viejo');
      if (!motivos.length || (soloViejo && t.hasta)) {
        if (completo) poner('tramos', 'baja', 'car', c, pat + ' · ' + t.nombre, 'Tramo ' + rango(t) + ': ' + t.motivos.join(', ') +
          (t.superponeCon.length ? ' (' + t.superponeCon.map(b => b.nombre + ' ' + rango(b)).join('; ') + '). Si el auto cambió de manos ese mismo día, está bien' : ''), enTramos);
        return;
      }
      poner('tramos', soloViejo ? 'baja' : 'alta', 'car', c, pat + ' · ' + t.nombre,
        'Tramo ' + rango(t) + ': ' + motivos.join(', ') + (choca.length ? ' (' + choca.map(b => b.nombre + ' ' + rango(b)).join('; ') + ')' : ''), enTramos);
    });
    if (r.inicioDistinto) {
      const x = r.inicioDistinto, h = H.find(z => !z.hasta && z.choferId === c.choferId);
      // En un traspaso el tramo empieza después que el contrato, y está bien.
      const traspaso = x.guardado > x.contrato && desdeReal(c, h) === x.guardado;
      if (!traspaso) poner('tramos', 'media', 'car', c, pat + ' · ' + x.nombre, 'El tramo actual está guardado desde el ' + ver(x.guardado) + ' y el contrato empieza el ' + ver(x.contrato), enTramos);
      else if (completo) poner('tramos', 'baja', 'car', c, pat + ' · ' + x.nombre, 'El tramo actual empieza el ' + ver(x.guardado) + ' y el contrato el ' + ver(x.contrato) + '. Si fue un traspaso, está bien', enTramos);
    }
    r.iniciosCerrados.forEach(x => poner('tramos', 'media', 'car', c, pat + ' · ' + x.nombre,
      'El tramo cerrado está guardado ' + ver(x.guardado) + ' – ' + ver(x.hasta) + ' y su contrato empezó el ' + ver(x.contrato), enTramos));
    r.cobros.forEach(x => cobrosDeTramos.set(x.pago.id, x));

    // Dos tramos del mismo chofer que se pisan (el chequeo de tramos solo compara choferes distintos).
    L.forEach((a, i) => L.slice(i + 1).forEach(b => {
      if (a.choferId === b.choferId && sePisan(a, b)) poner('tramos', 'media', 'car', c, pat + ' · ' + nombre(a.choferId), 'Tiene dos tramos que se pisan: ' + rango(a) + ' y ' + rango(b), enAuto);
    }));
    H.forEach(h => {
      const t = pat + ' · ' + nombre(h.choferId), fin = fechaValida(h.hasta) ? h.hasta : '';
      if (!choferes.has(h.choferId)) poner('tramos', 'media', 'car', c, pat, 'El tramo ' + rango(h) + ' es de un chofer que ya no existe', enAuto);
      if (!h.desde) poner('fechas', 'media', 'car', c, t, 'Un tramo no tiene fecha de inicio' + (h.hasta ? ' (termina el ' + ver(h.hasta) + ')' : ''), enFechas);
      if (fin && fechaValida(h.desde) && fin < h.desde) poner('fechas', 'alta', 'car', c, t, 'El tramo termina antes de empezar: ' + rango(h), enFechas);
      else if (fin && fechaValida(h.inicioContrato) && fin < h.inicioContrato) poner('fechas', 'media', 'car', c, t, 'El tramo termina el ' + ver(fin) + ', antes del inicio de su contrato (' + ver(h.inicioContrato) + ')', enFechas);
    });

    // Un financiado puede haber empezado hace más de 3 años y seguir en curso.
    const finPlan = fechaValida(c.inicio) ? finFinanciado(c) : null;
    const enCurso = Boolean(finPlan && iso(finPlan) >= hoy);
    const delContrato = [['Inicio del contrato', c.inicio, !enCurso], ['Pagos en la app desde', c.registrarPagosDesde, !enCurso]]
      .concat((c.tarifas || []).filter(Boolean).map(t => ['Tarifa desde', t.desde, false]))
      .concat(H.flatMap(h => {
        const de = ' (' + nombre(h.choferId) + ')';
        return [['Inicio del tramo' + de, h.desde, !(enCurso && !h.hasta)], ['Fin del tramo' + de, h.hasta, true], ['Inicio de contrato del tramo' + de, h.inicioContrato, false]];
      }));
    mirarFechas('car', c, pat, delContrato.map(x => x.concat(true))
      .concat(VENC.map(([k, l]) => [l, c[k], !c.vendido]))
      .concat([['Fecha de compra', c.fechaCompra, false, true], ['Disponible desde', c.disponibleDesde, false]]), enAuto);
    // Dos fechas del contrato que son la misma con el día y el mes cambiados.
    const fechas = [...new Map(delContrato.filter(x => fechaValida(x[1])).map(x => [x[1], x[0]]))];
    fechas.forEach(([f, campo], i) => fechas.slice(i + 1).forEach(([g, otro]) => {
      if (fechaInvertida(f) === g) poner('fechas', 'media', 'car', c, pat, 'Posible día y mes al revés: ' + campo + ' ' + ver(f) + ' y ' + otro + ' ' + ver(g), enFechas);
    }));

    /* ---------- Pagos que no bajaron el saldo pasado a otras deudas ---------- */
    const yaAvisados = new Set();
    r.sinImputar.forEach(x => {
      yaAvisados.add(x.pago.id);
      poner('cierre', x.duda ? 'media' : 'alta', 'payment', x.pago, pat + ' · ' + x.nombre, textoSinImputar(x.pago, x.plan) +
        (x.duda ? '. Se cargó el mismo día del cierre: puede que ya estuviera descontado' : ''), { carId: c.id, driverId: x.pago.choferId, corrige: 'tramos' });
    });
    tramosCerrados(c).forEach(t => {
      const x = pagoFueraDelSaldo(c, t, { driver: choferes.get(t.choferId), payments, hoy });
      if (!x || yaAvisados.has(x.pago.id)) return;
      poner('cierre', 'media', 'payment', x.pago, pat + ' · ' + nombre(t.choferId), textoSinImputar(x.pago, x.plan) +
        '. Por las cuentas del cierre, parece que un pago de este monto no estaba descontado: confirmalo antes de corregir', { carId: c.id, driverId: t.choferId });
    });
  });

  /* ---------- Cobros ---------- */
  payments.forEach(p => {
    const c = autos.get(p.carId), f = String(p.fecha || ''), valida = fechaValida(f), alquiler = p.tipo === 'alquiler';
    const titulo = (c ? patente(p.carId) : 'Cobro') + (choferes.has(p.choferId) ? ' · ' + nombre(p.choferId) : '');
    const monto = (p.tipo === 'cuota' ? 'US' : '') + money(p.monto);
    const fichas = { carId: p.carId, driverId: p.choferId };
    const avisar = (tipo, gravedad, texto, extra) => poner(tipo, gravedad, 'payment', p, titulo, 'Cobro ' + (f ? 'del ' + ver(f) : 'sin fecha') + ' por ' + monto + ': ' + texto, Object.assign({}, fichas, extra));

    if (!f) avisar('fechas', 'alta', 'falta la fecha');
    else if (futura(f)) avisar('fechas', 'media', 'la fecha es posterior a hoy');
    else mirarFechas('payment', p, titulo, [['Cobro de ' + monto, f, false]], fichas);

    if (p.carId && !c) { avisar('pagos', 'alta', 'es de un auto que ya no existe'); return; }
    if (alquiler && !p.carId) { avisar('pagos', 'media', 'es de alquiler y no tiene auto'); return; }
    if (alquiler && !p.choferId) { avisar('pagos', 'media', 'es de alquiler y no tiene chofer'); return; }
    if (p.choferId && !choferes.has(p.choferId)) { avisar('pagos', 'alta', 'es de un chofer que ya no existe'); return; }
    if (!c) return;
    const L = tramosDe.get(c.id), atado = p.asignacionId ? L.find(a => a.id === p.asignacionId) : null;
    if (p.asignacionId && !atado) {
      const otro = cars.find(x => tramosDe.get(x.id).some(a => a.id === p.asignacionId));
      avisar('pagos', 'alta', otro ? 'está atado a un tramo de otro auto (' + (otro.patente || 'Auto') + ')' : 'está atado a un tramo que ya no existe'); return;
    }
    if (!valida) return; // con la fecha mal no se puede saber en qué tramo cae
    const x = cobrosDeTramos.get(p.id);
    if (x) { avisar('pagos', 'alta', x.motivo, { corrige: 'tramos' }); return; }
    if (!alquiler || futura(f)) return;
    const propios = L.filter(a => a.choferId === p.choferId && a.desde);
    if (!atado && propios.some(a => contiene(a, f))) return;
    const inicio = atado ? atado.desde : propios.map(a => a.desde).sort()[0];
    const antes = fechaValida(inicio) && f < inicio ? days(parse(f), parse(inicio)) : 0;
    if (atado && antes <= DIAS_MUY_ANTES) return;
    const alReves = fechaInvertida(f);
    const pista = (alReves && alReves <= hoy && propios.some(a => contiene(a, alReves)) ? '. Con el día y el mes al revés (' + ver(alReves) + ') caería en su tramo' : '') +
      (fechaDudosa(f) ? '. Es una fecha dudosa: revisá el año' : '');
    if (antes > DIAS_MUY_ANTES) avisar('fechas', 'media', 'es ' + antes + ' días anterior al inicio de su tramo (' + ver(inicio) + ')' + pista);
    else if (antes) avisar('pagos', 'baja', 'es ' + antes + (antes === 1 ? ' día' : ' días') + ' anterior al inicio de su tramo (' + ver(inicio) + ')' + pista);
    else avisar('pagos', 'media', (propios.length ? 'no cae en ningún tramo de su chofer en este auto (' + propios.map(rango).join('; ') + ')' : 'su chofer no tiene ningún tramo en este auto') + pista);
  });

  /* ---------- Depósitos ---------- */
  // Lo pagado de cada tramo, con la misma regla que estadoDepositoTramo (asignacionDeDeposito). Se arma en una
  // sola pasada: pedir el estado tramo por tramo recorre todos los depósitos cada vez y con la flota entera tarda segundos.
  const porTramo = new Map();
  depositos.forEach(m => {
    const a = asignacionDeDeposito(m); if (!a) return;
    const k = a.carId + '|' + a.id, x = porTramo.get(k) || { a, movimientos: [] };
    x.movimientos.push(m); porTramo.set(k, x);
  });
  porTramo.forEach(({ a, movimientos }) => {
    const c = autos.get(a.carId), e = numerosDeposito(a.depositoAcordado, movimientos, a.estado === 'cerrada'), { acordado, pagado } = e;
    if (!c || c.vendido || (pagado >= 0 && pagado <= acordado)) return;
    const nota = pagado < 0 ? (e.cerrado ? '' : ' (salió más de lo que se cobró)') : acordado ? '' : ' (hay pagos y no hay monto acordado)';
    poner('depositos', 'media', 'car', c, (c.patente || 'Auto') + ' · ' + nombre(a.choferId), 'Contrato ' + rango(a) + ': ' + textoEstadoDeposito(e) + nota, { carId: c.id, driverId: a.choferId });
  });
  // cars: [] para que no calcule también el estado de cada tramo (ya está arriba).
  revisarDepositos({ cars: [], depositos, drivers }).movimientos.forEach(x => {
    const m = x.movimiento;
    poner('depositos', x.tramoPropuesto ? 'baja' : 'media', 'deposito', m, x.nombre, 'Movimiento ' + (m.fecha ? 'del ' + ver(m.fecha) : 'sin fecha') + ' por ' + money(m.monto) + (x.asignado ? ': ' : ', sin asignar a un contrato: ') + x.motivo, { carId: m.carId, driverId: m.driverId, corrige: 'depositos' });
  });
  depositos.forEach(m => {
    const t = choferes.has(m.driverId) ? nombre(m.driverId) : 'Depósito', fichas = { carId: m.carId, driverId: m.driverId }, mov = 'Movimiento de depósito de ' + money(m.monto);
    if (!choferes.has(m.driverId)) poner('depositos', 'media', 'deposito', m, t, mov + (m.driverId ? ' de un chofer que ya no existe' : ' sin chofer'), fichas);
    if (futura(m.fecha)) poner('fechas', 'media', 'deposito', m, t, mov + ' con fecha posterior a hoy: ' + ver(m.fecha), fichas);
    else mirarFechas('deposito', m, t, [[mov, m.fecha, true]], fichas);
  });

  /* ---------- Multas ---------- */
  multas.forEach(m => {
    const t = (autos.has(m.carId) ? patente(m.carId) : 'Multa') + (choferes.has(m.choferId) ? ' · ' + nombre(m.choferId) : '');
    const fichas = { carId: m.carId, driverId: m.choferId }, multa = 'Multa ' + (m.fecha ? 'del ' + ver(m.fecha) : 'sin fecha');
    if (m.carId && !autos.has(m.carId)) poner('contratos', 'media', 'multa', m, t, multa + ' de un auto que ya no existe', fichas);
    if (m.choferId && !choferes.has(m.choferId)) poner('contratos', 'media', 'multa', m, t, multa + ' asignada a un chofer que ya no existe', fichas);
    if (futura(m.fecha)) poner('fechas', 'media', 'multa', m, t, multa + ': la fecha es posterior a hoy', fichas);
    mirarFechas('multa', m, t, [['Fecha de la multa', m.fecha, !futura(m.fecha)], ['Límite de pago de la multa', m.fechaLimitePago, false], ['Pago de la multa', m.fechaPago, false]], fichas);
    if (fechaValida(m.fecha) && fechaValida(m.fechaLimitePago) && m.fechaLimitePago < m.fecha) poner('fechas', 'media', 'multa', m, t, multa + ': el límite de pago (' + ver(m.fechaLimitePago) + ') es anterior a la infracción', fichas);
  });

  /* ---------- Choferes ---------- */
  drivers.forEach(d => mirarFechas('driver', d, d.nombre || 'Chofer', [
    ['Vencimiento de la licencia', d.licVenc, !d.inactivo], ['Vencimiento de antecedentes', d.antecedentesVenc, !d.inactivo],
    ['Fecha de nacimiento', d.fechaNacimiento, false], ['Fecha de ingreso', d.fechaIngreso, false],
  ].concat((d.adelantos || []).flatMap(x => [['Adelanto', x.fecha, false], ['Vencimiento de un adelanto', x.vence, false]]))
    .concat((d.cargosOtros || []).flatMap(x => [['Otra deuda', x.fecha, false], ['Vencimiento de otra deuda', x.vence, false]])), { driverId: d.id }));

  // Los avisos de la ficha del chofer, sin los que ya salen arriba (dos tramos en el mismo auto) o abajo (dos alquileres en curso).
  const periodos = periodosPorChofer(cars, c => tramosDe.get(c.id));
  drivers.forEach(d => avisosHistorial(d, periodos.get(d.id)).forEach(x => {
    if (x.tipo === 'autos' && !x.dosActuales) poner('tramos', 'media', 'driver', d, d.nombre || 'Chofer', x.texto, { driverId: d.id });
    if (x.tipo === 'ingreso') poner('fechas', 'baja', 'driver', d, d.nombre || 'Chofer', x.texto, { driverId: d.id });
  }));

  /* ---------- Autos y contratos ---------- */
  // Estado, chofer, monto e inicio que no cierran, y depósitos repetidos: los mismos de "Salud de los datos".
  saludDeDatos().forEach(x => {
    const [titulo, ...resto] = String(x.texto).split(': '), detalle = resto.join(': ');
    if (x.tipo === 'car' && x.grupo === 'estado') poner('contratos', 'alta', 'car', x, titulo, detalle, { carId: x.id });
    if (x.tipo === 'driver') poner('depositos', 'baja', 'driver', x, titulo, detalle, { driverId: x.id });
  });
  const alquilados = new Map();
  cars.filter(c => c.choferId && !c.vendido).forEach(c => {
    if (!choferes.has(c.choferId)) poner('contratos', 'alta', 'car', c, c.patente || 'Auto', 'Tiene asignado un chofer que ya no existe', { carId: c.id });
    else if (c.tipo === 'alquiler' && !c.esReemplazoTemporalDe) alquilados.set(c.choferId, (alquilados.get(c.choferId) || []).concat([c.patente || 'Auto']));
  });
  alquilados.forEach((L, id) => { if (L.length > 1) poner('contratos', 'media', 'driver', { id }, nombre(id), 'Figura con ' + L.length + ' autos alquilados a la vez: ' + L.join(', '), { driverId: id }); });

  /* ---------- Seguro y patente: meses sin estimado ni recibo ---------- */
  if (gastos) {
    const desdeCuando = primerosMovimientos([payments, gastos, mantenimientos, depositos, multas], hoy);
    const cargados = new Map(), repetidos = new Map(), sumarA = (m, k, x) => m.set(k, (m.get(k) || []).concat(x));
    gastos.filter(g => g.carId && esCategoriaFija(g.categoria) && +g.costo > 0).forEach(g => sumarA(cargados, g.carId + '|' + g.categoria, mesesDelGasto(g)));
    analizarGastos(gastos).reemplazos.forEach((r, g) => { if (r.duplicado) sumarA(repetidos, g.carId, [g.categoria + ' de ' + textoMeses(mesesDelGasto(g))]); });
    cars.filter(c => !c.vendido && c.tipo !== 'baja').forEach(c => {
      const enAuto = { carId: c.id }, pat = c.patente || 'Auto';
      const compra = fechaPosible(c.fechaCompra, hoy) ? c.fechaCompra : '';
      const inicio = compra || [desdeCuando.get(c.id), c.inicio].concat(tramosDe.get(c.id).map(t => t.desde)).filter(f => fechaPosible(f, hoy)).sort()[0];
      if (inicio) [['seguro', 'Seguro', c.seguroMensual], ['patente', 'Patente', c.patenteMensual]].forEach(([cat, nombreCat, mensual]) => {
        if (cat === 'seguro' && c.seguroPaga === 'chofer') return;
        const tiene = new Set(cargados.get(c.id + '|' + cat) || []), faltan = [];
        // Hasta el mes pasado: el que está en curso todavía se puede cargar.
        for (let m = inicio.slice(0, 7); m < hoy.slice(0, 7); m = sumarMes(m, 1)) if (!tiene.has(m)) faltan.push(m);
        if (!faltan.length) return;
        poner('gastos', +mensual || tiene.size ? 'media' : 'baja', 'car', c, pat, nombreCat + ': ' + (faltan.length === 1 ? 'falta ' : 'faltan ' + faltan.length + ' meses: ') + enTandas(faltan).map(textoMeses).join(', ') +
          ' (se mira desde ' + (compra ? 'la compra' : 'el primer movimiento') + ', ' + ver(inicio) + ')' + (tiene.size || +mensual ? '' : '. Nunca se cargó ninguno: si no lo pagás vos, no hace falta'), enAuto);
      });
      if (repetidos.has(c.id)) poner('gastos', 'baja', 'car', c, pat, 'Tiene más de un estimado automático del mismo mes: ' + repetidos.get(c.id).join(', ') + '. Suma uno solo', enAuto);
    });
  }

  return out.sort((a, b) => ORDEN[a.gravedad] - ORDEN[b.gravedad] || a.titulo.localeCompare(b.titulo) || a.detalle.localeCompare(b.detalle));
}

const fechaPosible = (f, hoy) => fechaValida(f) && f >= '2000-01-01' && f <= hoy;
// La fecha del primer movimiento de cada auto.
function primerosMovimientos(listas, hoy) {
  const m = new Map();
  listas.forEach(L => L.forEach(x => { if (x.carId && fechaPosible(x.fecha, hoy) && !(m.get(x.carId) <= x.fecha)) m.set(x.carId, x.fecha); }));
  return m;
}
// Junta los meses seguidos: [03, 04, 07] → [[03, 04], [07]].
function enTandas(meses) {
  const out = [];
  meses.forEach(m => { const u = out[out.length - 1]; if (u && sumarMes(u[u.length - 1], 1) === m) u.push(m); else out.push([m]); });
  return out;
}

const textoSinImputar =(p, plan) => 'Pago del ' + ver(p.fecha) + ' por ' + money(p.monto) + ': no bajó el saldo de alquiler pasado a otras deudas (' + money(plan.pendiente) + '); debería quedar en ' + money(plan.pendiente - plan.aplica);

/* Cierres viejos con un pago cargado a mano: no quedó anotado qué cobros ya estaban descontados, así que
   pagosSinImputar no lo puede saber. Se rehace la cuenta del cierre: si el saldo que se pasó es mayor que
   lo esperado menos lo cobrado, y la diferencia es justo el monto de un pago del tramo, ese pago quedó afuera
   (si hay varios iguales, el último). Si no da exacto, no se avisa. */
function pagoFueraDelSaldo(c, t, { driver, payments, hoy }) {
  const s = t.h.saldoFinal, cargo = driver && cargoDelTramo(driver, c, t);
  if (!cargo || Array.isArray(cargo.pagosIncluidos) || !fechaValida(t.desde) || !fechaValida(s.fecha) || !(t.h.tarifas || []).length) return null;
  const suma = L => L.reduce((a, x) => a + (+x.monto || 0), 0);
  const pagos = payments.filter(p => p.carId === c.id && p.choferId === t.choferId && p.tipo === 'alquiler' && tramoContiene(c, t.h, String(p.fecha || '')));
  const esperado = esperadoAlquiler({ inicio: t.desde, tarifas: t.h.tarifas, tarifasInicio: t.desde }, s.fecha);
  const afuera = (+s.alquiler || 0) - (esperado - suma(pagos) - suma(t.h.ajustesDeuda || []));
  const pago = pagos.filter(p => +p.monto > 0 && Math.abs(+p.monto - afuera) < 1).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
  if (!pago) return null;
  const plan = planImputacion({ driver, payments, c, tramo: t, monto: +pago.monto, hoy });
  return plan.estado === 'imputa' ? { pago, plan } : null;
}
