import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TabsModule } from 'primeng/tabs';
import { AuthService } from '@services/auth.service';
import { LanguageService } from '@services/language.service';
import { ABILITIES } from '@shared/config/abilities.config';
import { AdminDashboardComponent } from '@features/admin/dashboard/admin-dashboard.component';
import { BookingsReportComponent } from './bookings-report.component';
import { ReportFiltersStore } from './report-filters.store';
import { SalesReportComponent } from './sales-report.component';

type ReportTab = 'resumen' | 'reservas' | 'ventas';

/** Reports shell: Resumen is the former dashboard, untouched. The tab lives in `?tab=`. */
@Component({
  selector: 'bw-reports-tabs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TabsModule, AdminDashboardComponent, BookingsReportComponent, SalesReportComponent],
  providers: [ReportFiltersStore],
  templateUrl: './reports-tabs.component.html',
  styleUrl: './reports-tabs.component.scss',
})
export class ReportsTabsComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  readonly lang = inject(LanguageService);

  private readonly queryParams = toSignal(this.route.queryParamMap, { requireSync: true });

  /** The API also requires authority level 80 (general or local admin); below it, reports answer 403. */
  private readonly canSeeReports = computed(() => this.auth.isAdminGeneral() || this.auth.isAdminLocal());
  readonly canSeeBookings = computed(() => this.canSeeReports() && this.auth.hasPermission(ABILITIES.bookingsView));
  readonly canSeeSales = computed(() => this.canSeeReports() && this.auth.hasPermission(ABILITIES.salesView));

  readonly activeTab = computed<ReportTab>(() => {
    const tab = this.queryParams().get('tab');
    if (tab === 'reservas' && this.canSeeBookings()) return tab;
    if (tab === 'ventas' && this.canSeeSales()) return tab;
    return 'resumen';
  });

  /** Resumen loads on first visit and stays mounted: its filters live inside the dashboard. */
  readonly summaryVisited = linkedSignal<ReportTab, boolean>({
    source: this.activeTab,
    computation: (tab, previous) => previous?.value || tab === 'resumen',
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
