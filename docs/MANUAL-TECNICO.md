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
`profiles`, `audit_log`, `cajachica`, `app_errores`, `push_subscriptions`, `arca_config` (solo la función de ARCA).

**Permisos (RLS):** cualquier usuario activo lee y escribe; borrar, solo administrador o
supervisor (`can_delete()`); auditoría y errores, solo el administrador los lee.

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

**Papelera:** `settings.papelera`, con las reglas de `_shared/papelera.js`. Los ajustes se suben enteros: antes de subirlos,
la app suma lo que otro (el bot, otro celular) mandó a la papelera, para no pisarlo.

**Depósito de garantía:** qué movimientos de `depositos` lo forman y cuánto queda se define solo en
`supabase/functions/_shared/depositos.js` (lo usan la app, el portal y el bot). Es una deuda de la
empresa con el chofer; pasa a ser ingreso recién cuando se aplica a una deuda: un movimiento `aplicacion`
(negativo, con `paymentId`) más un cobro con `metodo: 'deposito'`, que no es plata nueva (no va a la caja ni al
cruce con el banco). Los dos se borran juntos (`src/deposito-aplicado.js`). Lo que se devuelve es un movimiento
`devolucion`. `src/depositos-contrato.js` reparte esos movimientos por contrato; `panelDepositos` arma con eso la pantalla
"Depósitos en custodia" (`src/views/depositos.js`) y la diferencia con el total de Reportes.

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
usan `src/kuotta-ui.js`. No son cobros: nunca sumarlos a cobros, deudas ni reportes. `resultadoConKuotta` da el resultado contando lo
cobrado ahí, solo en la pestaña Plata y sin tocar `neto`; no suma las cuotas ni los anticipos cargados en LD, para no contarlos dos veces.

**Kuotta en vivo:** `src/kuotta-vivo.js` pide a la función `kuotta-autos` lo que informa Kuotta y lo muestra arriba de lo cargado a
mano, cruzado por patente (`supabase/functions/_shared/kuotta-vivo.js`). Solo administrador y supervisor. No se guarda, no pisa el
campo `kuotta` y no entra en ninguna cuenta; una patente puede venir en dos monedas y nunca se suman.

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

Se publican solas al cambiar en `main` (`.github/workflows/funciones.yml`) si está el
secreto `SUPABASE_ACCESS_TOKEN` en GitHub. La configuración de cada una está en
`supabase/config.toml`. El publicador tiene la lista escrita (`FUNCIONES`): una función nueva no se
publica hasta sumarla ahí o publicarla a mano.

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

## Copias de seguridad

- Manual: Más → Ajustes → Descargar copia (JSON con todas las colecciones, los ajustes
  compartidos y la caja chica). "Restaurar copia" permite **probarla** antes sin cambiar
  nada.
- Automática: `backup-semanal` guarda una copia por día en Storage (bucket `backups`) y conserva
  las últimas 35.
- Google Drive: después de guardar en Storage, la misma función sube la copia (la diaria y la de
  "Hacer una copia ahora") a una carpeta de Drive. Si ya hay un archivo con ese nombre no lo sube
  de nuevo. En Drive nunca borra ni pisa nada: las 35 copias son solo para Storage. Si Drive
  falla, la copia de Storage vale igual y la respuesta trae el motivo en `drive.aviso`.

**Secretos para Google Drive** (Supabase → Edge Functions → Secrets). Si falta alguno de los tres
primeros, Drive se saltea y la respuesta lo dice en `drive.motivo`:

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

## Tests

`tests/*.test.js` con vitest y happy-dom. Cubren la cuenta de deuda, validaciones, montos
escritos a la argentina y la combinación de cambios. Para agregar uno: crear
`tests/<tema>.test.js`; si usa colecciones, llenar `S` y llamar `tocarDatos()`.
