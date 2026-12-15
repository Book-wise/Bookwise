import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { BillingDayCardComponent } from './billing-day-card.component';
import { SubscriptionApiService } from '@services/api/subscription-api.service';
import { SubscriptionStore } from '@core/stores/subscription.store';
import { MessageService } from 'primeng/api';
import { LanguageService } from '@services/language.service';
import { HttpErrorService } from '@services/http-error.service';
import type { BillingDay, Subscription } from '@models';

function makeBillingDay(overrides: Partial<BillingDay> = {}): BillingDay {
  return {
    mode: 'fixed',
    day: 15,
    resolved: 15,
    effective_from: '2026-03-05T00:00:00-03:00',
    ...overrides,
  };
}

function makeSubscription(billingDay: BillingDay | null): Subscription {
  return {
    id: 1,
    status: 'active',
    plan: null,
    scheduled_plan: null,
    cancel_at_period_end: false,
    current_period_start: '2026-01-05T00:00:00-03:00',
    current_period_end: '2026-02-05T00:00:00-03:00',
    next_billing_at: '2026-02-05T00:00:00-03:00',
    billing_day: billingDay,
    activated_at: null,
    paused_at: null,
    cancelled_at: null,
  } as Subscription;
}

describe('BillingDayCardComponent', () => {
  let subscription: ReturnType<typeof signal<Subscription | null>>;
  let api: { updateBillingDay: ReturnType<typeof vi.fn> };
  let store: { subscription: typeof subscription; invalidateSubscription: ReturnType<typeof vi.fn> };
  let httpError: { handle: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<BillingDayCardComponent>;
  let component: BillingDayCardComponent;

  function setup(billingDay: BillingDay | null): void {
    subscription = signal<Subscription | null>(makeSubscription(billingDay));
    api = { updateBillingDay: vi.fn(() => of({ data: makeSubscription(billingDay) })) };
    httpError = { handle: vi.fn() };
    store = { subscription, invalidateSubscription: vi.fn() };

    TestBed.configureTestingModule({
      imports: [BillingDayCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: SubscriptionApiService, useValue: api },
        { provide: SubscriptionStore, useValue: store },
        { provide: LanguageService, useValue: { t: (key: string) => key, lang: () => 'es' } },
        { provide: HttpErrorService, useValue: httpError },
        { provide: MessageService, useValue: { add: vi.fn() } },
      ],
    });

    fixture = TestBed.createComponent(BillingDayCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('arranca en el modo que dice el servidor y sin cambios pendientes', () => {
    setup(makeBillingDay({ mode: 'last_of_month', day: null }));

    expect(component.mode()).toBe('last_of_month');
    expect(component.dirty()).toBe(false);
    expect(component.canSave()).toBe(false);
  });

  it('sin billing_day en el payload arranca en el día del alta (default del contrato)', () => {
    setup(null);

    expect(component.mode()).toBe('activation');
    expect(component.configured()).toBe(false);
  });

  it('marcar un modo distinto habilita guardar', () => {
    setup(makeBillingDay({ mode: 'activation', day: null }));

    component.selectMode('last_of_month');

    expect(component.dirty()).toBe(true);
    expect(component.canSave()).toBe(true);
  });

  it('envía mode + day y sólo day cuando el modo es fixed', () => {
    setup(makeBillingDay({ mode: 'activation', day: null }));

    component.selectMode('fixed');
    component.day.set(20);
    component.save();
    expect(api.updateBillingDay).toHaveBeenLastCalledWith({ mode: 'fixed', day: 20 });

    component.selectMode('last_of_month');
    component.save();
    // Con un modo que no es fixed, day NO viaja: el API lo prohíbe
    // (`prohibited_unless:mode,fixed`) y mandarlo en null devolvía 422.
    expect(api.updateBillingDay).toHaveBeenLastCalledWith({ mode: 'last_of_month' });
  });

  it('al guardar invalida la suscripción cacheada: el API recalcula fechas', () => {
    setup(makeBillingDay({ mode: 'activation', day: null }));

    component.selectMode('last_of_month');
    component.save();

    expect(store.invalidateSubscription).toHaveBeenCalledTimes(1);
  });

  it('muestra las dos fechas del API, no calculadas acá', () => {
    setup(makeBillingDay({ resolved: 15, effective_from: '2026-03-05T00:00:00-03:00' }));

    // Próximo cobro = next_billing_at del período en curso; a partir de = effective_from.
    expect(component.nextBillingAt()).toContain('febrero');
    expect(component.effectiveFrom()).toContain('marzo');
    expect(component.resolvedDay()).toBe(15);
  });

  it('un 409 del API se muestra traducido y no invalida la caché', () => {
    setup(makeBillingDay({ mode: 'activation', day: null }));
    api.updateBillingDay.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 409, error: { error: 'billing_day_change_conflict' } })),
    );

    component.selectMode('fixed');
    component.save();

    expect(httpError.handle).toHaveBeenCalled();
    expect(store.invalidateSubscription).not.toHaveBeenCalled();
    expect(component.saving()).toBe(false);
  });

  it('cancelar descarta el borrador y vuelve a lo del servidor', () => {
    setup(makeBillingDay({ mode: 'last_of_month', day: null }));

    component.selectMode('fixed');
    component.day.set(3);
    component.cancel();

    expect(component.mode()).toBe('last_of_month');
    expect(component.dirty()).toBe(false);
  });
});
