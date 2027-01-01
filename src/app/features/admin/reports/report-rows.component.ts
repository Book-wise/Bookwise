import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReportDeltaComponent } from './report-delta.component';
import { ReportRow } from './report-view.util';

/** Breakdown list: one bar per row, all on the same scale. */
@Component({
  selector: 'bw-report-rows',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReportDeltaComponent],
  template: `
    <ul class="rows">
      @for (row of rows(); track row.id) {
        <li class="row">
          <span class="row__label">{{ row.label }}</span>
          <span class="row__value">{{ row.value }}</span>
          <span class="row__detail">{{ row.detail }}</span>
          <span class="row__bar" aria-hidden="true"
            ><i [style.width.%]="row.share" [style.background]="row.color ? 'var(' + row.color + ')' : null"></i
          ></span>
          <bw-report-delta class="row__delta" [delta]="row.delta" />
        </li>
      }
    </ul>
  `,
  styleUrl: './report-rows.component.scss',
})
export class ReportRowsComponent {
  readonly rows = input.required<ReportRow[]>();
}
