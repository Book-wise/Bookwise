import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { BwDialogComponent } from '@shared/components/bw-dialog';
import { LanguageService } from '@services/language.service';
import type {
  PlanDeactivationCandidateProfessional,
  PlanDeactivationCandidateTenant,
  PlanDeactivationCandidateUser,
} from '@models';

/**
 * Cierre del cambio de plan con desactivación: dice qué se desactivó y, sobre
 * todo, que **nada se borró**. La desactivación es soft (membership inactiva,
 * provider inactivo), así que al volver a un plan mayor todo aparece igual.
 *
 * Los nombres salen de la selección que el usuario acaba de hacer —no del payload
 * de respuesta—, así que no depende de la forma exacta de `deactivated`.
 */
@Component({
  selector: 'bw-plan-change-confirmation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, BwDialogComponent, ButtonModule],
  templateUrl: './plan-change-confirmation.component.html',
  styleUrl: './plan-change-confirmation.component.scss',
})
export class PlanChangeConfirmationComponent {
  readonly lang = inject(LanguageService);

  readonly visible = input(false);
  /** Nombre del plan de destino, ya resuelto por la pantalla. */
  readonly planName = input('');
  /** Precio del plan nuevo como etiqueta ("$51.990 · Mensual"), si se conoce. */
  readonly priceLabel = input('');
  readonly deactivatedUsers = input<PlanDeactivationCandidateUser[]>([]);
  readonly deactivatedProfessionals = input<PlanDeactivationCandidateProfessional[]>([]);
  /** Negocios pausados (eje `tenants` del 409). */
  readonly deactivatedTenants = input<PlanDeactivationCandidateTenant[]>([]);

  readonly closed = output<void>();

  readonly hasDeactivations = computed(
    () =>
      this.deactivatedUsers().length > 0 ||
      this.deactivatedProfessionals().length > 0 ||
      this.deactivatedTenants().length > 0,
  );

  /** «12 reservas conservadas» — el dato que más pesa al bajar de plan. */
  professionalHint(professional: PlanDeactivationCandidateProfessional): string {
    const bookings = professional.upcoming_bookings;
    if (!bookings) return this.lang.t('plans.confirmation.no_bookings');
    return this.lang.t('plans.confirmation.bookings_kept', { n: String(bookings) });
  }

  close(): void {
    this.closed.emit();
  }
}
