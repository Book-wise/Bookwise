import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { LanguageService } from '@services/language.service';
import { SubscriptionApiService } from '@services/api/subscription-api.service';
import { PlanCatalogEntry, PlanCatalogGroup } from '@models';
import { formatCLP } from '@shared/config/currency.config';

@Component({
  selector: 'bw-landing',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './landing.component.html',
  styleUrls: ['./landing.component.scss'],
})
export class LandingComponent {
  readonly lang = inject(LanguageService);
  private readonly subscriptionApi = inject(SubscriptionApiService);

  readonly features = [
    {
      title: 'landing.features.1.title',
      desc: 'landing.features.1.desc',
      icon: 'pi-calendar',
      color: 'var(--bw-300)',
    },
    {
      title: 'landing.features.2.title',
      desc: 'landing.features.2.desc',
      icon: 'pi-whatsapp',
      color: 'var(--bw-success)',
    },
    {
      title: 'landing.features.3.title',
      desc: 'landing.features.3.desc',
      icon: 'pi-comments',
      color: '#7c3aed',
    },
  ];

  /** Categorías de negocio: id = clave i18n `landing.business.{id}.*`, img = foto de la card. */
  readonly businessTypes = [
    { id: 1, img: 'assets/images/landing_page/centro-estetica.jpg' },
    { id: 2, img: 'assets/images/landing_page/spa.jpg' },
    { id: 3, img: 'assets/images/landing_page/salon-belleza.jpg' },
    { id: 4, img: 'assets/images/landing_page/manicure-pedicure.jpg' },
    { id: 5, img: 'assets/images/landing_page/barberia.jpg' },
    { id: 6, img: 'assets/images/landing_page/peluqueria.jpg' },
    { id: 7, img: 'assets/images/landing_page/cejas-pestanas.jpg' },
    { id: 8, img: 'assets/images/landing_page/salones-maquillaje.webp' },
    { id: 9, img: 'assets/images/landing_page/medicina-alternativa.jpg' },
    { id: 10, img: 'assets/images/landing_page/podologia.webp' },
    { id: 11, img: 'assets/images/landing_page/fisioterapia-kinesiologia.jpg' },
    { id: 12, img: 'assets/images/landing_page/psicologia.jpg' },
    { id: 13, img: 'assets/images/landing_page/nutricion.jpg' },
    { id: 14, img: 'assets/images/landing_page/clinicas.webp' },
  ];

  /**
   * Catálogo público real (GET /v1/plans): `null` mientras carga. Sin catálogo
   * (fallo de red) el landing sigue usable: la sección de precios muestra un
   * aviso en vez de las tarjetas.
   */
  readonly plans = signal<PlanCatalogGroup[] | null>(null);
  readonly plansUnavailable = signal(false);

  constructor() {
    // GET /v1/plans es público (sin auth). Precios y nombres salen del backend;
    // nunca se inventan acá.
    this.subscriptionApi.getPlans().subscribe({
      next: (res) => this.plans.set(res.data ?? []),
      error: () => this.plansUnavailable.set(true),
    });
  }

  /** Entrada mensual del grupo (fallback a la primera fila si no trae `month`). */
  monthlyEntry(group: PlanCatalogGroup): PlanCatalogEntry | null {
    return group.plans.find((p) => p.billing_interval === 'month') ?? group.plans[0] ?? null;
  }

  /** Precio mensual en CLP, con el mismo formato del resto de la app. */
  priceLabel(entry: PlanCatalogEntry): string {
    return formatCLP(entry.price_clp);
  }

  /** Cupos del plan como bullets, con las mismas claves i18n de la pantalla de planes. */
  planFeatures(group: PlanCatalogGroup): string[] {
    const entry = this.monthlyEntry(group);
    if (!entry) return [];
    const items: string[] = [];
    if (entry.max_tenants != null) items.push(this.lang.t('plans.detail.tenants', { n: String(entry.max_tenants) }));
    if (entry.max_profesionales != null) items.push(this.lang.t('plans.detail.professionals', { n: String(entry.max_profesionales) }));
    if (entry.max_locations != null) items.push(this.lang.t('plans.detail.locations', { n: String(entry.max_locations) }));
    if (entry.max_users != null) items.push(this.lang.t('plans.detail.users', { n: String(entry.max_users) }));
    if (entry.email_monthly_limit != null) items.push(this.lang.t('plans.detail.email', { n: String(entry.email_monthly_limit) }));
    if (entry.whatsapp_monthly_limit != null) items.push(this.lang.t('plans.detail.whatsapp', { n: String(entry.whatsapp_monthly_limit) }));
    return items;
  }
}
