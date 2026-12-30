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

export type BookingsReportOrigin = 'agenda' | 'web' | 'agent' | 'unknown';
export type BookingsReportStatus =
  | 'reservado'
  | 'confirmado'
  | 'asiste'
  | 'no_asistio'
  | 'pendiente'
  | 'en_espera'
  | 'cancelado';

export interface BookingsReportPeriod {
  totals: {
    /** Cancelled ones included, as in every count below. */
    bookings: number;
    attendances: number;
    no_shows: number;
    /** Null when there is no capacity to compare with. Overbooking can take it past 100. */
    occupancy_pct: number | null;
    /** Over the bookings that were not cancelled. */
    no_show_rate_pct: number;
  };
  /** Always 24 rows, "00:00" to "23:00". */
  by_hour: { hour: string; count: number }[];
  /** Always the four origins. WhatsApp bookings come as `agent`. */
  by_origin: { origin: BookingsReportOrigin; count: number }[];
  /** Always the seven statuses. */
  by_status: { status_id: number; status: BookingsReportStatus; count: number }[];
  /** Top 10. The comparative period lists these same services, with 0 when there were none. */
  by_service_top: { service_id: number; name: string; count: number }[];
  /** Each period's own top 10: rows are not comparable between periods. */
  top_clients: { client_id: number; name: string; count: number }[];
  clients: { new: number; recurrent: number };
  /** Full range, one row per day. */
  series: { date: string; bookings: number; estimated_revenue: number }[];
  /**
   * One row per day. `occupancy_pct` is null on days without capacity (closed), even with booked minutes.
   * Missing until the backend that adds it is deployed.
   */
  occupancy_by_day?: {
    date: string;
    occupancy_pct: number | null;
    booked_minutes: number;
    capacity_minutes: number;
  }[];
}
