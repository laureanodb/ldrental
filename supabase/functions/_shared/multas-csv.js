// Reglas para importar multas en lote. Las usan la pantalla de la app (archivo CSV) y la
// función importar-multas de Supabase (JSON), así las dos validan exactamente igual.
// JavaScript puro, sin dependencias: corre en el navegador y en Deno.

// Mismos valores que TIPOS_INFRACCION y MULTA_ESTADOS de src/constants.js (un test lo controla).
export const TIPOS = [['velocidad', 'Exceso de velocidad'], ['estacionamiento', 'Estacionamiento indebido'], ['semaforo', 'Semáforo en rojo'], ['documentacion', 'Documentación / VTV / seguro'], ['carril', 'Carril exclusivo / mal uso de carril'], ['telefono', 'Uso de celular al conducir'], ['otro', 'Otra infracción']];
export const ESTADOS = [['pendiente', 'Pendiente de pago'], ['pagada', 'Pagada'], ['vencida', 'Vencida'], ['apelada', 'En descargo / apelada']];
export const COLUMNAS = ['patente', 'numero_acta', 'fecha', 'hora', 'tipo_infraccion', 'jurisdiccion', 'lugar', 'descripcion', 'monto', 'fecha_limite_pago', 'estado', 'puntos', 'notas'];
// Columnas extra opcionales: chofer (nombre, DNI o teléfono), descontar (no | deuda | deposito), fecha_pago,
// link_acta (link al acta original, ej. el PDF "NI original" de infraccionesba.gba.gob.ar).
export const COLUMNAS_EXTRA = ['chofer', 'descontar', 'fecha_pago', 'link_acta'];

const sinAcentos = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '');
export const normTexto = s => sinAcentos(s).toLowerCase().replace(/\s+/g, ' ').trim();
export const normPatente = s => sinAcentos(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
export const normActa = s => sinAcentos(s).toUpperCase().replace(/[\s.\-/]/g, '');
const normCabecera = s => normTexto(s).replace(/^﻿/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// ---------- CSV ----------
// Comillas dobles, comas o punto y coma dentro de comillas, saltos de línea dentro de comillas,
// BOM y fin de línea de Windows. Si el encabezado viene con ";" (Excel en castellano), lo usa.
export function leerCSV(texto) {
  const t = String(texto || '').replace(/^﻿/, '');
  const primera = t.split(/\r?\n/, 1)[0] || '';
  const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';' : ',';
  const filas = []; let fila = [], campo = '', comillas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (comillas) {
      if (ch === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else comillas = false; }
      else campo += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === sep) { fila.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else campo += ch;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  const utiles = filas.filter(f => f.some(c => String(c).trim() !== ''));
  if (!utiles.length) return { cabeceras: [], filas: [], sep };
  const cabeceras = utiles[0].map(normCabecera);
  return { cabeceras, sep, filas: utiles.slice(1).map((f, i) => { const o = { _fila: i + 2 }; cabeceras.forEach((h, j) => { if (h) o[h] = String(f[j] == null ? '' : f[j]).trim(); }); return o; }) };
}
// Pasa al formato de filas el JSON de la API ({ multas: [ {patente, numero_acta, ...} ] }).
export function filasDesdeJSON(lista) {
  return (Array.isArray(lista) ? lista : []).map((m, i) => {
    const o = { _fila: i + 1 };
    Object.keys(m || {}).forEach(k => { o[normCabecera(k)] = m[k] == null ? '' : String(m[k]).trim(); });
    return o;
  });
}
export function faltanColumnas(cabeceras) {
  return ['patente', 'numero_acta'].filter(c => !cabeceras.includes(c));
}

// ---------- Validaciones ----------
export function fechaValida(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 2000 && +m[1] <= 2100;
}
// Link al acta: tiene que ser una dirección web completa (http:// o https://) y sin espacios.
export const linkActaValido = s => /^https?:\/\/\S+$/i.test(String(s == null ? '' : s).trim());
const horaValida = s => /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
// Monto con punto decimal y sin separador de miles. "120.000" se rechaza: casi seguro es ciento veinte mil.
export function leerMonto(s) {
  const t = String(s || '').replace(/^\$\s*/, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { error: /^\d{1,3}(\.\d{3})+$/.test(t) ? 'monto con punto de miles ("' + t + '"): escribilo sin separador, ej. 120000' : 'monto inválido ("' + t + '")' };
  const n = +t;
  return n > 0 ? { valor: Math.round(n * 100) / 100 } : { error: 'el monto tiene que ser mayor a 0' };
}
const PALABRAS_TIPO = [['velocidad', /velocidad|radar|exceso/], ['estacionamiento', /estacion|estacionar|acarreo|grua/], ['semaforo', /semaforo|luz roja|roja/], ['documentacion', /document|vtv|seguro|licencia|cedula|patente/], ['carril', /carril|metrobus|bicisenda|exclusivo/], ['telefono', /celular|telefono/]];
export function leerTipo(s) {
  const t = normTexto(s);
  if (!t) return { valor: 'otro', exacto: true };
  const exacto = TIPOS.find(([k, l]) => t === k || t === normTexto(l));
  if (exacto) return { valor: exacto[0], exacto: true };
  const p = PALABRAS_TIPO.find(([, re]) => re.test(t));
  return p ? { valor: p[0], exacto: true } : { valor: 'otro', exacto: false };
}
export function leerEstado(s) {
  const t = normTexto(s);
  if (!t) return { valor: 'pendiente' };
  const e = ESTADOS.find(([k, l]) => t === k || t === normTexto(l)) ||
    (/descargo|apelad|recurrid/.test(t) ? ESTADOS[3] : /pagad|abonad/.test(t) ? ESTADOS[1] : /vencid/.test(t) ? ESTADOS[2] : /pendiente|impag/.test(t) ? ESTADOS[0] : null);
  return e ? { valor: e[0] } : { error: 'estado desconocido ("' + s + '"); usá: ' + ESTADOS.map(x => x[1]).join(', ') };
}
function buscarChofer(s, drivers) {
  const t = normTexto(s), dig = String(s || '').replace(/\D/g, '');
  if (!t) return null;
  return drivers.find(d => (dig.length >= 7 && String(d.dni || '').replace(/\D/g, '') === dig) || (dig.length >= 8 && String(d.tel || '').replace(/\D/g, '').slice(-8) === dig.slice(-8)) || normTexto(d.nombre) === t) || false;
}
const sumarNota = (actual, extra) => { const a = String(actual || '').trim(), e = String(extra || '').trim(); if (!e || a.includes(e)) return a; return a ? a + ' · ' + e : e; };

/* Arma el plan sin guardar nada.
   ctx: { cars, drivers, multas, hoy: 'AAAA-MM-DD', nuevoId: () => string, recargoPct }
   Devuelve { crear: [multa], actualizar: [{ antes, despues, cambios: [campo] }], errores: [{ fila, patente, acta, motivo, datos }],
             avisos: [{ fila, texto }], descuentos: [{ multaId, tipo: 'deuda'|'deposito' }] } */
export function planificarImportacion(filas, ctx) {
  const autos = new Map(); (ctx.cars || []).forEach(c => { const p = normPatente(c.patente); if (p && !autos.has(p)) autos.set(p, c); });
  const porActa = new Map(); (ctx.multas || []).forEach(m => { const a = normActa(m.numeroActa); if (a && !porActa.has(a)) porActa.set(a, m); });
  const vistas = new Map();
  const plan = { crear: [], actualizar: [], errores: [], avisos: [], descuentos: [] };
  for (const f of filas) {
    const errs = [], avisos = [];
    const err = t => errs.push(t), aviso = t => avisos.push(t);
    const patente = f.patente || '', acta = f.numero_acta || '';
    const car = autos.get(normPatente(patente));
    if (!patente) err('falta la patente');
    else if (!car) err('la patente ' + patente + ' no está en la flota');
    if (!acta) err('falta el número de acta');
    const clave = normActa(acta);
    if (clave && vistas.has(clave)) err('acta repetida en el archivo (ya está en la fila ' + vistas.get(clave) + ')');
    const existente = clave ? porActa.get(clave) : null;
    const nueva = !existente;
    // Fechas: obligatoria al crear; al actualizar, si viene vacía se deja la que estaba.
    if (f.fecha && !fechaValida(f.fecha)) err('fecha inválida ("' + f.fecha + '"); usá AAAA-MM-DD');
    else if (!f.fecha && nueva) err('falta la fecha');
    if (f.fecha_limite_pago && !fechaValida(f.fecha_limite_pago)) err('fecha límite de pago inválida ("' + f.fecha_limite_pago + '")');
    if (f.fecha_pago && !fechaValida(f.fecha_pago)) err('fecha de pago inválida ("' + f.fecha_pago + '")');
    if (f.hora && !horaValida(f.hora)) err('hora inválida ("' + f.hora + '"); usá HH:MM');
    if (f.link_acta && !linkActaValido(f.link_acta)) err('link al acta inválido ("' + f.link_acta + '"): tiene que empezar con http:// o https://');
    let monto = null;
    if (f.monto) { const r = leerMonto(f.monto); if (r.error) err(r.error); else monto = r.valor; }
    else if (nueva) err('falta el monto');
    let puntos = null;
    if (f.puntos) { if (/^\d{1,2}$/.test(f.puntos)) puntos = +f.puntos; else err('puntos inválidos ("' + f.puntos + '")'); }
    const est = f.estado ? leerEstado(f.estado) : null;
    if (est && est.error) err(est.error);
    const tipo = f.tipo_infraccion ? leerTipo(f.tipo_infraccion) : null;
    if (tipo && !tipo.exacto) aviso('tipo "' + f.tipo_infraccion + '" no reconocido: queda como Otra infracción (el texto va a notas)');
    let chofer = null;
    if (f.chofer) { chofer = buscarChofer(f.chofer, ctx.drivers || []); if (chofer === false) { aviso('chofer "' + f.chofer + '" no encontrado: queda sin asignar'); chofer = null; } }
    const descontar = normTexto(f.descontar);
    if (descontar && !['no', 'deuda', 'deposito'].includes(descontar)) err('descontar tiene que ser no, deuda o deposito');
    if ((descontar === 'deuda' || descontar === 'deposito') && !chofer && !(existente && existente.choferId)) err('para descontar hace falta el chofer');
    if (errs.length) { plan.errores.push({ fila: f._fila, patente, acta, motivo: errs.join('; '), datos: f }); continue; }
    vistas.set(clave, f._fila);
    avisos.forEach(t => plan.avisos.push({ fila: f._fila, texto: t }));

    // Lo que dice el archivo, pasado a los campos de la app.
    const extras = [
      f.hora ? 'Hora: ' + f.hora : '', f.lugar ? 'Lugar: ' + f.lugar : '', f.descripcion || '',
      tipo && !tipo.exacto ? 'Tipo según el archivo: ' + f.tipo_infraccion : '', f.notas || '',
    ].filter(Boolean).join(' · ');
    const campos = {};
    campos.carId = car.id;
    campos.numeroActa = acta;
    if (f.fecha) campos.fecha = f.fecha;
    if (f.hora) campos.hora = f.hora;
    if (f.lugar) campos.lugar = f.lugar;
    if (tipo) campos.tipoInfraccion = tipo.valor;
    if (f.jurisdiccion) campos.organismo = f.jurisdiccion;
    if (monto != null) campos.monto = monto;
    if (f.fecha_limite_pago) campos.fechaLimitePago = f.fecha_limite_pago;
    if (est) campos.estado = est.valor;
    if (puntos != null) campos.puntos = puntos;
    if (f.fecha_pago) campos.fechaPago = f.fecha_pago;
    // Link al acta: al actualizar, si viene vacío se deja el que estaba (igual que las fechas).
    if (f.link_acta) campos.linkActa = String(f.link_acta).trim();
    if (chofer) campos.choferId = chofer.id;

    let m;
    if (nueva) {
      m = Object.assign({ id: ctx.nuevoId(), tipoInfraccion: 'otro', organismo: '', fechaLimitePago: '', estado: 'pendiente', choferId: '', puntos: 0, fechaPago: '', resultadoDescargo: '',
        recargo: 0, notas: '', descontada: false, descontadaDeposito: false, files: [] }, campos, { notas: extras, importada: ctx.hoy });
    } else {
      m = Object.assign({}, existente, campos, { notas: sumarNota(existente.notas, extras), actualizadaPorImportacion: ctx.hoy });
    }
    // Recargo igual que en el formulario: pagada después del vencimiento.
    m.recargo = (m.estado === 'pagada' && m.fechaPago && m.fechaLimitePago && m.fechaPago > m.fechaLimitePago) ? Math.round(m.monto * (+ctx.recargoPct || 0) / 100) : (m.estado === 'pagada' ? (+m.recargo || 0) : 0);
    if (nueva) plan.crear.push(m);
    else {
      const vacio = v => v == null || v === '' || v === 0 || v === false || (Array.isArray(v) && !v.length);
      const cambios = Object.keys(m).filter(k => k !== 'actualizadaPorImportacion' && JSON.stringify(m[k]) !== JSON.stringify(existente[k]) && !(vacio(m[k]) && vacio(existente[k])));
      if ((existente.descontada || existente.descontadaDeposito) && monto != null && monto !== +existente.monto) plan.avisos.push({ fila: f._fila, texto: 'el acta ' + acta + ' ya se le había descontado al chofer con el monto anterior: revisá el ajuste' });
      plan.actualizar.push({ antes: existente, despues: m, cambios, fila: f._fila });
    }
    if (descontar === 'deuda' && !m.descontada) plan.descuentos.push({ multaId: m.id, tipo: 'deuda' });
    if (descontar === 'deposito' && !m.descontadaDeposito) plan.descuentos.push({ multaId: m.id, tipo: 'deposito' });
  }
  return plan;
}

// CSV con las filas que no se pudieron importar, con una columna "motivo" al principio.
export function csvDeErrores(errores) {
  const cols = [...new Set(errores.flatMap(e => Object.keys(e.datos || {}).filter(k => k !== '_fila')))];
  const q = v => { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + [['fila', 'motivo'].concat(cols).join(',')].concat(errores.map(e => [e.fila, e.motivo].concat(cols.map(c => (e.datos || {})[c])).map(q).join(','))).join('\r\n');
}
