import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

@Component({
  selector: 'app-widget-arrange-controls',
  template: `
    <div class="arrange-controls" role="group" [attr.aria-label]="'Arrange ' + title()">
      <button type="button" (click)="move.emit(-1)" [disabled]="!active() || first()" [attr.aria-label]="'Move ' + title() + ' earlier'">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7" /></svg>
      </button>
      <button type="button" (click)="move.emit(1)" [disabled]="!active() || last()" [attr.aria-label]="'Move ' + title() + ' later'">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7" /></svg>
      </button>
      <button type="button" class="remove" (click)="remove.emit()" [disabled]="!active()" [attr.aria-label]="'Remove ' + title()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7" /></svg>
      </button>
    </div>
  `,
  styleUrl: './widget-arrange-controls.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.active]': 'active()',
    '[attr.aria-hidden]': '!active()',
    '[attr.inert]': 'active() ? null : ""',
  },
})
export class WidgetArrangeControls {
  readonly active = input(false);
  readonly title = input.required<string>();
  readonly first = input(false);
  readonly last = input(false);
  readonly move = output<-1 | 1>();
  readonly remove = output<void>();
}
