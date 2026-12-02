import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '@env/environment';
import { PlansCatalogResponse, Subscription, SubscriptionResponse, UsageData, UsageHistoryResponse } from '@models';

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
}
