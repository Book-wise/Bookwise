import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import type { ChartOptions } from 'chart.js';
import { DateTime } from 'luxon';
import { ButtonModule } from 'primeng/button';
import { ChartModule } from 'primeng/chart';
import { DatePickerModule } from 'primeng/datepicker';
import { SelectModule } from 'primeng/select';
import { SkeletonModule } from 'primeng/skeleton';
import { ReportQuery, SalesReportPeriod } from '@models';
import { ReferenceStore } from '@core/stores/reference.store';
import { ReportsApiService } from '@services/api/reports-api.service';
import { AuthService } from '@services/auth.service';
import { LanguageService } from '@services/language.service';
import { ThemeService } from '@services/theme.service';
import { TimezoneService } from '@services/timezone.service';
import { CURRENCY_CONFIG, formatCLP } from '@shared/config/currency.config';
import {
  ComparisonMode,
  DateRange,
  MAX_RANGE_DAYS,
  PeriodPreset,
  comparisonRange,
  computeDelta,
  isRangeTooLong,
  periodRange,
} from './report-period.util';

interface DeltaView {
  label: string;
  direction: 'up' | 'down' | 'flat';
}

interface BreakdownRow {
  key: string | number;
  label: string;
  amount: string;
  detail: string;
  /** Share of the period total, 0-100: the width of the bar. */
  share: number;
  delta: DeltaView | null;
}

const PRESETS: PeriodPreset[] = ['last30', 'last4weeks', 'thisMonth', 'lastMonth', 'custom'];
const COMPARISONS: ComparisonMode[] = ['previous', 'lastYear', 'none'];
const KPIS = ['amount', 'count', 'avg_ticket'] as const;

const oneDecimal = new Intl.NumberFormat(CURRENCY_CONFIG.locale, { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat(CURRENCY_CONFIG.locale, { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat(CURRENCY_CONFIG.locale, { notation: 'compact', maximumFractionDigits: 1 });
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
const cssColor = (token: string): string => getComputedStyle(document.body).getPropertyValue(token).trim();

@Component({
  selector: 'bw-sales-report',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, FormsModule, ButtonModule, ChartModule, DatePickerModule, SelectModule, SkeletonModule],
  templateUrl: './sales-report.component.html',
  styleUrl: './sales-report.component.scss',
})
export class SalesReportComponent {
  private readonly reportsApi = inject(ReportsApiService);
  private readonly auth = inject(AuthService);
  private readonly timezone = inject(TimezoneService);
  private readonly theme = inject(ThemeService);
  private readonly locations = inject(ReferenceStore).locations;
  readonly lang = inject(LanguageService);

  readonly preset = signal<PeriodPreset>('last30');
  readonly comparison = signal<ComparisonMode>('previous');
  readonly locationId = signal<number | null>(null);
  readonly customRange = signal<(Date | null)[] | null>(null);

  readonly presetOptions = computed(() =>
    PRESETS.map((value) => ({ value, label: this.lang.t(`reports.period.${value}`) })),
  );
  readonly comparisonOptions = computed(() =>
    COMPARISONS.map((value) => ({ value, label: this.lang.t(`reports.compare.${value}`) })),
  );
  readonly locationOptions = computed(() => [
    { value: null as number | null, label: this.lang.t('reports.location.all') },
    ...this.locations().map((l) => ({ value: l.id as number | null, label: l.name })),
  ]);

  private readonly range = computed<DateRange | null>(() => {
    const preset = this.preset();
    if (preset !== 'custom') return periodRange(preset, DateTime.now().setZone(this.timezone.activeTimezone()));
    const [from, to] = this.customRange() ?? [];
    if (!from || !to) return null;
    // The picker returns browser-local dates: keep the day the user clicked, whatever the tenant timezone.
    const day = (d: Date) => DateTime.fromJSDate(d).toISODate()!;
    return { from: day(from), to: day(to) };
  });

  readonly rangeError = computed<string | null>(() => {
    const range = this.range();
    if (!range) return this.lang.t('reports.period.pick');
    return isRangeTooLong(range) ? this.lang.t('reports.period.too_long', { n: String(MAX_RANGE_DAYS) }) : null;
  });

  private readonly comparedRange = computed<DateRange | null>(() => {
    const range = this.range();
    return range && comparisonRange(this.comparison(), this.preset(), range);
  });

  /** `businessKey` reloads the report when the user switches business. */
  private readonly request = computed(() => {
    const range = this.range();
    if (!range || this.rangeError()) return undefined;
    const compared = this.comparedRange();
    const query: ReportQuery = {
      from: range.from,
      to: range.to,
      compare_from: compared?.from,
      compare_to: compared?.to,
      location_id: this.locationId() ?? undefined,
    };
    const me = this.auth.me();
    return { query, businessKey: me?.business?.id ?? me?.tenant_id ?? null };
  });

  readonly report = rxResource({
    params: () => this.request(),
    stream: ({ params }) => this.reportsApi.getSalesReport(params.query),
  });

  private readonly data = computed(() => (this.report.hasValue() ? this.report.value().data : null));

  readonly rangeText = computed(() => this.formatRange(this.range()));
  readonly comparedText = computed(() => this.formatRange(this.comparedRange()));

  readonly isEmpty = computed(() => {
    const data = this.data();
    return !!data && data.current.totals.count === 0 && !data.comparative?.totals.count;
  });

  readonly kpis = computed(() => {
    const data = this.data();
    if (!data) return [];
    return KPIS.map((key) => {
      const format = (value: number) => (key === 'count' ? integer.format(value) : formatCLP(value));
      const previous = data.comparative?.totals[key];
      return {
        key,
        label: this.lang.t(`reports.kpi.${key}`),
        value: format(data.current.totals[key]),
        previous: previous === undefined ? null : format(previous),
        delta: this.deltaView(data.current.totals[key], previous),
      };
    });
  });

  readonly typeRows = computed<BreakdownRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { current, comparative } = data;
    return current.by_item_type.map((row) =>
      this.shareRow(
        current,
        row.type,
        this.lang.t(`reports.sales.type.${row.type}`),
        row.amount,
        comparative && (comparative.by_item_type.find((r) => r.type === row.type)?.amount ?? 0),
      ),
    );
  });

  readonly categoryRows = computed<BreakdownRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { current, comparative } = data;
    return current.by_category.map((row) =>
      this.shareRow(
        current,
        row.category,
        row.category,
        row.amount,
        comparative && (comparative.by_category.find((r) => r.category === row.category)?.amount ?? 0),
      ),
    );
  });

  readonly serviceRows = computed<BreakdownRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    const { current, comparative } = data;
    const rows = current.by_service.map((row) => ({
      ...this.shareRow(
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
        ...this.shareRow(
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
      labels: Array.from({ length: days }, (_, i) => this.shortDate(current.series[i]?.date)),
      datasets: [
        dataset(current, this.lang.t('reports.sales.series.current'), '--bw-300', 2.5),
        ...(comparative
          ? [dataset(comparative, this.lang.t('reports.sales.series.comparative'), '--bw-status-reservado', 1.5)]
          : []),
      ],
    };
  });

  readonly chartOptions = computed<ChartOptions<'line'>>(() => {
    void this.theme.appearance;
    const text = cssColor('--text-color-secondary');
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { color: text, boxWidth: 12, boxHeight: 12 } },
        tooltip: {
          callbacks: {
            // Each line has its own dates, so the date goes on the row and not in the title.
            title: () => '',
            label: (item) => {
              const { dates } = item.dataset as unknown as { dates: string[] };
              return `${this.shortDate(dates[item.dataIndex])}: ${formatCLP(item.parsed.y)}`;
            },
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: text, autoSkip: true, maxTicksLimit: 8, maxRotation: 0 } },
        y: {
          beginAtZero: true,
          grid: { color: cssColor('--surface-border') },
          ticks: { color: text, maxTicksLimit: 6, callback: (value) => compact.format(Number(value)) },
        },
      },
    };
  });

  private shareRow(
    period: SalesReportPeriod,
    key: string | number,
    label: string,
    amount: number,
    previous: number | null,
  ): BreakdownRow {
    const total = period.totals.amount;
    const share = total > 0 ? (amount / total) * 100 : 0;
    return {
      key,
      label,
      amount: formatCLP(amount),
      detail: `${oneDecimal.format(share)}%`,
      share,
      delta: this.deltaView(amount, previous),
    };
  }

  private deltaView(current: number, previous: number | null | undefined): DeltaView | null {
    const delta = computeDelta(current, previous);
    if (delta.kind === 'none') return null;
    if (delta.kind === 'new') return { label: this.lang.t('reports.delta.new'), direction: 'up' };
    const pct = Math.round(delta.pct * 10) / 10;
    if (pct === 0) return { label: '0%', direction: 'flat' };
    return {
      label: `${pct > 0 ? '+' : '−'}${oneDecimal.format(Math.abs(pct))}%`,
      direction: pct > 0 ? 'up' : 'down',
    };
  }

  private countText(count: number): string {
    return this.lang.t(count === 1 ? 'reports.sales.count_one' : 'reports.sales.count_many', {
      n: integer.format(count),
    });
  }

  private shortDate(iso: string | undefined): string {
    return iso ? DateTime.fromISO(iso).toFormat('dd/MM') : '';
  }

  private formatRange(range: DateRange | null): string | null {
    if (!range) return null;
    const from = DateTime.fromISO(range.from).setLocale(this.lang.lang());
    const to = DateTime.fromISO(range.to).setLocale(this.lang.lang());
    return `${from.toFormat(from.year === to.year ? 'd LLL' : 'd LLL yyyy')} – ${to.toFormat('d LLL yyyy')}`;
  }
}
