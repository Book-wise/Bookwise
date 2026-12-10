import { Routes } from '@angular/router';
import { roleGuard } from './core/guards/role.guard';
import { onboardingGuard } from './core/guards/onboarding.guard';
import { abilityGuard } from './core/guards/ability.guard';
import { homeRedirectGuard } from './core/guards/home-redirect.guard';
import { ABILITIES } from '@shared/config/abilities.config';

export const routes: Routes = [
  {
    path: '',
    canActivate: [homeRedirectGuard],
    loadComponent: () => import('./features/landing/landing.component').then(m => m.LandingComponent)
  },
  {
    path: 'login',
    loadComponent: () => import('./features/auth/login/login.component').then(m => m.LoginComponent)
  },
  {
    path: 'register',
    loadComponent: () => import('./features/auth/register/register.component').then(m => m.RegisterComponent)
  },
  {
    path: 'verify-email',
    loadComponent: () => import('./features/auth/verify-email/verify-email.component').then(m => m.VerifyEmailComponent)
  },
  {
    path: 'forgot-password',
    loadComponent: () => import('./features/auth/forgot-password/forgot-password.component').then(m => m.ForgotPasswordComponent)
  },
  {
    path: 'reset-password',
    loadComponent: () => import('./features/auth/reset-password/reset-password.component').then(m => m.ResetPasswordComponent)
  },
  {
    // Retorno de inscripción de medio de pago (P1 Transbank Oneclick Mall):
    // el BE redirige acá tras confirmar; pública y terminal (S5/S12 de
    // odd/tasks/transbank-integration.md). El BE debe apuntar
    // TRANSBANK frontendResultUrl a /payment/enrollment.
    path: 'payment/enrollment',
    loadComponent: () => import('./features/billing-public/enrollment-result.component').then(m => m.EnrollmentResultComponent)
  },
  {
    path: 'onboarding',
    canActivate: [roleGuard(['admin'])],
    loadComponent: () => import('./features/admin/onboarding/onboarding.component').then(m => m.OnboardingComponent)
  },
  {
    // Vista de impresión de la ficha: FUERA del layout admin a propósito. El
    // chrome (sidebar + cabecera) se imprimía junto al documento y ensuciaba el
    // PDF; acá la página es sólo el A4. Conserva los mismos guards de acceso.
    path: 'admin/clients/:clientId/ficha-print',
    canActivate: [roleGuard(['admin']), onboardingGuard, abilityGuard(ABILITIES.clientsView)],
    loadComponent: () => import('./features/admin/clients/record-print/record-print.component').then(m => m.RecordPrintComponent)
  },
  {
    path: 'admin',
    canActivate: [roleGuard(['admin']), onboardingGuard],
    loadComponent: () => import('./layouts/admin-layout/admin-layout.component').then(m => m.AdminLayoutComponent),
    children: [
      {
        path: '',
        loadComponent: () => import('./features/admin/dashboard/admin-dashboard.component').then(m => m.AdminDashboardComponent)
      },
      {
        path: 'locations',
        canActivate: [abilityGuard(ABILITIES.locationsView)],
        loadComponent: () => import('./features/admin/locations/locations-list.component').then(m => m.LocationsListComponent)
      },
      {
        path: 'providers',
        canActivate: [abilityGuard(ABILITIES.providersView)],
        loadComponent: () => import('./features/admin/providers/providers-list.component').then(m => m.ProvidersListComponent)
      },
      {
        path: 'calendar',
        canActivate: [abilityGuard(ABILITIES.bookingsView)],
        loadComponent: () => import('./features/admin/calendar/full-calendar.component').then(m => m.FullCalendarComponent)
      },
      {
        path: 'clients',
        canActivate: [abilityGuard(ABILITIES.clientsView)],
        loadComponent: () => import('./features/admin/clients/clients-list.component').then(m => m.ClientsListComponent)
      },
      {
        path: 'packs',
        loadComponent: () => import('./features/admin/packs/packs-list.component').then(m => m.PacksListComponent)
      },
      {
        path: 'facturacion',
        loadComponent: () => import('./features/admin/account-settings/account-settings-shell.component').then(m => m.AccountSettingsShellComponent),
        children: [
          {
            path: '',
            loadComponent: () => import('./features/admin/billing/billing.component').then(m => m.BillingComponent)
          },
          {
            path: 'historial',
            loadComponent: () => import('./features/admin/billing/billing-history.component').then(m => m.BillingHistoryComponent)
          },
          {
            path: 'datos',
            loadComponent: () => import('./features/admin/billing/billing-data.component').then(m => m.BillingDataComponent)
          },
        ]
      },
      {
        path: 'planes',
        loadComponent: () => import('./features/admin/account-settings/account-settings-shell.component').then(m => m.AccountSettingsShellComponent),
        children: [
          {
            path: '',
            loadComponent: () => import('./features/admin/plans/my-plan.component').then(m => m.MyPlanComponent)
          },
          {
            path: 'administrar',
            loadComponent: () => import('./features/admin/plans/plans.component').then(m => m.PlansComponent)
          },
        ]
      },
      {
        path: 'profile',
        loadComponent: () => import('./features/admin/profile/profile.component').then(m => m.ProfileComponent)
      },
      {
        path: 'configuraciones',
        canActivate: [abilityGuard(ABILITIES.settingsView)],
        loadComponent: () => import('@shared/components/configuraciones/configuraciones.component').then(m => m.ConfiguracionesComponent)
      },
      {
        path: 'negocios',
        loadComponent: () => import('./features/admin/business/businesses-list.component').then(m => m.BusinessesListComponent)
      },
      {
        path: 'negocios/nuevo',
        loadComponent: () => import('./features/admin/business/business-create.component').then(m => m.BusinessCreateComponent)
      },
      {
        path: 'negocios/:id',
        loadComponent: () => import('./features/admin/business/business-edit.component').then(m => m.BusinessEditComponent)
      },
      {
        path: 'roles',
        canActivate: [abilityGuard(ABILITIES.rolesView)],
        loadComponent: () => import('./features/admin/roles/roles.component').then(m => m.RolesComponent)
      }
    ]
  },
  {
    path: 'provider',
    canActivate: [roleGuard(['provider'])],
    loadComponent: () => import('./layouts/provider-layout/provider-layout.component').then(m => m.ProviderLayoutComponent),
    children: [
      {
        path: '',
        loadComponent: () => import('./features/provider/calendar/provider-calendar.component').then(m => m.ProviderCalendarComponent)
      },
      {
        path: 'availability',
        loadComponent: () => import('./features/provider/availability/provider-availability.component').then(m => m.ProviderAvailabilityComponent)
      },
      {
        path: 'profile',
        loadComponent: () => import('./features/provider/profile/provider-profile.component').then(m => m.ProviderProfileComponent)
      },
      {
        path: 'configuraciones',
        loadComponent: () => import('@shared/components/configuraciones/configuraciones.component').then(m => m.ConfiguracionesComponent)
      }
    ]
  },
  {
    path: 'terms',
    loadComponent: () => import('./features/legal/terms/terms.component').then(m => m.TermsComponent)
  },
  {
    path: '**',
    redirectTo: 'login'
  }
];