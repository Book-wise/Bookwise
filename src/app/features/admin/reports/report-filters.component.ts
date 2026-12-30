import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePickerModule } from 'primeng/datepicker';
import { SelectModule } from 'primeng/select';
import { LanguageService } from '@services/language.service';
import { ReportFiltersStore } from './report-filters.store';

@Component({
  selector: 'bw-report-filters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DatePickerModule, SelectModule],
  templateUrl: './report-filters.component.html',
  styleUrls: ['./report-common.scss', './report-filters.component.scss'],
})
export class ReportFiltersComponent {
  readonly filters = inject(ReportFiltersStore);
  readonly lang = inject(LanguageService);
}
