// Más → "Para corregir": la lista única de datos que faltan o no cierran (ver para-corregir.js). Solo lectura: cada
// fila tiene un botón a la pantalla donde se arregla o a la ficha. Las pantallas de siempre quedan enlazadas al pie.
import { S, ui } from '../state.js';
import { conExplicacion } from '../explicacion.js';
import { esc, fdate, iso, today } from '../utils.js';
import { de, derivadoDeVarias } from '../memo.js';
import { isAdmin, puedeModificarCobro, puedeRevisarDatos, puedeVer } from '../roles.js';
import { paraCorregir, NIVELES, nombreTema } from '../para-corregir.js';
import { avisosNuevos, cambiosDesdeRevision, contarAvisos, guardarRevision, leerRevision, nuevosDesde, revisadoHoy } from '../revision-diaria.js';
import { enPractica } from '../practica.js';
import { tarjetaCargaGuiada } from './carga-guiada-ui.js';
import { GRAVEDAD, PANTALLAS, MAXIMO, NOTAS, datosParaRevisar, abrirAviso } from './aviso-datos.js';
import { chipsFaltantes } from './completar-dato.js';

// La lista para el usuario actual. Se rehace solo si cambian los datos, el día o el rol (el Panel la pide en cada dibujo).
export function listaParaCorregir() {
  const puede = { revisar: puedeRevisarDatos(), admin: isAdmin() }, datos = datosParaRevisar();
  return derivadoDeVarias('paraCorregir', ['cars', 'drivers', 'payments', 'depositos', 'multas', 'gastos', 'mantenimientos'],
    [datos.hoy, puede.revisar, puede.admin, datos.gastos.length].join('|'), () => paraCorregir({ ...datos, puede }));
}

/* ---------- Revisión diaria (administrador) ---------- */
const conRevision = () => isAdmin() && !enPractica();
// La primera vez del día que se abre la app. Devuelve true si la hizo. Usa la lista que ya está en memoria.
export function revisionDiaria() {
  if (!conRevision() || revisadoHoy()) return false;
  guardarRevision(listaParaCorregir());
  return true;
}
// Un rato después de dibujar, para no demorar la apertura. Se redibuja solo si la pantalla abierta muestra el resultado.
let espera = null;
export function programarRevisionDiaria(dibujar) {
  cancelarRevisionDiaria();
  if (!S.ready || !conRevision() || revisadoHoy()) return;
  espera = setTimeout(() => {
    espera = null;
    if (S.user && S.ready && revisionDiaria() && (ui.tab === 'panel' || (ui.tab === 'mas' && ui.masView === 'paracorregir'))) dibujar();
  }, 1500);
}
export function cancelarRevisionDiaria() { clearTimeout(espera); espera = null; }

const cambian = n => (n ? n + (n === 1 ? ' cambia' : ' cambian') : 'ninguno cambia') + ' las cuentas de plata';
const nNuevos = n => n + (n === 1 ? ' aviso nuevo' : ' avisos nuevos');
function tarjetaRevision(L, r, nuevos) {
  const c = r.cuentas, ahora = contarAvisos(L), desde = ' desde la revisión del ' + fdate(nuevosDesde(r)), deHoy = r.fecha === iso(today());
  const novedad = nuevos.size ? nNuevos(nuevos.size) + desde + (nuevos.size === 1 ? ' (dice "Nuevo")' : ' (dicen "Nuevo")')
    : !r.anterior ? 'Es la primera revisión en este celular: desde la próxima se marcan los avisos nuevos.' : 'No hay avisos nuevos' + desde;
  const { sumados, yaNoEstan } = cambiosDesdeRevision(L, r), cual = deHoy ? 'la revisión de hoy' : 'la última revisión';
  const cambios = [
    sumados ? 'Después de ' + cual + (sumados === 1 ? ' se sumó 1' : ' se sumaron ' + sumados) + ', porque cambió algún dato o porque la app empezó a revisar algo más.' : '',
    yaNoEstan ? yaNoEstan + ' de los que había en ' + cual + (yaNoEstan === 1 ? ' ya no está.' : ' ya no están.') : '',
  ].filter(Boolean).join(' ');
  const revision = (deHoy ? 'Revisión de hoy' : 'Última revisión (' + fdate(r.fecha) + ')') + ': ' + c.corregir + ' para corregir, ' + cambian(c.plata);
  const distinto = ahora.corregir !== c.corregir || ahora.plata !== c.plata;
  // Si cambió desde la revisión, primero va lo de ahora: es el mismo número que se ve en Más y en Inicio.
  return '<div class="card small" id="pc_revision" style="margin-bottom:8px"><b>' + (distinto ? 'Ahora: ' + ahora.corregir + ' para corregir, ' + cambian(ahora.plata) : revision) + '</b>' +
    (distinto ? '<div>' + revision + '</div>' : '') + (cambios ? '<div>' + cambios + '</div>' : '') +
    (ahora.fichas ? '<div class="muted">Aparte, ' + ahora.fichas + (ahora.fichas === 1 ? ' ficha incompleta' : ' fichas incompletas') + '</div>' : '') +
    '<div class="muted">' + novedad + '</div></div>';
}

const boton = (texto, accion, sec) => '<button class="btn ' + (sec ? 'sec ' : '') + 'sm" onclick="' + accion + '">' + texto + '</button>';
function botones(x) {
  const ficha = abrirAviso(x), L = [];
  if (x.corrige && isAdmin()) L.push(boton(PANTALLAS[x.corrige][0], PANTALLAS[x.corrige][1]));
  if (x.tipo === 'notas' && puedeModificarCobro(de('payments', 'id', x.id)[0])) L.push(boton('Editar cobro', "editarCobroForm('" + esc(x.id) + "')"));
  if (ficha) L.push(boton(ficha.startsWith('car') ? 'Abrir auto' : ficha.startsWith('driver') ? 'Abrir chofer' : 'Abrir multa', ficha, true));
  // Sin auto ni chofer que abrir: a la lista donde está cargado.
  if (!L.length && x.entidad === 'payment' && puedeVer('cobros')) L.push(boton('Ir a Cobros', "go('cobros')", true));
  if (!L.length && x.entidad === 'multa' && puedeVer('multas')) L.push(boton('Ir a Multas', "goMas('multas')", true));
  if (!L.length && x.entidad === 'deposito') L.push(isAdmin() ? boton(...PANTALLAS.depositos) : boton('Ir a Choferes', "go('choferes')", true));
  return L.join('');
}
// Lo que falta en una ficha: cada dato es un botón para cargarlo ahí mismo.
const detalleFila = x => (x.datos && x.datos.length && x.id && (x.entidad === 'car' || x.entidad === 'driver')
  ? (x.tipo === 'sinseguro' ? esc(x.detalle) + '<br>' : 'Falta: ') + chipsFaltantes(x.entidad, x.id, x.datos)
  : esc(x.detalle));
function fila(x, nuevo) {
  const [cls, txt] = GRAVEDAD[x.gravedad], B = botones(x);
  return '<div class="small" style="padding:8px 0;border-top:1px solid var(--line)"><b>' + esc(x.titulo) + '</b>' + (x.nivel === 'completar' ? '' : ' <span class="badge ' + cls + '">' + txt + '</span>') + (nuevo ? ' <span class="badge b-warn">Nuevo</span>' : '') + '<br>' + detalleFila(x) +
    (x.corrige && !isAdmin() ? '<br><span class="muted">Se corrige en ' + PANTALLAS[x.corrige][0] + ' (lo hace un administrador)</span>' : '') +
    (B ? '<div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap">' + B + '</div>' : '') + '</div>';
}
// Los grupos largos arrancan plegados. Lo que el usuario abre o cierra se respeta cuando la pantalla se vuelve a dibujar.
function grupo(clave, titulo, G, nuevos) {
  const n = G.filter(x => nuevos.has(x)).length;
  const elegido = (ui.pcGrupos || {})[clave], abierto = elegido === undefined ? G.length <= 10 : elegido;
  return '<details class="card" style="margin-bottom:8px"' + (abierto ? ' open' : '') + ' ontoggle="(ui.pcGrupos=ui.pcGrupos||{})[\'' + clave + '\']=this.open"><summary style="cursor:pointer"><b>' + esc(titulo) + '</b> <span class="muted">(' + G.length + (n ? ' · ' + n + (n === 1 ? ' nuevo' : ' nuevos') : '') + ')</span></summary>' +
    (NOTAS[G[0].tipo] ? '<div class="small muted" style="padding:6px 0">' + NOTAS[G[0].tipo] + '</div>' : '') + G.slice(0, MAXIMO).map(x => fila(x, nuevos.has(x))).join('') +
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
  const L = listaParaCorregir(), revision = conRevision() ? leerRevision() : null, nuevos = avisosNuevos(L, revision);
  let h = conExplicacion('<span class="small muted">Cómo funciona</span>', 'Los datos que faltan o no cierran, con lo más importante primero. Esta pantalla solo muestra: el botón de cada fila te lleva a donde se corrige.');
  if (!puedeRevisarDatos()) h += conExplicacion('<span class="small muted">Qué ves con tu usuario</span>', 'Con tu usuario ves lo que falta en las fichas. Lo que no cierra en las cuentas lo ven el administrador y el operador.');
  if (revision) h += tarjetaRevision(L, revision, nuevos);
  h += tarjetaCargaGuiada();
  if (!L.length) h += '<div class="card small" style="color:var(--ok)">✓ No hay nada para corregir.</div>';
  NIVELES.forEach(([nivel, titulo]) => {
    const N = L.filter(x => x.nivel === nivel);
    if (!N.length) return;
    h += '<div class="sec-t">' + titulo + ' <span class="small muted" style="font-weight:400">(' + N.length + ')</span></div>';
    // Los temas ya vienen ordenados en la lista.
    [...new Set(N.map(x => x.tipo))].forEach(tipo => { h += grupo(nivel + '-' + tipo, nombreTema(tipo, nivel), N.filter(x => x.tipo === tipo), nuevos); });
  });
  return h + pantallasDeSiempre();
}

// La fila de "Para completar" del Panel y el número de "Para corregir" en Más: cuántos avisos hay, sin contar los
// datos sueltos que faltan en las fichas (casi siempre falta alguno: si es lo único, no hay fila, igual que antes).
export function resumenParaCorregir() {
  const L = listaParaCorregir(), { corregir: n, plata } = contarAvisos(L);
  if (!n) return null;
  const revision = conRevision() ? leerRevision() : null, nuevos = avisosNuevos(L, revision).size;
  const revisado = revision ? (revision.fecha === iso(today()) ? 'revisado hoy' : 'última revisión: ' + fdate(revision.fecha)) : '';
  return { n, titulo: n + (n === 1 ? ' dato para corregir' : ' datos para corregir'),
    afecta: plata ? plata + (plata === 1 ? ' afecta' : ' afectan') + ' la plata' : 'Ninguno afecta la plata', revisado,
    nuevos: nuevos ? nNuevos(nuevos) + ' desde el ' + fdate(nuevosDesde(revision)) : '' };
}
