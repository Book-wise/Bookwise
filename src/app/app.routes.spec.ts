import { TestBed } from '@angular/core/testing';
import { CanActivateFn, Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { routes } from './app.routes';
import { AuthService } from './core/services/auth.service';
import { ABILITIES } from '@shared/config/abilities.config';
import { homeRedirectGuard } from './core/guards/home-redirect.guard';

/**
 * Contrato de la frontera de navegación (S1/S2 de `odd/tasks/fase-b-rbac-cierre.md`):
 * cada ruta admin gateada por capacidad DEBE declarar `abilityGuard` con el
 * permission key de `ABILITIES`, y el guard DEBE sacar al usuario sin el key.
 */
function adminChildren() {
  const admin = routes.find((r) => r.path === 'admin');
  return admin?.children ?? [];
}

function guardFor(path: string): CanActivateFn | undefined {
  const child = adminChildren().find((r) => r.path === path);
  const guards = child?.canActivate ?? [];
  return guards[0] as CanActivateFn | undefined;
}

const GATED: Array<[path: string, key: string]> = [
  ['locations', ABILITIES.locationsView],
  ['providers', ABILITIES.providersView],
  ['calendar', ABILITIES.bookingsView],
  ['clients', ABILITIES.clientsView],
  ['roles', ABILITIES.rolesView],
  ['configuraciones', ABILITIES.settingsView],
];

function runGuard(
  guard: CanActivateFn,
  auth: { isAuthenticated: boolean; permissions: string[]; role: 'admin' | 'provider' | 'client' },
): { allowed: unknown; navigatedTo: unknown[] | undefined } {
  const navigate = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      {
        provide: AuthService,
        useValue: {
          isAuthenticated: () => auth.isAuthenticated,
          hasPermission: (key: string) => auth.permissions.includes(key),
          userRole: () => auth.role,
        },
      },
      { provide: Router, useValue: { navigate } },
    ],
  });

  const allowed = TestBed.runInInjectionContext(() => guard({} as never, {} as never));
  return { allowed, navigatedTo: navigate.mock.calls[0]?.[0] };
}

describe('admin routes — ability guards', () => {
  it.each(GATED)('%s declara un guard de capacidad', (path) => {
    expect(guardFor(path), `la ruta "${path}" no declara canActivate`).toBeTypeOf('function');
  });

  it.each(GATED)('%s permite entrar con su permission key', (path, key) => {
    const guard = guardFor(path);
    expect(guard).toBeTypeOf('function');

    const { allowed } = runGuard(guard as CanActivateFn, {
      isAuthenticated: true,
      permissions: [key],
      role: 'admin',
    });

    expect(allowed).toBe(true);
  });

  it.each(GATED)('%s expulsa al dashboard sin su permission key', (path) => {
    const guard = guardFor(path);
    expect(guard).toBeTypeOf('function');

    const { allowed, navigatedTo } = runGuard(guard as CanActivateFn, {
      isAuthenticated: true,
      permissions: [],
      role: 'admin',
    });

    expect(allowed).toBe(false);
    expect(navigatedTo).toEqual(['/admin']);
  });

  it.each(GATED)('%s manda a login sin sesión', (path) => {
    const guard = guardFor(path);
    expect(guard).toBeTypeOf('function');

    const { allowed, navigatedTo } = runGuard(guard as CanActivateFn, {
      isAuthenticated: false,
      permissions: [],
      role: 'admin',
    });

    expect(allowed).toBe(false);
    expect(navigatedTo).toEqual(['/login']);
  });
});

/**
 * Contrato del rediseño de cuenta (S1/S10 de
 * `odd/tasks/billing-datos-facturacion.md`): el hub de facturación y el de
 * planes comparten un layout padre con la navegación agrupada, y las URLs no
 * cambian (los hijos cuelgan de los mismos paths).
 */
describe('account area routes — grouped shell', () => {
  function parentOf(path: string) {
    return adminChildren().find((r) => r.path === path);
  }

  function childPaths(path: string) {
    return (parentOf(path)?.children ?? []).map((c) => c.path);
  }

  it.each(['facturacion', 'planes'])('%s declara un layout padre con hijos', (path) => {
    const parent = parentOf(path);

    expect(parent?.loadComponent, `la ruta "${path}" no declara loadComponent`).toBeTypeOf('function');
    expect(childPaths(path).length).toBeGreaterThan(0);
  });

  it('expone Datos de facturación bajo /admin/facturacion', () => {
    expect(childPaths('facturacion')).toEqual(['', 'historial', 'datos']);
  });

  it('expone Mi plan y Administrar mi plan bajo /admin/planes', () => {
    expect(childPaths('planes')).toEqual(['', 'administrar']);
  });

  // Retorno de inscripción de medio de pago (P1 Transbank): pública y terminal,
  // fuera del layout admin (el BE redirige acá con ?status=&reason=, S5 de
  // odd/tasks/transbank-integration.md).
  it('expone /payment/enrollment como ruta pública (sin guard ni layout admin)', () => {
    const route = routes.find((r) => r.path === 'payment/enrollment');

    expect(route).toBeDefined();
    expect(route?.loadComponent).toBeTypeOf('function');
    expect(route?.canActivate).toBeUndefined();
    expect(route?.children).toBeUndefined();
  });
});

/**
 * Punto de entrada `/`: el landing sigue siendo público para quien no tiene
 * sesión, pero con sesión abierta el guard manda a la agenda del rol.
 */
describe('root route — entrada al producto', () => {
  function rootRoute() {
    return routes.find((r) => r.path === '');
  }

  it('sigue cargando el landing en `/`', () => {
    expect(rootRoute()?.loadComponent).toBeTypeOf('function');
  });

  it('declara homeRedirectGuard para resolver la agenda del rol con sesión', () => {
    expect(rootRoute()?.canActivate?.[0]).toBe(homeRedirectGuard);
  });
});
