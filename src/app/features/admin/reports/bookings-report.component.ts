import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import type { ChartOptions } from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import { DateTime } from 'luxon';
import { ButtonModule } from 'primeng/button';
import { ChartModule } from 'primeng/chart';
import { SkeletonModule } from 'primeng/skeleton';
import { BookingsReportPeriod, BookingsReportStatus } from '@models';
import { ReportsApiService } from '@services/api/reports-api.service';
import { LanguageService } from '@services/language.service';
import { ThemeService } from '@services/theme.service';
import { formatCLP } from '@shared/config/currency.config';
import { ReportDeltaComponent } from './report-delta.component';
import { ReportFiltersComponent } from './report-filters.component';
import { ReportFiltersStore } from './report-filters.store';
import { ReportRowsComponent } from './report-rows.component';
import {
  Polarity,
  ReportRow,
  chartBase,
  cssColor,
  deltaView,
  formatCompact,
  formatInteger,
  formatPercent,
  pointsView,
  shareOf,
  shortDate,
  sum,
} from './report-view.util';

/** The rest of the statuses are steps of a booking: more of them is neither good nor bad. */
const STATUS_POLARITY: Partial<Record<BookingsReportStatus, Polarity>> = {
  asiste: 'higher',
  no_asistio: 'lower',
  cancelado: 'lower',
};

/** Longest range where every bar has room for its value and weekday, also on a phone. */
const MAX_LABELLED_DAYS = 7;

@Component({
  selector: 'bw-bookings-report',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, ChartModule, SkeletonModule, ReportDeltaComponent, ReportFiltersComponent, ReportRowsComponent],
  templateUrl: './bookings-report.component.html',
  styleUrl: './report-common.scss',
})
export class BookingsReportComponent {
  private readonly reportsApi = inject(ReportsApiService);
  private readonly theme = inject(ThemeService);
  readonly filters = inject(ReportFiltersStore);
  readonly lang = inject(LanguageService);

  readonly report = rxResource({
    params: () => this.filters.request(),
    stream: ({ params }) => this.reportsApi.getBookingsReport(params.query),
  });

  private readonly data = computed(() => (this.report.hasValue() ? this.report.value().data : null));

  readonly isEmpty = computed(() => {
    const data = this.data();
    return !!data && data.current.totals.bookings === 0 && !data.comparative?.totals.bookings;
  });

  readonly kpis = computed(() => {
    const data = this.data();
    if (!data) return [];
    const now = data.current.totals;
    const before = data.comparative?.totals;
    const percent = (value: number | null) =>
      value === null ? this.lang.t('reports.bookings.no_data') : formatPercent(value);

    const count = (id: 'bookings' | 'attendances') => ({
      id,
      label: this.lang.t(`reports.bookings.kpi.${id}`),
      value: formatInteger(now[id]),
      previous: before ? formatInteger(before[id]) : null,
      delta: this.delta(now[id], before?.[id]),
    });
    const rate = (id: 'occupancy_pct' | 'no_show_rate_pct', polarity: Polarity) => ({
      id,
      label: this.lang.t(`reports.bookings.kpi.${id}`),
      value: percent(now[id]),
      previous: before ? percent(before[id]) : null,
      delta: pointsView(now[id], before?.[id], this.lang.t('reports.points_unit'), polarity),
    });
    return [count('bookings'), count('attendances'), rate('occupancy_pct', 'higher'), rate('no_show_rate_pct', 'lower')];
  });

  readonly statusRows = computed<ReportRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { current, comparative } = data;
    return current.by_status
      .map((row) => ({
        ...row,
        previous: comparative && (comparative.by_status.find((r) => r.status_id === row.status_id)?.count ?? 0),
      }))
      .filter((row) => row.count > 0 || !!row.previous)
      .map((row) => ({
        ...this.countRow(
          row.status_id,
          this.lang.t(`reports.bookings.status.${row.status}`),
          row.count,
          current.totals.bookings,
          row.previous,
          STATUS_POLARITY[row.status] ?? 'none',
        ),
        color: `--bw-status-${row.status.replaceAll('_', '-')}`,
      }));
  });

  readonly originRows = computed<ReportRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { current, comparative } = data;
    return current.by_origin
      .map((row) => ({
        ...row,
        previous: comparative && (comparative.by_origin.find((r) => r.origin === row.origin)?.count ?? 0),
      }))
      .filter((row) => row.count > 0 || !!row.previous)
      .map((row) =>
        this.countRow(
          row.origin,
          this.lang.t(`reports.bookings.origin.${row.origin}`),
          row.count,
          current.totals.bookings,
          row.previous,
          'none',
        ),
      );
  });

  readonly serviceRows = computed<ReportRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { current, comparative } = data;
    return current.by_service_top.map((row) =>
      this.countRow(
        row.service_id,
        row.name,
        row.count,
        current.totals.bookings,
        comparative && (comparative.by_service_top.find((r) => r.service_id === row.service_id)?.count ?? 0),
      ),
    );
  });

  readonly clientRows = computed<ReportRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { clients } = data.current;
    const total = clients.new + clients.recurrent;
    return (['new', 'recurrent'] as const).map((id) =>
      this.countRow(id, this.lang.t(`reports.bookings.clients.${id}`), clients[id], total, data.comparative?.clients[id]),
    );
  });

  /** No change here: each period has its own top 10. */
  readonly topClientRows = computed<ReportRow[]>(() => {
    const current = this.data()?.current;
    if (!current) return [];
    return current.top_clients.map((row) =>
      this.countRow(row.client_id, row.name, row.count, current.totals.bookings, null),
    );
  });

  readonly revenueText = computed(() =>
    this.lang.t('reports.bookings.revenue_total', {
      amount: formatCLP(sum(this.data()?.current.series.map((day) => day.estimated_revenue) ?? [])),
    }),
  );

  readonly seriesChart = computed(() => {
    const series = this.data()?.current.series;
    if (!series) return null;
    // Colors come from CSS tokens: depend on the theme so they are read again when it changes.
    void this.theme.appearance;
    const line = (label: string, data: number[], token: string, yAxisID: string) => ({
      label: this.lang.t(label),
      data,
      yAxisID,
      borderColor: cssColor(token),
      backgroundColor: cssColor(token),
      borderWidth: 2,
      pointRadius: series.length > 1 ? 0 : 3,
      pointHitRadius: 12,
    });
    return {
      labels: series.map((day) => shortDate(day.date)),
      datasets: [
        line('reports.bookings.series.bookings', series.map((day) => day.bookings), '--bw-300', 'y'),
        line('reports.bookings.series.revenue', series.map((day) => day.estimated_revenue), '--bw-status-asiste', 'revenue'),
      ],
    };
  });

  readonly seriesOptions = computed<ChartOptions<'line'>>(() => {
    void this.theme.appearance;
    const { text, grid, options, legend } = chartBase();
    return {
      ...options,
      plugins: {
        legend,
        tooltip: {
          callbacks: {
            label: (item) =>
              `${item.dataset.label}: ${item.datasetIndex === 1 ? formatCLP(item.parsed.y) : formatInteger(item.parsed.y ?? 0)}`,
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: text, autoSkip: true, maxTicksLimit: 8, maxRotation: 0 } },
        y: { beginAtZero: true, grid: { color: grid }, ticks: { color: text, precision: 0, maxTicksLimit: 6 } },
        revenue: {
          position: 'right',
          beginAtZero: true,
          grid: { display: false },
          ticks: { color: text, maxTicksLimit: 6, callback: (value) => formatCompact(Number(value)) },
        },
      },
    };
  });

  readonly occupancyPlugins = [ChartDataLabels];

  /** Null until the backend sends the daily occupancy. */
  readonly occupancyChart = computed(() => {
    const days = this.data()?.current.occupancy_by_day;
    if (!days?.length) return null;
    void this.theme.appearance;
    const labelled = days.length <= MAX_LABELLED_DAYS;
    return {
      labels: days.map((day): string | string[] => {
        if (!labelled) return shortDate(day.date);
        const label = [this.weekday(day.date), shortDate(day.date)];
        return day.occupancy_pct === null ? [...label, this.lang.t('reports.bookings.no_data')] : label;
      }),
      datasets: [
        {
          label: this.lang.t('reports.bookings.kpi.occupancy_pct'),
          data: days.map((day) => day.occupancy_pct),
          backgroundColor: cssColor('--bw-300'),
          maxBarThickness: 48,
        },
      ],
    };
  });

  private weekday(date: string): string {
    return DateTime.fromISO(date).setLocale(this.lang.lang()).toFormat('ccc');
  }

  /** Days without bookable time (closed, fully blocked, no active staff) have no bar: say why, so a gap is not read as 0%. */
  readonly closedDaysText = computed(() => {
    const closed = this.data()?.current.occupancy_by_day?.filter((day) => day.occupancy_pct === null).length ?? 0;
    if (closed === 0) return null;
    return this.lang.t(closed === 1 ? 'reports.bookings.closed_one' : 'reports.bookings.closed_many', {
      n: formatInteger(closed),
    });
  });

  readonly occupancyOptions = computed<ChartOptions<'bar'>>(() => {
    void this.theme.appearance;
    const { text, grid, options } = chartBase();
    const days = this.data()?.current.occupancy_by_day ?? [];
    const labelled = days.length <= MAX_LABELLED_DAYS;
    const peak = Math.max(0, ...days.map((day) => day.occupancy_pct ?? 0));
    return {
      ...options,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: ([item]) => (item ? `${this.weekday(days[item.dataIndex].date)} ${shortDate(days[item.dataIndex].date)}` : ''),
            label: ({ parsed }) => (parsed.y === null ? this.lang.t('reports.bookings.no_data') : formatPercent(parsed.y)),
          },
        },
        datalabels: {
          display: labelled,
          anchor: 'end',
          align: 'end',
          offset: 0,
          color: text,
          formatter: (value: number | null) => (value === null ? '' : `${formatInteger(value)}%`),
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: text, autoSkip: !labelled, maxTicksLimit: 14, maxRotation: 0 } },
        // The axis ends at 100% and grows only for busy or overbooked days, to leave room for their value.
        y: {
          beginAtZero: true,
          suggestedMax: 100,
          grace: peak > 90 ? '10%' : 0,
          grid: { color: grid },
          ticks: { color: text, maxTicksLimit: 6, callback: (value) => `${value}%` },
        },
      },
    };
  });

  readonly hourChart = computed(() => {
    const data = this.data();
    if (!data) return null;
    void this.theme.appearance;
    const { current, comparative } = data;
    const busy = current.by_hour.flatMap((row, i) => (row.count > 0 || !!comparative?.by_hour[i]?.count ? [i] : []));
    const slice = (period: BookingsReportPeriod) => period.by_hour.slice(busy[0] ?? 0, (busy.at(-1) ?? -1) + 1);
    const bars = (label: string, period: BookingsReportPeriod, token: string) => ({
      label: this.lang.t(label),
      data: slice(period).map((row) => row.count),
      backgroundColor: cssColor(token),
    });
    return {
      labels: slice(current).map((row) => row.hour),
      datasets: [
        bars('reports.series.current', current, '--bw-300'),
        ...(comparative ? [bars('reports.series.comparative', comparative, '--bw-status-reservado')] : []),
      ],
    };
  });

  readonly hourOptions = computed<ChartOptions<'bar'>>(() => {
    void this.theme.appearance;
    const { text, grid, options, legend } = chartBase();
    return {
      ...options,
      plugins: { legend },
      scales: {
        x: { grid: { display: false }, ticks: { color: text, maxRotation: 0, autoSkip: true } },
        y: { beginAtZero: true, grid: { color: grid }, ticks: { color: text, precision: 0, maxTicksLimit: 6 } },
      },
    };
  });

  private countRow(
    id: string | number,
    label: string,
    count: number,
    total: number,
    previous: number | null | undefined,
    polarity: Polarity = 'higher',
  ): ReportRow {
    const share = shareOf(count, total);
    return {
      id,
      label,
      value: formatInteger(count),
      detail: formatPercent(share),
      share,
      delta: this.delta(count, previous, polarity),
    };
  }

  private delta(current: number, previous: number | null | undefined, polarity: Polarity = 'higher') {
    return deltaView(current, previous, this.lang.t('reports.bookings.delta_new'), polarity);
  }
}
