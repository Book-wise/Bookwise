import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { PlansComponent } from './plans.component';
import { MessageService } from 'primeng/api';
import { LanguageService } from '@services/language.service';
import { ES } from '@i18n/es';
import { EN } from '@i18n/en';
import { formatCLP } from '@shared/config/currency.config';
import { SubscriptionStore } from '@core/stores/subscription.store';
import { SubscriptionApiService } from '@services/api/subscription-api.service';
import {
  isDeactivateOwnerNotAllowed,
  isPlanChangeRequiresDeactivation,
  planDeactivationPayload,
} from '@services/api/subscription-api.service';
import { HttpErrorService } from '@services/http-error.service';
import { environment } from '@env/environment';
import type {
  FeatureAddon,
  FeatureAddonOffer,
  PlanCatalogGroup,
  PlanChangeBody,
  PlanChangeRequiresDeactivation,
  PlanChangeResponse,
  Subscription,
  UsageData,
} from '@models';

/** Un negocio: único caso en que la desactivación de profesionales es segura. */
const usageFixture: UsageData = {
  account_id: 5,
  account_reference: 'BW-ZA86KC',
  plan: { slug: 'premium', billing_interval: 'month' },
  tenants: { limit: 5, current: 1 },
  users: { limit: 12, current: 7 },
  businesses: [
    { tenant_id: 2, professionals: { limit: 3, current: 5 }, locations: { limit: 3, current: 1 } },
  ],
  confirmations: {
    email: { limit: 2500, consumed: 0, remaining: 2500, period_start: null, period_end: null, pack_credit: 0, by_tenant: [] },
    whatsapp: { limit: 800, consumed: 0, remaining: 800, period_start: null, period_end: null, pack_credit: 0, by_tenant: [] },
  },
} as unknown as UsageData;

/** Catálogo mínimo: dos slugs, cada uno con su fila mensual y anual. */
const catalog: PlanCatalogGroup[] = [
  {
    slug: 'premium',
    name: 'Premium',
    display_order: 3,
    plans: [
      { billing_interval: 'month', price_clp: 51990, max_tenants: 5, max_profesionales: 3, max_locations: 3, max_users: 12, email_monthly_limit: 2500, whatsapp_monthly_limit: 800 },
      { billing_interval: 'year', price_clp: 519900, max_tenants: 5, max_profesionales: 3, max_locations: 3, max_users: 12, email_monthly_limit: 2500, whatsapp_monthly_limit: 800 },
    ],
  },
  {
    slug: 'pro',
    name: 'Pro',
    display_order: 4,
    plans: [
      { billing_interval: 'month', price_clp: 228990, max_tenants: 10, max_profesionales: 5, max_locations: 5, max_users: 25, email_monthly_limit: 6000, whatsapp_monthly_limit: 2000 },
      { billing_interval: 'year', price_clp: 2289900, max_tenants: 10, max_profesionales: 5, max_locations: 5, max_users: 25, email_monthly_limit: 6000, whatsapp_monthly_limit: 2000 },
    ],
  },
];

function makeSubscription(interval: 'month' | 'year', slug = 'premium'): Subscription {
  const group = catalog.find((g) => g.slug === slug)!;
  const entry = group.plans.find((p) => p.billing_interval === interval)!;
  return {
    id: 1,
    status: 'active',
    plan: {
      id: 1,
      slug: group.slug,
      name: group.name,
      billing_interval: interval,
      price_clp: entry.price_clp,
      max_tenants: entry.max_tenants,
      max_profesionales: entry.max_profesionales,
      max_locations: entry.max_locations,
      max_users: entry.max_users,
      email_monthly_limit: entry.email_monthly_limit,
      whatsapp_monthly_limit: entry.whatsapp_monthly_limit,
    },
    scheduled_plan: null,
    cancel_at_period_end: false,
    current_period_start: '2026-10-01T00:00:00Z',
    current_period_end: '2026-10-31T00:00:00Z',
    next_billing_at: '2026-11-01T00:00:00Z',
    activated_at: null,
    paused_at: null,
    cancelled_at: null,
    addons: [],
    addons_total_clp: 0,
    total_price_clp: entry.price_clp,
  };
}

describe('PlansComponent — current plan detection', () => {
  let subscription: ReturnType<typeof signal<Subscription | null>>;
  let setAddon: ReturnType<typeof vi.fn>;
  let component: PlansComponent;

  function setup(sub: Subscription | null): void {
    subscription = signal<Subscription | null>(sub);
    setAddon = vi.fn(() => of({ data: sub }));

    TestBed.configureTestingModule({
      imports: [PlansComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: SubscriptionStore,
          useValue: {
            plans: signal(catalog),
            loading: signal({ plans: false, subscription: false, usage: false }),
            subscription,
            error: signal({ plans: null, subscription: null, usage: null }),
            loadPlans: vi.fn(),
            loadSubscription: vi.fn(),
            setAddon,
          },
        },
        { provide: SubscriptionApiService, useValue: { changePlan: vi.fn(() => of({ data: sub })) } },
        { provide: HttpErrorService, useValue: { handle: vi.fn() } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        { provide: Router, useValue: { navigate: vi.fn() } },
      ],
    });

    component = TestBed.createComponent(PlansComponent).componentInstance;
    component.ngOnInit();
  }

  const premium = () => catalog.find((g) => g.slug === 'premium')!;
  const pro = () => catalog.find((g) => g.slug === 'pro')!;

  it('marks the plan as current only when slug AND interval match', () => {
    setup(makeSubscription('month'));

    // Arranca en la modalidad del plan actual (mensual).
    expect(component.interval()).toBe('month');
    expect(component.isCurrent(premium())).toBe(true);
  });

  it('does NOT mark the same plan as current on the annual tab (it is a discounted offer)', () => {
    setup(makeSubscription('month'));

    component.setInterval('year');

    // Mismo slug, distinto intervalo → no es el plan actual.
    expect(component.isCurrent(premium())).toBe(false);
  });

  it('marks the annual plan as current when the account pays annually', () => {
    setup(makeSubscription('year'));

    expect(component.interval()).toBe('year');
    expect(component.isCurrent(premium())).toBe(true);

    // Y deja de serlo al mirar la pestaña mensual (viceversa).
    component.setInterval('month');
    expect(component.isCurrent(premium())).toBe(false);
  });

  it('never marks a different slug as current', () => {
    setup(makeSubscription('month'));

    expect(component.isCurrent(pro())).toBe(false);
  });

  it('preselects the current plan radio when the user has not chosen yet', () => {
    setup(makeSubscription('month'));

    // Sin elección explícita, el radio nace marcado en el plan actual.
    expect(component.selectedSlug()).toBeNull();
    expect(component.isSelected(premium())).toBe(true);
    expect(component.isSelected(pro())).toBe(false);
  });

  it('lets an explicit selection override the preselected current plan', () => {
    setup(makeSubscription('month'));

    component.selectPlan(pro());

    expect(component.isSelected(pro())).toBe(true);
    expect(component.isSelected(premium())).toBe(false);
  });

  it('does not preselect anything on the other interval (the account has a single plan)', () => {
    // La cuenta paga MENSUAL: en la pestaña anual no hay plan marcado.
    setup(makeSubscription('month'));
    expect(component.isSelected(premium())).toBe(true);

    component.setInterval('year');

    expect(component.isSelected(premium())).toBe(false);
    expect(component.isSelected(pro())).toBe(false);
  });

  it('opens on the interval the account actually pays and marks its plan there', () => {
    // La cuenta paga ANUAL: arranca en esa pestaña, con su plan marcado.
    setup(makeSubscription('year'));

    expect(component.interval()).toBe('year');
    expect(component.isSelected(premium())).toBe(true);

    // Y en la mensual no queda nada seleccionado.
    component.setInterval('month');
    expect(component.isSelected(premium())).toBe(false);
  });

  it('has no current plan when there is no live subscription', () => {
    setup(null);

    expect(component.isCurrent(premium())).toBe(false);
    expect(component.isCurrent(pro())).toBe(false);
  });

  // ── Add-ons ─────────────────────────────────────────────────────────────
  it('respects the lower bound of the pack stepper', () => {
    setup(makeSubscription('month'));

    // Sin add-ons contratados, el stepper arranca en 0 y no puede bajar.
    expect(component.quantityFor('whatsapp')).toBe(0);
    component.changeQuantity('whatsapp', -1);

    expect(component.quantityFor('whatsapp')).toBe(0);
    expect(component.hasDraftChanges()).toBe(false);
    expect(setAddon).not.toHaveBeenCalled();
  });

  it('counts contract add-on credits on top of the plan limit', () => {
    const sub = makeSubscription('month');
    // 2 packs de WhatsApp × 50 créditos = 100 extra sobre el límite del plan (800).
    sub.addons = [{ type: 'whatsapp', quantity: 2, credits_per_pack: 50, price_clp: 10_000 }];
    setup(sub);

    expect(component.quantityFor('whatsapp')).toBe(2);
    expect(component.creditsFor('whatsapp')).toBe(800 + 100);
    // El canal sin add-ons queda en su límite base.
    expect(component.creditsFor('email')).toBe(2500);
  });

  it('exposes the add-on catalog offered by the backend', () => {
    const sub = makeSubscription('month');
    sub.addon_catalog = [
      { type: 'email', credits_per_pack: 50, price_clp: 3000 },
      { type: 'whatsapp', credits_per_pack: 50, price_clp: 5000 },
    ];
    setup(sub);

    expect(component.addonCatalog().map((a) => a.type)).toEqual(['email', 'whatsapp']);
  });
});

/** Catálogo de packs del backend (precio unitario por pack de 50 créditos). */
function withAddonCatalog(sub: Subscription): Subscription {
  sub.addon_catalog = [
    { type: 'email', credits_per_pack: 50, price_clp: 3000 },
    { type: 'whatsapp', credits_per_pack: 50, price_clp: 5000 },
  ];
  return sub;
}

/**
 * Monta el componente con un store mockeado. `onSetAddon` permite simular
 * fallos de la API en el flujo de confirmación.
 */
function mountPlans(
  sub: Subscription | null,
  onSetAddon: (type: string, quantity: number) => Observable<{ data: Subscription }> = () =>
    of({ data: sub as Subscription }),
  onInvalidateSubscription: () => void = () => {},
  onChangePlan: (body: PlanChangeBody) => Observable<PlanChangeResponse> = () =>
    of({ data: sub as Subscription }),
  usage: UsageData | null = usageFixture,
): {
  usageSignal: ReturnType<typeof signal<UsageData | null>>;
  component: PlansComponent;
  setAddon: ReturnType<typeof vi.fn>;
  changePlan: ReturnType<typeof vi.fn>;
  httpError: { handle: ReturnType<typeof vi.fn> };
  invalidateSubscription: ReturnType<typeof vi.fn>;
  invalidateUsage: ReturnType<typeof vi.fn>;
  router: { navigate: ReturnType<typeof vi.fn> };
  fixture: ComponentFixture<PlansComponent>;
} {
  const setAddon = vi.fn(onSetAddon);
  const changePlan = vi.fn(onChangePlan);
  const httpError = { handle: vi.fn() };
  const invalidateSubscription = vi.fn(onInvalidateSubscription);
  const invalidateUsage = vi.fn();
  const router = { navigate: vi.fn() };
  const usageSignal = signal<UsageData | null>(usage);

  TestBed.configureTestingModule({
    imports: [PlansComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: SubscriptionStore,
        useValue: {
          plans: signal(catalog),
          loading: signal({ plans: false, subscription: false, usage: false }),
          subscription: signal<Subscription | null>(sub),
          error: signal({ plans: null, subscription: null, usage: null }),
          usage: usageSignal,
          loadPlans: vi.fn(),
          loadSubscription: vi.fn(),
          setAddon,
          invalidateSubscription,
          invalidateUsage,
        },
      },
      { provide: SubscriptionApiService, useValue: { changePlan } },
      { provide: HttpErrorService, useValue: httpError },
      { provide: MessageService, useValue: { add: vi.fn() } },
      { provide: Router, useValue: router },
    ],
  });

  const fixture = TestBed.createComponent(PlansComponent);
  const component = fixture.componentInstance;
  component.ngOnInit();
  return {
    component,
    fixture,
    setAddon,
    changePlan,
    httpError,
    invalidateSubscription,
    invalidateUsage,
    router,
    usageSignal,
  };
}

describe('PlansComponent — borrador de add-ons (barra flotante)', () => {
  it('accumulates pack changes in a draft without writing to the API', () => {
    const { component, setAddon } = mountPlans(withAddonCatalog(makeSubscription('month')));

    expect(component.hasDraftChanges()).toBe(false);

    component.changeQuantity('whatsapp', 1);

    // Nada se persiste hasta confirmar.
    expect(setAddon).not.toHaveBeenCalled();
    expect(component.quantityFor('whatsapp')).toBe(1);
    expect(component.pendingAddons()).toEqual([{ type: 'whatsapp', from: 0, to: 1 }]);
    expect(component.hasDraftChanges()).toBe(true);
    // Los créditos del canal siguen el borrador (800 del plan + 1 pack de 50).
    expect(component.creditsFor('whatsapp')).toBe(850);
  });

  it('stacks draft steps on top of the persisted quantity', () => {
    const sub = withAddonCatalog(makeSubscription('month'));
    sub.addons = [{ type: 'whatsapp', quantity: 2, credits_per_pack: 50, price_clp: 10_000 }];
    const { component } = mountPlans(sub);

    component.changeQuantity('whatsapp', 1);

    expect(component.quantityFor('whatsapp')).toBe(3);
    expect(component.pendingAddons()).toEqual([{ type: 'whatsapp', from: 2, to: 3 }]);
  });

  it('drops the pending change when the quantity returns to the persisted one', () => {
    const sub = withAddonCatalog(makeSubscription('month'));
    sub.addons = [{ type: 'email', quantity: 1, credits_per_pack: 50, price_clp: 3000 }];
    const { component } = mountPlans(sub);

    component.changeQuantity('email', 1);
    expect(component.hasDraftChanges()).toBe(true);

    component.changeQuantity('email', -1);

    expect(component.quantityFor('email')).toBe(1);
    expect(component.pendingAddons()).toEqual([]);
    expect(component.hasDraftChanges()).toBe(false);
  });

  it('cancel discards the draft and writes nothing', () => {
    const { component, setAddon } = mountPlans(withAddonCatalog(makeSubscription('month')));

    component.changeQuantity('whatsapp', 2);
    component.cancelChanges();

    expect(component.quantityFor('whatsapp')).toBe(0);
    expect(component.hasDraftChanges()).toBe(false);
    expect(setAddon).not.toHaveBeenCalled();
  });

  it('confirm applies exactly one PUT per changed channel and clears the draft', () => {
    const sub = withAddonCatalog(makeSubscription('month'));
    sub.addons = [{ type: 'email', quantity: 1, credits_per_pack: 50, price_clp: 3000 }];
    const { component, setAddon } = mountPlans(sub);

    component.changeQuantity('email', 1); // 1 → 2 (canal con cambios)
    component.changeQuantity('whatsapp', 2); // 0 → 2
    component.confirmChanges();

    expect(setAddon).toHaveBeenCalledTimes(2);
    expect(setAddon).toHaveBeenCalledWith('email', 2);
    expect(setAddon).toHaveBeenCalledWith('whatsapp', 2);
    expect(component.hasDraftChanges()).toBe(false);
    expect(component.confirming()).toBe(false);
  });

  it('keeps a failed channel pending and stops before the remaining ones', () => {
    const sub = withAddonCatalog(makeSubscription('month'));
    let calls = 0;
    const { component, setAddon, httpError } = mountPlans(sub, () => {
      calls += 1;
      return calls === 1 ? throwError(() => new Error('boom')) : of({ data: sub });
    });

    component.changeQuantity('email', 1);
    component.changeQuantity('whatsapp', 1);
    component.confirmChanges();

    // Corta en el primer fallo: no sigue escribiendo el resto.
    expect(setAddon).toHaveBeenCalledTimes(1);
    expect(component.confirming()).toBe(false);
    expect(httpError.handle).toHaveBeenCalled();
    // Ambos cambios siguen en el borrador para reintentar.
    expect(component.pendingAddons().map((p) => p.type)).toEqual(['email', 'whatsapp']);
  });

  it('reflects the draft in the summary total', () => {
    const { component } = mountPlans(withAddonCatalog(makeSubscription('month')));

    // Premium mensual $51.990 sin add-ons.
    expect(component.addonsSubtotal()).toBe(0);
    expect(component.draftTotal()).toBe(51_990);

    component.changeQuantity('whatsapp', 1);

    expect(component.addonsSubtotal()).toBe(5000);
    expect(component.draftTotal()).toBe(56_990);

    component.cancelChanges();

    expect(component.draftTotal()).toBe(51_990);
  });
});

describe('PlansComponent — seguridad de cobro del borrador', () => {
  it('shows the server canonical total while there is no draft', () => {
    const sub = withAddonCatalog(makeSubscription('month'));
    // El servidor manda un total que NO coincide con el cálculo local de packs
    // (p. ej. porque cambió el precio del plan): sin borrador manda el servidor.
    sub.total_price_clp = 61_000;
    const { component } = mountPlans(sub);

    expect(component.hasDraftChanges()).toBe(false);
    expect(component.draftTotal()).toBe(61_000);

    // Con borrador, el total es el del borrador (estimación del período).
    component.changeQuantity('whatsapp', 1);
    expect(component.draftTotal()).toBe(56_990);
  });

  it('re-syncs the subscription after a failed confirm so the UI never lies', () => {
    const sub = withAddonCatalog(makeSubscription('month'));
    const invalidateSubscription = vi.fn();
    const { component } = mountPlans(
      sub,
      () => throwError(() => new Error('boom')),
      invalidateSubscription,
    );

    component.changeQuantity('whatsapp', 1);
    component.confirmChanges();

    // La verdad la tiene el servidor: se vuelve a pedir la suscripción.
    expect(invalidateSubscription).toHaveBeenCalledTimes(1);
    // Y el cambio sigue pendiente para reintentar.
    expect(component.pendingAddons().map((p) => p.type)).toEqual(['whatsapp']);
  });
});

describe('PlansComponent — desglose neto + IVA del «?» (#16)', () => {
  /** Suscripción con el desglose aditivo que exponen `PlanResource`/`SubscriptionResource`. */
  function withTaxBreakdown(): Subscription {
    const sub = makeSubscription('month');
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

  it('breaks the live subscription down into plan, add-ons, IVA and total due', () => {
    const { component } = mountPlans(withTaxBreakdown());

    expect(component.breakdownPlanNet()).toBe(43_689);
    // Un add-on contratado = una fila propia, en neto.
    expect(component.breakdownAddons()).toEqual([{ type: 'whatsapp', credits: 100, net: 8_403 }]);
    expect(component.breakdownTax()).toBe(9_898);
    expect(component.breakdownTotal()).toBe(61_990);
  });

  it('falls back to the gross amounts when the payload has no tax breakdown', () => {
    const { component } = mountPlans(makeSubscription('month'));

    expect(component.breakdownPlanNet()).toBe(51_990);
    expect(component.breakdownAddons()).toEqual([]);
    expect(component.breakdownTax()).toBe(0);
    expect(component.breakdownTotal()).toBe(51_990);
  });

  it('offers the breakdown from a question mark next to the current plan name', () => {
    mountPlans(withTaxBreakdown());
    const fixture = TestBed.createComponent(PlansComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.summary__help')).toBeTruthy();
  });

  it('sends «Ver más detalles» to the my-plan page', () => {
    const { component } = mountPlans(withTaxBreakdown());
    const router = TestBed.inject(Router) as unknown as { navigate: ReturnType<typeof vi.fn> };

    component.goToMyPlan();

    expect(router.navigate).toHaveBeenCalledWith(['/admin/planes']);
  });
});

// ── Cambio de plan con desactivación (T1–T3) ────────────────────────────────

/** Cuerpo REAL del 409 `plan_change_requires_deactivation` (paso 1). */
function makeRequiresPayload(): PlanChangeRequiresDeactivation {
  return {
    error: 'plan_change_requires_deactivation',
    detail: 'Tu plan actual tiene 5 usuarios y el nuevo incluye 3. Elegí a quién mantener activo.',
    target: { slug: 'pro', billing_interval: 'month' },
    requires: {
      users: {
        limit: 3,
        current: 5,
        excess: 2,
        candidates: [
          { user_id: 12, name: 'Ana Pérez', email: 'ana@test.cl', roles: ['admin_general'], is_owner: false, active: true, last_activity: null },
          { user_id: 14, name: 'Bruno Díaz', email: 'bruno@test.cl', roles: ['billing'], is_owner: false, active: true, last_activity: null },
          { user_id: 15, name: 'Carla Soto', email: 'carla@test.cl', roles: ['admin_general'], is_owner: false, active: true, last_activity: null },
        ],
      },
      professionals: {
        limit: 2,
        current: 3,
        excess: 1,
        candidates: [
          { professional_id: 9, tenant_id: 3, tenant_name: 'Kinesilk Centro', name: 'Dra. Rojas', active: true, upcoming_bookings: 0 },
        ],
      },
    },
  };
}

const requiresDeactivation = (): HttpErrorResponse =>
  new HttpErrorResponse({ status: 409, statusText: 'Conflict', error: makeRequiresPayload() });

const ownerNotAllowed = (): HttpErrorResponse =>
  new HttpErrorResponse({
    status: 422,
    statusText: 'Unprocessable Entity',
    error: { error: 'deactivate_owner_not_allowed', detail: 'El owner no se puede desactivar.' },
  });

const primaryTenantNotAllowed = (): HttpErrorResponse =>
  new HttpErrorResponse({
    status: 422,
    statusText: 'Unprocessable Entity',
    error: { error: 'deactivate_primary_tenant_not_allowed', detail: 'El negocio principal no se puede pausar.' },
  });

// El caso que monta el diálogo (p-dialog + jsdom) necesita más que el default bajo
// la suite en paralelo; el resto son aserciones puras. Mismo motivo que
// `vitest.config.ts`.
describe('PlansComponent — cambio de plan con desactivación', { timeout: 30_000 }, () => {
  const premium = () => catalog.find((g) => g.slug === 'premium')!;
  const pro = () => catalog.find((g) => g.slug === 'pro')!;

  it('pide confirmación antes de cambiar el plan: nada se envía hasta confirmar', () => {
    const { component, changePlan } = mountPlans(makeSubscription('month'));
    component.selectPlan(premium());

    component.startPlanChange();
    expect(component.planConfirmVisible()).toBe(true);
    expect(component.planChangeSummary()).toMatchObject({ to: 'Premium' });
    expect(changePlan).not.toHaveBeenCalled();

    component.cancelPlanChange();
    expect(component.planConfirmVisible()).toBe(false);
    expect(changePlan).not.toHaveBeenCalled();

    component.startPlanChange();
    component.confirmPlanChange();
    expect(changePlan).toHaveBeenCalledWith({ slug: 'premium', billing_interval: 'month' });
  });

  it('a 409 opens the deactivation dialog with the payload and does not navigate away', () => {
    const { component, changePlan, router, invalidateSubscription } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => throwError(() => requiresDeactivation()),
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();

    // Paso 1: slug + modalidad, sin `deactivate`.
    expect(changePlan).toHaveBeenCalledTimes(1);
    expect(changePlan).toHaveBeenCalledWith({ slug: 'pro', billing_interval: 'month' });
    // El 409 abre el diálogo con el `requires` del API…
    expect(component.deactivation()).not.toBeNull();
    expect(component.deactivation()!.requires.users.excess).toBe(2);
    expect(component.deactivation()!.requires.professionals.excess).toBe(1);
    expect(component.deactivation()!.target).toEqual({ slug: 'pro', billing_interval: 'month' });
    // …y la pantalla NO se va a facturación ni invalida nada todavía.
    expect(router.navigate).not.toHaveBeenCalled();
    expect(invalidateSubscription).not.toHaveBeenCalled();
  });

  it('blocks the professionals axis when the account has more than one business', () => {
    // Dos negocios: los provider.id son secuencias por base, así que un id plano
    // apagaría al homónimo de la otra sucursal (hallazgo SEVERE A1 del API).
    const twoBusinesses = {
      ...usageFixture,
      businesses: [
        usageFixture.businesses[0],
        { tenant_id: 3, professionals: { limit: 3, current: 2 }, locations: { limit: 3, current: 1 } },
      ],
    } as UsageData;
    const { component, fixture } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => throwError(() => requiresDeactivation()),
      twoBusinesses,
    );

    expect(component.singleBusiness()).toBe(false);

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('bw-plan-deactivation-dialog') as HTMLElement;
    expect(dialog.textContent).toContain(component.lang.t('plans.deactivation.blocked_multi_business'));
    // Ni un checkbox de profesionales disponible.
    expect(dialog.querySelectorAll('.deactivation__axis--professionals .deactivation__checkbox')).toHaveLength(0);
  });

  it('assumes the professionals axis is unsafe when the usage payload has not arrived', () => {
    const { component } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => throwError(() => requiresDeactivation()),
      null,
    );

    // 0 negocios conocidos ≠ 1: se falla del lado seguro.
    expect(component.singleBusiness()).toBe(false);
  });

  it('stops instead of looping when the API repeats the same 409 after a selection', () => {
    const { component } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => throwError(() => requiresDeactivation()),
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    expect(component.deactivation()).not.toBeNull();

    // El usuario elige todo lo que el diálogo le ofreció y el API vuelve con el
    // MISMO 409: reabrir sería un loop sin salida.
    component.onDeactivationConfirmed({ user_ids: [12, 14], professional_ids: [9] });

    expect(component.deactivation()).toBeNull();
    expect(component.changeBlocked()).toBe(component.lang.t('plans.deactivation.blocked_loop'));
  });

  it('shows a generic retry message for a technical plan_change_failed', () => {
    const technical = new HttpErrorResponse({
      status: 409,
      error: { error: 'plan_change_failed', detail: 'SQLSTATE[08006] connection to tenant 3 failed' },
    });
    const { component, httpError } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => throwError(() => technical),
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();

    // Nunca el detalle técnico crudo.
    expect(component.changeBlocked()).toBe(component.lang.t('plans.deactivation.change_failed'));
    expect(component.changeBlocked()).not.toContain('SQLSTATE');
    expect(httpError.handle).not.toHaveBeenCalled();
  });

  it('shows what was deactivated and that nothing was deleted after a successful change', () => {
    // Primer POST 409 (falta selección), segundo 200 (aplicado).
    let call = 0;
    const { component, fixture, changePlan } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => (call++ === 0 ? throwError(() => requiresDeactivation()) : of({ data: makeSubscription('month') })),
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    component.onDeactivationConfirmed({ user_ids: [12], professional_ids: [9] });
    fixture.detectChanges();

    expect(changePlan).toHaveBeenCalledTimes(2); // 409, luego el POST con la selección
    const done = component.confirmation();
    expect(done).not.toBeNull();
    // Los nombres salen de los candidatos que el usuario eligió, no de inventar.
    expect(done!.users.map((user) => user.name)).toEqual(['Ana Pérez']);
    expect(done!.professionals.map((professional) => professional.name)).toEqual(['Dra. Rojas']);

    const dialog = fixture.nativeElement.querySelector('bw-plan-change-confirmation') as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain(component.lang.t('plans.confirmation.kept_title'));
    expect(dialog.textContent).toContain(component.lang.t('plans.confirmation.kept_body'));
    // El dato que más pesa: las reservas futuras. En este fixture el profesional
    // no tiene ninguna, y el diálogo lo dice en vez de inventar un número.
    expect(dialog.textContent).toContain(component.lang.t('plans.confirmation.no_bookings'));
  });

  it('closes the confirmation without touching the change', () => {
    let call = 0;
    const { component, invalidateSubscription } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => (call++ === 0 ? throwError(() => requiresDeactivation()) : of({ data: makeSubscription('month') })),
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    component.onDeactivationConfirmed({ user_ids: [12], professional_ids: [9] });
    component.closeConfirmation();

    expect(component.confirmation()).toBeNull();
    // Cerrar el aviso no repite la mutación.
    expect(invalidateSubscription).toHaveBeenCalledTimes(1);
  });

  it('confirms an upgrade too, with its own copy and no deactivated list', () => {
    // Un cambio que entra en el plan: 200 directo, sin diálogo de desactivación,
    // pero SÍ con confirmación (antes se cerraba en silencio).
    const { component, fixture } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => of({ data: makeSubscription('month') }),
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    fixture.detectChanges();

    expect(component.deactivation()).toBeNull();
    const done = component.confirmation();
    expect(done).not.toBeNull();
    expect(done!.planName).toBe('Pro');
    expect(done!.users).toEqual([]);
    expect(done!.professionals).toEqual([]);
    // No se habla de datos conservados cuando no se desactivó a nadie.
    expect(done!.priceLabel).toContain('$228.990');

    const dialog = fixture.nativeElement.querySelector('bw-plan-change-confirmation') as HTMLElement;
    expect(dialog.textContent).toContain(component.lang.t('plans.confirmation.no_deactivations_title'));
    expect(dialog.textContent).not.toContain(component.lang.t('plans.confirmation.kept_title'));
    expect(dialog.textContent).not.toContain(component.lang.t('plans.confirmation.deactivated_title'));
  });

  it('renders the deactivation dialog (not a navigation) once the API answers 409', () => {
    const { component, fixture } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => throwError(() => requiresDeactivation()),
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('bw-plan-deactivation-dialog');
    expect(dialog).not.toBeNull();
    expect((dialog as HTMLElement).textContent).toContain('Usuarios de gestión');
    expect((dialog as HTMLElement).textContent).toContain('Kinesilk Centro');

    fixture.destroy();
    document.body.removeAttribute('data-p-scrollblocker-active');
    document.body.style.overflow = '';
  });

  it('confirming re-POSTs with `deactivate` built from the selection, then invalidates and closes', () => {
    let calls = 0;
    const sub = makeSubscription('month');
    const { component, changePlan, invalidateSubscription, invalidateUsage } = mountPlans(
      sub,
      undefined,
      undefined,
      () => {
        calls += 1;
        return calls === 1 ? throwError(() => requiresDeactivation()) : of({ data: sub });
      },
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    component.onDeactivationConfirmed({ user_ids: [12, 14], professional_ids: [9] });

    expect(changePlan).toHaveBeenCalledTimes(2);
    expect(changePlan.mock.calls[1][0]).toEqual({
      slug: 'pro',
      billing_interval: 'month',
      deactivate: { user_ids: [12, 14], professional_ids: [9] },
    });
    // El plan y el uso cambiaron: la caché de la cuenta se invalida.
    expect(invalidateSubscription).toHaveBeenCalledTimes(1);
    expect(invalidateUsage).toHaveBeenCalledTimes(1);
    expect(component.deactivation()).toBeNull();
  });

  it('keeps the dialog open with its message on 422 deactivate_primary_tenant_not_allowed', () => {
    let calls = 0;
    const { component, httpError, invalidateSubscription } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => {
        calls += 1;
        return calls === 1
          ? throwError(() => requiresDeactivation())
          : throwError(() => primaryTenantNotAllowed());
      },
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    component.onDeactivationConfirmed({ user_ids: [15], professional_ids: [9], tenant_ids: [2] });

    expect(component.deactivation()).not.toBeNull();
    expect(component.deactivateError()).toBeTruthy();
    expect(component.deactivating()).toBe(false);
    expect(httpError.handle).not.toHaveBeenCalled();
    expect(invalidateSubscription).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with the owner message on 422 deactivate_owner_not_allowed', () => {
    let calls = 0;
    const { component, httpError, invalidateSubscription } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => {
        calls += 1;
        return calls === 1
          ? throwError(() => requiresDeactivation())
          : throwError(() => ownerNotAllowed());
      },
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    component.onDeactivationConfirmed({ user_ids: [15], professional_ids: [9] });

    expect(component.deactivation()).not.toBeNull();
    expect(component.deactivateError()).toContain('owner');
    expect(component.deactivating()).toBe(false);
    // El 422 tiene copy propio: no cae al toast genérico ni invalida caché.
    expect(httpError.handle).not.toHaveBeenCalled();
    expect(invalidateSubscription).not.toHaveBeenCalled();
  });

  it('a 200 invalidates subscription and usage without opening the dialog', () => {
    const { component, changePlan, invalidateSubscription, invalidateUsage } = mountPlans(
      makeSubscription('month'),
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();

    expect(changePlan).toHaveBeenCalledWith({ slug: 'pro', billing_interval: 'month' });
    expect(component.deactivation()).toBeNull();
    expect(invalidateSubscription).toHaveBeenCalledTimes(1);
    expect(invalidateUsage).toHaveBeenCalledTimes(1);
  });

  it('sends a monthly↔yearly change of the SAME plan and never opens the dialog', () => {
    const { component, changePlan, invalidateSubscription } = mountPlans(makeSubscription('month'));

    component.setInterval('year');
    component.selectPlan(premium());
    component.startPlanChange();
    component.confirmPlanChange();

    expect(changePlan).toHaveBeenCalledWith({ slug: 'premium', billing_interval: 'year' });
    // Mismo plan: el API no pide desactivar a nadie.
    expect(component.deactivation()).toBeNull();
    expect(invalidateSubscription).toHaveBeenCalledTimes(1);
  });

  it('falls back to the generic toast for any other error', () => {
    const { component, httpError } = mountPlans(
      makeSubscription('month'),
      undefined,
      undefined,
      () => throwError(() => new HttpErrorResponse({ status: 503, error: { message: 'down' } })),
    );

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();

    expect(component.deactivation()).toBeNull();
    expect(httpError.handle).toHaveBeenCalledTimes(1);
  });

  it('ignores a second confirm while the request is in flight', () => {
    const sub = makeSubscription('month');
    let calls = 0;
    const { component, changePlan } = mountPlans(sub, undefined, undefined, () => {
      calls += 1;
      return calls === 1 ? throwError(() => requiresDeactivation()) : new Observable<PlanChangeResponse>(() => {});
    });

    component.selectPlan(pro());
    component.startPlanChange();
    component.confirmPlanChange();
    component.onDeactivationConfirmed({ user_ids: [12, 14], professional_ids: [9] });
    component.onDeactivationConfirmed({ user_ids: [12, 14], professional_ids: [9] });

    expect(changePlan).toHaveBeenCalledTimes(2);
  });
});

describe('SubscriptionApiService — POST /subscription/plan', () => {
  let service: SubscriptionApiService;
  let httpMock: HttpTestingController;

  const activeSub: Subscription = {
    id: 1,
    status: 'active',
    plan: null,
    scheduled_plan: null,
    cancel_at_period_end: false,
    current_period_start: '2026-10-01T00:00:00Z',
    current_period_end: '2026-10-31T00:00:00Z',
    next_billing_at: '2026-11-01T00:00:00Z',
    activated_at: null,
    paused_at: null,
    cancelled_at: null,
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SubscriptionApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('step 1 posts slug + interval to /subscription/plan without a selection', () => {
    service.changePlan({ slug: 'basico', billing_interval: 'month' }).subscribe((res) => {
      expect(res).toEqual({ data: activeSub });
    });

    const req = httpMock.expectOne(`${environment.apiUrl}/subscription/plan`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ slug: 'basico', billing_interval: 'month' });
    req.flush({ data: activeSub });
  });

  it('step 2 posts the same target plus the deactivation selection', () => {
    service
      .changePlan({
        slug: 'basico',
        billing_interval: 'month',
        deactivate: { user_ids: [12, 14, 15, 16], professional_ids: [8, 9] },
      })
      .subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/subscription/plan`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      slug: 'basico',
      billing_interval: 'month',
      deactivate: { user_ids: [12, 14, 15, 16], professional_ids: [8, 9] },
    });
    req.flush({ data: activeSub, deactivated: { users: [], professionals: [] } });
  });

  it('recognizes the 409 deactivation requirement and extracts its payload', () => {
    const err = requiresDeactivation();

    expect(isPlanChangeRequiresDeactivation(err)).toBe(true);
    expect(planDeactivationPayload(err)).toEqual(makeRequiresPayload());
    // Cualquier otro error no es el 409 de desactivación.
    expect(isPlanChangeRequiresDeactivation(ownerNotAllowed())).toBe(false);
    expect(isPlanChangeRequiresDeactivation(new Error('boom'))).toBe(false);
    expect(planDeactivationPayload(new Error('boom'))).toBeNull();
  });

  it('recognizes the 422 owner-not-allowed error', () => {
    expect(isDeactivateOwnerNotAllowed(ownerNotAllowed())).toBe(true);
    expect(isDeactivateOwnerNotAllowed(requiresDeactivation())).toBe(false);
    expect(isDeactivateOwnerNotAllowed(null)).toBe(false);
  });
});

// ── Add-on de capacidad: la tercera tarjeta (S1–S6) ─────────────────────────

/** Precio real del add-on `conversational_agent` (S3); la UI no lo inventa. */
const CAPABILITY_PRICE_CLP = 19_990;

/** Oferta del add-on tal como la manda el API (`addon` de `feature_addons[]`). */
function capabilityOffer(overrides: Partial<FeatureAddonOffer> = {}): FeatureAddonOffer {
  return {
    key: 'conversational_agent',
    name: 'Agente conversacional',
    price_clp: CAPABILITY_PRICE_CLP,
    status: 'active',
    purchasable: true,
    reason: null,
    ...overrides,
  };
}

/** Ítem de `feature_addons[]` (S1) partiendo de la capacidad contratable. */
function capabilityEntry(overrides: Partial<FeatureAddon> = {}): FeatureAddon {
  return {
    feature_key: 'conversational_agent',
    source: 'none',
    enabled: false,
    override: null,
    addon: capabilityOffer(),
    ...overrides,
  };
}

/** Suscripción con el bloque aditivo `feature_addons` ya desplegado. */
function withCapability(entry: FeatureAddon | null): Subscription {
  const sub = withAddonCatalog(makeSubscription('month'));
  if (entry) sub.feature_addons = [entry];
  return sub;
}

interface CapabilityMount {
  fixture: ComponentFixture<PlansComponent>;
  el: HTMLElement;
  card: () => HTMLElement | null;
  purchase: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  invalidateSubscription: ReturnType<typeof vi.fn>;
  httpError: { handle: ReturnType<typeof vi.fn> };
  lang: LanguageService;
  click: (text: string) => void;
  redraw: () => void;
}

/**
 * Monta la pantalla con los dos endpoints del add-on de capacidad mockeados.
 * Los botones se buscan y se pulsan por su texto visible: el test no conoce
 * métodos internos del componente.
 */
function mountCapability(
  sub: Subscription | null,
  handlers: {
    purchase?: (addonKey: string) => Observable<{ message?: string; data: Subscription }>;
    remove?: (addonKey: string) => Observable<{ message?: string; data: Subscription }>;
    invalidateSubscription?: () => void;
  } = {},
): CapabilityMount {
  const purchase = vi.fn(handlers.purchase ?? (() => of({ data: sub as Subscription })));
  const remove = vi.fn(handlers.remove ?? (() => of({ data: sub as Subscription })));
  const invalidateSubscription = vi.fn(handlers.invalidateSubscription ?? (() => {}));
  const httpError = { handle: vi.fn() };

  TestBed.configureTestingModule({
    imports: [PlansComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: SubscriptionStore,
        useValue: {
          plans: signal(catalog),
          loading: signal({ plans: false, subscription: false, usage: false }),
          subscription: signal<Subscription | null>(sub),
          error: signal({ plans: null, subscription: null, usage: null }),
          usage: signal<UsageData | null>(usageFixture),
          loadPlans: vi.fn(),
          loadSubscription: vi.fn(),
          setAddon: vi.fn(),
          invalidateSubscription,
          invalidateUsage: vi.fn(),
        },
      },
      {
        provide: SubscriptionApiService,
        useValue: {
          changePlan: vi.fn(() => of({ data: sub })),
          purchaseFeatureAddon: purchase,
          removeFeatureAddon: remove,
        },
      },
      { provide: HttpErrorService, useValue: httpError },
      { provide: MessageService, useValue: { add: vi.fn() } },
      { provide: Router, useValue: { navigate: vi.fn() } },
    ],
  });

  const fixture = TestBed.createComponent(PlansComponent);
  fixture.componentInstance.ngOnInit();
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const redraw = () => fixture.detectChanges();
  const buttons = () => [...el.querySelectorAll('button')] as HTMLButtonElement[];
  const find = (text: string) =>
    buttons().find((button) => (button.textContent ?? '').trim() === text) ?? null;

  return {
    fixture,
    el,
    card: () => el.querySelector<HTMLElement>('.addon-card--capability'),
    purchase,
    remove,
    invalidateSubscription,
    httpError,
    lang: TestBed.inject(LanguageService),
    click: (text: string) => {
      const button = find(text);
      expect(button, `no hay botón «${text}»`).not.toBeNull();
      button!.click();
      redraw();
    },
    redraw,
  };
}

describe('PlansComponent — la tarjeta del add-on de capacidad (S1, S6)', () => {
  it('does not paint the card when feature_addons has no entry for the key', () => {
    // L2: la rama del API todavía no está en develop. Sin el bloque no se
    // inventan precio ni elegibilidad: la tarjeta simplemente no existe.
    const { card } = mountCapability(withAddonCatalog(makeSubscription('month')));

    expect(card()).toBeNull();
  });

  it('ignores feature_addons entries of other capabilities', () => {
    const sub = withCapability(capabilityEntry({ feature_key: 'another_capability' }));

    expect(mountCapability(sub).card()).toBeNull();
  });

  it('renders `sin_contratar` with the off chip, the add-on price and the purchase CTA', () => {
    const mount = mountCapability(withCapability(capabilityEntry()));
    const card = mount.card()!;
    const lang = mount.lang;

    expect(card).not.toBeNull();
    expect(card.textContent).toContain(lang.t('plans.capability.chip.off'));
    expect(card.textContent).toContain(lang.t('plans.capability.cta.purchase'));
    // El precio sale SÓLO de `addon.price_clp`, no del plan que paga la cuenta.
    expect(card.textContent).toContain(formatCLP(CAPABILITY_PRICE_CLP));
    expect(card.textContent).not.toContain(formatCLP(51_990));
    // Ni la acción ni el chip de otro estado.
    expect(card.textContent).not.toContain(lang.t('plans.capability.cta.remove'));
    expect(card.textContent).not.toContain(lang.t('plans.capability.chip.active'));
  });

  it('renders `activo` with the active chip and «Dar de baja», never the purchase CTA', () => {
    const mount = mountCapability(
      withCapability(capabilityEntry({ source: 'addon', enabled: true })),
    );
    const card = mount.card()!;
    const lang = mount.lang;

    expect(card.textContent).toContain(lang.t('plans.capability.chip.active'));
    expect(card.textContent).toContain(lang.t('plans.capability.cta.remove'));
    expect(card.textContent).toContain(formatCLP(CAPABILITY_PRICE_CLP));
    expect(card.textContent).not.toContain(lang.t('plans.capability.cta.purchase'));
    expect(card.textContent).not.toContain(lang.t('plans.capability.chip.off'));
  });

  it('renders `incluido` with its chip, without a price and without any action', () => {
    const mount = mountCapability(
      withCapability(
        capabilityEntry({
          source: 'included',
          enabled: true,
          addon: capabilityOffer({ purchasable: false }),
        }),
      ),
    );
    const card = mount.card()!;
    const lang = mount.lang;

    expect(card.textContent).toContain(lang.t('plans.capability.chip.included'));
    expect(card.textContent).toContain(lang.t('plans.capability.included_note'));
    expect(card.textContent).not.toContain(formatCLP(CAPABILITY_PRICE_CLP));
    expect(card.textContent).not.toContain(lang.t('plans.capability.cta.purchase'));
    expect(card.textContent).not.toContain(lang.t('plans.capability.cta.remove'));
    expect(card.textContent).not.toContain(lang.t('plans.capability.cta.view_plans'));
  });

  it('renders `no_elegible` with the reason and «Ver planes», without a price', () => {
    const reason = 'Con el plan Individual no se puede contratar.';
    const mount = mountCapability(
      withCapability(
        capabilityEntry({ addon: capabilityOffer({ purchasable: false, reason }) }),
      ),
    );
    const card = mount.card()!;
    const lang = mount.lang;

    expect(card.textContent).toContain(lang.t('plans.capability.chip.not_eligible'));
    expect(card.textContent).toContain(reason);
    expect(card.textContent).toContain(lang.t('plans.capability.cta.view_plans'));
    // Sin precio y sin forma de contratar desde acá.
    expect(card.textContent).not.toContain(formatCLP(CAPABILITY_PRICE_CLP));
    expect(card.textContent).not.toContain(lang.t('plans.capability.cta.purchase'));
  });

  it('renders `soporte` (override) without price, purchase or removal', () => {
    const mount = mountCapability(
      withCapability(
        capabilityEntry({
          override: true,
          addon: capabilityOffer({ purchasable: false }),
        }),
      ),
    );
    const card = mount.card()!;
    const lang = mount.lang;

    expect(card.textContent).toContain(lang.t('plans.capability.chip.support'));
    expect(card.textContent).not.toContain(formatCLP(CAPABILITY_PRICE_CLP));
    expect(card.textContent).not.toContain(lang.t('plans.capability.cta.purchase'));
    expect(card.textContent).not.toContain(lang.t('plans.capability.cta.remove'));
  });

  it('keeps the pack cards and adds the capability card to the same grid', () => {
    const mount = mountCapability(withCapability(capabilityEntry()));
    const cards = mount.el.querySelectorAll('.addons__grid .addon-card');

    // Dos packs (email + whatsapp) + la capacidad.
    expect(cards).toHaveLength(3);
    expect(cards[2]).toBe(mount.card());
  });
});

describe('PlansComponent — contratación y baja de la capacidad (S2, S3, S5)', () => {
  it('asks for confirmation in place and calls the API only on the second click', () => {
    const mount = mountCapability(withCapability(capabilityEntry()));
    const lang = mount.lang;

    mount.click(lang.t('plans.capability.cta.purchase'));

    // Primer clic: sólo el panel de confirmación, cero llamadas.
    expect(mount.purchase).not.toHaveBeenCalled();
    expect(mount.card()!.textContent).toContain(lang.t('plans.capability.confirm.purchase_yes'));

    mount.click(lang.t('plans.capability.confirm.purchase_yes'));

    expect(mount.purchase).toHaveBeenCalledTimes(1);
    expect(mount.purchase).toHaveBeenCalledWith('conversational_agent');
  });

  it('cancels the confirmation without touching the API', () => {
    const mount = mountCapability(withCapability(capabilityEntry()));
    const lang = mount.lang;

    mount.click(lang.t('plans.capability.cta.purchase'));
    mount.click(lang.t('plans.capability.confirm.cancel'));

    expect(mount.purchase).not.toHaveBeenCalled();
    expect(mount.card()!.textContent).toContain(lang.t('plans.capability.cta.purchase'));
    expect(mount.card()!.textContent).not.toContain(lang.t('plans.capability.confirm.purchase_yes'));
  });

  it('treats a 200 as success and refreshes the subscription through the store', () => {
    // El POST es idempotente: un 200 con el add-on ya contratado no es un error.
    const mount = mountCapability(withCapability(capabilityEntry()));
    const lang = mount.lang;

    mount.click(lang.t('plans.capability.cta.purchase'));
    mount.click(lang.t('plans.capability.confirm.purchase_yes'));

    expect(mount.invalidateSubscription).toHaveBeenCalledTimes(1);
    expect(mount.httpError.handle).not.toHaveBeenCalled();
  });

  it('maps 400 feature_already_included to its own copy and keeps the card as it was', () => {
    const mount = mountCapability(withCapability(capabilityEntry()), {
      purchase: () =>
        throwError(
          () =>
            new HttpErrorResponse({
              status: 400,
              error: { error: 'feature_already_included', detail: 'It is included in the plan.' },
            }),
        ),
    });
    const lang = mount.lang;

    mount.click(lang.t('plans.capability.cta.purchase'));
    mount.click(lang.t('plans.capability.confirm.purchase_yes'));

    const text = mount.card()!.textContent ?? '';
    expect(text).toContain(lang.t('plans.capability.error.included'));
    // Sin códigos ni identificadores del contrato en el copy visible (S5).
    expect(text).not.toContain('400');
    expect(text).not.toContain('feature_already_included');
    // La tarjeta NO cambia de estado: sigue sin contratar, con su precio.
    expect(text).toContain(lang.t('plans.capability.chip.off'));
    expect(text).toContain(formatCLP(CAPABILITY_PRICE_CLP));
    expect(mount.invalidateSubscription).not.toHaveBeenCalled();
    expect(mount.httpError.handle).not.toHaveBeenCalled();
  });

  it('maps 409 feature_addon_not_eligible to its own copy and keeps the card as it was', () => {
    const mount = mountCapability(withCapability(capabilityEntry()), {
      purchase: () =>
        throwError(
          () =>
            new HttpErrorResponse({
              status: 409,
              error: { error: 'feature_addon_not_eligible', detail: 'Plan individual is not eligible.' },
            }),
        ),
    });
    const lang = mount.lang;

    mount.click(lang.t('plans.capability.cta.purchase'));
    mount.click(lang.t('plans.capability.confirm.purchase_yes'));

    const text = mount.card()!.textContent ?? '';
    expect(text).toContain(lang.t('plans.capability.error.not_eligible'));
    expect(text).not.toContain('409');
    expect(text).not.toContain('feature_addon_not_eligible');
    expect(text).toContain(lang.t('plans.capability.chip.off'));
    expect(mount.invalidateSubscription).not.toHaveBeenCalled();
    expect(mount.httpError.handle).not.toHaveBeenCalled();
  });

  it('shows the retry copy on a network failure and never claims success', () => {
    const mount = mountCapability(withCapability(capabilityEntry()), {
      purchase: () =>
        throwError(
          () => new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') }),
        ),
    });
    const lang = mount.lang;

    mount.click(lang.t('plans.capability.cta.purchase'));
    mount.click(lang.t('plans.capability.confirm.purchase_yes'));

    const text = mount.card()!.textContent ?? '';
    expect(text).toContain(lang.t('plans.capability.error.network'));
    expect(text).toContain(lang.t('plans.capability.chip.off'));
    expect(text).not.toContain(lang.t('plans.capability.chip.active'));
    expect(mount.invalidateSubscription).not.toHaveBeenCalled();
  });

  it('sends a single request on a double click', () => {
    const mount = mountCapability(withCapability(capabilityEntry()), {
      purchase: () => NEVER,
    });
    const lang = mount.lang;

    mount.click(lang.t('plans.capability.cta.purchase'));
    // Doble pulsación sobre el MISMO botón de confirmación, sin repintar.
    const confirmButton = [...mount.card()!.querySelectorAll('button')].find(
      (button) => (button.textContent ?? '').trim() === lang.t('plans.capability.confirm.purchase_yes'),
    ) as HTMLButtonElement | undefined;
    expect(confirmButton).toBeTruthy();
    confirmButton!.click();
    confirmButton!.click();
    mount.redraw();

    expect(mount.purchase).toHaveBeenCalledTimes(1);
    // En vuelo: la tarjeta lo dice y no promete que ya está activo.
    expect(mount.card()!.textContent).toContain(lang.t('plans.capability.chip.pending'));
  });

  it('asks for confirmation before removing and refreshes after a successful removal', () => {
    const mount = mountCapability(
      withCapability(capabilityEntry({ source: 'addon', enabled: true })),
    );
    const lang = mount.lang;

    mount.click(lang.t('plans.capability.cta.remove'));
    expect(mount.remove).not.toHaveBeenCalled();
    expect(mount.card()!.textContent).toContain(lang.t('plans.capability.confirm.remove_yes'));

    mount.click(lang.t('plans.capability.confirm.remove_yes'));

    expect(mount.remove).toHaveBeenCalledTimes(1);
    expect(mount.remove).toHaveBeenCalledWith('conversational_agent');
    expect(mount.invalidateSubscription).toHaveBeenCalledTimes(1);
  });

  it('keeps the removal pending state and the card active when the removal fails', () => {
    const mount = mountCapability(
      withCapability(capabilityEntry({ source: 'addon', enabled: true })),
      {
        remove: () =>
          throwError(() => new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') })),
      },
    );
    const lang = mount.lang;

    mount.click(lang.t('plans.capability.cta.remove'));
    mount.click(lang.t('plans.capability.confirm.remove_yes'));

    const text = mount.card()!.textContent ?? '';
    expect(text).toContain(lang.t('plans.capability.error.network_remove'));
    expect(text).toContain(lang.t('plans.capability.chip.active'));
    expect(mount.invalidateSubscription).not.toHaveBeenCalled();
  });

  /**
   * `addon.contracted_at` / `addon.cancel_at` (contrato aditivo del API).
   * Si faltan o vienen null, la tarjeta se ve como hoy: sin fecha.
   */
  it('shows the contraction date of an active add-on', () => {
    const mount = mountCapability(
      withCapability(
        capabilityEntry({
          source: 'addon',
          addon: { ...capabilityOffer(), contracted_at: '2026-11-14T10:00:00Z' },
        }),
      ),
    );

    expect(mount.card()?.textContent).toContain(mount.lang.t('plans.capability.since').split('{{')[0].trim());
    expect(mount.card()?.textContent).toContain('2026');
  });

  it('announces a scheduled cancellation instead of a plain active state', () => {
    const mount = mountCapability(
      withCapability(
        capabilityEntry({
          source: 'addon',
          addon: {
            ...capabilityOffer(),
            contracted_at: '2026-11-14T10:00:00Z',
            cancel_at: '2026-12-20T10:00:00Z',
          },
        }),
      ),
    );

    const chip = mount.card()?.querySelector('.cap-state');
    expect(chip?.textContent).toContain(mount.lang.t('plans.capability.chip.cancelling').split('{{')[0].trim());
    expect(chip?.textContent).toContain('2026');
  });

  it("keeps today's copy when the API sends no dates", () => {
    const mount = mountCapability(withCapability(capabilityEntry({ source: 'addon' })));

    expect(mount.card()?.textContent).not.toContain(mount.lang.t('plans.capability.since').split('{{')[0].trim());
    expect(mount.card()?.textContent).not.toContain(mount.lang.t('plans.capability.chip.cancelling').split('{{')[0].trim());
  });
});

describe('i18n — copy del add-on de capacidad (S3, S5)', () => {
  const capabilityKeys = (dict: Record<string, string>) =>
    Object.keys(dict).filter((key) => key.startsWith('plans.capability.'));

  it('has every capability key in both languages', () => {
    const keys = capabilityKeys(ES);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(EN[key], `falta «${key}» en inglés`).toBeTruthy();
    }
  });

  it('never exposes HTTP codes or contract identifiers to the user', () => {
    const forbidden = /\b(400|404|409|422)\b|feature_already_included|feature_addon_not_eligible/;
    for (const dict of [ES, EN]) {
      for (const key of capabilityKeys(dict)) {
        expect(dict[key], key).not.toMatch(forbidden);
      }
    }
  });

  it('says the add-on activates on confirmation and promises no charge date', () => {
    const copy = capabilityKeys(ES).map((key) => ES[key]).join(' ');
    expect(copy).toMatch(/confirm/i);
    // Ni fechas ni promesas de cobro inmediato en el copy de la tarjeta.
    expect(copy).not.toMatch(/cobro inmediato|se cobra ahora|hoy mismo/i);
  });
});

describe('SubscriptionApiService — feature add-ons (S2)', () => {
  let service: SubscriptionApiService;
  let httpMock: HttpTestingController;

  const featureSub: Subscription = {
    id: 1,
    status: 'active',
    plan: null,
    scheduled_plan: null,
    cancel_at_period_end: false,
    current_period_start: '2026-10-01T00:00:00Z',
    current_period_end: '2026-10-31T00:00:00Z',
    next_billing_at: '2026-11-01T00:00:00Z',
    activated_at: null,
    paused_at: null,
    cancelled_at: null,
    feature_addons: [capabilityEntry({ source: 'addon', enabled: true })],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SubscriptionApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('posts the add-on key to /subscription/feature-addons and returns the subscription', () => {
    service.purchaseFeatureAddon('conversational_agent').subscribe((res) => {
      expect(res.data.feature_addons?.[0].source).toBe('addon');
    });

    const req = httpMock.expectOne(`${environment.apiUrl}/subscription/feature-addons`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ addon_key: 'conversational_agent' });
    req.flush({ message: 'ok', data: featureSub });
  });

  it('deletes /subscription/feature-addons/{addonKey} without a body', () => {
    service.removeFeatureAddon('conversational_agent').subscribe();

    const req = httpMock.expectOne(
      `${environment.apiUrl}/subscription/feature-addons/conversational_agent`,
    );
    expect(req.request.method).toBe('DELETE');
    expect(req.request.body).toBeNull();
    req.flush({ data: featureSub });

});

});
