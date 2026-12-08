# Transbank Oneclick Mall (P1) — Inscripción de medio de pago

Branch `feat/transbank-integration` (worktree Bookwise-transbank). El backend ya tiene P1 en
`feat/transbank-p1` (Bookwise-API): WE consumimos ese contrato; el cobro transaccional es P2 (falla cerrada).

## Specs

- S1 (usuario): "quiero que completemos la integracion de transbank, para que ejecutemos las pruebas".
- S2 (usuario): "el cliente registra una vez la tarjeta y luego se le cobra la mensualidad, cuando ha añadido add-ons este valor se adiciona al cobro del periodo correspondiente, en la siguiente boleta".
- S3 (usuario): "Efectivamente nosotros tenemos oneclick mall, que permite el cobro modo subscripcion o periodico".
- S4 (BE, rama feat/transbank-p1): `POST /v1/payment-methods/enroll` (autenticado, owner|billing) → 201 `{ message, data: { redirect_url } }`. `redirect_url` es la URL de Webpay con `TBK_TOKEN` embebido (SDK `getRedirectUrl()`); el FE SOLO navega el browser ahí, nunca arma el POST form ni conoce el token.
- S5 (BE): el retorno de Transbank lo recibe el BE en `GET|POST /v1/billing/transbank/return` (NO es pantalla del FE); el BE confirma (ventana de 60 s) y hace 302 redirect a la pantalla de resultado del FE (`frontendResultUrl`) con query `status` y `reason`:
  - `status` ∈ `ok` | `error` | `processing`.
  - `reason` ∈ null | `payment_enrollment_cancelled` (abortado con TBK_ORDEN_COMPRA) | `payment_enrollment_missing_token` | `payment_enrollment_failed` | `payment_enrollment_rejected` | `payment_enrollment_expired` | `payment_enrollment_<inscription_status>`.
- S6 (BE): `GET /v1/payment-methods` → `{ data: [{ id, provider, is_default, status, created_at }] }`. **Sin campos card_\***: el recurso no expone últimos 4 dígitos ni tipo de tarjeta (spec "No full card data stored" / "no hay campos card_* en el contrato").
- S7 (BE): `DELETE /v1/payment-methods/{id}` → `{ message }`; método de otra cuenta → not found. Soft-delete (status `disabled`).
- S8 (BE): gate owner|billing; errores normalizados `{ error, detail }`: sin cuenta activa, sin membresía, rol insuficiente.
- S9 (BE): conflictos de inscripción — `payment_enrollment_in_progress` (409, ya hay enrollment en curso), `payment_method_already_enrolled` (409, ya hay tarjeta; cambiar = delete-then-enroll), `payment_provider_unavailable` (503), `payment_provider_error` (502). Una cuenta = una tarjeta.
- S10 (BE, P1): `charge`, `getPaymentStatus`, `refundOrReverse` fallan cerrado hasta P2–P4. El FE no implementa checkout de cobro en esta fase; al cambiar de plan no hay redirect de pago.
- S11 (docs Transbank): flujo de inscripción con timeout de 4 min (prod) / 10 min (integración); retorno GET (API 1.1+) aunque el FE no lo procesa directamente (lo hace el BE). Tarjetas de prueba: VISA 4051 8856 0044 6623 CVV 123 (aprobada), MASTER 5186 0595 5959 0568 (rechazada); auth bancaria RUT 11.111.111-1 clave 123 (amb. integración).
- S12 (usuario, validación del demo oficial Node): "no necesitamos que lo hagas identico pero sigue la documentación". El redirect del FE a la inscripción es navigation directa a `redirect_url` (el BE entrega la URL con `TBK_TOKEN` ya embebido como query param, API 1.1+ GET); el FE NUNCA arma un form POST manual ni toca el token.
- S13 (usuario, seguridad): "esa pagina no deberia tener alguna proteccion? evalua que restricciones debe tener". Nivel 1 implementado (FE): la página NO confía en la query — `status=ok` solo se muestra con tarjeta activa verificada contra `GET /v1/payment-methods` (con sesión); sin sesión o sin verificación queda "por confirmar"; URL directa sin `status` → estado neutral, nunca error inventado; `robots noindex`; `reason` solo via mapa i18n cerrado. Nivel 2 (P2 BE): nonce opaco de un solo uso TTL corto ligado a la enrollment session en el redirect del BE + endpoint autenticado para validarlo — propuesta enviada al backend.
- S14 (BE, P2 confirmado por mensaje): contract nonce elegido sobre HMAC firmado ("el HMAC da integridad pero permite replay dentro del TTL; el nonce one-use mata el replay de raíz"). (1) Nonce 48 hex aleatorio; BE guarda solo sha256 atado a PaymentInscription + account + expiración 300s; un solo uso con used_at; usado/expirado/inexistente → **410 Gone**. (2) `GET /v1/payment-methods/enrollment-result?n=` autenticado con sesión Sanctum (no auth-by-hash, ese es solo del return de Transbank); 200 `{status, reason, payment_method:{id, status, is_default}}`. (3) Redirect del callback pasa a `?status=ok|failure&n=<nonce>` — el status en query queda SOLO como hint de UX del primer render. (4) Caso `?n` válido con inscripción aún `processing` → 200 `{status: processing}` y el FE reintenta (polling corto), nunca 404. Anotado como P2 del contrato payment-method-enrollment en BE; implementación recién cuando el mantenedor descongele `feat/transbank-p1`. FE actual: "sin cambios urgentes".
- S15 (BE, spec checkout — primera mensualidad, modelado con el aporte del FE): FLUJO ÚNICO: inscribir (único redirect a Webpay) → confirmar inscripción → **carga server-side inmediata del tbk_user** en la misma sesión (sin segundo redirect, sin form de Webpay Plus). PRIMER COBRO RECHAZADO: la sub queda **pending** (NO failed de suscripción) con payment `recurring/failed` + failure_code del proveedor, tarjeta lista; período inicial NO se abre (paid_at null, activated_at null, período null); FE muestra "tarjeta activa / cobro fallido: reintentá"; **POST de retry del primer cobro idempotente por inscripción**; si el negocio no resuelve, sub sigue pending hasta política de expiración de pendientes (se define en el mismo spec). ÉXITO: payment succeeded (paid_at) + transición pending→active **en la misma transacción HTTP** (activated_at, current_period_start/end, next_billing_at calculados desde el pago, no desde el click). Renovaciones: retry separado, sin cambios. Change: openspec/changes/subscription-activation-checkout/ (off develop), viaja con el PR P2 cuando el mantenedor libere la rama.

## Tasks

- T1 [S4,S9,S10] API/estado FE: modelos (`PaymentMethodInfo`), `PaymentsApiService` (`enroll()`, `list()`, `remove()`), manejo de errores 409/502/503; specs.
- T2 [S5] Página de resultado de inscripción: ruta pública (sin guard) que lee `?status=&reason=`, estados ok/error/processing, i18n es/en; specs.
- T3 [S6,S7,S8,S9] UI en `/admin/facturacion`: bloque "Medio de pago" — sin tarjeta: CTA "Agregar tarjeta" → enroll → redirección; con tarjeta: estado/default/fecha + eliminar con confirmación; errores del gate mapeados; i18n es/en; specs.
- T4 [S1] Cierre: `ng build` verde, suite, y procedimiento de prueba end-to-end con el BE en `feat/transbank-p1` (ver sección debajo).

## Pruebas end-to-end (procedimiento)

**Preparación BE (Bookwise-API, rama `feat/transbank-p1`, el mantenedor la mantiene local):**
1. `php artisan serve` (o su runtime habitual) + `frontend_url` en `.env`. En `.env`, credenciales de integración Transbank: commerce code `597055555541` (Mall) + Api-Key Secret pública de integración; `TRANSBANK_RETURN_URL` apuntando a `/api/v1/billing/transbank/return` del host del BE y `frontendResultUrl` a `"{frontend}/payment/enrollment"`.
2. Migraciones de `payment_inscriptions` aplicadas (el schema test ya las pina).

**Preparación FE (este worktree):**
3. `npx ng serve` con `environment.apiUrl` apuntando al host del BE.

**Flujo de prueba con tarjetas de integración (S11):**
4. Logueado como owner|billing: Facturación → card "Medio de pago" → "Agregar tarjeta". Verificar: `POST /v1/payment-methods/enroll` → 201 y el browser navega al form de Webpay (integración).
5. En el form Webpay: VISA `4051 8856 0044 6623`, CVV `123`, RUT `11.111.111-1`, clave `123` → aprobado. El BE confirma y redirige a `/payment/enrollment?status=ok` → pantalla "Tarjeta registrada".
6. Rechazo: repetir con MASTER `5186 0595 5959 0568` (requiere eliminar la tarjeta inscripta primero — S9 delete-then-enroll) → `status=error&reason=payment_enrollment_rejected` → mensaje de rechazo bancario.
7. Timeout/aborto: esperar 10 min en el form o "anular compra" → `reason=payment_enrollment_cancelled` o `payment_enrollment_expired`.
8. Volver a Facturación: card muestra "Webpay OneClick · Predeterminada · Registrada el ..." (sin datos de tarjeta, S6) → "Eliminar" con confirmación → vuelve al estado vacío.
9. Conflictos: con tarjeta activa, iniciar enroll vía API → 409 `payment_method_already_enrolled` → toast warn + refresco de lista.

**Cobro recurrente (fuera de alcance P1, S10):** el scheduler del BE cobra al método default; el FE no participa. Verificación FE: tras un cobro, `GET /v1/subscription` refleja el nuevo período en "Mi plan".
- T5 [S14] Adaptación FE al contrato P2: consume `GET /v1/payment-methods/enrollment-result?n=` (auth Sanctum) como fuente de verdad única desde el redirect; estados derivados del endpoint; polling corto ante `{status: processing}` (410/nonce gastado → estado neutral con CTA); 410 nunca tratado como error app. DONE en `1128938` (getEnrollmentResult + EnrollmentResultResponse + página reescrita; specs 18/18, build verde).
- S16 (BE, corrección del contrato S15): (1) el checkout pasa a **`POST /v1/subscription/checkout`** (SINGULAR, sin id): opera sobre la suscripción viva de la cuenta activa, como `/subscription` y `/subscription/addons`; `/subscriptions/{subscription}/checkout` ya NO existe. Respuestas: 200 sub `active` + `data.payment.status = succeeded`; 402 `first_month_charge_rejected` (sub sigue `pending`, reintentable); 404 `subscription_not_found` (no hay sub viva, p. ej. cancelled → upsell de reactivación); 403 `insufficient_account_role`; 503 `payment_provider_unavailable`. (2) `GET /v1/subscription` agrega **`last_payment`** como HERMANO de `data` (`{ data: {...}, last_payment: { id, kind, status, failure_code, paid_at, amount_clp, ... } }`): `last_payment = null` → sub pending pero el cobro aún NO se intentó; `last_payment.status = 'failed'` → cobro rechazado, `failure_code` trae el motivo; tras retry exitoso → `data.status = active` y `last_payment.status = succeeded`. El FE ya no adivina por `status === 'pending'` a secas.
- T6 [S15,S16] FE checkout P2: consumir `POST /v1/subscriptions/{id}/checkout` (Sanctum); pantalla "tarjeta activa / cobro fallido: reintentá" con CTA reintentar cobro idempotente para la sub `pending` + payment `recurring/failed`; reflejar pending→active en "Mi plan". T6a (checkout client + modelo + spec) DONE en `9bc0cd6`. T6b (store.checkout + banner pending + CTA reintento + i18n + specs) DONE en `ac11a16`. Detección: `Subscription.status === 'pending'` es el único trigger.

## Enroll en dev — 503 `payment_provider_unavailable` (diagnóstico verificado 2026-11-30)

El gate del **enroll** NO es `TRANSBANK_ENABLED`: es `TransbankConfig::enrollmentAvailable()`
(`app/Services/Billing/Transbank/TransbankConfig.php:81-84`) = `isConfigured() && (isIntegration() || enabled)`.
En integración, el flag es irrelevante para inscribir; el 503 sale porque `isConfigured()` (:59-64) exige
**commerce_code + store_code + api_key_secret**.

Variables para habilitarlo (config/services.php, bloque `transbank`):

    TRANSBANK_ENVIRONMENT=integration
    TRANSBANK_COMMERCE_CODE=<commerce code Mall>
    TRANSBANK_CHILD_COMMERCE_CODE=<commerce code Tienda>   # mapea a store_code (NO es TRANSBANK_STORE_CODE)
    TRANSBANK_API_KEY_SECRET=<api key secret>
    TRANSBANK_RETURN_URL=https://dev.bookwise.cl/v1/billing/transbank/return
    TRANSBANK_FRONTEND_RESULT_URL=https://<host-front>/<pantalla-resultado>
    TRANSBANK_ENABLED=true          # solo para COBRAR, no para inscribir
    TRANSBANK_CONTRACT_CONFIRMED=false   # solo importa en producción

Después de tocar el entorno: `config:clear` / `config:cache`.

- **Vuelta del navegador**: `Route::match(['get','post'], '/billing/transbank/return')` (`routes/api.php:85`) es
  **pública, sin auth**, y resuelve por el hash del token, no por sesión. El `response_url` sale de
  `TRANSBANK_RETURN_URL` y, si está vacío, cae a `APP_URL` ⇒ si apuntan a localhost el flujo se corta
  aunque las credenciales estén bien.
- **Front**: `enrollment-result.component.ts` ya hace lo correcto — lee `?n=<nonce>` y consulta
  `GET /v1/payment-methods/enrollment-result`; el `status` del redirect es sólo hint de UX.
- **Fail-closed**: `chargingEnabled()` (:90-95) = `isConfigured() && enabled && (!isProduction() || contractConfirmed)`
  ⇒ el contrato sólo bloquea el cobro en producción; `TRANSBANK_ENABLED` bloquea el cobro en todos los entornos.

## Log

- L1 (2026-02-12): "puedes moverte a otra branch desde develop... quiero que completemos la integracion de transbank, para que ejecutemos las pruebas". Creado worktree + branch desde origin/develop.
- L2: backend responde vía orquestador: P1 existe en `feat/transbank-p1` (Bookwise-API, local, no pusheada); contrato en openspec/changes/subscription-billing/specs/payment-method-enrollment/spec.md; el mantenedor pidió mantener la rama local.
- L3: usuario autoriza lectura read-only de los specs del repo BE vía `git show` (sin tocar su worktree). Contrato pinnado en S4–S10. usuario: "oneclick mall... cobro modo subscripcion o periodico"; "revisar exhaustivamente la documentación" (hecha con fetch_content, guardada en memoria id 922).
- L4: usuario pide validar el proyecto de ejemplo oficial Node (proyecto-ejemplo-node.transbankdevelopers.cl/oneclick-mall). Hallazgo: el demo arma form POST manual con TBK_TOKEN, pero NUESTRO BE ya entrega redirect_url con TBK_TOKEN embebido (TransbankOneclickProviderTest.php:122, GET API 1.1+). Consecuencia: el FE hace navigation directa, nunca arma forms ni toca tokens. Agregado como S12.
- L5: gentle-design «pago-resultado-inscripcion» — 3 artboards del retorno de inscripción (01 notificación centrada, 02 con contexto de "qué pasa ahora" y causas de rechazo, 03 panel de marca split). El diseño NO muestra datos de tarjeta (S6).
- L6: iteración de diseño con comentarios del canvas: 03/04 con logo real del side-menu sobre chip blanco, sin caption, mobile real; artboard 05-mobile.html (franja de marca, cards apiladas, CTAs full-width). "Causas posibles" se mantiene: copy recomendado por la doc oficial de Transbank (página de resultado no autorizada).
- L7 (handoff 05-mobile): implementado en el stack real — EnrollmentResultComponent reescrito: franja de marca con logo (asset real assets/images/logo_side_transparente.png), chips de estado (kit .bw-chip), bloques de contexto (steps/Causas posibles según kind), CTA Reintentar en fallo, estilos por tokens --bw-*, animaciones sutiles con prefers-reduced-motion. i18n es/en con las keys nuevas. Spec 10/10 GREEN. No commits (pendiente decisión del usuario).
- L8 (handoff 04-split-con-contexto): desktop ≥900px pasa a layout split — panel de marca lateral (clamp 15–22.5rem) con logo + escudo debajo; ≤900px mantiene la franja de 05. Mismo contenido de contexto. Spec 10/10 GREEN. Ambas artboards (04 y 05) quedan implementadas en el mismo componente; la app elige layout por breakpoint.
- L9 (seguridad): usuario pide evaluar protecciones de la página de resultado. Evaluación completa → decisión usuario: Nivel 1 (FE) + propuesta P2 (BE). Implementado Nivel 1: reconciliación con GET /payment-methods (ok solo con tarjeta activa real), unconfirmed sin sesión/verificación, neutral para URL sin status, noindex, spec 12/12 GREEN. Pendiente: P2 nonce en BE.
- L10 (commits): primeros work-unit commits en feat/transbank-integration (5 commits, ~2.112 líneas autoría: API client, i18n, página resultado con reconciliación, card en Facturación, docs+designs). Todos los tasks T1-T4 verificados antes de commitear (build verde, suite 1146/2 flaky preexistentes, specs propios 100%). Siguiente slice (P2 nonce si procede) parte del estado actual.
- L11 (rebase): branch rebasada sobre origin/develop actualizado (d321841: login/prefs del otro agente FE, 8 commits) — sin conflictos. Re-validado post-rebase: specs del feature 63/63 GREEN + build en curso. Sin push (decisión del usuario).
- L12 (P2 aceptada): BE confirma el contrato del nonce (S14) y lo anota como P2 de payment-method-enrollment; rama feat/transbank-p1 congelada a P1 hasta decisión del mantenedor. FE se adapta cuando el BE implemente: task T5 creado (pending, bloqueado por el OK del mantenedor).
- L13 (P2 implementada por el BE, T5 cerrado): el BE implementó S14 + S15 en feat/transbank-p1 (reconciliada con develop, merge 653930d; suite 167 passed/984 assertions). Contrato real confirmado: enrollment-result devuelve 410 Gone | 200 {status:processing} | 200 {status,reason,payment_method}; callback redirige ?status=ok|failure&n=. Checkout: POST /v1/subscriptions/{id}/checkout — éxito pending→active en la misma transacción HTTP; rechazo 402 first_month_charge_rejected (sub pending + payment recurring/failed). FE T5 cerrado en 1128938. Pendiente T6 (checkout FE). Deuda BE anotada para P3: migración M5 (internal_operation_id/buy_order/authorization_*).
- L14 (S14/S15 en develop, T6 cerrado): el BE mergeó S14+S15 a develop (PR #105, merge ac1d723). Confirmaciones finales: checkout es `POST /v1/subscriptions/{subscription}/checkout` (Sanctum, idempotente por inscripción); el primer cobro se dispara automático server-side al confirmar la inscripción; en retornos concurrentes se conserva el PRIMER nonce (el duplicado puede llegar sin `n`) → el FE trata "sin nonce pero con status" como `unconfirmed`, nunca neutral. Detección de cobro fallido en el FE: `Subscription.status === 'pending'` (la respuesta del recurso no expone failure_code). FE T6a `9bc0cd6` + T6b `ac11a16`: store.checkout(), banner "cobro pendiente" con CTA reintentar en Mi plan, copy i18n es/en, specs 11/11 en my-plan + 33/33 en los 4 specs del feature, build verde.
- L15 (PR + 4 puntos): PR **#75** abierto (https://github.com/Book-wise/Bookwise/pull/75, rama `feat/transbank-p2-checkout`, 952+/115-, 17 archivos, CI verde: tests 1m18s + build 33s). La rama previa estaba 33 commits atrás de develop → rebasada sobre `origin/develop` (los commits P1 ya estaban en develop, se descartaron solos); force-push bloqueado por política → se publicó una rama NUEVA desde el HEAD rebasado (la remota vieja queda intacta). De los 4 puntos: (4) `/admin/facturacion/historial` cableado a `GET /v1/payments` en PR **#76** (rama `feat/billing-history-api`, 508+/-74, specs 13/13); el endpoint YA existía en el API y `PaymentResource` expone `failure_code`, lo que resuelve tambien el punto (2) sin pedirle nada nuevo al BE. (3) M5 queda como deuda P3 del BE. (1) e2e pendiente: `:9999` lo sirve el clon principal en `feat/clinical-images-b2` SIN P2 (enrollment-result y checkout → 404); el P2 vive en el worktree `bookwise-api-transbank-p2` (`feat/transbank-p1`, aaf3c54/facbc30). Se pidió al BE servir su worktree en un puerto libre para correr la matriz A–H.
- L16 (S16: contrato final del checkout + last_payment): el BE corrigió el contrato antes de pushear: checkout **singular** sin id y `last_payment` hermano de `data` en `GET /subscription`. FE adaptado en `8dad54d`: `checkout()` sin id y sin consumir el body (el store RELEE `GET /subscription`, verdad canónica, en éxito y en error); el store guarda `last_payment`; "Mi plan" deriva el estado de ahí (pending + last_payment null → esperando, sin CTA; last_payment failed → CTA de reintento + `failure_code` mostrado, mapeado a copy propio solo para 'rejection' y genérico para el resto); errores del checkout con copy por status (402/404/403/503). Specs: 23/23 (my-plan + subscription-api) y 19/19 (enrollment-result + payments-api), build verde.
