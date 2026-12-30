import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { ReportsApiService } from './reports-api.service';
import { environment } from '@env/environment';

describe('ReportsApiService', () => {
  let service: ReportsApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(ReportsApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('getSalesReport sends both periods and the location', () => {
    service
      .getSalesReport({ from: '2026-11-30', to: '2026-12-29', compare_from: '2026-10-31', compare_to: '2026-11-29', location_id: 4 })
      .subscribe();

    const req = httpMock.expectOne((r) => r.url === `${environment.apiUrl}/reports/sales`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.toString()).toBe(
      'from=2026-11-30&to=2026-12-29&compare_from=2026-10-31&compare_to=2026-11-29&location_id=4',
    );
    req.flush({});
  });

  it('getSalesReport omits the comparison and location when they are not set', () => {
    service.getSalesReport({ from: '2026-12-01', to: '2026-12-29' }).subscribe();

    const req = httpMock.expectOne((r) => r.url === `${environment.apiUrl}/reports/sales`);
    expect(req.request.params.toString()).toBe('from=2026-12-01&to=2026-12-29');
    req.flush({});
  });

  it('getBookingsReport calls the bookings endpoint with the same query', () => {
    service.getBookingsReport({ from: '2026-12-01', to: '2026-12-29', location_id: 4 }).subscribe();

    const req = httpMock.expectOne((r) => r.url === `${environment.apiUrl}/reports/bookings`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.toString()).toBe('from=2026-12-01&to=2026-12-29&location_id=4');
    req.flush({});
  });
});
