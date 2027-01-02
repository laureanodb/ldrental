// Ayuda en cada pantalla (botón "?") y glosario de términos.
// Las pantallas se reconocen por la pestaña o por el título de la ventana.
import { ui } from './state.js';
import { esc } from './utils.js';
import { openModal } from './modal.js';
import { VISTAS_MAS } from './rutas.js';
import { canVerFinanzas } from './roles.js';

const PESTANAS = {
  panel: 'El resumen del día: cuánto te deben, quién está atrasado, qué vence pronto y qué conviene hacer hoy. "Cobrado" del mes se compara con los mismos días del mes anterior. "Esta semana" va de lunes a domingo: si empezó el mes anterior, incluye cobros de ese mes. En "Cobranza por auto" (en la compu), "Semana pagada" es solo por esta semana; "Debe de antes" es lo que quedó de las anteriores. Tocá cualquier tarjeta para ir al detalle.',
  autos: 'Todos los autos de la flota. Tocá uno para ver su ficha: chofer, contrato, deuda, papeles, seguro, mantenimiento, daños y actas. Arriba filtrás por estado (alquilado, financiado, disponible, en taller, con deuda) y con Exportar bajás lo que ves en Excel o CSV. "Cumplimiento 3/5" aparece solo si falta algo: pasá el mouse para ver qué.',
  choferes: 'Los choferes activos, los dados de baja y los postulantes. Arriba filtrás por estado (con deuda, en riesgo, al día, sin auto, papeles incompletos, inactivos, prospectos) y con Exportar bajás la lista. Cada chofer muestra solo su etiqueta más importante; las demás se ven al pasar el mouse por "+N más" o en su ficha. Tocá uno para ver cuánto debe, sus últimos movimientos y sus datos; con "Editar" cambiás la ficha, mandás su link del portal o lo liquidás.',
  cobros: 'Lo que pagó cada chofer en la semana. "Registrar cobro" anota un pago; si te equivocás, lo podés editar (nota, fecha, monto, método y concepto) o borrar desde la lista, y queda registrado quién lo hizo. Lo hacen el administrador y, solo con los cobros de los últimos días, el supervisor. Si el cobro está atado a otra cosa (depósito, multas, factura, contrato cerrado o cobro repartido), puede que el monto o el concepto no se cambien: ahí mismo te dice por qué. Cada cobro muestra por separado el concepto, el medio y la nota; si la nota nombra otra cosa que el concepto, dice "Para revisar". "Marcar como depositados" (administrador y, con los cobros de los últimos días, supervisor) marca varios cobros a la vez.',
  venc: 'Tres pestañas: Documentación (VTV, seguro, patente, licencias y demás papeles), Pagos (cuotas y alquileres) y Otros avisos (mantenimiento, portal, tareas). Rojo es vencido, amarillo vence hoy o en 30 días o menos y verde es más adelante. El número de cada pestaña cuenta lo rojo y lo amarillo; el del menú, solo lo urgente. Filtrá por auto o chofer, y elegí varios avisos para marcarlos resueltos, posponerlos o ponerlos en trámite. Las multas están en su sección.',
  mas: 'Arriba, lo de todos los días: cobros, gastos, multas, seguros, reportes y ajustes. Lo demás está en grupos cerrados: tocá el nombre para abrirlos, o escribí lo que buscás arriba de todo.',
  'mas/mantenimiento': 'Services y arreglos de cada auto. La app avisa cuándo toca el próximo según los km o la fecha del plan de mantenimiento.',
  'mas/multas': 'Arriba, el total adeudado: las pendientes y las vencidas, sin las que están en descargo. Abajo, las multas agrupadas por auto con su subtotal, estado, tipo y responsable. "A cargo del chofer" muestra las que tienen un chofer asignado. Buscás por patente, acta o chofer; tildás varias y las marcás como pagadas de una vez; con Exportar bajás lo que ves. Las pendientes de hace más de un año aparecen con borde rojo. Si fue del chofer, podés descontársela de la cuenta o del depósito.',
  'mas/siniestros': 'Choques y robos: denuncia, fotos, presupuestos y quién paga. Desde acá armás la denuncia al seguro.',
  'mas/stock': 'Pañol: repuestos, insumos y herramientas. Cada uso descuenta del stock y avisa cuando hay que comprar.',
  'mas/reportes': 'Cinco pestañas: Plata (lo que entra, lo que sale y lo que se espera), Autos, Choferes, Gastos y Mes (comparar meses, años o fechas).',
  'mas/resultadomes': 'Mes por mes: lo que entró, lo que salió en gastos de los autos, los gastos generales aparte y lo que quedó. Tocá un número para ver los cobros y gastos que lo forman. Es solo para mirar.',
  'mas/depositos': 'La plata de los choferes que tenés guardada, contrato por contrato: lo acordado, lo cobrado, lo que se aplicó a deudas o daños, lo que se devolvió y lo que queda. El total es el mismo de Inicio, Reportes y Patrimonio. Los depósitos de un chofer que ya no está en la app, o sin chofer, van aparte y no suman. Tocá un número para ver los movimientos. Es solo para mirar.',
  'mas/ajustes': 'Datos de la empresa (nombre, logo, CUIT, teléfono), datos de pago, dólar y preferencias de la app. Cambiá lo que quieras y tocá "Guardar cambios" en la barra de abajo: guarda todo junto. Si te vas sin guardar, la app te pregunta.',
  'mas/backup': 'Descargá una copia de todo y guardala en un lugar seguro. Para restaurar, primero probá la copia: te dice qué cambiaría sin tocar nada.',
  'mas/paracorregir': 'Acá ves los datos que faltan o no coinciden entre sí, agrupados por tema. Primero están los que cambian las cuentas de plata; después, los que tenés que revisar o confirmar, y al final, los datos que faltan completar. Tocá el nombre de un grupo para abrirlo o cerrarlo. Esta pantalla no cambia nada: usá los botones de cada aviso para abrir el auto, el chofer o la pantalla donde se corrige. Cuando lo arreglás, el aviso desaparece. La etiqueta "Nuevo" marca los avisos que aparecieron desde la revisión anterior.',
  'mas/tablero': 'Cómo le fue a cada auto en los últimos 7 días: lo que cobraste, los gastos y lo que quedó. Arriba ves la ganancia neta; los autos financiados se muestran aparte. Podés ordenar por ganancia (primero los que menos dejan), por lo cobrado o por la deuda. Tocá un auto para abrir su ficha o Cobrar si debe plata.',
  'mas/saluddatos': 'Los datos de autos y choferes que faltan o no coinciden, por ejemplo un auto cuyo estado no coincide con su chofer, o un seguro sin fecha de vencimiento. Tocá un aviso para abrir la ficha y completarlo. Si la app encuentra un posible error de escritura en los datos de un auto, no cambia nada hasta que toques Corregir. Los vencimientos están en su propia sección.',
  'mas/google': 'Conectá tu cuenta de Google para pasar los vencimientos a Google Calendar, exportar los cobros y las multas a Google Sheets o guardar una copia de seguridad en Google Drive. Arriba ves si la cuenta está conectada.',
  'mas/cruce': 'Compará la plata que entró a Mercado Pago o al banco con los cobros registrados en la app. Elegí el archivo del resumen (Excel, CSV o PDF) y de dónde vino la plata. La app te muestra qué cobros coinciden, qué plata entró y falta registrar, y qué cobros registrados no aparecen en el resumen. Los movimientos del archivo no quedan guardados: se olvidan al cerrar la sesión.',
  'mas/segurosflota': 'El seguro de todos los autos en una sola lista: aseguradora, número de póliza, vencimiento y si cubre el uso en aplicaciones. Primero aparecen los vencidos, después los que no tienen fecha y los que vencen en los próximos 30 días. Usá los filtros para ver solo algunos, y tocá un auto para cargar o actualizar su seguro.',
};

// Por título de la ventana (empieza con…). El primero que coincide gana.
const VENTANAS = [
  ['Acta de', 'Completala con el chofer al lado cuando le entregás o te devuelve el auto. Firman los dos en la pantalla y queda un PDF numerado en los archivos del auto. En la devolución se compara con la entrega: km hechos y daños nuevos. Si el chofer no está, marcá que la firma desde su portal: cuando firme, generás el PDF desde la ficha del auto.'],
  ['Auto', 'La ficha del auto. Arriba ves si debe algo; en las pestañas, el contrato, los papeles, el seguro, el mantenimiento y los archivos. Los cambios de monto o de chofer quedan en el historial.'],
  ['Nuevo auto', 'Cargá lo básico para crear el auto. Si tenés el título, la app puede leerlo y completar los datos sola.'],
  ['Chofer', 'La ficha del chofer. Primero se abre para mirar: cuánto debe, los últimos movimientos y los datos principales. Si figura con dos autos al mismo tiempo, o la fecha de ingreso es posterior a su primer auto, te avisa arriba. Con "Editar" pasás a la ficha completa: datos, documentos, su link del portal, depósitos, sanciones, historial y la liquidación. En modo consulta, o con el rol Solo lectura, la ficha completa se puede ver pero no cambiar.'],
  ['Nuevo chofer', 'Cargá nombre, teléfono y DNI. El teléfono se pasa solo al formato de WhatsApp.'],
  ['Registrar cobro', 'Anotá lo que pagó el chofer. Escribí el monto como quieras: "360.000" o "360000" es lo mismo. El recibo sale numerado.'],
  ['Cobro', 'Anotá lo que pagó el chofer. Escribí el monto como quieras: "360.000" o "360000" es lo mismo. El recibo sale numerado.'],
  ['Cuenta corriente', 'Todo lo que debe el chofer, separado por concepto. Si no puede pagar todo junto, armale un plan de pagos.'],
  ['Ajustar deuda', 'Para corregir la deuda calculada: un monto positivo la baja (descuento, condonación), uno negativo la sube (cargo extra). Queda registrado y le avisa al administrador.'],
  ['Caja chica', 'La plata que le das a alguien del equipo para gastos del día. Cada gasto con su ticket queda también como gasto normal.'],
  ['Cierre de mes', 'Cuando cerrás un mes, nadie puede cambiar cobros ni gastos de ese mes salvo el administrador, y si lo hace queda registrado. Así los números del mes no se mueven.'],
  ['Nuevo mantenimiento', 'Anotá el service o el arreglo. Con la foto de la factura, la app completa los datos sola.'],
  ['Mantenimiento', 'Anotá el service o el arreglo. Con la foto de la factura, la app completa los datos sola.'],
  ['Importar multas', 'Elegí un CSV con una multa por fila. Antes de guardar ves cuántas se crean, cuántas se actualizan (mismo número de acta) y cuáles tienen error y por qué. Las que tienen error se saltean y las podés bajar para corregirlas.'],
  ['Multa', 'Los datos de la multa y su estado. Si fue del chofer, podés descontársela de la cuenta o del depósito.'],
  ['Nuevo daño', 'Marcá dónde está el daño, qué tipo es y sacale una foto.'],
  ['Renovar contrato', 'Arma un contrato nuevo para el mismo chofer, con el monto y la fecha que elijas.'],
  ['Nueva multa', 'Cargá el acta. Si es del chofer, después la podés descontar de su cuenta.'],
  ['Nuevo gasto', 'Gasto de un auto o general. Si tenés la factura, sacale una foto: la app lee el monto y el proveedor.'],
  ['Gasto', 'Gasto de un auto o general. Si tenés la factura, sacale una foto: la app lee el monto y el proveedor.'],
  ['Restaurar copia', 'Antes de restaurar, tocá "Probar la copia": te dice qué se agregaría y qué se reemplazaría, sin cambiar nada.'],
  ['Portal del chofer', 'Cómo ve el chofer su portal: color, horario de atención, términos de uso y cuánto duran los links.'],
  ['Usuarios', 'Quién usa la app y con qué permisos. Administrador: todo. Supervisor: casi todo, sin administración. Empleado: carga y consulta, sin borrar ni ver finanzas. Si la app no puede leer tu rol, te avisa arriba y no muestra las opciones de administración hasta que lo pueda leer (tocá Reintentar).'],
  ['Auditoría', 'Todo lo que se guardó o borró, quién y cuándo. Sirve para encontrar errores de carga.'],
  ['Errores de la app', 'Si algo falló en el celular de alguien, aparece acá con el detalle técnico. Pasáselo a quien mantiene la app. Para enterarte en el momento, un administrador puede encender "Avisarme cuando algo falla" en Más → Ajustes; les llega a los administradores con las notificaciones push activadas. Lo que le falla a un usuario que no es administrador queda acá, sin aviso.'],
  ['Cargas del bot que fallaron', 'Lo que alguien le mandó al bot de WhatsApp y no se pudo procesar: quién, qué mandó y qué error dio. Cargalo a mano si hace falta y marcalo como resuelto. Marcarlo no carga ni cambia ningún dato.'],
  ['Contrato', 'Arma el contrato con los datos del auto y el chofer. Puede firmarse en el celular o mandarse para firmar a distancia.'],
  ['Simulador', 'Probá distintos plazos y anticipos antes de ofrecer una financiación. Lo podés compartir por WhatsApp o en PDF.'],
  ['Calculadora', 'Compará si conviene alquilar o financiar un auto, con tus números.'],
  ['Mensaje a todos', 'Escribís una vez y se arma un WhatsApp para cada chofer, con su nombre, patente y deuda. Se mandan de a uno.'],
  ['Bienvenida', 'El mensaje para el chofer nuevo: link del portal, monto, día de cobro y reglas.'],
  ['Daños', 'Marcá en el dibujo dónde está cada golpe o rayón, con foto. Queda con la fecha y el chofer que tenía el auto.'],
  ['Glosario', 'Qué significa cada palabra de la app.'],
];

export const GLOSARIO = [
  ['Alquiler semanal', 'Lo que paga el chofer por semana por usar el auto. Se paga los miércoles por la semana que pasó: cada miércoles vence una semana (la primera, por los días desde el inicio).'],
  ['Recargo por pago tardío', 'Monto que se le puede cobrar al chofer cuando paga después del miércoles. No se suma solo: se carga solo si decidís cobrarlo (en el Cobro repartido o en Cargar deuda). El monto sugerido se cambia en Ajustes.'],
  ['Financiado', 'Auto que el chofer va pagando en cuotas hasta quedárselo. Tiene saldo pendiente y cantidad de cuotas.'],
  ['Deuda', 'Lo que corresponde pagar hasta hoy, menos lo pagado y los ajustes. Nunca es negativa.'],
  ['Deuda inicial', 'Lo que el chofer ya debía cuando empezaste a usar la app. Se suma desde el primer día.'],
  ['Ajuste de deuda', 'Corrección manual de la deuda (descuento o cargo extra). Queda registrado.'],
  ['Semanas de atraso', 'Deuda dividida por el alquiler semanal. "1,5 semanas" es una semana y media sin pagar.'],
  ['Depósito / garantía', 'Plata que deja el chofer al empezar. Se devuelve al final, menos lo que deba o los daños.'],
  ['Semana adelantada', 'Una semana que el chofer deja al empezar, como garantía. No baja la deuda de cada semana: se usa al devolver el auto, en el saldo final.'],
  ['Cuenta corriente', 'El detalle de todo lo que debe un chofer: alquiler, multas, seguro, daños, planes de pago.'],
  ['Plan de pagos', 'Acuerdo para pagar una deuda en partes. Cada cuota se suma a lo que debe por semana.'],
  ['Liquidación', 'El cierre de cuentas con un chofer que se va: deuda, depósito, descuentos y saldo final.'],
  ['Caja chica', 'Plata entregada a alguien del equipo para gastos chicos. Su saldo = lo entregado − lo gastado − lo devuelto.'],
  ['Cierre de mes', 'Bloqueo de los números de un mes para que no cambien después.'],
  ['Cambio sensible', 'Un cambio que conviene revisar: pago borrado, monto modificado, descuento a favor del chofer. Aparece en Alertas.'],
  ['Portal del chofer', 'Página que ve cada chofer con su link: cuánto debe, sus pagos, papeles y avisos.'],
  ['Link del portal', 'Dirección personal del chofer para entrar al portal. Si lo das de baja, deja de funcionar.'],
  ['Acta de entrega / devolución', 'Documento firmado por los dos al entregar o recibir el auto: km, combustible, elementos y daños.'],
  ['VTV', 'Verificación técnica vehicular. Vence cada uno o dos años según la antigüedad del auto.'],
  ['Cédula', 'La tarjeta (verde o azul) que habilita a manejar el auto.'],
  ['Prueba hidráulica / oblea GNC', 'Controles obligatorios del equipo de gas. Sin oblea vigente no se puede cargar GNC.'],
  ['Orden de trabajo (OT)', 'Un trabajo del taller propio: tareas, repuestos, horas y fotos.'],
  ['Pañol', 'El depósito de repuestos, insumos y herramientas.'],
  ['Autoseguro', 'Fondo propio para cubrir daños chicos sin usar el seguro.'],
  ['Rentabilidad', 'Lo que dejó un auto desde que lo compraste: alquileres más lo recuperado del chofer (multas, daños), menos gastos, mantenimiento, repuestos del pañol, siniestros, seguro y multas a cargo tuyo.'],
  ['Copia de seguridad', 'Archivo con todos los datos. Guardalo en un lugar seguro; sirve para recuperar todo si pasa algo.'],
  ['Modo práctica', 'La app con datos de ejemplo para aprender. Nada se guarda.'],
  ['Modo solo consulta', 'Bloquea los cambios por un rato, por ejemplo para mostrar la app sin riesgo.'],
  ['Supervisor', 'Usuario que puede casi todo menos administrar usuarios y ajustes.'],
];

export function textoAyudaPantalla() {
  if (ui.tab === 'mas' && ui.masView && VISTAS_MAS.includes(ui.masView)) {
    // Sin permiso para ver esa pantalla, se muestra el menú de Más.
    if (['cruce', 'depositos', 'resultadomes'].includes(ui.masView) && !canVerFinanzas()) return PESTANAS.mas;
    return PESTANAS['mas/' + ui.masView] || '';
  }
  return PESTANAS[ui.tab === 'mas' ? 'mas' : ui.tab] || '';
}
export function ayudaPantalla() {
  const t = textoAyudaPantalla();
  openModal('<h3>Ayuda</h3><p>' + esc(t || 'Esta pantalla todavía no tiene ayuda escrita.') + '</p>' +
    '<div class="row" style="gap:8px"><button class="btn sec grow" onclick="glosarioView()">Glosario</button><button class="btn sec grow" onclick="closeModal();recorridoApp(true)">Recorrido por la app</button></div>' +
    '<button class="btn block" style="margin-top:8px" onclick="closeModal()">Entendido</button>');
}
// Agrega el botón "?" al título de la ventana si hay ayuda para ella.
export function ponerAyudaVentana(raiz) {
  const h = raiz && raiz.querySelector('.sheet h3');
  if (!h || h.querySelector('.ayuda-btn')) return;
  const titulo = h.dataset.ayuda || h.textContent.trim();
  const e = VENTANAS.find(([k]) => titulo === k || titulo.startsWith(k + ' ') || titulo.startsWith(k + ':'));
  // Si la ventana empieza con una explicación plegada, queda un solo "?" (al lado del título) con los dos textos.
  const sig = h.nextElementSibling;
  if (sig && sig.classList.contains('explica') && sig.firstElementChild.classList.contains('ayuda-btn')) {
    if (e) sig.lastElementChild.insertAdjacentHTML('beforeend', '<div style="margin-top:6px">' + esc(e[1]) + ' <a class="tap" style="text-decoration:underline" onclick="glosarioView()">Glosario</a></div>');
    h.appendChild(sig.firstElementChild);
    return;
  }
  if (!e) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'ayuda-btn'; b.textContent = '?'; b.setAttribute('aria-label', 'Ayuda');
  b.onclick = () => {
    const ya = h.nextElementSibling && h.nextElementSibling.classList.contains('ayuda-caja');
    if (ya) { h.nextElementSibling.remove(); return; }
    const d = document.createElement('div');
    d.className = 'ayuda-caja card small';
    d.style.cssText = 'background:var(--soft);margin-bottom:10px';
    d.innerHTML = esc(e[1]) + ' <a class="tap" style="text-decoration:underline" onclick="glosarioView()">Glosario</a>';
    h.after(d);
  };
  h.appendChild(b);
}
export function glosarioView(q) {
  const t = String(q || '').toLowerCase().trim();
  const L = GLOSARIO.filter(([a, b]) => !t || (a + ' ' + b).toLowerCase().includes(t));
  const lista = L.map(([a, b]) => '<div class="card"><b>' + esc(a) + '</b><div class="small muted">' + esc(b) + '</div></div>').join('') || '<div class="small muted">No hay nada con esa palabra.</div>';
  if (q !== undefined && document.getElementById('gl_lista')) { document.getElementById('gl_lista').innerHTML = lista; return; }
  openModal('<h3>Glosario</h3><label class="f"><span>Buscar</span><input id="gl_q" oninput="glosarioView(this.value)" placeholder="ej: depósito"></label><div id="gl_lista">' + lista + '</div>' +
    '<button class="btn sec block" style="margin-top:10px" onclick="closeModal()">Cerrar</button>');
}
