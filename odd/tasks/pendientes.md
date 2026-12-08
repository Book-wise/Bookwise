# Pendientes consolidados (2026-10-27)

Vista única y ordenada de todo lo abierto en el repo, con su fuente y su bloqueo. Si algo no
está acá, no está pendiente. Cada ítem apunta al doc donde vive el detalle.

## Estado base al cerrar la sesión

- Rama `feat/contract-catchup` **sincronizada con `origin`** en `e84fcc8`, árbol limpio.
- `ng build` verde · `ng test` **755 pass / 6 fail** (los 6 preexistentes y atribuidos:
  calendar-navigation 1, historial-reserva 3, booking-form-dialog 2).
- Reviews nativos: 4 porciones **aprobadas y quemadas** (`review-77c0ef1d` fiscal,
  `review-ae52cee6` mantenedores, `review-ba667a5f` segunda tanda, `review-9f1c39c6` P0 + docs).
  Disposición explícita del usuario: el candidato de **rama completa** (114 archivos) queda sin
  revisar; en este repo **se revisa por porción**.

## 1. Listo para arrancar ya (sin dependencias externas)

| # | Ítem | Fuente | Qué falta |
|---|---|---|---|
| 1.1 | **Clientes** ("Base de Pacientes"): listado server-side, detalle, alta/edición, desactivar (409+force), filtros avanzados, i18n | `clientes-base-de-pacientes.md` | ✅ implementado (contrato cerrado y mergeado en BE `79ed586`) |
| 1.2 | **#12 Límites de creación** (bloqueo **proactivo** al tope del plan) | `creation-limits.md` T1–T5 | implementar (diseño cerrado). Ojo: el botón "Nuevo profesional" **ya existe** (lo agregó `8021fb9`), así que #12 lo cubre también |
| 1.3 | **Clamp de página** en las dos listas: si el total baja, la página actual queda vacía | hallazgos `R3-PAGE-CLAMP` y `R3-PAGE-NO-UPPER-BOUND` | ✅ cerrado (clamp vía `effect` en ambas listas) |
| 1.4 | **Timeout/cancelación** del agregador `collect-paginated.ts` | hallazgo `R3-COLLECT-TIMEOUT` | ✅ cerrado (`timeout` por página) |
| 1.5 | **#18 Borrador + barra flotante** "Tienes cambios en tu plan" (Cancelar / Confirmar, sin prorrateo) | `billing-plans-addons.md` §3 | ✅ implementado (solo add-ons diferidos; el plan sigue como estaba) |
| 1.6 | **#20 Reacción post pre-check** | `billing-plans-addons.md` §3 | ✅ **cerrado (2026-11-29, verificado)**: `my-plan.component.html` ya tiene la caja azul `next-billing` con `total_price_clp` + `next_billing_at` + aviso de cobro (comentada como #19 en el código). Único delta vs la imagen: la copy no dice explícitamente que se cobra **el total** (no prorrateo) |

## 2. Bloqueadas por el backend

| # | Ítem | Estado |
|---|---|---|
| 2.1 | **Contrato de clientes** (10 puntos: forma del listado + totales, `birth_date`, query params de filtros, semántica de desactivar) | ✅ **Sin bloqueo activo** — contradicción resuelta el 2026-11-30: 1.1 ya lo daba por mergeado en BE `79ed586` y el front lo implementó completo (listado server-side con `meta.total/from/to/last_page`, filtros, `409 deactivation_conflict` + force, RUT + `birth_date`). Confirmado contra el código del API y **ratificado por el agente del API** el 2026-11-30 (ver «Saneamiento»). Doc: `openspec/changes/2026-10-27-clients-management/proposal.md` |
| 2.2 | **Envelope `{data, links, meta}`** en `providers`/`locations` | Elevado al mantenedor del backend (no lo mergea por pedido de otro agente). El cliente ya lo consume sin cambios |
| 2.3 | ~~**#16 Impuestos** (neto + IVA)~~ | ✅ **IMPLEMENTADO (2026-11-30)**: el front consume el desglose aditivo del BE. «Mi plan» = totalizador (bruto plan+add-ons, «CLP + IVA») + recibo «Detalle del plan» con filas **en neto** (plan y **un add-on por fila**) e **IVA real**; el popover de desglose pasó a ser el «?» junto al plan actual en «Administrar mi plan», con «Total a pagar» y «Ver más detalles» → `/admin/planes`. Follow-ups: (a) los bullets de límites del recibo de la referencia (`1 Local`, `1 Profesional`) no se implementaron; (b) el breakpoint de 900px no tiene verificación visual en navegador |
| 2.4 | **#23 Serie histórica de consumo mensual** | Pedido escrito: `openspec/changes/2026-10-21-confirmation-usage-series/proposal.md`. **Sigue mock y NO es cableable hoy** (verificado 2026-11-30 en el API): `GET /v1/subscription/usage` (`UsageController::show`) sólo devuelve el período actual y no existe ningún endpoint de serie. **Pero el dato ya se escribe**: `confirmation_usage_ledger` guarda una fila por envío con `period_start` (idempotente, write-only: no se lee para calcular cupo). ⇒ el endpoint de serie es una consulta agregada barata del lado del API, no un cambio de modelo. **Lado del front YA CABLEADO (2026-11-30)**: `SubscriptionApiService.getUsageHistory()` → `GET /subscription/usage/history?months=6`, `SubscriptionStore.usageHistory`, y el gráfico pinta dos líneas reales (email y WhatsApp consumidas) con un caption de límites; si el endpoint no está (404) o viene vacío, muestra estado vacío explícito (`billing.consumption_unavailable`) y **ningún gráfico**. Se eliminaron las series inventadas (sucursales/profesionales) y `VIOLET_COLOR` quedó muerto. Pendiente único: el endpoint del API (pedido enviado al agente de backend). **Contrato CORREGIDO por el API (2026-11-30)** y front ya adaptado: `{data: {account_id, months: <n>, series: [{month, email, whatsapp}]}}` (números planos, NO `{consumed, limit}` anidado); buckets = **mes calendario de `created_at` en America/Santiago**, NUNCA `period_start` (en plan anual todas las filas comparten `period_start` y colapsaría 12 meses en uno); la serie mide **envíos cobrados** (el ledger no registra los bloqueados por cupo); los límites del caption salen de `GET /subscription/usage`, no de la serie. Requiere índice aditivo `(account_id, channel, created_at)` y **aprobación de seba como unidad propia** del lado del API |
| 2.5 | ~~**#21 Datos de facturación**~~ | ✅ **Reconciliado (2026-11-30)**: el backend resolvió los campos **sobre `accounts`** (no existe tabla `billing_profiles`) en BE `develop @ 8a76c94` y el frontend entregó `billing-data` (T1–T7, verificado). `billing-plans-addons.md` corregido |
| 2.6 | **T6 RBAC**: exponer `business_roles[]` en `/auth/me` para fidelidad total del rol | `rbac-frontend.md` T6 |
| 2.7 | **Atomicidad del guardado de edición** de profesional (datos + roles son dos PATCH) | `providers-locations-maintainers.md`; hoy se avisa la escritura parcial |
| 2.8 | **Reasignación masiva de profesionales** (no existe endpoint) | `providers-locations-maintainers.md` |
| 2.9 | **Servicios, packs y variaciones por atributo** (CRUD + `attribute_name`/términos + imagen + badge de descuento) | `openspec/changes/2026-11-03-services-packs-variations/proposal.md` · diseño en `odd/tasks/services-packs-variations.md` | Pedido FE→BE **escrito**. Bloquea la pantalla completa: el backend sólo expone `GET /services` y `GET /packs`. Nota: el **alta rápida de servicio** del formulario de reserva llama a `POST /services` (ruta inexistente ⇒ 405) y **se mantiene**, no se borra |
| 2.10 | **Sesiones de pack en la agenda** (`client_pack_id` en `POST /bookings` + `sessions[]` en el GET de packs del cliente) | `odd/tasks/pack-sessions-agenda.md` | ✅ **T1–T4 entregados (2026-11-29)**: modelos aditivos, «Sesión N de M · consumidas · quedan» en el form, copy de los 6 errores de pack, y el alta consume el pack del paciente vía opción explícita en el select de Variación (preseleccionada, con chip «Ya pagado · no se cobra»); elegir una variación del catálogo sigue vendiendo un pack. Mecánica confirmada por el API (2026-11-30): `POST /v1/bookings` con `client_pack_id` **consume** una sesión de un `ClientPack` existente (exclusivo con `service_id`/`service_pack_id`: más de uno ⇒ 422); el pack **se crea** con `POST /v1/client-packs` `{client_id, service_pack_id, wc_order_id?}` ⇒ 201 + sesiones pending; el cobro de esa venta se registra con `POST /v1/sales` + `client_pack_id`. `service_pack_id` en bookings es el camino de catálogo, **deprecado** a favor de `client_pack_id`. Falta en el front: caller de `POST /client-packs` (y de `/v1/sales` si se registra el cobro) |

## 3. Requiere decisión del usuario (no es código)

- **Día de cobro configurable** (decisión de seba, 2026-12-05): cobro mensual en el día elegido, con
  «último día del mes» como recomendado, día de inscripción de la tarjeta por defecto, y clamp al último
  día en meses cortos. Spec: `odd/tasks/dia-de-cobro.md`. **Hallazgo**: `periodFields()` usa `addMonth()`
  sin clamp (31 de enero → 3 de marzo). Cálculo y persistencia son del API; el front configura y muestra.
- **Período de gracia: 8 días** (decisión de seba, 2026-12-05: «dejar como está» — `pause_after_days`
  sigue en 8, con reintentos a los días 1/3/7 desde `next_billing_at`). Pedido al API exponer `grace_until` en
  `GET /v1/subscription` para que el banner de estado de cuenta nombre el plazo real. El front ya
  soporta el campo de forma opcional y **no calcula fechas por su cuenta**.
- **Catálogo de planes consultable para soporte/admin** (pedido de seba): el catálogo público
  (`GET /v1/plans`) no sirve para soporte; falta un endpoint con todas las filas (incluidas
  inactivas), cupos, límites y precios por intervalo. Pedido al API; sin cableado en el front todavía.

- **Tarjeta unificada de «Uso del plan» (DIFERIDO, 2026-11-30)**: el artboard
  `design/facturacion-periodos/01-periodo-cabecera.html` muestra **una sola tarjeta** compacta con los
  cuatro cupos (negocios, usuarios, profesionales, sucursales). Lo implementado hasta ahora **no** la
  reemplaza: sigue la grilla de 6 tarjetas (`usage-grid`) y sólo se le agregó la etiqueta
  «Usuarios de gestión» y la línea de alcance por cupo (cuenta vs por sucursal). Seba pidió dejar el
  reemplazo por la tarjeta unificada **para después** de cerrar la mejora de usuarios. Cuando se
  retome: es sólo template + SCSS sobre `billing.component.html`, la data (`usageMetrics()`) ya sirve.
- **Rebalanceo de la grilla de planes (pedido enviado al API, 2026-11-30)**: la grilla estaba
  invertida (Premium 3 profesionales vs 12 usuarios; Pro 5 vs 25). Objetivo acordado con seba:
  individual 1/1/1/1, basico 2/2/3/3, premium 5/3/6/6, pro 10/5/12/12 (negocios/sucursales/
  profesionales/usuarios), regla `usuarios = max(profesionales, negocios + 1)` con Individual en 1
  porque el dueño solo acumula `admin_general` + `staff` (mismo `user_id` ⇒ 1 cupo de cada eje).
  Precios sin cambios. **Pendiente del API**: verificar primero qué cuentas quedarían sobre el tope,
  después seeder + migración como unidad propia. Del front no hace falta nada

- ~~**`billing-history` es MOCK**~~ ✅ **Corregido (2026-11-30)**: NO es mock. `billing-history.component.ts:39` consume `GET /v1/payments` (cargos reales de la cuenta, roles owner|billing) vía `BillingPaymentsApiService`. Lo que **no existe** es `GET /v1/invoices` (confirmado por el API: 0 ocurrencias en `app/` y `routes/`): si el producto quiere **facturas/boletas con folio**, es un pedido nuevo, no un cableado pendiente. Disponibles y sin usar todavía: `GET /v1/billing-events` (auditoría) y `GET /v1/clients/{id}/payments`.\n- **Defecto de copy en el historial**: la primera columna muestra `payment.id` bajo el header `billing.invoice` = «Factura»/«Invoice» (`es.ts:634`, `en.ts:635`). Se arregla sólo con i18n (p. ej. «Cargo»/«Cobro»), sin backend.
- **Medio de pago**: ✅ **real y cableado** — `billing.component.html:67` renderiza `<bw-payment-method-card>`, que muestra el estado de la tarjeta y dispara `POST /payment-methods/enroll` (Transbank OneClick) vía `PaymentsApiService`. **NO es mock ni código muerto**: el comentario «no mantenemos info de pago todavía» que decía lo contrario era basura y ya se corrigió. Origen de una falsa alarma el 2026-11-30: un `grep` truncado con `head -10` ocultó el uso en el template y se concluyó «muerto».
- **"Preguntas frecuentes"** del sidebar de facturación: la sección no existe; se excluyó a propósito.
- **Aviso de RUT duplicado**: el backend no tiene unique; el front no puede saber si otro RUT existe.
- **Importar pacientes** y **Crear una audiencia con este listado**: declarados fuera de alcance.
- **Costo de arranque del store**: ahora hidrata todas las páginas (tope 40). Si molesta,
  el paso siguiente es paginar server-side por pantalla en vez de hidratar todo.

## 4. Deuda menor de documentación — ✅ SALDADA (2026-11-30)

- `frontend-contract-catchup.md` L4 ya no afirma "pendiente verificación de suite completa": remite a
  L5, donde la verificación está registrada.
- `rbac-frontend.md`: T1–T5 marcadas ✅ con evidencia en código (`hasAbility` + `ABILITIES`,
  `bw-if-ability.directive.ts`, `ability.guard.ts` + rutas, gateo del menú en `admin-layout`,
  T5 cerrado por `fase-b-rbac-cierre.md`). Único abierto: **T6** (backend). Caveat anotado: quedan 37
  ocurrencias de `isAdminGeneral`/`is_admin_general` de routing/labels, a auditar si se busca
  fidelidad total.
- `billing-plans-addons.md` §3: #21 marcado ✅ cerrado y `/datos` deja de figurar como bloqueado.

## Orden sugerido

1. **1.3 + 1.4** ✅ cerrados (clamp de página + timeout del agregador).
2. **1.1** clientes sin contrato (avanza la pantalla grande mientras el backend responde 2.1).
3. **1.2** #12, que ya tiene diseño cerrado.
4. Al volver el contrato: **2.1** → T2/T3 de clientes (filtros + contadores).

## Actualización 2026-10-28

- **1.3 + 1.4 cerrados** en `feat/contract-catchup` (work-unit commit). `ng build` verde.
- `ng test` actual: **798 pass / 7 fail**, todos flaky preexistentes (calendar-navigation,
  booking-detail-dialog, booking-form-dialog ×2, historial-reserva ×3); ninguno en clientes,
  locations ni calendario.
- **Clientes COMPLETO**: listado **server-side** (`meta.total/from/to/last_page` + sort allowlist),
  detalle, alta/edición (RUT + `birth_date`), desactivar (409 `deactivation_conflict` + force),
  filtros avanzados, i18n. **`ClientsStore`** centraliza lista + mutaciones (parchea cache, sin
  re-fetch). Falta: merge a `develop` + deploy + verificar contra dev.
- **Calendario** (admin + profesional): grilla **00:00–24:00** (scroll a 08:00) para clínicas 24h;
  card **full-bleed** (sin padding/margen/esquinas); botón de duración de slots + guía de estados
  inline en desktop y en su propia línea en mobile S/M.
- **Locations**: la tabla muestra **apertura/cierre** (`opening_time`/`closing_time`).
- **Provider dialog**: roles `staff`/`staff_readonly` marcados **"Profesional"** + aviso si el set
  queda sin rol de atención (caso Ana en Providencia: tenía `recepcionista` → no aparecía).
- **Fix**: `getClients` desenvuelve el envelope (`{data}`) — rompía `ReferenceStore.clients` y el
  `clientOptions` del booking-form ("map is not a function").
- **Pendiente backend (sin mergear)**: `feat/location-hours` y `feat/business-days` (días laborables
  + feriados). Contratos capturados en `odd/tasks/location-hours.md` y `odd/tasks/business-days.md`.

## Próxima sesión (cierre 2026-10-28)

**Entregado y pusheado**: `feat/contract-catchup` mergeada a `develop` (fast-forward) y pusheada.
`origin/develop` (frontend) = **`cfd984d`**. Backend `origin/develop` = **`131c26c`**.

**Decisiones de seba (esta sesión)**:
1. **Grilla del calendario = 00:00–24:00** (día completo para clínicas 24h; scroll inicial 08:00). El
   horario por sucursal sólo acota los slots, NO redimensiona la grilla. (El backend dijo "fija
   08:00–22:00", pero seba eligió 00:00–24:00; ya está implementado así.)
2. **Sacar el filtro de rol del selector de la agenda**: mostrar todos los profesionales activos (un
   `Provider` ya es profesional). Así aparece Ana (Providencia, `recepcionista`) sin cambiar su rol.
   El guard de roles del backend se revirtió. **Pendiente**: quitar `hasAttentionRole` de
   `providerOptions` en admin+provider calendar y actualizar los specs.

**Nuevo del backend (`131c26c`), a implementar**:
- **Horarios por sucursal**: `opening_time`/`closing_time` (null = sin configurar) + `effective_*`
  default 08:00–22:00. El diálogo de sucursal ya tiene los campos; usar `effective_*` para mostrar.
- **Días laborables + feriados**: `working_days` (ISO 1–7, default lun–sáb) + `works_on_holidays`
  (default false). `GET /available_slots` agrega `meta.is_working_day` (false ⇒ "cerrado"). Reservar
  en día no laborable ⇒ 422 `non_working_day`. Tasks T1–T5 en `odd/tasks/business-days.md`.
- **Badges de cobro en la agenda**: `GET /bookings` trae `payment_status` (`paid`/`partial`/`unpaid`)
  + `payment`; un turno sin venta = `unpaid`. Dev ya tiene datos (paid 209 / partial 205 / unpaid 276).
  Pendiente: badges en los eventos.

**Deploy**: falta `tenants:migrate` + migración `holidays` en el backend (hasta eso, horarios/feriados
no responden en dev). Deploy del frontend desde `develop` (`cfd984d`) pendiente.

**Otros**: review nativo por porción (no corrido); ramas no mergeadas (`feat/business-management`,
`feature/ci-cd-deployment`, `master`) a decisión de seba; filtro de rango "Cumpleaños" (backend no lo
implementó).

## Actualización 2026-10-29 (feature de feriados completa)

**Contrato nuevo mergeado en backend `develop` `ed801fb`** (review nativa aprobada):
`GET /holidays` (`year` o `from`/`to`), `block_bookings_on_holidays` global (`/tenant/settings` +
`auth/me → user.business`), `available_slots.meta.is_holiday`/`holiday_name`, y **retiro** de
`locations.works_on_holidays`.

**Frontend — implementado y review aprobado** (rama `feat/contract-catchup`, 10 commits locales, sin push):
- `0ca1603` filtro de rol fuera del selector de la agenda.
- `2a1f667` business-days T1/T2/T4/T5 (`working_days`, 422 `non_working_day`).
- `80fd3f1` R3-002 (horas 'sin configurar' no se materializan al editar).
- `b96d0b2` retiro de `locations.works_on_holidays` (+ `3383844` cleanups del verificador).
- `3f591f9` `HolidaysApiService` + fix `available_slots` (`start_date`/shape/meta).
- `66028b7` `TenantSettingsApiService` + toggle "Feriados" en `/admin/configuraciones`.
- `e82e56e` sombreado admin (días cerrados + nombre de feriado).
- `e6e347a` sombreado profesional (vía `auth.me().business`).
- Badges de cobro: ya estaban implementados (`29b6c58`).
- Verificación: `ng build` verde · suite **821 pass / 7 fail** (los 7 flaky preexistentes) · review
  `review-984ef1f58c46b26b` aprobado y quemado (7 hallazgos informativos).

**Pendiente (bloqueado)**:
- **Deploy a dev**: ⛔ credenciales SSH del droplet (lo resuelve el encargado de DigitalOcean; no es
  código/contrato). Cuando corra: deploy frontend (merge/push, decisión de seba) + ejecutar
  `odd/tasks/deploy-feriados.md`.
- **Caveats a validar en dev**: (1) `calendar.render()` al cargar feriados puede resetear el scroll de
  la vista semana; (2) en el calendario del profesional, si `ReferenceStore` no hidrata locations, el
  sombreado degrada a solo-feriados.
- **Follow-ups del review** (informativos, sin corrección): R3-001/002/004 (sombreado/carga de feriados
  + render), R3-003 (effect de settings), R3-005 (snapshot de horas), R3-006/007 (util/service).

## Estado al 2026-11-29 (cierre de sesión)

**Cerrado y en `develop`**
- **2.10 sesiones de pack**: T1–T4. Modelos aditivos (`ClientPackSession`, `client_pack_id`/`pack_session_number`), «Sesión N de M · consumidas · quedan» en el alta, copy de los 6 errores de pack, y el alta consume el pack del paciente vía **opción explícita** en Variación (preseleccionada, chip «Ya pagado · no se cobra»); elegir una variación sigue vendiendo un pack. Doc: `pack-sessions-agenda.md`.
- **#20 reacción post pre-check**: ya estaba implementado (caja `next-billing` de «Mi plan»); cerrado con evidencia, sin código.
- **Nits de #76**: `statusLabel`/`kindLabel` dejan de afirmar un estado que el dato no dice ni de filtrar claves i18n (PR #82).
- **Suite local**: `hookTimeout` a 30 s + presupuesto propio de los dos specs más pesados; 1222/1222 incluso con un build en paralelo.

**Abierto**
- **#16 Impuestos**: decidido que el desglose neto/IVA va en el popover **y** en el recibo de «Mi plan». Falta implementarlo.
- **2.10 L5 (backend)**: vender una variación **no crea el pack del cliente** (en `BookingController@store` con `service_pack_id` solo se resuelve el servicio; sin `ClientPack::create`), y el front no tiene caller de `POST /client-packs`. Pedido al equipo del API: definir de qué lado se crea el pack.
- **Backend de producción**: `bookwise.cl/up` y `/api/v1/plans` dan **502** porque el host no tiene la app Laravel ni el pool `php8.5-fpm-bookwise-prod`. **En pausa hasta la reunión con DevOps**; el plan está esbozado (pool espejo de `bookwise-dev` + árbol `/srv/bookwise/production/api` + archivo de entorno del API + migraciones).
- **Deploy de desarrollo**: verde y en orden (secretos `DEV_SSH_*` repuestos, host y usuario confirmados, identidad validada en el workflow).

## Saneamiento 2026-11-30 (docs + ramas)

**Docs**: §4 saldada y contradicciones 1.1/2.1 y 2.5 reconciliadas arriba.

**Triage de ramas sin mergear** (`git cherry -v develop <rama>` contra `develop @ fa8f119`; `-` = ya
aplicado en develop con otro SHA, `+` = delta real):

| Rama | Estado real | Veredicto |
|---|---|---|
| `feat/transbank-p2-checkout` | `git branch --merged develop` la lista: contenida en develop (PR #75/#76 llegaron por pull). Sin commits propios. | **Borrar** (está abierta en otro worktree: liberar ese worktree primero) |
| `feat/billing-wizard-steps` | Sus 2 commits reales (`14b04bd` wizard, `8c05864` artboards) ya están en develop por cherry-pick (`510c36d`, `4a34d4e`). Delta único: `3dd4d33` `wip(ficha-medica)`, **sin material único** (ver veredicto abajo). | **Borrar** — sin pérdida; falta sólo el OK |
| `feat/booking-detail-card-redesign` | Sus 13 commits de diseño/implementación ya están en develop (vía `feat/booking-sheet`; `design/detalle-cita` está en develop). Delta único: `999fe24` `wip(perfil/tenant)`, que **no compila** y revierte material de develop (i18n −555 claves, apis de `auth.service.ts`, `calendar-prefs.service.ts`, `app-header.component.ts`) pero **contiene trabajo único**: pantalla de perfil, `user-avatar`, `avatar-crop-dialog` (ninguno está en develop). | **No mergear**. Su commit no es integrable (snapshot 171 commits atrás que revierte material vivo). El material aditivo único se rescata a `wip/perfil-tenant` desde develop (ver veredicto abajo); recién entonces borrar |

**Diseños**: ninguna de las tres ramas deja un diseño pendiente de revisar. `design/detalle-cita` y
`design/billing-datos-facturacion` ya están en develop y sus reviews de canvas quedaron cerradas por
commits en develop (`35bd396`, `149514d`).

**Verificación con el backend (2.1) — HECHA (2026-11-30, lectura del repo `Bookwise-API` @ `develop`):**

1. **2.1 contrato de clientes: cerrado.** `79ed586` (“Merge branch
   'feat/clients-management-contract' into develop”) es ancestro de `develop`. Evidencia de los
   puntos: `ClientController.php:85` documenta `meta.last_page` para el “X de N”; `birth_date`
   validado en alta y edición (`:139`, `:168`); desactivar responde `deactivation_conflict`
   (`:261`, mismo patrón que providers `:241` y locations `:133`).
2. **2.10 L5 — deja de ser bloqueo del backend.** `POST /client-packs` **existe**
   (`routes/api.php:305`, permiso `client_packs.manage`) con `GET /client-packs` (`:299`) y
   `PATCH /client-packs/{id}/use` (`:308`). `BookingController::store` **no crea** el pack: solo
   **resuelve** uno existente (`:138`, `linkClientPackSession` `:280/:328`); `ClientPack::create`
   vive únicamente en `ClientPackController.php:86`. Conclusión: vender un pack no lo crea, y el
   front **puede** crearlo llamando a `POST /client-packs` — hoy no tiene caller.
3. **Historial de facturación: sigue bloqueado.** No hay ruta ni modelo de `invoices`
   (`grep -rn invoice routes/api.php` y `app/Models` = 0). La vista sigue mock hasta que exista
   `GET /v1/invoices`.

**Ramas**: no se borró ninguna. Por indicación del usuario, los WIP ajenos (`999fe24`
`wip(perfil/tenant)` y `3dd4d33` `wip(ficha-medica)`) quedan a cargo del agente que los escribió;
se le pasó el detalle para que decida rescate o descarte.

### Confirmación del agente de backend (2026-11-30, contra `origin/develop` @ `7565d7f`)

- **2.1 clientes: cerrado y confirmado.** Puntos verificados por el API: listado paginado con
  `meta.total/from/to/last_page` (`ClientController.php:81-86`, `per_page` 1..100, default 15);
  `birth_date` como `Y-m-d` (`ClientResource.php:21`) validado `nullable|date|before_or_equal:today`;
  filtros en `ClientIndexRequest.php` (`per_page`, `sort` con allowlist
  `first_name,last_name,email,phone,rut,created_at`, `direction`, `gender`, `created_from/to`,
  `location_id`, `provider_id`, `service_id`, `booking_status_id`, `has_booked`) más
  `wc_customer_id` en el controller; desactivar `PATCH /v1/clients/{id}/deactivate` con `force`, y
  sin `force` con sesiones restantes ⇒ `409 deactivation_conflict` (`ClientController.php:219-268`).
  Doc de contrato: `docs/api/clients-frontend.md` (211 líneas, entró en el mismo commit).
  **Nota**: los filtros son AND sobre el conjunto visible del actor, nunca lo amplían.
- **Historial de facturación**: ver §3 — `GET /v1/payments` existe y ya está en uso; `invoices` no
  existe. Contrato de referencia: `docs/api/billing-frontend.md`.
- **Caveat de contrato (no documentar como live)**: la rama `feat/billing-reconcile-unknown` (P3, **sin
  mergear**) agrega un **segundo** motivo de `409 payment_checkout_in_progress` en
  `POST /v1/subscription/checkout` (intento previo cuyo resultado el proveedor no confirmó). Hoy en
  `develop` ese 409 es **sólo** el intento en vuelo.

### Veredicto sobre los dos WIP ajenos (2026-11-30, agente de backend + verificación propia)

**`3dd4d33` `wip(ficha-medica)` (rama `feat/billing-wizard-steps`) → DESCARTAR, sin rescate.**
No queda material único, verificado de forma independiente:
- El detalle de ficha se entregó **inline**: `record-detail/record-detail.component.*` está en
  `develop`, entró por **`7854b3a` + `4d2feba`** (ambos confirmados ancestros con
  `git merge-base --is-ancestor`). **Ojo**: `df81d8d` **no** es ancestro de develop — la cita de
  `ficha.md` para F3 estaba mal y así quedaba en este doc.
- La parte de packs del WIP ya está en develop (`de3ff4b`, dialog de servicio cableado al contrato real).
- De sus 4 claves i18n, 3 ya existen en develop; `ficha.detail.close` **no se referencia en ninguna
  parte** (`git grep` sobre develop = 0) ⇒ clave muerta.
⇒ `git branch -D feat/billing-wizard-steps` cuando se autorice. Pérdida cero.

**`999fe24` `wip(perfil/tenant)` (rama `feat/booking-detail-card-redesign`) → NO se rescata el commit;
sí el material aditivo, a una rama nueva desde develop.**

Por qué no el commit: es un snapshot de otro worktree con base `beeb907`, **171 commits detrás** de
develop, y su propio mensaje declara lo que revierte: `es.ts` −555 claves, y pierde
`hasPermission`/`hasAllPermissions`/`isAdminGeneral`/`syncTokenFromStorage`/`updateAccount`/
`needsOnboarding` (`auth.service.ts`), `getLastProviderId`/`setLastProviderId` (`calendar-prefs`),
`appearance*` (`app-header`). Peor: `profile.component.ts` del WIP **quita** `TenantSwitchService` y
`switchTenantErrorKey`, que develop ya tiene ⇒ ni los archivos modificados se pueden tomar tal cual.

Por qué sí el material aditivo (único, y el backend ya lo soporta):
- `avatar-crop-dialog/` (3 archivos) y el flujo de recorte **no existen en develop**.
- El API ya expone `POST` y `DELETE /auth/me/avatar` (`routes/api.php:395-396`) ⇒ `removeAvatar()`
  tiene contra qué hablar.

Pasos acordados (rama nueva desde develop, **prohibido** `git cherry-pick 999fe24` o
`git checkout 999fe24 -- <archivo modificado>`):
1. `git switch develop && git switch -c wip/perfil-tenant`
2. `git checkout 999fe24 -- src/app/shared/components/avatar-crop-dialog/` (archivos nuevos, sin contraparte).
3. Aditivo chico, uno por uno: `removeAvatar()` en `auth-api.service.ts` y las 7 claves
   `profile.avatar.*` (`removed`, `remove`, `crop_title`, `crop_hint`, `crop_cancel`, `crop_confirm`,
   `load_failed`) en `es.ts`/`en.ts`.
4. Re-derivar a mano (no copiar): `profile.component.*` (sólo `cropFile`, wiring del diálogo y handler
   de guardado, **conservando** `TenantSwitchService`), `user-avatar.component.*` (sólo los
   comportamientos nuevos sobre la versión de develop) y el menú de avatar en `app-header` /
   `admin-layout` / `provider-layout` (`appearance*` se queda).
5. Verificar build + specs de `user-avatar` y `profile`. Recién entonces borrar
   `feat/booking-detail-card-redesign`.

Alternativa acordada si no se quiere re-derivar ahora: dejar `wip/perfil-tenant` sólo con los pasos 2–3
(recorte + `removeAvatar`, que no dependen de nada revertido) y reconstruir el wiring al retomar perfil.
En cualquier caso el commit original ya no hace falta conservarlo.

