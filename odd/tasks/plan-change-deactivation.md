# Cambio de plan con desactivación por capacidad

Flujo de cambio de plan (`/admin/planes/administrar`): el cliente puede bajar de plan cuando
quiera; si la cuenta no entra en el plan nuevo, elige a quién desactivar en un diálogo y la
operación se aplica en el mismo acto. Doc de contrato del API:
`odd/tasks/plan-change-capacity-flow.md` (rama `feat/plan-change-deactivation`, 3938ba8).

## Specs

- **S1** — Regla de producto (verbatim del usuario): «el usuario puede cambiarse cuando quiera ...
  se los desactivamos nosotros cuando su tipo de plan no los incluya, y si intenta reactivarlos, le
  tiras un dialogo de que no puede porque su plan no lo incluye y ahi le pones el boton de mejorar
  plan».
- **S2** — La selección de a quién desactivar es un **DIÁLOGO**, no una ruta nueva (verbatim del
  usuario): «ese grandfathering que sea un dialogo asi no tenemos una ruta completa mas».
- **S3** — El **cliente elige** a quién desactivar; el sistema nunca elige por él.
- **S4** — La desactivación es **INMEDIATA** al confirmar la baja, no al inicio del período
  siguiente.
- **S5** — Las **reservas futuras** del profesional desactivado **se conservan**: sigue figurando
  en sus reservas agendadas, deja de ocupar cupo y no recibe reservas nuevas.
- **S6** — El **dueño (`admin_general`) nunca** es candidato a desactivación.
- **S7** — Contrato del API (fijo, implementado en la rama del API):
  - `POST /v1/subscription/plan` con `{ slug, billing_interval }`.
  - Si algo excede y falta selección → **409**
    `{ error: "plan_change_requires_deactivation", detail, target: { slug, billing_interval },
       requires: { users: {limit, current, excess, candidates[]},
                   professionals: {limit, current, excess, candidates[]} } }`.
  - Candidato de usuario: `{ user_id, name, email, roles[], active, is_owner, last_activity }`.
  - Candidato de profesional: `{ professional_id, tenant_id, tenant_name, name, active,
    upcoming_bookings }` — `tenant_name` es obligatorio para no apagar al profesional equivocado.
  - Confirmación: mismo POST con `{ slug, billing_interval, deactivate: { user_ids[], professional_ids[] } }`.
  - Selección insuficiente → 409 otra vez, **sin aplicar nada**.
  - Reactivar a alguien que el plan ya no incluye → **403**
    `{ error: "plan_upgrade_required", detail, data: { axis, required_plan } }`, con
    `required_plan` como **objeto** (slug, name, billing_interval, price_clp, cupos).
- **S8** — El 409 es **side-effect-free**: no escribe nada antes de responder.
- **S9** — Mensual ↔ anual del **mismo** plan **no** es una baja: no cambian los cupos y no debe
  pedir desactivar a nadie.

## Tasks

- [ ] **T1** [S7] Modelos + `SubscriptionApiService.changePlan()` (`POST /subscription/plan`).
- [ ] **T2** [S2,S3,S5,S6] Diálogo de selección (`bw-dialog`) con un candidato por fila, cupo y
      exceso por eje, aviso de reservas futuras conservadas y el dueño nunca listado.
- [ ] **T3** [S1,S4,S7,S8,S9] Cablear `plans.component`: confirmar → POST → 409 abre el diálogo →
      re-POST con `deactivate` → refresca subscription + usage y cierra.
- [ ] **T4** [S1,S7] Diálogo de mejora cuando una reactivación devuelve `plan_upgrade_required`.
- [ ] **T5** [S2] i18n es/en del diálogo y del error; sin literales nuevos de color.
- [ ] **T6** Specs de cada S# + verificación (build + suite).

## Log

- **L1** — Pedido original (verbatim): «ese grandfathering que sea un dialogo asi no tenemos una
  ruta completa mas. Revisa esto con PR discipline cuando estes listo para mergearlos o hacer PR,
  preguntale al backend si ya termino esa parte para que puedas darle con lo tuyo».
- **L2** — Estado verificado del API (2026-12-01): contrato e implementación en
  `feat/plan-change-deactivation` (3938ba8 + 2a45de0), **sin mergear a develop**. El 409 se
  documenta como side-effect-free en `PlanChangeException`. Hasta el merge, la pantalla se prueba
  con mocks; la verificación integrada queda pendiente.
- **L3** — Hallazgo: el front **no tiene** flujo de cambio de plan. `plans.component` sólo presenta
  la selección y nunca llama al endpoint, así que esta feature incluye el cableado completo, no
  sólo el diálogo.
