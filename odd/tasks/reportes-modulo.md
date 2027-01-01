# Módulo Reportes: pestañas Resumen / Reservas / Ventas con períodos comparables

Feature: rediseñar el ex-dashboard (`/admin`) como vista de Reportes con pestañas, agregando reportes de Ventas y Reservas con períodos seleccionables y variación % contra período anterior; el dashboard actual se conserva íntegro como pestaña Resumen. Después del diseño, implementación con datos reales.

## Specs

S1 — «queremos tener reporte de ventas con periodos seleccionables» — pestaña Ventas con selector de período.

S2 — «reportes utiles como cantidad de atenciones, con porcentaje de aumento o disminucion» — KPIs de atenciones/reservas con variación % contra período anterior.

S3 — «yo las pondria en pestañas dentro de la vista que ya tenemos como reportes (ex dashboard), la vista actual la dejaria en resumen diria» — estructura: Resumen | Reservas | Ventas como pestañas de una misma vista.

S4 — «lo que era dashboard, ya es bastante util asi como esta» — nada del dashboard actual se pierde ni se reescribe; vive en la pestaña Resumen.

S5 — Modelado sobre la plataforma real (referencias capturadas en `pruebas-front/capturas/reportes-ref/`): Reporte de reservas (KPIs + comparación, reservas por hora, origen, por estado, evolución reservas+ingresos, top 3 servicios con % variación, clientes nuevos vs recurrentes) y Reporte de ventas (total, cantidad, venta promedio con % variación, ventas por tipo de ítem, por período con línea comparativa, por categoría y por servicio con % variación).

S6 — Diseño con nuestro system (`design/system.md`, tokens `_tokens.scss` + `_primeng-bridge.scss`) vía gentle-design; implementación posterior cableando datos reales (T posterior).

S7 — El humano monitorea riesgos: la vista se prueba contra datos reales del cliente; nada de toques de datos en la plataforma externa.

S9 — «este dile al front que lo añada en reportes y que le diga al agente del backend para que se lo cablee» (comentario nf1v5y99 sobre «Ocupación de la semana», 2026-12-30).

S8 — «no cambies el estilo de los cards de los productos que ya existe, solo adiciona lo que es nuevo, donde veas que corresponda. ten cuidado con la usabilidad y user experience» (2026-12-30).

## Tasks

- T1 (S5, S6) — Referencias capturadas: `agendapro-reportes-resumen.png`, `agendapro-reporte-reservas.png`, `agendapro-reporte-ventas.png` (+ resumen de ventas de caja). Commit: docs.
- T2 (S1-S6) — Direcciones de diseño en `design/reportes-modulo/` (3 direcciones desktop + mobile), canvas abierto para revisión del humano. Commit: docs(design).
- T3 (S6) — Handoff del artboard elegido e implementación en el worktree `feat/dashboard-reportes` (:4201), con datos reales de la API local. Commit(s): feat(reports).
- T4 (S1, S2, S6) — **HECHA** (`d47edba`, `4ebc64c`): implementar artboard `01-tabs-kpis-hero.html` (Ventas con KPIs héroe) en el stack real (Angular + PrimeNG + tokens system.md), con pestañas Resumen|Reservas|Ventas, Resumen conservando el dashboard actual (S4). Cableado de datos real queda para el contrato de BE REPORTES (`reports/sales`, `reports/bookings` — contrato enviado a 01a2bfd7 el 2026-12-27).
- T5 (S1, S2, S5) — Pestaña Ventas contra el endpoint real `reports/sales` (BE REPORTES, `2c717ea`): **HECHA**, ver L11.
- T6 (S2, S5) — Pestaña Reservas con `reports/bookings`: implementada en `feat/reports-bookings-tab` (`22ac5aa`, `1b2235e`); falta la prueba contra el endpoint real.
- T7 (S9) — «Ocupación por día» en Reservas y período «Últimos 7 días»: código en `feat/reports-occupancy-by-day` (`87d3fff`); espera `occupancy_by_day` del backend.

## Log

L1 — Pedido original (verbatim): «ok, dime si estas en un worktree aparte del principal porque quiero que retomes t tarea original que era trabajar en el modulo de reportes, queremos tener reporte de ventas con periodos seleccionables, reportes utiles como cantidad de atenciones, con porcentaje de aumento o disminucion, quiero que rediseñes, lo que ya existe puede quedarse en un tab dedicado dentro de la misma vista, porque lo que era dashboard, ya es bastante util asi como esta, de cualquier manera, te deje en ego-browser un space que se llama Reportes, ahi quiero que revises como esta estructurada la pagina de reportes que copies el diseño y que lanzes un gentle-design para hacerlo con nuestro system design y luego le cablees los datos de nuestra plataforma, alla en el space tendras mucho cuidado de no clickear ni modificar ningun dato porque estas logeado con los datos reales del cliente Kinesilk en esa plataforma.»

L2 — Aclaración del humano (verbatim): «tienes en el nav superior un link que dice reservas, ahi habra : resumen, reporte de reservas, reporte de ventas, quiero que analices esas secciones todas, yo las pondria en pestañas dentro de la vista que ya tenemos como reportes (ex dashboard), la vista actual la dejaria en resumen diria, pero aun asi revisa lo que ya te deje en el space Reportes en ego-browser».

L3 — Referencias capturadas de AgendaPro (Kinesilk real, sin clickear nada): Reportes › Resumen (`/`), Reportes › Reserva de reservas (`/bookings-reports?from/to/compareFrom/compareTo` — la comparación es nativa del selector), Reportes › Reporte de ventas (`/sales_report`), y Ventas › Resumen de ventas (`/sales/summary`). Archivos en `pruebas-front/capturas/reportes-ref/`.

L4 — Contexto técnico: la vista vive en el worktree `feat/dashboard-reportes` (:4201); el dashboard actual es `features/admin/dashboard/admin-dashboard.component.*` y ya expone stats (Locations, Profesionales, Citas Hoy, Citas Pendientes) y charts (Citas por Día, Por sucursal, Suma, Total). La ruta `/admin` ya se llama Reportes en el nav tras el renombre.

L5 — Diseño creado: `design/reportes-modulo/` con 4 artboards: 01-tabs-kpis-hero.html (Ventas: KPIs héroe + desgloses con % por fila), 02-tabs-reservas-comparacion.html (Reservas: comparación sin cajas, donuts, destacados), 03-periodo-cabecera-resumen.html (Resumen: el período es la cabecera + dashboard actual conservado), 04-mobile-390.html (Ventas mobile). Contenido realista inspirado en las capturas de AgendaPro (Kinesilk: depilación láser, tatuajes, packs). Enlazado a este doc vía design.json `feature`.

L6 — Handoff del dueño (2026-12-27): elegir artboard `01-tabs-kpis-hero.html` (A · Ventas con KPIs héroe) para implementación en el stack real. Progreso reportado con gentle_design handoff (in_progress). Cableado de datos real queda para el contrato de BE REPORTES (reports/sales, reports/bookings — contrato completo enviado a 01a2bfd7: dos rangos, agregados + series diarias de ambos períodos, deltas calculados en front, ocupación por capacidad horaria).

L7 — (2026-12-29) El worker del artboard 01 murió por cuota (402) sin escribir código; T4 sigue abierta y se retoma. Woo-sync PR2 quedó en manos del consolidador (`5153d13`).

L8 — (2026-12-30) T4 implementada: `features/admin/reports/` (pestañas en `?tab=`, `AdminDashboardComponent` sin cambios como Resumen), `ReportsApiService`, textos `reports.*`. Decisiones: la pestaña Ventas exige el permiso `sales.view`; «Por categoría» queda oculta mientras el backend devuelva `[]` (el modelo no tiene categorías); no hay productos; al filtrar por sucursal se avisa que los packs no se cuentan; con período anterior en 0 se muestra «Sin ventas previas» en vez de un porcentaje; se omiten «Ver detalle de ventas» y «Ver todos» del artboard porque esas vistas no existen. El menú lateral ignora los parámetros de la URL para seguir marcando Reportes.

L9 — (2026-12-30) Verificado en pantalla con respuesta simulada de `reports/sales`: 456 px y 1280 px, URL directa, recarga, filtro por sucursal. Hallazgos previos a este cambio, sin tocar: (a) si `/auth/me` falla, `onboardingGuard` manda a «Configura tu negocio» a quien ya tiene negocio; (b) si falla la carga de citas, Resumen queda a medio dibujar.

L10 — (2026-12-30) Suite completa: 1451/1453, build OK. Los 2 fallos son de `booking-detail-dialog.component.spec.ts` (30 s agotados), también aislados y también en develop `f57f95a` sin estos cambios: previos, causa sin investigar. La suite mostró además un error sin capturar en `/onboarding` cuando falla `/auth/me`, introducido en `3962609`: corregido. API real `reports/sales` (`2c717ea`) comparada con `GET /sales` en 30 días, 30 anteriores y un año: mismos totales.

L11 — (2026-12-30) T5 verificada en pantalla contra el servidor real de BE REPORTES (copia de `2c717ea`), cuenta demo, solo lectura: totales, variaciones, gráfico, filtro por sucursal, mismo período del año anterior y rango personalizado; todas las consultas respondieron 200 y los montos coinciden con `GET /sales`. No se probó en pantalla el tema oscuro ni el skin Kinesilk. Orden de entrega: el backend debe llegar a develop antes o junto con el front; sin el endpoint, Ventas muestra «No pudimos cargar el reporte».

L12 — (2026-12-30) Entrega para el consolidador (01a25277), cuya sesión estaba cerrada y no recibió el mensaje. Front: `feat/dashboard-reportes`, sin conflictos con develop `f57f95a`, sin push. Backend: `feat/reports-sales-bookings` @ `2c717ea`, que entra antes o junto con el front y trae una migración tenant (índice en `sales.created_at`). La suite completa se corrió antes del fix `567bd34`; después solo el spec de onboarding (11/11). Código compartido tocado: `AdminLayoutComponent.isActive` ignora los parámetros de la URL.

L13 — (2026-12-30) BE REPORTES entregó `reports/bookings` (`feat/reports-sales-bookings` @ `8911b25`) e informó que asumió la consolidación; Ventas (`574a28a`) quedó entregada a esa sesión. Reservas va en `feat/reports-bookings-tab`, que sale de `574a28a`. Decisiones: filtros compartidos entre Ventas y Reservas (`ReportFiltersStore`); el color de la variación indica si es bueno o malo para el negocio, no el signo; ocupación nula se muestra «Sin datos»; barras en vez de los gráficos circulares del artboard 02, porque los colores de estado claros no se distinguen; sin «top profesional», que el backend no entrega. Suite 1467/1469 (los mismos 2 fallos de L10), build OK. Corregido en `22ac5aa`: al cambiar de negocio quedaba filtrada la sucursal del anterior.

L14 — (2026-12-30) PUNTO DE RETOMA. El dueño salió y pidió guardar el estado: «ok mete a memoria lo que estes haciendo para continuar en la proxima sesion, tengo que salir».

Ramas del front (worktree `Bookwise-reportes`, sin push), una sale de la otra:
1. `feat/dashboard-reportes` @ `574a28a` — Ventas. Entregada a BE REPORTES (01a2bfd7, ahora consolidador) para mergear. No confirmé si ya la mergeó.
2. `feat/reports-bookings-tab` @ `c5743e2` — Reservas. Build OK, suite 1467/1469 (los 2 fallos de `booking-detail-dialog` también están en develop). FALTA la prueba en pantalla con datos reales; el consolidador sabe que no debe mergearla antes.
3. `feat/reports-occupancy-by-day` @ `87d3fff` — Ocupación por día. 42/42 del módulo; sin suite completa, sin build y sin ver en pantalla. La tarjeta queda oculta si el backend no manda el dato.

Backend: `reports/sales` y `reports/bookings` mergeados en develop de la API (`7b29663`, PR #201). `occupancy_by_day` está especificado (S9 de `reportes-agendapro.md`), sin código; va después de WooCommerce PR2.

Próximos pasos, en orden:
1. Probar Reservas en pantalla. Al guardar esto había un servidor escuchando en 127.0.0.1:9996 (pedido a BE REPORTES con `7b29663`; no verifiqué qué versión corre). El front llama a :9999: usar un puente :9999 → :9996 y `ng serve --port 4201`. Cuenta demo `owner.operaciones@demo.bookwise.cl`, solo lectura. Mirar tema oscuro y skin Kinesilk, también en Ventas.
2. Entregar Reservas al consolidador con hash y tests, y avisarle que apague :9996.
3. Integrar Ocupación por día cuando llegue el sha del backend: suite, build y prueba en pantalla.

Decisión pendiente del dueño: arreglar `onboardingGuard`, que muestra «Configura tu negocio» a quien ya tiene negocio si falla `/auth/me`. Recomendado: aviso con botón para reintentar.

WooCommerce ya no es de esta sesión. Cuidado con la memoria de WSL: no correr suites en paralelo.

L15 — (2026-12-30) La sesión de diseño (01a2619a) confirmó T7: va en Reservas, sigue el período de los filtros, título «Ocupación por día»; es criterio de diseño, no palabras del dueño. Dos ajustes a revisar al verla en pantalla: valor sobre la barra hasta unos 10 días (hoy 14) y «Sin datos» en el tooltip de los días sin capacidad (hoy va en la etiqueta del eje en rangos cortos y en una nota al pie). Al terminar, pasarle rama y sha para contrastar con la landing.

L16 — (2026-12-30) Reservas probada contra el servidor real (`7b29663`) y entregada a BE REPORTES junto con Ventas para UN SOLO merge: `feat/reports-bookings-tab` @ `c5743e2`. Esto reemplaza los pasos 1 y 2 de L14. Los totales coinciden con `GET /bookings` (106 y 3 reservas), el cambio de negocio limpia la sucursal en los dos reportes (segundo negocio simulado en un puente local: no hay cuenta demo con dos negocios utilizables) y se vieron tema oscuro y colores de Kinesilk. Defecto previo sin tocar: en oscuro, la línea bajo las pestañas inactivas sale casi blanca en toda la app (falta el color de borde en `_primeng-bridge.scss`). Sigue: confirmar el merge y, cuando llegue `occupancy_by_day`, integrar T7.

L17 — (2026-12-30) Ventas y Reservas mergeadas en develop: PR #115, `03a2602`. Los tres pendientes de la revisión (pestañas solo para administradores general y local, unidad «pts»/«pp», test de onboarding) están en `fix/reports-access-level` @ `bcee3be`, desde develop, entregada a BE REPORTES y sin publicar: build OK, suite 1471/1473 (los dos fallos conocidos), verificación independiente por lectura sin bloqueantes; falta verlo en pantalla con una cuenta de nivel menor a 80. Aviso pasado al backend: el importador antiguo crea roles sin `authority_level`. Sigue T7: cuando se mergee el PR #203 de la API, traer develop a `feat/reports-occupancy-by-day`, correr suite y build, y probar en pantalla.

L18 — (2026-12-30) Los pendientes de la revisión están en develop: PR #116, `e2c3c48`. `feat/reports-occupancy-by-day` ya incluye ese develop (`c983b24`, sin conflictos): build OK, suite 1474/1476 (los dos fallos conocidos). De T7 falta solo probar en pantalla con el backend, cuando se mergee el PR #203 de la API, y entregar.

L19 — (2027-01-01) T7 probada en pantalla contra la API `c4f2cce` (PR #203) con `owner.operaciones`: la suma de los días da el mismo porcentaje que el indicador, en 30 días, 7 días y por sucursal; vista en claro, oscuro y 390 px. Cambios que salieron de verla: el eje termina en 100% y crece solo con días de más de 90%; el globo muestra «vie 01/01» y «Sin datos» en vez de «0%»; valor y día de la semana sobre cada barra solo hasta 7 días (antes 14; en celular se encimaban; probado por tests). Por la revisión de BE REPORTES, el texto pasa a «sin horas disponibles», porque el dato también falta si todo está bloqueado o no hay profesionales activos.
