import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { LanguageService } from '@services/language.service';
import { SubscriptionStatusService } from '@services/subscription-status.service';

/**
 * Aviso persistente de `403 tenant_paused`: el negocio activo está pausado por el
 * plan actual (se conservan los datos, pero no se puede escribir en él).
 *
 * Lo dispara el interceptor al recibir el 403; el texto es el `detail` del API
 * (copy accionable) y el CTA lleva a la pantalla de Plan para volver a un plan
 * que incluya el negocio. Descartable; no bloquea la lectura.
 */
@Component({
  selector: 'bw-tenant-paused-banner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, ButtonModule],
  templateUrl: './tenant-paused-banner.component.html',
  styleUrl: './tenant-paused-banner.component.scss',
})
export class TenantPausedBannerComponent {
  private readonly status = inject(SubscriptionStatusService);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);

  readonly detail = this.status.tenantPaused;

  goToPlans(): void {
    this.status.clearTenantPaused();
    this.router.navigate(['/admin/planes']);
  }

  dismiss(): void {
    this.status.clearTenantPaused();
  }
}
