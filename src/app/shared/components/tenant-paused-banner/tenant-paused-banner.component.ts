import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { LanguageService } from '@services/language.service';
import { SubscriptionStatusService } from '@services/subscription-status.service';
import { AuthService } from '@services/auth.service';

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
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);

  /** `403 tenant_paused` recibido en vuelo. */
  readonly detail = this.status.tenantPaused;

  /**
   * Estado proactivo: el negocio activo está pausado según `auth/me`
   * (`is_paused`, PR #195). Muestra el banner sin esperar el primer 403.
   */
  readonly proactivelyPaused = computed(() => this.auth.me()?.business?.is_paused === true);

  readonly visible = computed(() => this.detail() !== null || this.proactivelyPaused());

  /** Texto del aviso: el `detail` del API si llegó por 403; copy propio si es proactivo. */
  readonly message = computed(() => this.detail() ?? this.lang.t('tenantPaused.proactive_detail'));

  goToPlans(): void {
    this.status.clearTenantPaused();
    this.router.navigate(['/admin/planes']);
  }

  dismiss(): void {
    this.status.clearTenantPaused();
  }
}
