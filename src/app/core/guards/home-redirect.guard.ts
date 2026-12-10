import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { AuthService } from '@services/auth.service';

/**
 * Punto de entrada del sitio (`/`).
 *
 * La agenda es la página de inicio del producto: con sesión abierta nadie
 * aterriza en el landing, cada rol va a su agenda —
 *   admin    → /admin/calendar
 *   provider → /provider (calendario del profesional)
 * Sin sesión devuelve `true` y el landing sigue siendo público.
 *
 * Nota: no reimplementa permisos. Si el admin no tiene `bookings.view`, el
 * `abilityGuard` de `/admin/calendar` lo devuelve a su dashboard sin bucle,
 * porque acá nunca se apunta a `/admin`.
 */
export const homeRedirectGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return true;
  }

  switch (auth.userRole()) {
    case 'admin':
      return router.parseUrl('/admin/calendar');
    case 'provider':
      return router.parseUrl('/provider');
    default:
      return true;
  }
};
