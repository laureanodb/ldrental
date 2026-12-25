// Seguro de un auto financiado: quién lo paga y, si lo paga Laureano, qué cuotas ya devolvió el chofer.
// Puro: lo usan la app (ficha e importación) y la rentabilidad (app y bot). No manda avisos ni guarda nada.
//
// Va dentro del auto, en dos campos (la aseguradora y la póliza son las de siempre: `aseguradora` y `polizaNumero`):
// - seguroFinanciado = { paga: 'laureano' | 'chofer', cobrar, inicio, titular, medioPago, anulaciones: [AAAA-MM-DD] }
//   `paga: 'chofer'` es el exceptuado. `inicio`: desde cuándo le corresponde el seguro al chofer.
// - seguroCuotas = [{ nro, mes, vencimiento, valor, estado, cobrar, devolucion, devueltoFecha, devueltoMedio, devueltoMonto,
//   comprobante, nota, choferId, aCargo, exceptuado }], una por `nro`.
//   `estado` es de la aseguradora: 'pagada' o 'cobrada' quiere decir que se la debitó a Laureano, no que el chofer pagó.
//   `choferId`, `aCargo` y `exceptuado` los pone `sellarCuotas` al guardar: si después cambia el comprador, dicen de quién
//   era cada cuota y con qué condiciones.
export const PAGA_SEGURO = [['laureano', 'Laureano'], ['chofer', 'Chofer (exceptuado)']];
export const ESTADOS_CUOTA = [['pendiente', 'Pendiente'], ['pagada', 'Pagada'], ['cobrada', 'Cobrada']];

const num = n => +n || 0;
const cent = n => Math.round(num(n) * 100) / 100;
const suma = (L, f) => cent(L.reduce((a, x) => a + num(f(x)), 0));
const esMes = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
const esFecha = f => {
  const t = String(f || ''), d = new Date(t + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};

export const cuotasSeguro = c => (Array.isArray(c && c.seguroCuotas) ? c.seguroCuotas.filter(q => q && q.nro) : []);
export const debitada = q => q.estado === 'pagada' || q.estado === 'cobrada';
export const devuelta = q => q.devolucion === 'devuelto';
export const fechaCuota = q => q.vencimiento || (q.mes ? q.mes + '-01' : '');
export const montoDevuelto = q => (q.devueltoMonto == null || q.devueltoMonto === '' ? num(q.valor) : num(q.devueltoMonto));

/* ---------- El número de cuota ---------- */
// "06" y 6 son la cuota 6; "6 PROP" y "6-proporcional" son "6-prop", la parte de la cuota 6 que le toca al chofer.
export const normCuota = s => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/-?prop(orcional)?$/, '-prop').replace(/^0+(?=\d)/, '');
export const esProporcional = q => /-prop$/.test(q.nro);
export const cuotaEntera = q => (esProporcional(q) ? q.nro.replace(/-prop$/, '') : '');

/* ---------- Qué le corresponde al chofer ---------- */
export function antesDelInicio(cfg, q) {
  if (!cfg || !cfg.inicio) return false;
  return q.vencimiento ? q.vencimiento < cfg.inicio : Boolean(q.mes) && q.mes < cfg.inicio.slice(0, 7);
}
// Una proporcional puede vencer antes del inicio: su valor ya es solo la parte del chofer.
const segunConfig = (cfg, q) => cfg.paga === 'laureano' && cfg.cobrar !== false && q.cobrar === true && (esProporcional(q) || !antesDelInicio(cfg, q));
const deEsteChofer = (c, q) => !q.choferId || q.choferId === (c.choferId || '');
export const aCargoDelChofer = (c, q) => (deEsteChofer(c, q) ? Boolean(c.seguroFinanciado) && segunConfig(c.seguroFinanciado, q) : Boolean(q.aCargo));
const loPagaElChofer = (c, q) => (deEsteChofer(c, q) ? !c.seguroFinanciado || c.seguroFinanciado.paga !== 'laureano' : Boolean(q.exceptuado));
// Las cuotas listas para guardar. Las de un comprador anterior quedan como estaban.
export const sellarCuotas = (c, cfg, cuotas) => cuotas.map(q => (deEsteChofer(c, q)
  ? Object.assign({}, q, { choferId: c.choferId || '', aCargo: segunConfig(cfg, q), exceptuado: cfg.paga === 'chofer' }) : q));
// Un traspaso sigue el mismo contrato: las cuotas pasan a quien lo continúa.
export const seguroAlTraspasar = (c, choferId) => (cuotasSeguro(c).length
  ? { seguroCuotas: cuotasSeguro(c).map(q => (deEsteChofer(c, q) ? Object.assign({}, q, { choferId }) : q)) } : {});

export const ordenarCuotas = L => L.slice().sort((a, b) => fechaCuota(a).localeCompare(fechaCuota(b)) || a.nro.localeCompare(b.nro, 'es', { numeric: true }));

/* Los totales de la ficha, o null si el auto no tiene estos datos. Cuenta lo que la aseguradora ya debitó (o el chofer ya
   devolvió); lo que falta debitar va aparte, en `sinDebitar`, porque todavía no hay nada para devolver.
   total = lo que valen esas cuotas; devuelto = lo que se cobró de verdad, que puede ser distinto (`diferencia`).
   `anteriores`: lo que quedó debiendo cada comprador anterior. */
export function resumenSeguro(c) {
  const cfg = c && c.seguroFinanciado;
  if (!cfg) return null;
  const cuotas = ordenarCuotas(cuotasSeguro(c)), suyas = cuotas.filter(q => deEsteChofer(c, q) && aCargoDelChofer(c, q));
  const cuentan = suyas.filter(q => debitada(q) || devuelta(q)), D = cuentan.filter(devuelta), P = cuentan.filter(q => !devuelta(q));
  const F = suyas.filter(q => !debitada(q) && !devuelta(q)), deAntes = new Map();
  cuotas.filter(q => !deEsteChofer(c, q) && aCargoDelChofer(c, q) && debitada(q) && !devuelta(q))
    .forEach(q => deAntes.set(q.choferId, cent((deAntes.get(q.choferId) || 0) + num(q.valor))));
  const devuelto = suma(D, montoDevuelto);
  return {
    exceptuado: cfg.paga === 'chofer', seCobra: cfg.paga === 'laureano' && cfg.cobrar !== false, cuotas, primera: suyas[0] || null,
    total: suma(cuentan, q => q.valor), devuelto, pendiente: suma(P, q => q.valor), nPendientes: P.length,
    diferencia: cent(devuelto - suma(D, q => q.valor)), sinDebitar: { n: F.length, monto: suma(F, q => q.valor) },
    anteriores: [...deAntes].map(([choferId, pendiente]) => ({ choferId, pendiente })),
  };
}

/* Para la rentabilidad: las cuotas que le debitaron a Laureano. `gasto` es lo que suma cada una: la proporcional no suma si
   también está la cuota entera, porque el débito fue uno solo. `sinDebito`: devueltas que la aseguradora no debitó. */
export function cuotasPagadas(c) {
  const L = cuotasSeguro(c).filter(q => !loPagaElChofer(c, q)), pagas = L.filter(debitada), nros = new Set(pagas.map(q => q.nro));
  return {
    cuotas: pagas.map(q => ({ q, gasto: nros.has(cuotaEntera(q)) ? 0 : num(q.valor), choferId: aCargoDelChofer(c, q) ? q.choferId || c.choferId || '' : '' })),
    sinDebito: L.filter(q => devuelta(q) && !debitada(q)),
  };
}

/* ---------- Validar ---------- */
// Un número de tarjeta entero: 13 a 19 cifras que cumplen el dígito de control (Luhn).
export function tieneTarjeta(texto) {
  return (String(texto || '').replace(/(\d)[ .-]+(?=\d)/g, '$1').match(/\d{13,19}/g) || []).some(n => {
    const s = [...n].reverse().reduce((a, d, i) => { const x = +d * (i % 2 ? 2 : 1); return a + (x > 9 ? x - 9 : x); }, 0);
    return s % 10 === 0;
  });
}
const TARJETA = 'parece un número de tarjeta entero: nunca lo cargues, alcanza con los últimos 4';
export function errorDeSeguro(cfg) {
  if (!PAGA_SEGURO.some(x => x[0] === cfg.paga)) return 'falta decir quién paga el seguro';
  if (cfg.inicio && !esFecha(cfg.inicio)) return 'la fecha de inicio de la financiación no es válida';
  if (cfg.paga === 'laureano' && cfg.cobrar !== false && !cfg.inicio) return 'falta la fecha de inicio de la financiación (desde cuándo le corresponde al chofer)';
  if ((cfg.anulaciones || []).some(f => !esFecha(f))) return 'hay una fecha de anulación que no es válida';
  if (/\d{5,}/.test(String(cfg.medioPago || '').replace(/[\s.-]/g, ''))) return 'en el medio de pago poné solo los últimos 4 números de la tarjeta, por ejemplo VISA 1234';
  if (tieneTarjeta(cfg.titular)) return 'el titular ' + TARJETA;
  return '';
}
export function errorDeCuota(q, hoy) {
  if (!q.nro) return 'falta el número de cuota';
  if (!esMes(q.mes)) return 'falta el mes de la cuota (AAAA-MM) o no es válido';
  if (q.vencimiento && !esFecha(q.vencimiento)) return 'el vencimiento no es una fecha válida';
  if (!(q.valor > 0 && Number.isFinite(q.valor))) return 'el valor tiene que ser mayor a 0';
  if (!ESTADOS_CUOTA.some(x => x[0] === q.estado)) return 'el estado según la aseguradora tiene que ser pagada, cobrada o pendiente';
  if (devuelta(q)) {
    if (!esFecha(q.devueltoFecha)) return 'falta la fecha en que el chofer la devolvió';
    if (q.devueltoFecha > hoy) return 'la fecha de devolución no puede ser futura';
    if (!(q.devueltoMonto > 0 && Number.isFinite(q.devueltoMonto))) return 'el monto cobrado tiene que ser mayor a 0';
  }
  if ([q.nro, q.nota, q.comprobante, q.devueltoMedio].some(tieneTarjeta)) return 'un texto de la cuota ' + TARJETA;
  return '';
}
