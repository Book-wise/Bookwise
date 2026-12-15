import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FreePlanDialogComponent } from './free-plan-dialog.component';
import { SubscriptionStore } from '@core/stores/subscription.store';
import { LanguageService } from '@services/language.service';

function subscription(overrides: Partial<{ status: string; slug: string }> = {}) {
  return {
    id: 1,
    status: overrides.status ?? 'active',
    plan: { slug: overrides.slug ?? 'individual' },
  } as never;
}

function setup(sub: unknown) {
  const routeSpy = { navigate: vi.fn() };
  TestBed.configureTestingModule({
    imports: [FreePlanDialogComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: SubscriptionStore, useValue: { subscription: signal(sub) } },
      { provide: Router, useValue: routeSpy },
      LanguageService,
    ],
  });
  const fixture = TestBed.createComponent(FreePlanDialogComponent);
  fixture.detectChanges();
  return { component: fixture.componentInstance, routeSpy };
}

describe('FreePlanDialogComponent', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => sessionStorage.clear());

  it('se muestra cuando la cuenta está en el plan gratuito', () => {
    const { component } = setup(subscription({ slug: 'gratis' }));
    expect(component.visible()).toBe(true);
  });

  it('se muestra cuando la suscripción quedó degradada (prueba vencida)', () => {
    const { component } = setup(subscription({ slug: 'individual', status: 'degraded' }));
    expect(component.visible()).toBe(true);
  });

  it('no se muestra con un plan pago activo', () => {
    const { component } = setup(subscription({ slug: 'individual', status: 'active' }));
    expect(component.visible()).toBe(false);
  });

  it('se muestra una sola vez por sesión: al reentrar no vuelve a aparecer', () => {
    const first = setup(subscription({ slug: 'gratis' }));
    expect(first.component.visible()).toBe(true);
    first.component.later();
    expect(first.component.visible()).toBe(false);

    TestBed.resetTestingModule();
    const second = setup(subscription({ slug: 'gratis' }));
    expect(second.component.visible()).toBe(false);
  });

  it('«Mejorar plan» cierra el diálogo y navega a la pantalla de Plan', () => {
    const { component, routeSpy } = setup(subscription({ slug: 'gratis' }));

    component.upgrade();

    expect(component.visible()).toBe(false);
    expect(routeSpy.navigate).toHaveBeenCalledWith(['/admin/planes']);
  });
});
