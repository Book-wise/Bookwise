import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { BwDialogComponent } from '@shared/components/bw-dialog';
import { LanguageService } from '@services/language.service';
import { planLabel } from '@shared/utils/plan-label.util';
import {
  PlanAxisRequirement,
  PlanChangeRequiresDeactivation,
  PlanChangeTarget,
  PlanDeactivationCandidateProfessional,
  PlanDeactivationCandidateUser,
  PlanDeactivationSelection,
} from '@models';

type UserAxis = PlanAxisRequirement<PlanDeactivationCandidateUser>;
type ProfessionalAxis = PlanAxisRequirement<PlanDeactivationCandidateProfessional>;

/**
 * Diálogo del segundo paso del cambio de plan (T1–T3).
 *
 * El `POST /subscription/plan` respondió `409 plan_change_requires_deactivation`:
 * el plan destino tiene menos cupo de usuarios y/o profesionales que el actual, y
 * el API NO escribió nada. Acá se elige a quién **desactivar** (nunca eliminar):
 *  - una sección por eje que excede el plan nuevo, con `limit`/`current`/`excess`,
 *  - un contador vivo por eje (cuántos faltan) y confirmar deshabilitado hasta
 *    que AMBOS ejes cubran su exceso,
 *  - profesionales con su `tenant_name` (el mismo nombre existe en 2 negocios) y
 *    las reservas futuras que se MANTIENEN,
 *  - usuarios con correo y roles; `is_owner` nunca se lista y `last_activity`
 *    (hoy `null`) no se renderiza como fecha.
 *
 * El estado de la selección vive acá (signals, OnPush): el padre solo escucha
 * `confirmed` y reenvía el cambio con `deactivate`.
 */
@Component({
  selector: 'bw-plan-deactivation-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, BwDialogComponent, ButtonModule],
  templateUrl: './plan-deactivation-dialog.component.html',
  styleUrl: './plan-deactivation-dialog.component.scss',
})
export class PlanDeactivationDialogComponent {
  readonly lang = inject(LanguageService);

  /** `requires` del 409: los dos ejes con límite, uso actual y candidatos. */
  readonly requires = input.required<PlanChangeRequiresDeactivation['requires']>();
  /** Plan destino del cambio (el que no admite todos los cupos actuales). */
  readonly target = input.required<PlanChangeTarget>();

  readonly visible = input(false);
  /** Mensaje del API que se muestra sin cerrar (p. ej. el 422 del owner). */
  readonly errorMessage = input<string | null>(null);

  /**
   * `true` sólo cuando la cuenta tiene UN negocio confirmado. Con más de uno (o
   * sin saberlo) la desactivación de profesionales es INSEGURA: los
   * `provider.id` son secuencias por base de negocio y un id plano apagaría al
   * homónimo de otra sucursal.
   */
  readonly singleBusiness = input(false);

  readonly confirmed = output<PlanDeactivationSelection>();
  readonly closed = output<void>();

  /** Eje de usuarios, solo si excede el plan nuevo y sin candidatos owner. */
  readonly users = computed<UserAxis | null>(() => {
    const axis = this.requires().users;
    if (!axis || axis.excess <= 0) return null;
    return { ...axis, candidates: axis.candidates.filter((candidate) => !candidate.is_owner) };
  });

  /** Eje de profesionales, solo si excede el plan nuevo. */
  readonly professionals = computed<ProfessionalAxis | null>(() => {
    const axis = this.requires().professionals;
    if (!axis || axis.excess <= 0) return null;
    return axis;
  });

  /** Nombre legible del plan destino (i18n, fallback al slug). */
  readonly targetLabel = computed(() => planLabel(this.lang, this.target().slug));

  private readonly selectedUserIds = signal<readonly number[]>([]);
  private readonly selectedProfessionalIds = signal<readonly number[]>([]);

  /** Cuántos faltan por desactivar en cada eje (0 = exceso cubierto). */
  readonly usersRemaining = computed(() =>
    this.remaining(this.users()?.excess ?? 0, this.selectedUserIds().length),
  );
  readonly professionalsRemaining = computed(() =>
    this.remaining(this.professionals()?.excess ?? 0, this.selectedProfessionalIds().length),
  );

  /** El eje de profesionales existe pero no se puede operar con varias sucursales. */
  readonly professionalsBlocked = computed(() => !this.singleBusiness() && !!this.professionals());

  /** Confirmar solo cuando AMBOS ejes cubren su exceso. */
  readonly canConfirm = computed(
    () => this.usersRemaining() === 0 && this.professionalsRemaining() === 0 && !this.professionalsBlocked(),
  );

  isUserSelected(userId: number): boolean {
    return this.selectedUserIds().includes(userId);
  }

  /**
   * Profesionales agrupados por negocio. El API manda el nombre de cada uno, pero
   * agrupar deja claro de qué sucursal es cada cupo cuando hay varias.
   */
  readonly professionalGroups = computed(() => {
    const axis = this.professionals();
    if (!axis) return [];
    const groups: { tenant_id: number; tenant_name: string; candidates: typeof axis.candidates }[] = [];
    for (const candidate of axis.candidates) {
      const group = groups.find((entry) => entry.tenant_id === candidate.tenant_id);
      if (group) group.candidates.push(candidate);
      else groups.push({ tenant_id: candidate.tenant_id, tenant_name: candidate.tenant_name, candidates: [candidate] });
    }
    return groups;
  });

  /**
   * Un `admin_general` no se puede desactivar: el API responde 422 si la
   * selección lo incluye. Se muestra (el cliente necesita verlo) pero bloqueado.
   */
  isLocked(candidate: { roles?: string[] }): boolean {
    return candidate.roles?.includes('admin_general') ?? false;
  }

  isProfessionalSelected(professionalId: number): boolean {
    return this.selectedProfessionalIds().includes(professionalId);
  }

  toggleUser(userId: number, event: Event): void {
    // Bloqueado por rol: el API responde 422 si un admin entra en la selección.
    const candidate = this.users()?.candidates.find((entry) => entry.user_id === userId);
    if (candidate && this.isLocked(candidate)) return;
    this.selectedUserIds.set(this.toggle(this.selectedUserIds(), userId, event));
  }

  /**
   * Candidatos desactivables por eje (los que no están bloqueados por rol).
   * Si no alcanzan para cubrir el exceso, el cambio es IMPOSIBLE: el API rechazaría
   * cualquier selección, así que el diálogo lo dice en vez de dejar el botón muerto.
   */
  private readonly usersSelectable = computed(
    () => (this.users()?.candidates ?? []).filter((candidate) => !this.isLocked(candidate)).length,
  );

  readonly usersImpossible = computed(() => {
    const axis = this.users();
    return !!axis && this.usersSelectable() < axis.excess;
  });

  /** Etiqueta del bloqueo, o vacío si el candidato se puede desactivar. */
  lockedLabel(candidate: { roles?: string[] }): string {
    return this.isLocked(candidate) ? this.lang.t('plans.deactivation.admin_locked') : '';
  }

  toggleProfessional(professionalId: number, event: Event): void {
    this.selectedProfessionalIds.set(this.toggle(this.selectedProfessionalIds(), professionalId, event));
  }

  /** «Tu plan actual tiene {{current}} y el nuevo incluye {{limit}}.» */
  axisUsage(axis: { limit: number; current: number }): string {
    return this.lang.t('plans.deactivation.axis_usage', {
      current: String(axis.current),
      limit: String(axis.limit),
    });
  }

  /** Contador vivo del eje: cuántos faltan, o el aviso de cupo cubierto. */
  counterLabel(remaining: number): string {
    return remaining > 0
      ? this.lang.t('plans.deactivation.remaining', { n: String(remaining) })
      : this.lang.t('plans.deactivation.covered');
  }

  /** «N reservas futuras se mantienen» — solo si hay reservas futuras. */
  futureBookings(count: number): string | null {
    return count > 0
      ? this.lang.t('plans.deactivation.future_bookings', { n: String(count) })
      : null;
  }

  /** Roles del candidato en una línea (nunca un identificador crudo suelto). */
  rolesLabel(roles: string[]): string {
    return this.lang.t('plans.deactivation.roles', { roles: roles.join(', ') });
  }

  confirm(): void {
    if (!this.canConfirm()) return;
    this.confirmed.emit({
      user_ids: [...this.selectedUserIds()].sort((a, b) => a - b),
      professional_ids: [...this.selectedProfessionalIds()].sort((a, b) => a - b),
    });
  }

  close(): void {
    this.closed.emit();
  }

  private remaining(excess: number, selected: number): number {
    return Math.max(0, excess - selected);
  }

  /** Alta/baja del id según el checkbox, siempre ordenado (payload determinístico). */
  private toggle(current: readonly number[], id: number, event: Event): number[] {
    const checked = (event.target as HTMLInputElement | null)?.checked ?? false;
    const next = checked
      ? [...current.filter((value) => value !== id), id]
      : current.filter((value) => value !== id);
    return next.sort((a, b) => a - b);
  }
}
