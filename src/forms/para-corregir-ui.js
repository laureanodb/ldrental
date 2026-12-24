// Más → "Para corregir": la lista única de datos que faltan o no cierran (ver para-corregir.js). Solo lectura: cada
// fila tiene un botón a la pantalla donde se arregla o a la ficha. Las pantallas de siempre quedan enlazadas al pie.
import { ui } from '../state.js';
import { esc } from '../utils.js';
import { derivadoDeVarias } from '../memo.js';
import { isAdmin, puedeRevisarDatos, puedeVer } from '../roles.js';
import { paraCorregir, NIVELES, nombreTema } from '../para-corregir.js';
import { GRAVEDAD, PANTALLAS, MAXIMO, NOTAS, datosParaRevisar, abrirAviso } from './aviso-datos.js';

// La lista para el usuario actual. Se rehace solo si cambian los datos, el día o el rol (el Panel la pide en cada dibujo).
export function listaParaCorregir() {
  const puede = { revisar: puedeRevisarDatos(), admin: isAdmin() }, datos = datosParaRevisar();
  return derivadoDeVarias('paraCorregir', ['cars', 'drivers', 'payments', 'depositos', 'multas', 'gastos', 'mantenimientos'],
    [datos.hoy, puede.revisar, puede.admin, datos.gastos.length].join('|'), () => paraCorregir({ ...datos, puede }));
}

const boton = (texto, accion, sec) => '<button class="btn ' + (sec ? 'sec ' : '') + 'sm" onclick="' + accion + '">' + texto + '</button>';
function botones(x) {
  const ficha = abrirAviso(x), L = [];
  if (x.corrige && isAdmin()) L.push(boton(PANTALLAS[x.corrige][0], PANTALLAS[x.corrige][1]));
  if (ficha) L.push(boton(ficha.startsWith('car') ? 'Abrir auto' : ficha.startsWith('driver') ? 'Abrir chofer' : 'Abrir multa', ficha, true));
  // Sin auto ni chofer que abrir: a la lista donde está cargado.
  if (!L.length && x.entidad === 'payment' && puedeVer('cobros')) L.push(boton('Ir a Cobros', "go('cobros')", true));
  if (!L.length && x.entidad === 'multa' && puedeVer('multas')) L.push(boton('Ir a Multas', "goMas('multas')", true));
  if (!L.length && x.entidad === 'deposito') L.push(isAdmin() ? boton(...PANTALLAS.depositos) : boton('Ir a Choferes', "go('choferes')", true));
  return L.join('');
}
function fila(x) {
  const [cls, txt] = GRAVEDAD[x.gravedad], B = botones(x);
  return '<div class="small" style="padding:8px 0;border-top:1px solid var(--line)"><b>' + esc(x.titulo) + '</b>' + (x.nivel === 'completar' ? '' : ' <span class="badge ' + cls + '">' + txt + '</span>') + '<br>' + esc(x.detalle) +
    (x.corrige && !isAdmin() ? '<br><span class="muted">Se corrige en ' + PANTALLAS[x.corrige][0] + ' (lo hace un administrador)</span>' : '') +
    (B ? '<div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap">' + B + '</div>' : '') + '</div>';
}
// Los grupos largos arrancan plegados. Lo que el usuario abre o cierra se respeta cuando la pantalla se vuelve a dibujar.
function grupo(clave, titulo, G) {
  const elegido = (ui.pcGrupos || {})[clave], abierto = elegido === undefined ? G.length <= 10 : elegido;
  return '<details class="card" style="margin-bottom:8px"' + (abierto ? ' open' : '') + ' ontoggle="(ui.pcGrupos=ui.pcGrupos||{})[\'' + clave + '\']=this.open"><summary style="cursor:pointer"><b>' + esc(titulo) + '</b> <span class="muted">(' + G.length + ')</span></summary>' +
    (NOTAS[G[0].tipo] ? '<div class="small muted" style="padding:6px 0">' + NOTAS[G[0].tipo] + '</div>' : '') + G.slice(0, MAXIMO).map(fila).join('') +
    (G.length > MAXIMO ? '<div class="small muted" style="padding:8px 0">Se muestran ' + MAXIMO + ' de ' + G.length + '. Los demás aparecen a medida que se corrigen estos.</div>' : '') + '</details>';
}
function pantallasDeSiempre() {
  const L = [
    ...(puedeRevisarDatos() ? [['Revisar datos', 'revisarDatosView()']] : []),
    ...(isAdmin() ? [PANTALLAS.salud, PANTALLAS.tramos, PANTALLAS.depositos] : []),
    ['Datos que faltan cargar', 'datosFaltantesView()'],
  ];
  return '<div class="sec-t">Las pantallas de siempre</div><div class="row" style="gap:6px;flex-wrap:wrap">' + L.map(([t, a]) => boton(t, a, true)).join('') + '</div>';
}

export function viewParaCorregir() {
  const L = listaParaCorregir();
  let h = '<div class="small muted" style="margin-bottom:8px">Los datos que faltan o no cierran, con lo más importante primero. Esta pantalla solo muestra: el botón de cada fila te lleva a donde se corrige.</div>';
  if (!puedeRevisarDatos()) h += '<div class="small muted" style="margin-bottom:8px">Con tu usuario ves lo que falta en las fichas. Lo que no cierra en las cuentas lo ven el administrador y el operador.</div>';
  if (!L.length) h += '<div class="card small" style="color:var(--ok)">✓ No hay nada para corregir.</div>';
  NIVELES.forEach(([nivel, titulo]) => {
    const N = L.filter(x => x.nivel === nivel);
    if (!N.length) return;
    h += '<div class="sec-t">' + titulo + ' <span class="small muted" style="font-weight:400">(' + N.length + ')</span></div>';
    // Los temas ya vienen ordenados en la lista.
    [...new Set(N.map(x => x.tipo))].forEach(tipo => { h += grupo(nivel + '-' + tipo, nombreTema(tipo), N.filter(x => x.tipo === tipo)); });
  });
  return h + pantallasDeSiempre();
}

// La fila de "Para completar" del Panel: cuántos avisos hay, sin contar los datos sueltos que faltan en las fichas
// (casi siempre falta alguno: si es lo único, no hay fila, igual que antes).
export function resumenParaCorregir() {
  const L = listaParaCorregir(), n = L.filter(x => x.tipo !== 'fichas').length, plata = L.filter(x => x.nivel === 'plata').length;
  if (!n) return null;
  return { titulo: n + (n === 1 ? ' dato para corregir' : ' datos para corregir'),
    detalle: plata ? plata + (plata === 1 ? ' cambia' : ' cambian') + ' las cuentas de plata' : 'Ninguno cambia las cuentas de plata' };
}
