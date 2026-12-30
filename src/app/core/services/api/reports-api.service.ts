import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '@env/environment';
import { BookingsReportPeriod, ReportQuery, ReportResponse, SalesReportPeriod } from '@models';
import { buildHttpParams } from './build-http-params';

@Injectable({ providedIn: 'root' })
export class ReportsApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiUrl;

  getSalesReport(query: ReportQuery): Observable<ReportResponse<SalesReportPeriod>> {
    return this.http.get<ReportResponse<SalesReportPeriod>>(`${this.baseUrl}/reports/sales`, {
      params: buildHttpParams(query),
    });
  }

  getBookingsReport(query: ReportQuery): Observable<ReportResponse<BookingsReportPeriod>> {
    return this.http.get<ReportResponse<BookingsReportPeriod>>(`${this.baseUrl}/reports/bookings`, {
      params: buildHttpParams(query),
    });
  }
}
