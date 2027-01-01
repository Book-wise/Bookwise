import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '@services/auth.service';
import { AdminDashboardComponent } from '@features/admin/dashboard/admin-dashboard.component';
import { BookingsReportComponent } from './bookings-report.component';
import { ReportsTabsComponent } from './reports-tabs.component';
import { SalesReportComponent } from './sales-report.component';

// PrimeNG TabList binds a ResizeObserver on init; jsdom does not provide one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as typeof ResizeObserver;

@Component({ selector: 'bw-admin-dashboard', template: 'DASHBOARD' })
class DashboardStubComponent {}
@Component({ selector: 'bw-sales-report', template: 'SALES' })
class SalesStubComponent {}
@Component({ selector: 'bw-bookings-report', template: 'BOOKINGS' })
class BookingsStubComponent {}

describe('ReportsTabsComponent', () => {
  const hasPermission = vi.fn();
  const isAdminGeneral = vi.fn();
  const isAdminLocal = vi.fn();

  beforeEach(() => {
    localStorage.setItem('bw_language', 'es');
    hasPermission.mockReset().mockReturnValue(true);
    isAdminGeneral.mockReset().mockReturnValue(true);
    isAdminLocal.mockReset().mockReturnValue(false);
    TestBed.configureTestingModule({
      providers: [
        provideNoopAnimations(),
        provideRouter([{ path: 'admin', component: ReportsTabsComponent }]),
        { provide: AuthService, useValue: { hasPermission, isAdminGeneral, isAdminLocal } },
      ],
    });
    TestBed.overrideComponent(ReportsTabsComponent, {
      remove: { imports: [AdminDashboardComponent, BookingsReportComponent, SalesReportComponent] },
      add: { imports: [DashboardStubComponent, BookingsStubComponent, SalesStubComponent] },
    });
  });

  async function open(url: string) {
    const harness = await RouterTestingHarness.create(url);
    await (harness.fixture as ComponentFixture<unknown>).whenStable();
    harness.detectChanges();
    return harness;
  }
  const tab = (el: HTMLElement, name: string) =>
    Array.from(el.querySelectorAll<HTMLElement>('[role="tab"]')).find((t) => t.textContent!.trim() === name)!;

  it('opens on Resumen with the current dashboard and does not load Ventas', async () => {
    const el = (await open('/admin')).routeNativeElement!;
    expect(Array.from(el.querySelectorAll('[role="tab"]')).map((t) => t.textContent!.trim())).toEqual(['Resumen', 'Reservas', 'Ventas']);
    expect(tab(el, 'Resumen').getAttribute('aria-selected')).toBe('true');
    expect(el.textContent).toContain('DASHBOARD');
    expect(el.textContent).not.toContain('SALES');
  });

  it('keeps the tab in the URL and the dashboard mounted when switching', async () => {
    const harness = await open('/admin');
    const el = harness.routeNativeElement!;
    tab(el, 'Ventas').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(TestBed.inject(Router).url).toBe('/admin?tab=ventas');
    expect(el.textContent).toContain('SALES');
    expect(el.querySelector('bw-admin-dashboard')).not.toBeNull();
  });

  it('opens the tab named in the URL', async () => {
    expect(tab((await open('/admin?tab=ventas')).routeNativeElement!, 'Ventas').getAttribute('aria-selected')).toBe('true');
  });

  it('falls back to Resumen for an unknown tab', async () => {
    expect(tab((await open('/admin?tab=nope')).routeNativeElement!, 'Resumen').getAttribute('aria-selected')).toBe('true');
  });

  it('opens Reservas and loads only that report', async () => {
    const el = (await open('/admin?tab=reservas')).routeNativeElement!;
    expect(tab(el, 'Reservas').getAttribute('aria-selected')).toBe('true');
    expect(el.textContent).toContain('BOOKINGS');
    expect(el.textContent).not.toContain('SALES');
  });

  it('hides Reservas without the bookings.view permission, even from the URL', async () => {
    hasPermission.mockImplementation((permission: string) => permission !== 'bookings.view');
    const el = (await open('/admin?tab=reservas')).routeNativeElement!;
    expect(tab(el, 'Reservas')).toBeUndefined();
    expect(tab(el, 'Resumen').getAttribute('aria-selected')).toBe('true');
    expect(el.textContent).not.toContain('BOOKINGS');
  });

  it('hides Ventas without the sales.view permission, even from the URL', async () => {
    hasPermission.mockImplementation((permission: string) => permission !== 'sales.view');
    const el = (await open('/admin?tab=ventas')).routeNativeElement!;
    expect(tab(el, 'Ventas')).toBeUndefined();
    expect(tab(el, 'Resumen').getAttribute('aria-selected')).toBe('true');
    expect(el.textContent).not.toContain('SALES');
  });

  it.each(['ventas', 'reservas'])('shows only Resumen on ?tab=%s below the authority the API requires', async (name) => {
    isAdminGeneral.mockReturnValue(false);
    const el = (await open(`/admin?tab=${name}`)).routeNativeElement!;
    expect(Array.from(el.querySelectorAll('[role="tab"]')).map((t) => t.textContent!.trim())).toEqual(['Resumen']);
    expect(el.textContent).toContain('DASHBOARD');
    expect(el.textContent).not.toMatch(/SALES|BOOKINGS/);
  });

  it('shows the reports to a local admin', async () => {
    isAdminGeneral.mockReturnValue(false);
    isAdminLocal.mockReturnValue(true);
    expect(tab((await open('/admin?tab=ventas')).routeNativeElement!, 'Ventas').getAttribute('aria-selected')).toBe('true');
  });
});
