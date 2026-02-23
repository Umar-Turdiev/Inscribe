import { Component, Input, inject } from '@angular/core';
import { UiEventsService } from '../../../../services/core/ui-events.service';

@Component({
  selector: 'app-button',
  imports: [],
  templateUrl: './button.html',
  styleUrl: './button.scss',
})
export class Button {
  private readonly uiEvents = inject(UiEventsService);

  @Input() text = 'Button';
  @Input() action = '';

  protected onClick(): void {
    this.uiEvents.events$.next({
      type: 'action',
      action: this.action,
    });
  }
}
