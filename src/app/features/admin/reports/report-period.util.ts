import { DateTime } from 'luxon';

export type PeriodPreset = 'last7' | 'last30' | 'last4weeks' | 'thisMonth' | 'lastMonth' | 'custom';
export type ComparisonMode = 'previous' | 'lastYear' | 'none';

/** Inclusive range of `YYYY-MM-DD` dates. */
export interface DateRange {
  from: string;
  to: string;
}

export type Delta =
  | { kind: 'change'; pct: number }
  /** There is a value now and nothing before: a percentage would divide by zero. */
  | { kind: 'new' }
  /** There is no comparison period. */
  | { kind: 'none' };

/** Same cap the backend enforces (422 beyond it). */
export const MAX_RANGE_DAYS = 366;

const toRange = (from: DateTime, to: DateTime): DateRange => ({ from: from.toISODate()!, to: to.toISODate()! });
// Plain calendar dates: UTC keeps DST changes out of the day arithmetic.
const parse = (iso: string): DateTime => DateTime.fromISO(iso, { zone: 'utc' });
const daysIn = (range: DateRange): number => parse(range.to).diff(parse(range.from), 'days').days + 1;

export function periodRange(preset: Exclude<PeriodPreset, 'custom'>, today: DateTime): DateRange {
  switch (preset) {
    case 'last7':
      return toRange(today.minus({ days: 6 }), today);
    case 'last30':
      return toRange(today.minus({ days: 29 }), today);
    case 'last4weeks':
      return toRange(today.minus({ days: 27 }), today);
    case 'thisMonth':
      return toRange(today.startOf('month'), today);
    case 'lastMonth': {
      const month = today.minus({ months: 1 });
      return toRange(month.startOf('month'), month.endOf('month'));
    }
  }
}

export function comparisonRange(mode: ComparisonMode, preset: PeriodPreset, range: DateRange): DateRange | null {
  const from = parse(range.from);
  const to = parse(range.to);
  if (mode === 'none') return null;
  if (mode === 'lastYear') return toRange(from.minus({ years: 1 }), to.minus({ years: 1 }));
  if (preset === 'thisMonth') return toRange(from.minus({ months: 1 }), to.minus({ months: 1 }));
  if (preset === 'lastMonth') return toRange(from.minus({ months: 1 }), from.minus({ days: 1 }));
  return toRange(from.minus({ days: daysIn(range) }), from.minus({ days: 1 }));
}

export function isRangeTooLong(range: DateRange): boolean {
  return daysIn(range) > MAX_RANGE_DAYS;
}

export function computeDelta(current: number, previous: number | null | undefined): Delta {
  if (previous === null || previous === undefined) return { kind: 'none' };
  if (previous === 0) return current === 0 ? { kind: 'change', pct: 0 } : { kind: 'new' };
  return { kind: 'change', pct: ((current - previous) / previous) * 100 };
}
