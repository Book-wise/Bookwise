import { ChangeDetectionStrategy, Component, inject, input, output, signal, computed, effect, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormGroup, FormControl, Validators, ValidatorFn, AbstractControl } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { MultiSelectModule } from 'primeng/multiselect';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import { HttpErrorService, isCapacityLimitError } from '@services/http-error.service';
import { LanguageService } from '@services/language.service';
import { AuthService } from '@services/auth.service';
import { ReferenceStore } from '@core/stores/reference.store';
import { ABILITIES } from '@shared/config/abilities.config';
import { Provider, Role } from '@models';
import { roleMeta, ATTENTION_ROLES } from '../../roles/role-meta';
import { applyAdminGeneralInvariant, isAdminGeneralLocked } from '../../roles/role-guards';

export type DialogMode = 'create' | 'edit' | 'view';

interface RoleOption {
  label: string;
  value: string;
  /** P-multiselect disables per option via a property name (optionDisabled="disabled"). */
  disabled: boolean;
  /** Rol de atención (staff/staff_readonly): habilita agenda y reservas. */
  professional: boolean;
}

/**
 * Roles multiselect rule: when editing, the provider must keep at least one
 * role. In view mode the control is disabled (form.disable()) and therefore
 * excluded from form validity; in create mode the roles section does not
 * exist, so the empty default must not invalidate the form.
 */
/**
 * `location_id` es obligatorio **solo al crear** (`ProviderStoreRequest` exige
 * "La sucursal es obligatoria."). En edición el backend lo trata `sometimes`,
 * así que un profesional legacy sin sucursal debe poder seguir editándose.
 */
function locationRequiredWhenCreating(mode: () => DialogMode): ValidatorFn {
  return (control: AbstractControl) => {
    if (mode() !== 'create') return null;
    const value = control.value;
    return value === null || value === undefined || value === '' ? { required: true } : null;
  };
}

function rolesRequiredWhenEditing(mode: () => DialogMode): ValidatorFn {
  return (control: AbstractControl): { rolesRequired: true } | null => {
    if (mode() === 'create') return null;
    const value = control.value as string[] | null;
    return value && value.length > 0 ? null : { rolesRequired: true };
  };
}

@Component({
  selector: 'bw-provider-dialog',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule,
    SelectModule, ToggleSwitchModule, MultiSelectModule, TooltipModule,
  ],
  templateUrl: './provider-dialog.component.html',
  styleUrls: ['./provider-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProviderDialogComponent {
  private httpError = inject(HttpErrorService);
  private refStore = inject(ReferenceStore);
  private messageService = inject(MessageService);
  private router = inject(Router);
  private auth = inject(AuthService);
  protected readonly lang = inject(LanguageService);

  /** Resuelve color/icono de un rol (fallback gris + pi-user). */
  protected readonly roleMeta = roleMeta;

  visible = input(false);
  mode = input<DialogMode>('create');
  provider = input<Provider | null>(null);

  /** Catálogo de roles de negocio (opciones del multiselect), provisto por el padre. */
  catalogRoles = input<Role[]>([]);

  closed = output<void>();
  saved = output<void>();

  /** Emitted when user clicks "Editar" in view mode to request switch to edit mode. */
  editRequested = output<void>();

  saving = signal(false);
  readonly capacityError = signal(false);

  /** Internal mode allows override from view→edit via switchToEdit(). */
  private internalMode = signal<DialogMode>('create');

  form = new FormGroup({
    firstName: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    lastName: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    phone: new FormControl('', { nonNullable: true }),
    // El backend exige `location_id` al crear ("La sucursal es obligatoria."):
    // sin esta validación el formulario enviaría el alta sin sucursal y daría 422.
    locationId: new FormControl<number | null>(null, {
      validators: [locationRequiredWhenCreating(() => this.internalMode())],
    }),
    active: new FormControl(true, { nonNullable: true }),
    roleSlugs: new FormControl<string[]>([], {
      nonNullable: true,
      validators: [rolesRequiredWhenEditing(() => this.internalMode())],
    }),
  });

  /** Catálogo de permission keys (nunca literales). */
  protected readonly ABILITIES = ABILITIES;

  /**
   * Dos fronteras distintas, tal como las modela el backend:
   * - `providers.manage` → crear/editar los datos del profesional.
   * - `providers.roles` → reasignar sus roles (key propia, `min_level` 80).
   * `admin_location` tiene la segunda y no la primera, así que el diálogo se
   * abre con cualquiera de las dos y cada bloque se habilita por separado.
   */
  readonly canEditBasics = computed(() => this.auth.hasPermission(ABILITIES.providersManage));
  readonly canEditRoles = computed(() => this.auth.hasPermission(ABILITIES.providersRoles));

  /** Campos de datos: deshabilitados en vista o sin `providers.manage`. */
  readonly basicsDisabled = computed(() => this.isView() || !this.canEditBasics());
  /** Selector de roles: deshabilitado en vista o sin `providers.roles`. */
  readonly rolesDisabled = computed(() => this.isView() || !this.canEditRoles());

  private formStatus = toSignal(this.form.statusChanges, { initialValue: 'INVALID' });
  /** Valor actual del form como señal: los computeds de roles reaccionan a CUALQUIER cambio. */
  private formValue = toSignal(this.form.valueChanges, { initialValue: this.form.value });

  isView = computed(() => this.internalMode() === 'view');
  isCreate = computed(() => this.internalMode() === 'create');

  /** ¿Los dos sets de slugs son iguales? El PATCH de roles reemplaza el set entero. */
  private sameRoleSet(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    const set = new Set(a);
    return b.every((slug) => set.has(slug));
  }

  /** Slugs actuales del provider editado (desde el input, holder de admin_general). */
  private currentRoleSlugs(): string[] {
    return (this.provider()?.roles ?? []).map((r) => r.slug);
  }

  /** Roles del catálogo mapeados a opciones `{ label, value }` para el p-multiselect. */
  readonly roleOptions = computed<RoleOption[]>(() =>
    this.catalogRoles().map((r) => ({
      label: this.roleLabel(r),
      value: r.slug,
      disabled: this.roleIsLocked(r.slug),
      professional: ATTENTION_ROLES.includes(r.slug),
    })),
  );

  title = computed(() => {
    if (this.isCreate()) return 'Nuevo profesional';
    if (this.isView()) {
      const p = this.provider();
      return p ? `${p.first_name} ${p.last_name}` : '';
    }
    return 'Editar profesional';
  });
  saveLabel = computed(() => (this.isCreate() ? 'Crear profesional' : 'Guardar cambios'));
  isFormValid = computed(() => this.formStatus() === 'VALID');

  /**
   * Error visible de roles vacíos: solo en edición (create no tiene sección de
   * roles y view queda excluido por `form.disable()`). Lee `formStatus` (señal)
   * para invalidar el caché del computed cuando el set pasa a vacío o vuelve a
   * tener un rol — los flags dirty/touched del control no son fiables con los
   * value-setters de Angular v21 (markAsDirty diferido).
   */
  readonly showRolesEmptyError = computed(() => {
    if (this.isCreate() || this.isView()) return false;
    return (this.formValue()?.roleSlugs ?? []).length === 0;
  });

  /**
   * Aviso (no bloqueante) cuando el set tiene roles pero **ninguno de atención**
   * (staff/staff_readonly): ese profesional deja de aparecer en la agenda y no
   * puede recibir reservas. El backend hoy permite vaciarlo; se advierte en UI.
   */
  readonly showNoProfessionalRoleWarning = computed(() => {
    if (this.isCreate() || this.isView()) return false;
    const slugs: string[] = this.formValue()?.roleSlugs ?? [];
    return slugs.length > 0 && !slugs.some((s) => ATTENTION_ROLES.includes(s));
  });

  locationOptions = computed(() =>
    this.refStore
      .locations()
      .filter((l) => l.active)
      .map((l) => ({ label: l.name, value: l.id }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  constructor() {
    effect(() => {
      const mode = this.mode();
      const prov = this.provider();
      // `visible` como dependencia: al reabrir el diálogo se limpia el CTA de
      // cuota, que es estado de la operación anterior y no de esta.
      const isOpen = this.visible();
      this.internalMode.set(mode);
      untracked(() => {
        if (isOpen) this.capacityError.set(false);
        const roleSlugs = prov ? (prov.roles ?? []).map((r) => r.slug) : [];
        if (prov) {
          this.form.patchValue({
            firstName: prov.first_name,
            lastName: prov.last_name,
            email: prov.email,
            phone: prov.phone ?? '',
            locationId: prov.location?.id ?? null,
            active: prov.active,
            roleSlugs,
          });
        } else {
          this.form.reset({
            firstName: '',
            lastName: '',
            email: '',
            phone: '',
            locationId: null,
            active: true,
            roleSlugs: [],
          });
        }
        if (mode === 'view') {
          this.form.disable();
        } else {
          this.form.enable();
        }
      });
    });
  }

  switchToEdit(): void {
    this.editRequested.emit();
  }

  /** Resolves the display label: i18n key by slug, falling back to the backend `name`. */
  roleLabel(role: Pick<Role, 'slug' | 'name'>): string {
    const key = `roles.role.${role.slug}`;
    return this.lang.has(key) ? this.lang.t(key) : role.name;
  }

  /** Regla compartida (role-guards): admin_general no puede removerse ni asignarse. */
  private roleIsLocked(slug: string): boolean {
    return isAdminGeneralLocked(this.currentRoleSlugs(), slug);
  }

  isRoleOptionLocked(option: RoleOption): boolean {
    return option.disabled;
  }

  /** Sanitizador del multiselect: re-aplica la invariante de admin_general. */
  onRolesChange(): void {
    const control = this.form.controls.roleSlugs;
    const sanitized = applyAdminGeneralInvariant(this.currentRoleSlugs(), control.value);
    if (!this.sameRoleSet(sanitized, control.value)) {
      control.setValue(sanitized);
    }
  }


  onSave(): void {
    if (!this.isFormValid() || this.saving()) return;

    const raw = this.form.getRawValue();
    const payload: Record<string, any> = {
      first_name: raw.firstName!.trim(),
      last_name: raw.lastName!.trim(),
      email: raw.email!.trim(),
      phone: raw.phone?.trim() || null,
      active: raw.active!,
    };
    if (raw.locationId != null) {
      payload['location_id'] = raw.locationId;
    }

    if (this.isCreate()) {
      this.saveCreate(payload);
      return;
    }
    this.saveEdit(payload, raw.roleSlugs ?? []);
  }

  /** Create: un solo POST vía store (append con la respuesta del server). */
  private saveCreate(payload: Record<string, any>): void {
    this.saving.set(true);
    this.refStore.createProvider(payload).subscribe({
      next: (res) => {
        this.saving.set(false);
        this.capacityError.set(false);
        this.messageService.add({ severity: 'success', summary: res.message, key: 'global' });
        this.saved.emit();
      },
      error: (err) => {
        this.saving.set(false);
        if (isCapacityLimitError(err)) {
          this.capacityError.set(true);
          return;
        }
        this.httpError.handle(err, 'guardar profesional');
      },
    });
  }

  /**
   * Edit: guardado secuencial vía store — básicos primero (PATCH) y, recién si
   * responde OK, roles (PATCH roles). Un fallo de básicos aborta antes de tocar
   * roles; un fallo de roles muestra toast específico y NO emite saved (el
   * dialog queda abierto; el PATCH de básicos es idempotente → reintento seguro).
   */
  private saveEdit(payload: Record<string, any>, rawRoleSlugs: string[]): void {
    const provider = this.provider();
    if (!provider) return;

    const wantBasics = this.canEditBasics();
    const wantRoles = this.canEditRoles();
    if (!wantBasics && !wantRoles) {
      // Defensivo: la acción de editar ya está gateada con `manage` O `roles`,
      // pero si se llegara acá sin ninguna de las dos no hay que fallar en
      // silencio — el usuario tiene que saber que no se guardó nada.
      this.messageService.add({
        severity: 'error',
        summary: this.lang.t('providers.save_not_permitted'),
        key: 'global',
      });
      return;
    }

    const roleSlugs = applyAdminGeneralInvariant(this.currentRoleSlugs(), rawRoleSlugs);

    const finish = (summary: string) => {
      this.saving.set(false);
      this.capacityError.set(false);
      this.messageService.add({ severity: 'success', summary, key: 'global' });
      this.saved.emit();
    };

    // Roles: se guardan solo si el usuario tiene la key; si no, el PATCH daría
    // 403 `permission_required`. Y sólo si el set CAMBIÓ: reenviar los mismos
    // roles es un PATCH inútil que puede fallar por autoridad (A2) y romper una
    // edición que no los tocaba — mover de sucursal, por ejemplo.
    const rolesChanged = !this.sameRoleSet(roleSlugs, this.currentRoleSlugs());
    const saveRoles = (summary: string) => {
      if (!wantRoles || !rolesChanged) {
        finish(summary);
        return;
      }
      this.refStore.assignProviderRoles(provider.id, roleSlugs).subscribe({
        next: () => finish(summary),
        error: (err) => {
          this.saving.set(false);
          // Si los datos ya se guardaron, el fallo de roles deja una escritura
          // parcial: el mensaje tiene que decirlo para que el reintento tenga
          // sentido (el PATCH de básicos es idempotente). Y el motivo real del
          // API va en el detalle, no un texto genérico.
          const contextKey = wantBasics
            ? 'providers.save_roles_failed_partial'
            : 'providers.save_roles_failed';
          this.messageService.add(
            this.httpError.toToastConfig(err, this.lang.t(contextKey)),
          );
        },
      });
    };

    this.saving.set(true);

    // Camino "solo roles" (`admin_location`): no se tocan los datos.
    if (!wantBasics) {
      saveRoles(this.lang.t('providers.saved_roles_only'));
      return;
    }

    // Camino ATÓMICO: con las dos keys, datos + roles van en UN request y el API
    // los aplica en una transacción (preflight de autoridad antes de escribir).
    // Elimina la media escritura que dejaba el segundo paso.
    if (wantRoles && rolesChanged) {
      this.refStore.saveProviderBasics(provider.id, { ...payload, roles: roleSlugs }).subscribe({
        next: (res) => finish(res.message),
        error: (err) => {
          this.saving.set(false);
          if (isCapacityLimitError(err)) {
            this.capacityError.set(true);
            return;
          }
          this.httpError.handle(err, 'guardar profesional');
        },
      });
      return;
    }

    this.refStore.saveProviderBasics(provider.id, payload).subscribe({
      next: (res) => saveRoles(res.message),
      error: (err) => {
        this.saving.set(false);
        if (isCapacityLimitError(err)) {
          this.capacityError.set(true);
          return;
        }
        this.httpError.handle(err, 'guardar profesional');
      },
    });
  }

  goToBilling(): void {
    this.router.navigate(['/admin/facturacion']);
  }

  onClose(): void {
    this.closed.emit();
  }
}
