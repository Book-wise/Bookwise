import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TabsModule } from 'primeng/tabs';
import { AuthService } from '@services/auth.service';
import { LanguageService } from '@services/language.service';
import { ABILITIES } from '@shared/config/abilities.config';
import { AdminDashboardComponent } from '@features/admin/dashboard/admin-dashboard.component';
import { SalesReportComponent } from './sales-report.component';

type ReportTab = 'resumen' | 'reservas' | 'ventas';

/** Reports shell: Resumen is the former dashboard, untouched. The tab lives in `?tab=`. */
@Component({
  selector: 'bw-reports-tabs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TabsModule, AdminDashboardComponent, SalesReportComponent],
  templateUrl: './reports-tabs.component.html',
  styleUrl: './reports-tabs.component.scss',
})
export class ReportsTabsComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  readonly lang = inject(LanguageService);

  private readonly queryParams = toSignal(this.route.queryParamMap, { requireSync: true });

  readonly canSeeSales = computed(() => this.auth.hasPermission(ABILITIES.salesView));

  readonly activeTab = computed<ReportTab>(() => {
    const tab = this.queryParams().get('tab');
    if (tab === 'reservas') return tab;
    if (tab === 'ventas' && this.canSeeSales()) return tab;
    return 'resumen';
  });

  /** Tabs load on first visit and stay mounted, so their filters survive a switch. */
  readonly visited = linkedSignal<ReportTab, ReadonlySet<ReportTab>>({
    source: this.activeTab,
    computation: (tab, previous) => new Set([...(previous?.value ?? []), tab]),
  });

  goTo(tab: string | number | undefined): void {
    if (tab === undefined || tab === this.activeTab()) return;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tab === 'resumen' ? null : tab },
      queryParamsHandling: 'merge',
    });
  }
}
