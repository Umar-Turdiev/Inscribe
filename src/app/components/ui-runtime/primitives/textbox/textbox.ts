import { Component, Input, inject } from '@angular/core';
import { UiEventsService } from '../../../../services/core/ui-events.service';

@Component({
  selector: 'app-textbox',
  imports: [],
  templateUrl: './textbox.html',
  styleUrl: './textbox.scss',
})
export class Textbox {
  private readonly uiEvents = inject(UiEventsService);

  @Input() placeholder = '';
  @Input() value = '';
  @Input() bindKey = '';

  protected onInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.uiEvents.events$.next({
      type: 'input',
      key: this.bindKey,
      value: target.value,
    });
  }
}
