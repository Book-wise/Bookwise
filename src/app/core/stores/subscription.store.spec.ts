import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { SubscriptionStore } from './subscription.store';
import { SubscriptionApiService } from '@services/api/subscription-api.service';
import type { Subscription } from '@models';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSubscription(overrides: Partial<Subscription> = {}): Subscription {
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
    addons: [],
    addons_total_clp: 0,
    total_price_clp: 51990,
    addon_catalog: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('SubscriptionStore — carga de la suscripción', () => {
  let store: InstanceType<typeof SubscriptionStore>;
  let getSubscription: ReturnType<typeof vi.fn>;
  let getPlans: ReturnType<typeof vi.fn>;
  let getUsage: ReturnType<typeof vi.fn>;

  function createStore() {
    getSubscription = vi.fn(() => of({ data: makeSubscription(), last_payment: null }));
    getPlans = vi.fn(() => of({ data: [] }));
    getUsage = vi.fn(() => of({ data: null }));
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: SubscriptionApiService,
          useValue: {
            getSubscription,
            getPlans,
            getUsage,
            getUsageHistory: vi.fn(() => of({ data: null })),
          },
        },
      ],
    });
    store = TestBed.inject(SubscriptionStore);
  }

  beforeEach(() => createStore());

  it('carga una vez y deja de estar en vuelo', () => {
    store.loadSubscription();

    expect(getSubscription).toHaveBeenCalledTimes(1);
    expect(store.loading().subscription).toBe(false);
    expect(store.subscription()?.plan?.slug).toBe('premium');
    expect(store.loaded().subscription).toBe(true);
  });

  it('un segundo disparo durante la carga no cancela la petición en vuelo', () => {
    const inFlight = new Subject<{ data: Subscription; last_payment: null }>();
    getSubscription.mockReturnValue(inFlight.asObservable());

    store.loadSubscription();
    // El layout y la pantalla piden lo mismo al navegar: el segundo disparo no
    // puede cortar el HTTP en vuelo (era `switchMap` + guard → `loading` true
    // para siempre y el esqueleto de «Mi plan» eterno).
    store.loadSubscription();

    expect(getSubscription).toHaveBeenCalledTimes(1);
    expect(store.loading().subscription).toBe(true);

    inFlight.next({ data: makeSubscription(), last_payment: null });
    inFlight.complete();

    expect(store.loading().subscription).toBe(false);
    expect(store.subscription()?.plan?.slug).toBe('premium');
    expect(store.loaded().subscription).toBe(true);
  });

  it('un error también suelta el estado de carga', () => {
    getSubscription.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 500, statusText: 'boom' })),
    );

    store.loadSubscription();

    expect(store.loading().subscription).toBe(false);
    expect(store.error().subscription?.status).toBe(500);
    // Ojo: el camino de error de `subscription` SÍ marca `loaded`, así que un
    // montaje posterior no reintenta; el que documenta lo contrario (fallo sin
    // `loaded`) es `usageHistory`. Se deja tal cual porque es el comportamiento
    // de hoy y está fuera de este arreglo.
    expect(store.loaded().subscription).toBe(true);
  });

  it('un segundo disparo de loadPlans durante la carga no cancela ni duplica', () => {
    const inFlight = new Subject<{ data: { id: number }[] }>();
    getPlans.mockReturnValue(inFlight.asObservable());

    store.loadPlans();
    store.loadPlans();

    expect(getPlans).toHaveBeenCalledTimes(1);
    expect(store.loading().plans).toBe(true);

    inFlight.next({ data: [{ id: 1 }] as never });
    inFlight.complete();

    expect(store.loading().plans).toBe(false);
    expect(store.loaded().plans).toBe(true);
    expect(store.plans().length).toBe(1);
  });

  it('un segundo disparo de loadUsage durante la carga no cancela ni duplica', () => {
    const inFlight = new Subject<{ data: null }>();
    getUsage.mockReturnValue(inFlight.asObservable());

    store.loadUsage();
    store.loadUsage();

    expect(getUsage).toHaveBeenCalledTimes(1);
    expect(store.loading().usage).toBe(true);

    inFlight.next({ data: null });
    inFlight.complete();

    expect(store.loading().usage).toBe(false);
    expect(store.loaded().usage).toBe(true);
  });
});
