import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  linkedSignal,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { CardModule } from 'primeng/card';
import { ButtonModule } from 'primeng/button';
import { SkeletonModule } from 'primeng/skeleton';
import { PopoverModule } from 'primeng/popover';
import { DialogModule } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import { LanguageService } from '@services/language.service';
import { HttpErrorService } from '@services/http-error.service';
import {
  SubscriptionApiService,
  isDeactivateOwnerNotAllowed,
  isDeactivatePrimaryTenantNotAllowed,
  isPlanChangeFailed,
  isPlanChangeRequiresDeactivation,
  planDeactivationPayload,
} from '@services/api/subscription-api.service';
import { SubscriptionStore } from '@core/stores/subscription.store';
import {
  PlanCatalogEntry,
  PlanCatalogGroup,
  PlanChangeBody,
  PlanChangeRequiresDeactivation,
  PlanChangeTarget,
  PlanDeactivationCandidateProfessional,
  PlanDeactivationCandidateTenant,
  PlanDeactivationCandidateUser,
  PlanDeactivationSelection,
} from '@models';
import { formatCLP } from '@shared/config/currency.config';
import { planLabel } from '@shared/utils/plan-label.util';
import { PlanDeactivationDialogComponent } from './plan-deactivation-dialog/plan-deactivation-dialog.component';
import { PlanChangeConfirmationComponent } from './plan-change-confirmation/plan-change-confirmation.component';

type BillingInterval = 'month' | 'year';

/** Capacidad que esta pantalla contrata y da de baja (S1). */
const CAPABILITY_FEATURE_KEY = 'conversational_agent';

/** Los cinco estados de la tarjeta de capacidad (S6). */
type CapabilityState = 'sin_contratar' | 'activo' | 'incluido' | 'no_elegible' | 'soporte';

/**
 * Estado visible de la tarjeta, derivado SÓLO de `feature_addons[]` (S1).
 * `priceClp` es `null` cuando el estado no se paga aparte o el API no manda
 * precio: el FE nunca lo inventa.
 */
interface CapabilityView {
  state: CapabilityState;
  priceClp: number | null;
  /** Motivo legible de no elegibilidad que manda el API. */
  reason: string | null;
  /** Inicio del add-on activo (`addon.contracted_at`, ISO 8601). Aditivo. */
  contractedAt: string | null;
  /** Baja programada (`addon.cancel_at`, ISO 8601). Aditivo. */
  cancelAt: string | null;
}

/** Alerta dentro de la tarjeta tras un intento fallido (copy ya mapeado, sin códigos). */
interface CapabilityAlert {
  kind: 'included' | 'not_eligible' | 'network';
  tone: 'info' | 'warning' | 'danger';
  labelKey: string;
}

/**
 * Página "Administrar plan" (/admin/planes/administrar) — cambio de plan.
 *
 * Consume el catálogo REAL del backend (GET /v1/plans, público y cacheado) y la
 * suscripción de la cuenta (GET /v1/subscription, cacheada) para mostrar:
 *  - modalidad de pago (mensual / anual),
 *  - los planes disponibles en esa modalidad,
 *  - un panel con el plan actual y los add-ons ya contratados.
 *
 * El cobro del cambio lo ejecuta `POST /v1/subscription/plan`, en dos pasos:
 *  - paso 1 (`slug` + `billing_interval`): si el plan destino no admite los
 *    cupos actuales, el API responde `409 plan_change_requires_deactivation`
 *    (sin escribir nada) y se abre el diálogo de desactivación;
 *  - paso 2: el MISMO cuerpo más `deactivate`, con la selección del diálogo.
 * Si nadie excede el cupo el 200 llega directo y no hay diálogo. Cambiar solo la
 * modalidad del mismo plan nunca pide desactivar a nadie.
 *
 * La vista de SOLO LECTURA vive en `/admin/planes` (my-plan.component).
 */
@Component({
  selector: 'bw-plans',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    CardModule,
    ButtonModule,
    SkeletonModule,
    PopoverModule,
    DialogModule,
    PlanDeactivationDialogComponent,
    PlanChangeConfirmationComponent,
  ],
  templateUrl: './plans.component.html',
  styleUrls: ['./plans.component.scss'],
})
export class PlansComponent implements OnInit {
  readonly lang = inject(LanguageService);
  private readonly store = inject(SubscriptionStore);
  private readonly httpError = inject(HttpErrorService);
  private readonly router = inject(Router);
  private readonly subscriptionApi = inject(SubscriptionApiService);
  private readonly messageService = inject(MessageService);

  /** Lista de planes de esta misma pantalla, destino de «Ver planes». */
  private readonly planList = viewChild<ElementRef<HTMLElement>>('planList');

  readonly catalog = this.store.plans;
  readonly loading = computed(() => this.store.loading().plans);

  /** Plan vigente de la cuenta (null si no hay suscripción viva). */
  readonly currentPlan = computed(() => this.store.subscription()?.plan ?? null);
  readonly currentSlug = computed(() => this.currentPlan()?.slug ?? null);
  /** Intervalo REAL que paga hoy la cuenta (month | year). */
  readonly currentInterval = computed(() => this.currentPlan()?.billing_interval ?? null);

  /**
   * Modalidad visible: arranca en la que paga la cuenta (llega del backend) y
   * queda editable. La cuenta tiene UNA sola modalidad — el toggle solo cambia
   * qué precios se muestran, no duplica el plan.
   */
  readonly interval = linkedSignal<BillingInterval>(() => this.currentInterval() ?? 'month');

  /** Plan seleccionado por el usuario (slug); null = todavía no eligió. */
  readonly selectedSlug = signal<string | null>(null);

  /**
   * Slug marcado en la lista. Sin elección explícita se marca el plan actual,
   * pero SOLO en su propia modalidad: como la cuenta tiene un único plan, en la
   * otra pestaña no hay nada seleccionado.
   */
  readonly effectiveSelectedSlug = computed(() => {
    const explicit = this.selectedSlug();
    if (explicit) return explicit;
    return this.currentInterval() === this.interval() ? this.currentSlug() : null;
  });

  /** Add-ons contratados por la cuenta (vienen en GET /v1/subscription). */
  readonly addons = computed(() => this.store.subscription()?.addons ?? []);

  /**
   * Desglose del «?» junto al plan actual (#16): netos + IVA reales, con caída al
   * bruto si el payload no trae el desglose aditivo. Cada add-on contratado es una
   * fila propia, nunca un agregado.
   */
  readonly breakdownPlanNet = computed(() => this.currentPlan()?.net_clp ?? this.currentPlan()?.price_clp ?? 0);
  readonly breakdownAddons = computed(() =>
    this.addons().map((addon) => ({
      type: addon.type,
      credits: addon.quantity * addon.credits_per_pack,
      net: addon.net_clp ?? addon.price_clp,
    })),
  );
  readonly breakdownTax = computed(() => this.store.subscription()?.total_tax_clp ?? 0);
  readonly breakdownTotal = computed(() => this.store.subscription()?.total_price_clp ?? 0);

  /** Catálogo de packs disponibles (credits + precio por canal). */
  readonly addonCatalog = computed(() => this.store.subscription()?.addon_catalog ?? []);
  /**
   * Borrador de add-ons: cantidad objetivo por canal, solo para los canales que
   * el usuario cambió y todavía NO se persistieron. El stepper escribe acá y
   * nada llega al backend hasta que se confirma (barra flotante).
   */
  readonly draftAddons = signal<Partial<Record<'email' | 'whatsapp', number>>>({});
  /** True mientras se aplican los PUT del borrador (barra flotante en curso). */
  readonly confirming = signal(false);

  // ── Cambio de plan (paso 1 / paso 2 con desactivación) ────────────────────

  /**
   * 409 pendiente de resolver: `target` + `requires` del cambio que NO se aplicó.
   * Mientras no sea null el diálogo de desactivación está abierto.
   */
  readonly deactivation = signal<PlanChangeRequiresDeactivation | null>(null);
  /** Error del paso 2 que se muestra DENTRO del diálogo (p. ej. el 422 del owner). */
  readonly deactivateError = signal<string | null>(null);
  /** True mientras el POST de cambio de plan está en vuelo (evita doble envío). */
  readonly deactivating = signal(false);

  /**
   * Motivo por el que el cambio NO se puede completar (se muestra en vez del
   * diálogo). Cubre dos casos que el usuario no puede resolver solo: selección
   * que el API vuelve a rechazar igual, y cuentas con varias sucursales (ver
   * abajo).
   */
  readonly changeBlocked = signal<string | null>(null);

  /**
   * Cierre del cambio con desactivación: qué se apagó y, sobre todo, que nada se
   * borró. Se arma con la selección que el usuario acaba de confirmar, así que no
   * depende de la forma del payload de respuesta.
   */
  readonly confirmation = signal<{
    planName: string;
    priceLabel: string;
    users: PlanDeactivationCandidateUser[];
    professionals: PlanDeactivationCandidateProfessional[];
    tenants: PlanDeactivationCandidateTenant[];
  } | null>(null);

  /** Firma de los candidatos del último 409, para detectar un loop que no destraba. */
  private lastRequiresSignature: string | null = null;

  /** Selección enviada en el paso 2, para resumir el resultado al confirmar. */
  private lastSelection: PlanDeactivationSelection | null = null;

  /** Plan objetivo del cambio en curso, para el resumen de confirmación. */
  private lastTarget: PlanChangeTarget | null = null;

  /**
   * Con más de un negocio la desactivación de profesionales es INSEGURA: los
   * `provider.id` son secuencias por base de negocio, así que el id 5 existe en
   * varias y una lista plana de ids apagaría al homónimo de otra sucursal
   * (hallazgo SEVERE A1 del judgment day del API). Hasta que el contrato sea por
   * (tenant_id, professional_id), no se ofrece ese eje.
   */
  readonly businessCount = computed(() => this.store.usage()?.businesses.length ?? 0);

  /**
   * Sólo con UN negocio confirmado se puede desactivar profesionales. Sin el
   * payload de uso (0) se asume inseguro: es preferible no ofrecer el eje a
   * apagar al homónimo de otra sucursal.
   */
  readonly singleBusiness = computed(() => this.businessCount() === 1);

  /** Canales con los que trabaja la pantalla (catálogo primero, luego persistidos). */
  private readonly channelTypes = computed<string[]>(() => {
    const types = new Set<string>();
    for (const item of this.addonCatalog()) types.add(item.type);
    for (const addon of this.addons()) types.add(addon.type);
    return [...types];
  });

  /** Cambios del borrador respecto de lo persistido (canal por canal). */
  readonly pendingAddons = computed(() => {
    const draft = this.draftAddons();
    const pending: { type: string; from: number; to: number }[] = [];
    for (const type of this.channelTypes()) {
      const target = draft[type as 'email' | 'whatsapp'];
      if (target == null) continue;
      const from = this.serverQuantity(type);
      if (target !== from) pending.push({ type, from, to: target });
    }
    return pending;
  });

  readonly hasDraftChanges = computed(() => this.pendingAddons().length > 0);

  /** Add-ons que muestra el resumen: canal con packs, ya en el borrador. */
  readonly summaryAddons = computed(() =>
    this.channelTypes()
      .map((type) => {
        const quantity = this.quantityFor(type);
        return {
          type,
          quantity,
          credits: quantity * this.creditsPerPack(type),
          price: quantity * this.unitPrice(type),
        };
      })
      .filter((line) => line.quantity > 0),
  );

  /** Subtotal de add-ons con el borrador aplicado. */
  readonly addonsSubtotal = computed(() =>
    this.summaryAddons().reduce((sum, line) => sum + line.price, 0),
  );

  /**
   * Total del período (plan + add-ons). Sin borrador manda el valor CANÓNICO del
   * servidor (`total_price_clp`); con borrador se estima localmente para que el
   * usuario vea el efecto de sus cambios antes de confirmar.
   */
  readonly draftTotal = computed(() => {
    const sub = this.store.subscription();
    if (!this.hasDraftChanges()) return sub?.total_price_clp ?? 0;
    return (sub?.plan?.price_clp ?? 0) + this.addonsSubtotal();
  });

  ngOnInit(): void {
    this.store.loadPlans();
    this.store.loadSubscription();
  }

  setInterval(value: BillingInterval): void {
    this.interval.set(value);
  }

  /** Entrada del catálogo para el intervalo activo (fallback al primero). */
  entryFor(group: PlanCatalogGroup): PlanCatalogEntry | null {
    const interval = this.interval();
    return group.plans.find((p) => p.billing_interval === interval) ?? group.plans[0] ?? null;
  }

  /** Nombre legible del plan (i18n, fallback al slug). */
  label(group: PlanCatalogGroup): string {
    return planLabel(this.lang, group.slug);
  }

  /** Precio formateado para el intervalo activo. */
  priceLabel(group: PlanCatalogGroup): string {
    const entry = this.entryFor(group);
    if (!entry) return '';
    const suffix = entry.billing_interval === 'year' ? '/año' : '/mes';
    return `${formatCLP(entry.price_clp)} ${suffix}`;
  }

  /**
   * True solo si la opción representa EXACTAMENTE lo que la cuenta paga hoy:
   * mismo slug Y mismo intervalo. Un plan mensual vigente NO está "activo" en
   * la pestaña anual (ahí es una oferta con descuento, no su plan actual).
   */
  isCurrent(group: PlanCatalogGroup): boolean {
    return this.currentSlug() === group.slug && this.currentInterval() === this.interval();
  }

  isSelected(group: PlanCatalogGroup): boolean {
    return this.effectiveSelectedSlug() === group.slug;
  }

  selectPlan(group: PlanCatalogGroup): void {
    this.selectedSlug.set(group.slug);
  }

  /** Beneficios del plan en el intervalo activo (solo cupos definidos). */
  features(group: PlanCatalogGroup): string[] {
    const p = this.entryFor(group);
    if (!p) return [];
    const items: string[] = [];
    if (p.max_tenants != null) items.push(this.lang.t('plans.detail.tenants', { n: String(p.max_tenants) }));
    if (p.max_profesionales != null) items.push(this.lang.t('plans.detail.professionals', { n: String(p.max_profesionales) }));
    if (p.max_locations != null) items.push(this.lang.t('plans.detail.locations', { n: String(p.max_locations) }));
    if (p.max_users != null) items.push(this.lang.t('plans.detail.users', { n: String(p.max_users) }));
    if (p.email_monthly_limit != null) items.push(this.lang.t('plans.detail.email', { n: String(p.email_monthly_limit) }));
    if (p.whatsapp_monthly_limit != null) items.push(this.lang.t('plans.detail.whatsapp', { n: String(p.whatsapp_monthly_limit) }));
    return items;
  }

  /** Etiqueta legible de una línea del resumen (canal + créditos del borrador). */
  addonLabel(line: { type: string; credits: number }): string {
    const channel = this.lang.t(`billing.usage.${line.type}`);
    return `${channel} · ${this.lang.t('plans.addon_credits', { n: String(line.credits) })}`;
  }

  price(value: number): string {
    return formatCLP(value);
  }

  // ── Add-ons (packs de confirmaciones) ───────────────────────────────────────

  /** Cantidad de packs persistida en el servidor para un canal. */
  serverQuantity(type: string): number {
    return this.addons().find((a) => a.type === type)?.quantity ?? 0;
  }

  /** Cantidad visible: la del borrador si el canal tiene cambios pendientes. */
  quantityFor(type: string): number {
    return this.draftAddons()[type as 'email' | 'whatsapp'] ?? this.serverQuantity(type);
  }

  /** Créditos por pack del canal (catálogo; fallback al add-on persistido). */
  creditsPerPack(type: string): number {
    const fromCatalog = this.addonCatalog().find((i) => i.type === type)?.credits_per_pack;
    if (fromCatalog != null) return fromCatalog;
    return this.addons().find((a) => a.type === type)?.credits_per_pack ?? 0;
  }

  /** Precio de un pack del canal (catálogo; fallback al precio persistido). */
  unitPrice(type: string): number {
    const fromCatalog = this.addonCatalog().find((i) => i.type === type)?.price_clp;
    if (fromCatalog != null) return fromCatalog;
    const addon = this.addons().find((a) => a.type === type);
    if (!addon || addon.quantity === 0) return 0;
    return Math.round(addon.price_clp / addon.quantity);
  }

  /** Créditos totales del canal (límite del plan + packs del borrador). */
  creditsFor(type: string): number {
    const plan = this.currentPlan();
    if (!plan) return 0;
    const base = type === 'whatsapp'
      ? (plan.whatsapp_monthly_limit ?? 0)
      : (plan.email_monthly_limit ?? 0);
    return base + this.quantityFor(type) * this.creditsPerPack(type);
  }

  /**
   * Suma/resta un pack de un canal en el BORRADOR (sin tocar el backend).
   * Volver a la cantidad persistida borra el cambio pendiente del canal.
   */
  changeQuantity(type: 'email' | 'whatsapp', delta: number): void {
    if (this.confirming()) return;
    const current = this.quantityFor(type);
    const next = Math.max(0, Math.min(100, current + delta));
    if (next === current) return;

    const draft = { ...this.draftAddons() };
    if (next === this.serverQuantity(type)) delete draft[type];
    else draft[type] = next;
    this.draftAddons.set(draft);
  }

  /** Descarta el borrador y vuelve a lo persistido. */
  cancelChanges(): void {
    if (this.confirming()) return;
    this.draftAddons.set({});
  }

  /**
   * Aplica el borrador: un PUT por canal cambiado, en serie. Si uno falla, corta
   * y deja los cambios pendientes (incluido el fallido) para reintentar.
   */
  confirmChanges(): void {
    if (this.confirming()) return;
    const pending = this.pendingAddons();
    if (pending.length === 0) return;

    this.confirming.set(true);
    this.applyPending([...pending]);
  }

  private applyPending(queue: { type: string; from: number; to: number }[]): void {
    const [item, ...rest] = queue;
    if (!item) {
      this.confirming.set(false);
      this.messageService.add({
        severity: 'success',
        summary: this.lang.t('plans.addons_saved_title'),
        detail: this.lang.t('plans.addons_saved_detail'),
        key: 'global',
        life: 4000,
      });
      return;
    }

    this.store.setAddon(item.type as 'email' | 'whatsapp', item.to).subscribe({
      next: () => {
        this.dropDraft(item.type);
        this.applyPending(rest);
      },
      error: (err) => {
        this.confirming.set(false);
        // Parcial: algún canal pudo quedar aplicado. La verdad la tiene el
        // servidor, así que se re-sincroniza en vez de confiar en el borrador.
        this.store.invalidateSubscription();
        this.httpError.handle(err, this.lang.t('plans.addons_title'));
      },
    });
  }

  private dropDraft(type: string): void {
    const draft = { ...this.draftAddons() };
    delete draft[type as 'email' | 'whatsapp'];
    this.draftAddons.set(draft);
  }

  // ── Add-on de capacidad: agente conversacional (S1–S3, S6) ────────────────

  /**
   * Estado de la tarjeta. Sin entrada para la capacidad en `feature_addons[]`
   * NO hay tarjeta: `features` sólo trae booleanos y no alcanza para precio ni
   * elegibilidad, así que no se pinta nada en vez de inventar (S1, L2).
   */
  readonly capability = computed<CapabilityView | null>(() => {
    const entry = (this.store.subscription()?.feature_addons ?? []).find(
      (item) => item.feature_key === CAPABILITY_FEATURE_KEY,
    );
    if (!entry) return null;

    const addon = entry.addon;
    const priceClp = addon?.price_clp ?? null;
    const reason = addon?.reason ?? null;
    const contractedAt = addon?.contracted_at ?? null;
    const cancelAt = addon?.cancel_at ?? null;

    // Pagar es la verdad observable: si la cuenta lo contrató, manda `activo`.
    if (entry.source === 'addon') return { state: 'activo', priceClp, reason, contractedAt, cancelAt };
    // Un override de soporte se gestiona fuera de esta pantalla: ni precio ni baja.
    if (entry.override) return { state: 'soporte', priceClp: null, reason, contractedAt, cancelAt };
    if (entry.source === 'included') return { state: 'incluido', priceClp: null, reason, contractedAt, cancelAt };
    if (addon?.purchasable === false) return { state: 'no_elegible', priceClp: null, reason, contractedAt, cancelAt };
    if (addon?.purchasable === true)
      return { state: 'sin_contratar', priceClp, reason, contractedAt, cancelAt };
    // Sin oferta ni origen no hay nada que ofrecer: no se pinta la tarjeta.
    return null;
  });

  /** Confirmación EN EL LUGAR abierta (dos pasos); `null` = sin confirmar. */
  readonly capabilityConfirming = signal<'purchase' | 'remove' | null>(null);
  /** Acción en vuelo: bloquea el doble envío (el POST/DELETE es idempotente). */
  readonly capabilityPending = signal<'purchase' | 'remove' | null>(null);
  /** Último intento fallido, con el copy ya mapeado (S5). */
  readonly capabilityAlert = signal<CapabilityAlert | null>(null);

  /** Chip del estado (o «Activando» mientras la contratación está en vuelo). */
  readonly capabilityChip = computed<{ label: string; modifier: string } | null>(() => {
    const view = this.capability();
    if (!view) return null;
    if (this.capabilityPending() === 'purchase') {
      return { label: this.lang.t('plans.capability.chip.pending'), modifier: 'active' };
    }
    switch (view.state) {
      case 'activo':
        // Una baja programada se anuncia acá: decir «activo» sobre algo que se
        // apaga en una fecha es mentir por omisión.
        return view.cancelAt
          ? { label: this.capabilityCancelling()!, modifier: 'active' }
          : { label: this.lang.t('plans.capability.chip.active'), modifier: 'active' };
      case 'incluido':
        return { label: this.lang.t('plans.capability.chip.included'), modifier: 'included' };
      case 'no_elegible':
        return { label: this.lang.t('plans.capability.chip.not_eligible'), modifier: 'off' };
      case 'soporte':
        return { label: this.lang.t('plans.capability.chip.support'), modifier: 'support' };
      default:
        return { label: this.lang.t('plans.capability.chip.off'), modifier: 'off' };
    }
  });

  /**
   * Línea de oferta. Sólo `sin_contratar` y `activo` muestran precio, y sale
   * SÓLO de `addon.price_clp`: incluido, no elegible y soporte nunca lo pintan.
   */
  readonly capabilityOfferLabel = computed<string | null>(() => {
    const view = this.capability();
    if (!view) return null;
    switch (view.state) {
      case 'incluido':
        return this.lang.t('plans.capability.included_offer');
      case 'no_elegible':
        return this.lang.t('plans.capability.not_eligible_offer');
      case 'soporte':
        return this.lang.t('plans.capability.support_offer');
      default: {
        if (view.priceClp == null) return null;
        const price = formatCLP(view.priceClp);
        return view.state === 'activo'
          ? this.lang.t('plans.capability.price_active', { price })
          : this.lang.t('plans.capability.price_offer', { price });
      }
    }
  });

  /** Segunda línea del cuerpo: qué significa el estado para el usuario. */
  /** «Activo desde el 14 nov 2026» — sólo si el API manda `contracted_at`. */
  readonly capabilitySince = computed<string | null>(() => {
    const view = this.capability();
    if (!view || view.state !== 'activo' || !view.contractedAt) return null;
    const date = this.capabilityDate(view.contractedAt);
    return date ? this.lang.t('plans.capability.since', { date }) : null;
  });

  /** Chip de baja programada, cuando `cancel_at` viene con fecha. */
  readonly capabilityCancelling = computed<string | null>(() => {
    const view = this.capability();
    if (!view || !view.cancelAt) return null;
    const date = this.capabilityDate(view.cancelAt);
    return date ? this.lang.t('plans.capability.chip.cancelling', { date }) : null;
  });

  /** ISO → fecha corta del idioma activo; '' si viene vacía o inválida. */
  private capabilityDate(iso: string): string {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return '';
    const locale = this.lang.lang() === 'es' ? 'es-CL' : 'en-US';
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(parsed);
  }

  readonly capabilityBody = computed<string>(() => {
    const view = this.capability();
    if (!view) return '';
    switch (view.state) {
      case 'incluido':
        return this.lang.t('plans.capability.body.included');
      case 'soporte':
        return this.lang.t('plans.capability.body.support');
      case 'no_elegible':
        // La razón la escribe el API: si no viene, se usa el copy neutral.
        return view.reason ?? this.lang.t('plans.capability.error.not_eligible');
      default:
        return this.lang.t('plans.capability.body.not_pack');
    }
  });

  /** Texto de precio formateado (vacío si el estado no se cobra por separado). */
  readonly capabilityPriceText = computed<string>(() => {
    const price = this.capability()?.priceClp;
    return price == null ? '' : formatCLP(price);
  });

  /** Copy de la confirmación de contratación (sin prometer cobro inmediato). */
  readonly capabilityPurchaseConfirmText = computed<string>(() => {
    const price = this.capabilityPriceText();
    return price
      ? this.lang.t('plans.capability.confirm.purchase', { price })
      : this.lang.t('plans.capability.confirm.purchase_plain');
  });

  /** Banner de pie: qué pasa (o qué sigue igual) en cada estado. */
  readonly capabilityBanner = computed<{ label: string; modifier: string } | null>(() => {
    const view = this.capability();
    if (!view) return null;
    if (this.capabilityPending()) {
      return { label: this.lang.t('plans.capability.pending'), modifier: '' };
    }
    switch (view.state) {
      case 'activo':
      case 'incluido':
        return { label: this.lang.t('plans.capability.banner.active'), modifier: 'included' };
      case 'no_elegible':
        return { label: this.lang.t('plans.capability.banner.not_eligible'), modifier: 'quiet' };
      case 'soporte':
        return { label: this.lang.t('plans.capability.banner.support'), modifier: '' };
      default:
        return { label: this.lang.t('plans.capability.banner.off'), modifier: '' };
    }
  });

  /**
   * Acción disponible tras un error: «Ver mi plan» / «Ver planes» reemplazan al
   * CTA cuando el API dice que contratar no aplica (ya incluido, no elegible).
   */
  readonly capabilityBlockedAction = computed<'purchase' | 'view_my_plan' | 'view_plans'>(() => {
    const kind = this.capabilityAlert()?.kind;
    if (kind === 'included') return 'view_my_plan';
    if (kind === 'not_eligible') return 'view_plans';
    return 'purchase';
  });

  /** «Ver planes»: la lista de planes está arriba, en esta misma pantalla. */
  showPlans(): void {
    this.planList()?.nativeElement.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  /** Paso 1 de la contratación: abre la confirmación en el lugar (S6). */
  askPurchaseCapability(): void {
    if (this.capabilityPending()) return;
    this.capabilityAlert.set(null);
    this.capabilityConfirming.set('purchase');
  }

  /** Paso 1 de la baja: pide confirmación antes de dar de baja (S6). */
  askRemoveCapability(): void {
    if (this.capabilityPending()) return;
    this.capabilityAlert.set(null);
    this.capabilityConfirming.set('remove');
  }

  /** Cierra la confirmación sin tocar el backend. */
  cancelCapabilityAction(): void {
    if (this.capabilityPending()) return;
    this.capabilityConfirming.set(null);
    this.capabilityAlert.set(null);
  }

  /**
   * Paso 2: contrata la capacidad. El POST es idempotente, así que un 200 (ya
   * estaba) es ÉXITO y no un error: en ambos casos se relee la suscripción.
   */
  confirmPurchaseCapability(): void {
    if (this.capabilityPending()) return;
    const view = this.capability();
    if (!view || view.state !== 'sin_contratar') return;

    this.capabilityPending.set('purchase');
    this.subscriptionApi.purchaseFeatureAddon(CAPABILITY_FEATURE_KEY).subscribe({
      next: () => {
        this.capabilityPending.set(null);
        this.capabilityConfirming.set(null);
        this.capabilityAlert.set(null);
        // El resumen y la tarjeta se actualizan con la verdad del servidor.
        this.store.invalidateSubscription();
      },
      error: (err: unknown) => {
        this.capabilityPending.set(null);
        this.capabilityConfirming.set(null);
        this.onCapabilityError(err, 'purchase');
      },
    });
  }

  /** Paso 2: da de baja la capacidad (baja inmediata e idempotente, S2). */
  confirmRemoveCapability(): void {
    if (this.capabilityPending()) return;
    const view = this.capability();
    if (!view || view.state !== 'activo') return;

    this.capabilityPending.set('remove');
    this.subscriptionApi.removeFeatureAddon(CAPABILITY_FEATURE_KEY).subscribe({
      next: () => {
        this.capabilityPending.set(null);
        this.capabilityConfirming.set(null);
        this.capabilityAlert.set(null);
        this.store.invalidateSubscription();
      },
      error: (err: unknown) => {
        this.capabilityPending.set(null);
        this.capabilityConfirming.set(null);
        this.onCapabilityError(err, 'remove');
      },
    });
  }

  /** Traduce el fallo del contrato (S2) al copy de la tarjeta, sin códigos (S5). */
  private onCapabilityError(err: unknown, action: 'purchase' | 'remove'): void {
    const httpError = err instanceof HttpErrorResponse ? err : null;
    const alert = httpError ? this.mapCapabilityError(httpError, action) : null;
    if (alert) {
      this.capabilityAlert.set(alert);
      return;
    }
    // Cualquier otra causa: toast genérico, nunca el detalle crudo del API.
    this.httpError.handle(httpError ?? new HttpErrorResponse({ status: 0 }), this.lang.t('plans.capability.title'));
  }

  private mapCapabilityError(err: HttpErrorResponse, action: 'purchase' | 'remove'): CapabilityAlert | null {
    const status = err.status;
    // 400 `feature_already_included`: el plan ya lo trae.
    if (status === 400) {
      return { kind: 'included', tone: 'info', labelKey: 'plans.capability.error.included' };
    }
    // 409 `feature_addon_not_eligible`: el plan actual no lo habilita.
    if (status === 409) {
      return { kind: 'not_eligible', tone: 'warning', labelKey: 'plans.capability.error.not_eligible' };
    }
    // Sin respuesta (red caída): nada se aplicó, así que el estado no cambia.
    if (status === 0) {
      return {
        kind: 'network',
        tone: 'danger',
        labelKey:
          action === 'remove'
            ? 'plans.capability.error.network_remove'
            : 'plans.capability.error.network',
      };
    }
    return null;
  }

  // ── Cambio de plan (POST /subscription/plan) ────────────────────────────────

  /**
   * Paso 1: pide el cambio con la selección de la pantalla (`slug` marcado +
   * modalidad visible). Un 200 terminó el cambio; un 409 abre el diálogo de
   * desactivación; el 422/otros se muestran.
   */
  /** Confirmación previa del cambio de plan: de → a y precio del destino. */
  readonly planConfirmVisible = signal(false);
  readonly planChangeSummary = computed(() => {
    const slug = this.effectiveSelectedSlug();
    if (!slug) return null;
    const group = this.catalog().find((g) => g.slug === slug) ?? null;
    if (!group) return null;
    return {
      from: this.currentSlug() ? planLabel(this.lang, this.currentSlug()!) : '',
      to: planLabel(this.lang, slug),
      price: this.priceLabel(group),
    };
  });

  /** Paso 1: abre la confirmación. Nada llega al backend hasta confirmar. */
  startPlanChange(): void {
    if (this.deactivating()) return;
    if (!this.effectiveSelectedSlug()) return;
    this.planConfirmVisible.set(true);
  }

  cancelPlanChange(): void {
    this.planConfirmVisible.set(false);
  }

  /** Paso 2: confirmado en el diálogo, se aplica el cambio. */
  confirmPlanChange(): void {
    this.planConfirmVisible.set(false);
    const slug = this.effectiveSelectedSlug();
    if (!slug) return;
    // Se recuerda el objetivo: un cambio que entra en el plan también se confirma,
    // sin desactivaciones, así que el resumen no puede depender del 409.
    this.lastTarget = { slug, billing_interval: this.interval() };
    this.lastSelection = null;
    this.postPlanChange({ slug, billing_interval: this.interval() });
  }

  /**
   * Paso 2: reenvía el cambio con la selección del diálogo. Si el API vuelve a
   * decir 409 (selección insuficiente) el diálogo se queda con el payload nuevo;
   * si el 422 es por el owner, el mensaje se muestra sin cerrar.
   */
  onDeactivationConfirmed(selection: PlanDeactivationSelection): void {
    const pending = this.deactivation();
    if (!pending || this.deactivating()) return;
    this.deactivateError.set(null);
    // Se recuerda para poder resumir el resultado cuando el API confirme.
    this.lastSelection = selection;
    this.postPlanChange({ ...pending.target, deactivate: selection });
  }

  /** Cierra el diálogo sin cambiar nada (el API no escribió nada en el 409). */
  closeDeactivation(): void {
    this.deactivation.set(null);
    this.deactivateError.set(null);
  }

  private postPlanChange(body: PlanChangeBody): void {
    this.deactivating.set(true);
    this.subscriptionApi.changePlan(body).subscribe({
      next: () => {
        this.deactivating.set(false);
        // La lista se arma ANTES de cerrar: closeDeactivation() limpia el payload.
        const summary = this.buildConfirmation();
        this.closeDeactivation();
        // Plan y cupos cambiaron: la caché de la cuenta ya no es la verdad.
        this.store.invalidateSubscription();
        this.store.invalidateUsage();
        if (summary) this.confirmation.set(summary);
      },
      error: (err: HttpErrorResponse) => {
        this.deactivating.set(false);
        if (isPlanChangeRequiresDeactivation(err)) {
          const payload = planDeactivationPayload(err);
          if (payload) {
            const signature = this.requiresSignature(payload);
            if (this.lastRequiresSignature === signature) {
              // El API devuelve el MISMO 409 después de una selección completa:
              // reabrir el diálogo dejaría al usuario en un loop sin salida.
              this.closeDeactivation();
              this.changeBlocked.set(this.lang.t('plans.deactivation.blocked_loop'));
              return;
            }
            this.lastRequiresSignature = signature;
            this.deactivation.set(payload);
            return;
          }
        }
        if (isDeactivateOwnerNotAllowed(err)) {
          // El cambio NO se aplicó: el diálogo sigue abierto con la selección.
          this.deactivateError.set(this.lang.t('plans.deactivation.owner_not_allowed'));
          return;
        }
        if (isDeactivatePrimaryTenantNotAllowed(err)) {
          // Mismo trato que el owner: 422 sin escribir, el diálogo sigue abierto.
          this.deactivateError.set(this.lang.t('plans.deactivation.primary_tenant_not_allowed'));
          return;
        }
        if (isPlanChangeFailed(err)) {
          // Texto técnico del proveedor/negocio: nunca se muestra crudo.
          this.changeBlocked.set(this.lang.t('plans.deactivation.change_failed'));
          return;
        }
        this.httpError.handle(err, this.lang.t('plans.change_title'));
      },
    });
  }

  /**
   * Resumen para el post de confirmación: nombres de lo desactivado, tomados de los
   * candidatos que el usuario eligió. Sin selección no hay nada que contar.
   */
  private buildConfirmation(): {
    planName: string;
    priceLabel: string;
    users: PlanDeactivationCandidateUser[];
    professionals: PlanDeactivationCandidateProfessional[];
    tenants: PlanDeactivationCandidateTenant[];
  } | null {
    const target = this.lastTarget;
    if (!target) return null;

    const pending = this.deactivation();
    const selection = this.lastSelection;

    // Un upgrade (o un cambio que entra en el plan) no tiene 409 ni selección:
    // se confirma igual, sin lista de desactivados.
    const users =
      pending && selection
        ? pending.requires.users.candidates.filter((candidate) => selection.user_ids.includes(candidate.user_id))
        : [];
    const professionals =
      pending && selection
        ? pending.requires.professionals.candidates.filter((candidate) =>
            selection.professional_ids.includes(candidate.professional_id),
          )
        : [];
    const tenants =
      pending && selection && selection.tenant_ids && pending.requires.tenants
        ? pending.requires.tenants.candidates.filter((candidate) =>
            selection.tenant_ids!.includes(candidate.tenant_id),
          )
        : [];

    return {
      planName: this.planNameFor(target.slug),
      priceLabel: this.planPriceFor(target),
      users,
      professionals,
      tenants,
    };
  }

  /** Precio del plan objetivo como etiqueta ("$51.990 · Mensual"), si está en el catálogo. */
  private planPriceFor(target: PlanChangeTarget): string {
    const entry = this.catalog()
      .find((group) => group.slug === target.slug)
      ?.plans.find((plan) => plan.billing_interval === target.billing_interval);
    if (!entry) return '';
    const interval =
      target.billing_interval === 'year'
        ? this.lang.t('plans.interval.year')
        : this.lang.t('plans.interval.month');
    return `${formatCLP(entry.price_clp)} · ${interval}`;
  }

  /** Nombre del plan por slug, desde el catálogo ya cargado. */
  private planNameFor(slug: string): string {
    return this.catalog().find((group) => group.slug === slug)?.name ?? slug;
  }

  /** Cierra el post de confirmación. */
  closeConfirmation(): void {
    this.confirmation.set(null);
  }

  /** Firma estable de los candidatos de un 409, para detectar repetición. */
  private requiresSignature(payload: PlanChangeRequiresDeactivation): string {
    const users = payload.requires.users.candidates.map((candidate) => candidate.user_id).sort();
    const professionals = payload.requires.professionals.candidates
      .map((candidate) => candidate.professional_id)
      .sort();
    const tenants = (payload.requires.tenants?.candidates ?? [])
      .map((candidate) => candidate.tenant_id)
      .sort();
    return JSON.stringify({ users, professionals, tenants });
  }

  /** Reintento limpio después de un bloqueo. */
  clearChangeBlocked(): void {
    this.changeBlocked.set(null);
    this.lastRequiresSignature = null;
  }

  /** «Ver más detalles» del desglose: el totalizador con el recibo vive en «Mi plan». */
  goToMyPlan(): void {
    this.router.navigate(['/admin/planes']);
  }
}
