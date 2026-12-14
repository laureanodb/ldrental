# API para cargar multas

Sirve para que otro sistema (o un script) cargue multas en LD Rental sin pasar por la pantalla. Aplica las mismas reglas que **Multas → Importar CSV**:
- No duplica: si el número de acta ya existe, actualiza esa multa.
- Saltea las patentes que no están en la flota.
- Valida montos y fechas.
- Las multas quedan sin chofer y sin descontar, salvo que se indique.

## Dirección

```
POST https://hnwibidwnqzmxixaivkw.supabase.co/functions/v1/importar-multas
```

## Autenticación

Una de estas dos:

- **Clave de API:** header `x-api-key` con el valor del secreto `MULTAS_API_TOKEN`. Se crea en Supabase → Edge Functions → Secrets, con al menos 20 caracteres al azar.
- **Sesión de un usuario activo de la app:** header `Authorization: Bearer <token de sesión>`.

## Cuerpo

```json
{
  "multas": [
    {
      "patente": "AA199WE",
      "numero_acta": "Q12345678",
      "fecha": "2026-11-02",
      "hora": "14:35",
      "tipo_infraccion": "Exceso de velocidad",
      "jurisdiccion": "CABA",
      "lugar": "Av. Lugones y Pampa",
      "descripcion": "Radar 98 km/h",
      "monto": 120000,
      "fecha_limite_pago": "2026-12-02",
      "estado": "Pendiente de pago",
      "puntos": 3,
      "notas": ""
    }
  ],
  "simular": false
}
```

- **Obligatorios:** `patente` y `numero_acta`. Para multas nuevas también `fecha` (AAAA-MM-DD) y `monto` (mayor a 0, con punto decimal y sin separador de miles).
- **Opcionales:** todos los demás. `estado` vacío queda como Pendiente de pago. Si `tipo_infraccion` no se reconoce, queda como Otra infracción y el texto va a las notas.
- **Extras:**
  - `chofer`: nombre, DNI o teléfono.
  - `descontar`: `no`, `deuda` o `deposito`. Para `deuda` o `deposito` hace falta el chofer.
  - `fecha_pago`.
- **Prueba sin guardar:** con `"simular": true` devuelve lo que haría, sin guardar nada.
- **Límite:** hasta 2000 multas por envío.

## Respuesta

```json
{
  "ok": true,
  "creadas": 12,
  "actualizadas": 3,
  "errores": [{ "fila": 4, "patente": "ZZ999ZZ", "acta": "Q777", "motivo": "la patente ZZ999ZZ no está en la flota" }],
  "avisos": [{ "fila": 6, "texto": "tipo \"Mal giro\" no reconocido: queda como Otra infracción (el texto va a notas)" }],
  "descontadas": 0
}
```

Cada importación queda registrada en la auditoría de la app.
