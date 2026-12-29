# Correos del estado degradado — entrega para la sesión EMAILS

Dos plantillas Blade que acompañan el límite semanal de reservas y la invitación
al plan Básico. Están escritas con la convención **sistema A** del repo
(`@include('email._open')` + `@include('email._close')`), que es la de
`email/quota-exhausted.blade.php` y `email/quota-subscription-inactive.blade.php`.

## Dónde van

| Archivo acá | Destino en Bookwise-API |
|---|---|
`degraded-booking-limit.blade.php` | `resources/views/email/degraded-booking-limit.blade.php` |
`degraded-plan-nudge.blade.php` | `resources/views/email/degraded-plan-nudge.blade.php` |

Mailables a crear en `app/Mail/`: `DegradedBookingLimitNotice` y
`DegradedPlanNudge`. Asunto y remitente van en `envelope()`, como en
`QuotaExhaustedNotice`; el envío, con `Mail::mailer('mailgun')->to(...)->send(...)`
desde un Job en la cola `notifications`.

## Qué dispara cada uno

| Correo | Modo | Disparador | Tope |
|---|---|---|---|
`degraded-booking-limit` | `inicio` | transición a `degraded` (prueba vencida sin tarjeta) | 1 por cuenta |
`degraded-booking-limit` | `cerca` | reserva 8 de 10 creada en la semana | 1 por semana |
`degraded-booking-limit` | `tope` | intento de reserva 11 (403 `tenant_booking_weekly_limit_reached`) | 1 por semana |
`degraded-plan-nudge` | `1` | día 2 del degradado | 1 por cuenta |
`degraded-plan-nudge` | `2` | día 4 | 1 por cuenta |
`degraded-plan-nudge` | `3` | día 6 | 1 por cuenta, último de la serie |

Reglas duras del emisor:

1. **Un correo cada 2 días como máximo**, entre todos los de la serie.
2. **Se detiene** si el estado deja de ser `degraded` (activó, se suspendió) o si
   se agotó el paso 3. No hay paso 4.
3. **Dedupe por (cuenta, tipo, período)**, con el mismo patrón de claim atómico
   que ya usa `QuotaExhaustedNoticeSender` (`insertOrIgnore` sobre una tabla de
   avisos). No inventar un mecanismo nuevo.
4. Los dos `degraded-booking-limit` son **aviso de cuenta**; `degraded-plan-nudge`
   es **invitación comercial** y por eso lleva `$stopUrl` visible en cada envío
   (Ley 19.496, art. 28). Sin ese enlace no se puede enviar.

## Asuntos propuestos

- `inicio` → `Tu prueba terminó y la cuenta sigue — Bookwise`
- `cerca` → `Te quedan {{n}} reservas esta semana — Bookwise`
- `tope` → `Llegaste al límite de esta semana — Bookwise`
- `nudge` 1 → `Deja de contar reservas: Básico por $31.990 al mes — Bookwise`
- `nudge` 2 → `Lo que dejaron de recibir tus pacientes — Bookwise`
- `nudge` 3 → `Último recordatorio sobre tu plan — Bookwise`

## Variables y su origen

| Variable | Origen |
|---|---|
`$recipientName` | owner o billing del tenant (mismo criterio que `recipientForAccount()`) |
`$businessName` | nombre del negocio |
`$used`, `$limit`, `$weekResetsAt` | contador semanal de reservas + tope 10 + próximo lunes de `America/Santiago` |
`$planName`, `$planPriceClp` | `GET /api/v1/plans`, slug `basico`, `price_clp` |
`$ctaUrl` | `/admin/facturacion/activar` |
`$planesUrl` | `/admin/planes/administrar` |
`$stopUrl` | baja de los recordatorios de plan |

Nada de esto se escribe a mano en la vista: los montos vienen del catálogo y las
fechas, del servidor.

## Un detalle de registro que hay que decidir

Las plantillas están en **tuteo** («puedes», «inscribes»), porque es el registro
que quedó fijado para todo el flujo de prueba y cobro. Los correos actuales del
repo están en **voseo** (`quota-exhausted.blade.php`: «agregá», «Podés»). Si
estas dos vistas entran así, el mismo producto le habla de dos maneras a la misma
persona. Hay que elegir: migrar los existentes o dejar estas en voseo. No es una
decisión del diseño, es de producto.

## Lo que le pido a la sesión EMAILS

1. Integrar las dos plantillas y crear sus Mailables, con los asuntos de arriba.
2. Implementar el contador semanal y el 403 `tenant_booking_weekly_limit_reached`
   con `{limit, current, week_resets_at}` — sin ese dato el correo `tope` no
   puede decir cuándo se renueva.
3. Verificar que **no rompe** lo que ya anda: `QuotaExhaustedNoticeSender`, el
   dedupe de `ConfirmationQuotaNotice`, `SendBookingEmail` (y su
   `MessagingQuotaGate`), recordatorios y el alta de reservas. Con qué test cubre
   cada uno.
4. Confirmar los nombres finales de clases, vistas y eventos, para que el front y
   el diseño queden alineados.
