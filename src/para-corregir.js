// "Para corregir": una sola lista con lo que antes estaba repartido en Revisar datos, Salud de los datos, Datos que
// faltan cargar, Revisar tramos y Revisar depósitos. Solo lectura y sin DOM. No tiene chequeos propios: junta los de
// revisarDatos (que ya trae tramos, depósitos y los estados de saludDeDatos), cierresSinDeuda, saludDeDatos y
// camposAuto/camposChofer (la licencia, en un tema propio), las fechas de GNC que faltan (gncSinFecha) y los cobros cuya
// nota no coincide con el concepto (notaContradice), saca lo repetido y ordena por importancia.
// Cada aviso es como los de revisarDatos, más `nivel` (ver NIVELES) y `corrige` también puede ser 'salud'.
import { iso, today, fdate, money, moneyUSD } from './utils.js';
import { conceptoCobro, notaContradice } from './nota-cobro.js';
import { revisarDatos, TIPOS_REVISION } from './revisar-datos.js';
import { cierresSinDeuda } from './deuda-cierre-viejo.js';
import { saludDeDatos } from './calc.js';
import { gncSinFecha } from './calc-auto.js';
import { camposAuto, camposChofer } from './forms/ficha-completa.js';

export const NIVELES = [
  ['plata', 'Cambia las cuentas de plata'],
  ['revisar', 'Para revisar o confirmar'],
  ['completar', 'Para completar'],
];
// En este orden se muestran los temas de un mismo nivel (primero los que tienen algo para corregir sí o sí).
const TEMAS = ['sindeuda', 'cierre', 'pagos', 'depositos', 'contratos', 'tramos', 'fechas', 'gastos', 'notas', 'faltaplata', 'sinseguro', 'gnc', 'licencia', 'fichas', 'tipeo'];
const NOMBRES = {
  sindeuda: 'Contratos cerrados sin anotar la deuda',
  faltaplata: 'Autos sin un dato que hace falta para las cuentas',
  sinseguro: 'Autos sin fecha de vencimiento del seguro',
  gnc: 'Autos a GNC sin la fecha de la oblea o de la prueba hidráulica',
  licencia: 'Choferes sin la foto o el vencimiento de la licencia',
  fichas: 'Fichas incompletas',
  notas: 'Cobros con una nota que no coincide con el concepto',
  tipeo: 'Posibles errores de tipeo',
};
// Los demás se llaman como en Revisar datos. Se busca al usarlo y no al cargar: los dos archivos se importan en círculo.
// Un tema puede estar en dos niveles a la vez: ahí cada grupo lleva su nombre, para no ver dos iguales.
const POR_NIVEL = {
  plata: { depositos: 'Depósitos que no cierran con el contrato', fechas: 'Fechas mal cargadas que cambian las cuentas' },
  revisar: {
    depositos: 'Depósitos para confirmar: sin contrato asignado o repetidos',
    tramos: 'Fechas de cada chofer con el auto, para confirmar',
    pagos: 'Cobros de pocos días antes del contrato, para confirmar',
    fechas: 'Vencimientos y otras fechas para revisar',
    gastos: 'Seguro y patente: meses para confirmar',
  },
};
export const nombreTema = (k, nivel) => (POR_NIVEL[nivel] || {})[k] || NOMBRES[k] || (TIPOS_REVISION.find(t => t[0] === k) || [k, k])[1];
const GRAVEDAD = { alta: 0, media: 1, baja: 2 };
const posTema = Object.fromEntries(TEMAS.map((t, i) => [t, i]));
const posNivel = Object.fromEntries(NIVELES.map((n, i) => [n[0], i]));

// Lo que hay que confirmar ("baja") no se mezcla con lo que cambia las cuentas. De las fechas, solo las de cobros,
// depósitos, contratos y compra (`plata`) mueven plata; un vencimiento mal cargado, no.
function nivelDe(x) {
  if (x.gravedad === 'baja') return 'revisar';
  if (x.tipo === 'fechas') return x.plata || x.entidad === 'payment' || x.entidad === 'deposito' ? 'plata' : 'revisar';
  return 'plata';
}

// Datos de la ficha del auto sin los que no se puede sacar bien la deuda o la rentabilidad.
const SEGURO_MES = 'Monto mensual del seguro', PATENTE_MES = 'Patente: monto mensual', SEGURO_VENCE = 'Vencimiento del seguro';
const DE_PLATA = ['Chofer', 'Monto semanal', 'Inicio del contrato', SEGURO_MES, PATENTE_MES, 'Costo de compra', 'Fecha de compra'];
// Lo de la licencia va en su propio aviso y no se repite en Fichas incompletas: [dato de camposChofer, cómo se muestra].
const LICENCIA = [['Licencia (copia)', 'Foto de la licencia'], ['Vencimiento de la licencia', 'Vencimiento de la licencia']];
const faltantes = L => L.filter(x => !x[1]).map(x => x[0]);

// Las listas tienen que ser las de S (saludDeDatos y los depósitos las leen de ahí).
// puede: { revisar, admin } — qué pantallas de origen ve el usuario. Lo que falta en las fichas lo ven todos.
export function paraCorregir({ cars = [], drivers = [], payments = [], puede = {}, hoy = iso(today()), ...resto } = {}) {
  const out = [], salud = saludDeDatos();
  if (puede.revisar) revisarDatos({ cars, drivers, payments, hoy, ...resto, completo: Boolean(puede.admin) }).forEach(x => out.push(Object.assign({}, x, { nivel: nivelDe(x) })));

  if (puede.revisar) {
    const autos = new Map(cars.map(c => [c.id, c])), choferes = new Map(drivers.map(d => [d.id, d]));
    payments.forEach(p => {
      const dice = notaContradice(p); if (!dice) return;
      const c = autos.get(p.carId), d = choferes.get(p.choferId);
      out.push({ tipo: 'notas', nivel: 'revisar', gravedad: 'baja', entidad: 'payment', id: p.id, titulo: [(c && c.patente) || 'Cobro', d && d.nombre].filter(Boolean).join(' · '),
        detalle: 'Cobro de ' + (p.tipo === 'cuota' ? moneyUSD : money)(p.monto) + ' del ' + fdate(p.fecha) + ': el concepto es ' + conceptoCobro(p) + ' y la nota dice "' + dice + '"',
        ...(c ? { carId: c.id } : {}), ...(d ? { driverId: d.id } : {}) });
    });
  }

  if (puede.admin) {
    cars.forEach(c => cierresSinDeuda(c, { payments, drivers }).forEach(x => {
      const motivo = x.cuenta.motivo;
      out.push({ tipo: 'sindeuda', nivel: 'plata', gravedad: motivo ? 'media' : 'alta', entidad: 'car', id: c.id, titulo: (c.patente || 'Auto') + ' · ' + x.nombre,
        detalle: 'Contrato cerrado el ' + fdate(x.hasta) + ' sin anotar lo que debía: ' + (motivo ? 'no se puede calcular (' + motivo + ')' : money(x.cuenta.deuda) + '. En Revisar tramos se anota con "Anotar esta deuda"'),
        carId: c.id, ...(x.driver ? { driverId: x.driver.id } : {}), corrige: 'tramos' });
    }));
    salud.filter(x => x.tipo === 'texto').forEach(x => {
      const [titulo, ...d] = x.texto.split(': ');
      out.push({ tipo: 'tipeo', nivel: 'completar', gravedad: 'baja', entidad: 'car', id: x.id, titulo, detalle: d.join(': '), carId: x.id, corrige: 'salud' });
    });
  }

  // Lo que falta en las fichas. Los montos de seguro y patente cuentan para la plata según Salud de los datos
  // (que no los pide en un auto de baja).
  const pideGastoFijo = new Set(salud.filter(x => x.grupo === 'gastofijo').map(x => x.id));
  const pideVencimiento = new Set(salud.filter(x => x.grupo === 'sinseguro').map(x => x.id));
  cars.filter(c => !c.vendido).forEach(c => {
    let F = faltantes(camposAuto(c));
    // Si ya está el aviso del contrato sin chofer, sin monto o sin inicio, no se repite acá.
    if (puede.revisar) F = F.filter(n => n !== 'Chofer' && !(c.choferId && (n === 'Monto semanal' || n === 'Inicio del contrato')));
    const plata = F.filter(n => DE_PLATA.includes(n) && ((n !== SEGURO_MES && n !== PATENTE_MES) || pideGastoFijo.has(c.id)));
    const vence = pideVencimiento.has(c.id) && F.includes(SEGURO_VENCE);
    const otros = F.filter(n => !plata.includes(n) && !(vence && n === SEGURO_VENCE));
    const base = { entidad: 'car', id: c.id, titulo: c.patente || 'Auto sin patente', carId: c.id };
    if (plata.length) out.push({ ...base, tipo: 'faltaplata', nivel: 'plata', gravedad: 'media', faltan: plata.length, datos: plata, detalle: 'Falta: ' + plata.join(' · ') });
    if (vence) out.push({ ...base, tipo: 'sinseguro', nivel: 'revisar', gravedad: 'media', datos: [SEGURO_VENCE], detalle: 'Sin la fecha no hay aviso cuando vence' });
    // No está en camposAuto: va solo acá, como aviso propio, para que no se pierda entre los datos sueltos de la ficha.
    const gnc = gncSinFecha(c);
    if (gnc.length) out.push({ ...base, tipo: 'gnc', nivel: 'revisar', gravedad: 'media', faltan: gnc.length, datos: gnc, detalle: 'Falta: ' + gnc.join(' · ') });
    if (otros.length) out.push({ ...base, tipo: 'fichas', nivel: 'completar', gravedad: 'baja', faltan: otros.length, datos: otros, detalle: 'Falta: ' + otros.join(' · ') });
  });
  drivers.filter(d => !d.inactivo && !d.prospecto).forEach(d => {
    const todo = faltantes(camposChofer(d)), F = todo.filter(n => !LICENCIA.some(l => l[0] === n));
    const lic = LICENCIA.filter(l => todo.includes(l[0])).map(l => l[1]);
    const base = { entidad: 'driver', id: d.id, titulo: d.nombre || 'Chofer sin nombre', driverId: d.id };
    if (lic.length) out.push({ ...base, tipo: 'licencia', nivel: 'revisar', gravedad: 'media', faltan: lic.length, datos: lic, detalle: 'Falta: ' + lic.join(' · ') });
    if (F.length) out.push({ ...base, tipo: 'fichas', nivel: 'completar', gravedad: 'baja', faltan: F.length, datos: F, detalle: 'Falta: ' + F.join(' · ') });
  });

  return ordenar(sinRepetir(out));
}

function sinRepetir(L) {
  const vistos = new Set();
  return L.filter(x => { const k = JSON.stringify([x.tipo, x.entidad, x.id, x.titulo, x.detalle]); if (vistos.has(k)) return false; vistos.add(k); return true; });
}
// Nivel → tema (primero el que tiene lo más grave) → gravedad → nombre. Los de un mismo tema quedan juntos.
function ordenar(L) {
  const peor = {}, k = x => x.nivel + '|' + x.tipo;
  L.forEach(x => { peor[k(x)] = Math.min(peor[k(x)] ?? 9, GRAVEDAD[x.gravedad]); });
  return L.sort((a, b) => posNivel[a.nivel] - posNivel[b.nivel] || peor[k(a)] - peor[k(b)] || posTema[a.tipo] - posTema[b.tipo] ||
    GRAVEDAD[a.gravedad] - GRAVEDAD[b.gravedad] || (b.faltan || 0) - (a.faltan || 0) || a.titulo.localeCompare(b.titulo) || a.detalle.localeCompare(b.detalle));
}
