import { DateTime } from 'luxon';
import { comparisonRange, computeDelta, isRangeTooLong, periodRange } from './report-period.util';

describe('report-period.util', () => {
  const today = DateTime.fromISO('2026-12-29', { zone: 'America/Santiago' });

  it('resolves each preset, today included', () => {
    expect(periodRange('last7', today)).toEqual({ from: '2026-12-23', to: '2026-12-29' });
    expect(periodRange('last30', today)).toEqual({ from: '2026-11-30', to: '2026-12-29' });
    expect(periodRange('last4weeks', today)).toEqual({ from: '2026-12-02', to: '2026-12-29' });
    expect(periodRange('thisMonth', today)).toEqual({ from: '2026-12-01', to: '2026-12-29' });
    expect(periodRange('lastMonth', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('compares rolling periods with the same number of days right before', () => {
    expect(comparisonRange('previous', 'last30', { from: '2026-11-30', to: '2026-12-29' }))
      .toEqual({ from: '2026-10-31', to: '2026-11-29' });
    expect(comparisonRange('previous', 'custom', { from: '2026-12-10', to: '2026-12-10' }))
      .toEqual({ from: '2026-12-09', to: '2026-12-09' });
  });

  it('compares calendar months with the same days of the month before', () => {
    expect(comparisonRange('previous', 'thisMonth', { from: '2026-12-01', to: '2026-12-29' }))
      .toEqual({ from: '2026-11-01', to: '2026-11-29' });
    expect(comparisonRange('previous', 'lastMonth', { from: '2026-11-01', to: '2026-11-30' }))
      .toEqual({ from: '2026-10-01', to: '2026-10-31' });
  });

  it('compares with the same period of last year, or with nothing', () => {
    const range = { from: '2026-11-30', to: '2026-12-29' };
    expect(comparisonRange('lastYear', 'last30', range)).toEqual({ from: '2025-11-30', to: '2025-12-29' });
    expect(comparisonRange('none', 'last30', range)).toBeNull();
  });

  it('accepts 366 days and rejects 367', () => {
    expect(isRangeTooLong({ from: '2026-01-01', to: '2027-01-01' })).toBe(false);
    expect(isRangeTooLong({ from: '2026-01-01', to: '2027-01-02' })).toBe(true);
  });

  it('computes the change, never dividing by zero', () => {
    expect(computeDelta(58, 83)).toEqual({ kind: 'change', pct: expect.closeTo(-30.12, 2) });
    expect(computeDelta(0, 0)).toEqual({ kind: 'change', pct: 0 });
    expect(computeDelta(5, 0)).toEqual({ kind: 'new' });
    expect(computeDelta(5, null)).toEqual({ kind: 'none' });
  });
});
