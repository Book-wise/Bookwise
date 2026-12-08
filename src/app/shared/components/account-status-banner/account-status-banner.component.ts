import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { HttpErrorResponse } from '@angular/common/http';
import { LanguageService } from '@services/language.service';
import { AuthService } from '@services/auth.service';
import { HttpErrorService } from '@services/http-error.service';
import { PaymentsApiService } from '@services/api/payments-api.service';
import { SubscriptionStore } from '@core/stores/subscription.store';

/** Los estados que el aviso sabe contar (ver design/banner-estado-cuenta). */
type AccountState =
  | 'hidden'
  | 'renewed'
  | 'failed'
  | 'pending'
  | 'past_due'
  | 'paused'
  | 'cancelled'
  | 'none';

/** Cuánto se festeja una renovación: un día desde el cobro acreditado. */
const RENEWED_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Marca del período en el que el usuario ya cerró el aviso de renovación. */
const RENEWED_DISMISSED_KEY = 'bookwise.account-banner.renewed-dismissed';

/**
 * Barra de estado de cuenta pegada a la cabecera.
 *
 * Es PROACTIVA: no espera a que una request devuelva 402 — se deriva de la
 * suscripción cacheada, así el cliente se entera del cobro rechazado aunque no
 * toque nada. Cada estado trae su acción de recuperación: inscribir otra tarjeta,
 * reactivar el plan o elegir uno.
 *
 * El diálogo de `subscription_inactive` sigue existiendo para el 402 (cuenta que
 * ya no opera); esta barra lo anticipa.
 */
@Component({
  selector: 'bw-account-status-banner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, ButtonModule],
  templateUrl: './account-status-banner.component.html',
  styleUrl: './account-status-banner.component.scss',
})
export class AccountStatusBannerComponent {
  private readonly store = inject(SubscriptionStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly payments = inject(PaymentsApiService);
  private readonly httpError = inject(HttpErrorService);
  readonly lang = inject(LanguageService);

  /** Sólo quien administra la cuenta puede resolverlo; el resto avisa. */
  readonly canAct = computed(() => this.auth.isAdminGeneral());

  /**
   * Renovación reciente: cobro acreditado en las últimas 24 h con la suscripción
   * activa. Es lo único que se festeja; el resto de los estados son problemas.
   */
  private readonly renewedRecently = computed(() => {
    const subscription = this.store.subscription();
    const payment = this.store.lastPayment();
    if (!subscription || subscription.status !== 'active') return false;
    if (payment?.status !== 'succeeded' || !payment.paid_at) return false;

    const paidAt = new Date(payment.paid_at).getTime();
    if (!Number.isFinite(paidAt)) return false;
    return Date.now() - paidAt < RENEWED_WINDOW_MS;
  });

  /** Identifica el período vigente: si cambia, el aviso vuelve a mostrarse. */
  private readonly periodMarker = computed(() => {
    const subscription = this.store.subscription();
    if (!subscription) return null;
    return subscription.current_period_start ?? 'sub-' + subscription.id;
  });

  readonly state = computed<AccountState>(() => {
    const subscription = this.store.subscription();
    const lastPayment = this.store.lastPayment();

    if (!subscription) return 'none';

    // La renovación se evalúa primero, pero un cobro fallido NUNCA se tapa con
    // una celebración: si el último intento falló, manda el problema.
    if (this.renewedRecently() && lastPayment?.status !== 'failed') return 'renewed';

    switch (subscription.status) {
      case 'active':
        // Un cobro fallido manda aunque la suscripción siga activa: es el aviso
        // que evita que el cliente se entere cuando ya perdió el acceso.
        return lastPayment?.status === 'failed' ? 'failed' : 'hidden';
      case 'past_due':
        return 'past_due';
      case 'pending':
        return lastPayment?.status === 'failed' ? 'failed' : 'pending';
      case 'paused':
        return 'paused';
      case 'cancelled':
      case 'expired':
        return 'cancelled';
      default:
        return 'hidden';
    }
  });

  /** Colapsada por el usuario en esta sesión; se reabre si el estado cambia. */
  private readonly collapsedFor = signal<AccountState | null>(null);

  /**
   * Períodos en los que ya se cerró el aviso de renovación. Persistido: el
   * usuario que ya dijo «ok» en ESTE período no lo vuelve a ver, aunque recargue.
   */
  private readonly renewedDismissedFor = signal<string | null>(this.readRenewedDismissed());

  // La renovación no usa el colapso de sesión: se rige por la marca del período.
  readonly collapsed = computed(
    () => this.state() !== 'renewed' && this.collapsedFor() === this.state(),
  );

  readonly visible = computed(() => {
    const state = this.state();
    if (state === 'hidden') return false;
    if (state === 'renewed') {
      // Ya cerrado para este período: no se repite.
      const dismissed = this.renewedDismissedFor();
      if (dismissed && dismissed === this.periodMarker()) return false;
    }
    return !this.collapsed();
  });

  /** Período de gracia de una semana, expresado como fecha límite si el API la manda. */
  readonly graceUntil = computed(() => this.store.subscription()?.grace_until ?? null);

  readonly graceDate = computed(() => {
    const iso = this.graceUntil();
    if (!iso) return '';
    const locale = this.lang.lang() === 'es' ? 'es-CL' : 'en-US';
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(new Date(iso));
  });

  readonly titleKey = computed(() => 'account.banner.' + this.state() + '.title');
  readonly detailKey = computed(() => {
    // Con fecha de gracia el aviso la nombra; sin ella no se inventa un plazo.
    if (this.state() === 'failed' && this.graceDate()) {
      return 'account.banner.failed.detail_with_grace';
    }
    return 'account.banner.' + this.state() + '.detail';
  });

  /** Parámetros del detalle (sólo el plazo de gracia los necesita). */
  readonly detailParams = computed<Record<string, string> | undefined>(() => {
    if (this.state() === 'failed' && this.graceDate()) return { date: this.graceDate() };
    return undefined;
  });
  readonly ctaKey = computed(() => 'account.banner.' + this.state() + '.cta');

  /** El cobro fallido ofrece inscribir tarjeta; el resto navega a facturación. */
  readonly ctaIsEnroll = computed(() => this.state() === 'failed');
  readonly showCta = computed(
    () => this.canAct() && this.state() !== 'pending' && this.state() !== 'renewed',
  );

  /** En la renovación la salida es «Entendido», no un CTA de problema. */
  readonly collapseKey = computed(() =>
    this.state() === 'renewed' ? 'account.banner.renewed.ok' : 'account.banner.collapse',
  );

  readonly enrolling = signal(false);

  collapse(): void {
    const state = this.state();
    this.collapsedFor.set(state);

    // El «ok» de una renovación se recuerda por período; los problemas no, porque
    // el usuario necesita volver a verlos si siguen sin resolverse.
    if (state === 'renewed') {
      const marker = this.periodMarker();
      if (marker) {
        this.renewedDismissedFor.set(marker);
        try {
          localStorage.setItem(RENEWED_DISMISSED_KEY, marker);
        } catch {
          // Sin storage (modo privado) el aviso simplemente vuelve a aparecer.
        }
      }
    }
  }

  private readRenewedDismissed(): string | null {
    try {
      return localStorage.getItem(RENEWED_DISMISSED_KEY);
    } catch {
      return null;
    }
  }

  primaryAction(): void {
    if (this.ctaIsEnroll()) {
      this.enroll();
      return;
    }
    // Sin plan el camino es elegirlo; el resto se resuelve en facturación.
    if (this.state() === 'none') {
      this.goToPlans();
      return;
    }
    this.router.navigate(['/admin/facturacion']);
  }

  goToBilling(): void {
    this.router.navigate(['/admin/facturacion']);
  }

  /**
   * «Mi plan» (`/admin/planes`) sólo pinta el esqueleto cuando no hay
   * suscripción: el catálogo real, con precios y opciones, vive en
   * `/admin/planes/administrar`. Los dos botones del banner sin plan van ahí.
   */
  goToPlans(): void {
    this.router.navigate(['/admin/planes/administrar']);
  }

  /** POST /payment-methods/enroll → formulario de Webpay (mismo flujo que la tarjeta). */
  private enroll(): void {
    if (this.enrolling()) return;
    this.enrolling.set(true);

    this.payments.startEnrollment().subscribe({
      next: ({ data }) => {
        this.enrolling.set(false);
        window.location.href = data.redirect_url;
      },
      error: (err: HttpErrorResponse) => {
        this.enrolling.set(false);
        this.httpError.handle(err, this.lang.t('account.banner.failed.title'));
      },
    });
  }
}
