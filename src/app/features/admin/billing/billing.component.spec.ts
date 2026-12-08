import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { BillingComponent } from './billing.component';
import { PaymentsApiService } from '@services/api/payments-api.service';
import { BillingPaymentsApiService } from '@services/api/billing-payments-api.service';
import { MessageService } from 'primeng/api';
import { AuthService } from '@services/auth.service';
import { SubscriptionStore } from '@core/stores/subscription.store';
import { HttpErrorService } from '@services/http-error.service';
import { Router } from '@angular/router';
import { environment } from '@env/environment';
import { AuthMeData, BillingPayment, BillingPaymentsResponse, Business, LastPayment, Subscription, UsageData, UsageHistoryData } from '@models';

const business: Business = {
  id: 12,
  name: 'Bookwise',
  rut: '11111111-1',
  email: 'bookwise@test.com',
  address: 'Av. Siempre Viva 123',
  plan: 'premium',
};

function makeMe(): AuthMeData {
  return {
    id: 5,
    name: 'Admin',
    email: 'admin@test.com',
    role: 'admin',
    tenant_id: 12,
    email_verified_at: '2026-09-01T16:00:00Z',
    onboarding_complete: true,
    business,
    businesses: [business],
  } as AuthMeData;
}

const usageData: UsageData = {
  account_id: 5,
  account_reference: 'BW-ZA86KC',
  plan: { slug: 'premium', billing_interval: 'month' },
  tenants: { limit: 5, current: 2 },
  users: { limit: 12, current: 4 },
  businesses: [
    {
      tenant_id: 12,
      professionals: { limit: 3, current: 3 },
      locations: { limit: 3, current: 1 },
    },
  ],
  confirmations: {
    email: {
      limit: 2500,
      consumed: 1200,
      remaining: 1300,
      period_start: '2026-10-01T00:00:00+00:00',
      period_end: '2026-10-31T00:00:00+00:00',
      pack_credit: 0,
      by_tenant: [{ tenant_id: 12, name: 'Bookwise', consumed: 640 }],
    },
    whatsapp: {
      limit: 800,
      consumed: 640,
      remaining: 160,
      period_start: '2026-10-01T00:00:00+00:00',
      period_end: '2026-10-31T00:00:00+00:00',
      pack_credit: 100,
      by_tenant: [{ tenant_id: 12, name: 'Bookwise', consumed: 640 }],
    },
  },
};

const subscriptionData: Subscription = {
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
};

/** Cuerpo de `GET /subscription/usage/history` con el contrato corregido: `series` de
 *  puntos con los envíos COBRADOS (ledger) por canal, como números planos. Los valores
 *  son únicos a propósito: si el componente los reinventa, las aserciones dejan de
 *  cuadrar. El cupo del plan NO viaja en esta payload (sale de GET /subscription/usage). */
const historyPayload: UsageHistoryData = {
  account_id: 5,
  months: 6,
  // Límite efectivo vigente por canal, tal como lo manda el endpoint de la serie.
  // A propósito DISTINTO del de GET /subscription/usage (2500/800): así una aserción
  // distingue de dónde sale el pie del gráfico.
  limit: { email: 3000, whatsapp: 900 },
  series: [
    { month: '2026-01', email: 980, whatsapp: 410 },
    { month: '2026-02', email: 1120, whatsapp: 455 },
    { month: '2026-03', email: 1310, whatsapp: 470 },
    { month: '2026-04', email: 1040, whatsapp: 520 },
    { month: '2026-05', email: 1180, whatsapp: 540 },
    { month: '2026-06', email: 1240, whatsapp: 610 },
  ],
};

/** Formato de miles del componente (es-CL), aplicado a un número del payload. */
const fmtCount = (n: number): string => n.toLocaleString('es-CL');

describe('BillingComponent — plan usage wiring', () => {
  let auth: { me: ReturnType<typeof signal<AuthMeData | null>> };
  let httpError: { handle: ReturnType<typeof vi.fn> };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let usageSignal: ReturnType<typeof signal<UsageData | null>>;
  let subscriptionSignal: ReturnType<typeof signal<Subscription | null>>;
  let errorSignal: ReturnType<typeof signal<{ usage: unknown; subscription: unknown; plans: unknown; usageHistory: unknown }>>;
  let historySignal: ReturnType<typeof signal<UsageHistoryData | null>>;
  let lastPaymentSignal: ReturnType<typeof signal<LastPayment | null>>;
  let loadUsage: ReturnType<typeof vi.fn>;
  let loadSubscription: ReturnType<typeof vi.fn>;
  let loadUsageHistory: ReturnType<typeof vi.fn>;
  let component: BillingComponent;

  beforeEach(async () => {
    auth = { me: signal(makeMe() as AuthMeData | null) };
    httpError = { handle: vi.fn() };
    router = { navigate: vi.fn() };
    usageSignal = signal<UsageData | null>(usageData);
    subscriptionSignal = signal<Subscription | null>(subscriptionData);
    errorSignal = signal({ usage: null, subscription: null, plans: null, usageHistory: null });
    historySignal = signal<UsageHistoryData | null>(historyPayload);
    lastPaymentSignal = signal<LastPayment | null>(null);
    loadUsage = vi.fn();
    loadSubscription = vi.fn();
    loadUsageHistory = vi.fn();

    const fakeStore = {
      usage: usageSignal,
      subscription: subscriptionSignal,
      lastPayment: lastPaymentSignal,
      usageHistory: historySignal,
      loading: signal({ usage: false, subscription: false, plans: false, usageHistory: false }),
      error: errorSignal,
      loadUsage,
      loadSubscription,
      loadUsageHistory,
      loadPlans: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [BillingComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: auth },
        // providers que introduce la card de medio de pago anidada.
        { provide: PaymentsApiService, useValue: { getMethods: vi.fn(() => of({ data: [] })), startEnrollment: vi.fn(), removeMethod: vi.fn() } },
        { provide: BillingPaymentsApiService, useValue: { getPayments: vi.fn(() => of({ data: [], meta: { current_page: 1, from: null, last_page: 1, per_page: 25, to: null, total: 0 } })) } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        { provide: SubscriptionStore, useValue: fakeStore },
        { provide: HttpErrorService, useValue: httpError },
        { provide: Router, useValue: router },
      ],
    }).compileComponents();

    component = TestBed.createComponent(BillingComponent).componentInstance;
  });

  it('builds the usage metrics from the cached store usage', () => {
    component.ngOnInit();

    expect(loadUsage).toHaveBeenCalledTimes(1);
    expect(component.loading()).toBe(false);

    const metrics = component.usageMetrics();
    expect(metrics.map((m) => m.key)).toEqual([
      'tenants',
      'users',
      'professionals',
      'locations',
      'email',
      'whatsapp',
    ]);

    const tenants = metrics[0];
    expect(tenants.used).toBe(2);
    expect(tenants.limit).toBe(5);
    expect(tenants.remaining).toBe(3);

    const users = metrics[1];
    expect(users.used).toBe(4);
    expect(users.limit).toBe(12);

    // professionals/locations = suma de `businesses[]`
    const professionals = metrics[2];
    expect(professionals.used).toBe(3);
    expect(professionals.limit).toBe(3);

    const locations = metrics[3];
    expect(locations.used).toBe(1);
    expect(locations.limit).toBe(3);

    const email = metrics[4];
    expect(email.used).toBe(1200);
    expect(email.limit).toBe(2500);
    expect(email.remaining).toBe(1300);
    expect(email.byTenantLabel).toContain('Bookwise');

    const whatsapp = metrics[5];
    expect(whatsapp.used).toBe(640);
    expect(whatsapp.limit).toBe(800);
    expect(whatsapp.remaining).toBe(160);
  });

  it('maps tenant_id → name from AuthService.me().businesses', () => {
    component.ngOnInit();

    const email = component.usageMetrics().find((m) => m.key === 'email')!;
    expect(email.byTenantLabel).toBe('Bookwise: 640');
  });

  it('renders empty metrics when usage is null', () => {
    usageSignal.set(null);
    component.ngOnInit();

    expect(component.usageMetrics()).toEqual([]);
  });

  it('goToPlans navigates to /admin/planes/administrar', () => {
    component.goToPlans();

    expect(router.navigate).toHaveBeenCalledWith(['/admin/planes/administrar']);
  });

  it('loads the real plan from the cached subscription and renders its price and period', () => {
    component.ngOnInit();

    expect(loadSubscription).toHaveBeenCalledTimes(1);
    expect(component.planName()).toBe('Premium');
    expect(component.planPriceLabel()).toContain('51.990');
    expect(component.periodStart()).toContain('oct');
    expect(component.periodEnd()).toContain('oct');
  });

  it('derives account id, renewal date and interval from the real endpoints', () => {
    component.ngOnInit();

    // account_id desde GET /usage; next_billing_at desde GET /subscription.
    expect(component.accountId()).toBe('5');
    expect(component.renewalDate()).toContain('2026');
    expect(component.billingIntervalLabel()).toBe(component.lang.t('billing.monthly_billing'));
  });

  it('derives the public account reference from the endpoint without exposing the PK', () => {
    component.ngOnInit();

    // account_reference es la referencia pública; no se usa el account_id=5.
    expect(component.accountRef()).toBe('BW-ZA86KC');
  });

  it('flags only the metrics that already consumed their full limit', () => {
    component.ngOnInit();

    const metrics = component.usageMetrics();
    const byKey = (key: string) => metrics.find((m) => m.key === key)!;

    // professionals = 3/3 → en el máximo (muestra CTA de upgrade).
    expect(component.isAtLimit(byKey('professionals'))).toBe(true);
    // el resto todavía tiene cupo → sin CTA.
    expect(component.isAtLimit(byKey('locations'))).toBe(false);
    expect(component.isAtLimit(byKey('tenants'))).toBe(false);
    expect(component.isAtLimit(byKey('email'))).toBe(false);
  });

  it('derives plan features from the real plan limits plus active add-ons', () => {
    component.ngOnInit();

    const features = component.planFeatures();
    expect(features.join(' | ')).toContain('negocios');
    expect(features.join(' | ')).toContain('profesionales');
    // whatsapp pack_credit=100 → aparece como add-on
    expect(features.join(' | ')).toContain('créditos WhatsApp');
  });

  // ── Consumo mensual: serie REAL de confirmaciones ──────────────────────────

  it('asks the store for the 6-month usage history on init', () => {
    component.ngOnInit();

    expect(loadUsageHistory).toHaveBeenCalledWith(6);
  });

  it('builds the consumption chart from the points of the real usage-history payload', () => {
    component.ngOnInit();

    expect(component.hasConsumptionHistory()).toBe(true);

    const data = component.consumptionData();
    expect(data.labels).toHaveLength(historyPayload.series.length);
    // Los meses salen del `month` ISO del payload, no del reloj del navegador.
    expect(data.labels[0]).toContain('ene');
    expect(data.labels[4]).toContain('may');

    expect(data.datasets).toHaveLength(2);
    expect(data.datasets[0].label).toBe(component.lang.t('billing.usage.email'));
    expect(data.datasets[1].label).toBe(component.lang.t('billing.usage.whatsapp'));
    // Confirmaciones COBRADAS por mes, tal cual vienen en el punto (números planos).
    expect(data.datasets[0].data).toEqual(historyPayload.series.map((point) => point.email));
    expect(data.datasets[1].data).toEqual(historyPayload.series.map((point) => point.whatsapp));
  });

  it('re-derives the series when the stored history changes (no invented numbers)', () => {
    component.ngOnInit();

    const updated: UsageHistoryData = {
      account_id: 5,
      months: 1,
      series: [{ month: '2026-07', email: 7, whatsapp: 3 }],
    };
    historySignal.set(updated);

    const data = component.consumptionData();
    expect(component.consumptionLabels()).toHaveLength(1);
    expect(data.labels[0]).toContain('jul');
    expect(data.datasets[0].data).toEqual(updated.series.map((point) => point.email));
    expect(data.datasets[1].data).toEqual(updated.series.map((point) => point.whatsapp));
  });

  it('captions the chart with the effective limits the series payload carries', () => {
    component.ngOnInit();

    const caption = component.consumptionLimitsLabel();
    // Contrato final: `data.limit` viaja con la serie (plan + packs), no con /usage.
    expect(caption).toContain(fmtCount(historyPayload.limit!.email));
    expect(caption).toContain(fmtCount(historyPayload.limit!.whatsapp));
    expect(caption).toContain(component.lang.t('billing.usage.email'));
    expect(caption).toContain(component.lang.t('billing.usage.whatsapp'));
  });

  it('falls back to the usage payload limits when the series omits them', () => {
    historySignal.set({ account_id: 5, months: 6, series: historyPayload.series });
    component.ngOnInit();

    const caption = component.consumptionLimitsLabel();
    expect(caption).toContain(fmtCount(usageData.confirmations.email.limit));
    expect(caption).toContain(fmtCount(usageData.confirmations.whatsapp.limit));
    // El cupo no toca la serie: los datos siguen siendo los del payload.
    expect(component.consumptionData().datasets[0].data).toEqual(
      historyPayload.series.map((point) => point.email),
    );
  });

  it('omits the limits caption only when neither payload carries them', () => {
    usageSignal.set(null);
    historySignal.set({ account_id: 5, months: 6, series: historyPayload.series });
    component.ngOnInit();

    expect(component.hasConsumptionHistory()).toBe(true);
    expect(component.consumptionLimitsLabel()).toBe('');

    // Con el `limit` de la serie alcanza, aunque /usage no haya llegado.
    historySignal.set(historyPayload);
    expect(component.consumptionLimitsLabel()).toContain(fmtCount(historyPayload.limit!.email));
  });

  // ── Cobertura del ledger: los meses previos NO son «consumo cero» ─────────────
  // El registro de envíos cobrados existe desde el 2026-11 (migración 2026_11_29_000002).
  // Los meses anteriores vuelven en 0 porque no hay registro, no porque no hubiera
  // consumo: mostrarlos como cero sería mentir con el gráfico.

  it('leaves pre-coverage months as gaps instead of plotting them as zero', () => {
    historySignal.set({
      ...historyPayload,
      coverage_start: '2026-05',
      series: [
        { month: '2026-04', email: 0, whatsapp: 0 },
        { month: '2026-05', email: 1180, whatsapp: 540 },
        { month: '2026-06', email: 1240, whatsapp: 610 },
      ],
    });

    const data = component.consumptionData();
    // 2026-04 es anterior a la cobertura: hueco, no un cero dibujado.
    expect(data.datasets[0].data).toEqual([null, 1180, 1240]);
    expect(data.datasets[1].data).toEqual([null, 540, 610]);
  });

  it('plots every month when the payload declares no coverage start', () => {
    const data = component.consumptionData();
    expect(data.datasets[0].data).toEqual(historyPayload.series.map((point) => point.email));
  });

  it('explains the gap with the first month that has records', () => {
    expect(component.coverageGapLabel()).toBe('');

    historySignal.set({ ...historyPayload, coverage_start: '2026-05' });
    const copy = component.coverageGapLabel();
    expect(copy).toContain(component.lang.t('billing.consumption_coverage_gap', { month: 'may 2026' }));
    // El copy dice que no hay datos, nunca que el consumo fue cero ni que fueron intentos.
    expect(copy.toLowerCase()).not.toContain('intento');
    expect(copy.toLowerCase()).not.toContain('cero');
  });

  it('keeps the period bars and drops the chart when there are no history points', () => {
    historySignal.set({ account_id: 5, months: 6, series: [] });

    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // La tarjeta tiene DOS fuentes: el consumo del período manda aunque falte la serie.
    expect(el.querySelectorAll('.consume-rows__item')).toHaveLength(2);
    expect(el.querySelector('p-chart')).toBeNull();
    expect(el.querySelector('canvas')).toBeNull();
    expect(el.querySelector('.consume-limits')).toBeNull();
    // Sin serie NO hay estado vacío: hay datos del período.
    expect(el.querySelector('.consume-empty')).toBeNull();
  });

  it('shows the empty state only when neither the series nor the period payload arrived', () => {
    usageSignal.set(null);
    historySignal.set({ account_id: 5, months: 6, series: [] });

    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const copy = fixture.componentInstance.lang.t('billing.consumption_unavailable');
    expect(el.querySelector('.consume-empty')?.textContent).toContain(copy);
    // El endpoint existe: el copy no puede culpar a la falta de API.
    expect(copy).not.toContain('API');
    expect(el.querySelector('p-chart')).toBeNull();
    expect(el.querySelectorAll('.consume-rows__item')).toHaveLength(0);
  });

});

// El contrato de la serie (URL + `months`) y su caché viven en la capa store/service,
// así que acá se ejercitan con el `SubscriptionStore` y `HttpTestingController` reales.
describe('SubscriptionStore — GET /subscription/usage/history', () => {
  const historyUrl = `${environment.apiUrl}/subscription/usage/history`;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('requests the history with months=6 by default and stores the real series', () => {
    const store = TestBed.inject(SubscriptionStore);

    store.loadUsageHistory();
    const req = httpMock.expectOne((r) => r.url === historyUrl);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('months')).toBe('6');
    expect(store.loading().usageHistory).toBe(true);

    req.flush({ data: historyPayload });

    expect(store.usageHistory()?.series).toEqual(historyPayload.series);
    expect(store.usageHistory()?.account_id).toBe(historyPayload.account_id);
    expect(store.loading().usageHistory).toBe(false);
    expect(store.error().usageHistory).toBeNull();
  });

  it('forwards an explicit months window instead of hardcoding 6', () => {
    const store = TestBed.inject(SubscriptionStore);

    store.loadUsageHistory(3);
    const req = httpMock.expectOne((r) => r.url === historyUrl);
    expect(req.request.params.get('months')).toBe('3');
    req.flush({ data: { account_id: 5, months: 3, series: [] } });
  });

  it('keeps the series null and records the 404 while the endpoint is not deployed', () => {
    const store = TestBed.inject(SubscriptionStore);

    store.loadUsageHistory();
    const req = httpMock.expectOne((r) => r.url === historyUrl);
    req.flush({ error: 'not_found' }, { status: 404, statusText: 'Not Found' });

    expect(store.usageHistory()).toBeNull();
    expect(store.loading().usageHistory).toBe(false);
    expect(store.error().usageHistory?.status).toBe(404);
    // Un fallo NO se cachea como carga exitosa: el próximo montaje reintenta.
    expect(store.loaded().usageHistory).toBe(false);
  });

  it('does not cancel the in-flight request when asked again (single round-trip, flag not stranded)', () => {
    const store = TestBed.inject(SubscriptionStore);

    // `match`/`expectOne` consumen la petición de `open`, así que se acumulan a mano.
    const requests: TestRequest[] = [];
    const drain = () => requests.push(...httpMock.match((r) => r.url === historyUrl));

    store.loadUsageHistory(6);
    drain();
    expect(requests).toHaveLength(1);

    // Segundo disparo mientras la petición está en vuelo (router recrea billing → ngOnInit).
    store.loadUsageHistory(6);
    store.loadUsageHistory(6);
    drain();

    expect(requests).toHaveLength(1); // un solo round-trip: no se reemite la petición
    expect(requests[0].cancelled).toBe(false);
    expect(store.loading().usageHistory).toBe(true);

    requests[0].flush({ data: historyPayload });

    expect(store.loading().usageHistory).toBe(false);
    expect(store.usageHistory()?.series).toEqual(historyPayload.series);
  });
});

// El ciclo de vida real (re-entrancy, reintento tras fallo, caché) solo se prueba
// montando el componente contra el `SubscriptionStore` real y `HttpTestingController`:
// con el store falseado, un store que cancela la petición y deja `loading` colgado
// seguiría pasando.
describe('BillingComponent — monthly consumption over the real store', () => {
  const usageUrl = `${environment.apiUrl}/subscription/usage`;
  const subscriptionUrl = `${environment.apiUrl}/subscription`;
  const historyUrl = `${usageUrl}/history`;

  let httpMock: HttpTestingController;
  let httpError: { handle: ReturnType<typeof vi.fn> };
  let store: InstanceType<typeof SubscriptionStore>;
  /** Todas las peticiones de histórico emitidas en el test (incluye las canceladas). */
  let historyRequests: TestRequest[];

  beforeEach(async () => {
    httpError = { handle: vi.fn() };
    historyRequests = [];

    await TestBed.configureTestingModule({
      imports: [BillingComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { me: signal(makeMe() as AuthMeData | null) } },
        { provide: PaymentsApiService, useValue: { getMethods: vi.fn(() => of({ data: [] })), startEnrollment: vi.fn(), removeMethod: vi.fn() } },
        { provide: BillingPaymentsApiService, useValue: { getPayments: vi.fn(() => of({ data: [], meta: { current_page: 1, from: null, last_page: 1, per_page: 25, to: null, total: 0 } })) } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        { provide: HttpErrorService, useValue: httpError },
        { provide: Router, useValue: { navigate: vi.fn() } },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    store = TestBed.inject(SubscriptionStore);
  });

  afterEach(() => httpMock.verify());

  /** Responde los dos endpoints que YA existen; el histórico queda en vuelo a propósito. */
  function flushAccountEndpoints(): void {
    for (const req of httpMock.match((r) => r.url === usageUrl)) req.flush({ data: usageData });
    for (const req of httpMock.match((r) => r.url === subscriptionUrl)) req.flush({ data: subscriptionData });
  }

  /** Monta billing (lo que hace el router al entrar a la pantalla). */
  function mount(): ComponentFixture<BillingComponent> {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();
    flushAccountEndpoints();
    fixture.detectChanges();
    // `match` consume la petición de `open` (una cancelada desaparece de ahí), por eso
    // se acumulan las referencias y se las interroga con `TestRequest.cancelled`.
    historyRequests.push(...httpMock.match((r) => r.url === historyUrl));
    return fixture;
  }

  it('renders the empty state after a real 404 and leaves the load retryable', () => {
    const fixture = mount();

    expect(historyRequests).toHaveLength(1);
    historyRequests[0].flush({ error: 'not_found' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // 404 de la serie: se cae el gráfico, pero el consumo del período (GET /usage) sigue.
    expect(el.querySelector('p-chart')).toBeNull();
    expect(el.querySelector('.consume-limits')).toBeNull();
    expect(el.querySelectorAll('.consume-rows__item')).toHaveLength(2);

    // El 404 degrada en silencio: no dispara toast ni se confunde con el uso.
    expect(httpError.handle).not.toHaveBeenCalled();
    expect(store.error().usage).toBeNull();
    expect(store.error().usageHistory?.status).toBe(404);

    // Un fallo no cuenta como carga exitosa → un montaje posterior reintenta.
    expect(store.loaded().usageHistory).toBe(false);
    expect(store.loading().usageHistory).toBe(false);
    expect(store.usageHistory()).toBeNull();
  });

  it('keeps the in-flight history alive across a remount and renders the chart when it lands', () => {
    const first = mount();
    expect(historyRequests).toHaveLength(1);
    const inFlight = historyRequests[0];
    first.destroy();

    // El router recrea la pantalla: ngOnInit vuelve a pedir el histórico.
    const second = mount();

    expect(historyRequests).toHaveLength(1); // ningún segundo round-trip
    expect(inFlight.cancelled).toBe(false); // y la petición en vuelo sigue viva
    expect(store.loading().usageHistory).toBe(true);

    inFlight.flush({ data: historyPayload });
    second.detectChanges();

    expect(store.loading().usageHistory).toBe(false);
    expect(store.usageHistory()?.series).toEqual(historyPayload.series);

    const el = second.nativeElement as HTMLElement;
    expect(el.querySelector('p-chart')).not.toBeNull();
    expect(el.querySelector('.consume-empty')).toBeNull();
    expect(el.querySelector('.consume-limits')).not.toBeNull();
  });

  it('retries the history after a failure instead of caching the failure for the session', () => {
    const first = mount();
    historyRequests[0].flush({ error: 'not_found' }, { status: 404, statusText: 'Not Found' });
    expect(store.loading().usageHistory).toBe(false);
    expect(store.loaded().usageHistory).toBe(false);
    first.destroy();

    const second = mount();

    expect(historyRequests).toHaveLength(2); // el fallo NO se cachea: se reintenta
    const retry = historyRequests[1];
    expect(retry.request.params.get('months')).toBe('6');
    expect(retry.cancelled).toBe(false);
    retry.flush({ data: historyPayload });
    second.detectChanges();

    expect(store.loaded().usageHistory).toBe(true);
    expect(store.usageHistory()?.series).toEqual(historyPayload.series);

    const el = second.nativeElement as HTMLElement;
    expect(el.querySelector('p-chart')).not.toBeNull();
    expect(el.querySelector('.consume-empty')).toBeNull();
  });

  it('still serves a successful load from the cache across a remount', () => {
    const first = mount();
    historyRequests[0].flush({ data: historyPayload });
    first.detectChanges();
    first.destroy();

    const second = mount();

    // Sin invalidación no hay segundo round-trip: la serie ya está cacheada.
    expect(historyRequests).toHaveLength(1);
    expect(store.loaded().usageHistory).toBe(true);

    const el = second.nativeElement as HTMLElement;
    expect(el.querySelector('p-chart')).not.toBeNull();
    expect(el.querySelector('.consume-empty')).toBeNull();
  });
});

// ── Cabecera de período, cargos por período y banda de estado ────────────────
// El período ES la cabecera de la pantalla (design/facturacion-periodos/01).
// Todo lo que se afirma acá sale de datos que la pantalla ya consume:
// GET /subscription (+ last_payment), GET /subscription/usage y GET /payments.

const chargeA: BillingPayment = {
  id: 41,
  kind: 'recurring',
  provider: 'transbank_oneclick_mall',
  provider_transaction_id: 'TX-A',
  amount_clp: 34990,
  currency: 'CLP',
  status: 'succeeded',
  failure_code: null,
  paid_at: '2026-09-12T10:00:00Z',
  created_at: '2026-09-12T10:00:00Z',
};

const chargeB: BillingPayment = {
  id: 42,
  kind: 'manual',
  provider: 'transbank_oneclick_mall',
  provider_transaction_id: 'TX-B',
  amount_clp: 10000,
  currency: 'CLP',
  status: 'succeeded',
  failure_code: null,
  paid_at: '2026-09-20T10:00:00Z',
  created_at: '2026-09-20T10:00:00Z',
};

/** Septiembre 2026: 2 cargos, $44.990 en total. */
const septemberCharges: BillingPaymentsResponse = {
  data: [chargeA, chargeB],
  meta: { current_page: 1, from: 1, last_page: 1, per_page: 25, to: 2, total: 2 },
};

describe('BillingComponent — period header, period charges and account band', () => {
  let auth: { me: ReturnType<typeof signal<AuthMeData | null>> };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let subscriptionSignal: ReturnType<typeof signal<Subscription | null>>;
  let lastPaymentSignal: ReturnType<typeof signal<LastPayment | null>>;
  let getPayments: ReturnType<typeof vi.fn>;
  let fixtures: ComponentFixture<BillingComponent>[];

  beforeEach(async () => {
    auth = { me: signal(makeMe() as AuthMeData | null) };
    router = { navigate: vi.fn() };
    subscriptionSignal = signal<Subscription | null>(subscriptionData);
    lastPaymentSignal = signal<LastPayment | null>(null);
    getPayments = vi.fn(() => of(septemberCharges));
    fixtures = [];

    const fakeStore = {
      usage: signal<UsageData | null>(usageData),
      subscription: subscriptionSignal,
      lastPayment: lastPaymentSignal,
      usageHistory: signal<UsageHistoryData | null>(historyPayload),
      loading: signal({ usage: false, subscription: false, plans: false, usageHistory: false }),
      error: signal({ usage: null, subscription: null, plans: null, usageHistory: null }),
      loadUsage: vi.fn(),
      loadSubscription: vi.fn(),
      loadUsageHistory: vi.fn(),
      loadPlans: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [BillingComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: auth },
        { provide: PaymentsApiService, useValue: { getMethods: vi.fn(() => of({ data: [] })), startEnrollment: vi.fn(), removeMethod: vi.fn() } },
        { provide: BillingPaymentsApiService, useValue: { getPayments } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        { provide: SubscriptionStore, useValue: fakeStore },
        { provide: HttpErrorService, useValue: { handle: vi.fn() } },
        { provide: Router, useValue: router },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    for (const fixture of fixtures) fixture.destroy();
  });

  function mount(): ComponentFixture<BillingComponent> {
    const fixture = TestBed.createComponent(BillingComponent);
    fixtures.push(fixture);
    fixture.detectChanges();
    return fixture;
  }

  /** Orden de las tarjetas del período actual en el DOM. */
  function cardOrder(el: HTMLElement): (string | null)[] {
    return Array.from(el.querySelectorAll('[data-card]')).map((node) => node.getAttribute('data-card'));
  }

  it('opens on the current period (last of the 12) with only the back arrow enabled', () => {
    const fixture = mount();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance;

    // 12 meses que terminan en el mes de current_period_start (octubre 2026).
    expect(component.periods()).toHaveLength(12);
    expect(component.periods()[0]).toMatchObject({ year: 2025, month: 10 });
    expect(component.periods()[11]).toMatchObject({ year: 2026, month: 9 });
    expect(component.selectedPeriod()).toMatchObject({ year: 2026, month: 9 });
    expect(component.isCurrentPeriod()).toBe(true);

    const prev = el.querySelector('[data-testid="period-prev"]') as HTMLButtonElement;
    const next = el.querySelector('[data-testid="period-next"]') as HTMLButtonElement;
    expect(prev.disabled).toBe(false);
    expect(next.disabled).toBe(true);
    expect(prev.getAttribute('aria-label')).toBe(component.lang.t('billing.period.prev'));
    expect(next.getAttribute('aria-label')).toBe(component.lang.t('billing.period.next'));

    expect(el.querySelector('.billing__period-year')?.textContent?.trim()).toBe('2026');
    expect(el.querySelector('.billing__period-title')?.textContent?.toLowerCase()).toContain('oct');
    expect(el.querySelector('[data-testid="period-current-chip"]')?.textContent).toContain(
      component.lang.t('billing.period.current_chip'),
    );
  });

  it('moves one month back with ‹ and re-enables › until the current period', () => {
    const fixture = mount();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance;

    (el.querySelector('[data-testid="period-prev"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(component.selectedPeriod()).toMatchObject({ year: 2026, month: 8 });
    expect(component.isCurrentPeriod()).toBe(false);
    expect(el.querySelector('.billing__period-title')?.textContent?.toLowerCase()).toContain('sep');
    expect(el.querySelector('[data-testid="period-current-chip"]')).toBeNull();

    const next = el.querySelector('[data-testid="period-next"]') as HTMLButtonElement;
    expect(next.disabled).toBe(false);

    next.click();
    fixture.detectChanges();

    expect(component.selectedPeriod()).toMatchObject({ year: 2026, month: 9 });
    expect(component.isCurrentPeriod()).toBe(true);
    expect((el.querySelector('[data-testid="period-next"]') as HTMLButtonElement).disabled).toBe(true);
    expect(el.querySelector('[data-testid="period-current-chip"]')).not.toBeNull();
  });

  it('renders the current-period cards in the artboard order and asks for no charges', () => {
    const fixture = mount();
    const el = fixture.nativeElement as HTMLElement;

    expect(cardOrder(el)).toEqual(['plan', 'details', 'consumption', 'usage', 'payment', 'billing-day']);
    expect(el.querySelector('[data-card="charges"]')).toBeNull();
    expect(getPayments).not.toHaveBeenCalled();
  });

  it('replaces the current-state cards with the month charges on a past period', () => {
    const fixture = mount();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance;

    component.previousPeriod();
    fixture.detectChanges();

    // from/to = primer y último día del mes consultado (contrato de GET /payments).
    expect(getPayments).toHaveBeenCalledTimes(1);
    expect(getPayments).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-09-30' });

    expect(el.querySelector('[data-card="plan"]')).toBeNull();
    expect(el.querySelector('[data-card="consumption"]')).toBeNull();
    expect(el.querySelector('[data-card="usage"]')).toBeNull();
    expect(el.querySelector('[data-card="payment"]')).toBeNull();

    const charges = el.querySelector('[data-card="charges"]') as HTMLElement;
    expect(charges).not.toBeNull();
    expect(charges.textContent).toContain(component.lang.t('billing.period.charges_title'));
    expect(charges.textContent).toContain(component.lang.t('billing.period.charges_count', { n: '2' }));
    expect(charges.textContent).toContain('$44.990');
    // La brecha honesta: plan, cupos y confirmaciones no se guardan por período.
    expect(charges.textContent).toContain(component.lang.t('billing.period.charges_no_history'));
  });

  it('shows the account up to date with the next automatic charge date', () => {
    const fixture = mount();
    const component = fixture.componentInstance;
    const band = (fixture.nativeElement as HTMLElement).querySelector('.billing__status') as HTMLElement;

    expect(band.getAttribute('role')).toBe('status');
    expect(band.getAttribute('data-state')).toBe('ok');
    expect(band.textContent).toContain(component.lang.t('billing.period.status.ok_title'));
    expect(band.textContent).toContain(component.renewalDate());

    // Nada de reintentos ni gracia: eso no lo sabe esta pantalla.
    expect((band.textContent ?? '').toLowerCase()).not.toContain('gracia');
    expect((band.textContent ?? '').toLowerCase()).not.toContain('reintent');
  });

  it('marks a pending subscription as a scheduled charge on next_billing_at', () => {
    subscriptionSignal.set({ ...subscriptionData, status: 'pending' });
    const fixture = mount();
    const component = fixture.componentInstance;
    const band = (fixture.nativeElement as HTMLElement).querySelector('.billing__status') as HTMLElement;

    expect(band.getAttribute('data-state')).toBe('due');
    expect(band.textContent).toContain(component.lang.t('billing.period.status.due_title'));
    expect(band.textContent).toContain(component.renewalDate());
    expect((band.textContent ?? '').toLowerCase()).not.toContain('gracia');
    expect((band.textContent ?? '').toLowerCase()).not.toContain('reintent');
  });

  it('shows the mapped failure reason and the real card CTA on a failed last payment', () => {
    lastPaymentSignal.set({
      id: 12,
      kind: 'recurring',
      status: 'failed',
      failure_code: 'rejection',
      paid_at: null,
      amount_clp: 51990,
    });
    const fixture = mount();
    const component = fixture.componentInstance;
    const band = (fixture.nativeElement as HTMLElement).querySelector('.billing__status') as HTMLElement;

    expect(band.getAttribute('data-state')).toBe('failed');
    expect(band.textContent).toContain(component.lang.t('billing.period.status.failed_title'));
    // Mismo mapeo que my-plan: failure_code → plans.pending_reason.<code>.
    expect(band.textContent).toContain(component.lang.t('plans.pending_reason.rejection'));

    // No hay ruta de inscripción propia: el CTA ancla a la sección real de la página.
    const cta = band.querySelector('a') as HTMLAnchorElement;
    expect(cta).not.toBeNull();
    expect(cta.textContent).toContain(component.lang.t('billing.period.status.update_card'));
    expect(cta.getAttribute('href')).toBe('#billing-payment-method');

    expect((band.textContent ?? '').toLowerCase()).not.toContain('gracia');
    expect((band.textContent ?? '').toLowerCase()).not.toContain('reintent');
  });

  it('toggles the slide animation class when the period changes', () => {
    const fixture = mount();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance;

    const before = el.querySelector('.billing__slide') as HTMLElement;
    expect(before.classList.contains('billing__slide--animating')).toBe(false);

    component.previousPeriod();
    fixture.detectChanges();

    const after = el.querySelector('.billing__slide') as HTMLElement;
    expect(component.slideAnimating()).toBe(true);
    expect(after.classList.contains('billing__slide--animating')).toBe(true);
    expect(after.getAttribute('data-direction')).toBe('back');
  });
});

// ── Alcance de cada cupo: cuenta vs sucursal ──────────────────────────────────
// «Usuarios» son roles de gestión de toda la cuenta y «Profesionales» se cuentan
// por sucursal. El plan no lo dice en ningún lado, así que cada tarjeta declara su
// alcance y la etiqueta nombra el rol.

describe('BillingComponent — alcance de los cupos del plan', () => {
  let fixtures: ComponentFixture<BillingComponent>[];
  let cupoUsage: ReturnType<typeof signal<UsageData | null>>;

  beforeEach(async () => {
    fixtures = [];
    cupoUsage = signal<UsageData | null>(usageData);
    const fakeStore = {
      usage: cupoUsage,
      subscription: signal<Subscription | null>(subscriptionData),
      lastPayment: signal<LastPayment | null>(null),
      usageHistory: signal<UsageHistoryData | null>(historyPayload),
      loading: signal({ usage: false, subscription: false, plans: false, usageHistory: false }),
      error: signal({ usage: null, subscription: null, plans: null, usageHistory: null }),
      loadUsage: vi.fn(),
      loadSubscription: vi.fn(),
      loadUsageHistory: vi.fn(),
      loadPlans: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [BillingComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: { me: signal(makeMe() as AuthMeData | null) } },
        {
          provide: PaymentsApiService,
          useValue: { getMethods: vi.fn(() => of({ data: [] })), startEnrollment: vi.fn(), removeMethod: vi.fn() },
        },
        {
          provide: BillingPaymentsApiService,
          useValue: {
            getPayments: vi.fn(() =>
              of({ data: [], meta: { current_page: 1, from: 0, last_page: 1, per_page: 25, to: 0, total: 0 } }),
            ),
          },
        },
        { provide: MessageService, useValue: { add: vi.fn() } },
        { provide: SubscriptionStore, useValue: fakeStore },
        { provide: HttpErrorService, useValue: { handle: vi.fn() } },
        { provide: Router, useValue: { navigate: vi.fn() } },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    for (const fixture of fixtures) fixture.destroy();
  });

  function mount(): ComponentFixture<BillingComponent> {
    const fixture = TestBed.createComponent(BillingComponent);
    fixtures.push(fixture);
    fixture.detectChanges();
    return fixture;
  }

  // ── Cuenta por encima del tope (rebalanceo de la grilla) ─────────────────────
  // El único eje que BAJA es usuarios: una cuenta con 7 y tope 6 queda por encima.
  // Conserva todo, no puede sumar más, y la barra no puede desbordar el riel.

  it('clamps the bar at 100% and keeps the real percentage on the chip', () => {
    cupoUsage.set({ ...usageData, users: { limit: 6, current: 7 } });
    const component = mount().componentInstance;
    const users = component.usageMetrics().find((m) => m.key === 'users')!;

    expect(component.isOverLimit(users)).toBe(true);
    expect(component.pctOf(users)).toBe(100); // barra recortada: no desborda
    expect(component.usagePercent(users)).toBe(117); // el dato real, sin maquillar
    expect(component.usageStatus(users)).toBe('danger');
  });

  it('reports the overflow instead of a negative remaining', () => {
    cupoUsage.set({ ...usageData, users: { limit: 6, current: 7 } });
    const component = mount().componentInstance;
    const users = component.usageMetrics().find((m) => m.key === 'users')!;

    const hint = component.usageHint(users);
    expect(hint).toContain(component.lang.t('billing.usage.over_limit', { n: '1' }));
    expect(hint).not.toContain('-');
  });

  it('keeps a metric under its cap untouched', () => {
    const component = mount().componentInstance;
    const tenants = component.usageMetrics().find((m) => m.key === 'tenants')!;

    expect(component.isOverLimit(tenants)).toBe(false);
    expect(component.pctOf(tenants)).toBe(40);
    expect(component.usagePercent(tenants)).toBe(40);
  });

  it('declares account scope for negocios y usuarios, and per-business scope for profesionales y sucursales', () => {
    const component = mount().componentInstance;
    const metric = (key: string) => component.usageMetrics().find((m) => m.key === key)!;

    expect(metric('tenants').scopeKey).toBe('billing.usage.scope.account');
    expect(metric('users').scopeKey).toBe('billing.usage.scope.account_management');

    // Estos dos se cuentan DENTRO de cada negocio: el tope mostrado es el de cada uno.
    expect(metric('professionals').scopeKey).toBe('billing.usage.scope.per_business');
    expect(metric('professionals').scopeParams).toEqual({ n: '3' });
    expect(metric('locations').scopeKey).toBe('billing.usage.scope.per_business');
    expect(metric('locations').scopeParams).toEqual({ n: '3' });
  });

  it('names the remaining quota as a total for the per-business axes', () => {
    const component = mount().componentInstance;
    const metric = (key: string) => component.usageMetrics().find((m) => m.key === key)!;

    // Cuenta entera: «N restantes» ya es el total de la cuenta.
    expect(metric('tenants').hintKey).toBe('billing.usage.remaining_hint');
    expect(metric('users').hintKey).toBe('billing.usage.remaining_hint');

    // Por negocio: el uso se suma entre sucursales, así que el restante también.
    expect(metric('professionals').hintKey).toBe('billing.usage.remaining_hint_total');
    expect(metric('locations').hintKey).toBe('billing.usage.remaining_hint_total');
    // Sucursales 1/3 ⇒ 2 restantes en total (suma entre negocios).
    expect(component.usageHint(metric('locations'))).toContain('2 restantes en total');
  });

  it('renders the scope line inside every quota card', () => {    const fixture = mount();
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;

    const scopes = Array.from(el.querySelectorAll('.usage__scope')).map((n) => n.textContent?.trim());
    expect(scopes).toHaveLength(4); // negocios, usuarios, profesionales, sucursales
    expect(scopes[0]).toContain(component.lang.t('billing.usage.scope.account'));
    expect(scopes[2]).toContain(component.lang.t('billing.usage.scope.per_business', { n: '3' }));
  });

  // ── Tarjeta unificada de «Uso del plan» (artboard 01) ────────────────────────
  // El diseño junta los cuatro cupos en UNA tarjeta; las confirmaciones no son
  // cupo de plan sino consumo del período y viven en su propia tarjeta.

  it('splits the metrics into plan quotas and period confirmations', () => {
    const component = mount().componentInstance;

    expect(component.quotaMetrics().map((m) => m.key)).toEqual([
      'tenants',
      'users',
      'professionals',
      'locations',
    ]);
    expect(component.confirmationMetrics().map((m) => m.key)).toEqual(['email', 'whatsapp']);
  });

  it('renders the four quotas inside a single card instead of six separate ones', () => {
    const fixture = mount();
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    const card = el.querySelector('[data-card="usage"]') as HTMLElement;

    expect(card).not.toBeNull();
    expect(card.querySelectorAll('.usage__row')).toHaveLength(4);
    // Una SOLA tarjeta de uso (la unificada), no seis tarjetas sueltas.
    expect(card.querySelectorAll('.usage-card')).toHaveLength(1);
    expect(el.querySelectorAll('.usage-card')).toHaveLength(1);
    // La cifra usado/tope sigue visible por cupo (negocios: 2 de 5).
    expect(card.textContent).toContain(
      component.lang.t('billing.usage.allowed', { used: '2', limit: '5' }),
    );
  });

  it('names usuarios as management users and flags profesionales per business in the plan checklist', () => {
    const component = mount().componentInstance;
    const features = component.planFeatures();

    expect(component.lang.t('billing.usage.users').toLowerCase()).toContain('gestión');

    const professionalsItem = features.find((item) => item.toLowerCase().includes('profesional'))!;
    expect(professionalsItem.toLowerCase()).toContain('por sucursal');

    const usersItem = features.find((item) => item.toLowerCase().includes('usuario'))!;
    expect(usersItem.toLowerCase()).toContain('gestión');
  });
});
