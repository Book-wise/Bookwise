import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import type { ChartOptions } from 'chart.js';
import { ButtonModule } from 'primeng/button';
import { ChartModule } from 'primeng/chart';
import { SkeletonModule } from 'primeng/skeleton';
import { SalesReportPeriod } from '@models';
import { ReportsApiService } from '@services/api/reports-api.service';
import { LanguageService } from '@services/language.service';
import { ThemeService } from '@services/theme.service';
import { formatCLP } from '@shared/config/currency.config';
import { ReportDeltaComponent } from './report-delta.component';
import { ReportFiltersComponent } from './report-filters.component';
import { ReportFiltersStore } from './report-filters.store';
import { ReportRowsComponent } from './report-rows.component';
import {
  ReportRow,
  chartBase,
  cssColor,
  deltaView,
  formatCompact,
  formatInteger,
  formatPercent,
  shareOf,
  shortDate,
  sum,
} from './report-view.util';

const KPIS = ['amount', 'count', 'avg_ticket'] as const;

@Component({
  selector: 'bw-sales-report',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, ChartModule, SkeletonModule, ReportDeltaComponent, ReportFiltersComponent, ReportRowsComponent],
  templateUrl: './sales-report.component.html',
  styleUrl: './report-common.scss',
})
export class SalesReportComponent {
  private readonly reportsApi = inject(ReportsApiService);
  private readonly theme = inject(ThemeService);
  readonly filters = inject(ReportFiltersStore);
  readonly lang = inject(LanguageService);

  readonly report = rxResource({
    params: () => this.filters.request(),
    stream: ({ params }) => this.reportsApi.getSalesReport(params.query),
  });

  private readonly data = computed(() => (this.report.hasValue() ? this.report.value().data : null));

  readonly isEmpty = computed(() => {
    const data = this.data();
    return !!data && data.current.totals.count === 0 && !data.comparative?.totals.count;
  });

  readonly kpis = computed(() => {
    const data = this.data();
    if (!data) return [];
    return KPIS.map((id) => {
      const format = id === 'count' ? formatInteger : formatCLP;
      const previous = data.comparative?.totals[id];
      return {
        id,
        label: this.lang.t(`reports.kpi.${id}`),
        value: format(data.current.totals[id]),
        previous: previous === undefined ? null : format(previous),
        delta: this.delta(data.current.totals[id], previous),
      };
    });
  });

  readonly typeRows = computed<ReportRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { current, comparative } = data;
    return current.by_item_type.map((row) =>
      this.amountRow(
        current,
        row.type,
        this.lang.t(`reports.sales.type.${row.type}`),
        row.amount,
        comparative && (comparative.by_item_type.find((r) => r.type === row.type)?.amount ?? 0),
      ),
    );
  });

  readonly categoryRows = computed<ReportRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { current, comparative } = data;
    return current.by_category.map((row) =>
      this.amountRow(
        current,
        row.category,
        row.category,
        row.amount,
        comparative && (comparative.by_category.find((r) => r.category === row.category)?.amount ?? 0),
      ),
    );
  });

  readonly serviceRows = computed<ReportRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { current, comparative } = data;
    const rows = current.by_service.map((row) => ({
      ...this.amountRow(
        current,
        row.service_id,
        row.name,
        row.amount,
        comparative && (comparative.by_service.find((r) => r.service_id === row.service_id)?.amount ?? 0),
      ),
      detail: this.countText(row.count),
    }));

    // Both periods list the same services, so what is left over is comparable too.
    const otherCount = current.totals.count - sum(current.by_service.map((r) => r.count));
    if (otherCount > 0) {
      const rest = (period: SalesReportPeriod) => period.totals.amount - sum(period.by_service.map((r) => r.amount));
      rows.push({
        ...this.amountRow(
          current,
          'others',
          this.lang.t('reports.sales.other_services'),
          rest(current),
          comparative && rest(comparative),
        ),
        detail: this.countText(otherCount),
      });
    }
    return rows;
  });

  readonly chartData = computed(() => {
    const data = this.data();
    if (!data) return null;
    // Colors come from CSS tokens: depend on the theme so they are read again when it changes.
    void this.theme.appearance;
    const { current, comparative } = data;
    const days = Math.max(current.series.length, comparative?.series.length ?? 0);
    const dataset = (period: SalesReportPeriod, label: string, token: string, borderWidth: number) => ({
      label,
      data: period.series.map((day) => day.amount),
      dates: period.series.map((day) => day.date),
      borderColor: cssColor(token),
      backgroundColor: cssColor(token),
      borderWidth,
      pointRadius: period.series.length > 1 ? 0 : 3,
      pointHitRadius: 12,
    });
    return {
      labels: Array.from({ length: days }, (_, i) => shortDate(current.series[i]?.date)),
      datasets: [
        dataset(current, this.lang.t('reports.series.current'), '--bw-300', 2.5),
        ...(comparative
          ? [dataset(comparative, this.lang.t('reports.series.comparative'), '--bw-status-reservado', 1.5)]
          : []),
      ],
    };
  });

  readonly chartOptions = computed<ChartOptions<'line'>>(() => {
    void this.theme.appearance;
    const { text, grid, options, legend } = chartBase();
    return {
      ...options,
      plugins: {
        legend,
        tooltip: {
          callbacks: {
            // Each line has its own dates, so the date goes on the row and not in the title.
            title: () => '',
            label: (item) => {
              const { dates } = item.dataset as unknown as { dates: string[] };
              return `${shortDate(dates[item.dataIndex])}: ${formatCLP(item.parsed.y)}`;
            },
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: text, autoSkip: true, maxTicksLimit: 8, maxRotation: 0 } },
        y: {
          beginAtZero: true,
          grid: { color: grid },
          ticks: { color: text, maxTicksLimit: 6, callback: (value) => formatCompact(Number(value)) },
        },
      },
    };
  });

  private amountRow(
    period: SalesReportPeriod,
    id: string | number,
    label: string,
    amount: number,
    previous: number | null,
  ): ReportRow {
    const share = shareOf(amount, period.totals.amount);
    return { id, label, value: formatCLP(amount), detail: formatPercent(share), share, delta: this.delta(amount, previous) };
  }

  private delta(current: number, previous: number | null | undefined) {
    return deltaView(current, previous, this.lang.t('reports.sales.delta_new'));
  }

  private countText(count: number): string {
    return this.lang.t(count === 1 ? 'reports.sales.count_one' : 'reports.sales.count_many', {
      n: formatInteger(count),
    });
  }
}
