import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DeltaView } from './report-view.util';

/** Change against the comparison period. Renders nothing without one. */
@Component({
  selector: 'bw-report-delta',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (delta(); as d) {
      <span class="delta" [class.delta--good]="d.tone === 'good'" [class.delta--bad]="d.tone === 'bad'">{{ d.label }}</span>
    }
  `,
  styles: `
    .delta {
      padding: 0 var(--bw-space-sm);
      border-radius: var(--bw-radius-pill);
      font-weight: var(--bw-weight-semibold);
      color: var(--bw-chip-text-secondary);
      background: color-mix(in srgb, currentColor 12%, transparent);
    }
    .delta--good {
      color: var(--bw-chip-text-success);
    }
    .delta--bad {
      color: var(--bw-chip-text-danger);
    }
  `,
})
export class ReportDeltaComponent {
  readonly delta = input<DeltaView | null>(null);
}
