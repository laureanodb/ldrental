// Aviso antes de guardar un gasto mucho más alto que lo habitual de ese auto en esa categoría. La regla está en
// supabase/functions/_shared/gasto-raro.js (la misma del bot); acá solo está lo que se muestra. Lo usan Agregar gasto,
// Caja chica y la aprobación de un gasto que pagó el chofer.
import { esc, money } from '../utils.js';
import { isAdmin } from '../roles.js';
import { settings } from '../settings.js';
import { modoConsultaActivo } from '../consulta.js';
import { cotizacionParaGuardar, cotizar } from '../dolar.js';
import { vigentes } from '../gastos-vigentes.js';
import { dosMonedas } from '../rentabilidad-ui.js';
import { gastoFueraDeLoNormal, textoGastoRaro } from '../../supabase/functions/_shared/gasto-raro.js';
import { mesCerradoDe } from '../../supabase/functions/_shared/mes-cerrado.js';

function buscar(g) {
  // Si el guardado se va a rechazar igual (modo consulta, mes cerrado), no pregunta: lo explica save().
  if (modoConsultaActivo() || (!isAdmin() && mesCerradoDe(settings.mesesCerrados, 'gastos', g))) return null;
  const c = cotizacionParaGuardar(g.fecha); // la misma con la que va a quedar guardado
  return gastoFueraDeLoNormal(vigentes(), c ? Object.assign({}, g, { cotizacionDia: c.valor }) : g, cotizar);
}
/* `g`: el gasto como se va a guardar. Devuelve si se guarda. Usa solo lo que ya está en el celular, así que anda sin
   conexión, y si algo falla o no se puede comparar devuelve true: el aviso nunca impide guardar. */
export function confirmarGastoRaro(g) {
  let texto = '';
  try {
    const r = buscar(g);
    if (r) texto = textoGastoRaro(r, dosMonedas(r.usd, r.ars));
  } catch (e) { console.log('No se pudo comparar el gasto:', String(e)); }
  const m = document.getElementById('modal2');
  if (!texto || !m) return Promise.resolve(true);
  return new Promise(resolve => {
    m.innerHTML = '<div class="scrim"></div><div class="sheet" role="alertdialog" aria-modal="true"><h3>¿Está bien el monto?</h3>' +
      '<div style="margin-bottom:12px">Vas a cargar <b>' + esc(money(g.costo)) + '</b>. ' + esc(texto) + ' ¿Guardarlo igual?</div>' +
      '<button class="btn block" id="gr_no" style="margin-bottom:8px">Revisar</button>' +
      '<button class="btn sec block" id="gr_si">Guardar igual</button></div>';
    m.classList.add('open');
    const fin = r => { m.classList.remove('open'); m.innerHTML = ''; resolve(r); };
    m.querySelector('#gr_no').onclick = () => fin(false);
    m.querySelector('#gr_si').onclick = () => fin(true);
  });
}
