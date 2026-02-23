import { Component } from '@angular/core';
import { UINode } from '../../../models/ui-node';
import { UiRuntimeShell } from '../shell/ui-runtime-shell';

const DEFAULT_LAYOUT: UINode = {
  type: 'stack',
  props: {
    orientation: 'vertical',
    justify: 'center',
    align: 'start',
  },
  children: [
    {
      type: 'label',
      props: { text: 'Workout Planner' },
    },
    {
      type: 'textbox',
      props: {
        placeholder: 'Enter exercise',
        bindKey: 'exercise',
      },
    },
    {
      type: 'button',
      props: {
        text: 'Save',
        action: 'saveWorkout',
      },
    },
  ],
};

@Component({
  selector: 'app-ui-runtime-test-page',
  imports: [UiRuntimeShell],
  templateUrl: './ui-runtime-test-page.html',
  styleUrl: './ui-runtime-test-page.scss',
})
export class UiRuntimeTestPage {
  protected jsonInput = JSON.stringify(DEFAULT_LAYOUT, null, 2);
  protected layout: UINode = DEFAULT_LAYOUT;
  protected parseError = '';

  protected onJsonInput(event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.jsonInput = value;

    try {
      const parsed = JSON.parse(value) as UINode;
      this.layout = parsed;
      this.parseError = '';
    } catch {
      this.parseError = 'Invalid JSON';
    }
  }
}
