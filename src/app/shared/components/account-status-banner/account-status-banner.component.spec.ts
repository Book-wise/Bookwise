import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { AccountStatusBannerComponent } from './account-status-banner.component';
import { SubscriptionStore } from '@core/stores/subscription.store';
import { AuthService } from '@services/auth.service';
import { LanguageService } from '@services/language.service';
import { HttpErrorService } from '@services/http-error.service';
import { PaymentsApiService } from '@services/api/payments-api.service';
import type { Subscription, LastPayment } from '@models';

function makeSubscription(status: string): Subscription {
  return {
    id: 1,
    status,
    plan: null,
    scheduled_plan: null,
    cancel_at_period_end: false,
    current_period_start: null,
    current_period_end: null,
    next_billing_at: null,
    activated_at: null,
    paused_at: null,
    cancelled_at: null,
  } as Subscription;
}

function succeededPayment(paidAt: Date): LastPayment {
  return {
    id: 10,
    kind: 'recurring',
    status: 'succeeded',
    failure_code: null,
    paid_at: paidAt.toISOString(),
    amount_clp: 51990,
  } as LastPayment;
}

const failedPayment: LastPayment = {
  id: 9,
  kind: 'recurring',
  status: 'failed',
  failure_code: 'rejection',
  paid_at: null,
  amount_clp: 51990,
} as LastPayment;

describe('AccountStatusBannerComponent', () => {
  let subscription: ReturnType<typeof signal<Subscription | null>>;
  let lastPayment: ReturnType<typeof signal<LastPayment | null>>;
  let isAdminGeneral: ReturnType<typeof signal<boolean>>;
  let payments: { startEnrollment: ReturnType<typeof vi.fn> };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let httpError: { handle: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<AccountStatusBannerComponent>;
  let component: AccountStatusBannerComponent;

  function setup(sub: Subscription | null, payment: LastPayment | null = null, admin = true): void {
    subscription = signal<Subscription | null>(sub);
    lastPayment = signal<LastPayment | null>(payment);
    isAdminGeneral = signal(admin);
    payments = { startEnrollment: vi.fn(() => of({ data: { redirect_url: 'https://webpay.test/x' } })) };
    router = { navigate: vi.fn() };
    httpError = { handle: vi.fn() };

    TestBed.configureTestingModule({
      imports: [AccountStatusBannerComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: SubscriptionStore,
          useValue: {
            subscription,
            lastPayment,
            loading: signal({ subscription: false, plans: false, usage: false }),
            loadSubscription: vi.fn(),
          },
        },
        { provide: AuthService, useValue: { isAdminGeneral } },
        { provide: LanguageService, useValue: { t: (key: string) => key, lang: () => 'es' } },
        { provide: PaymentsApiService, useValue: payments },
        { provide: Router, useValue: router },
        { provide: HttpErrorService, useValue: httpError },
      ],
    });

    fixture = TestBed.createComponent(AccountStatusBannerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    localStorage.clear();
  });

  it('celebrates a renewal credited in the last 24 hours', () => {
    setup(makeSubscription('active'), succeededPayment(new Date()));

    expect(component.state()).toBe('renewed');
    expect(component.visible()).toBe(true);
    // No es un problema: no ofrece CTA de recuperación.
    expect(component.showCta()).toBe(false);
    expect(component.collapseKey()).toBe('account.banner.renewed.ok');
  });

  it('stops celebrating once the renewal is older than a day', () => {
    const yesterday = new Date(Date.now() - 25 * 60 * 60 * 1000);
    setup(makeSubscription('active'), succeededPayment(yesterday));

    expect(component.state()).toBe('hidden');
  });

  it('keeps the renewal dismissed for the rest of the period', () => {
    const sub = makeSubscription('active');
    sub.current_period_start = '2026-12-01T00:00:00Z';
    setup(sub, succeededPayment(new Date()));

    component.collapse();
    expect(component.visible()).toBe(false);

    // Nuevo montaje en el mismo período: el «ok» se recuerda (se relee storage).
    fixture.destroy();
    fixture = TestBed.createComponent(AccountStatusBannerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.state()).toBe('renewed');
    expect(component.visible()).toBe(false);
  });

  it('shows the renewal again when the period changes', () => {
    const sub = makeSubscription('active');
    sub.current_period_start = '2026-12-01T00:00:00Z';
    setup(sub, succeededPayment(new Date()));
    component.collapse();
    expect(component.visible()).toBe(false);

    // Otro período es otra renovación: vuelve a avisar.
    subscription.set({ ...sub, current_period_start: '2027-01-01T00:00:00Z' });
    expect(component.visible()).toBe(true);
  });

  it('never hides a failed charge behind a celebration', () => {
    setup(makeSubscription('active'), failedPayment);
    expect(component.state()).toBe('failed');
    expect(component.visible()).toBe(true);
  });

  /** El cobro fallido gana: es lo que evita que se entere cuando ya perdió acceso. */
  it('shows the failed-charge state even while the subscription is still active', () => {
    setup(makeSubscription('active'), failedPayment);

    expect(component.state()).toBe('failed');
    expect(component.visible()).toBe(true);
  });

  it('stays hidden when the account is healthy', () => {
    setup(makeSubscription('active'));

    expect(component.state()).toBe('hidden');
    expect(component.visible()).toBe(false);
    expect(fixture.nativeElement.querySelector('.account-bar')).toBeNull();
  });

  it('reports a pending first charge without offering the card action', () => {
    setup(makeSubscription('pending'));

    expect(component.state()).toBe('pending');
    // Sin cobro rechazado no hay nada que resolver: sólo informar.
    expect(component.showCta()).toBe(false);
  });

  it.each([
    ['past_due', 'past_due'],
    ['paused', 'paused'],
    ['cancelled', 'cancelled'],
    ['expired', 'cancelled'],
  ])('maps the %s subscription status to the %s banner state', (status, expected) => {
    setup(makeSubscription(status));
    expect(component.state()).toBe(expected);
  });

  it('offers to pick a plan when the account has no subscription', () => {
    setup(null);

    expect(component.state()).toBe('none');
    expect(component.showCta()).toBe(true);

    component.primaryAction();
    // El catálogo, no «Mi plan»: sin suscripción esa pantalla se queda en el
    // esqueleto y el botón no lleva a ninguna parte (verificado en navegador).
    expect(router.navigate).toHaveBeenCalledWith(['/admin/planes/administrar']);
  });

  it('sends «Ver planes» to the same catalog, not to the empty «Mi plan»', () => {
    setup(null);

    component.goToPlans();

    expect(router.navigate).toHaveBeenCalledWith(['/admin/planes/administrar']);
  });

  it('enrolls a new card from the failed state instead of navigating', () => {
    setup(makeSubscription('active'), failedPayment);

    component.primaryAction();

    expect(payments.startEnrollment).toHaveBeenCalledTimes(1);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('surfaces the API error when enrollment fails', () => {
    setup(makeSubscription('active'), failedPayment);
    payments.startEnrollment.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 503, error: { error: 'payment_provider_unavailable' } })),
    );

    component.primaryAction();

    expect(httpError.handle).toHaveBeenCalled();
    expect(component.enrolling()).toBe(false);
  });

  it('sends reactivation to billing', () => {
    setup(makeSubscription('cancelled'));

    component.primaryAction();
    expect(router.navigate).toHaveBeenCalledWith(['/admin/facturacion']);
  });

  it('does not offer actions to a member who cannot administer the account', () => {
    setup(makeSubscription('cancelled'), null, false);

    expect(component.canAct()).toBe(false);
    expect(component.showCta()).toBe(false);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('account.banner.member_hint');
  });

  it('collapses on demand and reopens when the state changes', () => {
    setup(makeSubscription('cancelled'));
    expect(component.visible()).toBe(true);

    component.collapse();
    expect(component.visible()).toBe(false);

    // Otro problema es otro aviso: no queda oculto por el colapso anterior.
    subscription.set(makeSubscription('paused'));
    expect(component.state()).toBe('paused');
    expect(component.visible()).toBe(true);
  });
});
