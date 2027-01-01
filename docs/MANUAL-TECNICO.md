# LD Rental — Manual técnico

Para quien tenga que mantener o seguir la app. El manual de uso está dentro de la app
(Más → "Ver cómo usar la app", al pie).

## Qué es

Una app web instalable (PWA) para administrar una flota de autos alquilados a choferes:
autos, choferes, cobros, deudas, vencimientos, mantenimiento, multas, siniestros, pañol,
reportes y un portal para que cada chofer vea su cuenta.

- **Frontend:** Vite + JavaScript sin framework. Las pantallas se arman como texto HTML y
  los botones llaman funciones globales (`onclick="carForm('id')"`).
- **Base de datos y usuarios:** Supabase (Postgres + Auth + Storage + Edge Functions).
- **Publicación:** Vercel, desde la rama `main` de GitHub. Producción:
  `https://app.ldrental.com.ar` (también `ldrental-ten.vercel.app`).

## Cómo correrla en una compu

```bash
npm install
# archivo .env con los datos del proyecto de Supabase:
#   VITE_SUPABASE_URL=https://<proyecto>.supabase.co
#   VITE_SUPABASE_KEY=<clave pública anon>
npm run dev        # http://localhost:5173
npm test           # tests automáticos (vitest)
npm run build      # arma dist/
```

En Vercel, `buildCommand` es `npm test && npm run build`: si un test falla, no se publica.

## Estructura

| Carpeta / archivo | Qué hay |
|---|---|
| `src/main.js` | Entrada. Decide si cargar la app, el portal del chofer (`#/portal/...`) o la postulación (`#/postulacion`). |
| `src/app.js` | Cuelga de `window` todas las funciones que usan los botones. Las pantallas poco usadas se cargan bajo demanda (`perezoso`). |
| `src/session.js` | Login, carga inicial, cierre de sesión forzado. |
| `src/nav.js` | Pestañas y `render()`. En el celular la barra tiene 5 botones; los de `NAV_SOLO_COMPU` se ven solo en la compu y en el celular están en Más → Lo principal. |
| `src/vencimientos.js` | Vencimientos: en qué pestaña va cada aviso (por su `key`), semáforo, orden, contadores y las cuotas y alquileres. Un aviso nuevo cae en "Otros avisos" salvo que se sume a `RE_DOCS` o `RE_PAGOS`. |
| `src/state.js` | Estado en memoria `S` (colecciones) y `ui` (filtros). Clientes `sb` (Supabase) y `as` (archivos). |
| `src/data.js` | `save()` / `remove()`: guardado con control de versiones, cola sin conexión, cierre de mes, auditoría y cambios sensibles. |
| `src/memo.js` | Índices (`de(col, campo, valor)`) y memoria de cálculos. Llamar `tocarDatos()` si se cambia `S` a mano. |
| `src/calc.js` | Cuentas del negocio: deuda (`calc`), alertas, rentabilidad, mantenimiento. |
| `src/settings.js` | Ajustes. Los de `SYNC_KEYS` se comparten entre usuarios (tabla `app_settings`). `featureOculta(key)` dice si una función está oculta: las de `FEATURES_OCULTAS_POR_DEFECTO` (`constants.js`) se ven solo si están en `featuresMostradas`; las demás, salvo que estén en `featuresOcultas`. |
| `src/forms/` | Formularios y pantallas de cada tema (auto, chofer, cobro, acta, etc.). |
| `src/views/` | Pestañas principales (panel, autos, choferes, cobros, más…). |
| `src/membrete.js` | Encabezado, numeración correlativa y pie de todos los PDF. |
| `src/recibo-pdf.js` | Dibujo del recibo de cobro, el mismo para la app y el portal. El número lo asigna la base (`sql/fase_recibos_numeracion.sql`); sin esa migración, el contador de los ajustes. |
| `src/validar.js` | DNI, CUIT, CBU, patente y teléfono. |
| `src/calc-auto.js` | Cuentas de los papeles de cada auto (GNC, cédulas de autorizado, VTV). |
| `src/para-corregir.js` | Temas de la pantalla "Para corregir". |
| `src/portal-actas.js` | Lectura y firma de actas en el portal del chofer. |
| `src/paradas.js` | Días parado, motivo e informe mensual. |
| `src/valor-mercado.js` | Valor de mercado con el dólar de su día y pérdida por año. |
| `src/cinco-numeros.js`, `src/inicio-vista.js` | Los cinco números clave de Inicio y qué vista eligió cada usuario. |
| `src/kuotta-ui.js`, `src/kuotta-vivo.js` | Totales de Kuotta: cargados a mano y en vivo. |
| `src/saldo-financiados.js` | Lo que falta cobrar de cada financiado y de dónde sale (Patrimonio). |
| `src/backup.js`, `src/google-drive.js` | Copia manual, restauración y subida a Drive desde la app. |
| `src/conflictos.js` | Junta cambios cuando dos personas editan lo mismo. |
| `src/errores.js` | Registro de errores en la tabla `app_errores`. |
| `supabase/functions/` | Funciones del servidor (ver abajo). |
| `sql/` | Scripts para crear tablas y permisos. Todos se pueden volver a correr. |
| `tests/` | Tests automáticos. |

## Datos

Cada colección es una tabla con la misma forma:

```sql
id text primary key, data jsonb, updated_at timestamptz
```

Colecciones (`COLS` en `src/constants.js`): cars, drivers, payments, gastos, proveedores,
sanciones, prospectos, inspecciones, mantenimientos, multas, depositos, siniestros,
gastosrecurrentes, recordatorios, encuestas, repuestos. Aparte: `app_settings`,
`profiles`, `audit_log`, `historial_cambios`, `cajachica`, `app_errores`, `push_subscriptions`, `arca_config` (solo la función de ARCA).

### Campos principales

Lo más importante de `data` en cada tabla; no es la lista completa. Casi todos son opcionales: un registro viejo puede no
tenerlos y tiene que seguir andando. Las fechas van como texto `AAAA-MM-DD`. `files` son los archivos: acá va solo la ficha de
cada uno (`id`, `name`, `cat`, `type`, `size`, `fecha`); el archivo está en Storage, bucket `documentos`.

**Autos (`cars`)**

| Tema | Campos |
|---|---|
| Identificación | `patente`, `marca`, `modelo`, `anio`, `color`, `cilindrada`, `vin`, `numeroMotor`, `numeroFlota`, `combustible` |
| Situación | `tipo` (`alquiler`, `financiado`, `disponible`, `taller`, `baja`), `vendido`, `fechaVenta`, `disponibleDesde`, `motivosParada` |
| Contrato actual | `choferId`, `inicio`, `monto`, `tarifas`; en financiados, `total`, `cuotas`, `anticipo`, `frecuencia`; `deudaInicial`, `ajustesDeuda` |
| Contratos anteriores | `historialChoferes`: un tramo por chofer (`id`, `choferId`, `desde`, `hasta`, `saldoFinal`…) |
| Vencimientos | `vtv`, `seguro`, `impuesto`, `cedula`, `habilitacion`, `gncOblea`, `gncHidraulica`; los cambios, en `vencHistorial` |
| Papeles | `cedulasAutorizado`, `vtvTurno`, `vtvHistorial`, `carpetaLegal`, `form08`, `files` |
| Actas | `actas`, `firmasActas` |
| Compra y valor | `fechaCompra`, `costoCompra`, `costoCompraMoneda`, `costoCompraUSD`, `gastosPatentamiento`, `costoTransferencia`, `yaTransferido`, `costosExtra`, `titularRegistral`, `valorMercado`, `valorMercadoHist` |
| Seguro y patente | `aseguradora`, `polizaNumero`, `coberturaSeguro`, `franquiciaSeguro`, `seguroMensual`, `seguroPaga`, `seguroFinanciado`, `seguroCuotas`, `patenteMensual` |
| Kilómetros y taller | `km`, `kmHistorial`, `kmRecorridos`, `mantenimientoPlan`, `turnosService`, `ordenes`, `historialTaller`, `danos`, `neumaticos` |
| Otros | `kuotta` (totales cargados a mano), `agendaSemanal` (hora y responsable de entregas) |

**Choferes (`drivers`)**

| Tema | Campos |
|---|---|
| Datos | `nombre`, `dni`, `cuit`, `condicionIva`, `tel`, `domicilio`, `fechaIngreso`, `contactoEmergencia`, `garanteNombre`, `garanteTel`, `rating` |
| Papeles | `licVenc`, `tipoLicencia`, `antecedentesVenc`, `files` |
| Situación | `inactivo`; `prospecto: true` y `etapaProspecto` si todavía no trabaja; `tipoPersona: 'comprador'` |
| Plata | `adelantos`, `cargosOtros` (otras deudas y saldos de contratos cerrados), `liquidacion`, `devolucion` |
| Portal | `portalToken`, `portalDesactivado`, `comprobantesPortal` |

**Las demás**

| Tabla | Campos |
|---|---|
| `payments` (cobros) | `carId`, `choferId`, `asignacionId` (tramo), `fecha`, `monto`, `tipo` (`alquiler`, `cuota` en dólares, `seguro`, `multa`, `adelanto`, `cargo`), `metodo`, `parcial`, `nota`, `pesos`, `cotizacion`, `cotizacionDia`, `comprobanteRef`, `grupoCobro` (partes de un mismo cobro), `multaIds`, `imputadoACargo`, `fueraDeContrato`, `reciboNumero` |
| `gastos` | `carId` (vacío = general), `categoria`, `fecha`, `costo`, `km`, `proveedor`, `descripcion`, `facturaNumero`, `mesCorresponde`, `mesesCubre`, `generadoAuto`, `recuperaDe`, `cotizacionDia`, `pendienteAprobacion` |
| `mantenimientos` | `carId`, `item`, `tipo` (`preventivo`, `correctivo`), `fecha`, `km`, `costo`, `marca`, `especificacion`, `proveedorId`, `garantiaMeses`, `garantiaKm`, `otId` |
| `multas` | `carId`, `choferId`, `numeroActa`, `fecha`, `tipoInfraccion`, `organismo`, `monto`, `recargo`, `fechaLimitePago`, `estado`, `fechaPago`, `pagadaPor` |
| `depositos` | `driverId`, `carId`, `fecha`, `monto` (negativo = salida), `tipo`, `medio`, `paymentId`, `multaId`, `siniestroId`, `nota` |
| `siniestros` | `carId`, `choferId`, `tipo`, `fecha`, `lugar`, `descripcion`, `responsable`, `franquicia`, `costoTaller`, `montoSeguro`, `numeroSiniestro`, `estado` |
| `inspecciones` | `carId`, `driverId`, `tipo`, `fecha`, `km`, `combustible`, `items`, `fotos`, `firma`, `notas` |
| `recordatorios` (tareas) | `texto`, `fecha`, `asignadoA`, `creadoPor`, `carId`, `hecho`, `hechoPor`, `hechoEl`, `aviso`, `avisoVisto`, `cierres` |
| `repuestos` (pañol) | `nombre`, `tipo`, `categoria`, `unidad`, `stockActual`, `stockMinimo`, `costoUnitario`, `proveedorId`, `movimientos` |
| `proveedores` | `nombre`, `rubro`, `tel`, `rating`, `deudaPendiente`, `fechaPago` |
| `sanciones` | `driverId`, `fecha`, `motivo` |
| `gastosrecurrentes` | `nombre`, `categoria`, `montoMensual`, `activo` |
| `encuestas` | `choferId`, `rating`, `comentario`, `fecha` |
| `prospectos` | Tabla vieja: ninguna pantalla la usa. Los prospectos de hoy son `drivers` con `prospecto: true`. |
| `cajachica` | `tipo` (`entrega`, `gasto`, `devolucion`), `persona`, `monto`, `fecha`, `concepto`, `gastoId`, `carId` |
| `app_settings` | La fila `main` tiene los ajustes compartidos, `papelera`, `mesesCerrados`, `docNumeros` y `patrimonioCaja`; otras filas son del bot y de los avisos. |
| `profiles` | No usa `data`: `rol` (`admin`, `supervisor`, `empleado`, `lectura`) y `activo`. |

### Reglas de cada tema

**Permisos (RLS):** cualquier usuario activo lee y escribe; borrar, solo administrador o
supervisor (`can_delete()`); auditoría y errores, solo el administrador los lee.

**Rol en la app:** `loadOwnProfile` (`src/roles.js`) lee el perfil y anota en `S.perfilEstado` cómo salió: `cargando`, `ok`,
`error` o `sin-tabla`. Falla cerrado: mientras carga o si hay un error, nadie es administrador ni supervisor y la app se
comporta como para un operador, sin "Revisar datos" ni historial de cambios. Con `error`, o si el usuario no tiene fila en
`profiles`, `nav.js` muestra un aviso con "Reintentar" (`reintentarPerfil`, en `session.js`); con `error` también se reintenta
al volver internet. Solo `sin-tabla` (instalación vieja, sin roles) deja a todos como administradores, y pide el código exacto
de la base: `PGRST205`, o `42P01` que nombre a `profiles`. Para dar un permiso usar `isAdmin()` y las demás funciones de
`roles.js`, nunca `!S.profilesEnabled`. Esto es lo que muestra la interfaz: los permisos que valen son los de la base.

**Guardado con versión:** `save()` actualiza solo si `updated_at` no cambió desde que se
leyó. Si cambió, trae lo del servidor, junta los campos (`combinar`) y, si los dos tocaron
el mismo campo, pregunta cuál dejar. Las funciones del servidor también tienen que cambiar `updated_at` en cada guardado: el
portal cambia registros solo por `guardarFila`, que relee y reintenta si alguien guardó en el medio (como `modificar` en el bot).

**Ajustes compartidos con versión:** `saveSettings()` anota solo las claves de `SYNC_KEYS` que cambiaron y las sube si la fila
`main` de `app_settings` conserva su `updated_at`. Si no, relee, junta por clave (`src/settings-juntar.js`) y reintenta hasta 5
veces. Lo que no subió queda en `flota-settings-pendientes` (localStorage) y se prueba al volver internet o a la app. Dentro de
`data`, `_cambios` dice cuándo se cambió cada clave: si los dos tocaron lo mismo, gana lo más nuevo y se avisa. Una lista
compartida nueva hay que sumarla a `LISTAS` en `settings-juntar.js` para que se junte por elemento; si no, queda una entera.

**Historial de cambios:** la tabla `historial_cambios` guarda campo, antes y después de autos, choferes, cobros y multas. Qué
cambió se calcula solo en `supabase/functions/_shared/historial-cambios.js`. En la app lo anotan `save`, `remove`, las
importaciones, la restauración y la cola sin conexión de `src/data.js`: no escribir esas tablas por otro lado (los archivos
van por `patchDoc`, que usa `save`). Las funciones del servidor llaman a `anotarEnServidor` después de guardar; entran con la
clave de servicio, van con origen `manual` (o `importacion`) y se reconocen por `user_email` (teléfono, "Portal del
chofer: …", "GPS"). Nunca frena un guardado. El GPS anota los km una vez por día y no las posiciones. `audit_log` sigue
diciendo solo quién guardó: lo que no tiene detalle se muestra como "sin detalle, registro anterior".

**Mes cerrado:** `settings.mesesCerrados`. Cobros, gastos, depósitos y mantenimientos de un
mes cerrado solo los toca un administrador, y queda en la auditoría como cambio sensible. La regla está en
`supabase/functions/_shared/mes-cerrado.js` (app y "deshacer" del bot).

**Deshacer por WhatsApp:** todo lo que el bot guarda con `guardar` o `modificar(…, u)` queda anotado, con el antes y el
después, en la fila `whatsapp-cargas-<teléfono>` de `app_settings` (las últimas 10 cargas de 24 horas). "deshacer" pide
confirmación y saca lo creado (primero a la papelera, después se borra) o devuelve los campos modificados, solo si siguen
como los dejó la carga. Reglas en `_shared/deshacer-carga.js`; permiso `borrar` del bot (administrador).

**Fallos del bot:** si un mensaje falla, el bot contesta y después lo guarda en `app_errores` con `data.origen = 'bot'` (si
ese guardado falla, queda solo en el log). Se ven en `src/forms/cargas-bot.js`. "Resuelta" es otra fila, con
`origen: 'bot_resuelta'` y el id del fallo en `de`, porque la tabla no tiene política para modificar. Reglas en
`_shared/fallos-bot.js`. En el bot, un error que se contesta sin llegar a `procesar` se suma con `anotarFallo(u, …)`.

**Aviso de errores:** viene apagado. Lo enciende un administrador en Ajustes (`avisosErrores: 'encendido'` en la fila `main`; sin
el ajuste, o si no se puede leer, no se manda nada). Encendido, un error nuevo de la app, el bot o el portal manda una push a los
administradores activos que tienen las notificaciones activadas (`push_subscriptions.user_id` + `profiles`). Todo está en `_shared/aviso-errores.js`: el mismo error no se
repite por 6 horas (`HORAS_ENTRE_AVISOS`) y ese control es la fila `avisos-errores` de `app_settings`. La app lo pide con la
acción `avisar_error` de `usuarios-admin`, solo si el usuario es administrador (al resto le responde 403); el portal
guarda sus fallas (respuestas 500 y errores de pantalla) en `app_errores`, con `pantalla: 'Portal del chofer'`. No frena la respuesta y falla en silencio.

**Revisión diaria:** al abrir la app, `session.js` corre "Para corregir" una vez por día si el usuario es administrador
(`programarRevisionDiaria`), con todo cargado y después de dibujar. El resultado queda en ese celular (`localStorage`,
`ld-revision-diaria`); qué se guarda y cómo se reconoce un aviso nuevo está en `src/revision-diaria.js`. No modifica datos.
La lista se recalcula siempre, así que puede no coincidir con la revisión guardada. Son nuevos los avisos que marcó la última revisión
y los que aparecieron después, también los de un tema que la app no revisaba. La tarjeta dice cuántos se sumaron y cuántos ya no están.
Un aviso se reconoce por su texto: si se reescriben los textos hay que subir `TEXTOS` en `src/revision-diaria.js`, así lo guardado con
los de antes se compara por tema y registro y los avisos de siempre no figuran como nuevos.

**Textos de "Para corregir":** dicen qué pasa y qué se puede hacer, sin "tramo" ni "id". Los motivos de `revisarAuto` son códigos internos;
lo que se muestra sale de `textosDeMotivos` (`src/revisar-tramos.js`). Un tema que está en dos niveles lleva un nombre en cada uno
(`nombreTema(tipo, nivel)`, en `src/para-corregir.js`).

**Papelera:** `settings.papelera`, con las reglas de `_shared/papelera.js`. Los ajustes se suben enteros: antes de subirlos,
la app suma lo que otro (el bot, otro celular) mandó a la papelera, para no pisarlo.

**Depósito de garantía:** qué movimientos de `depositos` lo forman y cuánto queda se define solo en
`supabase/functions/_shared/depositos.js` (lo usan la app, el portal y el bot). Es una deuda de la
empresa con el chofer; pasa a ser ingreso recién cuando se aplica a una deuda: un movimiento `aplicacion`
(negativo, con `paymentId`) más un cobro con `metodo: 'deposito'`, que no es plata nueva (no va a la caja ni al
cruce con el banco). Los dos se borran juntos (`src/deposito-aplicado.js`). Lo que se devuelve es un movimiento
`devolucion`. `src/depositos-contrato.js` reparte esos movimientos por contrato; `panelDepositos` arma con eso la pantalla
"Depósitos en custodia" (`src/views/depositos.js`). Un monto acordado vacío o en 0 es un dato que falta (la ficha guarda 0 si el campo
queda vacío): se pide cargarlo y no se calcula "pagado de más".

**Total de depósitos en custodia:** la única cuenta es `depositosEnCustodia` (`src/calc.js`), para Inicio, Reportes, Patrimonio y la
pantalla Depósitos en custodia. Suma el saldo de cada chofer de la lista, también los inactivos; un saldo negativo cuenta como 0. Los
movimientos huérfanos (sin chofer, o de uno que ya no está en la app) no entran en el total: van en `huerfanos` y se avisan aparte con
`notaHuerfanos` (`src/depositos-ui.js`). El detalle del total lista `enCustodia`, los movimientos que suman justo ese número.

**Cierre de contrato:** hay una sola lógica, `supabase/functions/_shared/cierre-contrato.js` (app y bot). Cierra
el tramo con su `saldoFinal`, pasa el alquiler adeudado a `cargosOtros` del chofer que se va (id fijo
`saldo-<tramo>`, así repetir no duplica) y deja el auto limpio. En la app se guarda con `src/cierre.js`: primero la
deuda del chofer, después el auto. La liquidación final (`src/liquidacion.js`) usa ese cierre, aplica el depósito
con ids fijos y guarda su avance en `driver.liquidacion` para poder continuarla si se corta.

**Pagos después del cierre:** de qué contrato es un pago y qué deuda baja se decide en
`supabase/functions/_shared/imputacion-cierre.js` (Registrar cobro, cobro repartido, importación, comprobante del
portal y bot). El cobro queda con tipo `cargo` e `imputadoACargo` (el saldo se calcula mirando los cobros, no se copia)
y con `fueraDeContrato: true`, que hace que nunca cuente para el contrato actual del auto. Los contratos viejos cerrados
sin deuda anotada se calculan en `src/deuda-cierre-viejo.js` y se anotan a mano desde "Revisar tramos".

**Editar un cobro:** `src/cobro-editar.js` decide qué se puede cambiar y arma los cambios; `src/forms/editar-cobro.js` es el
formulario. Guarda solo los campos cambiados (`save` con `soloCambios` y `alChocar`) y lo que va atado: las partes del
`grupoCobro`, `fechaPago` de las multas y la devolución de adelanto. El permiso (`puedeModificarCobro`) lo controla la app: la
base deja modificar cobros a cualquiera que pueda cargar.

**Concepto, medio y nota:** `src/nota-cobro.js` los separa solo para mostrarlos (Cobros y cuenta corriente); el "medio: …" que
traen algunas notas no se saca del dato. `notaContradice` avisa, en la lista y en "Para corregir" (tema `notas`), si la nota nombra un
depósito, una multa, un seguro o un alquiler y el concepto es otro. Ante la duda no avisa: no mira "Otras deudas", "Otro" ni `grupoCobro`.

**Marcar como depositados:** `src/forms/depositar-cobros.js` pone `depositado: true` en varios cobros, de a uno, con `save` y
`soloCambios`. Mismos permisos que el botón de cada cobro (administrador; supervisor hasta `cobroEdicionDias`) y respeta el mes
cerrado. `conciliado` ("✓ Banco") es otra marca: la pone solo el cruce con el resumen.

**Ficha del chofer:** al tocar un chofer se abre `fichaChoferView` (`src/forms/ficha-chofer.js`), que solo muestra: saldos y últimos
movimientos (`tarjetaSaldos` y `filaMovimiento`, de la cuenta corriente) y datos principales. "Editar" abre `driverForm`. La usan la
lista, el buscador, la ficha del auto, el GPS y la dirección `/choferes/<id>`; los avisos y las listas de datos para corregir siguen
abriendo `driverForm`. En modo consulta no hay "Editar" y `driverForm` queda bloqueado. `fichaActual().edicion` dice a cuál volver.

**Avisos del historial del chofer:** `src/historial-chofer.js` avisa si tuvo dos autos al mismo tiempo, dos períodos que se pisan en
un auto o una fecha de ingreso (`fechaIngreso`) posterior al primer auto. Sale en `fichaChoferView` y, por `revisarDatos`, en "Para
corregir", sin repetir los avisos que ya había. No cuenta el cambio de auto en el mismo día, los reemplazos temporales en curso
(`esReemplazoTemporalDe`), los financiados, los vendidos ni los tramos sin fecha de fin de un chofer que ya no tiene el auto. Un
ingreso anterior al primer auto no avisa. No guarda nada.

**Cobros duplicados:** la única regla está en `supabase/functions/_shared/cobro-duplicado.js` (Registrar cobro, comprobante del
portal, cobro repartido, importación, cruce con el banco y bot). Mismo número de operación (`comprobanteRef` o el que diga la
nota) o mismo archivo es la misma transferencia: la app pide confirmar. Mismo monto, fecha y chofer solo avisa. Se compara contra
`cobrosCargados` (cobros más depósitos y semanas adelantadas), y un cobro repartido se mira por el total de su `grupoCobro`.

**Gastos vigentes (seguro y patente):** la app crea un estimado por auto, categoría y mes (`src/recurrentes.js`,
`generadoAuto`, id fijo `auto-<auto>-<categoría>-<mes>`; los generales, `recurrente-<id>-<mes>`) con `save(..., { soloSiFalta: true })`,
que nunca pisa uno que ya existe. El recibo real (`mesCorresponde`, `mesesCubre`) lo reemplaza al leer: el estimado queda
en la base sin cambios. La regla está solo en `supabase/functions/_shared/gastos-vigentes.js` (app, portal y bot). **Toda suma
de gastos sale de ahí** (en la app, `src/gastos-vigentes.js`), nunca de `S.gastos`: `vigentes` para totales y `porCargo`
para separar lo que se le cobra al chofer, porque el recibo sigue a cargo de quien tenía el estimado (`recuperaDe`).

**Gasto fuera de lo normal:** la regla está en `supabase/functions/_shared/gasto-raro.js` (app y bot): más del doble de la mediana de
los últimos 10 gastos vigentes del mismo auto y categoría, en dólares del día de cada uno, con un mínimo de 3; seguro y patente, por
mes. Sin auto, con categoría `otro` o sin cotización no compara. En la app pregunta `src/forms/gasto-raro.js` antes de `save`; el bot
solo suma una línea a la confirmación. Nunca impide guardar ni deja nada escrito en el gasto.

**Rentabilidad por auto:** la única cuenta está en `supabase/functions/_shared/rentabilidad.js`, para la app (`rentabilidadAuto`
en `src/calc.js`) y el bot. `neto = ingresos + recuperos − gastos`, desde la compra; `enPeriodo` da la misma cuenta entre dos
fechas. No sumar cobros o gastos de un auto por otro lado. Lo dudoso no se corrige ni se inventa: va en `revisar`. Los financiados
(o que lo fueron) tienen `neto: null` e `incompleto`, porque sus cobros están en Kuotta. Los gastos sin auto van en `generales`.
Campos opcionales: `pagadaPor` en la multa (`empresa` / `chofer`), `origen: 'panol'` en el cobro de una venta del pañol, y `multaId` /
`siniestroId` en el descuento del depósito; los registros viejos se reconocen por la nota o el monto.

**Totales de Kuotta:** se cargan a mano en la ficha del financiado y van en `kuotta` del auto (`cobrado`, `falta`, `moneda`, `fecha` y
`choferId`, el comprador al que corresponden). La regla está en `supabase/functions/_shared/kuotta.js` (app y bot) y las pantallas
usan `src/kuotta-ui.js`. No son cobros: nunca sumarlos a cobros, deudas ni reportes (`falta` solo se usa en Patrimonio, ver abajo). `resultadoConKuotta` da el resultado contando lo
cobrado ahí, solo en la pestaña Plata y sin tocar `neto`; no suma las cuotas ni los anticipos cargados en LD, para no contarlos dos veces.

**Financiados en Inicio:** son tres cuentas distintas. Las cuotas de "Esta semana" son las que vencen de lunes a domingo
(`metaSemanal`). "Esperado por semana" suma el monto semanal de los contratos. "Falta cobrar de financiados" es el saldo total de los
contratos que tienen "Registrar pagos en esta app" (`registrarPagosEnApp`). En los demás, `calc` da `saldo: null`, porque los pagos
se cargan en Kuotta: Inicio dice "En Kuotta" y no US$ 0. Ninguna usa los totales de Kuotta, ni los cargados a mano ni los en vivo.

**Saldo de las financiaciones (Patrimonio):** `saldosFinanciados` (`src/saldo-financiados.js`) da lo que falta cobrar de cada
financiado, con una sola fuente por auto: `calc().saldo` si registra los pagos en LD; si no, el `saldo` de Kuotta en vivo (todas las
financiaciones de la patente); si no, `kuotta.falta`, cargado a mano. Sin ninguna es "Sin dato" y no suma; un saldo 0 sí es un dato.
Si a una financiación en vivo le falta el saldo o la moneda, no se usa ninguna de esa patente. Dólares y pesos van aparte; para el
total, los dólares van a `cotizacion()` (la de hoy) y sin cotización no suman. Cuando llega Kuotta se redibuja solo `#pt_numeros`.
La foto del mes (`settings.patrimonioHistorial`) lleva además `kuotta` (pesos que vienen de Kuotta), `vivo` y `sinDato` (cantidad de
autos); las viejas no los tienen y no se completan. No se guarda mientras se consulta Kuotta ni si hay saldos en dólares y ninguna
cotización; sin respuesta de Kuotta no pisa una del mismo mes que tenía datos en vivo.

**Patrimonio incompleto y meses no comparables:** `patrimonio().incompleto` es verdadero si hay autos sin valor ni costo, financiados
"Sin dato", o dólares sin cotización. La pantalla lo marca y lista qué falta, con el acceso para cargarlo. La foto del mes guarda
`sinValor` (siempre, aunque sea 0), `sinDolar`, `sinDato` y `faltan` (los id de los autos que no suman). `porQueNoSeCompara`
(`src/forms/patrimonio.js`) muestra la variación solo si a las dos fotos les falta lo mismo. Una foto sin `sinValor` es vieja: no se sabe si
estaba completa, no se completa y no se compara con una nueva; entre dos viejas se muestra la variación, salvo que cambie `sinDato` o
empiece a contarse `kuotta`.

**Kuotta en vivo:** `src/kuotta-vivo.js` pide a la función `kuotta-autos` lo que informa Kuotta y lo muestra arriba de lo cargado a
mano, cruzado por patente (`supabase/functions/_shared/kuotta-vivo.js`). Solo administrador y supervisor. No se guarda, no pisa el
campo `kuotta` y entra en una sola cuenta, el saldo de Patrimonio; una patente puede venir en dos monedas y nunca se mezclan. Se ve en la ficha del auto
(Contrato y Plata), en la lista de Autos y en el rendimiento de las financiaciones.

- **Qué devuelve la función:** `{ ok, autos, consultadoEn, viejo, aviso? }`. Cada auto trae `id`, `patente`, `moneda`,
  `totalFinanciado`, `cobrado`, `saldo`, `cuotasPagas`, `cuotasTotal`, `proximaCuota` (`fecha`, `monto`), `atrasado`, `diasAtraso` y
  `actualizadoEn`. Un `null` quiere decir que Kuotta no lo informó: no es cero.
- **Secreto:** `KUOTTA_LD_API_KEY`, en Supabase → Edge Functions → Secrets. Sin él responde 503 ("Falta configurar la conexión con
  Kuotta en Supabase"). Sin sesión responde 401, y a quien no es administrador ni supervisor activo, 403.
- **Caché:** 3 minutos en la memoria de la función (se pierde cuando se reinicia) y 2 minutos en la app. Después de una falla
  espera 30 segundos y 1 minuto, respectivamente. Kuotta admite 60 pedidos por minuto y se le espera hasta 10 segundos.
- **Si Kuotta falla:** devuelve la última respuesta buena con `viejo: true` y el motivo en `aviso`; si no tiene ninguna, 502.
- **Respaldo manual:** los totales cargados a mano se siguen viendo y editando igual, ande o no la conexión.
- **Publicación:** se publica sola, como las demás de la lista (ver "Funciones de Supabase"). Si falta, la app avisa que falta publicar `kuotta-autos`.

**Seguro de los financiados:** va en dos campos del auto, `seguroFinanciado` (quién lo paga, si se cobra, inicio, titular, medio de pago,
anulaciones) y `seguroCuotas` (una por `nro`); la aseguradora y la póliza son `aseguradora` y `polizaNumero`. La regla está en
`supabase/functions/_shared/seguro-financiado.js` y las pantallas en `src/forms/seguro-financiado.js` (edita solo el administrador). El
`estado` de una cuota es de la aseguradora (debitada a Laureano); `devolucion` dice si el chofer la devolvió. El chofer debe solo las
cuotas ya debitadas y a su cargo; ese pendiente se muestra aparte y nunca se suma a `calc`, `driverDebt` ni Kuotta. En la rentabilidad
cada cuota debitada es un gasto y cada devolución un recupero: la cuota reemplaza al estimado del mes, y si hay un recibo cargado vale el
recibo. Guardar siempre con `sellarCuotas`, que anota de qué comprador es cada cuota. No confundir con `seguroPaga: 'recupera'`, que sí
le suma deuda al chofer. La importación (`src/importar-seguros.js`) está explicada en `docs/FORMATO-SEGUROS.md`.

**Km recorridos:** se cargan a mano y van en `kmRecorridos` del auto (`{ id, desde, hasta, km, fuente, nota, cargadoPor, cargadoEl }`;
anular pone `anulada: true`, nunca se borra una fila). Son aparte del odómetro (`km` y `kmHistorial`): cargar una cosa no cambia la
otra. Todas las cuentas están en `supabase/functions/_shared/km-recorridos.js` (app, bot y portal) y las pantallas en
`src/forms/km-recorridos.js`. `estadoDelPlan` es la única cuenta de cuánto falta para un service: con una lectura del odómetro
posterior al service manda el odómetro (más lo que el registro sume después de esa lectura); si no, el registro; si no hay ninguna fila
desde el service, km del auto menos km del service. La fecha estimada usa el promedio de los últimos 30 días y no manda ningún aviso.

**Resultado por mes:** `resultadoPorMes` (`src/calc.js`, con `porMes()` de `rentabilidad.js`) agrupa por mes los mismos movimientos de
la rentabilidad más los gastos generales: `quedo = entro − salio − generales`. Las compras para el pañol van aparte (`panol`), porque
se cuentan como gasto del auto cuando se usan. La pantalla es `src/views/resultado-mes.js`. No es lo mismo que Cierre de mes, que
suma todos los cobros y los gastos cargados sin esas reglas.

**Tocar un total:** `totalTocable` (`src/rentabilidad-ui.js`) hace tocable un número y `src/forms/detalle-total.js` muestra lo que lo
forma. La función que calcula el número devuelve también lo que sumó (`movimientos` en `enPeriodo`, `cobros` en `cobrosDelMes`,
`alquileres` y `cuotas` en `metaSemanal`): para abrir otro total, hacer lo mismo y nunca volver a filtrar o sumar aparte.

**Los seis números del Panel:** `seisNumeros` (`src/views/panel.js`), para quien ve finanzas y tiene la sección Reportes. No suma nada:
cobrado sale de `cobrosDelMesEnDosMonedas`, atrasado de `deudaDeChoferes`, ocupación de `ocupacionFlota` (`src/calc.js`), gastos y
resultado de `resultadoPorMes`, y depósitos de `panelDepositos`. Lo del mes va al dólar de cada día; atrasado y depósitos son saldos
de hoy y van con `alDolarDeHoy`. Los demás roles ven las tarjetas de siempre.

**Comparaciones en Inicio:** `comparacionCobrado` (`src/calc.js`) compara lo cobrado en lo que va del mes con los mismos días del mes
anterior, solo en pesos. Sin cobros en alguno de los dos tramos no hay porcentaje. `notaSemanaCruzada` (`src/forms/meta-semanal.js`)
avisa cuando la semana empezó el mes anterior. En "Cobranza por auto", `estadoSemana` separa "Semana pagada" de "Debe de antes": es la
deuda de `calc` menos lo que venció esta semana y falta pagar. Es solo para mostrar, no cambia la deuda. Las otras deudas del chofer
(`otrasDeudasChofer`) van aparte, como en la tabla Flota.

**Los cinco números clave:** otra vista de Inicio para los mismos usuarios, que reemplaza a los seis si la eligen. La elección es de cada
usuario en cada dispositivo (`localStorage`, `ld-inicio-vista:<usuario>`; por defecto, los seis). Las cuentas están en `src/cinco-numeros.js`:

- Ocupación: autos en la calle sobre la flota (`ocupacionFlota`).
- Atrasados: porcentaje de choferes activos con auto que deben (`deudaDeChoferes`).
- Ganancia por auto: resultado del mes dividido los autos activos.
- Se fueron: choferes con la liquidación final cerrada este mes. Los inactivos sin esa fecha se cuentan aparte.
- Caja: plata disponible (`settings.patrimonioCaja`) más caja chica. "Sin cargar" si nunca se anotó la disponible.

**Pesos y dólares:** la regla está en `supabase/functions/_shared/dolar.js` (app y bot). Son dólares los cobros `cuota`,
`costoCompraUSD` y lo que diga `moneda: 'USD'`; el resto, pesos. Para sumar cobros usar `sumarPorMoneda`, nunca un total único. La
rentabilidad trae los pesos arriba y los dólares en `enUSD`, con `enUSD.incompleto` si falta alguna cotización (ahí `neto` y `roi`
son `null`). Cada movimiento se pasa con el dólar de su día: primero el guardado (`cotizacionDia`, o `pesos`/`cotizacion` del
cobro), después la serie de argentinadatos (último día hábil anterior, hasta `MAX_DIAS_ATRAS`); si no hay, queda sin convertir. El
dólar de hoy (dolarapi, `cotizacion()`) solo vale para cosas de hoy, y la pantalla lo aclara. La app guarda la serie en
`localStorage` (`flota-dolar-hist-<casa>`) y la pide una vez por día; el bot, en memoria y con 4 segundos de límite. `save` agrega
`cotizacionDia` a los cobros, gastos y mantenimientos nuevos, nunca a los viejos. Moneda de la compra: `costoCompraMoneda`,
`gastosPatentamientoMoneda` y `costoTransferenciaMoneda` (`ARS` / `USD`); sin ese dato son pesos "a confirmar". Lo invertido es
compra + patentamiento + `costoTransferencia` (ponerlo a nombre de LD; con `yaTransferido` no suma). `tituloTransferido` es otra
cosa: la transferencia al chofer que terminó de pagar un financiado. Los formularios usan `src/moneda-ui.js`.

**Carga guiada:** `src/carga-guiada.js` dice qué datos de plata le faltan a cada auto y `src/forms/carga-guiada-ui.js` los pide de a
uno. La vista previa es `rentabilidadAuto` sobre una copia del auto con los cambios, y solo guarda (con `save`) al confirmar.

**GNC:** si `combustible` es `gnc`, la oblea (`gncOblea`) y la prueba hidráulica (`gncHidraulica`) salen en Papeles, y "Para corregir"
lista los autos a los que les falta la fecha. Los papeles se suben con la categoría `gnc`.

**Cédulas de autorizado:** `cedulasAutorizado` del auto, una por chofer (`id`, `choferId`, `alta`, `numero`, `vence`, `foto`, `baja`). Avisa en
Vencimientos con los mismos días que los demás papeles; sin `vence` no avisa. También se ven en la ficha del chofer.

**VTV:** el turno pendiente es `vtvTurno` (`fecha`, `hora`, `lugar`, `responsable`) y lo anterior queda en `vtvHistorial`, con `resultado`
(`aprobada`, `rechazada`, `condicional`), nota y comprobante. El vencimiento (`vtv`) cambia solo si se escribe la fecha nueva: cargar un
resultado no lo calcula.

**Licencia:** `licVenc` más el archivo de la categoría `lic`. "Para corregir" lista lo que falta y al asignar un auto se avisa
(`src/forms/aviso-licencia.js`), pero no impide seguir.

**Carpeta legal:** `src/forms/carpeta-legal.js` junta título, cédula, formulario 08, prenda e informe de dominio. Los archivos son los de
`files`, por categoría; `carpetaLegal[documento].original` dice dónde está el papel original.

**Número de recibo:** lo pone la base, en `reciboNumero` del cobro (`REC-00000001`), con `sql/fase_recibos_numeracion.sql`, ya aplicada en
producción. Qué hace esa migración:

- Crea la secuencia `recibo_numero_seq`, dos índices, la función `asignar_numero_recibo()` y el trigger `payments_numero_recibo`.
  No borra nada ni cambia permisos.
- A los cobros sin número se lo puso por orden de fecha, siguiendo desde el más alto. Los que ya tenían lo conservaron, aunque
  hubiera repetidos de antes.
- Las partes de un cobro repartido (`grupoCobro`) comparten número. Una vez puesto no cambia, aunque un celular mande otro.
- Pueden quedar números salteados: es normal.
- Se puede volver a correr. La consulta del final tiene que dar `sin_numero` = 0.
- Para apagarla: `drop trigger if exists payments_numero_recibo on public.payments;`. Los números ya puestos quedan.

Si el cobro todavía no tiene número en el celular, `src/recibo.js` lo lee de la base (hasta 3 segundos). Sin conexión usa el contador de
los ajustes (`docNumeros`); si después la base le puso otro, avisa que hay que volver a generar el recibo. La migración necesita
`whatsapp-webhook` actualizado: con el bot viejo, "deshacer" toma el número como un cambio de otra persona.

**Actas con firma desde el portal:** al elegir "El chofer la firma después, desde su portal", el acta queda en `actas` del auto con
`pedidoFirma`, el contenido, las fotos y la firma de la empresa. El chofer la lee y firma en su portal: la acción `firmar_acta` de
`portal-chofer` escribe solo `firmasActas[<id del acta>]` (fecha, firma, nombre, DNI, IP y navegador). Después, "Generar y descargar el
acta" arma el PDF con las dos firmas y lo guarda en los archivos. Al equipo le llega una push cuando firma; al chofer la app no le manda
nada: hay que pasarle el link del portal a mano, y tiene que estar activo. El código está en `src/forms/acta.js`,
`supabase/functions/_shared/actas.js` y `src/portal-actas.js`.

**Aviso de tareas:** al asignar una tarea a otro, queda `aviso` (`id`, `para`, `por`, `fecha`) en el recordatorio y esa persona lo ve en
Inicio hasta marcarlo visto (`avisoVisto`). Es solo dentro de la app. Cada cierre suma a `cierres` quién, cuándo, comentario y foto. Se guarda
con la opción `soloCambios` de `save()`: relee el servidor y pone solo los campos cambiados, también desde la cola sin conexión, y no
vuelve a crear algo borrado.

**Agenda semanal:** `src/forms/agenda-semanal.js` junta entregas, devoluciones, turnos de service y VTV. No duplica datos: los lee de
donde ya están. La hora y el responsable van en el turno o, para las entregas, en `agendaSemanal` del auto. La ven todos los roles y no
muestra plata.

**Repuestos por auto:** `src/forms/repuestos-auto.js` junta, sin repetir, salidas del pañol, órdenes cerradas y services con marca o
especificación. Solo lee. Usa el costo registrado ese día, nunca el de hoy, y los costos los ven administrador y supervisor.

**Días parado:** `src/paradas.js`. El motivo se guarda en `motivosParada` del auto (`desde`, `motivo`, `nota`, `tramo`, `cargado`) y vale
hasta que vuelve a trabajar. Los motivos son `taller`, `sin_chofer`, `papeles`, `choque` y `otro`. Si nadie eligió uno, la app sugiere:
taller, siniestro abierto, papeles vencidos o sin chofer, en ese orden. El informe "Días trabajados y parados por mes" (Reportes → Autos)
se calcula al abrirlo y no guarda nada. En taller cuenta como parado aunque tenga chofer, y los días sin información van en "sin datos".

**Valor de mercado en dólares:** cada valor queda en `valorMercadoHist` con el dólar de ese día (`fecha`, `valor`, `dolar`, `dolarNombre`,
`dolarManual`); cargar otro el mismo día corrige esa entrada. Las viejas no se modifican: si se puede, se leen con el dólar de su
fecha. `perdidaAnual` (`src/valor-mercado.js`) compara la compra, al dólar de la compra, con el último valor, al dólar de su día. Con menos de un
año muestra la pérdida del período, y si falta un dato dice cuál. Está en la ficha y en Más → Flota → Valores de mercado.

## Funciones de Supabase

| Función | Para qué | Sin usuario |
|---|---|---|
| `portal-chofer` | Datos y pedidos del portal del chofer (link con token, límites por día). | sí |
| `postulacion` | Formulario público para sumarse (trampa anti-robots, 3 por hora por conexión). | sí |
| `gps-webhook` | Recibe posiciones del GPS (clave propia). | sí |
| `leer-documento` | Lee títulos, pólizas, facturas y comprobantes con IA (secreto `ANTHROPIC_API_KEY`). | no |
| `usuarios-admin` | Cambiar contraseñas y crear usuarios (solo administrador). También manda el aviso de un error de la app, que puede pedir cualquier usuario activo. | no |
| `importar-multas` | Carga de multas en lote por API (JSON), con las mismas reglas que Multas → Importar CSV (`supabase/functions/_shared/multas-csv.js`). Autenticación: header `x-api-key` con el secreto `MULTAS_API_TOKEN`, o la sesión de un usuario activo. `"simular": true` prueba sin guardar. | sí (se protege sola) |
| `facturar-arca` | Facturación electrónica con ARCA (WSAA + WSFEv1). Genera la clave y el pedido de certificado; guarda clave, certificado y ticket en `arca_config` (sin acceso desde la app). Homologación por defecto. | no |
| `kuotta-autos` | Totales de Kuotta en vivo, solo lectura, para administrador o supervisor activo (secreto `KUOTTA_LD_API_KEY`, que nunca se devuelve). Guarda la respuesta 3 minutos en memoria por el límite de 60 pedidos por minuto. | no |
| `push-diario`, `push-semanal` | Notificaciones. | tarea programada |
| `backup-semanal` | Copia diaria a Storage y, si está configurado, a Google Drive. | tarea programada |
| `whatsapp-resumen`, `whatsapp-webhook` | WhatsApp Business (opcional). | — |

**Cómo se publica cada una.** La configuración está en `supabase/config.toml`.

| Funciones | Cómo se publican |
|---|---|
| `portal-chofer`, `leer-documento`, `postulacion`, `usuarios-admin`, `facturar-arca`, `kuotta-autos`, `importar-multas`, `gps-webhook`, `push-diario`, `push-semanal`, `backup-semanal` | Solas, al llegar a `main` un cambio en `supabase/functions/` o `supabase/config.toml` (`.github/workflows/funciones.yml`). También a mano: Actions → "Funciones de Supabase" → Run workflow. Necesita el secreto `SUPABASE_ACCESS_TOKEN` en GitHub; sin él avisa y no publica. |
| `whatsapp-webhook` | A mano: Actions → "Publicar bot de WhatsApp" → Run workflow (`.github/workflows/whatsapp.yml`). |
| `whatsapp-resumen` | **Ningún workflow la publica.** Hay que hacerlo con la CLI de Supabase. |

El publicador tiene la lista escrita (`FUNCIONES`): una función que no está ahí no se publica, ni con Run workflow. Si se crea
una función nueva, sumarla a `FUNCIONES` y poner su `verify_jwt` en `supabase/config.toml`.

**Leer una tabla entera:** Supabase corta cada pedido en 1000 filas sin avisar, también con
`limit(5000)`. Usar siempre `leerTabla` (`supabase/functions/_shared/leer-tabla.js`), que lee
de a páginas y tira error si falla alguna.

**Secretos del webhook de WhatsApp** (Supabase → Edge Functions → Secrets):

- `WHATSAPP_APP_SECRET` (recomendado): se saca de Meta → la app → Configuración → Básica →
  App Secret (clave secreta de la app). Con él, `whatsapp-webhook` valida la firma
  `X-Hub-Signature-256` de cada mensaje y responde 403 sin procesar nada si falta o no
  coincide. Sin él, el bot funciona igual y deja un aviso en el log. Tiene que ser el de la
  misma app que manda los mensajes: con uno equivocado se rechazan todos.
- `WHATSAPP_VERIFY_TOKEN`: una clave larga inventada, la misma que se escribe en Meta al
  configurar el webhook (token de verificación). No hay valor por defecto: sin él esa
  verificación da 403. No afecta la llegada de mensajes.

## Seguridad

- Cabeceras en `vercel.json`: Content-Security-Policy (orígenes permitidos: Supabase,
  Google, dolarapi, argentinadatos), HSTS, nosniff, X-Frame-Options, Permissions-Policy.
  Si se agrega un servicio externo nuevo, sumarlo a `connect-src` o no va a andar.
- La clave de Supabase que va en la app es la pública (anon); la seguridad real la dan las
  políticas RLS.
- Nunca poner claves secretas en el código: van en Supabase → Edge Functions → Secrets.

## Publicar una versión

1. Trabajar en una rama, `npm test` y `npm run build`.
2. Sumar una entrada al principio de `CHANGELOG` en `src/constants.js` (la ve el usuario en
   "Novedades").
3. Pasar a `main`: Vercel publica solo. La app se actualiza sola en los celulares (service
   worker con `autoUpdate`).

Al pasar a `main` se mueven cosas distintas, cada una por su lado:

| Parte | Cómo se publica |
|---|---|
| App y portal | Vercel, con `npm test && npm run build` (`vercel.json`). Si falla, sigue la versión anterior. |
| Funciones de Supabase | GitHub Actions, solo las de la lista (ver "Funciones de Supabase"). |
| Base de datos | Nada corre solo: los archivos de `sql/` se corren a mano en Supabase → SQL Editor. |

`.github/workflows/tests.yml` corre los tests y el build en cada push y pull request, pero no publica.

## Volver a una versión anterior

**1. Lo urgente: volver al despliegue anterior en Vercel.** En el panel de Vercel, entrar al proyecto → Deployments, buscar el
último despliegue que andaba bien y promoverlo a producción (los nombres de los botones pueden cambiar). No recompila nada.
Esto cambia solo la app y el portal: no toca `main`, las funciones, la base ni los datos.

**2. Después: revertir el cambio en el código.** Si no, el problema sigue en `main` y vuelve con la próxima publicación.

```bash
git switch main
git pull
git switch -c revertir-cambio
git log --oneline          # buscar el commit que trajo el problema
git revert <commit>        # crea un commit nuevo que lo deshace
npm test
npm run build
git push -u origin revertir-cambio
```

Abrir el pull request a `main`. Al aceptarlo, Vercel publica. Si lo que se revierte es un commit de merge, va
`git revert -m 1 <commit>`. No usar `reset` ni `push --force` en `main`: borran historia. Si se volvió atrás en Vercel, revisar
en el panel que el despliegue nuevo haya quedado en producción.

**3. Las funciones.** Las de la lista se vuelven a publicar solas con el revert, si toca `supabase/functions/`. Las de
WhatsApp hay que publicarlas a mano desde el código revertido.

**4. La base no vuelve sola.** Revertir el código no deshace un SQL ya corrido ni los datos cargados desde entonces.

- La única migración de estas tandas es la de los recibos, y no hace falta sacarla: la app anterior ya usaba `reciboNumero`. Solo
  "deshacer" del bot necesita la versión nueva. Si igual hay que apagarla, el comando está en "Número de recibo".
- Los demás campos nuevos van dentro de `data`. Una versión anterior no los muestra, pero los formularios parten del registro guardado y en
  general los conservan.
- Para una migración futura, leer su archivo en `sql/` antes de revertir: si la app anterior no funciona con ese cambio, hay que
  deshacerlo a mano. No restaurar una copia de seguridad para volver de versión: pisa datos.

**5. Comprobar.** En la app, Más → La app muestra la fecha de la versión, y "Buscar actualización" la busca en el momento. Los celulares la toman
cuando se vuelve a abrir la app con internet.

## Copias de seguridad

- Manual: Más → Administración → Copia de seguridad → Descargar copia. Es un JSON con todas las colecciones, los ajustes
  compartidos y la caja chica, `copia-flota-AAAA-MM-DD.json`, y queda donde el navegador guarda las descargas. No trae los gastos y
  mantenimientos pendientes de aprobación; la automática sí. "Restaurar copia" permite **probarla** antes sin cambiar nada.
- Automática: `backup-semanal` guarda una copia por día (3:00 de Argentina, tarea `backup-diario-ldrental` de
  `sql/fase_backup_diario.sql`) y conserva las últimas 35. El nombre de la función quedó de cuando era semanal: ya no hay una copia
  semanal aparte. Está en Supabase → Storage → bucket `backups` → carpeta `backups`, como `copia-AAAA-MM-DD-<número>.json`.
- "Backup a Drive" desde la app (Más → Administración → Google): opcional, necesita `VITE_GOOGLE_CLIENT_ID` y conectar la cuenta. Sube a la
  carpeta "LD Rental — Backups" una copia **sin los ajustes ni la caja chica**. Es distinta de la que sigue.
- Google Drive: después de guardar en Storage, la misma función sube la copia (la diaria y la de
  "Hacer una copia ahora") a una carpeta de Drive. Si ya hay un archivo con ese nombre no lo sube
  de nuevo. En Drive nunca borra ni pisa nada: las 35 copias son solo para Storage. Si Drive
  falla, la copia de Storage vale igual y la respuesta trae el motivo en `drive.aviso`.

**Secretos para Google Drive** (Supabase → Edge Functions → Secrets). Si falta alguno de los tres
primeros, **la copia a Drive no se hace** (la de Storage sí) y la respuesta lo dice en `drive.motivo`. La app no muestra ese
estado: para saber si anda, mirar que aparezca el archivo del día en la carpeta.

- `GOOGLE_DRIVE_CLIENT_ID` y `GOOGLE_DRIVE_CLIENT_SECRET`: del cliente OAuth de Google Cloud, con
  la API de Google Drive habilitada.
- `GOOGLE_DRIVE_REFRESH_TOKEN`: de una cuenta que pueda escribir en la carpeta, sacado con ese
  mismo cliente. El permiso `drive.file` solo ve lo que creó la propia aplicación: para una
  carpeta creada a mano hace falta el permiso `https://www.googleapis.com/auth/drive`. Si la
  aplicación de Google está en modo "Prueba", el token vence a los 7 días (`invalid_grant`).
- `GOOGLE_DRIVE_BACKUP_FOLDER_ID` (opcional): id de la carpeta. Por defecto, la de Laureano.

**Subir a Drive las copias anteriores** (o las de un día en que Drive falló): con la sesión de un
administrador, `POST /functions/v1/backup-semanal` con `Authorization: Bearer <token de la sesión>`
y el cuerpo `{"copiarAnterioresADrive": true}`. No hace una copia nueva; sube solo las que faltan y
devuelve `copiados`, `yaEstaban`, `fallaron` y `pendientes` (no alcanzó el tiempo: volver a
pedirlo). Sin sesión responde 401 y sin ser administrador, 403.

### Cómo restaurar una copia

Si se borró un solo registro, probar primero la Papelera (Más → Administración → Papelera): guarda lo borrado 30 días, hasta 300
registros, sin sus archivos. Restaurar una copia es para problemas más grandes, y lo tiene que hacer un administrador.

1. Pedir que nadie cargue nada hasta terminar.
2. Descargar una copia de cómo está todo ahora, por si hay que volver.
3. Conseguir el archivo a restaurar. La manual ya está en la compu. La automática se baja de Supabase → Storage → `backups` →
   `backups`, o de la carpeta de Drive: la app no tiene un botón para bajarla. Todas se restauran igual.
4. En la app, con internet: Más → Administración → Copia de seguridad → "Restaurar copia" y elegir el JSON.
5. Tocar "Probar la copia sin cambiar nada". Muestra por tabla cuántos registros hay en la copia, cuántos son nuevos, cuántos
   reemplaza y cuántos están iguales, y si encontró problemas.
6. Dejar sin tildar "Restaurar también los ajustes", salvo que el problema esté en los ajustes.
7. Tocar "Restaurar", esperar a que termine y recargar la app.

**Qué pisa y qué no:**

- Un registro que está en la copia **reemplaza entero** al actual: se pierde lo que se le cambió después de esa fecha.
- Lo cargado después de la copia no se borra. Lo borrado después de la copia vuelve a aparecer.
- No respeta el mes cerrado: puede cambiar cobros y gastos de meses ya cerrados.
- La caja chica se restaura siempre que venga en la copia, aunque no se tilden los ajustes. Si falla no avisa: revisarla al final.
- Los ajustes, si se tildan, reemplazan también la papelera, los meses cerrados y los contadores de documentos.
- El número de recibo que ya está en la base no cambia.
- Guarda de a 200 registros. Si se corta, dice hasta dónde llegó, y lo anterior ya quedó guardado: se puede repetir con el mismo archivo.
- Queda anotado en el historial de cambios y en la auditoría.

**Qué no hay en ninguna copia:** las fotos y los PDF (bucket `documentos`), los usuarios y sus roles, la auditoría, el historial de
cambios, los errores, la configuración de ARCA, las suscripciones a notificaciones y los secretos de Supabase.

**Probar que las copias sirven:** en la misma pantalla, "Probar la última copia automática" la lee y la compara sin escribir nada. La
app también lo hace sola cada 30 días, más o menos, en el dispositivo de un administrador. Vencimientos avisa si la prueba falló, si no
hay copias o si la última tiene más de 36 horas.

## Tests

`tests/*.test.js` con vitest y happy-dom. Cubren la cuenta de deuda, validaciones, montos
escritos a la argentina y la combinación de cambios. Para agregar uno: crear
`tests/<tema>.test.js`; si usa colecciones, llenar `S` y llamar `tocarDatos()`.
