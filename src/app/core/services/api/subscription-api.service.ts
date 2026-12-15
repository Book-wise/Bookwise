import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '@env/environment';
import {
  BillingDayMode,
  PlanChangeBody,
  PlanChangeRequiresDeactivation,
  PlanChangeResponse,
  PlansCatalogResponse,
  Subscription,
  SubscriptionResponse,
  UsageData,
  UsageHistoryResponse,
} from '@models';

/** Código del 409 con el que el API pide elegir a quién desactivar. */
export const PLAN_CHANGE_REQUIRES_DEACTIVATION = 'plan_change_requires_deactivation';
/**
 * Error de infraestructura de un negocio durante el cambio de plan. Trae texto
 * técnico: la UI muestra un mensaje de reintento genérico, nunca el detalle.
 */
export const PLAN_CHANGE_FAILED = 'plan_change_failed';
/** Código del 422 con el que el API rechaza desactivar al owner. */
export const DEACTIVATE_OWNER_NOT_ALLOWED = 'deactivate_owner_not_allowed';
/** Código del 422 con el que el API rechaza pausar el negocio principal. */
export const DEACTIVATE_PRIMARY_TENANT_NOT_ALLOWED = 'deactivate_primary_tenant_not_allowed';

/** Código `error` del cuerpo del API, sin castear el error a mano en los componentes. */
function apiErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const body = (err as { error?: unknown }).error;
  if (!body || typeof body !== 'object') return null;
  const code = (body as { error?: unknown }).error;
  return typeof code === 'string' ? code : null;
}

function hasStatus(err: unknown, status: number): boolean {
  return !!err && typeof err === 'object' && (err as { status?: unknown }).status === status;
}

/**
 * True cuando `POST /subscription/plan` respondió `409 plan_change_requires_deactivation`:
 * el plan destino tiene menos cupo de usuarios/profesionales que el actual y el
 * cambio NO se aplicó (el API no escribió nada). El 409 trae el `requires` con
 * los ejes y los candidatos desactivables.
 */
export function isPlanChangeRequiresDeactivation(err: unknown): err is HttpErrorResponse {
  return hasStatus(err, 409) && apiErrorCode(err) === PLAN_CHANGE_REQUIRES_DEACTIVATION;
}

/** True cuando el API rechazó desactivar al owner de la cuenta (`422`). */
export function isDeactivateOwnerNotAllowed(err: unknown): err is HttpErrorResponse {
  return hasStatus(err, 422) && apiErrorCode(err) === DEACTIVATE_OWNER_NOT_ALLOWED;
}

/** True cuando el API rechazó pausar el negocio principal (`422`). */
export function isDeactivatePrimaryTenantNotAllowed(err: unknown): err is HttpErrorResponse {
  return hasStatus(err, 422) && apiErrorCode(err) === DEACTIVATE_PRIMARY_TENANT_NOT_ALLOWED;
}

/**
 * Payload tipado del 409 de desactivación (`null` si el error no es ese).
 * El componente nunca lee `err.error` a mano: pide el cuerpo por acá.
 */
/** Error técnico del cambio de plan: mostrar reintento genérico, no el detail crudo. */
export function isPlanChangeFailed(err: unknown): boolean {
  return apiErrorCode(err) === PLAN_CHANGE_FAILED;
}

export function planDeactivationPayload(err: unknown): PlanChangeRequiresDeactivation | null {
  if (!isPlanChangeRequiresDeactivation(err)) return null;
  const body = err.error as PlanChangeRequiresDeactivation | null;
  return body && body.requires ? body : null;
}

@Injectable({ providedIn: 'root' })
export class SubscriptionApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiUrl;

  /**
   * GET /subscription/usage (Bearer) → { data: UsageData }.
   * Sin suscripción viva → 402 subscription_inactive. Sin membership activa → 403.
   */
  getUsage(): Observable<{ data: UsageData }> {
    return this.http.get<{ data: UsageData }>(`${this.baseUrl}/subscription/usage`);
  }

  /**
   * GET /subscription/usage/history?months=N (Bearer) → { data: UsageHistoryData }.
   * Serie mensual de confirmaciones COBRADAS por canal (`series[]`), ascendente y
   * con los meses sin envíos rellenados con `0`; el bucket lo calcula el API.
   * Mismo auth/gate que `/subscription/usage`: sin suscripción viva → 402, sin
   * membership → 403. `months` es 1..12 (fuera de rango → 422; default 6).
   */
  getUsageHistory(months = 6): Observable<UsageHistoryResponse> {
    return this.http.get<UsageHistoryResponse>(`${this.baseUrl}/subscription/usage/history`, {
      params: { months },
    });
  }

  /**
   * GET /subscription (Bearer) → { data: Subscription | null }.
   * Suscripción de la cuenta activa (plan + período + estado + scheduled_plan).
   */
  getSubscription(): Observable<SubscriptionResponse> {
    return this.http.get<SubscriptionResponse>(`${this.baseUrl}/subscription`);
  }

  /**
   * GET /plans (público, sin auth) → { data: PlanCatalogGroup[] }.
   * Catálogo de planes activo agrupado por slug (month/year).
   */
  getPlans(): Observable<PlansCatalogResponse> {
    return this.http.get<PlansCatalogResponse>(`${this.baseUrl}/plans`);
  }

  /**
   * PUT /subscription/addons (Bearer, owner|billing) → subscription actualizada.
   * Upsert de la cantidad de packs por canal; `quantity: 0` quita el add-on.
   */
  updateAddons(type: 'email' | 'whatsapp', quantity: number): Observable<{ message?: string; data: Subscription }> {
    return this.http.put<{ message?: string; data: Subscription }>(
      `${this.baseUrl}/subscription/addons`,
      { type, quantity },
    );
  }

  /**
   * POST /subscription/feature-addons (Bearer, owner|billing) — contrata un
   * add-on de capacidad (S2): `{ addon_key: 'conversational_agent' }`.
   *
   * 201 contratado; 200 si ya estaba (idempotente: un 200 NUNCA es un error);
   * 400 `feature_already_included` (el plan lo incluye); 409
   * `feature_addon_not_eligible`; 404 addon inexistente.
   *
   * La respuesta trae la suscripción completa, así que el FE no necesita un
   * segundo GET para conocer el estado nuevo.
   */
  purchaseFeatureAddon(addonKey: string): Observable<{ message?: string; data: Subscription }> {
    return this.http.post<{ message?: string; data: Subscription }>(
      `${this.baseUrl}/subscription/feature-addons`,
      { addon_key: addonKey },
    );
  }

  /**
   * DELETE /subscription/feature-addons/{addonKey} (Bearer, owner|billing) —
   * baja inmediata e idempotente del add-on de capacidad (S2). Devuelve la
   * suscripción completa, igual que la contratación.
   */
  removeFeatureAddon(addonKey: string): Observable<{ message?: string; data: Subscription }> {
    return this.http.delete<{ message?: string; data: Subscription }>(
      `${this.baseUrl}/subscription/feature-addons/${addonKey}`,
    );
  }

  /**
   * POST /subscription/checkout (Bearer, owner|billing) — cobro de la primera
   * mensualidad (S15). Sin id: opera sobre la suscripción viva de la cuenta
   * activa, igual que `/subscription` y `/subscription/addons`. Idempotente por
   * inscripción.
   *
   * Respuestas: 200 sub `active`; 402 `first_month_charge_rejected` (sub sigue
   * `pending`, reintentable); 404 `subscription_not_found` (no hay sub viva);
   * 403 `insufficient_account_role`; 503 `payment_provider_unavailable`.
   *
   * El cuerpo no se consume: tras el intento el FE relee `GET /subscription`
   * (`status` + `last_payment`), que es la verdad canónica de la suscripción.
   */
  checkout(): Observable<unknown> {
    return this.http.post<unknown>(`${this.baseUrl}/subscription/checkout`, {});
  }

  /**
   * POST /subscription/plan (Bearer, owner|billing) — cambio de plan en dos pasos.
   *
   * Paso 1: `{ slug, billing_interval }`.
   *  - 200 → el cambio se aplicó (la suscripción vuelve en `data`).
   *  - 409 → `plan_change_requires_deactivation`: hay que elegir a quién
   *    desactivar. El API NO escribe nada; el cuerpo trae `target` + `requires`.
   *
   * Paso 2: el mismo cuerpo más `deactivate: { user_ids, professional_ids }`.
   *  - 200 → cambio aplicado; `data.deactivated` lista lo que quedó inactivo.
   *  - 409 → selección insuficiente (mismo payload, otra vez sin escribir).
   *  - 422 → `deactivate_owner_not_allowed` (el owner no se desactiva).
   *
   * Cambiar solo la modalidad (mismo slug, month↔year) nunca pide desactivar.
   * La desactivación es BLANDA: no borra nada y las reservas futuras se mantienen.
   */
  changePlan(body: PlanChangeBody): Observable<PlanChangeResponse> {
    return this.http.post<PlanChangeResponse>(`${this.baseUrl}/subscription/plan`, body);
  }

  /**
   * PATCH /subscription/billing-day — cambia la fuente del día de cobro.
   *
   * El API realinea el PRÓXIMO vencimiento cuando el día nuevo es posterior y,
   * cuando es anterior, lo deja intacto y devuelve `billing_day.effective_from`
   * con la primera fecha que ya usa el modo nuevo. El front no calcula ninguna
   * de las dos.
   */
  updateBillingDay(body: { mode: BillingDayMode; day?: number | null }): Observable<{ message?: string; data: Subscription }> {
    return this.http.patch<{ message?: string; data: Subscription }>(
      `${this.baseUrl}/subscription/billing-day`,
      body,
    );
  }
}
