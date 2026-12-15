import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { LandingComponent } from './landing.component';
import { SubscriptionApiService } from '@services/api/subscription-api.service';
import type { PlanCatalogEntry, PlansCatalogResponse } from '@models';

function entry(interval: 'month' | 'year', priceClp: number, limits: Partial<PlanCatalogEntry> = {}): PlanCatalogEntry {
  return {
    billing_interval: interval,
    price_clp: priceClp,
    max_tenants: 1,
    max_profesionales: 1,
    max_locations: null,
    max_users: null,
    email_monthly_limit: null,
    whatsapp_monthly_limit: null,
    ...limits,
  };
}

/** Catálogo real del PlanSeeder: los 4 planes públicos con su precio mensual y anual. */
const catalog: PlansCatalogResponse = {
  data: [
    {
      slug: 'individual',
      name: 'Individual',
      display_order: 1,
      plans: [entry('month', 13990), entry('year', 139900)],
    },
    {
      slug: 'basico',
      name: 'Básico',
      display_order: 2,
      plans: [entry('month', 31990, { max_profesionales: 4 }), entry('year', 319900, { max_profesionales: 4 })],
    },
    {
      slug: 'premium',
      name: 'Premium',
      display_order: 3,
      plans: [entry('month', 51990, { max_tenants: 5, max_profesionales: 3 }), entry('year', 519900, { max_tenants: 5, max_profesionales: 3 })],
    },
    {
      slug: 'pro',
      name: 'Pro',
      display_order: 4,
      plans: [entry('month', 228990, { max_tenants: 10, max_profesionales: 5 }), entry('year', 2289900, { max_tenants: 10, max_profesionales: 5 })],
    },
  ],
};

describe('LandingComponent', () => {
  let subscriptionApi: { getPlans: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<LandingComponent>;

  beforeEach(async () => {
    subscriptionApi = { getPlans: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [LandingComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: SubscriptionApiService, useValue: subscriptionApi },
      ],
    }).compileComponents();
  });

  it('renders the real plan names and monthly prices from the public catalog', () => {
    subscriptionApi.getPlans.mockReturnValue(of(catalog));

    fixture = TestBed.createComponent(LandingComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.querySelector('.landing-pricing')?.textContent ?? '';
    for (const name of ['Individual', 'Básico', 'Premium', 'Pro']) {
      expect(text).toContain(name);
    }
    // Precios mensuales formateados en CLP, como el resto de la app.
    expect(text).toContain('$13.990');
    expect(text).toContain('$31.990');
    expect(text).toContain('$51.990');
    expect(text).toContain('$228.990');
    // La landing muestra el precio MENSUAL: nunca la fila anual del catálogo.
    expect(text).not.toContain('$139.900');
    expect(text).not.toContain('$2.289.900');
  });

  it('shows an inline notice instead of plan cards when the catalog fails', () => {
    subscriptionApi.getPlans.mockReturnValue(throwError(() => ({ status: 0 })));

    fixture = TestBed.createComponent(LandingComponent);
    fixture.detectChanges();

    const section = fixture.nativeElement.querySelector('.landing-pricing') as HTMLElement;
    expect(section.querySelector('.landing-plan')).toBeNull();
    expect(section.textContent).toContain('No pudimos cargar los planes');
  });
});
