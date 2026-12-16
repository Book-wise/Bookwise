import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { TenantPausedBannerComponent } from './tenant-paused-banner.component';
import { signal } from '@angular/core';
import { SubscriptionStatusService } from '@services/subscription-status.service';
import { AuthService } from '@services/auth.service';
import { LanguageService } from '@services/language.service';

function setup(opts: { businessIsPaused?: boolean } = {}) {
  const routeSpy = { navigate: vi.fn() };
  TestBed.configureTestingModule({
    imports: [TenantPausedBannerComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: Router, useValue: routeSpy },
      { provide: AuthService, useValue: { me: signal({ business: { is_paused: opts.businessIsPaused ?? false } }) } },
      LanguageService,
    ],
  });
  const status = TestBed.inject(SubscriptionStatusService);
  const fixture = TestBed.createComponent(TenantPausedBannerComponent);
  return { fixture, status, routeSpy };
}

describe('TenantPausedBannerComponent', () => {
  it('no muestra nada si no hay negocio pausado', () => {
    const { fixture } = setup();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="tenant-paused-banner"]')).toBeNull();
  });

  it('muestra el detail del API y lleva a Plan al confirmar', () => {
    const { fixture, status, routeSpy } = setup();
    status.markTenantPaused('Este negocio está pausado por tu plan actual.');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="tenant-paused-banner"]')?.textContent).toContain(
      'Este negocio está pausado por tu plan actual.',
    );

    fixture.componentInstance.goToPlans();
    expect(routeSpy.navigate).toHaveBeenCalledWith(['/admin/planes']);
    expect(status.tenantPaused()).toBeNull();
  });

  it('banner proactivo: se muestra con is_paused del negocio activo, sin esperar un 403', () => {
    const { fixture, status } = setup({ businessIsPaused: true });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="tenant-paused-banner"]')?.textContent).toContain(
      'pausado',
    );
    // Al descartar no limpia el estado del 403 (no llegó ninguno).
    fixture.componentInstance.dismiss();
    fixture.detectChanges();
    expect(status.tenantPaused()).toBeNull();
    // ...y el banner sigue, porque la fuente es is_paused del negocio.
    expect(el.querySelector('[data-testid="tenant-paused-banner"]')).not.toBeNull();
  });

  it('descartar limpia el aviso', () => {
    const { fixture, status } = setup();
    status.markTenantPaused('pausado');
    fixture.detectChanges();

    fixture.componentInstance.dismiss();
    fixture.detectChanges();

    expect(status.tenantPaused()).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="tenant-paused-banner"]')).toBeNull();
  });
});
