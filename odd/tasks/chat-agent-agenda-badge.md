# Chat agent agenda badge (FE)

Frontend marks bookings created by the conversational agent on the agenda cards, behind the client plan capability, with a gentle-design to review. Backend agent (herdr tab "chat", session `01a243f5-4898-77e0-aba0-509b1afadf8a`) owns feature registration, endpoints and authentication.
Branch: `feat/chat-agent-agenda` · Worktree: `.worktrees/feat-chat-agent` · Repo: Bookwise (Angular FE)

## Specs

- **S1 — Aislación de trabajo (user, verbatim):** «ok segun corresponda trabajaras en workspace separado o branch nueva sin cruzarte con el directorio actual de FE ni de BE de bookwise pero podras hablarles»
- **S2 — Objetivo de producto (user, verbatim):** «quiero que preparemos el sistema para conectar un agete conversacional que sea capaz de generar agendas/o reservas para un negocio y sus locations, y para sus profesionales, siempre y cuando esa feature este activa dentro del plan del cliente, deberemos pensar como se registra y como se conecta»
- **S3 — Coordinación con BE (user, verbatim):** «te comunicaras con el agente de el tab de herdr "chat" y le pediras que trabaje en su propio ambiente o worktree como te pedi aqui a ti tambien, asi no pisaran el trabajo de los otros agentes que estan trabajando en otras features. el agente de Backend debera determinar como se registrara la feature y que endpoints le presentara al agente para que pueda interactuar de manera segura, como se autenticara tambien debe definirse»
- **S4 — Alcance FE (user, verbatim):** «Tu como agente de front podras mostrar en las agendas en sus cards con un icono, cuando la agenda ha sido hecha por un agente conversacional, y para esto me mostrars un gentle-design»

Derived acceptance rules (only what S4 + S2 already say, no extra requirements):

- **S4a** — An agenda card whose booking was created by the conversational agent shows an icon. Existing `Booking.created_via` carries `'agent'` (`src/app/core/models/index.ts:267`).
- **S4b** — The icon is visible in the agenda cards the FE renders: the admin FullCalendar card (`eventCardHtml`) and the provider calendar card.
- **S4c** — A gentle-design artboard shows the card with and without the icon before implementation.
- **S2a** — The agent-created indicator is only surfaced when the client plan includes the feature; the FE asks the backend-derived capability instead of guessing from `Business.plan` (no plan→feature contract exists today in `src/`).

## Tasks

| ID | Spec | Route | Commit |
| --- | --- | --- | --- |
| T1 | S4c | gentle-design `design/chat-agent-agenda/` (inline) | — |
| T2 | S4a, S2a | capability gate helper + `created_via` narrowing in the calendar card input (inline) | 1 |
| T3 | S4a, S4b | admin calendar card badge + tests (inline) | 1 |
| T4 | S4b | provider calendar card badge + test (inline) | 2 |
| T5 | S4a | i18n label (`es`/`en`) + docs note (inline) | 2 |
| T6 | S3, S2a | consume BE contract: feature key, capability source, `created_via` values (parent) | 3 |

## Log

- **L1 (user, verbatim):** «ok segun corresponda trabajaras en workspace separado o branch nueva sin cruzarte con el directorio actual de FE ni de BE de bookwise pero podras hablarles, quiero que preparemos el sistema para conectar un agete conversacional que sea capaz de generar agendas/o reservas para un negocio y sus locations, y para sus profesionales, siempre y cuando esa feature este activa dentro del plan del cliente, deberemos pensar como se registra y como se conecta, te comunicaras con el agente de el tab de herdr "chat" y le pediras que trabaje en su propio ambiente o worktree como te pedi aqui a ti tambien, asi no pisaran el trabajo de los otros agentes que estan trabajando en otras features. el agente de Backend debera determinar como se registrara la feature y que endpoints le presentara al agente para que pueda interactuar de manera segura, como se autenticara tambien debe definirse. Tu como agente de front podras mostrar en las agendas en sus cards con un icono, cuando la agenda ha sido hecha por un agente conversacional, y para esto me mostrars un gentle-design.»
- **L2 (user):** `es la sesion 01a243f5-4898-77e0-aba0-509b1afadf8a` — the herdr "chat" tab is the BE session `01a243f5`.
- **E1 (evidence, explore):** `Booking.created_via?: 'admin_calendar' | 'agent' | 'online_webhook' | null` already exists (`src/app/core/models/index.ts:267`); nothing in the FE writes it and the only reader is `historial-reserva.component.ts:113-128` mapping `'agent'` → «Creada por Asistente». The admin card is an HTML string (`src/app/features/admin/calendar/calendar-event-content.ts:38-73`, `full-calendar.component.ts:1313-1372`, styles `src/styles/_calendar.scss:290-432`); the provider card has its own renderer (`provider-calendar.component.ts:724-757`). Plan gating today is permission/ability only (`abilities.config.ts:14-58`, `auth.service.ts:194-200`); `PlanLimits` carries quotas, no feature flags (`models/index.ts:711-734`). `docs/carlitox-agent-endpoints.md:11-27` documents a Sanctum `agent` role token with scopes and no `bookings:write`.
- **E2 (design):** `design/chat-agent-agenda/` con tres direcciones: `01-sello-en-la-card.html` (glifo de 13 px en la fila 1), `02-banda-de-origen.html` (banda a sangre a la derecha) y `03-leyenda-y-gating.html` (leyenda + hoja de la cita + Ajustes → Integraciones con el estado del plan). Las tres son alternativas; ninguna está elegida todavía.
- **E3 (evidence, BE contract v1 from session 01a243f5):** feature key `conversational_agent` in a `config/features.php` catalog; grant via `plan_features` + per-account `account_features` override; effective = `Subscription::effectivePlan()` OR override; FE source = `GET /v1/subscription` → `features: { "conversational_agent": true }`; agent source = new `GET /v1/agent/capabilities`; server gate = middleware `feature:conversational_agent` → `403 { error: "feature_not_enabled" }`. Agent principal = `UserRole::SERVICE_AGENT` with Sanctum token and abilities `bookings:read|write, clients:read|write, providers:read`; tenant targeting via mandatory `X-Tenant` (validated against the service user's account), no `X-On-Behalf-Of` delegation. Agent uses the operational endpoints (`GET /v1/agent/check-availability`, `GET /v1/clients?search=`, `POST /v1/clients`, `POST /v1/bookings`, `GET /v1/bookings`, `GET /v1/bookings/{id}`, `PATCH /v1/bookings/{id}`, `PATCH /v1/bookings/{id}/cancel`) — NOT the `POST /v1/agent/bookings` route proposed in `docs/converxia-integration-coordination.md`. `Idempotency-Key` mandatory for `service_agent` on create/cancel (400 `idempotency_key_required`, 409 on conflict). Origin stays `created_via` / `last_modified_via` = `agent`, plus new nullable `conversation_id` (64) and `agent_integration` (40).
- **D2 (decision, answered to BE):** the icon reads `created_via === 'agent'` and tolerates optional `last_modified_via`; the plan gate reads `features['conversational_agent']` from `GET /v1/subscription` (no dedicated endpoint, no plan-slug guessing, absent = false); no `created_via` query filter in v1; `conversation_id` stays out of the card and appears only in the cita sheet as plain truncated text until the API documents a resolvable link; a `service_agent` is indistinguishable from a conversational agent in the FE, so the copy stays generic unless `agent_integration` is used for branding.
- **D1 (decision):** design and code live in the isolated worktree `.worktrees/feat-chat-agent` (S1); the main FE checkout keeps other agents' uncommitted work untouched.
