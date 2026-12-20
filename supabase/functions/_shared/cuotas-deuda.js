// "Cuotas / otras deudas" del chofer (aparte del alquiler). Una deuda puede tener cuotas:
// { monto (total), cuotas, frecuenciaCuotas: 'semanal' | 'mensual', fecha o vence (1ª cuota) }.
// Sin cuotas se debe todo desde que se carga (la fecha "vence" solo marca desde cuándo hay atraso).
// Con cuotas, solo cuentan las cuotas ya vencidas. Mismo archivo para la app y el portal del chofer.
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const desdeIso = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };

export const tieneCuotas = x => Math.floor(+x.cuotas || 0) > 1;
export function cuotasDeCargo(x) {
  const total = +x.monto || 0, n = Math.max(0, Math.floor(+x.cuotas || 0));
  const desde = x.vence || x.fecha || '';
  if (n <= 1 || !desde) return [{ fecha: desde, monto: total }];
  const valor = Math.round(total / n), out = [];
  for (let i = 0; i < n; i++) {
    const f = desdeIso(desde);
    if (x.frecuenciaCuotas === 'mensual') f.setMonth(f.getMonth() + i); else f.setDate(f.getDate() + 7 * i);
    out.push({ fecha: iso(f), monto: i === n - 1 ? total - valor * (n - 1) : valor, n: i + 1 });
  }
  return out;
}
export const vencidoDeCargo = (x, hoyIso) => (tieneCuotas(x) ? cuotasDeCargo(x).filter(q => q.fecha <= hoyIso).reduce((a, q) => a + q.monto, 0) : +x.monto || 0);
// Para el atraso: cada cuota vencida (o la deuda entera) con la fecha desde la que se debe.
export const itemsAtrasoCargo = (x, hoyIso) => (tieneCuotas(x) ? cuotasDeCargo(x).filter(q => q.fecha <= hoyIso).map(q => ({ desde: q.fecha, monto: q.monto })) : [{ desde: x.vence || x.fecha, monto: +x.monto || 0 }]);
