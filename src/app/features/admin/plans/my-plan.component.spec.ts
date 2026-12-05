import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { MyPlanComponent } from './my-plan.component';
import { SubscriptionStore } from '@core/stores/subscription.store';
import type { LastPayment, Subscription } from '@models';

function makeFailedPayment(overrides: Partial<LastPayment> = {}): LastPayment {
  return {
    id: 12,
    kind: 'recurring',
    status: 'failed',
    failure_code: 'rejection',
    paid_at: null,
    amount_clp: 19990,
    ...overrides,
  };
}

function makeSubscription(): Subscription {
  return {
    id: 9,
    status: 'active',
    plan: {
      id: 3,
      slug: 'premium',
      name: 'Premium',
      billing_interval: 'month',
      price_clp: 51990,
      max_tenants: 5,
      max_profesionales: 3,
      max_locations: 3,
      max_users: 12,
      email_monthly_limit: 2500,
      whatsapp_monthly_limit: 800,
    },
    scheduled_plan: null,
    cancel_at_period_end: false,
    current_period_start: '2026-10-01T00:00:00Z',
    current_period_end: '2026-10-31T00:00:00Z',
    next_billing_at: '2026-11-01T00:00:00Z',
    activated_at: null,
    paused_at: null,
    cancelled_at: null,
    addons: [
      { type: 'whatsapp', quantity: 2, credits_per_pack: 50, price_clp: 10_000 },
    ],
    addons_total_clp: 10_000,
    total_price_clp: 61_990,
    addon_catalog: [],
  };
}

describe('MyPlanComponent — Mi plan (read-only)', () => {
  let subscription: ReturnType<typeof signal<Subscription | null>>;
  let lastPayment: ReturnType<typeof signal<LastPayment | null>>;
  let loadSubscription: ReturnType<typeof vi.fn>;
  let checkout: ReturnType<typeof vi.fn>;
  let router: { navigate: ReturnType<typeof vi.fn> };
  let component: MyPlanComponent;
  let fixture: ComponentFixture<MyPlanComponent>;

  /**
   * El mock de checkout imita al store real: en éxito parchea la señal de la
   * suscripción con la respuesta canónica (pending→active).
   */
  function setup(
    sub: Subscription | null,
    opts: {
      checkoutResult?: Subscription;
      checkoutError?: unknown;
      payment?: LastPayment | null;
    } = {},
  ): void {
    subscription = signal<Subscription | null>(sub);
    lastPayment = signal<LastPayment | null>(opts.payment ?? null);
    loadSubscription = vi.fn();
    router = { navigate: vi.fn() };
    // El mock imita al store: tras el intento relee /subscription (status + last_payment).
    checkout = vi.fn(() => {
      if (opts.checkoutError) return throwError(() => opts.checkoutError);
      subscription.set(opts.checkoutResult ?? makeSubscription());
      lastPayment.set({ ...makeFailedPayment({ status: 'succeeded', failure_code: null, paid_at: '2026-11-28T00:00:00Z' }) });
      return of(undefined);
    });

    TestBed.configureTestingModule({
      imports: [MyPlanComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: SubscriptionStore,
          useValue: {
            subscription,
            lastPayment,
            loading: signal({ subscription: false, plans: false, usage: false }),
            loadSubscription,
            checkout,
          },
        },
        { provide: Router, useValue: router },
      ],
    });

    fixture = TestBed.createComponent(MyPlanComponent);
    component = fixture.componentInstance;
    // detectChanges dispara ngOnInit una sola vez (el componente lo implementa).
    fixture.detectChanges();
  }

  it('loads the subscription once and exposes plan price and total', () => {
    setup(makeSubscription());

    expect(loadSubscription).toHaveBeenCalledTimes(1);
    expect(component.planName()).toBe('Premium');
    expect(component.planPrice()).toBe(51_990);
    expect(component.totalPrice()).toBe(61_990);
    expect(component.addonsTotal()).toBe(10_000);
  });

  it('suffixes the price by the real billing interval', () => {
    setup(makeSubscription());
    expect(component.intervalSuffix()).toBe('/mes');

    const yearly = makeSubscription();
    yearly.plan!.billing_interval = 'year';
    subscription.set(yearly);
    expect(component.intervalSuffix()).toBe('/año');
  });

  it('formats the next billing date from next_billing_at', () => {
    setup(makeSubscription());
    expect(component.nextBillingDate()).toContain('2026');
  });

  it('labels add-ons by channel and total credits', () => {
    setup(makeSubscription());
    const label = component.addonLabel(component.addons()[0]);
    expect(label).toContain('WhatsApp');
    expect(label).toContain('100');
  });

  it('navigates to the manage route', () => {
    setup(makeSubscription());

    component.goToManage();
    expect(router.navigate).toHaveBeenCalledWith(['/admin/planes/administrar']);
  });

  it('reports no current plan when there is no live subscription', () => {
    setup(null);

    expect(component.currentPlan()).toBeNull();
    expect(component.planName()).toBe('');
    expect(component.planPrice()).toBe(0);
  });

  // ── Primer cobro pendiente (S15) ────────────────────────────────────────────

  it('offers no retry while the charge was not attempted yet (last_payment null)', () => {
    const pending = makeSubscription();
    pending.status = 'pending';
    setup(pending, { payment: null });

    expect(component.isPending()).toBe(true);
    expect(component.chargeFailed()).toBe(false);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.pending-charge')).toBeTruthy();
    expect(el.textContent).toContain(component.lang.t('plans.pending_awaiting'));
    // Nada que reintentar todavía: sin CTA de cobro.
    expect(el.textContent).not.toContain(component.lang.t('plans.pending_cta'));
  });

  it('shows the retry CTA and the mapped provider reason when the charge was declined', () => {
    const pending = makeSubscription();
    pending.status = 'pending';
    setup(pending, { payment: makeFailedPayment() });

    expect(component.chargeFailed()).toBe(true);
    expect(component.failureCode()).toBe('rejection');
    expect(component.failureMessageKey()).toBe('plans.pending_reason.rejection');
    // Código mapeado: el mensaje ya lo explica, no se muestra el enum crudo.
    expect(component.showRawFailureCode()).toBe(false);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain(component.lang.t('plans.pending_cta'));
    expect(el.textContent).toContain(component.lang.t('plans.pending_reason.rejection'));
    expect(el.textContent).not.toContain('rejection');
    expect(el.textContent).toContain(component.lang.t('plans.pending_history'));
  });

  // Catálogo completo del enum ProviderErrorCategory del BE.
  const codeCases = [
    ['rejection', 'plans.pending_reason.rejection'],
    ['invalid_method', 'plans.pending_reason.invalid_method'],
    ['invalid_reference', 'plans.pending_reason.invalid_reference'],
    ['amount_limit', 'plans.pending_reason.amount_limit'],
    ['daily_count_limit', 'plans.pending_reason.daily_count_limit'],
    ['technical_error', 'plans.pending_reason.technical_error'],
    ['timeout', 'plans.pending_reason.timeout'],
    ['unknown', 'plans.pending_reason.unknown'],
  ] as const;

  it.each(codeCases)('maps the documented failure_code %s to its own copy', (code, key) => {
    const pending = makeSubscription();
    pending.status = 'pending';
    setup(pending, { payment: makeFailedPayment({ failure_code: code }) });

    expect(component.failureMessageKey()).toBe(key);
    expect(component.showRawFailureCode()).toBe(false);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(component.lang.t(key));
  });

  it('falls back to generic copy and shows the raw code for an undocumented one', () => {
    const pending = makeSubscription();
    pending.status = 'pending';
    setup(pending, { payment: makeFailedPayment({ failure_code: 'weird_code' }) });

    expect(component.failureMessageKey()).toBe('plans.pending_reason.generic');
    expect(component.showRawFailureCode()).toBe(true);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('weird_code');
  });

  it('hides the banner for an active subscription: pending is the only trigger', () => {
    setup(makeSubscription());

    expect(component.isPending()).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('.pending-charge')).toBeNull();
  });

  it('retries the first-month charge through the store when the CTA is used', () => {
    const pending = makeSubscription();
    pending.status = 'pending';
    setup(pending, { payment: makeFailedPayment() });

    component.retryCheckout();

    expect(checkout).toHaveBeenCalledTimes(1);
    expect(component.checkingOut()).toBe(false);
  });

  it('drops the banner once the retried charge activates the subscription', () => {
    const pending = makeSubscription();
    pending.status = 'pending';
    setup(pending, { payment: makeFailedPayment(), checkoutResult: makeSubscription() });

    expect((fixture.nativeElement as HTMLElement).querySelector('.pending-charge')).toBeTruthy();

    component.retryCheckout();
    fixture.detectChanges();

    expect(component.isPending()).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('.pending-charge')).toBeNull();
  });

  const errorCases = [
    [402, 'plans.checkout.rejected'],
    [404, 'plans.checkout.no_subscription'],
    [403, 'plans.checkout.no_role'],
    [503, 'plans.checkout.provider_down'],
    [500, 'plans.checkout.failed'],
  ] as const;

  it.each(errorCases)('maps a %s checkout error to its own copy', (status, key) => {
    const pending = makeSubscription();
    pending.status = 'pending';
    setup(pending, { payment: makeFailedPayment(), checkoutError: { status } });

    component.retryCheckout();
    fixture.detectChanges();

    expect(component.checkoutError()).toBe(true);
    expect(component.checkoutErrorKey()).toBe(key);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(component.lang.t(key));
  });

  it('keeps the subscription pending after a declined retry', () => {
    const pending = makeSubscription();
    pending.status = 'pending';
    setup(pending, { payment: makeFailedPayment(), checkoutError: { status: 402 } });

    component.retryCheckout();
    fixture.detectChanges();

    expect(component.isPending()).toBe(true);
    expect((fixture.nativeElement as HTMLElement).querySelector('.pending-charge')).toBeTruthy();
  });

  // ── Desglose neto + IVA (#16) ──────────────────────────────────────────────

  /** Suscripción con el desglose aditivo que exponen `PlanResource`/`SubscriptionResource`. */
  function withTaxBreakdown(): Subscription {
    const sub = makeSubscription();
    sub.plan = { ...sub.plan!, net_clp: 43_689, tax_clp: 8_301, tax_rate: 0.19 };
    sub.addons = [
      { type: 'whatsapp', quantity: 2, credits_per_pack: 50, price_clp: 10_000, net_clp: 8_403, tax_clp: 1_597 },
    ];
    sub.addons_total_clp = 10_000;
    sub.addons_total_net_clp = 8_403;
    sub.addons_total_tax_clp = 1_597;
    sub.total_price_clp = 61_990;
    sub.total_net_clp = 52_092;
    sub.total_tax_clp = 9_898;
    return sub;
  }

  it('exposes the net amounts and the real IVA from the contract fields', () => {
    setup(withTaxBreakdown());

    expect(component.planNet()).toBe(43_689);
    expect(component.addonsNet()).toBe(8_403);
    expect(component.totalTax()).toBe(9_898);
    expect(component.addonNet(component.addons()[0])).toBe(8_403);
  });

  it('renders the plan receipt with one net row per add-on and the IVA row', () => {
    setup(withTaxBreakdown());
    const el = fixture.nativeElement as HTMLElement;
    const receipt = el.querySelector('.plan-detail');

    expect(receipt).toBeTruthy();
    expect(el.textContent).toContain(component.lang.t('plans.detail_title'));
    // Plan + un add-on + impuestos: una fila por concepto, nunca un agregado.
    expect(el.querySelectorAll('.plan-detail__row')).toHaveLength(3);
    expect(receipt!.textContent).toContain(component.price(43_689));
    expect(receipt!.textContent).toContain(component.price(8_403));
    expect(receipt!.textContent).toContain(component.lang.t('plans.breakdown.taxes'));
    expect(receipt!.textContent).toContain(component.price(9_898));
  });

  it('keeps the gross total as the big amount and inside the blue box', () => {
    setup(withTaxBreakdown());
    const el = fixture.nativeElement as HTMLElement;

    expect(component.totalPrice()).toBe(61_990);
    expect(el.querySelector('.plan-card__amount')!.textContent).toContain(component.price(61_990));
    expect(el.querySelector('.next-billing__total')!.textContent).toContain(component.price(61_990));
  });

  it('falls back to the gross amounts when the payload has no tax breakdown', () => {
    setup(makeSubscription());

    expect(component.planNet()).toBe(51_990);
    expect(component.addonsNet()).toBe(10_000);
    expect(component.addonNet(component.addons()[0])).toBe(10_000);
    expect(component.totalTax()).toBe(0);
  });

  /**
   * Sin plan no hay nada que leer: el estado vacío tiene que ofrecer la salida
   * real (el catálogo), porque la pantalla de sólo lectura no resuelve nada y
   * antes se quedaba con el esqueleto para siempre.
   */
  it('offers the catalog as the way out when the account has no plan', () => {
    setup(null);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.my-plan__empty')).toBeTruthy();
    expect(el.querySelector('.my-plan__skeleton')).toBeNull();
    expect(el.textContent).toContain(component.lang.t('plans.no_current'));

    const cta = el.querySelector('.my-plan__empty button') as HTMLButtonElement;
    expect(cta).toBeTruthy();
    expect(cta.textContent).toContain(component.lang.t('plans.no_current_cta'));

    cta.click();
    expect(router.navigate).toHaveBeenCalledWith(['/admin/planes/administrar']);
  });
});
