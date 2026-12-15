import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { RadioButtonModule } from 'primeng/radiobutton';
import { CardModule } from 'primeng/card';
import { InputNumberModule } from 'primeng/inputnumber';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { LanguageService } from '@services/language.service';
import { HttpErrorService } from '@services/http-error.service';
import { SubscriptionApiService } from '@services/api/subscription-api.service';
import { SubscriptionStore } from '@core/stores/subscription.store';
import type { BillingDayMode } from '@models';

/** Día de respaldo cuando el API todavía no expone `billing_day`. */
const DEFAULT_MODE: BillingDayMode = 'activation';

/**
 * «Día de cobro» en facturación (design/dia-de-cobro/01-tarjeta-opciones).
 *
 * El cliente elige entre último día del mes (recomendado), un día concreto o el
 * día del alta. Debajo se muestran SIEMPRE las dos fechas que evitan la
 * contradicción: el próximo cobro ya comprometido y desde cuándo rige el modo
 * nuevo. Ninguna de las dos se calcula acá: vienen del API.
 */
@Component({
  selector: 'bw-billing-day-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, CardModule, ButtonModule, RadioButtonModule, InputNumberModule],
  templateUrl: './billing-day-card.component.html',
  styleUrl: './billing-day-card.component.scss',
})
export class BillingDayCardComponent {
  private readonly api = inject(SubscriptionApiService);
  private readonly store = inject(SubscriptionStore);
  private readonly httpError = inject(HttpErrorService);
  readonly lang = inject(LanguageService);
  private readonly messages = inject(MessageService);

  /** Lo configurado hoy en el servidor (null hasta que el API lo exponga). */
  private readonly current = computed(() => this.store.subscription()?.billing_day ?? null);

  readonly modes: { value: BillingDayMode; labelKey: string; descKey: string }[] = [
    { value: 'last_of_month', labelKey: 'billingDay.last.label', descKey: 'billingDay.last.desc' },
    { value: 'fixed', labelKey: 'billingDay.fixed.label', descKey: 'billingDay.fixed.desc' },
    { value: 'activation', labelKey: 'billingDay.activation.label', descKey: 'billingDay.activation.desc' },
  ];

  /** Selección en curso (borrador); arranca en lo que dice el servidor. */
  readonly mode = signal<BillingDayMode>(this.current()?.mode ?? DEFAULT_MODE);
  readonly day = signal<number | null>(this.current()?.day ?? 15);
  readonly saving = signal(false);

  /** Fechas que manda el API: próxima ya comprometida y desde cuándo rige el cambio. */
  readonly nextBillingAt = computed(() => this.fmt(this.store.subscription()?.next_billing_at));
  readonly effectiveFrom = computed(() => this.fmt(this.current()?.effective_from));
  readonly resolvedDay = computed(() => this.current()?.resolved ?? null);
  readonly configured = computed(() => this.current() !== null);

  readonly dirty = computed(() => {
    const current = this.current();
    if (!current) return true;
    if (current.mode !== this.mode()) return true;
    return current.mode === 'fixed' && current.day !== this.day();
  });

  readonly canSave = computed(
    () => this.dirty() && !this.saving() && (this.mode() !== 'fixed' || (this.day() ?? 0) >= 1),
  );

  /** Carga el borrador con lo que dice el servidor (idempotente). */
  syncFromServer(): void {
    const current = this.current();
    this.mode.set(current?.mode ?? DEFAULT_MODE);
    this.day.set(current?.day ?? 15);
  }

  selectMode(mode: BillingDayMode): void {
    this.mode.set(mode);
  }

  save(): void {
    if (!this.canSave()) return;
    this.saving.set(true);

    const mode = this.mode();
    // El contrato del API: `day` viaja SOLO con mode=fixed (prohibido en el
    // resto: `prohibited_unless:mode,fixed`). Mandarlo en null da 422.
    const body = mode === 'fixed' ? { mode, day: this.day() } : { mode };
    this.api.updateBillingDay(body).subscribe({
      next: () => {
        this.saving.set(false);
        // El API recalcula fechas: la caché de la cuenta ya no es la verdad.
        this.store.invalidateSubscription();
        this.syncFromServer();
        this.messages.add({
          severity: 'success',
          summary: this.lang.t('billingDay.saved_title'),
          detail: this.lang.t('billingDay.saved_detail'),
          key: 'global',
          life: 4000,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        // 409 = período en reintentos; 422 = modo/día inválidos. El servicio de
        // errores traduce ambos códigos al copy del catálogo.
        this.httpError.handle(err, this.lang.t('billingDay.title'));
      },
    });
  }

  cancel(): void {
    this.syncFromServer();
  }

  /** Fecha corta con año; `—` cuando el API no la manda. */
  private fmt(iso: string | null | undefined): string {
    if (!iso) return '—';
    const locale = this.lang.lang() === 'es' ? 'es-CL' : 'en-US';
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(new Date(iso));
  }
}
