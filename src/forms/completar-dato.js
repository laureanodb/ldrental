// Completar lo que falta sin ir a buscarlo: en las listas de datos que faltan (ficha completa, Datos que faltan cargar,
// Para corregir) y en los vencimientos, cada dato es un botón que abre una ventanita encima (#modal2) con ese campo solo,
// o con el botón para sacar la foto / subir el papel. Guarda con save() o patchDoc() (respetan roles, sin conexión e
// historial) y vuelve a dibujar la pantalla de abajo. Lo que necesita más de un campo (contrato, montos que generan
// gastos, service) abre la ficha en la parte donde se carga.
import { S } from '../state.js';
import { esc, iso, today, fdate, val } from '../utils.js';
import { toast } from '../modal.js';
import { save } from '../data.js';
import { attach } from '../files.js';
import { COMBUSTIBLES, VENC } from '../constants.js';
import { selectorMoneda } from '../moneda-ui.js';
import { campoDolar, conValorDeHoy } from '../valor-mercado.js';
import { normalizarTelAR, dniValido, mismoDni, mismoTel, patenteValida } from '../validar.js';
import { leerMonto } from './costos-extra.js';
import { esSoloLectura } from '../roles.js';
import { cedulaDe } from '../calc-auto.js';

/* ---------- Qué es cada dato ----------
   t: texto | numero | plata (pesos) | mercado (pesos + el dólar de hoy, con historial) | compra (monto + moneda) | fecha | elegir | archivo | contacto | ficha
   k: el campo · cat: la categoría del archivo · tab: dónde se carga en la ficha (t: 'ficha') */
const AUTO = {
  'Patente': { t: 'texto', k: 'patente', mayus: true, unico: true }, 'Marca': { t: 'texto', k: 'marca' }, 'Modelo': { t: 'texto', k: 'modelo' },
  'Año': { t: 'numero', k: 'anio', ej: '2022' }, 'Cilindrada': { t: 'texto', k: 'cilindrada', ej: '1.6' }, 'Color': { t: 'texto', k: 'color' },
  'Chasis (VIN)': { t: 'texto', k: 'vin', mayus: true, unico: true }, 'Número de motor': { t: 'texto', k: 'numeroMotor', mayus: true },
  'Kilometraje': { t: 'numero', k: 'km', ej: '85000' }, 'Combustible': { t: 'elegir', k: 'combustible', opciones: COMBUSTIBLES },
  'Costo de compra': { t: 'compra' }, 'Fecha de compra': { t: 'fecha', k: 'fechaCompra' }, 'Valor de mercado': { t: 'mercado', k: 'valorMercado', nota: 'en pesos' },
  'Aseguradora': { t: 'texto', k: 'aseguradora' }, 'Vencimiento del seguro': { t: 'fecha', k: 'seguro', papel: 'seguro' },
  'Vencimiento de la VTV': { t: 'fecha', k: 'vtv', papel: 'vtv' },
  'Copia del título': { t: 'archivo', cat: 'titulo' }, 'Copia de la cédula': { t: 'archivo', cat: 'cedula' }, 'Copia de la póliza': { t: 'archivo', cat: 'seguro' },
  // Estos cambian cuentas o generan gastos: se cargan en la ficha, con sus avisos.
  'Monto mensual del seguro': { t: 'ficha', tab: 'seguro' }, 'Patente: monto mensual': { t: 'ficha', tab: 'datos', campo: 'c_patenteMensual' },
  'Último service': { t: 'ficha', tab: 'mantenimiento', lectura: true },
  'Chofer': { t: 'ficha', tab: 'contrato' }, 'Monto semanal': { t: 'ficha', tab: 'contrato' }, 'Inicio del contrato': { t: 'ficha', tab: 'contrato' },
};
// Los otros vencimientos que avisa la app (Vencimientos, Papeles del auto), con el papel que va con cada uno.
const OTROS_VENC = { impuesto: ['Vencimiento del impuesto automotor', 'patente'], cedula: ['Vencimiento de la cédula', 'cedula'], gncOblea: ['Vencimiento de la oblea de GNC', 'gnc'],
  gncHidraulica: ['Vencimiento de la prueba hidráulica', 'gnc'], habilitacion: ['Vencimiento de la habilitación', 'otro'] };
Object.entries(OTROS_VENC).forEach(([k, [l, papel]]) => { AUTO[l] = { t: 'fecha', k, papel }; });

const CHOFER = {
  'Nombre y apellido': { t: 'texto', k: 'nombre' }, 'Teléfono': { t: 'tel', k: 'tel' }, 'DNI': { t: 'dni', k: 'dni' },
  'Fecha de nacimiento': { t: 'fecha', k: 'fechaNacimiento' }, 'Domicilio': { t: 'texto', k: 'domicilio' },
  'Vencimiento de la licencia': { t: 'fecha', k: 'licVenc', papel: 'lic' }, 'Tipo de licencia': { t: 'texto', k: 'tipoLicencia', ej: 'B1, profesional…' },
  'Vencimiento de antecedentes': { t: 'fecha', k: 'antecedentesVenc', papel: 'ant' }, 'Contacto de emergencia': { t: 'contacto' },
  'Garante': { t: 'texto', k: 'garanteNombre', ej: 'Nombre y apellido' }, 'Desde cuándo trabaja con vos': { t: 'fecha', k: 'fechaIngreso' },
  'DNI (copia)': { t: 'archivo', cat: 'dni' }, 'Licencia (copia)': { t: 'archivo', cat: 'lic' }, 'Foto de la licencia': { t: 'archivo', cat: 'lic' }, 'Comprobante de domicilio': { t: 'archivo', cat: 'dom' },
  'Certificado de antecedentes': { t: 'archivo', cat: 'ant' }, 'Contrato firmado': { t: 'archivo', cat: 'contrato' },
  'Link del portal': { t: 'ficha' },
};
// Lo que se muestra en los vencimientos: la clave del aviso → el dato.
const DATO_DE_AVISO = { vtv: 'Vencimiento de la VTV', seguro: 'Vencimiento del seguro', lic: 'Vencimiento de la licencia', antecedentes: 'Vencimiento de antecedentes' };
Object.entries(OTROS_VENC).forEach(([k, [l]]) => { DATO_DE_AVISO[k] = l; });

const col = entidad => (entidad === 'car' ? 'cars' : 'drivers');
const registro = (entidad, id) => S[col(entidad)].find(x => x.id === id);
export const especDe = (entidad, nombre) => (entidad === 'car' ? AUTO : CHOFER)[nombre] || null;
export const sePuedeCompletar = (entidad, nombre) => Boolean(especDe(entidad, nombre));

// La clave de un aviso de vencimiento ("car:<id>:vtv", "driver:<id>:lic") → { entidad, id, nombre }, o null.
export function datoDeAviso(key) {
  const m = /^(car|driver):([^:]+):([a-zA-Z]+)$/.exec(String(key || ''));
  if (!m || !DATO_DE_AVISO[m[3]]) return null;
  const nombre = DATO_DE_AVISO[m[3]];
  return especDe(m[1], nombre) ? { entidad: m[1], id: m[2], nombre } : null;
}

/* ---------- Los botones ---------- */
// `volver`: qué pantalla redibujar al guardar ('ficha', 'faltantes', o nada: la pantalla de atrás).
const js = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
export const accionCompletar = (entidad, id, nombre, volver) => "event.stopPropagation();completarDato('" + entidad + "','" + js(id) + "','" + js(nombre) + "','" + (volver || '') + "')";
export function chipFaltante(entidad, id, nombre, volver) {
  const e = especDe(entidad, nombre);
  if (!e || esSoloLectura()) return '<span class="chip-falta sin">' + esc(nombre) + '</span>';
  const texto = e.t === 'archivo' ? 'Subir ' + nombre.charAt(0).toLowerCase() + nombre.slice(1) : '+ ' + nombre;
  return '<button type="button" class="chip-falta" onclick="' + esc(accionCompletar(entidad, id, nombre, volver)) + '">' + esc(texto) + '</button>';
}
export const chipsFaltantes = (entidad, id, nombres, volver) => '<span class="chips-falta">' + nombres.map(n => chipFaltante(entidad, id, n, volver)).join('') + '</span>';

// El botón de un aviso de Vencimientos que se arregla cargando un dato o un papel: { texto, accion } o null.
export function accionDeAviso(a) {
  if (!a || esSoloLectura() || (a.grupo && a.grupo.length > 1)) return null;
  const m = /^car:([^:]+):cedulafalta$/.exec(String(a.key || ''));
  if (m) return { texto: 'Cargar cédula', accion: "event.stopPropagation();cedulaForm('" + js(m[1]) + "')" };
  const v = /^car:([^:]+):cedulavence:(.+)$/.exec(String(a.key || ''));
  if (v) return { texto: 'Fecha nueva', accion: "event.stopPropagation();editarCedulaForm('" + js(v[1]) + "','" + js(v[2]) + "')" };
  const x = datoDeAviso(a.key);
  if (!x || !registro(x.entidad, x.id)) return null;
  return { texto: registro(x.entidad, x.id)[especDe(x.entidad, x.nombre).k] ? 'Fecha nueva' : 'Cargar fecha', accion: accionCompletar(x.entidad, x.id, x.nombre) };
}
// En "Papeles" de la ficha del auto: qué se carga para dejar bien cada fila que no está en orden.
export function accionDePapel(c, p) {
  if (!c || !p || p.estado === 'ok' || esSoloLectura()) return null;
  const falta = /falta la (copia|póliza)/.test(p.detalle), sinFecha = /sin vencimiento|vencid/.test(p.detalle);
  const nombre = {
    'Título': 'Copia del título',
    'Cédula verde': sinFecha ? 'Vencimiento de la cédula' : falta ? 'Copia de la cédula' : '',
    'Seguro': sinFecha ? 'Vencimiento del seguro' : falta ? 'Copia de la póliza' : '',
    'VTV': 'Vencimiento de la VTV', 'Oblea de GNC': 'Vencimiento de la oblea de GNC', 'Prueba hidráulica de GNC': 'Vencimiento de la prueba hidráulica',
    'Impuesto automotor': 'Vencimiento del impuesto automotor',
  }[p.label];
  const ced = p.label === 'Cédula de autorizado' && cedulaDe(c, c.choferId);
  if (ced) return { texto: 'Fecha nueva', accion: "event.stopPropagation();editarCedulaForm('" + js(c.id) + "','" + js(ced.id) + "')" };
  if (p.label === 'Cédula de autorizado') return { texto: 'Cargar', accion: "event.stopPropagation();cedulaForm('" + js(c.id) + "')" };
  if (!nombre) return null;
  const e = especDe('car', nombre);
  return { texto: e.t === 'archivo' ? 'Subir' : c[e.k] ? 'Fecha nueva' : 'Cargar', accion: accionCompletar('car', c.id, nombre, 'ficha') };
}

/* ---------- La ventanita ---------- */
let abierto = null; // { entidad, id, nombre, volver }
const m2 = () => document.getElementById('modal2');
export function cerrarCompletarDato() { const m = m2(); if (m) { m.classList.remove('open'); m.innerHTML = ''; } abierto = null; }

const campoArchivo = (cat, titulo) => '<div class="subir-papel"><div class="small muted" style="margin-bottom:6px">' + titulo + '</div>' +
  '<div class="row" style="gap:8px;flex-wrap:wrap">' +
  '<label class="btn sec subir-btn"><input type="file" accept="image/*" capture="environment" onchange="subirPapelFaltante(this,\'' + cat + '\')" hidden>Sacar foto</label>' +
  '<label class="btn sec subir-btn"><input type="file" accept="image/*,application/pdf" onchange="subirPapelFaltante(this,\'' + cat + '\')" hidden>Elegir archivo</label></div>' +
  '<div id="cd_estado" class="small muted" style="margin-top:6px" role="status"></div></div>';

function cuerpo(e, r, nombre) {
  const v = e.k ? r[e.k] : '';
  switch (e.t) {
    case 'texto': return '<label class="f"><span>' + esc(nombre) + '</span><input id="cd_v" value="' + esc(v || '') + '"' + (e.ej ? ' placeholder="Ej.: ' + esc(e.ej) + '"' : '') + (e.mayus ? ' style="text-transform:uppercase"' : '') + ' autocomplete="off"></label>';
    case 'tel': return '<label class="f"><span>' + esc(nombre) + ' <small>se guarda como +549…</small></span><input id="cd_v" type="tel" value="' + esc(v || '') + '"></label>';
    case 'dni': return '<label class="f"><span>' + esc(nombre) + ' <small>solo números</small></span><input id="cd_v" inputmode="numeric" value="' + esc(v || '') + '"></label>';
    case 'numero': return '<label class="f"><span>' + esc(nombre) + '</span><input id="cd_v" inputmode="numeric" value="' + esc(v || '') + '"' + (e.ej ? ' placeholder="Ej.: ' + esc(e.ej) + '"' : '') + '></label>';
    case 'mercado': return cuerpo(Object.assign({}, e, { t: 'plata' }), r, nombre) + campoDolar('cd_dolar', r);
    case 'plata': return '<label class="f"><span>' + esc(nombre) + (e.nota ? ' <small>' + e.nota + '</small>' : '') + '</span><input id="cd_v" inputmode="decimal" value="' + esc(v || '') + '"></label>';
    case 'compra': return '<label class="f"><span>Costo de compra</span><input id="cd_v" inputmode="decimal" value="' + esc(r.costoCompra || '') + '"></label>' + selectorMoneda('cd_moneda', 'Moneda', r.costoCompra, r.costoCompraMoneda) +
      '<div class="small muted" style="margin:-4px 0 8px">Se pasa de una moneda a la otra con el dólar de la fecha de compra' + (r.fechaCompra ? ' (' + fdate(r.fechaCompra) + ')' : '') + '.</div>';
    case 'elegir': return '<label class="f"><span>' + esc(nombre) + '</span><select id="cd_v"><option value="">Elegí</option>' + e.opciones.map(([k, l]) => '<option value="' + k + '"' + (v === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>';
    case 'fecha': return (v ? '<div class="small muted" style="margin-bottom:8px">Ahora dice: <b>' + fdate(v) + '</b></div>' : '') +
      '<label class="f"><span>' + (v ? 'Nueva fecha' : esc(nombre)) + '</span><input id="cd_v" type="date"></label>' +
      (e.papel ? campoArchivo(e.papel, 'Si tenés el papel nuevo, subilo también (opcional):') : '');
    case 'contacto': { const c = r.contactoEmergencia || {}; return '<label class="f"><span>Nombre</span><input id="cd_v" value="' + esc(c.nombre || '') + '"></label><label class="f"><span>Teléfono</span><input id="cd_v2" type="tel" value="' + esc(c.tel || '') + '"></label>'; }
    case 'archivo': return campoArchivo(e.cat, 'Una foto o un PDF. Queda guardado en la ficha.');
    default: return '';
  }
}

export function completarDato(entidad, id, nombre, volver) {
  const e = especDe(entidad, nombre), r = registro(entidad, id);
  if (!e || !r) { toast('No se encontró ese dato.'); return; }
  if (e.t === 'ficha') { abrirEnFicha(entidad, id, e); return; }
  abierto = { entidad, id, nombre, volver };
  const quien = entidad === 'car' ? (r.patente || 'Auto sin patente') : (r.nombre || 'Chofer sin nombre');
  const soloArchivo = e.t === 'archivo';
  const m = m2();
  m.innerHTML = '<div class="scrim" onclick="cerrarCompletarDato()"></div><div class="sheet completar-dato" role="dialog" aria-modal="true" aria-labelledby="cd_tit">' +
    '<h3 id="cd_tit" style="margin-bottom:2px">' + esc(nombre) + '</h3><div class="small muted" style="margin-bottom:12px">' + esc(quien) + '</div>' +
    cuerpo(e, r, nombre) + '<div id="cd_err" class="err-campo" role="alert"></div>' +
    (soloArchivo ? '<button class="btn sec block" style="margin-top:12px" onclick="cerrarCompletarDato()">Cerrar</button>'
      : '<div class="row" style="gap:8px;margin-top:12px"><button class="btn grow" id="cd_guardar" onclick="guardarDatoFaltante()">Guardar</button><button class="btn sec" onclick="cerrarCompletarDato()">Cancelar</button></div>') +
    '</div>';
  m.classList.add('open');
  setTimeout(() => { const i = document.getElementById('cd_v'); if (i && i.type !== 'date') i.focus(); }, 50);
}

function abrirEnFicha(entidad, id, e) {
  cerrarCompletarDato();
  if (entidad === 'driver') { window.driverForm(id); if (e.tab && window.setTabChofer) window.setTabChofer(e.tab); return; }
  window.carForm(id);
  if (!e.lectura && window.editarFichaAuto) window.editarFichaAuto();
  if (e.tab && window.setTabAuto) window.setTabAuto(e.tab);
  if (e.campo) setTimeout(() => { const el = document.getElementById(e.campo); if (!el) return; const d = el.closest('details'); if (d) d.open = true; el.scrollIntoView({ block: 'center' }); el.focus(); }, 60);
}

const error = t => { const el = document.getElementById('cd_err'); if (el) el.textContent = t; return null; };
// Lo que hay que cambiar en el registro, o null (con el error a la vista).
function cambios(e, r) {
  const txt = val('cd_v').trim();
  switch (e.t) {
    case 'texto': {
      if (!txt) return error('Escribilo para guardar.');
      const v = e.mayus ? txt.toUpperCase().replace(/\s+/g, ' ') : txt.replace(/\s+/g, ' ');
      if (e.k === 'patente' && !patenteValida(v) && !abierto.avisoPatente) { abierto.avisoPatente = true; return error('No tiene el formato de siempre (AB 123 CD o ABC 123). Tocá Guardar otra vez para guardarla igual.'); }
      if (e.unico && S.cars.some(x => x.id !== r.id && String(x[e.k] || '').trim().toUpperCase().replace(/\s+/g, '') === v.replace(/\s+/g, ''))) return error('Ya hay otro auto con ese dato.');
      return { [e.k]: v };
    }
    case 'tel': {
      const tel = normalizarTelAR(txt);
      if (!tel || !/^\+?[\d\s()-]{6,}$/.test(tel)) return error('El teléfono no parece válido.');
      const rep = S.drivers.find(x => x.id !== r.id && mismoTel(x.tel, tel));
      if (rep) return error('Ya existe un chofer con ese teléfono: ' + rep.nombre);
      return { tel };
    }
    case 'dni': {
      const dni = txt.replace(/\D/g, '');
      if (!dniValido(dni)) return error('El DNI tiene que tener 7 u 8 números.');
      const rep = S.drivers.find(x => x.id !== r.id && mismoDni(x.dni, dni));
      if (rep) return error('Ya existe un chofer con ese DNI: ' + rep.nombre);
      return { dni };
    }
    case 'numero': {
      const n = Number(txt.replace(/\./g, ''));
      if (!txt || !Number.isFinite(n) || n <= 0) return error('Poné un número.');
      if (e.k === 'anio' && (n < 1950 || n > new Date().getFullYear() + 1)) return error('El año no parece correcto.');
      return { [e.k]: e.k === 'anio' ? String(n) : n };
    }
    case 'plata': { const n = leerMonto(txt); return n > 0 ? { [e.k]: n } : error('Poné el monto (solo números).'); }
    case 'mercado': {
      const n = leerMonto(txt), dolar = document.getElementById('cd_dolar') ? leerMonto(val('cd_dolar')) : 0;
      if (!(n > 0)) return error('Poné el monto (solo números).');
      return Number.isNaN(dolar) ? error('El dólar de hoy tiene que ser un número. Si no lo sabés, dejalo vacío.') : conValorDeHoy(r, n, dolar) || {};
    }
    case 'compra': {
      const n = leerMonto(txt), moneda = val('cd_moneda');
      if (!(n > 0)) return error('Poné el monto (solo números).');
      if (!moneda) return error('Elegí si está en pesos o en dólares.');
      return { costoCompra: n, costoCompraMoneda: moneda };
    }
    case 'elegir': return txt ? { [e.k]: txt } : error('Elegí una opción.');
    case 'fecha': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(txt)) return error('Elegí la fecha.');
      const o = { [e.k]: txt };
      // Igual que en la ficha: el cambio de un vencimiento queda en su historial.
      if (VENC.some(v => v[0] === e.k) && txt !== (r[e.k] || '')) o.vencHistorial = ((r.vencHistorial) || []).concat([{ tipo: e.k, fechaAnterior: r[e.k] || '', fechaNueva: txt, cambiado: iso(today()) }]);
      return o;
    }
    case 'contacto': {
      const tel = normalizarTelAR(val('cd_v2').trim());
      if (!txt && !tel) return error('Poné el nombre o el teléfono.');
      if (!tel) return error('Falta el teléfono: es lo que se usa en una emergencia.');
      return { contactoEmergencia: { nombre: txt, tel } };
    }
    default: return null;
  }
}

function redibujar(v) {
  const a = v || {};
  if (a.volver === 'ficha') { if (a.entidad === 'car') window.carForm(a.id); else window.driverForm(a.id); return; }
  if (a.volver === 'faltantes' && window.datosFaltantesView) { window.datosFaltantesView(); return; }
  if (window.render) window.render();
}

export async function guardarDatoFaltante() {
  if (!abierto) return;
  const a = abierto, e = especDe(a.entidad, a.nombre), r = registro(a.entidad, a.id);
  if (!e || !r) { cerrarCompletarDato(); return; }
  const c = cambios(e, r);
  if (!c) return;
  const btn = document.getElementById('cd_guardar'); if (btn) btn.disabled = true;
  const ok = await save(col(a.entidad), Object.assign({}, registro(a.entidad, a.id), c));
  if (!ok) { if (btn) btn.disabled = false; return; }
  cerrarCompletarDato(); toast('Guardado: ' + a.nombre.toLowerCase()); redibujar(a);
}

export async function subirPapelFaltante(input, cat) {
  if (!abierto) return;
  const a = abierto, f = input && input.files && input.files[0];
  if (!f) return;
  const estado = t => { const el = document.getElementById('cd_estado'); if (el) el.textContent = t; };
  estado('Subiendo ' + (f.name || 'la foto') + '…');
  const r = await attach(col(a.entidad), a.id, 'cd_sin_input', f, cat);
  if (input) input.value = '';
  if (!r) { estado('No se pudo subir. Probá de nuevo.'); return; } // attach ya avisó el motivo
  estado('✓ Papel subido: ' + (f.name || 'foto') + '.');
  // Solo el papel: listo. Con fecha, la ventanita sigue abierta para guardarla.
  if (especDe(a.entidad, a.nombre).t === 'archivo') { cerrarCompletarDato(); toast('Papel guardado en la ficha'); redibujar(a); }
}
