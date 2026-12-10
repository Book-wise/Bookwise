import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { CanActivateFn } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { homeRedirectGuard } from './home-redirect.guard';
import { AuthService } from '@services/auth.service';
import type { UserRole } from '@models';

/**
 * Contrato del punto de entrada `/`: con sesión abierta el landing NO se
 * muestra, cada rol aterriza en su agenda; sin sesión el landing sigue siendo
 * público.
 */
function runGuard(auth: { authenticated: boolean; role: UserRole | null }) {
  const parseUrl = vi.fn((url: string) => ({ toString: () => url }));
  TestBed.configureTestingModule({
    providers: [
      {
        provide: AuthService,
        useValue: {
          isAuthenticated: () => auth.authenticated,
          userRole: () => auth.role,
        },
      },
      { provide: Router, useValue: { parseUrl } },
    ],
  });

  const result = TestBed.runInInjectionContext(() =>
    (homeRedirectGuard as CanActivateFn)({} as never, {} as never),
  );
  const target = result && typeof result === 'object' ? String(result) : null;
  return { result, target };
}

describe('homeRedirectGuard', () => {
  it('deja ver el landing cuando no hay sesión', () => {
    const { result } = runGuard({ authenticated: false, role: null });

    expect(result).toBe(true);
  });

  it('manda al admin a la agenda (/admin/calendar)', () => {
    const { target } = runGuard({ authenticated: true, role: 'admin' });

    expect(target).toBe('/admin/calendar');
  });

  it('manda al provider a su agenda (/provider)', () => {
    const { target } = runGuard({ authenticated: true, role: 'provider' });

    expect(target).toBe('/provider');
  });
});
