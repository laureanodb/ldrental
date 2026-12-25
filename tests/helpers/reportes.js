// Reportes dibuja una pestaña por vez: esto junta las cinco, para mirar todas las secciones. Deja elegida la que estaba.
import { ui } from '../../src/state.js';
import { PESTANAS_REPORTES, viewReportes } from '../../src/views/reportes.js';

export function reportesCompleto() {
  const antes = ui.repTab;
  try { return PESTANAS_REPORTES.map(([k]) => { ui.repTab = k; return viewReportes(); }).join(''); }
  finally { ui.repTab = antes; }
}
