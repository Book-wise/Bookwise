import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal, computed } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { FullCalendarComponent } from './full-calendar.component';
import { AuthService } from '@services/auth.service';
import { TenantSwitchService } from '@services/tenant-switch.service';
import type { TenantSwitchResult } from '@services/tenant-switch.service';
import { LocationsApiService } from '@services/api/locations-api.service';
import { ProvidersApiService } from '@services/api/providers-api.service';
import { BlockedSlotsApiService } from '@services/api/blocked-slots-api.service';
import { BookingsApiService } from '@services/api/bookings-api.service';
import { ServicesApiService } from '@services/api/services-api.service';
import { ClientsApiService } from '@services/api/clients-api.service';
import { HolidaysApiService } from '@services/api/holidays-api.service';
import { TenantSettingsApiService } from '@services/api/tenant-settings-api.service';
import { MessageService } from 'primeng/api';
import { HttpErrorService } from '@services/http-error.service';
import { CalendarNavigationService } from '@services/calendar-navigation.service';
import { BookingStore } from '@core/stores/booking.store';
import { SubscriptionStore } from '@core/stores/subscription.store';
import { Booking, BookingStatus, Client, Location, Provider, Service, User } from '@models';
import type { EventContentArg } from '@fullcalendar/core';
import { DateTime } from 'luxon';
import { formatCLP } from '@shared/config/currency.config';
import type { Payment } from '@models';
import { formatSpanishLongDate } from '@core/utils/booking-sheet.util';

/**
 * Integration tests for the calendar-navigation flow inside FullCalendarComponent.
 * Uses the REAL CalendarNavigationService + BookingStore with mocked API services,
 * so the transactional one-shot consumption and the store filter sync are exercised
 * end-to-end at the component layer. The FullCalendar instance is not part of the
 * assertions — the loadLocations/loadProviders data flow is what these tests verify.
 */

// Browser APIs not implemented in jsdom — stubbed so PrimeNG/dialog/scroll
// components used by FullCalendarComponent can be instantiated under test.
beforeAll(() => {
  (window as any).matchMedia ??= (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
  (globalThis as any).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  (globalThis as any).IntersectionObserver ??= class {
    root = null;
    rootMargin = '';
    thresholds = [];
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

describe('FullCalendarComponent — calendar navigation integration', () => {
  const specPerms = { clientsView: true };
  let fixture: ReturnType<typeof TestBed.createComponent<FullCalendarComponent>>;
  let component: FullCalendarComponent;
  let calNav: CalendarNavigationService;
  let store: InstanceType<typeof BookingStore>;
  let mockRouter: { navigate: ReturnType<typeof vi.fn> };
  let mockLocationsApi: {
    getLocations: ReturnType<typeof vi.fn>;
    getRegions: ReturnType<typeof vi.fn>;
    getAllComunas: ReturnType<typeof vi.fn>;
  };
  let mockProvidersApi: { getProviders: ReturnType<typeof vi.fn> };
  let mockBookingsApi: { getBookings: ReturnType<typeof vi.fn>; getBooking: ReturnType<typeof vi.fn>; cancelBooking: ReturnType<typeof vi.fn> };
  let mockBlockedSlotsApi: { getBlockedSlots: ReturnType<typeof vi.fn> };
  let mockServicesApi: { getServices: ReturnType<typeof vi.fn>; getPacks: ReturnType<typeof vi.fn> };
  let mockClientsApi: { getClients: ReturnType<typeof vi.fn> };
  let mockMessageService: { add: ReturnType<typeof vi.fn> };
  let mockHttpError: { handle: ReturnType<typeof vi.fn>; toToastConfig: ReturnType<typeof vi.fn> };
  let mockSubscriptionStore: {
    features: ReturnType<typeof signal<Record<string, boolean> | null>>;
    loaded: ReturnType<typeof signal<Record<string, boolean>>>;
    loadSubscription: ReturnType<typeof vi.fn>;
  };
  let mockAuthUser: ReturnType<typeof signal<User | null>>;
  let mockTenantSwitch: {
    lastSwitch: ReturnType<typeof signal<TenantSwitchResult | null>>;
    switchTenant: ReturnType<typeof vi.fn>;
  };

  /** Test admin user with a stable id — the preference key is per-user. */
  function testUser(id: number): User {
    return { id, email: 'admin@test.com', name: 'Admin', role: 'admin' };
  }

  /**
   * The FullCalendar instance is created in ngAfterViewInit/initCalendar, which
   * does not run in this test environment (no rendered view). Stub the instance
   * so applyPendingView() can exercise its changeView call — the data flow under
   * test, not FullCalendar internals.
   */
  function stubCalendar(): { changeView: ReturnType<typeof vi.fn> } {
    const calendarMock = { changeView: vi.fn(), refetchEvents: vi.fn(), destroy: vi.fn() };
    (component as unknown as { calendar: unknown }).calendar = calendarMock as never;
    return calendarMock;
  }

  const locCentro: Location = {
    id: 1,
    name: 'Sucursal Centro',
    address: '',
    city: '',
    timezone: 'America/Santiago',
    active: true,
  };
  const locNorte: Location = {
    id: 2,
    name: 'Sucursal Norte',
    address: '',
    city: '',
    timezone: 'America/Santiago',
    active: true,
  };
  const locSur: Location = {
    id: 3,
    name: 'Sucursal Sur',
    address: '',
    city: '',
    timezone: 'America/Santiago',
    active: false,
  };
  const providerAna: Provider = {
    id: 7,
    first_name: 'Ana',
    last_name: 'Torres',
    email: 'ana@test.com',
    active: true,
    location: locNorte,
    roles: [{ id: 1, slug: 'staff', name: 'Staff', permissions: [] }],
  };
  const providerJuan: Provider = {
    id: 8,
    first_name: 'Juan',
    last_name: 'Pérez',
    email: 'juan@test.com',
    active: true,
    location: locCentro,
    roles: [{ id: 1, slug: 'staff', name: 'Staff', permissions: [] }],
  };
  // Sólo recepcionista: activo → visible (C2, ya no hay filtro de rol)
  const providerRosa: Provider = {
    id: 9,
    first_name: 'Rosa',
    last_name: 'Mesa',
    email: 'rosa@test.com',
    active: true,
    location: locCentro,
    roles: [{ id: 3, slug: 'recepcionista', name: 'Recepcionista', permissions: [] }],
  };
  // staff_readonly: activo y visible (C2)
  const providerLuis: Provider = {
    id: 10,
    first_name: 'Luis',
    last_name: 'Rojas',
    email: 'luis@test.com',
    active: true,
    location: locCentro,
    roles: [{ id: 4, slug: 'staff_readonly', name: 'Staff (solo lectura)', permissions: [] }],
  };
  // Inactivo: excluido por active, sin importar el rol (C2)
  const providerSofia: Provider = {
    id: 11,
    first_name: 'Sofía',
    last_name: 'Lagos',
    email: 'sofia@test.com',
    active: false,
    location: locCentro,
    roles: [{ id: 5, slug: 'staff', name: 'Staff', permissions: [] }],
  };

  beforeEach(async () => {
    mockRouter = { navigate: vi.fn(() => Promise.resolve(true)) };
    mockLocationsApi = {
      getLocations: vi.fn(() => of([locCentro, locNorte])),
      getRegions: vi.fn(() => of({ data: [] })),
      getAllComunas: vi.fn(() => of({ data: [] })),
    };
    mockProvidersApi = { getProviders: vi.fn(() => of([providerAna, providerJuan])) };
    mockBookingsApi = {
      cancelBooking: vi.fn(() => of({ data: {} })), getBookings: vi.fn(() => of({ data: [], meta: {} })), getBooking: vi.fn((id: number) => of({ id } as unknown as Booking)) };
    mockBlockedSlotsApi = { getBlockedSlots: vi.fn(() => of({ data: [] })) };
    mockServicesApi = { getServices: vi.fn(() => of([])), getPacks: vi.fn(() => of({ data: [] })) };
    mockClientsApi = { getClients: vi.fn(() => of([])) };
    mockMessageService = { add: vi.fn() };
    mockHttpError = { handle: vi.fn(), toToastConfig: vi.fn() };
    mockSubscriptionStore = {
      features: signal<Record<string, boolean> | null>(null),
      loaded: signal<Record<string, boolean>>({ subscription: true }),
      loadSubscription: vi.fn(),
    };

    // Per-user preferences (last location) live in localStorage — cleared between
    // tests so no test inherits another one's key.
    localStorage.clear();
    mockAuthUser = signal<User | null>(testUser(5));
    mockTenantSwitch = { lastSwitch: signal<TenantSwitchResult | null>(null), switchTenant: vi.fn(() => of(void 0)) };

    await TestBed.configureTestingModule({
      imports: [FullCalendarComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: Router, useValue: mockRouter },
        // The component reads `?date=` from the route snapshot/subscription; a
        // minimal ActivatedRoute keeps the calendar navigation tests hermetic.
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap({}) },
            queryParamMap: of(convertToParamMap({})),
          },
        },
        // Minimally mocked AuthService — the component and BookingStore only
        // read `user()` in these flows.
        { provide: AuthService, useValue: { user: computed(() => mockAuthUser()), userRole: computed(() => mockAuthUser()?.role ?? null), hasPermission: (p: string) => p === 'clients.view' && specPerms.clientsView } },
        { provide: TenantSwitchService, useValue: mockTenantSwitch },
        { provide: LocationsApiService, useValue: mockLocationsApi },
        { provide: ProvidersApiService, useValue: mockProvidersApi },
        { provide: BlockedSlotsApiService, useValue: mockBlockedSlotsApi },
        { provide: BookingsApiService, useValue: mockBookingsApi },
        { provide: ServicesApiService, useValue: mockServicesApi },
        { provide: ClientsApiService, useValue: mockClientsApi },
        { provide: HolidaysApiService, useValue: { getHolidays: vi.fn(() => of([])) } },
        { provide: TenantSettingsApiService, useValue: { getSettings: vi.fn(() => of({ block_bookings_on_holidays: true })) } },
        { provide: MessageService, useValue: mockMessageService },
        { provide: HttpErrorService, useValue: mockHttpError },
        // El sello de origen lee la capacidad del plan desde el store de
        // suscripción; acá no se ejercita el fetch, así que se stubea. Con
        // `features` en null el sello depende sólo del dato de la reserva.
        { provide: SubscriptionStore, useValue: mockSubscriptionStore },
        // REAL service — the transactional consumption is the behavior under test
        CalendarNavigationService,
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FullCalendarComponent);
    component = fixture.componentInstance;
    calNav = TestBed.inject(CalendarNavigationService);
    store = TestBed.inject(BookingStore);

    // createComponent already runs ngOnInit (initial default load); reset the
    // providers spy so each test can assert its OWN loadLocations() call.
    mockProvidersApi.getProviders.mockClear();
  });

  describe('pending navigation consumption', () => {
    it('pre-selects pending location and provider and clears pending state transactionally', () => {
      calNav.navigateToCalendar(2, 7, [], mockRouter as unknown as Router);
      expect(calNav.hasPendingNavigation()).toBe(true);

      component.loadLocations();

      // Pending filters applied to the local filter state
      expect(component.selectedLocationId).toBe(2);
      expect(component.selectedProviderId).toBe(7);
      // Providers fetched for the pending location only (no default fallback)
      expect(mockProvidersApi.getProviders).toHaveBeenCalledTimes(1);
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 2 });
      // Transactional: pending state consumed and cleared in the same flow
      expect(calNav.hasPendingNavigation()).toBe(false);
      expect(calNav.consumePending()).toEqual({ locationId: null, providerId: null, statusIds: [], view: null, gotoDate: null, rangeEnd: null });
    });

    it('syncs the pre-selected filters into the BookingStore', () => {
      calNav.navigateToCalendar(2, 7, [], mockRouter as unknown as Router);

      component.loadLocations();

      expect(store.filters().selectedLocationId).toBe(2);
      expect(store.filters().selectedProviderId).toBe(7);
    });

    it('shows the welcome toast with provider and location names', () => {
      calNav.navigateToCalendar(2, 7, [], mockRouter as unknown as Router);

      component.loadLocations();

      expect(mockMessageService.add).toHaveBeenCalledTimes(1);
      const toast = mockMessageService.add.mock.calls[0][0] as {
        key: string;
        summary: string;
        detail: string;
        severity: string;
      };
      expect(toast.key).toBe('global');
      expect(toast.severity).toBe('success');
      expect(toast.summary).toBe('Ana Torres');
      // Detail is i18n'd and always reports the filter context ("Filtro: ..."),
      // not only the provider + location names.
      expect(toast.detail).toBe(
        component.lang.t('cal.welcome_agenda_detail', {
          provider: 'Ana Torres',
          location: 'Sucursal Norte',
          filter_label: component.lang.t('cal.toast.filter_label'),
          statuses: component.lang.t('cal.placeholder.all_statuses'),
        }),
      );
      expect(toast.detail).toContain('Sucursal Norte');
      expect(toast.detail).toContain('Filtro: Todos los estados');
    });

    it('clears a pre-selection missing from the loaded list, without toast', () => {
      calNav.navigateToCalendar(2, 999, [], mockRouter as unknown as Router);

      component.loadLocations();

      // C3: the pinned provider never existed in the list → the selection is
      // reconciled to null ("todos los profesionales") and nothing is confirmed.
      expect(component.selectedProviderId).toBeNull();
      expect(store.filters().selectedProviderId).toBeNull();
      expect(mockMessageService.add).not.toHaveBeenCalled();
    });

    it('applies a status-only pending navigation (e.g. dashboard pending card) to the status filter', () => {
      // location/provider null — only statusIds pending (dashboard pending card path).
      calNav.navigateToCalendar(null, null, [5], mockRouter as unknown as Router);
      expect(calNav.hasPendingNavigation()).toBe(true);

      component.loadLocations();

      // Status filter applied even though the calendar used the default first location
      expect(component.selectedStatusIds).toEqual([5]);
      expect(component.selectedLocationId).toBe(1);
      expect(store.filters().selectedStatusIds).toEqual([5]);
      expect(store.filters().selectedLocationId).toBe(1);
      // Transactional: pending state consumed and cleared in the same flow
      expect(calNav.hasPendingNavigation()).toBe(false);
      expect(calNav.consumePending()).toEqual({ locationId: null, providerId: null, statusIds: [], view: null, gotoDate: null, rangeEnd: null });
    });

    it('shows the pending-context info toast on a status-only pending navigation', () => {
      // Dashboard "Pending appointments" card path: statusIds only, no location/provider.
      calNav.navigateToCalendar(null, null, [5], mockRouter as unknown as Router);

      component.loadLocations();

      // Default location loaded with the Pending filter applied
      expect(component.selectedLocationId).toBe(1);
      expect(component.selectedStatusIds).toEqual([5]);
      // Exactly one toast: the pending-context toast (no provider welcome toast)
      expect(mockMessageService.add).toHaveBeenCalledTimes(1);
      const toast = mockMessageService.add.mock.calls[0][0] as {
        key: string;
        severity: string;
        summary: string;
        detail: string;
        life: number;
      };
      expect(toast.key).toBe('global');
      expect(toast.severity).toBe('info');
      expect(toast.life).toBe(6000);
      expect(toast.summary).toBe(component.lang.t('cal.pending_title'));
      // No view context carried → the default (current week) fallback message,
      // which still reports status filter + shown location + provider.
      expect(toast.detail).toBe(
        component.lang.t('cal.pending_context_toast', {
          statuses: component.lang.t('status.5'),
          location: 'Sucursal Centro',
          provider: component.lang.t('cal.placeholder.all_providers'),
          location_label: component.lang.t('cal.toast.location_label'),
          provider_label: component.lang.t('cal.toast.provider_label'),
        }),
      );
      expect(toast.detail).toContain('Sucursal Centro');
      expect(toast.detail).toContain('Todos los profesionales');
    });

    it('applies a month view context via changeView and explains the month in the toast', () => {
      // Dashboard "Pending appointments" card in 'mes' range mode: month view
      // (dayGridMonth) positioned on the first day of the selected month.
      const calendarMock = stubCalendar();

      calNav.navigateToCalendar(null, null, [5], mockRouter as unknown as Router, {
        view: 'dayGridMonth',
        gotoDate: '2026-09-01',
      });

      component.loadLocations();

      expect(component.selectedLocationId).toBe(1);
      expect(component.selectedStatusIds).toEqual([5]);
      // The pending view request is applied one-shot on the calendar instance
      expect(calendarMock.changeView).toHaveBeenCalledTimes(1);
      expect(calendarMock.changeView).toHaveBeenCalledWith('dayGridMonth', '2026-09-01');

      expect(mockMessageService.add).toHaveBeenCalledTimes(1);
      const toast = mockMessageService.add.mock.calls[0][0] as { summary: string; detail: string };
      expect(toast.summary).toBe(component.lang.t('cal.pending_title'));
      const monthLabel = DateTime.fromISO('2026-09-01').setLocale('es').toFormat("LLLL 'de' yyyy");
      expect(toast.detail).toBe(
        component.lang.t('cal.pending_context_mes', {
          month: monthLabel,
          statuses: component.lang.t('status.5'),
          location: 'Sucursal Centro',
          provider: component.lang.t('cal.placeholder.all_providers'),
          location_label: component.lang.t('cal.toast.location_label'),
          provider_label: component.lang.t('cal.toast.provider_label'),
        }),
      );
      // The composed detail also reports the shown location and provider.
      expect(toast.detail).toContain('Sucursal Centro');
      expect(toast.detail).toContain('Todos los profesionales');
    });

    it('applies a week view context and explains the week range in the toast', () => {
      // Dashboard "Pending appointments" card in 'semana' range mode.
      const calendarMock = stubCalendar();

      calNav.navigateToCalendar(null, null, [5], mockRouter as unknown as Router, {
        view: 'timeGridWeek',
        gotoDate: '2026-08-31',
        rangeEnd: '2026-09-06',
      });

      component.loadLocations();

      expect(calendarMock.changeView).toHaveBeenCalledTimes(1);
      expect(calendarMock.changeView).toHaveBeenCalledWith('timeGridWeek', '2026-08-31');

      const toast = mockMessageService.add.mock.calls[0][0] as { detail: string };
      expect(toast.detail).toBe(
        component.lang.t('cal.pending_context_semana', {
          start: '31/08/2026',
          end: '06/09/2026',
          statuses: component.lang.t('status.5'),
          location: 'Sucursal Centro',
          provider: component.lang.t('cal.placeholder.all_providers'),
          location_label: component.lang.t('cal.toast.location_label'),
          provider_label: component.lang.t('cal.toast.provider_label'),
        }),
      );
      // The composed detail also reports the shown location and provider.
      expect(toast.detail).toContain('Sucursal Centro');
      expect(toast.detail).toContain('Todos los profesionales');
    });

    it('falls back to a week view for a custom (libre) range and explains the period', () => {
      // Dashboard "Pending appointments" card in 'libre' range mode: a custom
      // range may span two months — the calendar must NOT try to render both,
      // it opens the week of the range start and describes the selected period.
      const calendarMock = stubCalendar();

      calNav.navigateToCalendar(null, null, [5], mockRouter as unknown as Router, {
        view: 'timeGridWeek',
        gotoDate: '2026-08-15',
        rangeEnd: '2026-09-30',
      });

      component.loadLocations();

      expect(calendarMock.changeView).toHaveBeenCalledTimes(1);
      expect(calendarMock.changeView).toHaveBeenCalledWith('timeGridWeek', '2026-08-15');

      const toast = mockMessageService.add.mock.calls[0][0] as { detail: string };
      expect(toast.detail).toBe(
        component.lang.t('cal.pending_context_libre', {
          start: '15/08/2026',
          end: '30/09/2026',
          statuses: component.lang.t('status.5'),
          location: 'Sucursal Centro',
          provider: component.lang.t('cal.placeholder.all_providers'),
          location_label: component.lang.t('cal.toast.location_label'),
          provider_label: component.lang.t('cal.toast.provider_label'),
        }),
      );
      // The composed detail also reports the shown location and provider.
      expect(toast.detail).toContain('Sucursal Centro');
      expect(toast.detail).toContain('Todos los profesionales');
    });
  });

  describe('pending navigation edge cases', () => {
    it('consumes and clears pending navigation when the locations API returns an empty list', () => {
      mockLocationsApi.getLocations.mockReturnValue(of([]));
      calNav.navigateToCalendar(2, 7, [], mockRouter as unknown as Router);
      expect(calNav.hasPendingNavigation()).toBe(true);

      component.loadLocations();

      expect(calNav.hasPendingNavigation()).toBe(false);
      expect(calNav.consumePending()).toEqual({ locationId: null, providerId: null, statusIds: [], view: null, gotoDate: null, rangeEnd: null });
    });

    it('does not apply the provider intent when loading providers fails, and surfaces the error', () => {
      mockProvidersApi.getProviders.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 500, statusText: 'Server Error' })),
      );
      calNav.navigateToCalendar(2, 7, [], mockRouter as unknown as Router);

      component.loadLocations();

      // Drop del apply-intent-anyway en error: la pre-selección no se aplica ni
      // se sincroniza al store; solo se informa el fallo genérico.
      expect(component.selectedProviderId).toBeNull();
      expect(store.filters().selectedProviderId).toBeNull();
      expect(mockHttpError.handle).toHaveBeenCalledTimes(1);
    });

    it('clears unconsumed pending navigation when the component is destroyed', () => {
      calNav.navigateToCalendar(2, 7, [], mockRouter as unknown as Router);
      expect(calNav.hasPendingNavigation()).toBe(true);

      fixture.destroy();

      expect(calNav.hasPendingNavigation()).toBe(false);
    });
  });

  describe('page refresh (no pending navigation)', () => {
    it('falls back to the first location, no provider and no toast', () => {
      // Fresh component + fresh service in this test: nothing pending
      component.loadLocations();

      expect(component.selectedLocationId).toBe(1);
      expect(component.selectedProviderId).toBeNull();
      expect(calNav.hasPendingNavigation()).toBe(false);
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 1 });
      expect(store.filters().selectedLocationId).toBe(1);
      expect(store.filters().selectedProviderId).toBeNull();
      expect(mockMessageService.add).not.toHaveBeenCalled();
    });
  });

  describe('C1 — location visibility (active locations only)', () => {
    it('excludes inactive locations from locationOptions', () => {
      component.locations.set([locCentro, locNorte, locSur]);

      const values = component.locationOptions().map((o) => o.value);
      expect(values).toEqual([1, 2]);
      expect(values).not.toContain(3);
    });

    it('defaults the loaded location to the first ACTIVE location', () => {
      // Inactive branch first in the payload → never picked as default
      mockLocationsApi.getLocations.mockReturnValue(of([locSur, locCentro, locNorte]));

      component.loadLocations();

      expect(component.selectedLocationId).toBe(1);
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 1 });
    });

    it('keeps an explicit navigation intent to an inactive location', () => {
      mockLocationsApi.getLocations.mockReturnValue(of([locCentro, locSur]));
      calNav.navigateToCalendar(3, null, [], mockRouter as unknown as Router);

      component.loadLocations();

      // Deliberate navigation wins over the active-only rule
      expect(component.selectedLocationId).toBe(3);
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 3 });
    });
  });

  describe('C2 — provider visibility (active only)', () => {
    it('shows active providers regardless of role', () => {
      component.providers.set([providerAna, providerSofia]);

      const values = component.providerOptions().map((o) => o.value);
      expect(values).toContain(7); // activo + staff
      expect(values).not.toContain(11); // inactivo → oculto
    });

    it('shows active providers with role staff_readonly', () => {
      component.providers.set([providerLuis]);

      expect(component.providerOptions().map((o) => o.value)).toEqual([10]);
    });

    it('shows active providers whose only role is recepcionista', () => {
      component.providers.set([providerRosa, providerJuan]);

      const values = component.providerOptions().map((o) => o.value);
      expect(values).toContain(8); // staff visible
      expect(values).toContain(9); // recepcionista-only → ahora visible
    });
  });

  describe('C3 — stale provider selection reconcile', () => {
    it('clears a stale selection when a reload hides the selected provider', () => {
      // User had Juan (active staff) selected and synced to the store
      component.selectedProviderId = 8;
      component.onFilterChange();
      expect(store.filters().selectedProviderId).toBe(8);

      // Reload returns Juan now inactive → excluded because inactive
      const juanInactive: Provider = { ...providerJuan, active: false };
      mockProvidersApi.getProviders.mockReturnValue(of([providerAna, juanInactive]));

      component.loadProviders(1);

      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 1 });
      expect(component.selectedProviderId).toBeNull();
      expect(store.filters().selectedProviderId).toBeNull();
      expect(mockMessageService.add).not.toHaveBeenCalled();
    });

    it('keeps the selection when the provider is still visible after a reload', () => {
      component.selectedProviderId = 8;
      component.onFilterChange();
      expect(store.filters().selectedProviderId).toBe(8);

      // Default mock list still has Juan as active staff → selection survives
      component.loadProviders(1);

      expect(component.selectedProviderId).toBe(8);
      expect(store.filters().selectedProviderId).toBe(8);
    });
  });

  describe('slot duration density selector', () => {
    const setOptionStub = () => ({ setOption: vi.fn(), destroy: vi.fn() });

    it('updates the signal and the live calendar slotDuration when a duration is selected', () => {
      const calendarMock = setOptionStub();
      (component as unknown as { calendar: unknown }).calendar = calendarMock as never;

      component.applySlotDuration(40);

      expect(component.slotDurationMinutes()).toBe(40);
      expect(component.calendarOptions.slotDuration).toBe('00:40:00');
      expect(calendarMock.setOption).toHaveBeenCalledWith('slotDuration', '00:40:00');
      // Snap follows slotDuration by FullCalendar default — never hardcoded
      expect(component.calendarOptions.snapDuration).toBeUndefined();
    });

    it('formats edge durations for the density control', () => {
      const calendarMock = setOptionStub();
      (component as unknown as { calendar: unknown }).calendar = calendarMock as never;

      component.applySlotDuration(60);
      expect(component.slotDurationMinutes()).toBe(60);
      expect(component.calendarOptions.slotDuration).toBe('01:00:00');
      expect(calendarMock.setOption).toHaveBeenCalledWith('slotDuration', '01:00:00');
      expect(component.calendarOptions.snapDuration).toBeUndefined();

      component.applySlotDuration(5);
      expect(component.slotDurationMinutes()).toBe(5);
      expect(component.calendarOptions.slotDuration).toBe('00:05:00');
      expect(calendarMock.setOption).toHaveBeenCalledWith('slotDuration', '00:05:00');
      expect(component.calendarOptions.snapDuration).toBeUndefined();
    });

    it('exposes the 8 duration options with localized labels', () => {
      expect(component.slotDurationOptions).toEqual([5, 10, 15, 20, 30, 40, 45, 60]);
      // Default selection matches the initial grid (30min)
      expect(component.slotDurationMinutes()).toBe(30);
      for (const m of component.slotDurationOptions) {
        expect(component.slotDurationLabel(m)).toBe(`${m} minutos`);
      }
    });
  });

  describe('remember last location (per user, localStorage)', () => {
    const keyFor = (userId: number) => `bw:lastLocationId:${userId}`;

    it('opens the stored location when it still exists and is active', () => {
      localStorage.setItem(keyFor(5), '2');

      component.loadLocations();

      expect(component.selectedLocationId).toBe(2);
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 2 });
      expect(store.filters().selectedLocationId).toBe(2);
    });

    it('falls back to the first ACTIVE location when the stored one is inactive', () => {
      // Sucursal Sur (id 3) is inactive in the payload — not a valid default
      mockLocationsApi.getLocations.mockReturnValue(of([locCentro, locNorte, locSur]));
      localStorage.setItem(keyFor(5), '3');

      component.loadLocations();

      expect(component.selectedLocationId).toBe(1);
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 1 });
    });

    it('does not leak the stored location across users', () => {
      localStorage.setItem(keyFor(5), '2');
      mockAuthUser.set(testUser(9));

      component.loadLocations();

      // User 9 has no stored preference → default (first active location)
      expect(component.selectedLocationId).toBe(1);
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 1 });
    });

    it('persists the new location on an intentional dropdown change only', () => {
      // Simulates the user changing the sucursal dropdown: the beforeEach initial
      // load left previousLocationId = 1 (default); now the user picks location 2.
      component.selectedLocationId = 2;

      component.onLocationChange();

      expect(localStorage.getItem(keyFor(5))).toBe('2');
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 2 });
    });

    it('writes nothing when the default is applied without a user change', () => {
      // ngOnInit/loadLocations already applied the default in beforeEach — without
      // onLocationChange the preference must not exist.
      expect(localStorage.getItem(keyFor(5))).toBeNull();
    });
  });

  describe('viewing-as identity', () => {
    it('exposes the authenticated user name and a localized admin role label', () => {
      mockAuthUser.set(testUser(5));

      expect(component.userName()).toBe('Admin');
      expect(component.userRoleLabel()).toBe('Administrador');
    });

    it('maps a provider session role to the Professional label', () => {
      mockAuthUser.set({ ...testUser(5), role: 'provider' });

      expect(component.userRoleLabel()).toBe('Profesional');
    });

    it('falls back to empty name/label when no user is authenticated', () => {
      mockAuthUser.set(null);

      expect(component.userName()).toBe('');
      expect(component.userRoleLabel()).toBe('');
    });
  });

  describe('tenant switch effect (lastSwitch)', () => {
    it('re-applies the coordinator resolved location and provider after a switch', () => {
      mockTenantSwitch.lastSwitch.set({
        userId: 5,
        tenantId: 2,
        locationId: 2,
        providerId: 8,
      });

      fixture.detectChanges();

      // New tenant's lists are re-fetched and the resolved selection applied
      expect(mockLocationsApi.getLocations).toHaveBeenCalled();
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 2 });
      expect(component.selectedLocationId).toBe(2);
      expect(component.selectedProviderId).toBe(8);
      expect(store.filters().selectedLocationId).toBe(2);
      expect(store.filters().selectedProviderId).toBe(8);
    });

    it('reconciles a provider missing from the new tenant to null (all providers)', () => {
      mockTenantSwitch.lastSwitch.set({
        userId: 5,
        tenantId: 2,
        locationId: 1,
        providerId: 999,
      });

      fixture.detectChanges();

      expect(component.selectedLocationId).toBe(1);
      expect(component.selectedProviderId).toBeNull();
      expect(store.filters().selectedProviderId).toBeNull();
      // A switch is not a navigation intent — no context toast is emitted
      expect(mockMessageService.add).not.toHaveBeenCalled();
    });

    it('falls back to the first active location when the resolved one is not in the new tenant', () => {
      mockTenantSwitch.lastSwitch.set({
        userId: 5,
        tenantId: 2,
        locationId: 999,
        providerId: null,
      });

      fixture.detectChanges();

      expect(component.selectedLocationId).toBe(1);
      expect(mockProvidersApi.getProviders).toHaveBeenCalledWith({ location_id: 1 });
      expect(component.selectedProviderId).toBeNull();
    });

    it('does not re-apply a switch already present when the agenda mounts', () => {
      // Stop the beforeEach component's effects before publishing the switch.
      fixture.destroy();
      mockTenantSwitch.lastSwitch.set({
        userId: 5,
        tenantId: 2,
        locationId: 2,
        providerId: 8,
      });
      mockLocationsApi.getLocations.mockClear();

      const fresh = TestBed.createComponent(FullCalendarComponent);
      fresh.detectChanges();

      // Only the mount-time default load ran; the primed effect did not
      // duplicate it (it restores from the tenant-scoped preferences instead).
      expect(mockLocationsApi.getLocations).toHaveBeenCalledTimes(1);
    });
  });

  describe('provider memory (per user, localStorage)', () => {
    const providerKeyFor = (userId: number) => `bw:lastProviderId:${userId}`;

    it('restores the remembered provider on the default load path', () => {
      localStorage.setItem(providerKeyFor(5), '8');

      component.loadLocations();

      expect(component.selectedProviderId).toBe(8);
      expect(store.filters().selectedProviderId).toBe(8);
    });

    it('reconciles a remembered provider missing from the list to null', () => {
      localStorage.setItem(providerKeyFor(5), '999');

      component.loadLocations();

      expect(component.selectedProviderId).toBeNull();
      expect(store.filters().selectedProviderId).toBeNull();
    });

    it('persists the provider choice per user + tenant on change', () => {
      component.selectedProviderId = 8;

      component.onProviderChange();

      expect(localStorage.getItem(providerKeyFor(5))).toBe('8');
      expect(store.filters().selectedProviderId).toBe(8);
    });

    it('remembers a cleared provider as null (all providers)', () => {
      localStorage.setItem(providerKeyFor(5), '8');
      component.selectedProviderId = null;

      component.onProviderChange();

      expect(localStorage.getItem(providerKeyFor(5))).toBeNull();
      expect(store.filters().selectedProviderId).toBeNull();
    });
  });

  describe('buildEventContent (input de la card de evento)', () => {
    function bookingInput(overrides: Partial<Booking> = {}): Booking {
      return {
        id: 1,
        status_id: 2,
        start_time: '2025-01-01T09:00:00-03:00',
        end_time: '2025-01-01T10:00:00-03:00',
        price: 0,
        client: { id: 1, first_name: 'Matias', last_name: 'Díaz', email: 'm@t.com', active: true },
        service: { id: 5, name: 'Kinesiología general', duration_minutes: 30, price: 0, active: true },
        status: { id: 2, name: 'confirmado', color: '#ECBE51', is_cancellation: false },
        payment_status: null,
        pack_session: null,
        ...overrides,
      } as Booking;
    }

    function infoFor(
      booking: Booking,
      opts: { start?: Date; end?: Date; viewType?: string } = {},
    ): EventContentArg {
      return {
        event: {
          title: `${booking.client?.first_name ?? ''} ${booking.client?.last_name ?? ''}`.trim(),
          startStr: booking.start_time,
          endStr: booking.end_time,
          start: opts.start ?? new Date('2025-01-01T12:00:00Z'),
          end: opts.end ?? new Date('2025-01-01T13:00:00Z'),
          extendedProps: { booking },
        },
        view: { type: opts.viewType ?? 'timeGridWeek' },
      } as unknown as EventContentArg;
    }

    const build = (info: EventContentArg) =>
      (
        component as unknown as {
          buildEventContent(i: EventContentArg): { html: string };
        }
      ).buildEventContent(info).html;

    it('mapea pago pagado y color de estado', () => {
      const html = build(infoFor(bookingInput({ payment_status: 'paid' })));
      expect(html).toContain('ev__pay--paid');
      expect(html).toContain('>$</span>');
      expect(html).toContain('--ev-c:#ECBE51');
    });

    it('mapea pack session a servicio y píldora', () => {
      const html = build(
        infoFor(
          bookingInput({
            pack_session: {
              session_number: 3,
              total_sessions: 6,
              client_pack_id: 1,
              service_pack_id: 1,
              status: 'active',
            },
          }),
        ),
      );
      expect(html).toContain('Pack · sesión 3/6');
      expect(html).toContain('ev__sessions">3/6');
    });

    it('evento corto (< 30 min) no emite la fila de contexto', () => {
      const html = build(
        infoFor(bookingInput(), {
          start: new Date('2025-01-01T12:00:00Z'),
          end: new Date('2025-01-01T12:15:00Z'),
        }),
      );
      expect(html).not.toContain('ev__row2');
    });

    it('el bloque de selección (sin reserva ni bloqueo) no dibuja la hora oscura', () => {
      // `selectMirror` re-renderiza la selección por este mismo hook: sin reserva
      // el generador emitía la card vacía y la hora quedaba en tinta oscura
      // encima de la etiqueta azul del slot (`.fc-highlight::after`).
      const mirror = {
        event: {
          title: '',
          startStr: '2025-01-01T10:00:00-03:00',
          endStr: '2025-01-01T11:00:00-03:00',
          start: new Date('2025-01-01T13:00:00Z'),
          end: new Date('2025-01-01T14:00:00Z'),
          extendedProps: {},
        },
        view: { type: 'timeGridWeek' },
      } as unknown as EventContentArg;

      expect(build(mirror)).toBe('');
    });
  });

  // ── Ficha de la cita («Detalles de la Cita») ──────────────────────────────
  // El rediseño mueve la jerarquía al template, pero el contrato de acciones y
  // el dato de pago tienen que seguir siendo los mismos: estos tests los pinean.
  describe('detalle de la cita (ficha compartida)', () => {
    const start = '2025-11-14T09:30:00';

    function bookingFixture(
      paymentStatus: Booking['payment_status'],
      payment: Payment | null = null,
    ): Booking {
      return {
        id: 452,
        start_time: start,
        end_time: '2025-11-14T10:15:00',
        effective_duration_minutes: 45,
        price: 38000,
        notes: 'Llegar 10 minutos antes con ropa cómoda.',
        internal_notes: 'Segunda sesión de hombro derecho.',
        status_id: 2,
        status: { id: 2, name: 'Confirmado', color: '#ECBE51' } as BookingStatus,
        client: {
          id: 88,
          first_name: 'Camila',
          last_name: 'Rojas Fuentes',
          email: 'camila.rojas@correo.cl',
          phone: '+56 9 8123 4567',
          rut: '17.842.503-6',
          active: true,
        } as Client,
        service: {
          id: 3,
          name: 'Kinesiología deportiva',
          price: 38000,
        } as unknown as Service,
        provider: { id: 7, first_name: 'Nicolás', last_name: 'Herrera Salas' } as Provider,
        location: { id: 1, name: 'Sede Providencia' } as unknown as Location,
        payment_status: paymentStatus,
        payment: payment as Booking['payment'],
        pack_session: {
          session_number: 3,
          total_sessions: 6,
          client_pack_id: 1,
          service_pack_id: 2,
          status: 'scheduled',
        },
      };
    }

    /** Abre la ficha con la reserva dada y devuelve el nodo donde vive el shell. */
    function openSheet(booking: Booking): ParentNode {
      mockBookingsApi.getBookings.mockReturnValue(of({ data: [booking], meta: {} }) as never);
      store.loadEvents({ dateFrom: '2025-11-01', dateTo: '2025-11-30' });
      store.selectBooking(booking);
      component.showEventDialog.set(true);
      fixture.detectChanges();

      const host = fixture.nativeElement as HTMLElement;
      return host.querySelector('.bw-sheet__body') ? host : document;
    }

    function textsOf(scope: ParentNode, selector: string): string[] {
      return Array.from(scope.querySelectorAll(selector)).map((node) =>
        (node.textContent ?? '').replace(/\s+/g, ' ').trim(),
      );
    }

    afterEach(() => {
      component.showEventDialog.set(false);
      fixture.detectChanges();
    });

    it('ordena la ficha por jerarquía: identidad, sesión, pago y notas', () => {
      const payment: Payment = {
        id: 9,
        total_amount: 38000,
        paid_amount: 20000,
        remaining_amount: 18000,
        status: 'partial',
      };
      const scope = openSheet(bookingFixture('partial', payment));

      // Cabecera, fila 1: iniciales, nombre, RUT y badge de estado.
      expect(textsOf(scope, '.bw-sheet__avatar')).toEqual(['CR']);
      expect(textsOf(scope, '.bw-sheet__name')[0]).toContain('Camila Rojas Fuentes');
      expect(textsOf(scope, '.bw-sheet__top .bw-chip--secondary')).toEqual(['17.842.503-6']);
      expect(textsOf(scope, '.bw-sheet__head-status')).toEqual(['Confirmado']);

      // Cabecera, fila 2: el teléfono con su botón de WhatsApp.
      expect(textsOf(scope, '.bw-sheet__contact')).toEqual(['+56 9 8123 4567']);
      expect(scope.querySelector('.bw-sheet__wa-link')?.getAttribute('href')).toBe(
        'https://wa.me/56981234567',
      );

      // Bloque de sesión: el «cuándo» grande, la duración y la sesión del pack.
      expect(textsOf(scope, '.bw-sheet__day')).toEqual([formatSpanishLongDate(start)]);
      expect(textsOf(scope, '.bw-sheet__time')[0]).toContain('09:30');
      expect(textsOf(scope, '.bw-sheet__time')[0]).toContain('10:15');
      expect(textsOf(scope, '.bw-sheet__duration')).toEqual(['45 min']);
      expect(textsOf(scope, '.bw-sheet__session-side .bw-chip')).toEqual(['Sesión 3 de 6']);
      expect(textsOf(scope, '.bw-sheet__service')).toEqual(['Kinesiología deportiva']);
      expect(textsOf(scope, '.bw-sheet__fact').join(' ')).toContain('Nicolás Herrera Salas');
      expect(textsOf(scope, '.bw-sheet__fact').join(' ')).toContain('Sede Providencia');

      // Pago visible sin abrir nada: precio, estado, abonado y saldo.
      expect(textsOf(scope, '.bw-sheet__amount')).toEqual([formatCLP(38000)]);
      expect(textsOf(scope, '.bw-sheet__pay-row .bw-chip')).toEqual(['Pago parcial']);
      expect(textsOf(scope, '.bw-sheet__pay-note')[0]).toContain(formatCLP(20000));
      expect(textsOf(scope, '.bw-sheet__pay-note')[0]).toContain(formatCLP(18000));

      // Las notas se separan por lector.
      expect(textsOf(scope, '.bw-sheet__note--internal')[0]).toContain(
        'Segunda sesión de hombro derecho.',
      );
    });

    it('ofrece Abonar y Ver pago con pago parcial', () => {
      const scope = openSheet(
        bookingFixture('partial', {
          id: 9,
          total_amount: 38000,
          paid_amount: 20000,
          remaining_amount: 18000,
          status: 'partial',
        }),
      );

      expect(textsOf(scope, '.bw-sheet__foot-actions .p-button')).toEqual([
        'Ver ficha',
        'Abonar',
        'Ver pago',
        'Eliminar',
        'Editar',
      ]);
      // Iconos del footer: ficha para Ver ficha, plus para Abonar, dollar para Ver pago, lápiz para Editar.
      for (const icon of ['pi-id-card', 'pi-plus', 'pi-dollar', 'pi-pencil']) {
        expect(scope.querySelectorAll(`.bw-sheet__foot-actions .${icon}`).length).toBe(1);
      }
    });

    it('con la reserva pagada sólo deja Ver pago', () => {
      const scope = openSheet(
        bookingFixture('paid', {
          id: 9,
          total_amount: 38000,
          paid_amount: 38000,
          remaining_amount: 0,
          status: 'paid',
        }),
      );

      expect(textsOf(scope, '.bw-sheet__pay-row .bw-chip')).toEqual(['Pagado']);
      expect(textsOf(scope, '.bw-sheet__foot-actions .p-button')).toEqual([
        'Ver ficha',
        'Ver pago',
        'Eliminar',
        'Editar',
      ]);
    });

    it('sin pagos registrados ofrece sólo Abonar y lo dice', () => {
      // El backend manda `{}` cuando no hay pagos: no debe pintar montos.
      const scope = openSheet(bookingFixture('unpaid', {} as Payment));

      expect(textsOf(scope, '.bw-sheet__pay-row .bw-chip')).toEqual(['Pago pendiente']);
      expect(textsOf(scope, '.bw-sheet__pay-note')).toEqual(['Sin pagos registrados']);
      expect(textsOf(scope, '.bw-sheet__foot-actions .p-button')).toEqual([
        'Ver ficha',
        'Abonar',
        'Eliminar',
        'Editar',
      ]);
    });

    it('Eliminar abre un diálogo propio de confirmación y sólo cancela al confirmar', () => {
      const booking = bookingFixture('partial');
      openSheet(booking);
      const nativeConfirm = vi.spyOn(window, 'confirm');
      mockBookingsApi.cancelBooking.mockReturnValue(
        of({ data: { ...booking, status_id: 7 } }),
      );

      component.deleteBookingFromSheet();
      expect(nativeConfirm).not.toHaveBeenCalled();
      expect(component.cancelConfirmVisible()).toBe(true);

      component.abortDeleteBooking();
      expect(component.cancelConfirmVisible()).toBe(false);
      expect(mockBookingsApi.cancelBooking).not.toHaveBeenCalled();

      component.deleteBookingFromSheet();
      component.confirmDeleteBooking();
      expect(mockBookingsApi.cancelBooking).toHaveBeenCalledWith(booking.id);
      expect(component.cancelConfirmVisible()).toBe(false);
      nativeConfirm.mockRestore();
    });

    it('Ver ficha abre el diálogo de detalle directo en la pestaña ficha y cierra el card', async () => {
      specPerms.clientsView = true;
      const booking = bookingFixture('partial', {
        id: 9,
        total_amount: 38000,
        paid_amount: 20000,
        remaining_amount: 18000,
        status: 'partial',
      });
      const scope = openSheet(booking);
      expect(textsOf(scope, '.bw-sheet__foot-actions .p-button')).toContain('Ver ficha');

      const openSpy = vi.spyOn(component.bookingDetailDialog, 'open').mockImplementation(() => undefined);
      const btn = Array.from(
        scope.querySelectorAll<HTMLButtonElement>('.bw-sheet__foot-actions .p-button'),
      ).find((b) => (b.querySelector('.p-button-label')?.textContent ?? '').includes('Ver ficha'))!;
      btn.click();
      fixture.detectChanges();

      expect(component.showEventDialog()).toBe(false);
      await new Promise((r) => setTimeout(r, 150));
      expect(openSpy).toHaveBeenCalledWith(booking, 'ficha');
    });

    it('vuelve desde la impresión trayendo la reserva por id si no está en el rango', () => {
      // Fake timers: la apertura real del diálogo se agenda con setTimeout, y acá
      // sólo interesa la decisión de traer la reserva (el diálogo tiene sus specs).
      vi.useFakeTimers();
      try {
        mockBookingsApi.getBooking.mockReturnValue(of({ ...bookingFixture('paid'), id: 99 }));

        component.openBookingFromQuery(99, 'ficha');

        // No está en el rango cargado: se pide por id para poder reabrirlo igual.
        expect(mockBookingsApi.getBooking).toHaveBeenCalledWith(99);
        expect(store.selectedBookingId()).toBe(99);
      } finally {
        vi.clearAllTimers();
        vi.useRealTimers();
      }
    });

    it('reabre una sola vez por montaje: dos llamadas no duplican el pedido', () => {
      vi.useFakeTimers();
      try {
        mockBookingsApi.getBooking.mockReturnValue(of({ ...bookingFixture('paid'), id: 77 }));

        component.openBookingFromQuery(77, 'ficha');
        component.openBookingFromQuery(77, 'ficha');

        expect(mockBookingsApi.getBooking).toHaveBeenCalledTimes(1);
      } finally {
        vi.clearAllTimers();
        vi.useRealTimers();
      }
    });

    it('Ver ficha se oculta sin el permiso clients.view (gating BE aprobado)', () => {
      specPerms.clientsView = false;
      const scope = openSheet(bookingFixture('partial', {
        id: 9,
        total_amount: 38000,
        paid_amount: 20000,
        remaining_amount: 18000,
        status: 'partial',
      }));

      expect(textsOf(scope, '.bw-sheet__foot-actions .p-button')).toEqual([
        'Abonar',
        'Ver pago',
        'Eliminar',
        'Editar',
      ]);
    });

    // ── Origen: reserva tomada por el agente conversacional ──────────
    it('marca la hoja cuando created_via es agent', () => {
      mockSubscriptionStore.features.set({ conversational_agent: true });
      const scope = openSheet({ ...bookingFixture('paid'), id: 21, created_via: 'agent' });

      expect(scope.querySelector('.bw-sheet__fact--agent')).toBeTruthy();
    });

    it('no la marca cuando la reserva la cargó el calendario', () => {
      mockSubscriptionStore.features.set({ conversational_agent: true });
      const scope = openSheet({ ...bookingFixture('paid'), id: 22, created_via: 'admin_calendar' });

      expect(scope.querySelector('.bw-sheet__fact--agent')).toBeNull();
    });

    it('no la marca si el plan no incluye la capacidad', () => {
      mockSubscriptionStore.features.set({ conversational_agent: false });
      const scope = openSheet({ ...bookingFixture('paid'), id: 23, created_via: 'agent' });

      expect(scope.querySelector('.bw-sheet__fact--agent')).toBeNull();
    });

    it('muestra el id de conversación cuando el backend lo manda', () => {
      mockSubscriptionStore.features.set({ conversational_agent: true });
      const scope = openSheet({
        ...bookingFixture('paid'),
        id: 24,
        created_via: 'agent',
        conversation_id: 'conv-9f3a2b',
      });

      expect(scope.textContent).toContain('conv-9f3a2b');
    });

    it('sin id de conversación no inventa uno', () => {
      mockSubscriptionStore.features.set({ conversational_agent: true });
      const scope = openSheet({ ...bookingFixture('paid'), id: 25, created_via: 'agent' });

      expect(scope.querySelector('.bw-sheet__fact--agent')?.textContent).not.toContain('Conversación');
    });
  });

  // ── Leyenda del sello de origen en la agenda ──────────────────────────────
  describe('leyenda del sello de origen', () => {
    it('aparece sólo con la capacidad conversacional_agent activa', () => {
      mockSubscriptionStore.features.set({ conversational_agent: true });
      fixture.detectChanges();
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.calendar-agent-legend'),
      ).toBeTruthy();

      mockSubscriptionStore.features.set({ conversational_agent: false });
      fixture.detectChanges();
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.calendar-agent-legend'),
      ).toBeNull();
    });
  });

});
