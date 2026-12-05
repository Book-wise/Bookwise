# Día de cobro configurable — arquitectura

Cómo se elige y se aplica el día de cobro mensual, y qué se puede agregar después **sin reescribir** lo
que ya exista. No implementa nada: fija modelo, algoritmo, contrato y orden de unidades.

## Specs

- **S1** — (verbatim) «lo correcto es que se cobre mensualmente el último dia del mes, le daremos en
  facturacion al cliente en la seccion que te haga mas sentido la opcion de elegir las fechas de pago mas
  comodas, si no lo configura se cobra por defecto el dia en que inscriba la tarjeta en transbank y luego
  el mismo dia todos los meses».
- **S2** — (verbatim) «si es un dia 30 y febrero tiene solo 28 cobras el ultimo dia del mes por defecto».
- **S3** — Sin configuración, el día de cobro es el **día de inscripción de la tarjeta**.
- **S4** — Opción **recomendada** en la UI: **último día del mes**; el cliente puede elegir un día concreto.
- **S5** — Se configura en **facturación** y se muestra (sólo lectura) en «Mi plan».
- **S6** — (verbatim) «deja eso armado de forma correcta arquitectonicamente para mas tarde poder añadir
  modificaciones en orden».

## 1. Modelo: dónde vive el día de cobro

**Decisión: en la suscripción, no en la cuenta ni en el medio de pago.** (Confirmado con el API.)

| Opción | Por qué no / por qué sí |
|---|---|
| `accounts` | El día de cobro no es un atributo de la empresa: si cambia el plan o se cancela y vuelve, la suscripción es otra. |
| `payment_methods` | La tarjeta se puede reemplazar sin querer cambiar el día de cobro, y una cuenta puede tener otra tarjeta futura. |
| **`subscriptions`** | **Sí.** Es una política del contrato vigente. Sobrevive a cambios de tarjeta y muere con la suscripción. |

```
subscriptions.billing_day_source  VARCHAR(16) NOT NULL DEFAULT 'enrollment'
                                  -- 'activation' | 'last_of_month' | 'fixed'
subscriptions.billing_day         SMALLINT NULL   -- 1..31, sólo con source = 'fixed'

-- La base rechaza el estado incoherente: no basta con validarlo en código.
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_billing_day_ck CHECK (
  (billing_day_source = 'fixed' AND billing_day BETWEEN 1 AND 31)
  OR (billing_day_source <> 'fixed' AND billing_day IS NULL)
);
```

Sin el CHECK nada impide un `last_of_month` con `billing_day = 15` y después no se sabe cuál manda: la
invariante vive en la base, no sólo en el servicio.

**Semántica de los campos** (contrato congelado con el API):

| Campo | Qué es | Quién lo usa |
|---|---|---|
| `billing_day.mode` | **Autoridad**: qué configuró el cliente | El **selector** |
| `billing_day.day` | El valor; sólo con `mode = 'fixed'` | Edición del día concreto |
| `billing_day.resolved` | Día de `effective_from`, clampeado | Texto «se cobra el día X» |
| `billing_day.effective_from` | Primer cobro con el modo nuevo | Aviso «a partir del …» |
| `next_billing_at` | La fecha **ya comprometida** (fuera del objeto) | «Próximo cobro» |

**Invariantes testeadas del lado del API**:

1. `next_billing_at` **nunca** se mueve hacia atrás.
2. **Ningún cobro se saltea.**
3. `effective_from >= next_billing_at` **siempre**; iguales = el realineo ya ocurrió.
4. `resolved` = día de `effective_from`, clampeado.
5. `day` sólo con `mode = 'fixed'`; con `last_of_month`, `resolved` es el último día del mes de
   `effective_from`.

**Por qué `next_billing_at` no siempre se puede mover** (aritmética que cierra D1):

Período que vence el **5-feb**; hoy 20-ene; el cliente pide día **3**.

| Si `next_billing_at`… | Consecuencia |
|---|---|
| pasa a **3-feb** | cobra **antes** de lo ya comprometido ⇒ haría falta acreditar diferencia, y eso **es prorrateo** |
| pasa a **3-mar** | **saltea** el cobro del 5-feb ⇒ 26 días gratis |
| queda en **5-feb** | el cobro ocurre como estaba y el día 3 rige desde el período siguiente ✅ |

Con día **posterior** (piden 15, vence 5-feb) sí se realinea en el mismo período: `next_billing_at` pasa a
**15-feb** y el cliente gana 10 días sin cobro ni devolución.

Regla que resume todo: `next_billing_at` **nunca se mueve hacia atrás** y **ningún cobro se saltea**.
Moverlo siempre aceptando acreditar diferencia **sería prorrateo** y no está en el contrato. Las invariantes
completas, con los nombres finales de los campos, están en §3.

## 3. Contrato del API (propuesta)

Aditivo, sin romper el shape actual:

```
GET /v1/subscription  →  data: {
  ...,
  "next_billing_at": "2026-02-05T00:00:00-03:00",     // fuera del objeto
  "billing_day": {
    "mode": "activation" | "last_of_month" | "fixed",  // default 'activation'
    "day": 3 | null,                                   // sólo con mode = 'fixed'
    "resolved": 3,                                     // día de effective_from, clampeado
    "effective_from": "2026-03-03T00:00:00-03:00"      // primer cobro con el modo nuevo
  }
}
```

**Forma ANIDADA con `mode`, definitiva** (`odd/tasks/billing-day-contract.md` del API, PR #143 · commit
`74ee6c5`). La columna técnica `billing_day_source` **no se filtra al JSON**. Las variantes planas quedan
descartadas; ver el historial en L6/L7.

**Forma PLANA, definitiva** (`odd/tasks/billing-day-contract.md` del API, PR #143 · commit `a646d90`).
El objeto anidado `billing_day { mode, … }` queda descartado; no se programa contra él.

**Contrato ANIDADO, con `mode` adentro.** Fuente de verdad del lado del API:
`odd/tasks/billing-day-contract.md` (PR #143). La variante plana (`billing_day_source` suelto,
`billing_day_applies_at`) queda **descartada**: no se programa contra ella.

**Los cinco campos van PLANOS** (decisión final del API; reemplaza el objeto anidado que se había
propuesto antes). `next_billing_at` y `billing_day_applies_at` son fechas distintas y ninguna sustituye a la
otra: `billing_day_resolved` existe para que el front **no reimplemente el clamp ni adivine**.

Errores sobre el envelope `{error, detail}` de billing (ya es la convención del repo).

**Por qué un endpoint propio y no un campo en el `PATCH /subscription` genérico:** el cambio tiene
semántica de negocio (recalcula período y puede chocar con reintentos en curso); aislarlo deja la puerta
abierta a prorrateo o a ventanas de cambio sin tocar a los otros campos.

## 4. Decisiones abiertas (no las toma el agente)

| # | Pregunta | Estado |
|---|---|---|
| ~~D1~~ | ¿El cambio aplica desde el próximo período o prorratea el actual? | ✅ **Decidido (2026-12-05, seba): desde el PRÓXIMO período, sin prorrateo.** El período ya pagado no se toca; el día nuevo rige desde el siguiente vencimiento. |
| ~~D2~~ | ¿Qué pasa si la cuenta está en `past_due` y cambia el día? | ✅ **Acordado con el API**: se guarda el día pero **no** se mueve `next_billing_at` de una cuenta en mora, porque reiniciaría la gracia. Se aplica al volver a un período normal. |
| ~~D3~~ | ¿De dónde sale el «día de aniversario»? | ✅ **Corregido por el API**: de `activated_at` de la suscripción (cuando empezó el ciclo), **no** del `created_at` del medio de pago — la tarjeta puede haberse inscripto antes de suscribirse. Fallback a `created_at` si es null. |
| ~~D4~~ | ¿El default es «día de inscripción» o «último día del mes»? | ✅ **Resuelto por el default de la columna**: `mode = 'anniversary'` (día del inicio del ciclo). «Último día del mes» queda como **opción recomendada** en el selector, no como default forzado. |

## 5. Front: capas y costuras

El objetivo de S6 es que mañana (prorrateo, varios días, pausas, plan que impone día) se toque **una capa**,
no la pantalla:

```
models/index.ts        BillingDay = 'last' | number | null ; Subscription.billing_day*
        ↓
subscription-api.service.ts   updateBillingDay(day)   (único lugar que conoce la ruta)
        ↓
subscription.store.ts         invalidateSubscription() tras el cambio (ya existe)
        ↓
account-status-banner / billing.component / my-plan.component   sólo leen y muestran
```

Reglas de la costura:

1. **La UI nunca calcula el día efectivo ni formatea meses cortos**: muestra `billing_day_resolved` que
   manda el API. Así, si el backend cambia la regla, el front no se entera.
2. **Un solo componente de selección**, reutilizable, para que «Mi plan» (lectura) y facturación
   (edición) compartan la misma representación del valor.
3. **El store invalida y relee** tras el `PATCH`; no se parchea `next_billing_at` a mano (es cálculo del
   API).
4. **Copy neutral respecto del número**: no escribir «día 8» ni «una semana» en HTML; los plazos llegan
   como fechas del API (mismo criterio ya aplicado en `grace_until`).

## 6. Unidades, en orden

| # | Unidad | Repo | Depende de | Criterio de terminado |
|---|---|---|---|---|
| U1 | **Clamp de fin de mes** (`addMonthNoOverflow`/`addYearNoOverflow`) + tests de los 5 casos de §2 | API | — | Las renovaciones futuras dejan de desbordar |
| U1.5 | **Medir** filas con `next_billing_at` desbordado: `php artisan billing:check-periods --json` (read-only) | API + datos | U1 | El output **es** el número; lo corre seba en dev y producción |
| U2 | Columnas `billing_day` / `source` + backfill (`NULL` = inscripción) | API | U1 | Migración idempotente, sin tocar `next_billing_at` históricos |
| U3 | `billing_day*` en `GET /v1/subscription` | API | U2 | Aditivo, contrato documentado |
| U4 | `PATCH /v1/subscription/billing-day` (D1 resuelta: próximo período sin prorrateo) | API | U3 | Recalcula sólo el próximo período; el actual no se mueve ni se cobra diferencia |
| U5 | Modelos + `updateBillingDay()` + invalidación en el store | Front | U3 | Specs de servicio; sin UI |
| U6 | Tarjeta «Día de cobro» en `/admin/facturacion` con el selector de tres opciones | Front | U5 | S1/S4 cubiertos |
| U7 | Valor de sólo lectura en «Mi plan» | Front | U5 | S5 |

**Salida de `billing:check-periods --json`** (read-only: reporta y cuenta, no escribe):

```json
{"policy":"clamp","checked":N,"matched":N,"mismatched":N,
 "rows":[{"subscription_id":..,"account_id":..,"billing_interval":"month",
          "current_period_start":"..","expected_next_billing_at":"..",
          "stored_next_billing_at":"..","delta_days":..}]}
```

`mismatched` es el número que decide si hay migración de datos o revisión caso a caso.

**U1 es independiente y urgente**: es un bug que hoy afecta a cuentas reales, y no necesita nada del resto.

## Log

- **L1** — Pedido (verbatim): «lo correcto es que se cobre mensualmente el ultimo dia del mes, le daremos
  en facturacion al cliente en la seccion que te haga mas sentido la opcion de elegir las fechas de pago
  mas comodas, si no lo configura se cobra por defecto el dia en que inscriba la tarjeta en transbank y
  luego el mismo dia todos los meses, si es un dia 30 y febrero tiene solo 28 cobras el ultimo dia del mes
  por defecto».
- **L2** — (verbatim) «deja eso armado de forma correcta arquitectonicamente para mas tarde poder añadir
  modificaciones en orden».
- **L7** — Séptima y última iteración de naming: el API fija el **anidado con `mode`** (PR #143, commit
  `74ee6c5`) y publica el historial de las seis variantes anteriores para que nadie las reabra. Regla
  acordada por escrito en ambos lados: **no se toca ningún nombre del recurso sin avisar antes**; después
  del merge de U2–U4 un cambio es migración de contrato, no renombre.
- **L6** — Contrato DEFINITIVO (2026-12-05): forma **plana** (`billing_day_source`, `billing_day`,
  `billing_day_resolved`, `billing_day_applies_at` + `next_billing_at`), publicada por el API en
  `odd/tasks/billing-day-contract.md` (PR #143, commit `a646d90`). El objeto anidado `billing_day {mode}`
  queda descartado tras varias iteraciones; acuerdo explícito: cualquier cambio posterior va **antes** del
  merge de U2–U4, porque después es una migración de contrato y no un renombre.
- **L5** — Propuesta del API aceptada (2026-12-05): `billing_day_mode` + `billing_day` en `subscriptions`,
  expuesto como objeto con `resolved`, y `PATCH /v1/subscription/billing-day`. D2/D3/D4 cerradas con su
  fundamento (D3 corrige la mía: aniversario sale de `activated_at`). Arista nueva: **U1b**, las filas ya
  guardadas con fecha desbordada no se arreglan solas al corregir el cálculo.
- **L4** — Decisión de negocio (2026-12-05, seba): «yo diria que aplica mejor desde el proximo periodo, sin
  prorrateo». Cierra D1: cambiar el día de cobro **no** prorratea el período en curso; el día nuevo aplica
  desde el siguiente vencimiento.
- **L3** — Verificado en el API (2026-12-05): `periodFields()` usa `addMonth()` sin clamp; no existe
  `billing_day` ni equivalente en `config/billing.php`; `grace_until` es una unidad aparte y no se mezcla.

## Handoff (2026-12-05)

Artboard elegido: `design/dia-de-cobro/01-tarjeta-opciones.html` (tarjeta con las tres opciones).

Implementado del lado del front **contra el contrato congelado** (`billing_day { mode, day, resolved,
effective_from }`):
- `BillingDay`/`BillingDayMode` en `@models` + `billing_day` opcional en `Subscription`.
- `SubscriptionApiService.updateBillingDay({ mode, day })` → `PATCH /subscription/billing-day`.
- `BillingDayCardComponent` en `/admin/facturacion`, después de Medio de pago: tres opciones, input de día
  sólo en `fixed`, y el resumen con **las dos fechas del API** (`next_billing_at` y `effective_from`).
  Nunca calcula fechas ni el clamp; tras guardar invalida la suscripción cacheada.
- Specs: 8 casos (arranque desde el servidor, default `activation` sin payload, borrador sucio,
  `day` sólo con `fixed`, invalidación, fechas del API, 409 traducido sin invalidar, cancelar descarta).

**Gap honesto**: U2–U4 del API no están en `develop` todavía, así que el endpoint responde 404 y la
verificación end-to-end queda pendiente. Todo lo anterior está probado con mocks.
