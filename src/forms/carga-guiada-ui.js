// Carga guiada: va auto por auto pidiendo solo los datos de plata que faltan, con la vista previa de cómo queda la
// rentabilidad. Guarda únicamente con "Guardar y seguir": abrir, saltear o salir no tocan nada.
// Qué falta y qué cambia está en ../carga-guiada.js; la cuenta es rentabilidadAuto, la misma de siempre.
import { avisosMontoMensual, carById, rentabilidadAuto, seguroPaga } from '../calc.js';
import { CAMPOS_CARGA, autosParaCargar, cambiosDeCarga, faltantesDePlata, paraCargar, puedeCargaGuiada } from '../carga-guiada.js';
import { unaALaVez } from '../cierre.js';
import { TIPOS } from '../constants.js';
import { save } from '../data.js';
import { openModal, toast, volverDeForm } from '../modal.js';
import { selectorMoneda } from '../moneda-ui.js';
import { normalizarNumero } from '../numeros.js';
import { dosMonedasHtml, netoHtml, resultadoVentaHtml, revisarHtml, textoPago, textoRoi } from '../rentabilidad-ui.js';
import { $, esc, iso, money, today, val } from '../utils.js';
import { avisarUnaVez } from '../validar.js';
import { camposTransferencia } from './car.js';

// El recorrido abierto: { cola: ids, i, base: los campos como estaban al mostrar el paso, guardados, salteados, aviso }.
let R = null;
const foto = c => JSON.stringify(CAMPOS_CARGA.map(k => c[k] ?? null));

/* ---------- Entradas ---------- */
// La tarjeta que lo abre, en "Para corregir" y en "Datos que faltan cargar". Vacía si no hay nada o el usuario no puede.
export function tarjetaCargaGuiada() {
  const n = autosParaCargar().length;
  if (!n) return '';
  return '<div class="card" id="cg_entrada" style="margin-bottom:10px"><b>Completar los datos de plata, auto por auto</b><div class="small muted" style="margin:4px 0 8px">' + n + (n === 1 ? ' auto tiene' : ' autos tienen') +
    ' datos sin los que la rentabilidad sale mal. Ves cómo queda antes de guardar.</div><button class="btn sm" onclick="cargaGuiadaForm()">Empezar</button></div>';
}
export function cargaGuiadaForm() {
  if (!puedeCargaGuiada()) { toast('Tu usuario no puede cargar estos datos', 'error'); return; }
  R = { cola: autosParaCargar().map(c => c.id), i: 0, base: '', guardados: 0, salteados: 0, aviso: '' };
  mostrarPaso();
}

/* ---------- Un paso ---------- */
const monto = (id, etiqueta, valor) => '<label class="f"><span>' + etiqueta + '</span><input id="' + id + '" inputmode="decimal" value="' + esc(valor || '') + '"></label>';
const CAMPOS = {
  costo: (c, x) => '<div class="two">' + monto('c_costocompra', 'Costo de compra', c.costoCompra) + selectorMoneda('c_costocompraMoneda', 'Moneda del costo', c.costoCompra, c.costoCompraMoneda) + '</div>' +
    (x.distintos ? monto('c_costousd', 'Lo que pusiste en el auto, en dólares <small>es el que usa la cuenta; vacío = el de arriba</small>', c.costoCompraUSD) : ''),
  fecha: c => '<label class="f"><span>Fecha de compra</span><input id="c_fechaCompra" type="date" max="' + iso(today()) + '" value="' + esc(c.fechaCompra) + '"></label>',
  patentamiento: c => '<div class="two">' + monto('c_gastosPatentamiento', 'Gastos de patentamiento', c.gastosPatentamiento) + selectorMoneda('c_gastosPatentamientoMoneda', 'Moneda del patentamiento', c.gastosPatentamiento, c.gastosPatentamientoMoneda) + '</div>',
  transferencia: c => camposTransferencia(c),
  seguro: c => monto('c_seguroMensual', 'Seguro: monto mensual <small>en pesos</small>', c.seguroMensual) +
    '<label class="chk"><input type="checkbox" id="cg_seguroChofer"><span>Lo paga el chofer por su cuenta <small>no es un gasto tuyo</small></span></label>',
  patente: c => monto('c_patenteMensual', 'Patente: monto mensual <small>en pesos</small>', c.patenteMensual),
};
function mostrarPaso() {
  // Lo que otro completó o borró mientras tanto se pasa de largo.
  while (R.i < R.cola.length && !(carById(R.cola[R.i]) && paraCargar(carById(R.cola[R.i])).length)) R.i++;
  if (R.i >= R.cola.length) { mostrarFin(); return; }
  const c = carById(R.cola[R.i]), F = paraCargar(c), aparte = faltantesDePlata(c).filter(x => x.soloAdmin);
  R.base = foto(c);
  const notas = [
    c.vendido ? 'Ya está vendido: estos datos cambian el resultado con la venta. El seguro y la patente mensuales no se piden.' : '',
    rentabilidadAuto(c).incompleto ? 'Tiene cuotas que se siguen en Kuotta: acá cambia lo que invertiste, no el resultado.' : '',
    aparte.length ? 'También falta ' + aparte.map(x => x.texto.toLowerCase()).join(' y ') + ': lo carga un administrador.' : '',
  ].filter(Boolean);
  openModal('<h3>Completar datos de plata</h3>' + (R.aviso ? '<div class="small" id="cg_aviso" style="color:var(--ok);margin-bottom:6px">' + esc(R.aviso) + '</div>' : '') +
    '<div class="small muted">Auto ' + (R.i + 1) + ' de ' + R.cola.length + '</div>' +
    '<div style="margin-bottom:8px"><b id="cg_auto">' + esc(c.patente || 'Auto sin patente') + '</b> <span class="small muted">' + esc([c.marca, c.modelo, c.anio].filter(Boolean).join(' ')) + '</span> <span class="badge b-mute">' + (c.vendido ? 'Vendido' : esc(TIPOS[c.tipo] || c.tipo || '')) + '</span></div>' +
    '<div class="card small" id="cg_falta" style="margin-bottom:10px"><b>Qué falta</b>' + F.map(x => '<div>• ' + esc(x.texto) + '</div>').join('') + notas.map(t => '<div class="muted" style="margin-top:4px">' + esc(t) + '</div>').join('') + '</div>' +
    '<div id="cg_form" oninput="previsualizarCarga()" onchange="previsualizarCarga()">' + F.map(x => CAMPOS[x.campo](c, x)).join('') + '</div>' +
    '<div class="card" id="cg_previa" style="margin-bottom:10px"></div>' +
    '<button class="btn block" id="cg_guardar" onclick="guardarCargaGuiada()">Guardar y seguir</button>' +
    '<div class="row" style="gap:8px;margin-top:8px"><button class="btn sec grow" onclick="saltearCargaGuiada()">Saltear este auto</button><button class="btn sec grow" onclick="salirCargaGuiada()">Salir</button></div>' +
    '<div class="small muted" style="margin-top:8px">Podés cargar solo lo que sepas. Nada se guarda hasta que tocás "Guardar y seguir".</div>');
  R.aviso = '';
  previsualizarCarga();
}
function mostrarFin() {
  const quedan = autosParaCargar().length, n = (x, uno, varios) => x + ' ' + (x === 1 ? uno : varios);
  openModal('<h3>Completar datos de plata</h3><div class="card" id="cg_fin"><b>' + (quedan ? 'Llegaste al final' : '✓ No quedan autos con datos de plata sin cargar') + '</b><div class="small muted">' +
    n(R.guardados, 'auto guardado', 'autos guardados') + ' · ' + n(R.salteados, 'salteado', 'salteados') + (quedan ? ' · ' + n(quedan, 'auto sigue', 'autos siguen') + ' con algo sin cargar' : '') + '</div></div>' +
    (quedan ? '<button class="btn sec block" style="margin-bottom:8px" onclick="cargaGuiadaForm()">Repasar los que quedan</button>' : '') + '<button class="btn block" onclick="salirCargaGuiada()">Listo</button>');
}

/* ---------- Vista previa ---------- */
// Un texto que no es un número queda en NaN y se avisa: nunca se toma como cero.
const numero = id => { const t = val(id); return t ? Number(normalizarNumero(t)) : 0; };
function leerPaso() {
  const v = {}, hay = id => Boolean(document.getElementById(id)), marcado = id => document.getElementById(id).checked;
  if (hay('c_costocompra')) Object.assign(v, { costoCompra: numero('c_costocompra'), costoCompraMoneda: val('c_costocompraMoneda') });
  if (hay('c_costousd')) v.costoCompraUSD = numero('c_costousd');
  if (hay('c_fechaCompra')) v.fechaCompra = val('c_fechaCompra');
  if (hay('c_gastosPatentamiento')) Object.assign(v, { gastosPatentamiento: numero('c_gastosPatentamiento'), gastosPatentamientoMoneda: val('c_gastosPatentamientoMoneda') });
  if (hay('c_yaTransferido')) {
    const ya = marcado('c_yaTransferido');
    Object.assign(v, { yaTransferido: ya, costoTransferencia: ya ? 0 : numero('c_costoTransferencia'), costoTransferenciaMoneda: ya ? '' : val('c_costoTransferenciaMoneda') });
  }
  if (hay('cg_seguroChofer')) { if (marcado('cg_seguroChofer')) v.seguroPaga = 'chofer'; else v.seguroMensual = numero('c_seguroMensual'); }
  if (hay('c_patenteMensual')) v.patenteMensual = numero('c_patenteMensual');
  return v;
}
const autoDelPaso = () => (R && document.getElementById('cg_form') ? carById(R.cola[R.i]) : null);
export function previsualizarCarga() {
  const c = autoDelPaso(), caja = $('#cg_previa'); if (!c || !caja) return;
  const { cambios, error } = cambiosDeCarga(c, leerPaso(), iso(today())), titulo = '<div class="sec-t" style="margin-top:0">Cómo queda la rentabilidad</div>';
  if (error) { caja.innerHTML = titulo + '<div class="small" style="color:var(--warn)">' + esc(error) + '.</div>'; return; }
  const nuevo = { ...c, ...cambios }, antes = rentabilidadAuto(c), r = rentabilidadAuto(nuevo);
  const fila = (nombre, f) => {
    const a = f(antes), b = f(r);
    return '<div class="row between small" style="padding:4px 0;gap:10px;border-top:1px solid var(--line)"><span class="muted">' + nombre + '</span><span style="text-align:right">' +
      (a === b ? b : '<span class="muted">Antes: ' + a + '</span><br><b>Queda: </b>' + b) + '</span></div>';
  };
  const mensuales = [+cambios.seguroMensual > 0 ? 'seguro ' + money(cambios.seguroMensual) + (seguroPaga(nuevo) === 'recupera' ? ' (se le cobra al chofer: no resta)' : '') : '',
    +cambios.patenteMensual > 0 ? 'patente ' + money(cambios.patenteMensual) : ''].filter(Boolean);
  caja.innerHTML = titulo + (Object.keys(cambios).length ? '' : '<div class="small muted" style="margin-bottom:4px">Así está hoy. Cambia a medida que completás los datos.</div>') +
    fila('Lo que invertiste', x => dosMonedasHtml(x.enUSD.invertido, x.invertido)) +
    fila('Resultado hasta hoy', netoHtml) +
    fila(c.vendido ? 'Faltaba recuperar antes de venderlo' : 'Falta recuperar', x => dosMonedasHtml(x.enUSD.falta, x.falta)) +
    fila('Retorno (ROI)', x => esc(textoRoi(x))) +
    (c.vendido ? fila('Resultado con la venta', resultadoVentaHtml) : fila('Lo invertido', x => esc(textoPago(x)))) +
    (mensuales.length ? '<div class="small muted" style="margin-top:6px">Por mes: ' + mensuales.join(' y ') + '. No cambia el resultado de hoy: cuenta a medida que la app anota el gasto de cada mes, como siempre.</div>' : '') + revisarHtml(r);
}

/* ---------- Guardar, saltear y salir ---------- */
export function guardarCargaGuiada() {
  const c = autoDelPaso(); if (!c) return undefined;
  return unaALaVez('contrato' + c.id, () => guardarPaso(c));
}
async function guardarPaso(c) {
  if (!puedeCargaGuiada()) { toast('Tu usuario no puede cargar estos datos', 'error'); return; }
  // Si llegó un cambio de otra persona sobre estos datos, la vista previa ya no vale: se muestra de nuevo.
  if (foto(c) !== R.base) { mostrarPaso(); toast('Otra persona cambió datos de este auto recién. Revisalos y volvé a guardar.', 'error'); return; }
  const hoy = iso(today()), { cambios, error } = cambiosDeCarga(c, leerPaso(), hoy), campos = Object.keys(cambios);
  if (error) { toast(error, 'error'); return; }
  if (!campos.length) { toast('No cargaste ningún dato. Si no lo sabés, tocá "Saltear este auto".'); return; }
  const raros = avisosMontoMensual(c.id, +cambios.seguroMensual || 0, +cambios.patenteMensual || 0);
  if (raros.length && avisarUnaVez(['carga', c.id, cambios.seguroMensual, cambios.patenteMensual].join('|'), 'Atención: ' + raros.join('; ') + '.', toast)) return;
  const historial = [['seguro', 'seguroMensual'], ['patente', 'patenteMensual']].filter(([, k]) => k in cambios).map(([campo, k]) => ({ fecha: hoy, campo, anterior: +c[k] || 0, nuevo: cambios[k] }));
  const mio = R, ok = await save('cars', { ...c, ...cambios, ...(historial.length ? { gastoFijoHistorial: (c.gastoFijoHistorial || []).concat(historial) } : {}) });
  // Si falló, save ya avisó y lo escrito sigue en pantalla. Si salió mientras guardaba, no se reabre.
  if (!ok || R !== mio || !document.getElementById('cg_form')) return;
  const quedo = carById(c.id);
  // Con un choque, la persona pudo elegir dejar lo del otro: no se da por guardado y se muestra como quedó.
  if (quedo && campos.every(k => quedo[k] === cambios[k])) { R.guardados++; R.i++; R.aviso = '✓ ' + (c.patente || 'Auto') + ' guardado'; }
  mostrarPaso();
}
export function saltearCargaGuiada() { if (!R || !document.getElementById('cg_form')) return; R.salteados++; R.i++; mostrarPaso(); }
export function salirCargaGuiada() { R = null; volverDeForm(); }
