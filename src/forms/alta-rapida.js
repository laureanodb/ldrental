import { marcaCorregida, textoLimpio, listaMarcas } from '../textos.js';
import { explicacion } from '../explicacion.js';
import { S } from '../state.js';
import { val, uid, iso, today, esc } from '../utils.js';
import { TIPOS } from '../constants.js';
import { openModal, toast } from '../modal.js';
import { save } from '../data.js';
import { faltaMoneda, selectorMoneda } from '../moneda-ui.js';
import { carForm } from './car.js';
import { driverForm } from './driver.js';
import { patenteValida, avisarUnaVez } from '../validar.js';
import { OPCION_NUEVO_CHOFER, validarChoferNuevo } from './chofer-rapido.js';
import { cajaLicencia } from './aviso-licencia.js';
import { botonTituloAuto, adjuntarTituloPendiente, descartarTituloPendiente, datosTituloPendiente, normalizarCilindrada } from './titulo-auto.js';

// Errores de validación: en rojo debajo del campo, con el foco en ese campo (y también el aviso en rojo).
const errDiv = id => '<div id="' + id + '_err" class="err-campo"></div>';
const ob = '<span class="oblig" aria-hidden="true"> *</span>';
function limpiarErrores() { document.querySelectorAll('#modal .err-campo').forEach(e => { e.textContent = ''; }); document.querySelectorAll('#modal .campo-error').forEach(e => e.classList.remove('campo-error')); }
function errorEn(id, msg) {
  const e = document.getElementById(id + '_err'); if (e) e.textContent = msg;
  const i = document.getElementById(id); if (i) { i.classList.add('campo-error'); i.focus(); }
  toast(msg, 'error');
}
export function altaRapidaAutoForm() {
  const drivers = S.drivers.filter(d => !d.inactivo && !d.prospecto).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  descartarTituloPendiente();
  const h = '<h3>Nuevo auto</h3>' +
  explicacion('Cargá lo básico y creá el auto. El resto (documentación, seguro, mantenimiento...) lo completás después en la ficha. Los campos con <span class="oblig">*</span> son obligatorios.') +
  botonTituloAuto(null, 'nr') +
  '<div class="two"><div><label class="f"><span>Patente' + ob + '</span><input id="nr_patente" autocapitalize="characters" oninput="this.classList.remove(\'campo-error\')"></label>' + errDiv('nr_patente') + '</div>' +
  '<label class="f"><span>Color</span><input id="nr_color" placeholder="ej: Gris plata"></label></div>' +
  '<div class="two"><div><label class="f"><span>Marca' + ob + '</span><input id="nr_marca" list="lista_marcas" placeholder="ej: Chevrolet" oninput="this.classList.remove(\'campo-error\')">' + listaMarcas() + '</label>' + errDiv('nr_marca') + '</div>' +
  '<div><label class="f"><span>Modelo' + ob + '</span><input id="nr_modelo" placeholder="ej: Onix LT" oninput="this.classList.remove(\'campo-error\')"></label>' + errDiv('nr_modelo') + '</div></div>' +
  '<div class="two"><div><label class="f"><span>Año' + ob + '</span><input id="nr_anio" inputmode="numeric" placeholder="ej: 2021" oninput="this.classList.remove(\'campo-error\')"></label>' + errDiv('nr_anio') + '</div>' +
  '<div><label class="f"><span>Cilindrada <small>en litros</small></span><input id="nr_cilindrada" inputmode="decimal" placeholder="ej: 1.4" oninput="this.classList.remove(\'campo-error\')"></label>' + errDiv('nr_cilindrada') +
  '<label class="chk" style="border:0;padding:0 0 8px;margin-top:-6px"><input type="checkbox" id="nr_sinCilindrada" onchange="document.getElementById(\'nr_cilindrada\').disabled=this.checked"><span class="small">No la sé</span></label></div></div>' +
  '<label class="f"><span>Estado</span><select id="nr_tipo" onchange="onAltaRapidaAutoTipo()">' + Object.keys(TIPOS).map(k => '<option value="' + k + '">' + TIPOS[k] + '</option>').join('') + '</select></label>' +
  '<div id="nr_choferBox" style="display:none">' +
    '<label class="f"><span>Chofer' + ob + '</span><select id="nr_chofer" onchange="if(nuevoChoferDesde(this))return;this.dataset.prev=this.value;avisarLicencia(this);this.classList.remove(\'campo-error\')"><option value="">Elegir chofer</option>' + OPCION_NUEVO_CHOFER + drivers.map(d => '<option value="' + d.id + '">' + esc(d.nombre) + '</option>').join('') + '</select></label>' + errDiv('nr_chofer') + cajaLicencia('nr_chofer') +
    '<div class="two"><div><label class="f"><span id="nr_lblMonto">Monto semanal' + ob + '</span><input id="nr_monto" inputmode="decimal" oninput="this.classList.remove(\'campo-error\')"></label>' + errDiv('nr_monto') + '</div>' +
    '<div><label class="f"><span>Inicio del contrato' + ob + '</span><input id="nr_inicio" type="date" value="' + iso(today()) + '"></label>' + errDiv('nr_inicio') + '</div></div>' +
    '<div class="small muted" style="margin:-4px 0 10px">Si todavía no tiene chofer, dejalo como <b>Disponible</b> y lo asignás después.</div>' +
  '</div>' +
  '<div class="two"><label class="f"><span>Costo de compra <small>opcional</small></span><input id="nr_costoCompra" inputmode="decimal"></label>' +
  '<div>' + selectorMoneda('nr_costoCompraMoneda', 'Moneda del costo') + errDiv('nr_costoCompraMoneda') + '</div></div>' +
  '<label class="f"><span>Fecha de compra <small>opcional: con el dólar de ese día se calcula la rentabilidad</small></span><input id="nr_fechaCompra" type="date"></label>' +
  '<div class="row" style="margin-top:14px"><button class="btn grow" onclick="guardarAltaRapidaAuto()">Crear auto</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>';
  openModal(h);
  onAltaRapidaAutoTipo();
}
export function onAltaRapidaAutoTipo() {
  const t = val('nr_tipo');
  const box = document.getElementById('nr_choferBox'); if (!box) return;
  box.style.display = (t === 'alquiler' || t === 'financiado') ? '' : 'none';
  const l = document.getElementById('nr_lblMonto'); if (l) l.innerHTML = (t === 'financiado' ? 'Cuota semanal (en dólares)' : 'Alquiler semanal') + ob;
}
export async function guardarAltaRapidaAuto() {
  limpiarErrores();
  const patente = val('nr_patente').toUpperCase().trim();
  if (!patente) return errorEn('nr_patente', 'Falta la patente');
  if (!patenteValida(patente) && avisarUnaVez('patnr', 'La patente no tiene el formato de siempre (AB 123 CD o ABC 123).', m => errorEn('nr_patente', m.replace('Tocá Guardar', 'Tocá "Crear auto"')))) return;
  if (S.cars.some(x => String(x.patente || '').toUpperCase().replace(/\s/g, '') === patente.replace(/\s/g, ''))) return errorEn('nr_patente', 'Ya existe un auto con esa patente');
  const marca = marcaCorregida(val('nr_marca')) || textoLimpio(val('nr_marca')), modelo = textoLimpio(val('nr_modelo')), anioTxt = val('nr_anio').trim();
  if (!marca) return errorEn('nr_marca', 'Falta la marca');
  if (!modelo) return errorEn('nr_modelo', 'Falta el modelo');
  const anio = +anioTxt;
  if (!anioTxt) return errorEn('nr_anio', 'Falta el año del auto (ej: 2021)');
  if (!Number.isInteger(anio) || anio < 1950 || anio > new Date().getFullYear() + 1) return errorEn('nr_anio', 'El año no es válido (ej: 2021)');
  const sinCil = document.getElementById('nr_sinCilindrada') && document.getElementById('nr_sinCilindrada').checked;
  const cilindrada = sinCil ? '' : normalizarCilindrada(val('nr_cilindrada'));
  if (!cilindrada && !sinCil) return errorEn('nr_cilindrada', 'Falta la cilindrada. Si no la sabés, tildá "No la sé"');
  const tipo = val('nr_tipo');
  const conContrato = tipo === 'alquiler' || tipo === 'financiado';
  const choferId = conContrato ? val('nr_chofer') : '';
  const monto = conContrato ? +String(val('nr_monto')).replace(/\./g, '').replace(',', '.') : 0;
  const inicio = conContrato ? val('nr_inicio') : '';
  if (conContrato && !choferId) return errorEn('nr_chofer', 'Elegí el chofer (o creá uno nuevo). Si todavía no tiene, poné el Estado en Disponible');
  if (conContrato && !(monto > 0)) return errorEn('nr_monto', 'Poné el monto semanal');
  if (conContrato && !inicio) return errorEn('nr_inicio', 'Poné la fecha de inicio del contrato');
  const costoCompra = Math.max(0, +String(val('nr_costoCompra')).replace(/\./g, '').replace(',', '.') || 0);
  if (faltaMoneda('nr_costoCompraMoneda', costoCompra)) return errorEn('nr_costoCompraMoneda', 'Elegí si el costo de compra está en pesos o en dólares');
  const o = {
    ...datosTituloPendiente(),
    ...(costoCompra ? { costoCompra, costoCompraMoneda: val('nr_costoCompraMoneda') } : {}),
    ...(val('nr_fechaCompra') ? { fechaCompra: val('nr_fechaCompra') } : {}),
    id: uid(), patente, marca, modelo, anio: String(anio), cilindrada, color: val('nr_color').trim(), tipo, choferId,
    inicio, monto,
    historialChoferes: choferId ? [{ choferId, desde: inicio, hasta: null }] : [],
  };
  if (tipo === 'alquiler') o.valorSemanal = monto;
  if (tipo === 'disponible') o.disponibleDesde = iso(today());
  if (await save('cars', o)) { await adjuntarTituloPendiente(o); toast('Auto creado. Completá el resto cuando quieras', 'ok'); carForm(o.id); }
}

export function altaRapidaChoferForm() {
  const h = '<h3>Nuevo chofer</h3>' +
  explicacion('Cargá lo básico y creá el chofer. El resto (DNI, licencia, contacto de emergencia...) lo completás después en la ficha.') +
  '<label class="f"><span>Nombre y apellido</span><input id="nr_nombre"></label>' +
  '<label class="f"><span>Teléfono <small>con código de país, ej: +5491155551234</small></span><input id="nr_tel" type="tel"></label>' +
  '<div class="row" style="margin-top:14px"><button class="btn grow" onclick="guardarAltaRapidaChofer()">Crear chofer</button><button class="btn sec" onclick="closeModal()">Cancelar</button></div>';
  openModal(h);
}
export async function guardarAltaRapidaChofer() {
  const r = validarChoferNuevo(val('nr_nombre'), val('nr_tel'));
  if (r.error) { const i = document.getElementById(r.campo === 'tel' ? 'nr_tel' : 'nr_nombre'); if (i) { i.classList.add('campo-error'); i.focus(); } toast(r.error, 'error'); return; }
  if (await save('drivers', r.o)) { toast('Chofer creado. Completá el resto cuando quieras', 'ok'); driverForm(r.o.id); }
}
