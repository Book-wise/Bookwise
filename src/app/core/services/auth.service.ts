import { Injectable, inject, signal, computed } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, of, tap, map } from 'rxjs';
import { AccountSummary, AuthMeData, AuthSwitchResponse, User, UserRole } from '@models';
import { AuthApiService } from './api/auth-api.service';
import { CalendarPrefsService } from './calendar-prefs.service';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly TOKEN_KEY = 'auth_token';
  private readonly USER_KEY  = 'auth_user';

  private readonly authApi = inject(AuthApiService);
  private readonly calendarPrefs = inject(CalendarPrefsService);

  private _token = signal<string | null>(this.getStoredToken());
  private _user  = signal<User | null>(this.getStoredUser());
  private _me    = signal<AuthMeData | null>(null);
  private _meLoaded = signal(false);
  private _abilities = signal<string[]>([]);
  private _permissions = signal<string[]>([]);

  readonly token           = computed(() => this._token());
  readonly user            = computed(() => this._user());
  readonly me              = computed(() => this._me());
  readonly meLoaded        = computed(() => this._meLoaded());
  readonly abilities       = computed(() => this._abilities());
  /** Permission keys efectivos del tenant activo (matriz editable), fail-closed. */
  readonly permissions     = computed(() => this._permissions());
  readonly isAuthenticated = computed(() => !!this._token());
  readonly userRole        = computed(() => this._user()?.role ?? null);
  readonly isAdmin         = computed(() => this._user()?.role === 'admin');
  readonly isProvider      = computed(() => this._user()?.role === 'provider');
  /** Roles de NEGOCIO (multi-tenant) — expuestos por el backend en /auth/me. */
  readonly isAdminGeneral  = computed(() => this._me()?.is_admin_general ?? false);
  readonly isAdminLocal    = computed(() => this._me()?.is_admin_local ?? false);
  readonly isAdminLocation = computed(() => this._me()?.is_admin_location ?? false);
  /** True cuando el usuario debe completar onboarding: sin negocio o negocio pendiente
   *  (name vacío). El backend crea el tenant en el registro, así que NO se usa
   *  `onboarding_complete` (siempre true cuando hay tenant_id). */
  readonly needsOnboarding = computed(() => {
    const me = this._me();
    return !me || !me.business || !(me.business.name?.trim());
  });

  constructor(private router: Router) {}

  getToken(): string | null {
    return this._token();
  }

  /**
   * Token persisted by the last login. `localStorage` when the user marked
   * «Mantener sesión» (the cross-tab source of truth), `sessionStorage` when
   * they did not — that keeps the session for the tab only. The interceptor
   * compares it against the token a failed request actually used to tell a
   * rotated (stale) token apart from a genuinely expired session.
   */
  getStoredToken(): string | null {
    return this.readPersisted(this.TOKEN_KEY);
  }

  /** Re-syncs the in-memory token from `localStorage` after another tab rotated
   *  it. Does NOT write to `localStorage` — the persisted value wins. */
  syncTokenFromStorage(): void {
    this._token.set(this.getStoredToken());
  }

  private getStoredUser(): User | null {
    const stored = this.readPersisted(this.USER_KEY);
    return stored ? JSON.parse(stored) : null;
  }

  /** `sessionStorage` first: a non-remembered login wins over a stale local one. */
  private readPersisted(key: string): string | null {
    if (typeof window === 'undefined') return null;
    return sessionStorage.getItem(key) ?? localStorage.getItem(key);
  }

  /**
   * Writes the value to the storage the session belongs to and clears the other
   * one, so a login never leaves a second copy behind (logout, then a
   * non-remembered login, would otherwise keep resurrecting the old token).
   */
  private writePersisted(key: string, value: string | null, remember: boolean): void {
    if (typeof window === 'undefined') return;
    const target = remember ? localStorage : sessionStorage;
    const other = remember ? sessionStorage : localStorage;
    other.removeItem(key);
    if (value === null) {
      target.removeItem(key);
      return;
    }
    target.setItem(key, value);
  }

  /** A token living in `sessionStorage` means the user did not mark «Mantener sesión». */
  private get rememberSession(): boolean {
    if (typeof window === 'undefined') return true;
    return sessionStorage.getItem(this.TOKEN_KEY) === null;
  }

  setToken(token: string, remember: boolean = this.rememberSession): void {
    this._token.set(token);
    this.writePersisted(this.TOKEN_KEY, token, remember);
  }

  setUser(user: User, remember: boolean = this.rememberSession): void {
    this._user.set(user);
    this.writePersisted(this.USER_KEY, JSON.stringify(user), remember);
  }

  /**
   * @param remember `false` keeps the session in `sessionStorage` (this tab only),
   * which is what the unchecked «Mantener sesión» means on the login screen.
   */
  login(
    token: string,
    user: User,
    abilities?: string[],
    permissions?: string[],
    remember = true,
  ): void {
    this.setToken(token, remember);
    this.setUser(user, remember);
    this._abilities.set(abilities ?? []);
    this._permissions.set(permissions ?? []);
    this.navigateByRole(user.role);
  }

  /**
   * GET /auth/me con caché. La primera llamada (p. ej. desde `onboardingGuard`)
   * cachea el resultado para que deep-links a /admin no re-peticionen. `force`
   * vuelve a consultar el backend (útil tras crear el negocio).
   */
  loadMe(force = false): Observable<AuthMeData> {
    if (!force && this._meLoaded()) {
      return of(this._me() as AuthMeData);
    }
    return this.authApi.getMe().pipe(
      tap((res) => {
        this._me.set(res.user);
        this._abilities.set(res.abilities ?? []);
        this._permissions.set(res.permissions ?? []);
        this._meLoaded.set(true);
      }),
      map((res) => res.user),
    );
  }

  /** Actualiza el caché de /auth/me (p. ej. tras switch-tenant o datos locales). */
  setMe(me: AuthMeData): void {
    this._me.set(me);
    this._meLoaded.set(true);
  }

  /**
   * Reemplaza una cuenta dentro del caché de /auth/me con el summary devuelto
   * por el backend (p. ej. el `data` del `PATCH /v1/accounts/{id}`), sin refetch.
   * Si la cuenta no está cacheada, no hace nada.
   */
  updateAccount(account: AccountSummary): void {
    const me = this._me();
    const accounts = me?.accounts;
    if (!me || !accounts?.length) return;
    const index = accounts.findIndex((a) => a.id === account.id);
    if (index < 0) return;
    const next = accounts.slice();
    next[index] = account;
    this._me.set({ ...me, accounts: next });
  }

  /** Cambia el negocio activo (admin_general) y adopta la sesión rotada.
   *  El backend revoca el token viejo y devuelve uno nuevo, así que hay que
   *  reemplazar el token persistido; actualiza `user()` vía `setUser` — nunca
   *  `login()`, que navegaría. */
  switchTenant(tenantId: number): Observable<AuthSwitchResponse> {
    return this.authApi.switchTenant(tenantId).pipe(
      tap((res) => {
        this.setToken(res.token);
        this._me.set(res.user);
        this._meLoaded.set(true);
        this.setUser(this.toUser(res.user));
        this._abilities.set(res.abilities ?? []);
        this._permissions.set(res.permissions ?? []);
      }),
    );
  }

  /** True when the backend granted the given ability on the active session. */
  hasAbility(ability: string): boolean {
    return this._abilities().includes(ability);
  }

  /** True when the user holds the given permission key on the active tenant. */
  hasPermission(permission: string): boolean {
    return this._permissions().includes(permission);
  }

  /** True when the user holds ALL the given permission keys. */
  hasAllPermissions(...permissions: string[]): boolean {
    const set = new Set(this._permissions());
    return permissions.every((p) => set.has(p));
  }

  /** True when the user holds AT LEAST ONE of the given permission keys. */
  hasAnyPermission(...permissions: string[]): boolean {
    const set = new Set(this._permissions());
    return permissions.some((p) => set.has(p));
  }

  /** Mapea el payload de /auth/me a la forma persistida `User`. */
  private toUser(me: AuthMeData): User {
    return {
      id: me.id,
      email: me.email,
      name: me.name,
      phone: me.phone ?? undefined,
      avatar_url: me.avatar_url ?? null,
      role: me.role,
      provider_id: me.provider_id ?? null,
      tenant_id: me.tenant_id,
      email_verified_at: me.email_verified_at,
      onboarding_complete: me.onboarding_complete,
      business: me.business,
    };
  }

  private navigateByRole(role: UserRole): void {
    if (role === 'admin') {
      // La agenda es la home del admin: es la primera pantalla tras el login.
      this.router.navigate(['/admin', 'calendar']);
    } else if (role === 'provider') {
      this.router.navigate(['/provider']);
    } else {
      this.router.navigate(['/']);
    }
  }

  logout(): void {
    const userId = this._user()?.id ?? null;
    this._token.set(null);
    this._user.set(null);
    this._me.set(null);
    this._meLoaded.set(false);
    this._abilities.set([]);
    this._permissions.set([]);
    if (typeof window !== 'undefined') {
      // Both storages: a non-remembered session lives in `sessionStorage`.
      this.writePersisted(this.TOKEN_KEY, null, true);
      this.writePersisted(this.USER_KEY, null, true);
    }
    // Limpia TODAS las preferencias tenant-scoped del usuario (sucursal +
    // profesional, incl. la clave legacy user-only) para que no queden restos
    // del usuario anterior en el mismo navegador.
    this.calendarPrefs.clearForUser(userId);
    this.router.navigate(['/login']);
  }
}
