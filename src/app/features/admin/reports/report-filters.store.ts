import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { DateTime } from 'luxon';
import { ReportQuery } from '@models';
import { ReferenceStore } from '@core/stores/reference.store';
import { AuthService } from '@services/auth.service';
import { LanguageService } from '@services/language.service';
import { TimezoneService } from '@services/timezone.service';
import {
  ComparisonMode,
  DateRange,
  MAX_RANGE_DAYS,
  PeriodPreset,
  comparisonRange,
  isRangeTooLong,
  periodRange,
} from './report-period.util';

const PRESETS: PeriodPreset[] = ['last7', 'last30', 'last4weeks', 'thisMonth', 'lastMonth', 'custom'];
const COMPARISONS: ComparisonMode[] = ['previous', 'lastYear', 'none'];

/** Period, comparison and location. Provided by the tabs shell, so every report shares the same choice. */
@Injectable()
export class ReportFiltersStore {
  private readonly auth = inject(AuthService);
  private readonly timezone = inject(TimezoneService);
  private readonly locations = inject(ReferenceStore).locations;
  private readonly lang = inject(LanguageService);

  private readonly businessKey = computed(() => {
    const me = this.auth.me();
    return me?.business?.id ?? me?.tenant_id ?? null;
  });

  readonly preset = signal<PeriodPreset>('last30');
  readonly comparison = signal<ComparisonMode>('previous');
  readonly customRange = signal<(Date | null)[] | null>(null);
  /** Locations belong to one business: switching business clears the choice. */
  readonly locationId = linkedSignal<number | null, number | null>({
    source: this.businessKey,
    computation: () => null,
  });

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

  readonly rangeText = computed(() => this.formatRange(this.range()));
  readonly comparedText = computed(() => this.formatRange(this.comparedRange()));

  /** Undefined while the range is not valid. `businessKey` reloads the report when the business changes. */
  readonly request = computed(() => {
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
    return { query, businessKey: this.businessKey() };
  });

  private formatRange(range: DateRange | null): string | null {
    if (!range) return null;
    const from = DateTime.fromISO(range.from).setLocale(this.lang.lang());
    const to = DateTime.fromISO(range.to).setLocale(this.lang.lang());
    return `${from.toFormat(from.year === to.year ? 'd LLL' : 'd LLL yyyy')} – ${to.toFormat('d LLL yyyy')}`;
  }
}
