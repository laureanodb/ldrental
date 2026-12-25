// Aviso de km raros: compara el último tramo de km de cada auto con lo que hace
// normalmente (la mediana de sus tramos anteriores), con o sin GPS. Marca si hizo
// muchos más o muchos menos km de lo habitual, o si el kilometraje bajó (error de carga).
import { S } from '../state.js';
import { explicacion } from '../explicacion.js';
import { parse, days, fdate, esc } from '../utils.js';
import { openModal } from '../modal.js';
import { save } from '../data.js';
import { isContract } from '../calc.js';
import { isSnoozed } from '../snooze.js';
import { kmHistorialAjustado } from '../km.js';

const MIN_DIAS = 3; // tramos más cortos se juntan con el siguiente, para no comparar ruido
const fmt = n => Math.round(n).toLocaleString('es-AR');

// Tramos entre cargas: { desde, hasta, dias, km, porSemana }.
export function tramosKm(c) {
  const H = kmHistorialAjustado(c);
  const out = [];
  let ini = H[0];
  for (let i = 1; i < H.length; i++) {
    const h = H[i];
    if (+h.km < +ini.km) { out.push({ desde: ini, hasta: h, dias: days(parse(ini.fecha), parse(h.fecha)), km: +h.km - +ini.km, baja: true }); ini = h; continue; }
    const d = days(parse(ini.fecha), parse(h.fecha));
    if (d < MIN_DIAS && i < H.length - 1) continue;
    if (d <= 0) continue;
    out.push({ desde: ini, hasta: h, dias: d, km: +h.km - +ini.km, porSemana: (+h.km - +ini.km) / d * 7 });
    ini = h;
  }
  return out;
}
const mediana = L => { const s = L.slice().sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function kmRaro(c) {
  const T = tramosKm(c);
  if (!T.length) return null;
  const ult = T[T.length - 1];
  if (ult.baja) return { tipo: 'baja', ult, texto: 'El km bajó de ' + fmt(ult.desde.km) + ' a ' + fmt(ult.hasta.km) + ' (' + fdate(ult.hasta.fecha) + '). ¿Se cargó mal?' };
  if (ult.dias >= 2 && ult.porSemana > 5000) return { tipo: 'salto', ult, texto: 'Hizo ' + fmt(ult.km) + ' km en ' + ult.dias + ' días (' + fmt(ult.porSemana) + ' por semana). ¿Se cargó mal?' };
  const prev = T.slice(0, -1).filter(t => !t.baja && t.porSemana != null).slice(-8);
  if (prev.length < 2 || ult.dias < MIN_DIAS) return null;
  const normal = mediana(prev.map(t => t.porSemana));
  if (normal < 50) return null;
  if (ult.porSemana > normal * 1.8 && ult.porSemana - normal > 300)
    return { tipo: 'mucho', ult, normal, texto: fmt(ult.porSemana) + ' km por semana entre el ' + fdate(ult.desde.fecha) + ' y el ' + fdate(ult.hasta.fecha) + '; lo normal de este auto es ' + fmt(normal) + '.' };
  if (isContract(c) && c.choferId && ult.porSemana < normal * 0.4 && normal - ult.porSemana > 300)
    return { tipo: 'poco', ult, normal, texto: 'Solo ' + fmt(ult.porSemana) + ' km por semana entre el ' + fdate(ult.desde.fecha) + ' y el ' + fdate(ult.hasta.fecha) + '; lo normal de este auto es ' + fmt(normal) + '. ¿Está parado o no anda el odómetro?' };
  return null;
}

const SUB = { baja: 'Km que bajó', salto: 'Km imposible', mucho: 'Muchos más km que lo normal', poco: 'Muchos menos km que lo normal' };
export function alertasKmRaros() {
  return S.cars.filter(c => !c.vendido).map(c => {
    const r = kmRaro(c); if (!r) return null;
    const key = 'kmraro:' + c.id + ':' + r.ult.hasta.fecha;
    if (isSnoozed(key)) return null;
    return { who: c.patente || 'Auto', sub: SUB[r.tipo], kind: 'car', id: c.id, key, d: 8, cls: r.tipo === 'poco' ? 'soft' : 'warn', t: r.texto, accion: r.tipo === 'baja' || r.tipo === 'salto' ? "kmHistorialView('" + c.id + "')" : '' };
  }).filter(Boolean);
}

// ---------- Historial de km de un auto (para revisar y corregir lecturas) ----------
export function kmHistorialView(carId) {
  const c = S.cars.find(x => x.id === carId); if (!c) return;
  const H = (c.kmHistorial || []).map((h, i) => ({ h, i })).filter(x => x.h && x.h.fecha).sort((a, b) => a.h.fecha.localeCompare(b.h.fecha) || a.i - b.i);
  const A = kmHistorialAjustado(c);
  const filas = H.map((x, j) => {
    const prev = j ? H[j - 1].h : null;
    const dif = prev ? +x.h.km - +prev.km : null, dias = prev ? days(parse(prev.fecha), parse(x.h.fecha)) : null;
    const raro = prev && (dif < 0 || (dias >= 0 && dif / Math.max(1, dias) > 1000));
    return '<tr style="border-top:1px solid var(--line)"><td>' + fdate(x.h.fecha) + '</td><td style="text-align:right">' + fmt(x.h.km) + '</td>' +
      '<td style="text-align:right;color:' + (raro && !x.h.correccion ? 'var(--bad)' : 'var(--muted)') + '">' + (dif == null ? 'primera' : x.h.correccion ? 'corrección' : (dif >= 0 ? '+' : '') + fmt(dif) + ' en ' + dias + ' d') + '</td>' +
      '<td style="text-align:right;white-space:nowrap"><button class="btn sec sm" onclick="marcarCorreccionKm(\'' + c.id + '\',' + x.i + ')">' + (x.h.correccion ? 'No es corrección' : 'Es corrección') + '</button> ' +
      '<button class="btn danger sm" onclick="confirmDel(this,()=>borrarLecturaKm(\'' + c.id + '\',' + x.i + '))">Borrar</button></td></tr>';
  }).join('');
  const total = A.length > 1 ? A[A.length - 1].km - A[0].km : 0;
  const dTot = A.length > 1 ? days(parse(A[0].fecha), parse(A[A.length - 1].fecha)) : 0;
  openModal('<h3>Kilometraje · ' + esc(c.patente || '') + '</h3>' +
    explicacion('Cada vez que se carga el km queda una lectura. Si una lectura arregló un dato mal cargado, marcala como <b>corrección</b>: el km del auto no cambia, pero ese salto no cuenta como km recorridos. Si una lectura está mal, borrala.') +
    (A.length > 1 ? '<div class="card row between small" style="margin-bottom:10px"><span>Recorrido medido</span><b>' + fmt(total) + ' km en ' + dTot + ' días' + (dTot ? ' (' + fmt(total / dTot * 7) + ' por semana)' : '') + '</b></div>' : '') +
    (filas ? '<div style="overflow-x:auto"><table class="small" style="width:100%;border-collapse:collapse"><tr class="muted"><td>Fecha</td><td style="text-align:right">Km</td><td style="text-align:right">Diferencia</td><td></td></tr>' + filas + '</table></div>' : '<div class="small muted">Todavía no hay lecturas de km.</div>') +
    '<div class="row" style="margin-top:12px"><button class="btn sec grow" onclick="carForm(\'' + c.id + '\')">Ir a la ficha</button><button class="btn sec" onclick="closeModal()">Cerrar</button></div>');
}
async function cambiarLecturas(carId, fn) {
  const c = S.cars.find(x => x.id === carId); if (!c) return;
  const kmHistorial = fn((c.kmHistorial || []).slice());
  const ult = kmHistorial.filter(h => h && h.fecha && +h.km > 0).sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(-1)[0];
  if (await save('cars', Object.assign({}, c, { kmHistorial, km: ult ? ult.km : c.km }))) kmHistorialView(carId);
}
export function marcarCorreccionKm(carId, i) {
  return cambiarLecturas(carId, H => { H[i] = Object.assign({}, H[i], { correccion: !H[i].correccion }); return H; });
}
export function borrarLecturaKm(carId, i) {
  return cambiarLecturas(carId, H => H.filter((_, j) => j !== i));
}
