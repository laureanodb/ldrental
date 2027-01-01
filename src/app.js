// App del dueño y su equipo (se carga solo cuando no es el portal del chofer ni la postulación).
import { plataSinCortes } from './plata-sin-cortes.js';
import { elegirMonedaVista } from './moneda-vista.js';
import { elegirVistaInicio } from './inicio-vista.js';
import { ui } from './state.js';
import { init } from './session.js';
import { go, render, renderList } from './nav.js';
import { doLogin, logout, reintentarPerfil } from './session.js';
import { activarBiometria, desactivarBiometria, loginConBiometria } from './biometric.js';
import { renderSeguroDocs, subirDocSeguro, completarSeguroConIA, leerCotizacionSeguro, agregarCotizacionSeguro, quitarCotizacionSeguro, elegirCotizacionSeguro, ayudaSeguroPaga, corregirSeguroForm, guardarCorreccionSeguro, valorSemanalForm, guardarValorSemanal, volverDeValorSemanal, actualizarTarifaForm, guardarTarifa, quitarTarifa, carForm, onTipo, autoCuota, saveCar, delCar, toggleVendido, sugerirAjusteInflacion, sacarDeTaller, marcarEnTaller, setTabAuto, venderAutoForm, confirmarVenta, cronogramaCuotasForm, accesorioForm, saveAccesorio, delAccesorio, qrAutoForm, toggleFavoritoAuto, simularAumentoForm, calcularSimulacionAumento , editarFichaAuto, eliminarAutoForm } from './forms/car.js';
import { agregarCostoExtra, quitarCostoExtra } from './forms/costos-extra.js';
import { completarDato, cerrarCompletarDato, guardarDatoFaltante, subirPapelFaltante } from './forms/completar-dato.js';
import { recordarGrupo, abrirGrupos } from './forms/grupos.js';
import { marcarAjustesCambiados } from './ajustes-cambios.js';
import { toggleDesliza } from './desliza.js';
import { avisarLicencia } from './forms/aviso-licencia.js';
import { nuevoChoferDesde, crearChoferRapido, cerrarChoferRapido } from './forms/chofer-rapido.js';
import { cerrarYAsignarForm, confirmarCerrarYAsignar } from './forms/asignaciones-ui.js';
import { historialCambiosView } from './forms/historial-cambios-ui.js';
import { cobroRepartidoForm, sumarCobroRepartido, guardarCobroRepartido } from './forms/cobro-repartido.js';
import { historialImportarView, confirmarPrepararAsignaciones, bajarPlantillaHistorial, leerPlanillaHistorial, confirmarImportacionHistorial, bajarDetalleImportacion, reintentarFallidasHistorial, deshacerImportacionView, confirmarDeshacerImportacion } from './forms/importar-asignaciones-ui.js';
import { revisarTramosView, corregirTramoForm, confirmarRevisionTramo } from './forms/revisar-tramos-ui.js';
import { editarDepositoAcordadoForm, guardarDepositoAcordado, imputarDepositoForm, previewImputarDeposito, confirmarImputarDeposito, deshacerImputarDeposito, revisarDepositosView, confirmarRevisionDeposito } from './forms/depositos-contrato-ui.js';
import { cambiarTipoPersona, mostrarCasillaComprador, reclasificarCompradoresView, aplicarReclasificacionCompradores } from './forms/personas-ui.js';
import { cedulaForm, guardarCedula, editarCedulaForm, guardarEdicionCedula, bajaCedula, vtvTurnoForm, guardarVtvTurno, borrarVtvTurno, vtvResultadoForm, guardarVtvResultado, medicionBateriaForm, guardarMedicionBateria, estimarCubiertaIA, valoresMercadoView, guardarValoresMercado, codigoFallaForm, onCodigoFalla, guardarCodigoFalla, resolverCodigoFalla, leerOBD, ejecutarLecturaOBD } from './forms/auto-extra.js';
import { nuevaOTForm, crearOT, otForm, guardarDatosOT, agregarTareaOT, sumarChecklistOT, toggleTareaOT, agregarRepuestoOT, quitarRepuestoOT, agregarHorasOT, quitarHorasOT, valorHoraForm, guardarValorHora, subirFotoOT, cerrarOTForm, cerrarOT, cancelarOT, ordenesView, atenderOpinionOT, reabrirOT, borrarOT } from './forms/ordenes.js';
import { onChecklistOT, checklistsTrabajoView, agregarChecklistTrabajo, guardarChecklistsTrabajo } from './forms/checklists.js';
import { aprobacionesView, guardarUmbralAprobacion, aprobarPendiente, rechazarPendiente, bitacoraView, decisionForm, guardarDecision, borrarDecision, metasForm, guardarMetas } from './forms/control.js';
import { turnoServiceForm, responderTurno, auxilioView, atenderAuxilio, aprobarCambiosDatos, rechazarCambiosDatos } from './forms/portal-pedidos.js';
import { agendarServiceForm, guardarServiceAgendado, recordarServiceView, marcarServiceRecordado, agregarReclamo, resolverReclamo, borrarReclamo, llamarYAnotar, saludoView, mandarSaludo, marcarSaludado } from './forms/choferes-extra.js';
import { mensajesProgramadosView, guardarMensajeProgramado, borrarMensajeProgramado, enviarMensajeProgramado, marcarMensajeEnviado, cerrarMensajeProgramado, marcarLinkEnviado, marcarAgradecido } from './forms/mensajes.js';
import { onFrecuencia, onRegistrarPagos, cargoFinanciadoForm, calcCargoFinanciado, guardarCargoFinanciado, borrarCargoFinanciado, rankingFinanciacionesView } from './forms/financiados-ui.js';
import { candidatosCompraView, candidatoCompraForm, guardarCandidatoCompra, descartarCandidato, comprarCandidato, comprasPorVendedorView, calendarioComprasView, guardarCalendarioCompras } from './forms/compras.js';
import { tiemposRespuestaView, duracionChoferesView, kmFlotaView, servicesATiempoView, chequeoView, hacerChequeo, verChequeo } from './forms/reportes-extra.js';
import { papeleraView, restaurarPapelera } from './forms/papelera.js';
import { elegirPantallaInicio, limpiarFiltrosGuardados, cargarPreferencias } from './preferencias.js';
import { recorridoApp } from './recorrido.js';
import { gpsView, generarClaveGps, copiarUrlGps, guardarConfigGps, zonaGpsForm, ubicacionZonaGps, guardarZonaGps, borrarZonaGps } from './forms/gps.js';
import { consultaMultasView, rondaMultas, abrirConsultaMulta, resultadoConsultaMulta, cargarMultaManual, terminarConMultas, leerCapturaMultas, guardarMultasLeidas, lugaresMultasView, guardarLugaresMultas } from './forms/consulta-multas.js';
import { leerTituloAuto } from './forms/titulo-auto.js';
import { cambiarMiContrasenaForm, guardarMiContrasena, olvideContrasena, guardarNuevaContrasena, contrasenaUsuarioForm, generarContrasena, guardarContrasenaUsuario } from './forms/contrasena.js';
import { corregirMontosView, aplicarCorreccionMontos } from './forms/corregir-montos.js';
import { instalarNormalizadorNumeros } from './numeros.js';
import { datosFaltantesView } from './forms/ficha-completa.js';
import { cargaGuiadaForm, previsualizarCarga, guardarCargaGuiada, saltearCargaGuiada, salirCargaGuiada } from './forms/carga-guiada-ui.js';
import { consultaPatenteView, rondaPatente, pasoPatente, cambiarLugarPatente, abrirConsultaPatente, resultadoPatente, guardarDeudaPatente, patentePagada, gastoPatente, lugaresPatenteView, guardarLugaresPatente, quitarLugarPatente } from './forms/consulta-patente.js';
import { referidosView, guardarReglaReferido, darPremioReferido } from './forms/referidos.js';
import { agendaView } from './forms/agenda.js';
import { cajaChicaView, guardarCajaChica } from './forms/caja-chica.js';
import { onPeriodoGasto } from './forms/periodo-gasto.js';
import { bienvenidaForm, enviarBienvenida, copiarBienvenida, bienvenidaConfigForm, guardarBienvenidaConfig, volverTextoBienvenida } from './forms/bienvenida.js';
import { mensajeATodosForm, armarMensajeATodos } from './forms/mensajes.js';
import { danosView, clickMapaDano, nuevoDanoForm, guardarDano, repararDano } from './forms/danos.js';
import { fichasModeloView, fichaModeloForm, guardarFichaModelo } from './forms/ficha-modelo.js';
import { metaSemanalView } from './forms/meta-semanal.js';
import { elegirLetra, aplicarLetra } from './preferencias.js';
import { vencimientosAlCalendario } from './ics.js';
import { agendaAlCalendario } from './forms/agenda.js';
import { cierreMesView, cerrarMes, reabrirMes } from './forms/cierre-mes.js';
import { cerrarSesionGlobal, cerrarSesionDe } from './forms/contrasena.js';
import { portalAjustesForm, guardarPortalAjustes } from './forms/portal-ajustes.js';
import { instalarReporteErrores, erroresView } from './errores.js';
import { actaForm, limpiarFirmaActa, guardarActa, actaFirmaRemota, actaFotoLado, actaFotoExistente, actaVerExistentes, avisoFirmaActa, copiarLinkActa, cancelarFirmaActa, generarActaFirmada } from './forms/acta.js';
import { renderCarpetaLegal, subirDocLegal, originalLegalForm, guardarOriginalLegal, cerrarOriginalLegal } from './forms/carpeta-legal.js';
import { ayudaPantalla, glosarioView } from './ayuda.js';
import { alternarExplicacion } from './explicacion.js';
import { contarAvisosSel, elegirTodosAvisos, avisosEnBloque } from './views/venc.js';
import { kmHistorialView, marcarCorreccionKm, borrarLecturaKm } from './forms/km-raros.js';
import { seguroFinanciadoForm, guardarSeguroFinanciado, cuotaSeguroForm, guardarCuotaSeguro, onDevolucionSeguro } from './forms/seguro-financiado.js';
import { kmRecorridoForm, guardarKmRecorrido, anularKmRecorrido, kmSemanaForm, yaCargadosKmSemana, guardarKmSemana } from './forms/km-recorridos.js';
import { arcaForm, guardarArca, generarCsrArca, guardarCertArca, probarArca, facturarCobro, facturaPDF } from './forms/arca.js';
import { instalarBloqueo } from './bloqueo.js';
import { permisosSeccionesForm, guardarPermisosSecciones } from './forms/permisos.js';
import { entrarPractica, salirPractica } from './practica.js';
import { aprobarGastoChofer, rechazarGastoChofer, cerrarAvisoAtraso, cerrarDevolucion } from './forms/pedidos-chofer.js';
import { recordatoriosView, saveRecordatorio, toggleHechoRecordatorio, delRecordatorio, tareaView, volverDeTarea, cerrarTarea, fotoTareaElegida, quitarFotoTarea, marcarTareaVista } from './forms/recordatorio.js';
import { compararAutosForm, renderComparacionAutos } from './forms/comparar.js';
import { reportePersonalizadoForm, toggleColumnaReporte, renderReportePersonalizado, exportarReportePersonalizado, exportarReportePersonalizadoPDF, guardarFavoritoReporte, cargarFavoritoReporte, borrarFavoritoReporte } from './forms/reporte-personalizado.js';
import { mantAtajoFecha } from './views/mantenimiento.js';
import { listaDeCompraForm, guardarCoberturaPanol } from './views/stock.js';
import { repuestoForm, saveRepuesto, delRepuesto, movimientoStockForm, guardarMovimientoStock, delMovimientoStock, onRepuestoCat, prestarHerramientaForm, guardarPrestamo, devolverHerramienta, inventarioPanolForm, guardarInventarioPanol, inventariosAnteriores, verInventario, kitsPanolView, kitPanolForm, addKitRow, guardarKitPanol, borrarKitPanol, usarKitForm, guardarUsoKit, exportarPanolExcel, ventaPanolForm, calcVentaPanol, guardarVentaPanol } from './forms/repuesto.js';
import { contratoForm, renovarContratoForm, limpiarFirmaContrato, generarContrato, compartirContrato, generarConstanciaCesion, mandarContratoAFirmar, avisoFirmaRemota, cancelarFirmaRemota, descargarContratoFirmado, copiarLinkFirma } from './contrato.js';
import { activarPush, desactivarPush, guardarHorarioPush, guardarPreferenciasPush } from './push.js';
import { marcarComprobantePortal, aceptarDocPortal, rechazarDocPortal, driverForm, saveDriver, delDriver, addTelRow, toggleInactivo, aprobarProspecto, onFotoPerfil, regenerarLinkPortal, copiarLinkPortal, togglePortalDesactivado, setTabChofer, liquidacionForm, actualizarLiquidacion, addConceptoRow, confirmarLiquidacion, toggleFavoritoChofer, agregarComunicacion, borrarComunicacion } from './forms/driver.js';
import { goMas, filtrarMas, PAGINAS_MAS, ejecutarAccionMas, mostrarHerramientasAvanzadas } from './views/mas.js';
import { verPestanaReportes } from './views/reportes.js';
import { anotarPaginaMas } from './rutas.js';
import { depositoForm, saveDeposito, delDeposito, semanaAdelantadaForm, guardarSemanaAdelantada, delSemanaAdelantada, confirmarBorrarSemanaAdelantada, fusionarDuplicadosLedger } from './forms/deposito.js';
import { payForm, payFormACuenta, cobrarMulta, onPayCar, savePay, delPay, toggleDepositado, cobrarComprobantePortal, payFormSeguro, onPayTipo, leerComprobanteCobro, onPayPesos, avisoMontoCobro, avisoDuplicadoCobro , monedaCobro } from './forms/payment.js';
import { cruceArchivo, cruceColumna, cruceOrigen, cruceLimpiar, cruceCobrar, cruceIgnorar, cruceConfirmar } from './forms/cruce.js';
import { closeModal, volverDeForm, confirmDel, toast } from './modal.js';
import { attach, liveCam, closeCam, shoot, viewFile, closeViewer, addLink, onPaste, delFile } from './files.js';
import { exportarListaForm, exportarLista } from './exportar.js';
import { depositarCobrosForm, contarDepositar, elegirTodosDepositar, filtrarDepositar, volverDepositar, confirmarDepositar, guardarDepositar } from './forms/depositar-cobros.js';
import { contarMultasSel, elegirTodasMultas, pagarMultasForm, infoRecargoMultas, pagarMultasEnBloque } from './views/multas.js';
import { backup, pickRestore, probarRestore, doRestore, exportCSV, cancelRestore, archivarCobrosViejosForm, actualizarInfoArchivar, archivarCobrosViejos } from './backup.js';
import { corregirTextosAutos, guardarTodoAjustes, descartarCambiosAjustes, saveAjustes, snoozeAlert, toggleEnTramite, silenciarAlertasAuto, guardarNombreEmpresa, guardarDolarAjustes, guardarDatosPago, subirLogo, quitarLogo, guardarProtocoloEmergencia, protocoloEmergenciaForm, anunciosForm, agregarAnuncio, borrarAnuncio, activarModoConsultaUI, desactivarModoConsultaUI, guardarNotaInterna, desafioMesForm, guardarDesafioMes, borrarDesafioMes } from './views/shared.js';
import { posponerSugerencia, resolverSugerencia } from './views/panel.js';
import { socioForm, guardarSocio, borrarSocio, reporteSocios } from './forms/socios.js';
import { adelantoForm, guardarAdelanto, borrarAdelanto } from './forms/adelanto.js';
import { autoseguroForm, registrarTransaccionAutoseguro, borrarTransaccionAutoseguro } from './autoseguro.js';
import { imprimirContactosChoferes } from './views/choferes.js';
import { mostrarNovedades } from './changelog.js';
import { gastosGeneralesView, gastoGeneralForm, onGastoGeneralCat, saveGastoGeneral, delGastoGeneral, gastoRecurrenteForm, onGastoRecurrenteCat, saveGastoRecurrente, delGastoRecurrente } from './forms/gastos-generales.js';
import { proveedoresView, saveProveedor, delProveedor } from './forms/proveedor.js';
import { flushQueue } from './data.js';
import { usuariosView, cambiarRol, toggleActivo } from './forms/usuarios.js';
import { auditoriaView, auditCargarMas, auditFiltrar } from './forms/auditoria.js';
import { mapaFlotaView } from './forms/mapa.js';
import { conectarGoogleUI } from './views/google-ui.js';
import { googleConfigured, loadGis } from './google.js';

/* Las plantillas HTML generadas usan atributos inline (onclick, oninput, …)
   que se resuelven en el scope global, así que las funciones que referencian
   necesitan quedar colgadas de window. */
// Arma funciones que cargan su módulo la primera vez que se usan.
const modulos = new Map();
function perezoso(cargar, nombres) {
  const traer = () => { if (!modulos.has(cargar)) modulos.set(cargar, cargar().catch(e => { modulos.delete(cargar); throw e; })); return modulos.get(cargar); };
  return Object.fromEntries(nombres.map(n => [n, (...a) => traer().then(m => m[n](...a))]));
}

instalarNormalizadorNumeros();
aplicarLetra();
instalarReporteErrores();
instalarBloqueo();
Object.assign(window, { cargaGuiadaForm, previsualizarCarga, guardarCargaGuiada, saltearCargaGuiada, salirCargaGuiada, mostrarHerramientasAvanzadas, historialCambiosView, historialImportarView, confirmarPrepararAsignaciones, bajarPlantillaHistorial, leerPlanillaHistorial, confirmarImportacionHistorial, bajarDetalleImportacion, reintentarFallidasHistorial, deshacerImportacionView, confirmarDeshacerImportacion, revisarTramosView, corregirTramoForm, confirmarRevisionTramo, revisarDepositosView, confirmarRevisionDeposito, editarDepositoAcordadoForm, guardarDepositoAcordado, imputarDepositoForm, previewImputarDeposito, confirmarImputarDeposito, deshacerImputarDeposito, cerrarYAsignarForm, confirmarCerrarYAsignar, cobroRepartidoForm, sumarCobroRepartido, guardarCobroRepartido, nuevoChoferDesde, crearChoferRapido, cerrarChoferRapido, cambiarTipoPersona, mostrarCasillaComprador, reclasificarCompradoresView, aplicarReclasificacionCompradores, toggleDesliza, marcarAjustesCambiados, eliminarAutoForm, recordarGrupo, abrirGrupos, exportarListaForm, exportarLista, contarMultasSel, elegirTodasMultas, pagarMultasForm, infoRecargoMultas, pagarMultasEnBloque, contarAvisosSel, elegirTodosAvisos, avisosEnBloque, PAGINAS_MAS, ejecutarAccionMas, anotarPaginaMas, editarFichaAuto, filtrarMas, monedaCobro, kmHistorialView, marcarCorreccionKm, borrarLecturaKm, arcaForm, guardarArca, generarCsrArca, guardarCertArca, probarArca, facturarCobro, facturaPDF, permisosSeccionesForm, guardarPermisosSecciones, ayudaPantalla, glosarioView, alternarExplicacion, entrarPractica, salirPractica, actaForm, limpiarFirmaActa, guardarActa, actaFirmaRemota, actaFotoLado, actaFotoExistente, actaVerExistentes, avisoFirmaActa, copiarLinkActa, cancelarFirmaActa, generarActaFirmada, erroresView, portalAjustesForm, guardarPortalAjustes, cierreMesView, cerrarMes, reabrirMes, cerrarSesionGlobal, cerrarSesionDe, vencimientosAlCalendario, agendaAlCalendario, elegirLetra, metaSemanalView, fichasModeloView, fichaModeloForm, guardarFichaModelo, danosView, clickMapaDano, nuevoDanoForm, guardarDano, repararDano, mensajeATodosForm, armarMensajeATodos, bienvenidaForm, enviarBienvenida, copiarBienvenida, bienvenidaConfigForm, guardarBienvenidaConfig, volverTextoBienvenida, cajaChicaView, guardarCajaChica, agendaView, referidosView, guardarReglaReferido, darPremioReferido, consultaPatenteView, rondaPatente, pasoPatente, cambiarLugarPatente, abrirConsultaPatente, resultadoPatente, guardarDeudaPatente, patentePagada, gastoPatente, lugaresPatenteView, guardarLugaresPatente, quitarLugarPatente, datosFaltantesView, corregirMontosView, aplicarCorreccionMontos, cambiarMiContrasenaForm, guardarMiContrasena, olvideContrasena, guardarNuevaContrasena, contrasenaUsuarioForm, generarContrasena, guardarContrasenaUsuario, leerTituloAuto,
  agendarServiceForm, guardarServiceAgendado, recordarServiceView, marcarServiceRecordado, agregarReclamo, resolverReclamo, borrarReclamo, llamarYAnotar, saludoView, mandarSaludo, marcarSaludado,
  aprobarGastoChofer, rechazarGastoChofer, cerrarAvisoAtraso, cerrarDevolucion,
  consultaMultasView, rondaMultas, abrirConsultaMulta, resultadoConsultaMulta, cargarMultaManual, terminarConMultas, leerCapturaMultas, guardarMultasLeidas, lugaresMultasView, guardarLugaresMultas,
  gpsView, generarClaveGps, copiarUrlGps, guardarConfigGps, zonaGpsForm, ubicacionZonaGps, guardarZonaGps, borrarZonaGps,
  elegirPantallaInicio, limpiarFiltrosGuardados, toast, recorridoApp,
  papeleraView, restaurarPapelera,
  seguroFinanciadoForm, guardarSeguroFinanciado, cuotaSeguroForm, guardarCuotaSeguro, onDevolucionSeguro,
  kmRecorridoForm, guardarKmRecorrido, anularKmRecorrido, kmSemanaForm, yaCargadosKmSemana, guardarKmSemana,
  tiemposRespuestaView, duracionChoferesView, kmFlotaView, servicesATiempoView, chequeoView, hacerChequeo, verChequeo,
  candidatosCompraView, candidatoCompraForm, guardarCandidatoCompra, descartarCandidato, comprarCandidato, comprasPorVendedorView, calendarioComprasView, guardarCalendarioCompras,
  onFrecuencia, onRegistrarPagos, cargoFinanciadoForm, calcCargoFinanciado, guardarCargoFinanciado, borrarCargoFinanciado, rankingFinanciacionesView,
  mensajesProgramadosView, guardarMensajeProgramado, borrarMensajeProgramado, enviarMensajeProgramado, marcarMensajeEnviado, cerrarMensajeProgramado, marcarLinkEnviado, marcarAgradecido,
  ui, go, verPestanaReportes, render, renderList, sincronizarAhora: flushQueue,
  doLogin, logout, reintentarPerfil, activarBiometria, desactivarBiometria, loginConBiometria,
  valorSemanalForm, guardarValorSemanal, volverDeValorSemanal, actualizarTarifaForm, guardarTarifa, quitarTarifa,
  avisarLicencia, completarDato, cerrarCompletarDato, guardarDatoFaltante, subirPapelFaltante, agregarCostoExtra, quitarCostoExtra,
  carForm, onTipo, autoCuota, saveCar, delCar, toggleVendido, sugerirAjusteInflacion, sacarDeTaller, setTabAuto, venderAutoForm, confirmarVenta, cronogramaCuotasForm, accesorioForm, saveAccesorio, delAccesorio, qrAutoForm, toggleFavoritoAuto, simularAumentoForm, calcularSimulacionAumento,
  cedulaForm, guardarCedula, editarCedulaForm, guardarEdicionCedula, bajaCedula, vtvTurnoForm, guardarVtvTurno, borrarVtvTurno, vtvResultadoForm, guardarVtvResultado, medicionBateriaForm, guardarMedicionBateria, estimarCubiertaIA, valoresMercadoView, guardarValoresMercado, codigoFallaForm, onCodigoFalla, guardarCodigoFalla, resolverCodigoFalla, leerOBD, ejecutarLecturaOBD,
  nuevaOTForm, crearOT, otForm, guardarDatosOT, agregarTareaOT, sumarChecklistOT, onChecklistOT, checklistsTrabajoView, agregarChecklistTrabajo, guardarChecklistsTrabajo, toggleTareaOT, agregarRepuestoOT, quitarRepuestoOT, agregarHorasOT, quitarHorasOT, valorHoraForm, guardarValorHora, subirFotoOT, cerrarOTForm, cerrarOT, cancelarOT, ordenesView, marcarEnTaller,
  aprobacionesView, guardarUmbralAprobacion, aprobarPendiente, rechazarPendiente, bitacoraView, decisionForm, guardarDecision, borrarDecision, metasForm, guardarMetas,
  turnoServiceForm, responderTurno, auxilioView, atenderAuxilio, aprobarCambiosDatos, rechazarCambiosDatos, atenderOpinionOT, reabrirOT, borrarOT,
  recordatoriosView, saveRecordatorio, toggleHechoRecordatorio, delRecordatorio, tareaView, volverDeTarea, cerrarTarea, fotoTareaElegida, quitarFotoTarea, marcarTareaVista,
  compararAutosForm, renderComparacionAutos,
  reportePersonalizadoForm, toggleColumnaReporte, renderReportePersonalizado, exportarReportePersonalizado, exportarReportePersonalizadoPDF, guardarFavoritoReporte, cargarFavoritoReporte, borrarFavoritoReporte,
  goMas,
  mantAtajoFecha, listaDeCompraForm,
  repuestoForm, saveRepuesto, delRepuesto, movimientoStockForm, guardarMovimientoStock, delMovimientoStock,
  onRepuestoCat, prestarHerramientaForm, guardarPrestamo, devolverHerramienta, inventarioPanolForm, guardarInventarioPanol, inventariosAnteriores, verInventario,
  kitsPanolView, kitPanolForm, addKitRow, guardarKitPanol, borrarKitPanol, usarKitForm, guardarUsoKit, exportarPanolExcel, guardarCoberturaPanol, ventaPanolForm, calcVentaPanol, guardarVentaPanol,
  activarPush, desactivarPush, guardarHorarioPush, guardarPreferenciasPush,
  contratoForm, renovarContratoForm, limpiarFirmaContrato, generarContrato, compartirContrato, generarConstanciaCesion,
  driverForm, saveDriver, delDriver, addTelRow, toggleInactivo, aprobarProspecto, onFotoPerfil, regenerarLinkPortal, copiarLinkPortal, togglePortalDesactivado, setTabChofer, liquidacionForm, actualizarLiquidacion, addConceptoRow, confirmarLiquidacion, toggleFavoritoChofer, agregarComunicacion, borrarComunicacion,
  adelantoForm, guardarAdelanto, borrarAdelanto,
  depositoForm, saveDeposito, delDeposito, semanaAdelantadaForm, guardarSemanaAdelantada, delSemanaAdelantada, confirmarBorrarSemanaAdelantada, fusionarDuplicadosLedger,
  depositarCobrosForm, contarDepositar, elegirTodosDepositar, filtrarDepositar, volverDepositar, confirmarDepositar, guardarDepositar,
  payForm, payFormACuenta, cobrarMulta, onPayCar, savePay, delPay, toggleDepositado, cobrarComprobantePortal, marcarComprobantePortal, aceptarDocPortal, rechazarDocPortal, payFormSeguro, onPayTipo, leerComprobanteCobro, onPayPesos, avisoMontoCobro, avisoDuplicadoCobro, renderCarpetaLegal, subirDocLegal, originalLegalForm, guardarOriginalLegal, cerrarOriginalLegal, renderSeguroDocs, subirDocSeguro, completarSeguroConIA, leerCotizacionSeguro, agregarCotizacionSeguro, quitarCotizacionSeguro, elegirCotizacionSeguro,
  mandarContratoAFirmar, avisoFirmaRemota, cancelarFirmaRemota, descargarContratoFirmado, copiarLinkFirma,
  cruceArchivo, cruceColumna, cruceOrigen, cruceLimpiar, cruceCobrar, cruceIgnorar, cruceConfirmar, ayudaSeguroPaga, corregirSeguroForm, guardarCorreccionSeguro,
  closeModal, volverDeForm, confirmDel,
  attach, liveCam, closeCam, shoot, viewFile, closeViewer, addLink, onPaste, delFile,
  backup, pickRestore, probarRestore, doRestore, exportCSV, cancelRestore, archivarCobrosViejosForm, actualizarInfoArchivar, archivarCobrosViejos,
  corregirTextosAutos, guardarTodoAjustes, descartarCambiosAjustes, saveAjustes, snoozeAlert, toggleEnTramite, silenciarAlertasAuto, guardarNombreEmpresa, guardarDolarAjustes, guardarDatosPago, subirLogo, quitarLogo, guardarProtocoloEmergencia, protocoloEmergenciaForm,
  anunciosForm, agregarAnuncio, borrarAnuncio, activarModoConsultaUI, desactivarModoConsultaUI, guardarNotaInterna,
  desafioMesForm, guardarDesafioMes, borrarDesafioMes,
  posponerSugerencia, resolverSugerencia,
  socioForm, guardarSocio, borrarSocio, reporteSocios,
  autoseguroForm, registrarTransaccionAutoseguro, borrarTransaccionAutoseguro,
  imprimirContactosChoferes, mostrarNovedades,
  gastosGeneralesView, gastoGeneralForm, onGastoGeneralCat, saveGastoGeneral, delGastoGeneral, gastoRecurrenteForm, onGastoRecurrenteCat, saveGastoRecurrente, delGastoRecurrente,
  proveedoresView, saveProveedor, delProveedor,
  usuariosView, cambiarRol, toggleActivo, auditoriaView, auditCargarMas, auditFiltrar, mapaFlotaView,
  conectarGoogleUI, onPeriodoGasto,
});

// Pantallas que se usan menos: se bajan recién la primera vez que se abren, así la app arranca más rápido.
Object.assign(window,
  perezoso(() => import('./forms/seguros.js'), ['segurosView']),
  perezoso(() => import('./forms/revisar-datos-ui.js'), ['revisarDatosView']),
  perezoso(() => import('./forms/ficha-chofer.js'), ['fichaChoferView']),
  perezoso(() => import('./forms/desglose-deuda.js'), ['desgloseDeudaView']),
  perezoso(() => import('./forms/detalle-total.js'), ['verDetalleTotal']),
  perezoso(() => import('./forms/cargar-deuda.js'), ['cargarDeudaForm', 'guardarDeudaCargada', 'borrarDeudaCargada', 'sugerirRecargo']),
  perezoso(() => import('./forms/asignar-multas.js'), ['asignarMultasView', 'aplicarAsignacionMultas', 'deshacerAsignacionMultas']),
  perezoso(() => import('./forms/agenda-semanal.js'), ['agendaSemanalView', 'agendaSemanalForm', 'guardarAgendaSemanal', 'volverAgendaSemanal']),
  perezoso(() => import('./forms/autos-parados.js'), ['autosParadosView', 'motivoParadaForm', 'guardarMotivoParada', 'quitarMotivoParada']),
  perezoso(() => import('./forms/dias-parados.js'), ['diasParadosView']),
  perezoso(() => import('./forms/deudas-cero.js'), ['deudasCeroView', 'aplicarDeudasCero', 'deshacerDeudasCero']),
  perezoso(() => import('./forms/inicio-contratos.js'), ['inicioContratosView', 'guardarInicioContratos']),
  perezoso(() => import('./forms/importar-seguros-ui.js'), ['importarSegurosForm', 'previsualizarSeguros', 'confirmarImportacionSeguros']),
  perezoso(() => import('./forms/importar-multas.js'), ['importarMultasForm', 'bajarModeloMultasCSV', 'leerArchivoMultas', 'confirmarImportacionMultas', 'bajarErroresMultas']),
  perezoso(() => import('./forms/contador.js'), ['contadorForm', 'exportarContador']),
  perezoso(() => import('./forms/modelo-contrato.js'), ['modeloContratoForm', 'guardarModeloContrato', 'verificarVersionesContrato']),
  perezoso(() => import('./forms/prueba-copia.js'), ['probarCopiaAhora', 'hacerCopiaAhora']),
  perezoso(() => import('./forms/diagnostico.js'), ['revisarInstalacion']),
  perezoso(() => import('./forms/cargas-bot.js'), ['cargasBotView', 'resolverCargaBot']),
  perezoso(() => import('./export-excel.js'), ['exportarExcel']),
  perezoso(() => import('./forms/ajuste.js'), ['ajusteForm', 'saveAjuste', 'delAjuste']),
  perezoso(() => import('./forms/alta-rapida.js'), ['altaRapidaAutoForm', 'onAltaRapidaAutoTipo', 'guardarAltaRapidaAuto', 'altaRapidaChoferForm', 'guardarAltaRapidaChofer']),
  perezoso(() => import('./forms/asignacion.js'), ['asignarChoferForm', 'guardarAsignacionChofer', 'quitarChofer', 'asignarAutoForm', 'guardarAsignacionAuto', 'quitarAutoDeChofer', 'onAsignacionTipo', 'calcularCuotaAsignacion', 'onAsignarAutoElegido']),
  perezoso(() => import('./forms/calculadora.js'), ['calculadoraForm', 'calcularComparacion', 'roiAutoForm', 'calcularRoi', 'escenarioFlotaForm', 'calcularEscenarioFlota']),
  perezoso(() => import('./forms/cuenta.js'), ['cuentaCorrienteView', 'planPagosForm', 'planPagosRecalcular', 'guardarPlanPagos', 'cerrarPlanPagos', 'cuentaCorrientePDF']),
  perezoso(() => import('./forms/editar-cobro.js'), ['editarCobroForm', 'guardarEdicionCobro', 'cerrarEdicionCobro']),
  perezoso(() => import('./forms/denuncia.js'), ['denunciaSiniestroView', 'copiarDenuncia', 'pdfDenuncia']),
  perezoso(() => import('./forms/gasto-rapido.js'), ['cambiarAutoGasto', 'gastoRapidoForm']),
  perezoso(() => import('./forms/gasto.js'), ['gastoForm', 'saveGasto', 'delGasto', 'reclamoSeguroForm', 'guardarReclamoSeguro', 'elegirCategoriaGasto', 'leerFacturaGasto']),
  perezoso(() => import('./forms/guias.js'), ['guiasView', 'agregarGuia', 'guardarGuias']),
  perezoso(() => import('./forms/inspeccion.js'), ['inspeccionForm', 'saveInspeccion', 'delInspeccion', 'limpiarFirmaInspeccion', 'renderPasosFotos', 'fotoPaso', 'compararInspeccion']),
  perezoso(() => import('./forms/mantenimiento-lote.js'), ['mantenimientoLoteForm', 'marcarTodosLote', 'saveMantenimientoLote']),
  perezoso(() => import('./forms/mantenimiento.js'), ['mantenimientoForm', 'onMantCar', 'onMantItem', 'saveMantenimiento', 'delMantenimiento', 'editarPlanMantenimiento', 'guardarPlanMantenimiento', 'addRepuestoMantRow', 'leerFacturaMant', 'cargarKitMant']),
  perezoso(() => import('./forms/multa.js'), ['multaForm', 'onMultaCar', 'onMultaFecha', 'onMultaTipo', 'saveMulta', 'delMulta', 'borrarMultasHuerfanas']),
  perezoso(() => import('./forms/pantalla-oficina.js'), ['pantallaOficina', 'salirPantallaOficina', 'refrescarPantallaOficina']),
  perezoso(() => import('./forms/patrimonio.js'), ['patrimonioView', 'guardarPatrimonio']),
  perezoso(() => import('./forms/reemplazo-temporal.js'), ['reemplazoTemporalForm', 'saveReemplazoTemporal', 'finalizarReemplazoTemporal']),
  perezoso(() => import('./forms/sancion.js'), ['sancionForm', 'saveSancion', 'delSancion']),
  perezoso(() => import('./forms/search.js'), ['searchView', 'doSearch', 'usarFiltroReciente']),
  perezoso(() => import('./forms/simulador.js'), ['simuladorFinanciacionForm', 'simuladorElegirAuto', 'simuladorCalcular', 'simuladorCompartir', 'simuladorPDF', 'simuladorUsar', 'simuladorTogglePlazo', 'simuladorAgregarPlazo']),
  perezoso(() => import('./forms/siniestro.js'), ['siniestroForm', 'onSiniestroCar', 'onSiniestroFecha', 'saveSiniestro', 'delSiniestro', 'generarGastoSiniestro']),
  perezoso(() => import('./forms/sitio-empresa.js'), ['sitioEmpresaForm', 'guardarSitioEmpresa']),
  perezoso(() => import('./forms/traspaso.js'), ['traspasoForm', 'saveTraspaso']),
  perezoso(() => import('./google-calendar.js'), ['syncCalendarUI']),
  perezoso(() => import('./google-drive.js'), ['syncDriveUI']),
  perezoso(() => import('./google-sheets.js'), ['syncSheetsUI', 'syncMultasSheetsUI', 'syncMantenimientoSheetsUI']),
  perezoso(() => import('./huerfanos.js'), ['buscarArchivosHuerfanos', 'confirmarBorrarHuerfanos']),
  perezoso(() => import('./plantillas.js'), ['plantillaForm', 'onPlantillaTipo', 'generarPlantilla', 'marcarCartaEnviada']),
  perezoso(() => import('./recibo.js'), ['reciboPDF', 'reciboCompartir', 'estadoCuentaPDF']),
  perezoso(() => import('./reporte-ejecutivo.js'), ['descargarReporteEjecutivo'])
);

window.addEventListener('online', () => { flushQueue(); render(); });
window.addEventListener('offline', () => render());

if (googleConfigured()) loadGis().catch(() => {});

// Busca una versión nueva de la app y recarga.
window.buscarActualizacion = async () => {
  toast('Buscando actualización…');
  try { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); } catch (e) {}
  setTimeout(() => location.reload(), 2500);
};

window.elegirMonedaVista = elegirMonedaVista;
window.elegirVistaInicio = elegirVistaInicio;
cargarPreferencias();
init();
plataSinCortes();
