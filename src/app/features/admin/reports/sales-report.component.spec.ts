import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ChartModule } from 'primeng/chart';
import { DateTime } from 'luxon';
import { of, throwError } from 'rxjs';
import { ReportResponse, SalesReportPeriod } from '@models';
import { ReferenceStore } from '@core/stores/reference.store';
import { ReportsApiService } from '@services/api/reports-api.service';
import { AuthService } from '@services/auth.service';
import { ThemeService } from '@services/theme.service';
import { TimezoneService } from '@services/timezone.service';
import { ReportFiltersStore } from './report-filters.store';
import { SalesReportComponent } from './sales-report.component';

@Component({ selector: 'p-chart', template: '' })
class ChartStubComponent {
  readonly type = input<string>();
  readonly data = input<{ datasets: { data: number[] }[] } | null>();
  readonly options = input<unknown>();
  readonly ariaLabel = input<string>();
}

const current: SalesReportPeriod = {
  totals: { amount: 2464819, count: 58, avg_ticket: 42497 },
  by_item_type: [
    { type: 'service', amount: 2280319, count: 50 },
    { type: 'pack', amount: 184500, count: 8 },
  ],
  by_category: [],
  by_service: [
    { service_id: 1, name: 'Retoque axilas', amount: 226950, count: 11 },
    { service_id: 2, name: 'Servicio nuevo', amount: 100000, count: 2 },
  ],
  series: [
    { date: '2026-12-28', amount: 1000, count: 1 },
    { date: '2026-12-29', amount: 2000, count: 1 },
  ],
};
const comparative: SalesReportPeriod = {
  totals: { amount: 3282410, count: 83, avg_ticket: 39547 },
  by_item_type: [
    { type: 'service', amount: 3282410, count: 83 },
    { type: 'pack', amount: 0, count: 0 },
  ],
  by_category: [],
  by_service: [
    { service_id: 1, name: 'Retoque axilas', amount: 197176, count: 9 },
    { service_id: 2, name: 'Servicio nuevo', amount: 0, count: 0 },
  ],
  series: [
    { date: '2026-11-28', amount: 500, count: 1 },
    { date: '2026-11-29', amount: 0, count: 0 },
  ],
};
const response = (cur = current, comp: SalesReportPeriod | null = comparative): ReportResponse<SalesReportPeriod> => ({
  data: { current: cur, comparative: comp, meta: { from: '', to: '', compare_from: null, compare_to: null, currency: 'CLP' } },
});

describe('SalesReportComponent', () => {
  let fixture: ComponentFixture<SalesReportComponent>;
  let filters: ReportFiltersStore;
  const getSalesReport = vi.fn();
  const me = signal({ business: { id: 3 } });
  const zone = 'America/Santiago';
  const today = DateTime.now().setZone(zone);

  async function render() {
    filters = TestBed.inject(ReportFiltersStore);
    fixture = TestBed.createComponent(SalesReportComponent);
    await settle();
  }
  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const text = (testId: string) =>
    fixture.nativeElement.querySelector(`[data-testid="${testId}"]`)?.textContent.replace(/\s+/g, ' ').trim();

  beforeEach(() => {
    localStorage.setItem('bw_language', 'es');
    getSalesReport.mockReset().mockReturnValue(of(response()));
    me.set({ business: { id: 3 } });
    TestBed.configureTestingModule({
      imports: [SalesReportComponent],
      providers: [
        provideNoopAnimations(),
        ReportFiltersStore,
        { provide: ReportsApiService, useValue: { getSalesReport } },
        { provide: ReferenceStore, useValue: { locations: signal([{ id: 4, name: 'Providencia' }]) } },
        { provide: AuthService, useValue: { me } },
        { provide: ThemeService, useValue: { appearance: 'light' } },
        { provide: TimezoneService, useValue: { activeTimezone: signal(zone) } },
      ],
    });
    TestBed.overrideComponent(SalesReportComponent, {
      remove: { imports: [ChartModule] },
      add: { imports: [ChartStubComponent] },
    });
  });

  it('loads the last 30 days against the 30 before by default', async () => {
    await render();
    expect(getSalesReport).toHaveBeenCalledTimes(1);
    expect(getSalesReport).toHaveBeenCalledWith({
      from: today.minus({ days: 29 }).toISODate(),
      to: today.toISODate(),
      compare_from: today.minus({ days: 59 }).toISODate(),
      compare_to: today.minus({ days: 30 }).toISODate(),
    });
  });

  it('shows each KPI with its change and previous value', async () => {
    await render();
    expect(text('kpi-amount')).toMatch(/\$\s?2\.464\.819.*−24,9%.*Anterior: \$\s?3\.282\.410/);
    expect(text('kpi-count')).toMatch(/58.*−30,1%.*Anterior: 83/);
    expect(text('kpi-avg_ticket')).toMatch(/\$\s?42\.497.*\+7,5%.*Anterior: \$\s?39\.547/);
  });

  it('shows no change at all without comparison', async () => {
    getSalesReport.mockReturnValue(of(response(current, null)));
    await render();
    filters.comparison.set('none');
    await settle();
    const query = getSalesReport.mock.lastCall![0];
    expect(query.compare_from).toBeUndefined();
    expect(query.compare_to).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.delta')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Anterior:');
  });

  it('reloads with the chosen location and when the active business changes', async () => {
    await render();
    filters.locationId.set(4);
    await settle();
    expect(getSalesReport.mock.lastCall![0].location_id).toBe(4);
    me.set({ business: { id: 9 } });
    await settle();
    expect(getSalesReport).toHaveBeenCalledTimes(3);
    // The location belongs to the previous business: sending it would be a 422.
    expect(getSalesReport.mock.lastCall![0].location_id).toBeUndefined();
  });

  it('does not request an incomplete or too long custom range', async () => {
    await render();
    filters.preset.set('custom');
    await settle();
    filters.customRange.set([new Date(2026, 0, 1), null]);
    await settle();
    filters.customRange.set([new Date(2025, 0, 1), new Date(2026, 11, 1)]);
    await settle();
    expect(getSalesReport).toHaveBeenCalledTimes(1);
    expect(text('range-error')).toContain('366');

    filters.customRange.set([new Date(2026, 0, 1), new Date(2026, 0, 31)]);
    await settle();
    expect(getSalesReport.mock.lastCall![0]).toMatchObject({ from: '2026-01-01', to: '2026-01-31' });
  });

  it('breaks sales down by item type with share and change', async () => {
    await render();
    expect(text('by-type')).toMatch(/Servicios.*92,5%.*−30,5%.*Packs.*7,5%.*Sin ventas previas/);
  });

  it('hides categories while the backend has none and shows them once it does', async () => {
    await render();
    expect(text('by-category')).toBeUndefined();

    const withCategory = { ...current, by_category: [{ category: 'Facial', amount: 2464819, count: 58 }] };
    getSalesReport.mockReturnValue(of(response(withCategory, null)));
    filters.comparison.set('none');
    await settle();
    expect(text('by-category')).toMatch(/Facial.*100%/);
  });

  it('compares each service and groups what is outside the top 10', async () => {
    await render();
    // Others: 2.464.819 - 326.950 now, 3.282.410 - 197.176 before.
    expect(text('by-service')).toMatch(
      /Retoque axilas.*\+15,1%.*Servicio nuevo.*Sin ventas previas.*Otros servicios.*\$2\.137\.869.*−30,7%/,
    );
  });

  it('warns that packs are left out when filtering by location', async () => {
    await render();
    expect(text('packs-excluded')).toBeUndefined();
    filters.locationId.set(4);
    await settle();
    expect(text('packs-excluded')).toContain('no incluyen packs');
  });

  it('charts both daily series', async () => {
    await render();
    const datasets = fixture.componentInstance.chartData()!.datasets;
    expect(datasets.map((d) => d.data)).toEqual([[1000, 2000], [500, 0]]);
  });

  it('shows an empty state when neither period has sales', async () => {
    const empty: SalesReportPeriod = {
      totals: { amount: 0, count: 0, avg_ticket: 0 }, by_item_type: [], by_category: [], by_service: [], series: [],
    };
    getSalesReport.mockReturnValue(of(response(empty, empty)));
    await render();
    expect(text('sales-empty')).toContain('No hay ventas');
  });

  it('offers a retry when the report fails', async () => {
    getSalesReport.mockReturnValue(throwError(() => new Error('boom')));
    await render();
    expect(text('sales-error')).toContain('No pudimos cargar');
    getSalesReport.mockReturnValue(of(response()));
    fixture.nativeElement.querySelector('[data-testid="sales-error"] button').click();
    await settle();
    expect(text('sales-error')).toBeUndefined();
    expect(text('kpi-count')).toContain('58');
  });
});
