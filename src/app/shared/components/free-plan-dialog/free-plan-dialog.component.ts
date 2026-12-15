import { Component, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SubscriptionStore } from '@core/stores/subscription.store';
import { LanguageService } from '@services/language.service';
import type { Subscription } from '@models';

/** Flag de sesión: se muestra una vez al entrar/iniciar sesión. No se persiste
 *  en localStorage a propósito — «Ahora no» lo pospone hasta la próxima sesión. */
const SEEN_KEY = 'bw_free_plan_dialog_seen';

/**
 * Diálogo informativo del plan Gratis (diseño `design/dialogo-plan-gratis`).
 *
 * Aparece al entrar con la cuenta en plan `gratis` o degradada (prueba vencida),
 * una sola vez por sesión. No bloquea: «Ahora no», la ✕ y Esc sólo lo posponen.
 * «Mejorar plan» lleva a la pantalla de Plan.
 */
@Component({
  selector: 'bw-free-plan-dialog',
  standalone: true,
  imports: [CommonModule, DialogModule, ButtonModule],
  templateUrl: './free-plan-dialog.component.html',
  styleUrls: ['./free-plan-dialog.component.scss'],
})
export class FreePlanDialogComponent {
  private readonly subscriptionStore = inject(SubscriptionStore);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);

  readonly visible = signal(false);
  readonly titleId = 'bw-free-plan-dialog-title';

  constructor() {
    effect(() => {
      const sub = this.subscriptionStore.subscription();
      if (!sub || !this.isFreePlan(sub)) return;
      if (this.seenThisSession()) return;
      this.markSeen();
      this.visible.set(true);
    });
  }

  private isFreePlan(sub: Subscription): boolean {
    return sub.plan?.slug === 'gratis' || sub.status === 'degraded';
  }

  private seenThisSession(): boolean {
    try {
      return sessionStorage.getItem(SEEN_KEY) === '1';
    } catch {
      return false;
    }
  }

  private markSeen(): void {
    try {
      sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* sessionStorage no disponible: se mostrará de nuevo en la próxima carga */
    }
  }

  /** «Ahora no», ✕ o Esc: cierra y pospone hasta la próxima sesión. */
  later(): void {
    this.visible.set(false);
  }

  /** «Mejorar plan»: pantalla de Plan. */
  upgrade(): void {
    this.visible.set(false);
    this.router.navigate(['/admin/planes']);
  }
}
