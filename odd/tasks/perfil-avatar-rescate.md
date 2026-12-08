# Rescate del perfil: recorte de avatar + quitar foto

Cerrar el rescate que quedó a medias en `wip/perfil-tenant`: el diálogo de recorte de
avatar y `removeAvatar()` ya están en esa rama; falta el cableado en el perfil y el
menú de avatar de los tres layouts. El origen es el WIP `feat/booking-detail-card-redesign`
(commit `8236015`), **borrado como rama**: su snapshot es 171 commits atrás y revierte
material vivo, así que no se copia ni se cherry-pickea, se re-deriva a mano.

## Specs

- **S1 (decisión, verbatim)** — «Terminar el rescate ahora»: completar el wiring del perfil y el menú de avatar, con PR.
- **S2 (regla del plan previo, verbatim)** — «re-derivar a mano (no copiar): `profile.component.*` (sólo `cropFile`, wiring del diálogo y handler de guardado, **conservando** `TenantSwitchService`), `user-avatar.component.*` (sólo los comportamientos nuevos sobre la versión de develop) y el menú de avatar en `app-header` / `admin-layout` / `provider-layout` (`appearance*` se queda)».
- **S3 (prohibición, verbatim)** — «**prohibido** `git cherry-pick 999fe24` o `git checkout 999fe24 -- <archivo modificado>»: el snapshot revierte i18n (−555 claves), `auth.service.ts`, `calendar-prefs.service.ts` y `app-header.component.ts`, y su `profile.component.ts` **quita** `TenantSwitchService`, que develop ya tiene.
- **S4 (ya hecho, no rehacer)** — En `wip/perfil-tenant`: `avatar-crop-dialog/` (3 archivos), `removeAvatar()` en `auth-api.service.ts` y las 7 claves `profile.avatar.*` en `es.ts`/`en.ts`. El API expone `POST` y `DELETE /auth/me/avatar` (`routes/api.php:395-396`).
- **S5 (verificación)** — `ng build` verde, specs de `user-avatar` y `profile` verdes, y `tsc --noEmit` limpio. La subida/borrado real de avatar no se puede probar sin sesión en un entorno con el API desplegado: se declara como gap.

## Tasks

| ID | Spec | Route | Commit |
| --- | --- | --- | --- |
| T1 | S2, S3, S4 | `profile.component.*`: recorte antes de subir (`avatarFile` + `bw-image-crop-dialog`) y `removeAvatar()` en `auth-api.service.ts` + las 2 claves `profile.avatar.remove|removed` que faltaban. Conserva `TenantSwitchService` y `switchTenantErrorKey` | `feat(profile): crop the avatar before upload and allow removing it` |
| T2 | S2, S4 | `user-avatar.component.*`: **sin cambios** — en develop ya no hay `appearance*` y el menú ya pinta `[image]="userAvatar()"`; no hay comportamiento nuevo que portar | — (sin cambios) |
| T3 | S2 | Acción «Quitar foto» en el hero del perfil (degradada: se oculta sin foto) + `userAvatar` en `profile` y `bw-account-menu` pasa a leer `/auth/me` primero: `user()` sólo se reescribe en login/switch, así que tras el `DELETE` seguía mostrando la foto borrada | `feat(profile): crop the avatar before upload and allow removing it` |
| T4 | S5 | Specs de `profile` (5 casos nuevos de avatar) + `tsc` + `ng build` + suite completa | `feat(profile): crop the avatar before upload and allow removing it` |

## Log

- **L1 (decisión del dueño, verbatim)** — «Terminar el rescate ahora»: se completa el wiring y se abre PR.
- **L2 (higiene)** — El WIP `feat/booking-detail-card-redesign` se borró como rama; su contenido sigue accesible por el SHA `8236015` mientras el reflog lo retenga. El material aditivo (diálogo de recorte, `removeAvatar`, claves i18n) ya estaba copiado en `wip/perfil-tenant` y **no** se re-deriva.
- **L3 (bloqueo del worker, 2026-12-06)** — La unidad quedó sin empezar: las premisas del plan no coinciden con el repo. (a) `wip/perfil-tenant` está **22 commits atrás** de develop y no se puede checkoutear sin pisar `design/addon-capacidad-tarjeta/handoffs.json` (sin commitear, fuera de sus superficies). (b) `removeAvatar()` **no está en develop**, sólo en la rama, y `auth-api.service.ts` no estaba en las superficies permitidas. (c) El menú de avatar no vive en `app-header` ni en los layouts: vive en **`bw-account-menu`** (`shared/components/account-menu/`), y los tres archivos de T3 no necesitan edición. (d) develop **ya tiene** un `image-crop-dialog` genérico (`fa8f119`) idéntico al `avatar-crop-dialog` rescatado: adoptar la rama dejaría dos diálogos de recorte en el árbol. (e) develop ya tiene 9 de las 11 claves `profile.avatar.*`; faltan `profile.avatar.removed` y `profile.avatar.remove`. (f) `applyMeResponse` no existe en develop: el guardado hay que re-derivarlo sobre `auth.loadMe(true)`.
- **D1 (decisión pendiente, para retomar)** — Opciones que dejó el worker: **A** (recomendada) base `develop` + sumar a las superficies `auth-api.service.ts` y `account-menu.component.*`, reusando `image-crop-dialog` y sacando los tres archivos de layout del alcance; **B** base `develop` sin ampliar superficies (sólo recorte + fallback de ícono + 2 claves i18n, sin la baja de foto); **C** base `wip/perfil-tenant` (aceptando base vieja, diálogo duplicado y claves duplicadas); **D** replanificar. Falta que el dueño elija.
- **L4 (reconciliación, 2026-12-07)** — Se ejecuta **A**: base `develop` en la rama `feat/perfil-avatar-rescate`, recorte reusando `bw-image-crop-dialog` (`fa8f119`), `removeAvatar()` re-derivado a mano y sólo las 2 claves i18n que faltaban. B descartada porque recorta el alcance ya autorizado en S1/S2 (la baja de foto); C descartada por S3 (diálogo y claves duplicados sobre una base 22 commits atrás). No hay decisión de producto abierta: A es la única opción que entrega lo pedido sin violar S3.
- **L5 (desvío declarado)** — T3 se cumple en el hero del perfil, no en el menú: en develop el menú es `bw-account-menu` (ya pinta la foto en chip y header) y agregarle un «Quitar foto» de un clic en un menú de navegación sería una acción destructiva sin confirmación. Si el dueño quiere la entrada en el menú, se agrega con confirmación explícita en un work unit aparte.
- **L6 (bloqueante encontrado por verificación, 2026-12-07)** — `userAvatar()` prefería `auth.user()?.avatar_url`, que sólo se reescribe en login y switch de negocio: tras un `DELETE` exitoso la foto borrada seguía en el hero (y en el chip del menú), el botón seguía visible y un segundo clic disparaba otro `DELETE`. Arreglado en el punto de lectura (`/auth/me` manda cuando está cargado) en `profile.component.ts` y `account-menu.component.ts`, sin tocar `AuthService.loadMe()` (superficie compartida por toda la app). Test de regresión: «clears the hero photo once the session refresh drops the avatar» (rojo antes del fix) + «prefers the refreshed /auth/me photo over the stale session user» en `account-menu`.
- **L7 (evidencia, 2026-12-07)** — `ng test` 103 archivos / 1403 tests verdes, `tsc --noEmit` (app y spec) limpio, `ng build` verde. Work unit en un solo commit «feat(profile): crop the avatar before upload and allow removing it» sobre `feat/perfil-avatar-rescate`; PR abierto en https://github.com/Book-wise/Bookwise/pull/105 (base `develop`).
- **L8 (dónde se guarda la foto, 2026-12-08)** — La imagen de perfil NO va a Backblaze: `AvatarService` escribe en el disco local del API (`storage/app/public/user-avatars/{user_id}/{uuid}.webp`, servido como `/storage/...`) y el thumbnail WebP lo genera el server. Se evaluó mover avatares y logos a B2 y el dueño decidió dejarlos como están (son pocos, chicos y B2 agrega latencia sin CDN). El trabajo de B2 quedó aparcado en una rama local del repo del API, sin merge. Detalle del estado en `docs/clinical-records-contract.md` → «Almacenamiento de imágenes».

