# Add-on de capacidad en «Administrar mi plan»

FE: una tarjeta más en la sección de adicionales que contrata y da de baja la capacidad
`conversational_agent` (agente que agenda por WhatsApp), fuera del plan. Diseño aprobado:
`design/addon-capacidad-tarjeta/01-seccion-con-la-tarjeta.html` (chosen). BE: `feature-addons`
en `Bookwise-API`, rama `feat/feature-addons`, **todavía no en `develop`**.

## Specs

- **S1 (handoff BE, verbatim)** — «`GET /v1/subscription` suma un bloque aditivo `feature_addons[]`. El campo `features` NO cambia (`{ "<key>": bool }`), así que el front no se rompe.» Cada ítem: `{ feature_key, source: "included" | "addon" | "none", enabled, override, addon: { key, name, price_clp, status, purchasable, reason } | null }`.
- **S2 (handoff BE, verbatim)** — «`POST /v1/subscription/feature-addons` con `{ "addon_key": "conversational_agent" }` → 201 (200 si ya estaba, idempotente).» «`DELETE /v1/subscription/feature-addons/{addonKey}` → baja inmediata, idempotente.» Errores: `400 feature_already_included`, `409 feature_addon_not_eligible`, `404` addon inexistente.
- **S3 (handoff BE, verbatim)** — «Precio add-on: $19.990/mes. Comprable sólo en plan `basico`; `individual` NO elegible; `premium` y `pro` lo incluyen.» «El add-on de capacidad todavía NO se factura por pasarela ni suma a los totales: la UI no debe prometer cobro inmediato, sólo la contratación.»
- **S4 (diseño, verbatim del comentario)** — «quiero que tome lo que ya existe y simplemente añada una tarjeta similar a la que añade los cupos de mensajes de whatsapp». La tarjeta nueva reusa la anatomía de `.addon-card` (icono circular 2.25rem con tinte de marca 10%, nombre .92rem/600, descripción .82rem, línea de oferta, cuerpo propio, banner de pie); sólo cambia el cuerpo y el chip de estado.
- **S5 (diseño, verbatim del comentario)** — «quita los errores numericos como 400 o 409, solo indicaciones user-friendly». Ningún código HTTP ni nombre técnico en el copy visible.
- **S6 (diseño)** — Cinco estados con la misma anatomía: `sin_contratar` (CTA «Activar el agente conversacional» + confirmación en el lugar), `activo` (precio + «Dar de baja» con confirmación), `incluido` (sin CTA, «No se paga aparte»), `no_elegible` (razón + «Ver planes», sin precio) y `soporte` (override: sin precio, sin compra, sin baja). El copy de errores y los colores por estado son los del artboard 02/03.

## Tasks

| ID | Spec | Route | Commit |
| --- | --- | --- | --- |
| T1 | S1, S2 | `FeatureAddon` en `@models` + `feature_addons?` en `Subscription` + `purchaseFeatureAddon`/`removeFeatureAddon` en `SubscriptionApiService` | — |
| T2 | S3, S6 | Derivación de estado en `plans.component.ts` (5 estados, sin precio cuando no corresponde) + acciones con confirmación en el lugar y errores mapeados | — |
| T3 | S4, S5, S6 | Tercera tarjeta en `.addons__grid` de `plans.component.html` + estilos de chip/alerta, copy en `es`/`en` sin códigos | — |
| T4 | S6 | Specs del componente por estado, confirmación, 400/409/red y doble click; suite del área verde | — |

## Log

- **L1 (diseño)** — `design/addon-capacidad-tarjeta/` nace de dos comentarios de canvas: traer la pantalla real completa (sidebar, shell PAGO/PLAN, planes, resumen, adicionales) y sumar la capacidad como tercera tarjeta de la grilla existente. Los artboards 02/03 fijan chips por estado y el copy de los cuatro errores; el 01 es el elegido para implementar.
- **L2 (BE, handoff)** — la rama `feat/feature-addons` no está en `develop`: el endpoint responderá 404 hasta que se despliegue. La tarjeta se alimenta **sólo** de `feature_addons[]`; si el bloque no viene, no se pinta (no se inventan precio ni elegibilidad en el front).
