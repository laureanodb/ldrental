// Más → "Revisar datos" (administrador y operador). Solo lectura: lista las inconsistencias que encuentra
// revisar-datos.js y cada fila abre la ficha para corregirla a mano. No tiene botones que guarden ni borren.
import { S } from '../state.js';
import { esc, iso, today } from '../utils.js';
import { openModal, toast } from '../modal.js';
import { isAdmin, puedeRevisarDatos, puedeVer } from '../roles.js';
import { revisarDatos, TIPOS_REVISION } from '../revisar-datos.js';

const GRAVEDAD = { alta: ['b-bad', 'Corregir'], media: ['b-warn', 'Revisar'], baja: ['b-mute', 'Confirmar'] };
const PANTALLAS = { tramos: ['Revisar tramos', 'revisarTramosView()'], depositos: ['Revisar depósitos', 'revisarDepositosView()'] };
const MAXIMO = 200; // filas por grupo; si hay más, se avisa cuántas faltan

// Qué ficha abre cada fila ('' si el auto y el chofer ya no existen).
function abrir(x) {
  const auto = x.carId ? "carForm('" + esc(x.carId) + "')" : '', chofer = x.driverId ? "driverForm('" + esc(x.driverId) + "')" : '';
  if (x.entidad === 'multa' && x.carId && puedeVer('multas')) return "multaForm('" + esc(x.carId) + "','" + esc(x.id) + "')";
  // El saldo pasado a otras deudas y los movimientos de depósito están en la ficha del chofer.
  return x.entidad === 'deposito' || x.entidad === 'driver' || x.tipo === 'cierre' ? chofer || auto : auto || chofer;
}
function fila(x) {
  const ir = abrir(x), [cls, txt] = GRAVEDAD[x.gravedad];
  return '<div class="row between small' + (ir ? ' tap' : '') + '" style="padding:8px 0;border-top:1px solid var(--line);gap:8px"' + (ir ? ' onclick="' + ir + '"' : '') + '>' +
    '<span class="grow"><b>' + esc(x.titulo) + '</b> <span class="badge ' + cls + '">' + txt + '</span><br>' + esc(x.detalle) +
    (x.corrige ? '<br><span class="muted">Se corrige en ' + PANTALLAS[x.corrige][0] + (isAdmin() ? '' : ' (lo hace un administrador)') + '</span>' : '') + '</span>' +
    (ir ? '<span class="muted">›</span>' : '') + '</div>';
}

export function revisarDatosView() {
  if (!puedeRevisarDatos()) { toast('Tu usuario no tiene esta sección', 'error'); return; }
  const L = revisarDatos({ cars: S.cars, drivers: S.drivers, payments: S.payments, depositos: S.depositos, multas: S.multas,
    gastos: S.gastos.concat((S.pendientes || {}).gastos || []), mantenimientos: S.mantenimientos, hoy: iso(today()) });
  let h = '<h3>Revisar datos</h3>' +
    '<div class="small muted" style="margin-bottom:8px">Datos cargados que no cierran entre sí. Esta pantalla solo muestra: tocá una fila para abrir la ficha y corregirla a mano.</div>';
  if (!L.length) h += '<div class="card small" style="color:var(--ok)">✓ No se encontraron datos para revisar.</div>';
  else h += '<div class="small" style="margin-bottom:8px"><b>' + L.length + (L.length === 1 ? ' aviso' : ' avisos') + '</b></div>';
  TIPOS_REVISION.forEach(([tipo, titulo]) => {
    const G = L.filter(x => x.tipo === tipo);
    if (!G.length) return;
    const pantallas = isAdmin() ? [...new Set(G.map(x => x.corrige).filter(Boolean))].map(k => PANTALLAS[k]) : [];
    h += '<details class="card" style="margin-bottom:8px"' + (G.length <= 10 ? ' open' : '') + '><summary style="cursor:pointer"><b>' + esc(titulo) + '</b> <span class="muted">(' + G.length + ')</span></summary>' +
      pantallas.map(([n, fn]) => '<div class="small" style="padding:6px 0"><a class="tap" style="text-decoration:underline" onclick="' + fn + '">Abrir ' + n + '</a></div>').join('') +
      (tipo === 'fechas' ? '<div class="small muted" style="padding:6px 0">Acá las fechas van día/mes/año. En la ficha, el campo de fecha usa el formato del navegador: si está en inglés, muestra mes/día/año aunque el dato esté bien.</div>' : '') +
      (tipo === 'gastos' ? '<div class="small muted" style="padding:6px 0">Estos meses no tienen ni estimado ni recibo, así que no están en la rentabilidad. La app no los completa sola: cargá el recibo desde la ficha del auto, eligiendo el mes.</div>' : '') +
      G.slice(0, MAXIMO).map(fila).join('') +
      (G.length > MAXIMO ? '<div class="small muted" style="padding:8px 0">Se muestran ' + MAXIMO + ' de ' + G.length + '. Los demás aparecen a medida que se corrigen estos.</div>' : '') + '</details>';
  });
  h += '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>';
  openModal(h);
}
