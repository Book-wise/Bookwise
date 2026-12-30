/** Query shared by every report endpoint. Dates are `YYYY-MM-DD` in the tenant timezone. */
export interface ReportQuery {
  from: string;
  to: string;
  compare_from?: string;
  compare_to?: string;
  location_id?: number;
}

export interface ReportMeta {
  from: string;
  to: string;
  compare_from: string | null;
  compare_to: string | null;
  currency: string;
}

/** Both periods share one shape; the backend sends no deltas, the front computes them. */
export interface ReportResponse<T> {
  data: { current: T; comparative: T | null; meta: ReportMeta };
}

/** Bookwise does not sell products. */
export type SalesReportItemType = 'service' | 'pack';

export interface SalesReportPeriod {
  totals: { amount: number; count: number; avg_ticket: number };
  /** Always both types. Packs have no location, so they are 0 when `location_id` is sent. */
  by_item_type: { type: SalesReportItemType; amount: number; count: number }[];
  /** Always empty until the tenant model has service categories. */
  by_category: { category: string; amount: number; count: number }[];
  /** Top 10 by amount. The comparative period lists these same services, with 0 when there were no sales. */
  by_service: { service_id: number; name: string; amount: number; count: number }[];
  /** Full range, days without sales come as 0. */
  series: { date: string; amount: number; count: number }[];
}
