# Formato para importar el seguro de los autos financiados

Para quien prepara los datos (el bot de Seguros). Se importan en la app, en **Más → Flota → Importar el seguro de los autos
financiados** (solo administrador): se elige el archivo o se pega el JSON, la app muestra qué cambiaría y no guarda nada hasta confirmar.

Son dos listas: **autos** (un renglón por auto) y **cuotas** (un renglón por cuota). Pueden venir en:

- **Un JSON** con las dos: `{ "autos": [ … ], "cuotas": [ … ] }`. Cualquiera de las dos puede faltar.
- **Dos CSV**, uno de autos y uno de cuotas, con los nombres de columna de abajo en el primer renglón. Separados por coma o por punto
  y coma. Se pueden elegir los dos juntos.

## Autos

| Columna | Obligatoria | Valores |
|---|---|---|
| `patente` | sí | Con o sin espacios. El auto tiene que existir en LD y estar como financiado. |
| `quien_paga` | la primera vez | `Laureano` o `Chofer (exceptuado)`. |
| `inicio_financiacion` | la primera vez, si paga Laureano y se cobra | Fecha. Desde ahí el seguro le corresponde al chofer. |
| `cobrar_al_chofer` | no | `true` / `false` (o `sí` / `no`). Vacío la primera vez: `true`. |
| `aseguradora` | no | Texto. |
| `poliza` | no | Número de póliza. Si ya está en otro auto, no se carga y la vista previa lo avisa. |
| `titular` | no | Titular de la póliza. |
| `medio_pago` | no | Texto corto con los últimos 4 números, por ejemplo `VISA 1234`. **Nunca el número completo de la tarjeta:** el renglón se rechaza. |
| `anulaciones` | no | Fechas de anulación. En JSON, una lista; en CSV, separadas por `\|`. Se suman a las que ya están. |

## Cuotas

| Columna | Obligatoria | Valores |
|---|---|---|
| `patente` | sí | Igual que en autos. |
| `cuota_nro` | sí | Texto: `6`, o `6-prop` para una proporcional. `06` es lo mismo que `6`. |
| `mes` | sí, salvo que haya `vencimiento` | `AAAA-MM`. |
| `vencimiento` | no (conviene) | Fecha. |
| `valor` | sí | Pesos, mayor a 0. En JSON, número (`45300.5`); en CSV también vale `45.300,50`. |
| `estado` | no | `pagada`, `cobrada` o `pendiente`. Es el estado **según la aseguradora**: `pagada` y `cobrada` quieren decir que se la debitó a Laureano, **no** que el chofer pagó. Vacío: `pendiente`. |
| `cobrar` | no | `true` / `false`. Vacío: `false` si es anterior a `inicio_financiacion`, si no `true`. |
| `devolucion` | no | `pendiente` o `devuelto`: si el chofer ya se la devolvió a Laureano. Vacío: `pendiente`. |
| `devuelto_fecha` | si está `devuelto` | Fecha en que la devolvió. No puede ser futura. |
| `devuelto_medio` | no | Texto, por ejemplo `transferencia`. |
| `devuelto_monto` | no | Lo que se cobró de verdad, que puede ser distinto del valor. Vacío: el valor de la cuota. |
| `comprobante` | no | Número o referencia. Solo con `devuelto`. |
| `nota` | no | Texto. En las proporcionales, explicar la cuenta. |

**Fechas:** `AAAA-MM-DD` (la más segura) o `DD/MM/AAAA`. Nunca mes/día/año.

## Reglas

- **No duplica.** Cada cuota se reconoce por `patente` + `cuota_nro`. Importar dos veces lo mismo no cambia nada; si algún dato es
  distinto, la vista previa muestra el valor de antes y el nuevo.
- **Una celda vacía no borra** lo que ya está cargado, y nada se elimina por no venir en el archivo.
- **Una devolución no se deshace importando.** Si en LD la cuota figura devuelta y el archivo dice `pendiente`, queda devuelta.
- **Otra póliza, otros números.** Si la numeración vuelve a empezar, usar un número distinto, por ejemplo `2027-1`. La misma cuota con
  otro mes se rechaza, para no pisar la anterior.
- **Cuotas anteriores al inicio** (por `vencimiento` o, si falta, por `mes`): no se le cobran al chofer aunque digan `cobrar: true`.
- **Proporcionales.** `6` lleva el débito entero, con `cobrar: false`, y `6-prop` solo la parte del chofer, con `cobrar: true`; esa sí
  se cobra aunque venza antes del inicio. Con las dos cargadas, el gasto del auto es el de la `6`: el débito fue uno solo.
- **Lo que debe el chofer** son las cuotas que se le cobran, ya debitadas (`pagada` o `cobrada`) y no devueltas. Con un exceptuado
  no hay deuda.
- Las cuotas de un auto que no tiene cargado quién paga se rechazan: mandar también su renglón en `autos`.
- Un renglón con error no se carga; los demás, sí. Las columnas con otro nombre se ignoran y la vista previa las nombra.

## Ejemplo (datos inventados)

```json
{
  "autos": [
    { "patente": "AA111AA", "aseguradora": "Aseguradora Ejemplo", "poliza": "100200", "titular": "Laureano", "medio_pago": "VISA 1234",
      "quien_paga": "Laureano", "cobrar_al_chofer": true, "inicio_financiacion": "2026-06-10", "anulaciones": [] },
    { "patente": "BB222BB", "quien_paga": "Chofer (exceptuado)" }
  ],
  "cuotas": [
    { "patente": "AA111AA", "cuota_nro": "6", "mes": "2026-06", "vencimiento": "2026-06-05", "valor": 60000, "estado": "pagada", "cobrar": false },
    { "patente": "AA111AA", "cuota_nro": "6-prop", "mes": "2026-06", "vencimiento": "2026-06-05", "valor": 40000, "estado": "pagada",
      "cobrar": true, "nota": "20 de 30 días" },
    { "patente": "AA111AA", "cuota_nro": "7", "mes": "2026-07", "vencimiento": "2026-07-05", "valor": 62000, "estado": "cobrada", "cobrar": true,
      "devolucion": "devuelto", "devuelto_fecha": "2026-07-08", "devuelto_medio": "transferencia", "devuelto_monto": 62000, "comprobante": "A-1" }
  ]
}
```

Lo mismo en CSV:

```csv
patente,quien_paga,inicio_financiacion,medio_pago
AA111AA,Laureano,2026-06-10,VISA 1234
```

```csv
patente,cuota_nro,mes,vencimiento,valor,estado,cobrar,devolucion,devuelto_fecha,devuelto_medio,devuelto_monto,comprobante,nota
AA111AA,6-prop,2026-06,2026-06-05,40000,pagada,true,pendiente,,,,,20 de 30 días
```
