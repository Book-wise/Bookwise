import type { ChartOptions } from 'chart.js';
import { DateTime } from 'luxon';
import { CURRENCY_CONFIG } from '@shared/config/currency.config';
import { computeDelta } from './report-period.util';

export interface DeltaView {
  label: string;
  tone: 'good' | 'bad' | 'neutral';
}

export interface ReportRow {
  id: string | number;
  label: string;
  value: string;
  detail: string;
  /** 0-100: the width of the bar. */
  share: number;
  delta: DeltaView | null;
  /** CSS custom property for the bar; the default accent when missing. */
  color?: string;
}

/** Which direction is good news for the business; `none` when neither is. */
export type Polarity = 'higher' | 'lower' | 'none';

const oneDecimal = new Intl.NumberFormat(CURRENCY_CONFIG.locale, { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat(CURRENCY_CONFIG.locale, { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat(CURRENCY_CONFIG.locale, { notation: 'compact', maximumFractionDigits: 1 });

export const formatInteger = (value: number): string => integer.format(value);
export const formatCompact = (value: number): string => compact.format(value);
export const formatPercent = (value: number): string => `${oneDecimal.format(value)}%`;
export const shortDate = (iso: string | undefined): string => (iso ? DateTime.fromISO(iso).toFormat('dd/MM') : '');
export const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
export const shareOf = (value: number, total: number): number => (total > 0 ? (value / total) * 100 : 0);
export const cssColor = (token: string): string => getComputedStyle(document.body).getPropertyValue(token).trim();

function tone(change: number, polarity: Polarity): DeltaView['tone'] {
  if (change === 0 || polarity === 'none') return 'neutral';
  return change > 0 === (polarity === 'higher') ? 'good' : 'bad';
}

function signed(change: number, unit: string): string {
  const sign = change === 0 ? '' : change > 0 ? '+' : '−';
  return `${sign}${oneDecimal.format(Math.abs(change))}${unit}`;
}

/** Relative change, in %. `newLabel` replaces the percentage when there was nothing before. */
export function deltaView(
  current: number,
  previous: number | null | undefined,
  newLabel: string,
  polarity: Polarity = 'higher',
): DeltaView | null {
  const delta = computeDelta(current, previous);
  if (delta.kind === 'none') return null;
  if (delta.kind === 'new') return { label: newLabel, tone: tone(1, polarity) };
  const change = Math.round(delta.pct * 10) / 10;
  return { label: signed(change, '%'), tone: tone(change, polarity) };
}

/** Difference between two percentages, in points. `unit` is the translated abbreviation. */
export function pointsView(
  current: number | null,
  previous: number | null | undefined,
  unit: string,
  polarity: Polarity = 'higher',
): DeltaView | null {
  if (current === null || previous === null || previous === undefined) return null;
  const change = Math.round((current - previous) * 10) / 10;
  return { label: signed(change, ` ${unit}`), tone: tone(change, polarity) };
}

/** Options shared by every report chart. Colors are read from the CSS tokens of the active theme. */
export function chartBase(): {
  text: string;
  grid: string;
  options: Pick<ChartOptions, 'responsive' | 'maintainAspectRatio' | 'interaction'>;
  legend: object;
} {
  const text = cssColor('--text-color-secondary');
  return {
    text,
    grid: cssColor('--surface-border'),
    options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false } },
    legend: { position: 'bottom', labels: { color: text, boxWidth: 12, boxHeight: 12 } },
  };
}
