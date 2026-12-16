import { DestroyRef, inject, Injectable, NgZone } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { LanguageService } from './language.service';
import { translateValidationMessage } from '@i18n/validation-translator';

/** Shape of the error body returned by the Kinesilk API. */
interface ApiErrorBody {
  error?: string;
  detail?: string;
  errors?: Record<string, string[]>;
  message?: string;
  conflicts_with?: {
    id: number;
    start_time: string;
    end_time: string;
    type?: 'blocked_slot' | 'booking';
    client?: { id: number; first_name?: string; last_name?: string };
    provider?: { id: number; first_name?: string; last_name?: string };
  };
  // amount_exceeds_remaining error — remaining balance
  remaining?: string;
  /** Stable rule identifier (A1..A7, R8..R10) for telemetry/UI decisions — never user-facing. */
  rule?: string;
  /** Capacity-limit errors (e.g. account_tenant_limit_reached) carry current usage and the plan limit. */
  limit?: number;
  current?: number;
}

export interface ToastConfig {
  severity: 'error' | 'warn' | 'info';
  summary: string;
  detail: string;
  life?: number;
  sticky?: boolean;
  key?: string;
}

/**
 * True when the API rejected the request because the admin has no tenant yet.
 *
 * `GET /v1/roles` responds `409 { error: 'onboarding_required' }` for tenantless
 * admins. Callers use this predicate to redirect to onboarding instead of
 * surfacing the misleading generic conflict toast.
 */
export function isOnboardingRequired(err: HttpErrorResponse): boolean {
  return err.status === 409 && err.error?.error === 'onboarding_required';
}

/**
 * Códigos con los que la API reporta que se agotó una cuota del plan (403).
 * `POST /businesses` → `account_tenant_limit_reached`; crear/reactivar
 * profesional → `tenant_professional_limit_reached`; crear sucursal →
 * `tenant_location_limit_reached`. Los tres traen `limit`/`current`.
 */
export const CAPACITY_LIMIT_ERROR_CODES: readonly string[] = [
  'account_tenant_limit_reached',
  'tenant_professional_limit_reached',
  'tenant_location_limit_reached',
];

/**
 * True when the API rejected the request because the account/plan hit a capacity
 * limit (ver `CAPACITY_LIMIT_ERROR_CODES`).
 */
export function isCapacityLimitError(err: HttpErrorResponse): boolean {
  return err.status === 403 && CAPACITY_LIMIT_ERROR_CODES.includes(err.error?.error);
}

@Injectable({ providedIn: 'root' })
export class HttpErrorService {
  private messageService = inject(MessageService);
  private zone           = inject(NgZone);
  private destroyRef     = inject(DestroyRef);
  private lang           = inject(LanguageService);
  private offlineActive  = false;

  constructor() {
    const offlineHandler = () => this.zone.run(() => this.showOfflineToast());
    window.addEventListener('offline', offlineHandler);

    const intervalId = setInterval(() => {
      if (!navigator.onLine && !this.offlineActive) {
        this.zone.run(() => this.showOfflineToast());
      } else if (navigator.onLine && this.offlineActive) {
        this.zone.run(() => this.onReconnect());
      }
    }, 3000);

    this.destroyRef.onDestroy(() => {
      window.removeEventListener('offline', offlineHandler);
      clearInterval(intervalId);
    });
  }

  handle(err: HttpErrorResponse, action?: string): void {
    // `403 tenant_paused` tiene su propio aviso persistente (banner del shell):
    // no suma un toast genérico que diga lo mismo.
    if (err.status === 403 && (err.error as { error?: string } | null)?.error === 'tenant_paused') {
      return;
    }
    const isOffline = err.status === 0 || !navigator.onLine;
    this.zone.run(() => {
      if (isOffline) {
        this.showOfflineToast();
      } else {
        this.messageService.add(this.toToastConfig(err, action));
      }
    });
  }

  /** Utility: returns the toast config without side effects. Always includes key:'global'. */
  toToastConfig(err: HttpErrorResponse, action?: string): ToastConfig {
    const body = err.error as ApiErrorBody | null;

    let config: ToastConfig;
    // ── 1. Business error — { error: 'conflict', detail: '...' }
    if (body?.error) {
      config = this.bizConfig(body, err.status, action);
    // ── 2. Laravel field validation — { errors: { campo: ['...'] } }
    } else if (body?.errors && typeof body.errors === 'object') {
      config = this.validationConfig(body, err.status, action);
    // ── 3. Framework / fallback — { message: '...' } or generic
    } else {
      config = this.frameworkConfig(body, err.status, action);
    }
    return { ...config, key: 'global' };
  }

  // ── Offline ──────────────────────────────────────────────────────────────────

  private showOfflineToast(): void {
    if (this.offlineActive) return;
    this.offlineActive = true;
    this.messageService.add({
      severity: 'error',
      summary:  this.lang.t('toast.offline.summary'),
      detail:   this.lang.t('toast.offline.detail'),
      key: 'global',
      sticky:   true,
      life:     86_400_000,
    });
    window.addEventListener('online', () => {
      this.zone.run(() => this.onReconnect());
    }, { once: true });
  }

  private onReconnect(): void {
    if (!this.offlineActive) return;
    this.offlineActive = false;
    this.messageService.clear();
    this.messageService.add({
      severity: 'success',
      summary:  this.lang.t('toast.reconnected.summary'),
      detail:   this.lang.t('toast.reconnected.detail'),
      key: 'global',
      life:     4000,
    });
  }

  // ── Branch 1: Business error ─────────────────────────────────────────────────

  private bizConfig(body: ApiErrorBody, status: number, action?: string): ToastConfig {
    const errorKey   = body.error as string;
    const summaryKey = `biz.${errorKey}`;
    const detailKey  = `biz.${errorKey}.detail`;

    const title   = this.lang.has(summaryKey) ? this.lang.t(summaryKey) : this.statusTitle(status);
    const summary = action ? `${title} — ${action}` : title;

    // Always use our own translated detail for known keys — never trust body.detail language
    let detail = this.lang.has(detailKey) ? this.lang.t(detailKey) : this.defaultDetail(status);

    // slot_collision: refine detail by conflict type (booking vs blocked slot)
    if (errorKey === 'slot_collision' && body.conflicts_with?.type) {
      const typedKey = `biz.slot_collision.detail.${body.conflicts_with.type}`;
      if (this.lang.has(typedKey)) detail = this.lang.t(typedKey);
    }

    // conflict / slot_collision with full conflict info
    if (body.conflicts_with) {
      const c = body.conflicts_with;
      const clientName = c.client ? `${c.client.first_name ?? ''} ${c.client.last_name ?? ''}`.trim() : null;
      const providerName = c.provider ? `${c.provider.first_name ?? ''} ${c.provider.last_name ?? ''}`.trim() : null;
      const timeRange = `${this.fmtTime(c.start_time)} – ${this.fmtTime(c.end_time)}`;

      if (clientName && providerName) {
        detail = `${clientName} ya tiene reservado de ${timeRange} con ${providerName}`;
      } else if (clientName) {
        detail = `${clientName} ya tiene reservado de ${timeRange}`;
      } else {
        detail += ` (${timeRange})`;
      }
    }
    // Append remaining balance for amount_exceeds_remaining
    if (body.remaining) {
      detail += ` Saldo: $${Number(body.remaining).toLocaleString('es-CL')}`;
    }
    // Capacity-limit errors carry current/limit — surface the usage so the user sees why.
    if (body.limit !== undefined && CAPACITY_LIMIT_ERROR_CODES.includes(errorKey)) {
      detail += ' ' + this.lang.t('biz.capacity_usage', {
        current: String(body.current ?? '?'),
        limit:   String(body.limit),
      });
    }

    return { severity: this.severity(status), summary, detail, life: 8000 };
  }

  // ── Branch 2: Field validation ───────────────────────────────────────────────

  private validationConfig(body: ApiErrorBody, status: number, action?: string): ToastConfig {
    const lang  = this.lang.lang();
    const msgs  = (Object.values(body.errors ?? {}) as string[][])
      .flat()
      .slice(0, 2)
      .map((msg) => translateValidationMessage(msg, lang))
      .join(' · ');
    const title = this.statusTitle(status);
    return {
      severity: 'warn',
      summary:  action ? `${title} — ${action}` : title,
      detail:   msgs || this.defaultDetail(status),
      life:     7000,
    };
  }

  // ── Branch 3: Framework / generic ───────────────────────────────────────────

  private frameworkConfig(body: ApiErrorBody | null, status: number, action?: string): ToastConfig {
    const detail = body?.message && body.message !== 'Server Error'
      ? body.message
      : this.defaultDetail(status);
    const title  = this.statusTitle(status);
    return {
      severity: this.severity(status),
      summary:  action ? `${title} — ${action}` : title,
      detail,
      life: 7000,
    };
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  private severity(status: number): 'error' | 'warn' | 'info' {
    if (status >= 500)                               return 'error';
    if ([409, 429].includes(status))                return 'warn';
    if ([400, 402, 403, 404, 422].includes(status)) return 'warn';
    return 'error';
  }

  private statusTitle(status: number): string {
    const known = [400, 401, 402, 403, 404, 409, 422, 429, 500, 502, 503, 504];
    return known.includes(status)
      ? this.lang.t(`error.${status}`)
      : this.lang.t('error.unknown', { status: String(status) });
  }

  private defaultDetail(status: number): string {
    const known = [400, 401, 402, 403, 404, 409, 422, 429, 500, 502, 503, 504];
    return known.includes(status)
      ? this.lang.t(`error.${status}.detail`)
      : this.lang.t('error.default.detail');
  }

  private fmtTime(iso: string): string {
    if (!iso) return '—';
    const d = new Date(iso);
    // Mostrar siempre en CLT (America/Santiago)
    const parts = new Intl.DateTimeFormat('es-CL', {
      timeZone: 'America/Santiago',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const hh = parts.find(p => p.type === 'hour')?.value ?? '00';
    const mm = parts.find(p => p.type === 'minute')?.value ?? '00';
    return `${hh}:${mm}`;
  }
}
