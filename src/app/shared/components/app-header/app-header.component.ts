import { Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Popover, PopoverModule } from 'primeng/popover';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { MessageService } from 'primeng/api';
import { AuthService } from '@services/auth.service';
import { LanguageService } from '@services/language.service';
import { Appearance, APPEARANCE_OPTIONS, ThemeService } from '@services/theme.service';
import { TenantSwitchService } from '@services/tenant-switch.service';
import { Business } from '@models';
import { AccountMenuComponent } from '@shared/components/account-menu/account-menu.component';
import { UserAvatarComponent } from '@shared/components/user-avatar/user-avatar.component';
import { switchTenantErrorKey } from '@shared/utils/switch-tenant-error.util';

/**
 * Barra superior de la app: muestra el negocio en uso (multi-tenant) con selector
 * para admin_general, el selector de apariencia (claro / oscuro / Kinesilk) y el
 * menú de usuario. Aligera el sidebar (que queda solo con navegación).
 */
@Component({
  selector: 'bw-app-header',
  standalone: true,
  imports: [
    CommonModule, FormsModule, AccountMenuComponent, UserAvatarComponent,
    PopoverModule, ButtonModule, SelectModule,
  ],
  templateUrl: './app-header.component.html',
  styleUrls: ['./app-header.component.scss'],
})
export class AppHeaderComponent {
  private auth = inject(AuthService);
  private themeService = inject(ThemeService);
  private tenantSwitch = inject(TenantSwitchService);
  private messageService = inject(MessageService);
  readonly lang = inject(LanguageService);

  readonly business = computed(() => this.auth.me()?.business ?? null);
  readonly businesses = computed(() => this.auth.me()?.businesses ?? []);
  readonly businessMonogram = computed(() =>
    (this.business()?.name || 'B').trim().charAt(0).toUpperCase(),
  );
  /** Logo del negocio activo, o null → el componente cae al monograma. */
  readonly businessLogo = computed(() => this.business()?.logo_url ?? null);
  readonly currentBusinessId = computed(() => this.business()?.id ?? null);

  /** Solo admin_general con varios negocios puede alternar; provider es lectura. */
  readonly canSwitch = computed(() => this.businesses().length > 1);

  readonly appearance = computed(() => this.themeService.appearance);

  /**
   * Chip de estado del plan en el header: prueba (con días restantes), gratis
   * o el nombre del plan pago. Se lee de la cuenta activa en /auth/me.
   */
  readonly planChip = computed<{ label: string; kind: 'trial' | 'free' | 'warn' | 'paid' } | null>(() => {
    const me = this.auth.me();
    if (!me) return null;
    const accounts = me.accounts ?? [];
    const account = accounts.find((a) => a.id === me.current_account_id) ?? accounts[0];
    const sub = account?.subscription;
    if (!sub) return null;

    if (sub.status === 'trialing') {
      const ends = sub.trial_ends_at ? new Date(sub.trial_ends_at) : null;
      const days = ends ? Math.max(0, Math.ceil((ends.getTime() - Date.now()) / 86_400_000)) : null;
      return {
        label: days !== null
          ? this.lang.t('header.plan.trial_days', { n: String(days) })
          : this.lang.t('header.plan.trial'),
        kind: 'trial',
      };
    }

    const slug = sub.plan?.slug ?? '';
    if (slug === 'gratis' || sub.status === 'degraded') {
      return { label: this.lang.t('header.plan.free'), kind: 'free' };
    }
    if (sub.status === 'past_due' || sub.status === 'paused' || sub.status === 'suspended') {
      return { label: this.lang.t('header.plan.attention'), kind: 'warn' };
    }

    return { label: sub.plan?.name ?? slug, kind: 'paid' };
  });

  /** 3-option selector labels resolved through i18n (reactive to language changes). */
  readonly appearanceOptions = computed(() =>
    APPEARANCE_OPTIONS.map((opt) => ({ label: this.lang.t(opt.labelKey), value: opt.value })),
  );

  /**
   * Estado abierto del panel de navegación (drawer en mobile, panel que empuja
   * en desktop). Alias `mobileMenuOpen` porque el layout del profesional todavía
   * lo bindea con ese nombre.
   */
  readonly panelOpen = input(false, { alias: 'mobileMenuOpen' });

  /** Callback para abrir/cerrar el panel (lo provee el layout). */
  readonly onToggleMenu = input<() => void>(() => {});

  constructor() {
    // Garantiza /auth/me cargado (para el indicador de empresa en admin y provider).
    if (!this.auth.meLoaded()) {
      this.auth.loadMe().subscribe();
    }
  }

  onAppearanceChange(mode: Appearance): void {
    this.themeService.setAppearance(mode);
  }

  /** Cambia de negocio (admin_general) delegando en el coordinador del switch. */
  switchTo(biz: Business): void {
    this.tenantSwitch.switchTenant(biz.id).subscribe({
      next: () => {
        this.messageService.add({
          severity: 'success',
          summary: this.lang.t('biz.switched_to', { name: biz.name }),
          key: 'global',
          life: 3500,
        });
      },
      error: (err) => {
        this.messageService.add({
          severity: 'error',
          summary: this.lang.t('ui.error'),
          detail: this.lang.t(switchTenantErrorKey(err)),
          key: 'global',
          life: 4000,
        });
      },
    });
  }
}
