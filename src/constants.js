import { METODO_DEPOSITO, NOMBRE_METODO_DEPOSITO } from '../supabase/functions/_shared/depositos.js';

// 'baja': fuera de servicio (ni disponible ni en contrato), sin venderlo. No cuenta en la flota activa.
export const TIPOS = { alquiler: 'Alquilado', financiado: 'Financiado', disponible: 'Disponible', taller: 'En taller', baja: 'De baja' };
export const DOCS = [['dni', 'DNI (frente y dorso)'], ['lic', 'Licencia profesional'], ['dom', 'Comprobante de domicilio'], ['ant', 'Certificado de antecedentes'], ['app', 'Alta en la app (Uber, Cabify, etc.)'], ['contrato', 'Contrato firmado'], ['garante', 'Garante / aval']];
export const VENC = [['vtv', 'VTV'], ['seguro', 'Seguro'], ['impuesto', 'Impuesto automotor (fecha de vencimiento)'], ['cedula', 'Cédula / tarjeta'], ['gncOblea', 'Oblea GNC'], ['gncHidraulica', 'Prueba hidráulica GNC'], ['habilitacion', 'Licencia / habilitación de transporte']];
export const COLS = ['cars', 'drivers', 'payments', 'gastos', 'proveedores', 'sanciones', 'prospectos', 'inspecciones', 'mantenimientos', 'multas', 'depositos', 'siniestros', 'gastosrecurrentes', 'recordatorios', 'encuestas', 'repuestos'];

export const CHANGELOG = [
  { v: '2027-01-15', items: [
    'Ayuda: el botón "?" de Para corregir, Tablero semanal, Salud de los datos, Google, Cruce con Mercado Pago / banco y Seguros de la flota ahora explica cada una de esas pantallas, en lugar del menú de Más.',
    'Inicio: al abrir, espera a tener la versión nueva de la app y todos los datos. Mientras tanto muestra que está cargando, para no mostrar números viejos.',
    'Arreglos chicos: en Inicio, Ocupación dice cuántos autos están parados ("1 auto parado") y los estados van en plural ("11 alquilados", "1 vencido"). En Reportes, el flujo de caja muestra los montos y las fechas de cada semana. La agenda semanal suma los vencimientos de papeles, también los atrasados. En Tareas, "Todo el equipo" dice "El equipo no tiene tareas pendientes". En Ajustes, la hora del resumen se ve como "08:00" y las preferencias dicen "En este dispositivo".',
    'Portal del chofer: las fotos, los comprobantes, los documentos y la firma del contrato que manda el chofer ya no se pierden si en ese momento tenías abierta la ficha del auto o del chofer y la guardabas.',
    'Una misma transferencia ya no entra dos veces sin que te enteres: si el número de operación (leído del comprobante o escrito en la nota, por ejemplo "Op. 123456") ya está cargado, la app te muestra el cobro que ya está y te pregunta antes de guardar. Vale para Registrar cobro, el comprobante del portal y Cobro repartido; al importar pagos queda marcado como posible duplicado. Si solo coinciden el monto, la fecha y el chofer, avisa sin frenarte.',
    'Ficha del auto: pestaña nueva "Plata" (administrador y supervisor). En una sola pantalla ves cuánto pagaste el auto, cada cobro, cada gasto, lo que le recuperaste al chofer, el depósito que tenés guardado, lo que te dejó y cuánto falta recuperar, en dólares con los pesos al lado. Es solo para mirar: no cambia ningún dato.',
    'Tocá un número y mirá de dónde sale (administrador y supervisor): los totales con subrayado punteado de Reportes (ingresos, gastos, lo recuperado y el resultado de cada auto), lo cobrado en la semana y en el mes del Panel y el Tablero semanal abren la lista de los cobros y gastos que los forman, con la fecha, el auto o el chofer, el monto y el total al final. Al cerrarla volvés a donde estabas.',
    'Más → Flota → Para corregir: una sola lista con lo que falta cargar o no cierra (tramos, depósitos, fechas, cobros, contratos y fichas incompletas). Arriba está lo que cambia las cuentas de plata, y cada fila tiene un botón que te lleva a donde se arregla. También se abre desde "Para completar" en el Panel. Es solo para mirar: no cambia ningún dato, y las pantallas de siempre siguen estando.',
    'WhatsApp (administrador): si cargaste algo mal, escribí "deshacer". El bot te muestra lo último que cargaste desde ese número en las últimas 24 horas (cobro, gasto, km, service, vencimiento y demás) y, si le decís que sí, lo deshace: lo nuevo va a la papelera de la app y lo modificado vuelve al valor anterior. Si alguien lo cambió después, no lo toca y te avisa.',
    'Más → Revisar y ordenar datos → Cargas del bot que fallaron (administrador): si el bot de WhatsApp no pudo con un mensaje, queda anotado quién lo mandó, qué quiso cargar y qué error dio, para que lo cargues a mano y lo marques como resuelto. Los números largos (CBU, teléfonos, DNI) se tapan.',
    'Avisos de errores (administrador): si falla la app, el bot de WhatsApp o el portal del chofer, te llega en el momento una notificación al celular con qué falló y a quién le pasó. El mismo error no se repite hasta pasadas 6 horas. Les llega solo a los administradores que activaron las notificaciones en Más → Ajustes.',
    'Los avisos de errores vienen apagados: si los querés, un administrador los enciende en Más → Ajustes → "Avisarme cuando algo falla". Avisan lo que falla en el bot, en el portal del chofer y en la app de un administrador; lo que le falla a los demás usuarios queda anotado en Más → Errores de la app, sin aviso.',
    'Para corregir se revisa sola (administrador): la primera vez que abrís la app en el día, revisa los datos y te deja el resultado arriba de Más → Flota → Para corregir y en "Para completar" del Panel: cuántos hay para corregir, cuántos cambian las cuentas de plata y cuáles son nuevos desde la revisión anterior (dicen "Nuevo"). El resultado queda en ese celular y no cambia ningún dato.',
    'Ajustes: si dos personas cambian ajustes al mismo tiempo desde celulares distintos, ya no se pierde lo que guardó una: se juntan los cambios de las dos (también en listas como la papelera, los anuncios o los meses cerrados). Si las dos cambiaron exactamente lo mismo, queda el cambio más nuevo y la app te avisa. Lo que cambies sin internet se comparte solo cuando vuelve la conexión.',
    'Ficha del auto → Compra, valor y costos: ahora podés cargar cuánto costó la transferencia a nombre de LD, en pesos o en dólares, o marcar "Ya vino transferido" si no hubo costo. Ese costo se suma a lo que invertiste en el auto, y lo ves en la pestaña Plata, en Reportes y en WhatsApp. No tiene que ver con "Título transferido al chofer", que sigue igual. Los autos ya cargados dan los mismos números hasta que completes el dato.',
    'Completar los datos de plata, auto por auto (administrador y supervisor): en Más → Flota → Para corregir, o en Datos que faltan cargar, tocá "Empezar". La app te lleva por cada auto al que le falta el costo de compra, la moneda, la fecha, la transferencia, el seguro o la patente, y te muestra cómo queda la rentabilidad antes de guardar. Podés saltear un auto o salir cuando quieras: nada se guarda hasta que tocás "Guardar y seguir".',
    'Depósitos en custodia (administrador y supervisor): en Más → Finanzas, o desde Reportes, ves cuánta plata es de los choferes y no tuya, contrato por contrato y en total: lo acordado, lo cobrado, lo que se aplicó a deudas o daños, lo que se devolvió y lo que queda guardado. Lo que no está asignado a un contrato va aparte, y si el total no da igual que en Reportes te dice por qué. Tocá un número para ver los movimientos. Es solo para mirar: no cambia ningún dato.',
    'Resultado por mes (administrador y supervisor): en Más → Finanzas, o desde Reportes, ves mes por mes lo que entró, lo que salió en gastos de los autos, los gastos generales aparte y lo que quedó, en dólares con los pesos al lado. Podés elegir un mes o ver los últimos 6 o 12, y tocar cada número para ver los cobros y gastos que lo forman. Es solo para mirar: no cambia ningún dato, y Cierre de mes sigue igual.',
    'Aviso de gasto fuera de lo normal: si cargás un gasto de más del doble de lo que ese auto suele gastar en esa categoría (hacen falta al menos 3 gastos anteriores), la app te lo dice antes de guardar y elegís "Revisar" o "Guardar igual". Compara en dólares, con el dólar del día de cada gasto. Vale para Agregar gasto, Caja chica y los gastos que le aprobás a un chofer, y el bot de WhatsApp lo suma a su confirmación. Es solo un aviso: nunca frena ni cambia el gasto.',
    'Panel (administrador y supervisor): al abrir la app ves arriba seis números juntos: lo cobrado en el mes, lo atrasado, cuántos autos tenés alquilados, los gastos del mes, el resultado del mes y los depósitos en custodia, en dólares con los pesos al lado. Tocá cualquiera para ver la lista que lo forma; en Ocupación ves qué autos están alquilados y cuáles no. Es solo para mirar: no cambia ningún dato, y los demás usuarios ven el Panel de siempre.',
    'Autos financiados: en la ficha (Editar → Contrato) podés anotar a mano cuánto cobraste en Kuotta, cuánto falta cobrar y de qué fecha es el dato. Lo ves en la ficha, en la pestaña Plata, en la lista de Autos, en Rendimiento de las financiaciones y en WhatsApp, siempre con la fecha. No se suma a los cobros, la deuda ni los reportes: en Plata hay un resultado aparte que lo tiene en cuenta. Los financiados sin ese dato se ven igual que antes.',
    'Km recorridos de cada auto (administrador y operador): en la ficha del auto → Mantenimiento cargás los km que hizo entre dos fechas, según el GPS o a mano, y en Más → Flota → Carga semanal de km los cargás de una vez para todos los autos. Ves el total por semana y por mes y el promedio por día. Con eso la app calcula cuántos km faltan para cada service y para qué fecha tocaría, aunque no esté cargado el kilometraje del tablero, y lo usa en Km de la flota por semana. No manda ningún mensaje a los choferes.',
    'Seguro de los autos financiados: en la ficha del auto → Seguro ves quién lo paga (vos o el chofer) y, si lo pagás vos, desde qué cuota le corresponde al chofer, cuánto tiene que devolverte, cuánto devolvió y cuánto falta, cuota por cuota. Lo que falta aparece también en Contrato, aparte de las cuotas del auto y de Kuotta. Lo que pagaste cuenta como gasto del auto y lo que te devuelve lo compensa. Lo carga solo el administrador, a mano o desde Más → Revisar y ordenar datos → Importar el seguro de los autos financiados, que te muestra qué va a cambiar antes de guardar. No manda ningún mensaje a los choferes.',
    'Vencimientos ordenado en pestañas: Documentación (VTV, seguro, patente, licencias y demás papeles), Pagos (cuotas y alquileres) y Otros avisos, con lo más urgente arriba: rojo vencido, amarillo 30 días o menos, verde el resto. Las multas ya no se mezclan ahí: tienen su sección, con el total adeudado, filtros y un subtotal por auto, y en Inicio queda una sola tarjeta con el total. En el celular la barra de abajo ahora es Inicio (antes Panel), Flota (antes Autos), Choferes, Vencimientos y Más; Cobros, Multas, Seguros y Ajustes están arriba de todo en Más.',
    'Reportes más corto: ahora está en cinco pestañas (Plata, Autos, Choferes, Gastos y Mes) y ves un tema por vez. No se sacó nada.',
    'Más quedó más corto: a la vista está lo de todos los días, y lo demás va en grupos que se abren al tocarlos. No se sacó nada, y con el buscador de arriba encontrás todo.',
    'Menos texto en las pantallas: las explicaciones ahora están detrás de un botón "?". Tocalo para leerlas y tocalo de nuevo para cerrarlas.',
    'Una sola lista para revisar datos: "Para corregir" ahora está a la vista en Más, con cuántos hay al lado. Las otras pantallas para revisar datos se abren desde ahí, al final de la lista.',
    'Ajustes quedó más corto: a la vista está lo básico, y lo demás se abre al tocarlo. No se sacó nada.',
    'Registrar cobro más simple: a la vista quedan el auto, el monto y la fecha, y lo demás (comprobante, tipo, método, km, nota) está en "Más opciones". No se sacó nada.',
    'En Más ya no aparecen Glosario, Modo práctica ni Novedades. El glosario se abre desde la ayuda ("?"), el modo práctica desde la pantalla de ingreso, y las novedades salen solas cuando hay algo nuevo.',
    'Importar el seguro de los autos financiados (administrador) ahora está en Más → Revisar y ordenar datos, porque se usa una sola vez. Funciona igual que antes.',
    'Ficha del chofer: si las encuestas están ocultas en Ajustes, tampoco aparecen en la pestaña Historial. No se borró ninguna: si las volvés a mostrar, aparecen de nuevo.',
    'Ficha del chofer más corta: los datos adicionales, el contacto de emergencia y los otros teléfonos están juntos en "Más datos". Si el chofer ya tiene algo cargado ahí, aparece abierto. No se sacó nada.',
    'Autos a GNC: en Papeles de la ficha del auto ahora ves también la prueba hidráulica, al lado de la oblea, con el botón para cargar la fecha. Los certificados tienen su propia categoría en los archivos del auto, y si a un auto le falta alguna de las dos fechas aparece en Más → Para corregir, que te dice cuál. No le manda nada a nadie.',
    'Cédulas de autorizado a conducir: ahora podés guardar la foto o el PDF y la fecha de vencimiento de cada una, también en las que ya estaban cargadas (ficha del auto → Papeles y vencimientos). Cuando una está por vencer o vencida te avisa en Vencimientos → Documentación, y en la ficha del chofer ves todas sus cédulas con el auto, las fechas y el estado. No le manda nada a nadie.',
    'VTV: el turno de cada auto ahora aparece en la Agenda, con la hora y el lugar. En la ficha del auto → Papeles y vencimientos podés anotar cómo salió (aprobada, rechazada o condicional), con una nota y la foto o el PDF del comprobante; si fue aprobada, ahí mismo cargás el nuevo vencimiento, que solo cambia si lo escribís. Los turnos anteriores quedan en un historial: ya no se pierden al borrarlos ni al sacar uno nuevo. No le manda nada a nadie.',
    'Licencia de conducir: en Más → Para corregir ahora ves aparte los choferes activos a los que les falta la foto o el vencimiento de la licencia; te dice cuál falta y lo cargás ahí mismo. Y si le asignás un auto a alguien con la licencia vencida, la app te lo avisa en el formulario y podés seguir igual. Lo ve solo el equipo: al chofer no se le manda nada.',
    'Carpeta legal: en la ficha del auto ahora ves juntos el título, la cédula, el formulario 08, la prenda y el informe de dominio. Desde ahí abrís cada archivo, subís uno nuevo y anotás dónde está guardado el original (por ejemplo, "Caja fuerte de la oficina"). Lo que subís también aparece en Archivos, y lo que ya tenías cargado sigue igual. No le manda nada a nadie.',
    'Recibos: el recibo que baja el chofer desde su portal ahora es el mismo que el de la app, con el logo, los datos de la empresa y el número. Además, cuando se active la numeración nueva en la base, cada cobro va a tener su propio número correlativo, que no se repite aunque dos personas saquen recibos al mismo tiempo; los que ya tenían número lo conservan y un cobro repartido lleva uno solo. Hasta entonces se numeran como siempre. No le manda nada a nadie.',
    'Acta de entrega y devolución: si el chofer no está con vos, firmás vos y él la lee y la firma desde su portal; en la ficha del auto ves las que esperan su firma, podés cancelar el pedido y, cuando firma, generás el PDF con las dos firmas. También hay un lugar para la foto de cada lado del auto (con su nombre en el PDF) y podés usar fotos que ya están en los archivos, como las que llegaron por WhatsApp. El chofer puede descargar sus actas desde el portal. La app no le manda nada: el link se lo pasás vos.',
    'Tareas: cuando alguien del equipo te asigna una tarea, te aparece un aviso arriba de todo en Inicio; desde ahí la abrís o lo marcás como visto. Y al cerrar una tarea podés dejar una foto o un comentario, desde el Panel, la Agenda, Vencimientos o la lista de tareas; si no querés, la cerrás con "Hecha" como siempre. Si la reabrís, no se pierden. Es solo dentro de la app: no le manda nada a nadie.',
    'Agenda semanal: una vista nueva de lunes a domingo, igual para todo el equipo, con las entregas, las devoluciones, los services y los turnos de VTV, cada uno con su hora y su responsable. Está en Más → Mensajes y herramientas, y también dentro de la Agenda. Si falta la hora o el responsable, lo cargás ahí mismo (los usuarios de solo lectura solo miran). No muestra plata y no le manda nada a nadie.',
    'Repuestos usados en cada auto: en la ficha del auto → Mantenimiento ahora ves juntos los repuestos que se le pusieron, del más nuevo al más viejo, con la cantidad, la fecha, si fue en un service o en el taller, y el costo. Si uno está anotado en dos lugares aparece una sola vez, y si no tiene costo te lo dice. Los costos los ven el administrador y el supervisor. Es solo para mirar: no cambia el stock ni los gastos.',
    'Autos parados: ahora cada auto dice por qué está parado (taller, sin chofer, papeles, choque u otro). La app lo sugiere con lo que ya está cargado, y vos lo podés cambiar y agregarle una nota; vale hasta que el auto vuelva a trabajar. Además, en Reportes → Autos hay un informe por mes con los días trabajados y los días parado de cada auto, repartidos por motivo, y el total de la flota. Si de un auto no se puede saber, dice "Sin datos".',
    'Valor de mercado en dólares: cada vez que cargás el valor de un auto, ahora queda guardado también el dólar de ese día; si la app no lo tiene, lo podés escribir vos (es opcional). Con eso, en Más → Valores de mercado y en la ficha del auto → Compra, valor y costos ves cuánto pierde cada auto por año desde que lo compraste, en dólares y en pesos. Si pasó menos de un año, te muestra lo que perdió hasta ahora, y si falta algún dato te dice cuál. Los valores que ya estaban cargados no se tocan.',
    'Inicio en una línea: el administrador y el supervisor ahora pueden elegir, arriba de los números de Inicio, entre los seis de siempre y una línea con cinco: ocupación, porcentaje de choferes atrasados, ganancia promedio por auto, choferes que se fueron en el mes y caja (la plata disponible que anotás en Patrimonio más la caja chica). Tocá cada uno para ver cómo se calcula y de dónde sale. La app recuerda lo que eligió cada usuario en cada dispositivo; si no elegís nada, Inicio queda como siempre.',
    'Kuotta en vivo (administrador y supervisor): en los autos financiados ahora ves lo que informa Kuotta, buscado por la patente: total financiado, cobrado, saldo, cuotas pagas, próxima cuota y si está atrasado, cada moneda por separado y con la hora de actualización. Está en la ficha del auto (Contrato y Plata), en la lista de Autos y en Rendimiento de las financiaciones. Si la patente todavía no está en Kuotta dice "Sin datos de Kuotta todavía". Lo que cargaste a mano sigue igual, como respaldo, y no cambia ninguna cuenta.',
    'Editar cobros: en la lista de Cobros y en la cuenta corriente del chofer, cada cobro ahora tiene "Editar" para corregir la nota, la fecha, el monto, el método y el concepto sin borrarlo. Lo usan el administrador y, con los cobros de los últimos días, el supervisor. Las deudas se recalculan solas, el número de recibo no cambia y queda anotado quién cambió qué. Si algo no se puede cambiar (por ejemplo, el monto de un cobro repartido o hecho con el depósito), te dice por qué.',
    'Inicio y Para corregir, más claros: en Inicio, las cuotas de los financiados que se cobran en Kuotta ya no figuran como "US$ 0": dice cuánto vence esta semana y que esos pagos no se suman ahí, y "Falta cobrar de financiados" aclara qué cuenta. En Más → Para corregir, lo que aparece después de la revisión del día también dice "Nuevo", y arriba ves cuántos se sumaron y cuántos ya no están. No cambia ningún dato.',
    'Patrimonio: "Saldo de las financiaciones" ya no cuenta como cero los autos que se cobran en Kuotta. Usa el saldo que informa Kuotta en vivo y, si no está, el que cargaste a mano en la ficha, con su fecha. Te dice cuánto sale de cada lado y, al tocar "De dónde sale, auto por auto", el detalle. Si de un auto no hay ningún dato dice "Sin dato" y cuántos faltan. Por eso el total puede subir: "Mes a mes" aclara cuánto viene de Kuotta la primera vez. Las fotos de los meses anteriores no cambian.',
    'Permisos más seguros: si la app no puede leer tu rol al entrar (por ejemplo, por un corte de internet), ya no te muestra las opciones de administrador. Arriba te avisa "No pudimos verificar tu rol", con un botón para reintentar, y mientras tanto podés seguir con la carga de todos los días. Cuando lo lee, todo vuelve a la normalidad. No cambia ningún dato ni el rol de nadie.',
    'Patrimonio, más claro: el total ya no se pisa con los textos. Si falta algún dato dice "Incompleto" y te muestra qué falta y cuántos son (autos sin valor ni costo, financiados sin saldo), con el acceso para cargarlo. En "Mes a mes", si a un mes le faltan datos que el otro tenía, dice "no comparable" y por qué, en vez de mostrar una suba o una caída que no es real. Las fotos de los meses anteriores no cambian.',
    'Depósitos en custodia: Inicio, Reportes, Patrimonio y la pantalla Depósitos en custodia ahora muestran el mismo total. Es la plata de los choferes que están en la app, también los inactivos. Si quedó algún depósito de un chofer que ya no está, o sin chofer, no se suma: te lo avisa aparte, con el monto. Al tocar el número ves los movimientos que lo forman. No cambia ningún dato.',
    'Inicio, comparaciones más justas: "Cobrado" del mes se compara con los mismos días del mes anterior (por ejemplo, el 1 de enero contra el 1 de diciembre) y te dice contra qué. Si todavía no hay con qué comparar, lo aclara y no muestra un porcentaje. Si la semana empezó el mes anterior, "Esta semana" te avisa cuánto de lo cobrado es de ese mes. En "Cobranza por auto", "Semana pagada" y "Debe de antes", con el monto, ahora van por separado. La deuda se calcula igual que siempre.',
    'Cobros, más claros: en el historial y en la cuenta corriente del chofer, el concepto, el medio y la nota van por separado. Con "Marcar como depositados" (administrador y, con los cobros de los últimos días, supervisor) elegís varios cobros sin depositar, ves cuántos son y el total, y los marcás de una vez. Si la nota nombra otra cosa que el concepto (por ejemplo, "multa" en un cobro de alquiler), te avisa en la lista y en Para corregir. La app no corrige ningún dato sola.',
    'Ficha del chofer, primero para mirar: al tocar un chofer ves cuánto debe y por qué concepto, los últimos movimientos de su cuenta corriente y sus datos principales. Para cambiar algo tocás "Editar" y se abre la ficha de siempre, con todo lo que ya tenía. En modo consulta, o con el rol Solo lectura, no aparece "Editar": la ficha completa se puede ver, pero no cambiar.',
    'Ficha del auto: el botón "Cerrar y asignar otro" ahora se llama "Finalizar contrato y asignar otro", para que no se confunda con el "Cerrar" de la ventana. Hace lo mismo que antes.',
    'Ficha del chofer: te avisa si figura con dos autos al mismo tiempo o si la fecha de ingreso es posterior a su primer auto. También sale en Para corregir. No cuenta los reemplazos temporales ni los autos financiados, y la app no cambia ninguna fecha sola. En la lista de choferes, quien no tiene teléfono cargado lleva la etiqueta "Sin teléfono".',
    'Para corregir, en palabras simples: cada aviso ahora dice qué pasa y qué podés hacer. Los dos grupos que se llamaban "Depósitos" tienen nombres distintos: "Depósitos que no cierran con el contrato" y "Depósitos para confirmar". Y si falta cargar el depósito acordado, te lo dice, en vez de tomarlo como $ 0 y poner "pagado de más". Revisa lo mismo que antes y no cambia ningún dato.',
  ] },
  { v: '2026-12-31', items: [
    'Más → Flota → Revisar datos (administrador y operador): lista los datos que no cierran (tramos, depósitos, fechas, cobros sin chofer o sin tramo, contratos incompletos) y abre la ficha para corregirlos a mano. Solo muestra: no cambia nada.',
    'Debajo de cada campo de fecha se ve la fecha en día/mes/año, aunque el celular o la computadora estén en inglés y el campo la muestre como mes/día.',
    'Al importar pagos o historial y al cruzar con el banco, las fechas en mes/día/año o que no existen ya no pasan en silencio: la vista previa avisa.',
    'WhatsApp (administrador): mandá la foto o el PDF de una transferencia y el bot lee el pago, busca al chofer y propone el cobro para confirmar con un botón, con el comprobante adjunto. Si no lo encuentra te deja elegirlo, y avisa si parece duplicado.',
    'WhatsApp: el bot entiende notas de voz. Te muestra lo que entendió y sigue igual que con un mensaje escrito, con los mismos permisos y botones para confirmar. Hay que habilitarlo con una clave de OpenAI; sin ella, avisa que todavía no está disponible.',
    'WhatsApp: fotos de entrega y devolución. Escribí "entrega AB123CD" o "devolución AB123CD", mandá las fotos y cerrá con "listo": quedan en las fotos del auto con el tipo, la fecha y el chofer. Con "fotos entrega AB123CD" te manda las últimas.',
    'WhatsApp (administrador): escribí "atrasados" y ves los choferes que deben, con el monto y los días de atraso, y un botón "Recordatorio" en cada uno. Te da el mensaje listo para mandarlo desde tu WhatsApp o, si configuraste una plantilla de Meta, se lo manda el bot. Nunca sale nada si no tocás el botón.',
    'WhatsApp: al actualizar los km de un auto (con "km AB123CD 123456" o con el botón que aparece después de cargar un gasto), el bot te avisa en el momento qué services están cerca o vencidos, y cuántos km faltan o por cuántos se pasó.',
    'Buscar archivos huérfanos (administrador): ya no muestra como sobrantes los comprobantes de cobros, los tickets de gastos ni las demás fotos y PDF en uso, incluidos los que guarda el bot de WhatsApp. Vuelve a revisar todo antes de borrar, y si no puede leer algún dato no borra nada. Lo subido en las últimas 24 horas tampoco se toca.',
    'Seguridad: se actualizaron componentes internos de la app que tenían avisos de seguridad. No cambia nada en el uso de todos los días.',
    'WhatsApp: el bot ya puede comprobar que cada mensaje venga de verdad de WhatsApp y rechazar los falsos. Se activa cargando una clave de Meta en la configuración; mientras no esté, el bot sigue andando igual que siempre.',
    'Portal del chofer, avisos y resumen de WhatsApp: con más de 1000 cobros cargados la deuda podía salir mal, porque no se leían todos. Ahora se leen todos y, si algo falla, no se muestra ni se manda una cuenta equivocada. También la caja chica y la actividad de los usuarios cuentan todo.',
    'Depósito de los choferes: un solo saldo en toda la app, el portal y WhatsApp. Las multas y los siniestros descontados del depósito ahora se restan también en la ficha, la liquidación final, la cuenta corriente y Patrimonio (antes se podía devolver plata de más). Si alguna vez se devolvió de más, la ficha lo avisa para que lo revises, y en los contratos cerrados ves cuánto se recibió, se descontó, se devolvió y queda guardado.',
    'Cierre de contratos: de cualquier forma que un auto cambie de manos (liquidación final, marcar inactivo, ficha del auto, venta o WhatsApp), el alquiler que se debe queda anotado al chofer que se va y el nuevo arranca en cero. La liquidación final muestra cada deuda, usa el depósito para cubrirlas y dice cuánto devolver o cuánto queda debiendo; esa parte del depósito se ve en Cobros como "Depósito aplicado". Ya no se puede borrar un chofer que debe, tiene contrato o tiene depósito guardado.',
    'Pagos que llegan después de cerrar un contrato: desde Registrar cobro, Cobro repartido, la importación, el comprobante del portal o WhatsApp, el pago baja la deuda del chofer que tenía el auto en esa fecha y nunca la del que lo tiene ahora. Si no se sabe de quién es, te pregunta. En Revisar tramos (administrador) aparecen los contratos viejos que se cerraron sin anotar la deuda, con la cuenta hecha, para anotarla si querés (se puede deshacer).',
    'Seguro y patente sin duplicados: la app sigue anotando un estimado por mes y, cuando cargás el recibo real, el recibo lo reemplaza en todas las cuentas (el estimado queda a la vista, tachado y sin sumar). Al cargarlo, en la app o por WhatsApp, podés decir de qué mes es y cuántos meses cubre. Si el seguro se le cobra al chofer, pasa a deber lo que dice el recibo, una sola vez. En Revisar datos ves qué meses faltan cargar en cada auto.',
    'Rentabilidad por auto: una sola cuenta en toda la app y en WhatsApp, desde que compraste el auto. Ahora descuenta los gastos antes de decir que un auto se pagó, y suma el patentamiento, las multas, los repuestos del pañol y los siniestros, cada uno una vez. Te dice cuánto falta recuperar y cuándo se paga, y lista los datos que faltan o no cierran. En cada multa podés anotar quién la pagó. Los financiados muestran "cobros en Kuotta: resultado incompleto".',
    'Rentabilidad en dólares, con los pesos al lado, en la app y en WhatsApp: cada cobro y cada gasto se pasa con el dólar del día en que se hizo, no con el de hoy. Si falta alguna cotización, dice "incompleto en dólares" y cuántos movimientos faltan. En la ficha y en el alta de cada auto ahora elegís si lo que costó está en pesos o en dólares: los autos ya cargados se siguen tomando en pesos hasta que confirmes la moneda. El tablero, el patrimonio, el simulador y las planillas ya no mezclan pesos con dólares.',
    'Al tocar Cancelar o guardar los cambios de una multa volvés a donde estabas (Multas, el Panel, la ficha del auto o la del chofer), en vez de terminar siempre en la ficha del auto. Lo mismo al salir de siniestros, mantenimientos, gastos, reclamos al seguro, turnos de service y órdenes de trabajo.',
    'Historial de cambios completo: cada vez que alguien guarda un auto, un chofer, un cobro o una multa queda anotado qué dato cambió, cómo estaba antes y cómo quedó. También las fotos y archivos, las importaciones y lo que se carga por WhatsApp o desde el portal del chofer. En la ficha del auto hay un solo botón, "Historial de cambios (quién cambió qué)"; los guardados viejos, de los que no se sabe qué cambió, los ve el administrador como "Guardado (sin detalle, registro anterior)".',
    'En Revisar datos, Revisar tramos y la importación del historial, todas las fechas se ven como día/mes/año (30/10/2026). Antes algunas aparecían al revés, como 2026-10-30.',
    'Buscar archivos huérfanos (administrador): además del total, ahora ves cuáles son, con el nombre, la carpeta, el tamaño y la fecha en que se subió cada uno, para revisarlos antes de borrar.',
    'Menú y reportes más cortos: quedaron ocultos los desafíos del mes, el escáner Bluetooth de códigos de falla (a mano se cargan igual), el índice de salud de la flota, la satisfacción de choferes en Reportes, el chequeo trimestral y la bitácora de decisiones. No se borró nada: el administrador los vuelve a mostrar desde Más → Ajustes → Funciones opcionales.',
  ] },
  { v: '2026-12-30', items: [
    'Al cerrar un contrato, el historial conserva el inicio real y todos los cambios de tarifa (también se ven sin abrir el tramo).',
    'Un pago que entra después de cerrar el contrato baja el saldo de alquiler que pasó a "Cuotas / otras deudas" del chofer anterior, desde la importación y desde Registrar cobro. Si sobra plata, avisa.',
    'Revisar tramos (administrador): muestra tramos cerrados con otro inicio y pagos ya importados que no bajaron ese saldo, con confirmación y deshacer.',
  ] },
  { v: '2026-12-29', items: [
    'Depósito por contrato: cada tramo de alquiler muestra acordado, pagado y falta. El depósito no se mezcla con la deuda de alquiler.',
    'En Registrar cobro hay tipo Depósito, y sobre un cobro de alquiler se puede imputar una parte al depósito (con vista previa y deshacer).',
    'Revisar depósitos (administrador): asignar movimientos viejos a su contrato, sin borrar nada y con deshacer.',
  ] },
  { v: '2026-12-28', items: [
    'Financiados: los pagos se siguen en otra app, así que acá ya no aparecen como deuda ni atraso. En la ficha del auto se ven el comprador, la cuota, las cuotas, el total, el inicio y el fin estimado.',
    'En el contrato de cada financiado hay un tilde "Registrar pagos en esta app" (apagado de fábrica) y una fecha opcional "Registrar pagos desde". Si lo prendés, la deuda cuenta solo las cuotas de esa fecha en adelante. Los cobros ya cargados no se borran.',
    'Los alquilados siguen igual: la deuda, Cobros, el Panel y los avisos no cambian.',
  ] },
  { v: '2026-12-27', items: [
    'Alta de autos: los obligatorios tienen *, cada error sale en rojo debajo del campo, "No la sé" para la cilindrada, y Alquilado/Financiado piden chofer, monto e inicio. Arreglado que la ventana se abriera a pantalla completa.',
    '"+ Crear chofer nuevo…" en los desplegables de chofer (alta de auto, ficha y asignar), sin perder lo cargado.',
    'Estado de los autos: pasar a Disponible un auto con chofer pide confirmación; vender o dar de baja un chofer libera el auto; nuevo estado "De baja"; Salud de los datos avisa estados que no cierran.',
    'Seguros: aviso por autos sin fecha de vencimiento, un seguro vencido no se puede ocultar más de 1 día, vista "Seguros de la flota" y las patentes en el aviso diario.',
    'Vencimientos: el mantenimiento de un auto va en una sola tarjeta. Panel: "Autos en la calle" cuenta los financiados. Copia de seguridad muestra la prueba real.',
  ] },
  { v: '2026-12-26', items: [
    'Aviso diario: si hay multas asignadas que vencen en los próximos 7 días, te dice a quién cobrársela y cuánto.',
    'Portal del chofer: cada tipo de deuda muestra cuántas semanas de atraso lleva.',
    'Celular: la barra de abajo queda con 5 (Panel, Autos, Cobros, Vencimientos, Más). Choferes está en Más; también se llega tocando el nombre del chofer en la ficha del auto.',
  ] },
  { v: '2026-12-25', items: [
    'Atraso de cada deuda: multas, adelantos, seguro y otras deudas también cuentan semanas de atraso, no solo el alquiler. La pastilla "Debe" toma el color de lo más viejo sin pagar.',
    'Tocando el "Debe" en Para hacer hoy ves cada tipo con su monto y su atraso, y podés cobrar, mandar WhatsApp o abrir la cuenta corriente.',
    'Cargar deuda: fecha opcional para devolver o cobrar; el atraso cuenta desde ahí.',
    'Multas por vencer: en Para hacer hoy aparecen las multas asignadas que vencen en los próximos 7 días, con un botón para cobrárselas al chofer antes del recargo.',
    'El recordatorio de WhatsApp dice cuánto debe de cada cosa y cuánto atraso lleva. La tabla Flota muestra la deuda total del chofer.',
  ] },
  { v: '2026-12-24', items: [
    'Deuda por tipo: la deuda de cada chofer es alquiler + multas + adelantos + seguro + otras deudas, cada cosa una sola vez. El Panel muestra el total con el desglose.',
    'Las multas asignadas a un chofer suman a su deuda (sin contarse dos veces si ya se sumaron al alquiler o se cobraron del depósito).',
    '"Cargar deuda" (en la ficha del chofer, la cuenta corriente y Más): adelantos u otras deudas como daños o franquicia.',
    'Al cobrar podés elegir a qué se aplica: multas, devolución de adelanto, otras deudas o "Automático" (primero lo más viejo). Las multas pagadas así quedan como pagadas y el recibo muestra el desglose. Si borrás el cobro, se deshace.',
    'Portal del chofer: muestra el desglose de lo que debe y respeta "Poner las deudas en cero".',
  ] },
  { v: '2026-12-23', items: [
    'La pastilla "Debe" cambia de color según el atraso: amarillo hasta 2 semanas, naranja hasta 4 y rojo después.',
    'Para hacer hoy: arriba dice cuántos choferes deben y el total. En el celular deslizás una fila para Llamar, WhatsApp o Plan de pagos (o tocás "⋯").',
    'Recordatorio por WhatsApp con lo que debe, las semanas de atraso y el link a su portal. Lo mandás vos: la app no envía nada sola.',
    'Después de registrar un cobro, botón "Compartir recibo" (PDF) para mandarlo por WhatsApp.',
    'Plan de pagos a mano en Para hacer hoy y en Cobros para los que deben más de 4 semanas.',
    'Multas → Asignar: pone a cada multa sin chofer el que tenía el auto ese día. Hace una copia de seguridad antes y se puede deshacer.',
    'Autos parados (Más → Flota o "ver parados" en el Panel): días sin chofer y lo que se deja de cobrar.',
    'Cuenta corriente: una multa ya sumada a la deuda o cobrada del depósito no se cuenta dos veces.',
  ] },
  { v: '2026-12-22', items: [
    'Diseño nuevo ("Precisión"): letra Inter, colores más sobrios y botones, tarjetas y etiquetas más prolijos.',
    'Panel: 4 tarjetas (cobrado en la semana contra lo esperado, deuda, autos en la calle y vencimientos), "Para hacer hoy", cobranza por auto y la tabla de la flota.',
    'Compu: menú de la izquierda con buscador, grupo "Control" (Vencimientos y Multas) y abajo Ajustes y tu usuario. Los accesos rápidos pasaron arriba a la derecha y ya no tapan montos.',
    'Autos: un solo estado por auto; lo demás (segunda llave, cumplimiento, etc.) en "+N más".',
  ] },
  { v: '2026-12-21', items: [
    'Panel: los indicadores ya no dejan huecos (el último se estira), se sacó el botón Buscar repetido (queda la lupa de arriba) y los vencimientos muestran la fecha además de "hace N días".',
    'Cobros: el estado de cada auto y los recordatorios de WhatsApp están en una sola lista; primero los que deben, después los que pagan en breve.',
    'WhatsApp: todos los links usan el número en formato internacional (+549…), aunque esté guardado como 011 15… Al guardar el teléfono de la empresa, el de emergencia y el de la página para choferes, se pasa a +549.',
    'Salud de los datos detecta errores de tipeo en marca, modelo y color (ej. "Volskwagen", "1.3 ¡") y los corrige con un botón. Al guardar un auto se corrigen solos, y la marca sugiere las conocidas.',
    'Celular: casillas de su tamaño y textos largos que se cortan en vez de salirse de la pantalla (Vencimientos y Cobros).',
  ] },
  { v: '2026-12-20', items: [
    'Ficha del auto: los datos están en secciones que se abren y cierran (Identificación, Compra, Papeles, Llaves, Mantenimiento, Ubicación, Estado de flota, Accesorios). "Fecha de compra" aparece una sola vez y "Es" ahora dice "Tipo de vendedor".',
    'Vender y eliminar un auto están en una "Zona de peligro" al final, lejos de Guardar. Para eliminar hay que escribir la patente.',
    'Ficha del chofer: los datos opcionales, el contacto de emergencia y los papeles van en secciones plegadas.',
    'Ajustes: un solo botón "Guardar cambios" para toda la pantalla, que aparece cuando cambiás algo, y aviso si te vas sin guardar.',
  ] },
  { v: '2026-12-19', items: [
    'Autos: filtros por estado arriba de la lista (alquilado, financiado, disponible, en taller, con deuda) y botón Exportar a Excel o CSV. "Cumplimiento" aparece solo si falta algo, y al pasar el mouse dice qué.',
    'Choferes: filtros por estado (con deuda, en riesgo, al día, sin auto, papeles incompletos, inactivos, prospectos), Exportar, y una sola etiqueta por chofer (la más importante).',
    'Multas: buscador por patente, acta o chofer; marcar varias como pagadas de una vez; Exportar; cada multa muestra el tipo de infracción y el responsable; las pendientes de hace más de un año se destacan.',
  ] },
  { v: '2026-12-18', items: [
    'Poner las deudas en cero (Más → Cobros y facturación): para empezar a cargar los cobros desde hoy sin arrastrar lo anterior. No borra nada y se puede deshacer.',
    'Avisos más ordenados: un solo aviso por chofer atrasado (con el motivo más grave), las multas del mismo auto y vencimiento juntas, los autos sin monto de seguro o patente en un solo aviso, y el globito de Vencimientos cuenta solo lo urgente.',
    'Vencimientos: avisos por gravedad (Urgente, Importante, Info), filtros por tipo, auto, chofer y gravedad, y acciones en bloque (resuelto, posponer, en trámite).',
    'Salud de los datos muestra solo lo que falta o no cierra, con los autos sin monto de seguro o patente en una sola línea.',
  ] },
  { v: '2026-12-17', items: [
    'Los roles ahora se aplican de verdad: la app lee tu perfil al entrar (antes, por un error, tomaba a todos como administradores).',
    'Las ventanas de Más (Cierre de mes, Gastos generales, Auditoría, Patrimonio, Glosario y todas las demás) tienen su dirección: se pueden recargar y Atrás vuelve a Más.',
    'La ficha del auto se abre para mirar; para cambiar algo, tocá "Editar". Guardar, Eliminar y Marcar como vendido aparecen solo al editar.',
    'Reportes: un auto sin cobros ni gastos ya no cuenta como "en ganancia", mejores y peores no se repiten, y las multas sin chofer asignado se cuentan al chofer que tenía el auto ese día.',
    'Fechas imposibles (por ejemplo, una multa vencida hace 9 años) se muestran como "Fecha dudosa" con la fecha guardada, para corregirla.',
  ] },
  { v: '2026-12-16', items: [
    'Cada sección tiene su dirección (/autos, /autos/AF127DW, /choferes, /cobros, /multas, /vencimientos, /mas/…): podés guardar o compartir un link, y el botón Atrás del navegador funciona (también cierra la ficha de un auto o chofer).',
    'Menú Más ordenado en 8 grupos (Flota, Cobros y facturación, Finanzas, Análisis, Herramientas, Comunicación, Administración, Cuenta) y con buscador arriba.',
    'Todo lo que abrís desde Más se ve como página, con "‹ Más" para volver.',
  ] },
  { v: '2026-12-15', items: [
    'Al borrar un auto se borran también sus multas (quedan 30 días en la papelera, como el auto).',
    'Cobro de financiados: elegís si pagó en dólares o en pesos; en pesos ponés lo que dio y a cuánto tomás el dólar, y se convierte solo.',
    'Si quedaron multas de autos ya borrados, en Multas aparece un aviso con un botón para borrarlas.',
  ] },
  { v: '2026-12-15', items: [
    'Inicio de los contratos (Más → Cobros): ves y corregís en un solo lugar desde qué fecha se cuenta la deuda de cada auto, y la deuda inicial.',
    'Al reasignar un auto a otro chofer, la deuda empieza a contarse desde ese día (antes quedaba la fecha del chofer anterior).',
    'La puntualidad muestra "sin datos" cuando todavía no hay cobros cargados, en vez de 0%.',
    'Kilometraje: si el km baja o el salto es imposible, la app avisa; si era una corrección, no cuenta como km recorridos. Nuevo historial de km en la ficha del auto.',
    'Si faltan las tablas de caja chica o de errores, la app deja de pedirlas en cada pantalla.',
    'Roles: Administrador, Supervisor, Operador (carga, no borra ni ve finanzas) y Solo lectura, también protegidos en la base (sql/fase_roles.sql).',
    'Copia de seguridad diaria y completa (todas las tablas), con la fecha de la última en Ajustes y el botón "Hacer una copia ahora".',
  ] },
  { v: '2026-12-14', items: [
    'Importar multas desde un CSV (Multas → Importar CSV): vista previa con lo que se crea, lo que se actualiza y lo que tiene error, sin duplicar actas, y descarga de las filas con error.',
    'Multas en el menú de la izquierda (en la compu).',
    'El botón Guardar queda siempre visible en la ficha del auto y del chofer.',
    'Un auto alquilado sin chofer ya se puede guardar: queda como Disponible, con aviso.',
  ] },
  { v: '2026-11-22', items: [
    'Si dos personas editan lo mismo a la vez, la app junta los cambios; si tocaron el mismo dato, te pregunta cuál dejar.',
    'Cierre de mes (Más → Administración): un mes cerrado ya no se puede tocar salvo el administrador, y queda registrado.',
    'Aviso de cambios sensibles: pagos borrados, montos cambiados y ajustes a favor hechos por otra persona aparecen en Alertas.',
    'Validación de DNI, CUIT, CBU, patente y teléfono (se pasa solo al formato de WhatsApp) y aviso de choferes repetidos.',
    'Cerrar sesión en todos los dispositivos, propio o de otro usuario.',
    'Portal del chofer: color de la marca, horario y teléfono de atención, términos de uso, vencimiento de links y mensajes claros si falla.',
    'Postulación: protección contra envíos automáticos y límite por conexión.',
    'Errores de la app: si algo falla queda registrado y el administrador lo ve en Más → Errores de la app.',
    'Todos los PDF con el mismo membrete (logo, CUIT, teléfono, dirección), número correlativo y página X de Y.',
    'Acta de entrega y de devolución del auto: km, combustible, elementos, daños, fotos y firma de los dos en el celular. Queda el PDF en los archivos del auto.',
    'La app arranca más rápido: las pantallas que se usan poco se bajan recién la primera vez que las abrís.',
    'Pantalla de carga con el logo mientras abre la app.',
    'Copia de seguridad más completa: ahora incluye los ajustes y la caja chica. Al restaurar podés probar la copia antes, sin cambiar nada.',
    'Más seguridad: la app solo se puede comunicar con los servicios que usa, y antes de cada publicación se corren pruebas automáticas.',
    'Ayuda en cada pantalla: el botón ? arriba explica la pantalla, y las ventanas principales tienen su ? al lado del título.',
    'Glosario (Más → Herramientas): qué significa cada palabra de la app.',
    'Modo práctica: la app con datos de ejemplo para aprender o capacitar a alguien, sin tocar nada real. Desde el ingreso o Más → Herramientas.',
    'Qué ve cada rol (Más → Usuarios): el administrador elige qué secciones ven el supervisor y el empleado.',
    'Revisar instalación (Más → Administración): prueba tablas, archivos y funciones de Supabase y dice qué falta configurar.',
    'Bloqueo por inactividad: si la app queda sin usar 15 minutos, pide la huella o la contraseña (se cambia en Ajustes).',
    'Prueba mensual de la copia de seguridad: la app revisa sola la última copia automática y avisa si falta algo.',
    'Modelo de contrato con versión: tus cláusulas, quién lo revisó y qué versión firmó cada chofer.',
    'Facturación electrónica con ARCA: cada cobro se puede facturar desde la lista de cobros, con su PDF y el QR.',
    'Exportación mensual para el contador (Excel o CSV) con ingresos y gastos.',
    'CUIT y condición ante el IVA en la ficha del chofer.',
  ] },
  { v: '2026-11-13', items: [
    'Bienvenida: al asignarle un auto a un chofer se arma el mensaje de WhatsApp con su link del portal, el monto, el día de cobro, el teléfono de emergencia y tus reglas. El texto base se cambia en Más → Mensaje de bienvenida.',
    'Mensaje a todos los choferes (Más → Comunicación): lo escribís una vez y lo mandás por WhatsApp uno por uno, con su nombre, patente y deuda.',
    'Guías para el chofer: textos tuyos (qué hacer en un choque, cuidado del auto, GNC) que el chofer ve en su portal.',
    'Mapa de daños: en la ficha del auto marcás golpes y rayones en un dibujo, con foto, fecha y el chofer que lo tenía. Ves cuáles son nuevos desde la última entrega.',
    'Ficha técnica por modelo: aceite, filtros, pastillas, cubiertas, batería y lámparas, cargado una vez para todos los autos iguales.',
    'Pantalla para la oficina: tablero grande que se actualiza solo (cobrado hoy y en la semana, deuda, flota y quién paga hoy).',
    'Cobranza de la semana: lo que vence de lunes a domingo contra lo cobrado, día por día. También aparece en el Panel.',
    'Denuncia de siniestro: desde el siniestro se arma la denuncia para el seguro con los datos del auto, la póliza, el chofer y el tercero, en PDF o para copiar.',
    'Página de la empresa: página pública para que te conozcan y se postulen, con tus textos (Más → Página de la empresa).',
    'Letra grande: en Más elegís el tamaño de letra para ese celular.',
    'Al calendario: la Agenda y los vencimientos de los próximos 90 días se pasan al calendario del celular con un toque.',
  ] },
  { v: '2026-11-07', items: [
    'Ficha completa: cada auto y cada chofer muestra qué porcentaje de sus datos está cargado y qué le falta. En Más → Datos que faltan cargar está la lista general y lo que más falta en toda la flota.',
    'Deuda de patente: ronda de consulta en AGIP, ARBA o el municipio, auto por auto, como la de multas. Anotás si está al día o cuánto debe, te avisa antes de que venza y lo pasás a gasto con un toque.',
    'Aviso de km raros: si un auto hace muchos más o muchos menos km que lo normal para él, o si el km bajó, te aparece en el Panel.',
    'Premio por referido: en la ficha del chofer nuevo elegís qué chofer lo trajo. Cuando cumple las semanas elegidas, te avisa y das la semana bonificada como descuento en la deuda del que lo trajo.',
    'Tareas para el equipo: los recordatorios ahora se pueden asignar a alguien del equipo y a un auto. Cada uno ve las suyas en el Panel y las marca como hechas.',
    'Agenda de hoy y mañana (o 7 días): cobros que vencen, promesas de pago, devoluciones, turnos de taller, tareas, vencimientos y cumpleaños en una sola pantalla.',
    'Caja chica: la plata que le das a alguien del equipo, los gastos que hace con su ticket (quedan también como gastos del auto o generales) y lo que devuelve, con el saldo de cada uno.',
    'Patrimonio de la empresa: autos a valor de mercado más lo que te deben, menos lo que debés, con una foto por mes.',
    'Atajos: si mantenés apretado el ícono de la app en el celular aparecen Cobrar, Nuevo gasto, Buscar y Agenda (hay que volver a instalar el ícono para que aparezcan).',
  ] },
  { v: '2026-11-05', items: [
    'Montos: ahora se pueden escribir con los puntos de miles ("360.000" es trescientos sesenta mil; antes se guardaba 360). Vale para todos los campos de montos y km.',
    'Más → Cobros → Corregir montos cargados sin los ceros: lista los alquileres, deudas iniciales y cobros que quedaron por debajo de $ 1.000 y los corrige todos juntos, desde el principio de cada contrato.',
  ] },
  { v: '2026-11-04', items: [
    'Contraseñas: cada uno cambia la suya en Más → Cambiar mi contraseña; en la entrada está "¿Olvidaste tu contraseña?" (llega un mail con un link); y el admin le pone una nueva a cualquier usuario desde Más → Usuarios.',
  ] },
  { v: '2026-10-30', items: [
    'Autos → Agregar: ahora se cargan marca, modelo, año, cilindrada y color al crear el auto, y desde ahí también se puede cargar desde el título. La cilindrada también está en la ficha.',
  ] },
  { v: '2026-10-28', items: [
    'Autos → Agregar: "Cargar desde el título". Subís la foto o el PDF del título (o la cédula) y la IA completa patente, marca, modelo, año, motor, chasis, titular y fecha. Revisás, guardás y el título queda en los papeles del auto.',
  ] },
  { v: '2026-10-22', items: [
    'Autos → contrato: campo "Deuda inicial" para lo que el chofer ya debía antes de usar la app. Se suma a la deuda, aparece en la cuenta corriente y en el portal del chofer, y se descuenta con los cobros.',
  ] },
  { v: '2026-10-19', items: [
    'Multas → Consultar multas: ronda auto por auto en CABA, Provincia (InfraccionesBA), rutas nacionales y los municipios que elijas. Copia la patente, abre la página oficial y anotás el resultado. Si hay multas, subís una captura y la IA las carga solas, sin repetir las que ya estaban y asignadas al chofer que tenía el auto ese día.',
  ] },
  { v: '2026-10-12', items: [
    'Choferes: reclamos y sugerencias (también desde el portal), llamados con motivo y "Llamar y anotar", aviso de cumpleaños y aniversario con el saludo armado, racha de semanas seguidas sin atrasarse y si abrió el portal después de mandarle el link.',
    'Service: agendalo desde la ficha del auto y el día antes te aparece un aviso para recordárselo al chofer por WhatsApp. El chofer lo ve destacado en su portal.',
    'Cobros: avisa si el monto no es el que corresponde y se pueden cargar varios seguidos con "Guardar y cargar otro".',
    'Portal del chofer: cargar un gasto que pagó él (si lo aprobás se descuenta), avisar que se atrasa y qué día paga, avisar que devuelve el auto, reclamos, y en los financiados una barra con cuánto le falta.',
    'Financiados: pago por mes con descuento o recargo, arreglos grandes sumados a las cuotas y ranking de cuánto rinde cada dólar puesto.',
    'Compra y venta: checklist mecánico para revisar un usado, a quién le compraste cada auto y cómo salió, cuánto pierde de valor cada 10.000 km, cuándo conviene comprar otro y el precio mínimo de venta.',
    'Taller y pañol: checklists por tipo de trabajo que cargan las tareas de la orden, y vencimiento de líquidos y baterías con aviso.',
    'Mensajes programados por WhatsApp para una fecha y agradecimiento armado cuando un chofer avisa una falla.',
    'Reportes: chequeo trimestral del negocio con IA, cuánto tardás en resolver cada cosa, km de la flota por semana, services a tiempo y cuánto duran los choferes según edad y experiencia.',
    'App: papelera para recuperar lo borrado en 30 días, filtros que se recuerdan, pantalla de inicio a elección, recorrido de ayuda y vista más ancha en la compu.',
    'GPS: conexión con la plataforma del GPS para tener los km reales, aviso si un auto sale de la zona, batería baja, y excesos de velocidad y maniobras bruscas por chofer.',
  ] },
  { v: '2026-10-08', items: [
    'Órdenes de trabajo del taller (Más → Órdenes de trabajo o desde la ficha del auto): tareas, repuestos del pañol, horas del mecánico, fotos de antes y después; al cerrarla descuenta el pañol y queda en el historial.',
    'Ficha del auto: semáforo de papeles, cédulas de autorizado a conducir, turno de VTV, mediciones de batería y cubiertas (con estimación por foto), códigos de falla con escáner Bluetooth y aviso de "auto problema". Valores de mercado de toda la flota en Más.',
    'Control: aprobación de gastos grandes cargados por el equipo, bitácora de decisiones, metas de la flota en el Panel y venta de repuestos desde el pañol.',
    'Portal del chofer: botón de auxilio con ubicación, reporte de fallas con fotos que abre una orden, estado del auto en el taller, plan de service, km con foto del tablero, turnos de service, opinión sobre cada arreglo, actualización de datos y recorrido de bienvenida.',
  ] },
  { v: '2026-10-05', items: [
    'Pañol (Más → Pañol): cada ítem es consumible, repuesto o herramienta, y ves cuánta plata tenés en cada uno, valuado a lo que te costó (costo promedio) o a lo que sale hoy. Te dice en qué categorías y estantes está la plata, cuánto se gasta por mes y qué está parado hace meses.',
    'Pañol: ubicación, código y modelos compatibles en cada ítem; quién retiró cada cosa; cuántos días te alcanza el stock; lista de compra según lo que consumís; kits de service para descontar todo de un toque (también desde el service del auto); préstamo de herramientas; inventario físico con faltantes en pesos; y Excel valorizado.',
  ] },
  { v: '2026-10-03', items: [
    'La app es mucho más rápida: las pantallas se dibujan entre 4 y 10 veces más rápido, los cambios de otros celulares llegan al instante sin volver a bajar todo, los datos se descargan en paralelo y la copia guardada en el celular tiene mucho más espacio. El portal del chofer abre casi al instante porque ya no baja la app completa.',
  ] },
  { v: '2026-10-02', items: [
    'Autos: sección "Llaves" arriba en la ficha para tildar si tiene la segunda llave, cuántas copias hay y dónde están. En la lista se marca "Sin 2ª llave" y hay un filtro para ver solo esos autos.',
  ] },
  { v: '2026-10-01c', items: [
    'Simulador de financiación (Más → Herramientas, o desde la ficha del auto): elegí los plazos (6 meses a 5 años, o los meses que quieras) con su tasa, y mirá la cuota semanal en dólares y en pesos, el total, tu ganancia y el recargo. Se manda por WhatsApp, se baja en PDF o se pasa al auto con un toque.',
  ] },
  { v: '2026-10-01b', items: [
    'Dólar del día: la deuda de los financiados se ve también en pesos, y al cobrar una cuota que te pagan en pesos la app la pasa a dólares. Se configura en Ajustes.',
    'Portal del chofer: "Cómo pagar" con tu alias y CBU para copiar y el monto que tiene que pagar esa semana (en dólares y en pesos).',
    'Gastos y mantenimiento: sacale una foto a la factura o el ticket y la IA carga monto, fecha, proveedor y concepto. La factura queda adjunta.',
  ] },
  { v: '2026-10-01', items: [
    'Cuenta corriente del chofer (ficha → Financiación): todos los cargos y pagos con el saldo, deuda total en pesos y en dólares, y PDF.',
    'Plan de pagos: repartí la deuda en cuotas semanales y la app avisa si el chofer se atrasa. El chofer también lo ve en su portal.',
    'Firma del contrato desde el portal: mandalo a firmar y el chofer lo lee y firma desde el celular. Después descargás el PDF firmado.',
    'Entrega y devolución con fotos guiadas (frente, laterales, interior, tablero, baúl) y comparación lado a lado con la entrega.',
    'Portal del chofer: ve cuándo vencen su licencia y antecedentes y sube la nueva. Vos la revisás y actualizás la fecha con un toque.',
  ] },
  { v: '2026-09-30', items: [
    'Registrar cobro: subí la foto o el PDF del comprobante y la IA completa monto, fecha y método. Avisa si el comprobante ya se usó o si lo pagó otra persona.',
    'Solapa Seguro: al subir la póliza o el certificado, la IA completa aseguradora, n° de póliza, cobertura, vencimiento y monto mensual. Avisa si la patente no coincide.',
    'Renovación del seguro: cuánto pagaste en el último año, cotizaciones para comparar (se pueden leer con IA) y aviso 30 días antes del vencimiento.',
    'Cruce con Mercado Pago o el banco (en Más): subí el resumen y ves qué cobros entraron, cuáles faltan registrar y cuáles no aparecen.',
    'Portal del chofer: puede descargar la credencial de circulación y el certificado del seguro.',
  ] },
  { v: '2026-09-25', items: [
    'Fondo de autoseguro: registrá aportes y pagos de siniestros, con comparación contra una aseguradora externa.',
    'Adelantos y devoluciones a choferes, con vínculo opcional a una cuota de financiación.',
    'Socios inversores por auto: reparto automático de la rentabilidad neta acumulada.',
    'Desafíos del mes: ahora podés tener varios activos a la vez (puntualidad, sin siniestros, sin multas, satisfacción).',
    'Contratos: quedan guardados en PDF y podés renovarlos cuando vencen.',
    'Botón flotante configurable en Ajustes: elegí tus 3 accesos rápidos favoritos.',
    'Búsqueda: los filtros inteligentes que más usás quedan a un toque de distancia.',
    'Flujo de caja: ahora se puede ver por auto y en dólares para los financiados.',
  ] },
  { v: '2026-09-24', items: [
    'Marcá autos y choferes como favoritos para tenerlos siempre arriba de la lista.',
    'Nuevo: recordatorios de tareas manuales, con aviso en Vencimientos.',
    'Panel personalizable: elegí qué indicadores ver primero desde Ajustes.',
    'Nueva calculadora rápida: financiar vs. alquilar.',
    'Autos: registro de neumáticos, accesorios con garantía y QR para reportar problemas.',
    'Alerta cuando un auto queda disponible mucho tiempo sin asignar.',
  ] },
];

export const FEATURES_TOGGLEABLES = [
  ['autoseguro', 'Fondo de autoseguro'],
  ['socios', 'Socios inversores'],
  ['adelantos', 'Adelantos a choferes'],
  ['desafios', 'Desafíos del mes'],
  ['fab', 'Botón flotante de acceso rápido'],
  ['obd', 'Leer códigos de falla con escáner Bluetooth'],
  ['indiceSalud', 'Índice de salud de la flota (Reportes)'],
  ['encuestas', 'Satisfacción de choferes: encuestas del portal (Reportes y ficha del chofer)'],
  ['chequeo', 'Chequeo trimestral del negocio (IA)'],
  ['bitacoraDecisiones', 'Bitácora de decisiones'],
  ['herramientasAvanzadas', 'Herramientas avanzadas en Más (calculadoras, pañol, GPS, metas, mensajes programados…)'],
];
// Las que vienen ocultas de fábrica: se ven solo si un administrador las marca en Ajustes
// (quedan en settings.featuresMostradas). Sus datos no se borran.
export const FEATURES_OCULTAS_POR_DEFECTO = ['desafios', 'obd', 'indiceSalud', 'encuestas', 'chequeo', 'bitacoraDecisiones', 'herramientasAvanzadas'];
export const ASEGURADORAS =['Allianz', 'Sancor', 'Mercantil', 'Fed. Pat.', 'Zurich', 'Nación', 'Rivadavia', 'Provincia', 'Mapfre', 'Holando', 'Otro'];
export const COMBUSTIBLES = [['nafta', 'Nafta'], ['diesel', 'Diésel'], ['gnc', 'GNC'], ['electrico', 'Eléctrico'], ['hibrido', 'Híbrido']];
export const RATINGS = [['bueno', 'Cumplidor'], ['regular', 'Regular'], ['malo', 'Problemático']];
export const METODOS_PAGO = [['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['mercadopago', 'MercadoPago'], ['credito', 'Tarjeta de crédito'], ['otro', 'Otro']];
// Con el del depósito aplicado, que no se elige al cobrar: lo pone la liquidación final.
export const METODOS_COBRO = METODOS_PAGO.concat([[METODO_DEPOSITO, NOMBRE_METODO_DEPOSITO]]);
export const nombreMetodo = m => (METODOS_COBRO.find(x => x[0] === m) || [])[1] || '';
export const GASTO_CATS = [['service', 'Service / mantenimiento'], ['siniestro', 'Siniestro / choque'], ['multa', 'Multa'], ['combustible', 'Combustible'], ['seguro', 'Seguro (cuota)'], ['patente', 'Patente / impuesto automotor'], ['repuestos', 'Repuestos y consumibles'], ['otro', 'Otro gasto']];
/* Pañol: cada categoría trae el tipo que se le asigna por defecto (se puede cambiar en cada ítem). */
export const PANOL_TIPOS = [
  ['consumible', 'Consumible', 'Se gasta en cada service: aceite, filtros, líquidos, lamparitas.'],
  ['repuesto', 'Repuesto', 'Piezas que se cambian cuando se rompen o se gastan: pastillas, amortiguadores, batería.'],
  ['herramienta', 'Herramienta', 'Herramientas y equipos del pañol: no se gastan, se prestan y se devuelven.'],
];
export const STOCK_CATEGORIAS = [['aceite', 'Aceite', 'consumible'], ['filtros', 'Filtros', 'consumible'], ['liquidos', 'Líquidos (freno, refrigerante)', 'consumible'], ['bujias', 'Bujías', 'consumible'], ['lamparas', 'Lámparas y fusibles', 'consumible'], ['limpieza', 'Limpieza y lubricantes', 'consumible'], ['frenos', 'Frenos (pastillas, discos)', 'repuesto'], ['neumaticos', 'Neumáticos', 'repuesto'], ['bateria', 'Batería', 'repuesto'], ['correas', 'Correas / cadenas', 'repuesto'], ['suspension', 'Suspensión y tren delantero', 'repuesto'], ['motor', 'Motor y distribución', 'repuesto'], ['electrico', 'Eléctrico y encendido', 'repuesto'], ['carroceria', 'Carrocería, vidrios y espejos', 'repuesto'], ['herramientas', 'Herramientas y equipos', 'herramienta'], ['otro', 'Otro', 'repuesto']];
export const STOCK_UNIDADES = [['unidad', 'Unidad'], ['litro', 'Litro'], ['kg', 'Kilogramo'], ['juego', 'Juego'], ['par', 'Par'], ['caja', 'Caja'], ['metro', 'Metro']];
export const MOTIVOS_REEMPLAZO = [['km', 'Mucho kilometraje'], ['gasto', 'Mucho gasto de mantenimiento'], ['antiguedad', 'Muy viejo'], ['otro', 'Otro motivo']];
// Fotos guiadas de la entrega y la devolución, en el orden en que se recorre el auto.
export const PASOS_FOTOS = [['frente', 'Frente'], ['izquierdo', 'Lado izquierdo'], ['trasera', 'Trasera'], ['derecho', 'Lado derecho'], ['interiorDel', 'Interior adelante'], ['interiorTras', 'Interior atrás'], ['tablero', 'Tablero (km y nafta)'], ['baul', 'Baúl y rueda de auxilio']];
export const INSPECCION_ITEMS = [['carroceria', 'Carrocería sin daños nuevos'], ['limpieza', 'Interior limpio'], ['neumaticos', 'Neumáticos en buen estado'], ['documentos', 'Documentos en el auto'], ['auxilio', 'Rueda de auxilio y herramientas']];

/* Catálogo de mantenimiento: [clave, etiqueta, intervalo en km u null, intervalo en meses u null] */
export const MANTENIMIENTO_ITEMS = [
  ['aceite', 'Aceite y filtro de aceite', 10000, 6],
  ['filtroAire', 'Filtro de aire', 15000, 12],
  ['filtroHabitaculo', 'Filtro de habitáculo', 15000, 12],
  ['frenos', 'Frenos (pastillas y discos)', 20000, 12],
  ['bateria', 'Batería', null, 24],
  ['correaDistribucion', 'Correa de distribución/repartición', 60000, 48],
  ['liquidoRefrigerante', 'Líquido refrigerante', 40000, 24],
  ['liquidoFrenos', 'Líquido de frenos', 40000, 24],
  ['bujias', 'Bujías', 40000, 24],
  ['alineacion', 'Alineación y balanceo', 10000, 6],
  ['neumaticos', 'Neumáticos', 40000, 36],
  ['matafuegos', 'Matafuegos (vencimiento)', null, 12],
];
export const MANTENIMIENTO_CHECKLIST = [['revisado', 'Se revisó el ítem completo'], ['piezaOriginal', 'Repuesto original / de marca'], ['pruebaRuta', 'Prueba de ruta luego del trabajo']];

export const TIPOS_INFRACCION = [['velocidad', 'Exceso de velocidad'], ['estacionamiento', 'Estacionamiento indebido'], ['semaforo', 'Semáforo en rojo'], ['documentacion', 'Documentación / VTV / seguro'], ['carril', 'Carril exclusivo / mal uso de carril'], ['telefono', 'Uso de celular al conducir'], ['otro', 'Otra infracción']];
export const MULTA_ESTADOS = [['pendiente', 'Pendiente de pago'], ['pagada', 'Pagada'], ['vencida', 'Vencida'], ['apelada', 'En descargo / apelada']];
export const PUNTOS_INFRACCION_DEFAULT = { velocidad: 5, estacionamiento: 1, semaforo: 7, documentacion: 3, carril: 2, telefono: 4, otro: 2 };
export const RESULTADO_DESCARGO = [['', 'Sin resolver'], ['rechazado', 'Rechazado (se debe pagar)'], ['aceptado', 'Aceptado (se anula)']];

// Por qué está parado un auto (ver paradas.js).
export const MOTIVOS_PARADA = [['taller', 'Taller'], ['sin_chofer', 'Sin chofer'], ['papeles', 'Papeles'], ['choque', 'Choque'], ['otro', 'Otro']];
export const TIPOS_SINIESTRO = [['choque', 'Choque'], ['robo', 'Robo'], ['incendio', 'Incendio'], ['granizo', 'Granizo'], ['vandalismo', 'Vandalismo'], ['otro', 'Otro']];
export const SINIESTRO_ESTADOS = [['abierto', 'Abierto'], ['tramite', 'En trámite con el seguro'], ['cerrado', 'Cerrado']];
export const RESPONSABLE_SINIESTRO = [['', 'Sin determinar'], ['chofer', 'Chofer'], ['tercero', 'Tercero'], ['compartida', 'Responsabilidad compartida']];
export const SCATS = [['foto', 'Foto del siniestro'], ['parte', 'Parte / denuncia policial'], ['presupuesto', 'Presupuesto de reparación'], ['comprobante', 'Comprobante de pago'], ['otro', 'Otro']];

export const ETAPAS_PROSPECTO = [['contacto', 'Contacto inicial'], ['entrevista', 'Entrevista'], ['documentacion', 'Juntando documentación'], ['evaluacion', 'En evaluación'], ['aprobado', 'Aprobado'], ['rechazado', 'Rechazado']];
export const CANALES_PROSPECTO = [['redes', 'Instagram / Facebook'], ['referido', 'Boca a boca / referido'], ['whatsapp', 'WhatsApp / grupo'], ['otro', 'Otro']];
export const ONBOARDING_ITEMS = [['contrato', 'Contrato firmado'], ['induccion', 'Inducción / capacitación realizada'], ['entregaAuto', 'Auto entregado con inspección'], ['appActivada', 'Alta en la app de viajes activada'], ['depositoInicial', 'Primer pago de depósito recibido']];

export function normCar(c) {
  /* corrige autos guardados con un bug anterior: la patente quedó reemplazada por una fecha */
  if (/^\d{4}-\d{2}-\d{2}$/.test(c.patente || '')) { if (!c.impuesto) c.impuesto = c.patente; c.patente = ''; }
  return c;
}

export const DCATS = [...DOCS.map(x => [x[0], x[1].replace(/ \(.*\)/, '')]), ['otro', 'Otro']];
export const CCATS = [['cedula', 'Cédula / tarjeta'], ['titulo', 'Título / boleto de compra'], ['form08', 'Formulario 08'], ['prenda', 'Prenda'], ['dominio', 'Informe de dominio'], ['seguro', 'Póliza de seguro'], ['seguroCredencial', 'Credencial de circulación del seguro'], ['seguroCertificado', 'Certificado de cobertura del seguro'], ['vtv', 'VTV'], ['patente', 'Comprobante de impuesto automotor'], ['gnc', 'Certificado de GNC (oblea / prueba hidráulica)'], ['contrato', 'Contrato'], ['acta', 'Acta de entrega/devolución'], ['manual', 'Manual del auto'], ['fotos', 'Fotos del auto'], ['otro', 'Otro']];
// Documentos de la "Carpeta legal" de la ficha del auto. La clave es también la categoría del archivo (CCATS).
export const DOCS_LEGALES = [['titulo', 'Título / boleto de compra'], ['cedula', 'Cédula'], ['form08', 'Formulario 08'], ['prenda', 'Prenda'], ['dominio', 'Informe de dominio']];
export const MCATS = [['factura', 'Factura del taller'], ['foto', 'Foto del trabajo'], ['otro', 'Otro'], ['antes', 'Foto de antes'], ['despues', 'Foto de después']];
export const TCATS = [['acta', 'Foto del acta/infracción'], ['comprobante', 'Comprobante de pago'], ['otro', 'Otro']];
export const ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];

export const RECLAMO_SEGURO_ESTADOS = [['pendiente', 'Pendiente de presentar'], ['presentado', 'Presentado a la aseguradora'], ['aprobado', 'Aprobado'], ['rechazado', 'Rechazado']];
export const COMUNICACION_TIPOS = [['llamada', 'Llamada'], ['mensaje', 'Mensaje / WhatsApp'], ['reunion', 'Reunión presencial'], ['otro', 'Otro']];
export const CUMPLIMIENTO_NORMATIVO_ITEMS = [['vtv', 'VTV vigente'], ['seguro', 'Seguro vigente'], ['habilitacion', 'Habilitación de transporte tramitada'], ['cedula', 'Cédula verde/azul al día'], ['titulo', 'Título de propiedad en regla']];
export const TRANSMISIONES = [['manual', 'Manual'], ['automatica', 'Automática']];
export const COBERTURAS_SEGURO = [['todo_riesgo', 'Todo riesgo'], ['terceros_completo', 'Terceros completo'], ['terceros_basico', 'Terceros básico']];
export const ELEMENTOS_SEGURIDAD = [['matafuegos', 'Matafuegos'], ['baliza', 'Baliza'], ['botiquin', 'Botiquín'], ['cinturones', 'Cinturones de seguridad']];

export const PANEL_KPIS = [
  ['cobrado', 'Cobrado este mes'], ['esperado', 'Esperado por semana'], ['deuda', 'Deuda de choferes'],
  ['saldoFin', 'Falta cobrar de financiados'], ['autosCalle', 'Autos en la calle'],
  ['vencUrgentes', 'Vencimientos urgentes'], ['autosDisponibles', 'Autos disponibles'],
  ['gastosFijos', 'Gastos fijos mensuales (seguro/patente)'],
];
