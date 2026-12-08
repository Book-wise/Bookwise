import { ChangeDetectionStrategy, Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CardModule } from 'primeng/card';
import { ButtonModule } from 'primeng/button';
import { ChartModule } from 'primeng/chart';
import { ProgressBarModule } from 'primeng/progressbar';
import { SkeletonModule } from 'primeng/skeleton';
import { Router, RouterModule } from '@angular/router';
import { PaymentMethodCardComponent } from './payment-method-card/payment-method-card.component';
import { BillingDayCardComponent } from './billing-day-card/billing-day-card.component';
import { AuthService } from '@services/auth.service';
import { HttpErrorService } from '@services/http-error.service';
import { LanguageService } from '@services/language.service';
import { SubscriptionStore } from '@core/stores/subscription.store';
import { ConfirmationUsage, Quota } from '@models';
import { BillingPaymentsApiService } from '@services/api/billing-payments-api.service';
import type { BillingPayment } from '@models';
import { formatCLP } from '@shared/config/currency.config';

// ── Interfaces locales del chart (misma forma que en el dashboard) ─────────────
interface ChartDataset {
  /** `null` deja un hueco en la línea: meses sin registro de consumo. */
  data: (number | null)[];
  backgroundColor?: string | string[];
  borderColor?: string;
  fill?: boolean;
  tension?: number;
  label?: string;
}
interface BillingChartData {
  labels: string[];
  datasets: ChartDataset[];
}
/** Mes visible en la cabecera de período (`month` 0-based, como `Date#getMonth`). */
interface PeriodOption {
  year: number;
  month: number;
}

/**
 * i18n por `failure_code` del proveedor — mismo catálogo que «Mi plan» (el enum
 * `ProviderErrorCategory` que el BE guarda verbatim en `payments.failure_code`).
 */
const KEY_BY_FAILURE_CODE: Record<string, string> = {
  rejection: 'plans.pending_reason.rejection',
  invalid_method: 'plans.pending_reason.invalid_method',
  invalid_reference: 'plans.pending_reason.invalid_reference',
  amount_limit: 'plans.pending_reason.amount_limit',
  daily_count_limit: 'plans.pending_reason.daily_count_limit',
  technical_error: 'plans.pending_reason.technical_error',
  timeout: 'plans.pending_reason.timeout',
  unknown: 'plans.pending_reason.unknown',
};

interface BillingChartOptions {
  responsive?: boolean;
  resizeDelay?: number;
  plugins?: Record<string, unknown>;
  maintainAspectRatio?: boolean;
  scales?: Record<string, unknown>;
  interaction?: Record<string, unknown>;
}

type UsageStatus = 'success' | 'warning' | 'danger';

type UsageMetricKey = 'tenants' | 'users' | 'professionals' | 'locations' | 'email' | 'whatsapp';

interface UsageMetric {
  key: UsageMetricKey;
  icon: string;
  used: number;
  limit: number;
  // Etiquetas pre-formateadas para mostrar con la separación de miles adecuada
  usedLabel: string;
  limitLabel: string;
  remaining: number;
  hintKey: string;
  hintParams?: Record<string, string>;
  /**
   * Alcance del cupo: la cuenta entera (negocios, usuarios) o cada sucursal
   * (profesionales, sucursales). Sin esto el número no se entiende: un mismo
   * «3» de profesionales es el tope POR negocio, no el total de la cuenta.
   */
  scopeKey?: string;
  scopeParams?: Record<string, string>;
  byTenantLabel?: string;
}

const PRIMARY_COLOR = '#046af4';          // azul marca (--bw-300)
const GREEN_COLOR   = '#22c55e';          // --bw-success (serie WhatsApp)

const STATUS_COLOR: Record<UsageStatus, string> = {
  success: '#22c55e',
  warning: '#f59e0b',
  danger:  '#ef4444',
};

/** Convierte un color hex (#rrggbb) a rgba con la opacidad dada. */
function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

@Component({
  selector: 'bw-billing',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    CardModule,
    ButtonModule,
    ChartModule,
    ProgressBarModule,
    SkeletonModule,
    RouterModule,
    PaymentMethodCardComponent,
    BillingDayCardComponent,
  ],
  templateUrl: './billing.component.html',
  styleUrls: ['./billing.component.scss'],
})
export class BillingComponent implements OnInit {
  readonly lang = inject(LanguageService);
  private readonly auth = inject(AuthService);
  private readonly store = inject(SubscriptionStore);
  private readonly httpError = inject(HttpErrorService);
  private readonly router = inject(Router);
  /** Cargos por período: el único dato histórico real que expone el API. */
  private readonly payments = inject(BillingPaymentsApiService);

  // ════════════════════════════════════════════════════════════════════════════
  // Estado REAL de esta pantalla (verificado 2026-11-30).
  //
  // Cableado al backend:
  // - GET /v1/subscription       → plan activo, precio, período y estado.
  // - GET /v1/subscription/usage → uso vs límite + add-ons (pack_credit).
  // - GET /v1/subscription/usage/history → serie mensual de confirmaciones COBRADAS
  //   (filas del ledger: un envío bloqueado por cupo no deja fila) para
  //   "Consumo mensual". Endpoint separado de /usage y aún NO desplegado: sin puntos
  //   la sección muestra su estado vacío explícito, nunca números inventados.
  // - GET /v1/payments           → historial de cargos (billing-history.component).
  // - Medio de pago              → `<bw-payment-method-card>`: estado de la tarjeta y
  //   POST /payment-methods/enroll (Transbank OneClick), vía PaymentsApiService.
  //
  // Sin endpoint, por eso sigue mock o no existe:
  // - Facturas o boletas con folio: NO existe `GET /v1/invoices`; el producto
  //   tendría que pedirlo.
  // ════════════════════════════════════════════════════════════════════════════

  constructor() {
    // El error de uso se traduce a un toast (una única vez por fallo).
    effect(() => {
      const err = this.store.error().usage;
      if (err) this.httpError.handle(err, this.lang.t('billing.usage_title'));
    });
  }

  /** Suscripción de la cuenta (cacheada por el store). */
  readonly subscription = this.store.subscription;
  /** Uso vs límite (cacheado por el store). */
  readonly usage = this.store.usage;
  readonly loading = computed(() => this.store.loading().usage);

  /** Plan vigente de la suscripción (null mientras no haya suscripción viva). */
  readonly plan = computed(() => this.subscription()?.plan ?? null);

  readonly planName = computed(() => this.plan()?.name ?? '');
  readonly planPriceLabel = computed(() => {
    const p = this.plan();
    if (!p) return '';
    const suffix = p.billing_interval === 'year' ? '/año' : '/mes';
    return `${formatCLP(p.price_clp)} ${suffix}`;
  });
  /** Etiqueta del intervalo de facturación (mensual/anual). */
  readonly billingIntervalLabel = computed(() => {
    const p = this.plan();
    if (!p) return '';
    return p.billing_interval === 'year'
      ? this.lang.t('billing.yearly_billing')
      : this.lang.t('billing.monthly_billing');
  });
  /** Número de cuenta real (desde GET /usage → account_id). */
  readonly accountId = computed(() => {
    const id = this.usage()?.account_id;
    return id != null ? String(id) : '—';
  });
  /** Referencia pública corta de la cuenta (BW-XXXXXX), sin exponer el PK. */
  readonly accountRef = computed(() => this.usage()?.account_reference ?? '');
  /** Próxima renovación real (desde GET /subscription → next_billing_at). */
  readonly renewalDate = computed(() => this.fmtDate(this.subscription()?.next_billing_at));
  readonly periodStart = computed(() => this.fmtPeriod(this.subscription()?.current_period_start));
  readonly periodEnd = computed(() => this.fmtPeriod(this.subscription()?.current_period_end));
  readonly daysLeft = computed(() => this.fmtDaysLeft(this.subscription()?.current_period_end));
  /** % del período ya transcurrido (0-100) — solo visual. */
  readonly periodProgress = computed(() => {
    const s = this.subscription();
    if (!s?.current_period_start || !s?.current_period_end) return 0;
    const start = new Date(s.current_period_start).getTime();
    const end = new Date(s.current_period_end).getTime();
    const now = Date.now();
    if (end <= start) return 0;
    const pct = Math.round(((now - start) / (end - start)) * 100);
    return Math.min(100, Math.max(0, pct));
  });

  /** Ventana del período de consumo real (desde GET /usage → confirmations). */
  readonly usagePeriodLabel = computed(() => {
    const c = this.usage()?.confirmations?.email;
    if (!c?.period_start || !c?.period_end) return '';
    return this.lang.t('billing.usage_period', {
      start: this.fmtPeriod(c.period_start),
      end: this.fmtPeriod(c.period_end),
    });
  });

  // El historial de cargos es real: vive en billing-history.component (GET /v1/payments).

  private readonly businessNames = computed<Map<number, string>>(() => {
    const map = new Map<number, string>();
    for (const b of this.auth.me()?.businesses ?? []) {
      map.set(b.id, b.name);
    }
    return map;
  });

  /** Métricas del "Uso del plan": tenants/users (cuota de cuenta), profesionales
   *  y sucursales (suma de `businesses[]`), y consumo de confirmaciones por canal. */
  readonly usageMetrics = computed<UsageMetric[]>(() => {
    const u = this.usage();
    if (!u) return [];

    const professionalsCurrent = u.businesses.reduce((sum, b) => sum + b.professionals.current, 0);
    const professionalsLimit   = u.businesses.reduce((sum, b) => sum + b.professionals.limit, 0);
    const locationsCurrent     = u.businesses.reduce((sum, b) => sum + b.locations.current, 0);
    const locationsLimit       = u.businesses.reduce((sum, b) => sum + b.locations.limit, 0);

    const quotaMetric = (
      key: UsageMetricKey,
      icon: string,
      q: Quota,
      scopeKey: string,
      scopeParams?: Record<string, string>,
      hintKey = 'billing.usage.remaining_hint',
    ): UsageMetric => ({
      key,
      icon,
      used: q.current,
      limit: q.limit,
      usedLabel: this.fmtCount(q.current),
      limitLabel: this.fmtCount(q.limit),
      remaining: q.limit - q.current,
      hintKey,
      hintParams: { n: this.fmtCount(q.limit - q.current) },
      scopeKey,
      scopeParams,
    });

    const confirmationMetric = (
      key: 'email' | 'whatsapp',
      icon: string,
      c: ConfirmationUsage,
    ): UsageMetric => {
      const byTenantLabel = c.by_tenant
        .map((t) => `${this.businessName(t.tenant_id)}: ${this.fmtCount(t.consumed)}`)
        .join(', ');
      return {
        key,
        icon,
        used: c.consumed,
        limit: c.limit,
        usedLabel: this.fmtCount(c.consumed),
        limitLabel: this.fmtCount(c.limit),
        remaining: c.remaining,
        hintKey: 'billing.usage.confirmations_hint',
        hintParams: { remaining: this.fmtCount(c.remaining), byTenant: byTenantLabel || '—' },
        byTenantLabel,
      };
    };

    // Profesionales y sucursales se cuentan DENTRO de cada negocio: el tope que
    // muestra la tarjeta es el de cada sucursal, aunque el uso sea la suma.
    const perBusiness = (n: number) => ({ n: this.fmtCount(n) });
    const perBusinessLimit = u.businesses[0]?.professionals.limit ?? 0;
    const perBusinessLocations = u.businesses[0]?.locations.limit ?? 0;

    return [
      quotaMetric('tenants', 'pi pi-building', u.tenants, 'billing.usage.scope.account'),
      quotaMetric('users', 'pi pi-users', u.users, 'billing.usage.scope.account_management'),
      quotaMetric(
        'professionals',
        'pi pi-id-card',
        { limit: professionalsLimit, current: professionalsCurrent },
        'billing.usage.scope.per_business',
        perBusiness(perBusinessLimit),
        // El uso se suma entre sucursales: el restante también es un total.
        'billing.usage.remaining_hint_total',
      ),
      quotaMetric(
        'locations',
        'pi pi-map-marker',
        { limit: locationsLimit, current: locationsCurrent },
        'billing.usage.scope.per_business',
        perBusiness(perBusinessLocations),
        'billing.usage.remaining_hint_total',
      ),
      confirmationMetric('email', 'pi pi-envelope', u.confirmations.email),
      confirmationMetric('whatsapp', 'pi pi-whatsapp', u.confirmations.whatsapp),
    ];
  });

  ngOnInit(): void {
    this.store.loadUsage();
    this.store.loadSubscription();
    this.store.loadUsageHistory(6);
  }

  // ── Cabecera de período (design/facturacion-periodos/01) ─────────────────────

  /** Los 12 meses que terminan en el mes del período actual (el último = actual). */
  readonly periods = computed<PeriodOption[]>(() => {
    const base = this.subscription()?.current_period_start;
    const anchor = base ? new Date(base) : new Date();
    const last = { year: anchor.getFullYear(), month: anchor.getMonth() };
    const options: PeriodOption[] = [];
    for (let offset = 11; offset >= 0; offset--) {
      const d = new Date(last.year, last.month - offset, 1);
      options.push({ year: d.getFullYear(), month: d.getMonth() });
    }
    return options;
  });

  private readonly periodSelection = signal<PeriodOption | null>(null);

  /** Período visible: el elegido o, por defecto, el actual (último de la lista). */
  readonly selectedPeriod = computed<PeriodOption | null>(
    () => this.periodSelection() ?? this.periods().at(-1) ?? null,
  );

  readonly isCurrentPeriod = computed(() => {
    const selected = this.selectedPeriod();
    const current = this.periods().at(-1);
    return !selected || !current || (selected.year === current.year && selected.month === current.month);
  });

  /** `true` mientras corre el slide; el template lo usa como clase de animación. */
  readonly slideAnimating = signal(false);
  readonly slideDirection = signal<'back' | 'forward'>('back');

  previousPeriod(): void {
    const all = this.periods();
    const index = all.findIndex((p) => this.samePeriod(p, this.selectedPeriod()));
    if (index > 0) this.selectPeriod(all[index - 1], 'back');
  }

  nextPeriod(): void {
    const all = this.periods();
    const index = all.findIndex((p) => this.samePeriod(p, this.selectedPeriod()));
    if (index >= 0 && index < all.length - 1) this.selectPeriod(all[index + 1], 'forward');
  }

  private selectPeriod(period: PeriodOption, direction: 'back' | 'forward'): void {
    this.slideDirection.set(direction);
    this.periodSelection.set(period);
    this.loadPeriodCharges(period);
    this.slideAnimating.set(true);
  }

  /**
   * El slide se apaga cuando la animación termina (evento, no reloj): un timer de
   * pared podía vencer antes de un cambio de detección lento. Si el sistema pide
   * movimiento reducido la animación no corre, pero la clase es inerte.
   */
  onSlideEnd(): void {
    this.slideAnimating.set(false);
  }

  private samePeriod(a: PeriodOption | null, b: PeriodOption | null): boolean {
    return !!a && !!b && a.year === b.year && a.month === b.month;
  }

  /** Cargos del período visible (`GET /v1/payments`, el único dato histórico real). */
  readonly periodCharges = signal<BillingPayment[] | null>(null);
  readonly chargesLoading = signal(false);
  readonly chargesError = signal(false);

  private loadPeriodCharges(period: PeriodOption): void {
    const current = this.periods().at(-1);
    if (current && this.samePeriod(period, current)) {
      // El período actual ya tiene sus tarjetas de estado; no se piden cargos.
      this.periodCharges.set(null);
      return;
    }
    const from = this.monthBoundary(period, 1);
    const to = this.monthBoundary(period, 0);
    this.chargesLoading.set(true);
    this.chargesError.set(false);
    this.payments.getPayments({ from, to }).subscribe({
      next: (res) => {
        this.periodCharges.set(res.data ?? []);
        this.chargesLoading.set(false);
      },
      error: () => {
        this.periodCharges.set(null);
        this.chargesError.set(true);
        this.chargesLoading.set(false);
      },
    });
  }

  /** `YYYY-MM-DD` del primer o último día del mes (día 1 / día 0 del siguiente). */
  private monthBoundary(period: PeriodOption, day: 0 | 1): string {
    const date = new Date(period.year, period.month + (day === 0 ? 1 : 0), day === 0 ? 0 : 1);
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${mm}-${dd}`;
  }

  readonly periodChargesCount = computed(() => this.periodCharges()?.length ?? 0);
  readonly periodChargesTotal = computed(() =>
    (this.periodCharges() ?? []).reduce((sum, charge) => sum + (charge.amount_clp ?? 0), 0),
  );

  /** Año y nombre del mes visible, para el encabezado. */
  readonly periodYearLabel = computed(() => String(this.selectedPeriod()?.year ?? ''));
  readonly periodMonthLabel = computed(() => {
    const period = this.selectedPeriod();
    if (!period) return '';
    const locale = this.lang.lang() === 'es' ? 'es-CL' : 'en-US';
    return new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(period.year, period.month, 1));
  });

  // ── Banda de estado de la cuenta ────────────────────────────────

  /**
   * Tres estados reales: al día, cobro programado (`status: pending`) y último cobro
   * fallido. Los reintentos y el período de gracia NO se muestran: esta pantalla no
   * los conoce (los define la estructura de cobro, no el front).
   */
  readonly accountState = computed<'ok' | 'due' | 'failed'>(() => {
    if (this.store.lastPayment()?.status === 'failed') return 'failed';
    if (this.subscription()?.status === 'pending') return 'due';
    return 'ok';
  });

  /** Motivo del último rechazo, con el mismo catálogo que «Mi plan». */
  readonly accountStateReason = computed(() => {
    const code = this.store.lastPayment()?.failure_code;
    const key = code ? KEY_BY_FAILURE_CODE[code] : null;
    return this.lang.t(key ?? 'plans.pending_reason.generic');
  });

  private businessName(tenantId: number): string {
    return this.businessNames().get(tenantId) ?? `#${tenantId}`;
  }

  private fmtCount(n: number): string {    const locale = this.lang.lang() === 'es' ? 'es-CL' : 'en-US';
    return n.toLocaleString(locale);
  }

  /** Fecha corta del período (ej. "12 Nov") según el idioma. */
  private fmtPeriod(iso: string | null | undefined): string {
    if (!iso) return '—';
    const locale = this.lang.lang() === 'es' ? 'es-CL' : 'en-US';
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(iso));
  }

  /** Fecha con año (ej. "12 Nov 2026") para la próxima renovación. */
  private fmtDate(iso: string | null | undefined): string {
    if (!iso) return '—';
    const locale = this.lang.lang() === 'es' ? 'es-CL' : 'en-US';
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
  }

  /** Días restantes del período (número como string). */
  private fmtDaysLeft(iso: string | null | undefined): string {
    if (!iso) return '0';
    const end = new Date(iso).getTime();
    const days = Math.ceil((end - Date.now()) / 86_400_000);
    return String(Math.max(0, days));
  }

  /** Límites del plan actual + add-ons activos (pack_credit), como features. */
  readonly planFeatures = computed<string[]>(() => {
    const plan = this.plan();
    if (!plan) return [];

    const items: string[] = [];
    if (plan.max_tenants != null) items.push(this.lang.t('plans.detail.tenants', { n: String(plan.max_tenants) }));
    if (plan.max_profesionales != null) items.push(this.lang.t('plans.detail.professionals', { n: String(plan.max_profesionales) }));
    if (plan.max_locations != null) items.push(this.lang.t('plans.detail.locations', { n: String(plan.max_locations) }));
    if (plan.max_users != null) items.push(this.lang.t('plans.detail.users', { n: String(plan.max_users) }));
    if (plan.email_monthly_limit != null) items.push(this.lang.t('plans.detail.email', { n: String(plan.email_monthly_limit) }));
    if (plan.whatsapp_monthly_limit != null) items.push(this.lang.t('plans.detail.whatsapp', { n: String(plan.whatsapp_monthly_limit) }));

    // Add-ons: créditos extra por packs de confirmación ya contratados.
    const u = this.usage();
    if (u) {
      const emailPack = u.confirmations.email.pack_credit;
      const waPack = u.confirmations.whatsapp.pack_credit;
      if (emailPack > 0) items.push(this.lang.t('billing.addon.email', { n: String(emailPack) }));
      if (waPack > 0) items.push(this.lang.t('billing.addon.whatsapp', { n: String(waPack) }));
    }

    return items;
  });

  // ── Consumo mensual (chart) ────────────────────────────────────────────────
  /** Puntos de la serie histórica real de la cuenta (`GET /subscription/usage/history`). */
  readonly usageHistory = computed(() => this.store.usageHistory()?.series ?? []);

  /** Solo hay gráfico si el API devolvió puntos: sin serie se muestra el estado vacío. */
  readonly hasConsumptionHistory = computed(() => this.usageHistory().length > 0);

  /** Etiquetas de mes derivadas del `month` ISO de cada punto (no del reloj del navegador). */
  readonly consumptionLabels = computed<string[]>(() => {
    const locale = this.lang.lang() === 'es' ? 'es-CL' : 'en-US';
    const fmt = new Intl.DateTimeFormat(locale, { month: 'short' });
    return this.usageHistory().map((point) => fmt.format(this.parseMonth(point.month)));
  });

  /** Confirmaciones COBRADAS por mes: dos series reales (email y WhatsApp), números planos. */
  readonly consumptionData = computed<BillingChartData>(() => ({
    labels: this.consumptionLabels(),
    datasets: [
      {
        label: this.lang.t('billing.usage.email'),
        data: this.usageHistory().map((point) => this.consumedOrGap(point.month, point.email)),
        fill: false,
        borderColor: PRIMARY_COLOR,
        backgroundColor: hexToRgba(PRIMARY_COLOR, 0.1),
        tension: 0.4,
      },
      {
        label: this.lang.t('billing.usage.whatsapp'),
        data: this.usageHistory().map((point) => this.consumedOrGap(point.month, point.whatsapp)),
        fill: false,
        borderColor: GREEN_COLOR,
        backgroundColor: hexToRgba(GREEN_COLOR, 0.1),
        tension: 0.4,
      },
    ],
  }));

  /** Primer mes con registro de consumo; null si el payload no lo declara. */
  private readonly coverageStart = computed(() => this.store.usageHistory()?.coverage_start ?? null);

  /**
   * Valor a dibujar: `null` (hueco) para los meses anteriores al inicio de la
   * cobertura. El ledger nace con la medición, así que un 0 previo significa «sin
   * registro», no «cero consumo».
   */
  private consumedOrGap(month: string, value: number): number | null {
    const start = this.coverageStart();
    return start && month < start ? null : value;
  }

  /** Aviso del tramo sin datos, o vacío si toda la ventana está cubierta. */
  readonly coverageGapLabel = computed(() => {
    const start = this.coverageStart();
    if (!start || !this.usageHistory().some((point) => point.month < start)) return '';
    return this.lang.t('billing.consumption_coverage_gap', { month: this.fmtMonthIso(start) });
  });

  /** Mes ISO ("YYYY-MM") a etiqueta corta con año (ej. "may 2026"). */
  private fmtMonthIso(iso: string): string {
    const locale = this.lang.lang() === 'es' ? 'es-CL' : 'en-US';
    return new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' })
      .format(this.parseMonth(iso))
      .replace('.', '');
  }

  /** Pie atenuado: cupo mensual vigente por canal. Lo manda la propia serie
   *  (`data.limit`); si no viene, cae al cacheado de `GET /subscription/usage`. */
  readonly consumptionLimitsLabel = computed(() => {
    const fromSeries = this.store.usageHistory()?.limit;
    if (fromSeries) {
      const email = this.fmtCount(fromSeries.email);
      const whatsapp = this.fmtCount(fromSeries.whatsapp);
      return `${this.lang.t('billing.usage.email')} ${email}` + ` · ${this.lang.t('billing.usage.whatsapp')} ${whatsapp}`;
    }
    const confirmations = this.usage()?.confirmations;
    if (!confirmations) return '';
    return (
      `${this.lang.t('billing.usage.email')} ${this.fmtCount(confirmations.email.limit)}` +
      ` · ${this.lang.t('billing.usage.whatsapp')} ${this.fmtCount(confirmations.whatsapp.limit)}`
    );
  });

  /** `YYYY-MM` → día 1 en hora local (con `new Date('YYYY-MM')` el mes se corre en TZ negativas). */
  private parseMonth(month: string): Date {
    const [year, monthIndex] = month.split('-').map(Number);
    return new Date(year, monthIndex - 1, 1);
  }

  readonly lineOptions: BillingChartOptions = {
    responsive: true,
    resizeDelay: 0,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'bottom',
        labels: { boxWidth: 12, boxHeight: 12, padding: 14, font: { size: 11 } },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 8 },
      },
      y: {
        beginAtZero: true,
        ticks: { maxTicksLimit: 6, precision: 0 },
      },
    },
  };

  // ── Helpers de uso (pct / estado / hint) ───────────────────────────────────
  price(value: number | null | undefined): string {
    return formatCLP(value ?? 0);
  }

  /** Exceso formateado para el aviso (usado > tope). */
  fmtOverflow(metric: UsageMetric): string {
    return this.fmtCount(Math.max(0, metric.used - metric.limit));
  }

  /**
   * Porcentaje para el chip: el REAL, sin recortar. Con `current > limit` (cuenta
   * que quedó por encima de un tope que bajó) puede pasar de 100; ocultarlo sería
   * mentir sobre cuánto se excede.
   */
  usagePercent(metric: UsageMetric): number {
    if (!metric.limit) return 0;
    return Math.round((metric.used / metric.limit) * 100);
  }

  /** Porcentaje para la barra: recortado a 0..100 para que no desborde el riel. */
  pctOf(metric: UsageMetric): number {
    return Math.min(100, Math.max(0, this.usagePercent(metric)));
  }

  /** La cuenta está por encima del tope (no puede sumar más, pero conserva lo que tiene). */
  isOverLimit(metric: UsageMetric): boolean {
    return metric.limit > 0 && metric.used > metric.limit;
  }

  /** True cuando la métrica ya consumió el total permitido (sin cupo restante). */
  isAtLimit(metric: UsageMetric): boolean {
    return metric.limit > 0 && metric.used >= metric.limit;
  }

  usageStatus(metric: UsageMetric): UsageStatus {
    // Por encima del tope siempre es danger, sin importar el porcentaje recortado.
    if (this.isOverLimit(metric)) return 'danger';
    const pct = this.pctOf(metric);
    if (pct > 90) return 'danger';
    if (pct >= 70) return 'warning';
    return 'success';
  }

  usageChipClass(metric: UsageMetric): string {
    return `bw-chip--${this.usageStatus(metric)}`;
  }

  /** Texto de ayuda de cada métrica; los parámetros se interpolan en el i18n. */
  /** Alcance del cupo en palabras (cuenta vs sucursal); vacío si no aplica. */
  usageScope(metric: UsageMetric): string {
    if (!metric.scopeKey) return '';
    return this.lang.t(metric.scopeKey, metric.scopeParams);
  }

  /** Cupos del plan: los cuatro ejes que consume la cuenta (artboard 01, tarjeta única). */
  readonly quotaMetrics = computed(() =>
    this.usageMetrics().filter((metric) =>
      (['tenants', 'users', 'professionals', 'locations'] as UsageMetricKey[]).includes(metric.key),
    ),
  );

  /** Confirmaciones del período: son consumo, no cupo de plan, y viven aparte. */
  readonly confirmationMetrics = computed(() =>
    this.usageMetrics().filter((metric) =>
      (['email', 'whatsapp'] as UsageMetricKey[]).includes(metric.key),
    ),
  );

  usageHint(metric: UsageMetric): string {
    // Por encima del tope el «restante» sería negativo: se informa el exceso.
    if (this.isOverLimit(metric)) {
      return this.lang.t('billing.usage.over_limit', { n: this.fmtCount(metric.used - metric.limit) });
    }
    return this.lang.t(metric.hintKey, metric.hintParams);
  }

  statusColor(metric: UsageMetric): string {
    return STATUS_COLOR[this.usageStatus(metric)];
  }

  /** Botón "Facturas": navega al historial de facturación. */
  goToHistory(): void {
    this.router.navigate(['/admin/facturacion/historial']);
  }

  /** CTA "Mejora tu plan" → administrar plan. */
  goToPlans(): void {
    this.router.navigate(['/admin/planes/administrar']);
  }
}
