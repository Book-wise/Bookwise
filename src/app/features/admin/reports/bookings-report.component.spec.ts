import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ChartModule } from 'primeng/chart';
import { of, throwError } from 'rxjs';
import { BookingsReportPeriod, ReportResponse } from '@models';
import { ReferenceStore } from '@core/stores/reference.store';
import { ReportsApiService } from '@services/api/reports-api.service';
import { AuthService } from '@services/auth.service';
import { ThemeService } from '@services/theme.service';
import { TimezoneService } from '@services/timezone.service';
import { BookingsReportComponent } from './bookings-report.component';
import { ReportFiltersStore } from './report-filters.store';

@Component({ selector: 'p-chart', template: '' })
class ChartStubComponent {
  readonly type = input<string>();
  readonly data = input<unknown>();
  readonly options = input<unknown>();
  readonly plugins = input<unknown[]>();
  readonly ariaLabel = input<string>();
}

const STATUSES = ['reservado', 'confirmado', 'asiste', 'no_asistio', 'pendiente', 'en_espera', 'cancelado'] as const;

function period(overrides: Partial<BookingsReportPeriod> = {}, statuses = [20, 0, 151, 3, 0, 0, 9]): BookingsReportPeriod {
  return {
    totals: { bookings: 183, attendances: 151, no_shows: 3, occupancy_pct: 61.5, no_show_rate_pct: 1.8 },
    by_hour: Array.from({ length: 24 }, (_, h) => ({
      hour: `${String(h).padStart(2, '0')}:00`,
      count: h === 9 ? 100 : h === 12 ? 83 : 0,
    })),
    by_origin: [
      { origin: 'agenda', count: 174 },
      { origin: 'web', count: 9 },
      { origin: 'agent', count: 0 },
      { origin: 'unknown', count: 0 },
    ],
    by_status: STATUSES.map((status, i) => ({ status_id: i + 1, status, count: statuses[i] })),
    by_service_top: [
      { service_id: 1, name: 'Axilas', count: 20 },
      { service_id: 2, name: 'Retoque axilas', count: 13 },
    ],
    top_clients: [{ client_id: 5, name: 'Ana Pérez', count: 6 }],
    clients: { new: 18, recurrent: 102 },
    series: [
      { date: '2026-12-28', bookings: 5, estimated_revenue: 40000 },
      { date: '2026-12-29', bookings: 7, estimated_revenue: 60000 },
    ],
    ...overrides,
  };
}
const current = period();
const comparative = period(
  {
    totals: { bookings: 181, attendances: 156, no_shows: 2, occupancy_pct: 61.6, no_show_rate_pct: 1.2 },
    by_hour: period().by_hour.map(({ hour }) => ({ hour, count: hour === '08:00' ? 181 : 0 })),
    by_service_top: [
      { service_id: 1, name: 'Axilas', count: 22 },
      { service_id: 2, name: 'Retoque axilas', count: 0 },
    ],
    clients: { new: 19, recurrent: 94 },
  },
  [20, 1, 156, 2, 0, 0, 2],
);
const response = (
  cur = current,
  comp: BookingsReportPeriod | null = comparative,
): ReportResponse<BookingsReportPeriod> => ({
  data: { current: cur, comparative: comp, meta: { from: '', to: '', compare_from: null, compare_to: null, currency: 'CLP' } },
});

describe('BookingsReportComponent', () => {
  let fixture: ComponentFixture<BookingsReportComponent>;
  let filters: ReportFiltersStore;
  const getBookingsReport = vi.fn();

  async function render() {
    filters = TestBed.inject(ReportFiltersStore);
    fixture = TestBed.createComponent(BookingsReportComponent);
    await settle();
  }
  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const find = (testId: string): HTMLElement | null => fixture.nativeElement.querySelector(`[data-testid="${testId}"]`);
  const text = (testId: string) => find(testId)?.textContent!.replace(/\s+/g, ' ').trim();

  beforeEach(() => {
    localStorage.setItem('bw_language', 'es');
    getBookingsReport.mockReset().mockReturnValue(of(response()));
    TestBed.configureTestingModule({
      imports: [BookingsReportComponent],
      providers: [
        provideNoopAnimations(),
        ReportFiltersStore,
        { provide: ReportsApiService, useValue: { getBookingsReport } },
        { provide: ReferenceStore, useValue: { locations: signal([{ id: 4, name: 'Providencia' }]) } },
        { provide: AuthService, useValue: { me: signal({ business: { id: 3 } }) } },
        { provide: ThemeService, useValue: { appearance: 'light' } },
        { provide: TimezoneService, useValue: { activeTimezone: signal('America/Santiago') } },
      ],
    });
    TestBed.overrideComponent(BookingsReportComponent, {
      remove: { imports: [ChartModule] },
      add: { imports: [ChartStubComponent] },
    });
  });

  it('asks for the period chosen in the shared filters', async () => {
    await render();
    filters.locationId.set(4);
    await settle();
    expect(getBookingsReport).toHaveBeenCalledTimes(2);
    expect(getBookingsReport.mock.lastCall![0]).toEqual(filters.request()!.query);
    expect(getBookingsReport.mock.lastCall![0].location_id).toBe(4);
  });

  it('shows each KPI with its change; percentages change in points', async () => {
    await render();
    expect(text('kpi-bookings')).toMatch(/183.*\+1,1%.*Anterior: 181/);
    expect(text('kpi-attendances')).toMatch(/151.*−3,2%.*Anterior: 156/);
    expect(text('kpi-occupancy_pct')).toMatch(/61,5%.*−0,1 pts.*Anterior: 61,6%/);
    expect(text('kpi-no_show_rate_pct')).toMatch(/1,8%.*\+0,6 pts.*Anterior: 1,2%/);
  });

  it('shows more no-shows as bad news', async () => {
    await render();
    expect(find('kpi-no_show_rate_pct')!.querySelector('.delta--bad')).not.toBeNull();
  });

  it('says there is no data when the occupancy cannot be computed, never 0%', async () => {
    const totals = { ...current.totals, occupancy_pct: null };
    getBookingsReport.mockReturnValue(of(response(period({ totals }))));
    await render();
    expect(text('kpi-occupancy_pct')).toMatch(/Sin datos.*Anterior: 61,6%/);
    expect(text('kpi-occupancy_pct')).not.toContain('pts');
  });

  it('shows no change at all without comparison', async () => {
    getBookingsReport.mockReturnValue(of(response(current, null)));
    await render();
    expect(fixture.nativeElement.querySelector('.delta')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Anterior:');
  });

  it('lists the statuses and origins that have bookings in either period', async () => {
    await render();
    expect(text('by-status')).toMatch(/Reservado.*20.*10,9%.*Confirmado.*0.*−100%.*Asiste.*151.*No asistió.*3.*Cancelado.*9/);
    expect(text('by-status')).not.toContain('Pendiente');
    expect(text('by-origin')).toMatch(/Agenda.*174.*95,1%.*Web.*9.*4,9%/);
    expect(text('by-origin')).not.toContain('Sin registrar');
  });

  it('compares services and new against recurrent clients', async () => {
    await render();
    expect(text('by-service')).toMatch(/Axilas.*20.*−9,1%.*Retoque axilas.*13.*Sin reservas previas/);
    expect(text('clients')).toMatch(/Nuevos.*18.*15%.*−5,3%.*Recurrentes.*102.*85%.*\+8,5%/);
  });

  it('lists the top clients without a change, because each period has its own', async () => {
    await render();
    expect(text('top-clients')).toMatch(/Ana Pérez.*6/);
    expect(find('top-clients')!.querySelector('.delta')).toBeNull();
  });

  it('charts bookings and estimated revenue by day', async () => {
    await render();
    const datasets = fixture.componentInstance.seriesChart()!.datasets;
    expect(datasets.map((d) => d.data)).toEqual([[5, 7], [40000, 60000]]);
    expect(text('series')).toMatch(/Ingresos estimados del período: \$100\.000/);
  });

  it('charts only the hours between the first and last booking of both periods', async () => {
    await render();
    const chart = fixture.componentInstance.hourChart()!;
    expect(chart.labels).toEqual(['08:00', '09:00', '10:00', '11:00', '12:00']);
    expect(chart.datasets.map((d) => d.data)).toEqual([[0, 100, 0, 0, 83], [181, 0, 0, 0, 0]]);
  });

  it('hides the occupancy by day while the backend does not send it', async () => {
    await render();
    expect(find('occupancy-by-day')).toBeNull();
  });

  it('charts the occupancy of each day and never shows a closed day as 0%', async () => {
    const day = (date: string, occupancy_pct: number | null) => ({ date, occupancy_pct, booked_minutes: 60, capacity_minutes: 0 });
    const occupancy_by_day = [day('2026-12-26', 110.4), day('2026-12-27', null), day('2026-12-28', 60)];
    getBookingsReport.mockReturnValue(of(response(period({ occupancy_by_day }))));
    await render();
    const chart = fixture.componentInstance.occupancyChart()!;
    expect(chart.datasets[0].data).toEqual([110.4, null, 60]);
    expect(chart.labels).toEqual([['sáb', '26/12'], ['dom', '27/12', 'Sin datos'], ['lun', '28/12']]);
    expect(text('occupancy-by-day')).toMatch(/Ocupación por día.*1 día sin horas disponibles/);
  });

  it('keeps the axis at 100% and only adds room when a bar gets close to it', async () => {
    const day = (occupancy_pct: number | null) => ({ date: '2026-12-26', occupancy_pct, booked_minutes: 60, capacity_minutes: 60 });
    const axis = async (...values: (number | null)[]) => {
      getBookingsReport.mockReturnValue(of(response(period({ occupancy_by_day: values.map(day) }))));
      await render();
      return fixture.componentInstance.occupancyOptions().scales!['y'] as { suggestedMax: number; grace: string | number };
    };
    expect(await axis(17, null, 90)).toMatchObject({ suggestedMax: 100, grace: 0 });
    fixture.destroy();
    expect(await axis(110.4)).toMatchObject({ suggestedMax: 100, grace: '10%' });
  });

  it('names the day in the tooltip and says when there is no data', async () => {
    const occupancy_by_day = [{ date: '2026-12-27', occupancy_pct: null, booked_minutes: 0, capacity_minutes: 0 }];
    getBookingsReport.mockReturnValue(of(response(period({ occupancy_by_day }))));
    await render();
    const callbacks = fixture.componentInstance.occupancyOptions().plugins!.tooltip!.callbacks!;
    const title = callbacks.title as (items: unknown[]) => string;
    const label = callbacks.label as (item: unknown) => string;
    expect(title?.([{ dataIndex: 0 }])).toBe('dom 27/12');
    expect(label({ parsed: { y: null } })).toBe('Sin datos');
    expect(label({ parsed: { y: 0 } })).toBe('0%');
  });

  it('keeps the labels short when the range is too long to print a value per bar', async () => {
    const occupancy_by_day = Array.from({ length: 8 }, (_, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, '0')}`, occupancy_pct: 50, booked_minutes: 30, capacity_minutes: 60,
    }));
    getBookingsReport.mockReturnValue(of(response(period({ occupancy_by_day }))));
    await render();
    expect(fixture.componentInstance.occupancyChart()!.labels[0]).toBe('01/12');
    expect(text('occupancy-by-day')).not.toContain('sin horas disponibles');
  });

  it('shows an empty state when neither period has bookings', async () => {
    const empty = period({ totals: { bookings: 0, attendances: 0, no_shows: 0, occupancy_pct: 0, no_show_rate_pct: 0 } });
    getBookingsReport.mockReturnValue(of(response(empty, empty)));
    await render();
    expect(text('bookings-empty')).toContain('No hay reservas');
  });

  it('offers a retry when the report fails', async () => {
    getBookingsReport.mockReturnValue(throwError(() => new Error('boom')));
    await render();
    expect(text('bookings-error')).toContain('No pudimos cargar');
    getBookingsReport.mockReturnValue(of(response()));
    find('bookings-error')!.querySelector('button')!.click();
    await settle();
    expect(find('bookings-error')).toBeNull();
    expect(text('kpi-bookings')).toContain('183');
  });
});
