import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CardModule } from 'primeng/card';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageService } from 'primeng/api';
import { AuthService } from '@services/auth.service';
import { LanguageService } from '@services/language.service';
import { BusinessesApiService } from '@services/api/businesses-api.service';
import { Business } from '@models';
import { BusinessHeroComponent } from '@shared/components/business-hero/business-hero.component';

@Component({
  selector: 'bw-business-edit',
  standalone: true,
  imports: [
    CommonModule, FormsModule, CardModule, ButtonModule, InputTextModule,
    RouterLink, BusinessHeroComponent,
  ],
  templateUrl: './business-edit.component.html',
  styleUrls: ['./business-edit.component.scss'],
})
export class BusinessEditComponent implements OnInit {
  private auth = inject(AuthService);
  private businessesApi = inject(BusinessesApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private messageService = inject(MessageService);
  readonly lang = inject(LanguageService);

  readonly businessId = signal<number | null>(null);

  readonly business = computed<Business | null>(() => {
    const id = this.businessId();
    if (!id) return null;
    const all = this.auth.me()?.businesses ?? [];
    return all.find((b) => b.id === id) ?? this.auth.me()?.business ?? null;
  });

  /** Si el usuario puede gestionar ESTE negocio (admin_general o admin_local suyo). */
  readonly canManage = computed(() => this.auth.isAdminGeneral() || this.auth.isAdminLocal());

  name = signal('');
  email = signal('');
  address = signal('');
  phone = signal('');
  saving = signal(false);

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!Number.isFinite(id)) {
      this.router.navigate(['/admin/negocios']);
      return;
    }
    this.businessId.set(id);
    const biz = this.business();
    if (biz) {
      this.name.set(biz.name);
      this.email.set(biz.email ?? '');
      this.address.set(biz.address ?? '');
      this.phone.set(biz.phone ?? '');
    }
  }

  /** Refresca /auth/me tras un cambio de logo (hero). */
  onLogoChanged(): void {
    this.auth.loadMe(true).subscribe();
  }

  save(): void {
    const biz = this.business();
    if (!biz) return;
    this.saving.set(true);
    this.businessesApi
      .updateBusiness(biz.id, {
        name: this.name(),
        email: this.email() || null,
        address: this.address() || null,
        phone: this.phone() || null,
        // El plan no es editable (lo deriva la suscripción y el backend lo
        // ignora en el PATCH): se reenvía el valor vigente sin tocarlo para
        // respetar el contrato de UpdateBusinessData.
        plan: biz.plan,
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.auth.loadMe(true).subscribe();
          this.messageService.add({
            severity: 'success',
            summary: this.lang.t('biz.negocios'),
            detail: this.lang.t('biz.update_success'),
            key: 'global',
            life: 3500,
          });
          this.router.navigate(['/admin/negocios']);
        },
        error: () => {
          this.saving.set(false);
          this.messageService.add({
            severity: 'error',
            summary: this.lang.t('ui.error'),
            detail: this.lang.t('biz.update_error'),
            key: 'global',
            life: 4000,
          });
        },
      });
  }
}
