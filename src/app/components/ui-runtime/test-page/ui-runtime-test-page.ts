import { Component, inject } from '@angular/core';
import { UINode } from '../../../models/ui-node';
import { UiRuntimeStorageService } from '../../../services/core/ui-runtime-storage.service';
import { UiRuntimeShell } from '../shell/ui-runtime-shell';

const RUNTIME_ID = 'runtime-lab';

const DEFAULT_LAYOUT: UINode = {
  type: 'stack',
  props: {
    orientation: 'vertical',
    justify: 'start',
    align: 'stretch',
    gap: 12,
  },
  children: [
    {
      type: 'label',
      props: {
        text: 'My Todo List',
      },
    },
    {
      type: 'stack',
      props: {
        orientation: 'horizontal',
        justify: 'space-between',
        align: 'center',
        gap: 8,
      },
      children: [
        {
          type: 'textbox',
          props: {
            placeholder: 'New todo...',
            bindKey: 'newTodo',
          },
        },
        {
          type: 'button',
          props: {
            text: 'Add',
            action: 'append:todos:{{newTodo}}|set:newTodo:',
          },
        },
      ],
    },
    {
      type: 'stack',
      props: {
        orientation: 'vertical',
        justify: 'start',
        align: 'stretch',
        gap: 6,
      },
      children: [
        {
          type: 'stack',
          props: {
            forEach: 'todos',
            itemKey: 'todo',
            indexKey: 'i',
            orientation: 'horizontal',
            justify: 'space-between',
            align: 'center',
          },
          children: [
            {
              type: 'label',
              props: {
                text: '{{todo}}',
              },
            },
            {
              type: 'button',
              props: {
                text: 'Delete',
                action: 'removeAt:todos:{{i}}',
              },
            },
          ],
        },
      ],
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
  private readonly storage = inject(UiRuntimeStorageService);

  protected jsonInput = '';
  protected layout: UINode = DEFAULT_LAYOUT;
  protected parseError = '';
  protected readonly runtimeId = RUNTIME_ID;

  constructor() {
    const savedLayout = this.storage.loadLayout(this.runtimeId);
    this.layout = savedLayout ?? DEFAULT_LAYOUT;
    this.jsonInput = JSON.stringify(this.layout, null, 2);

    if (!savedLayout) {
      this.storage.saveLayout(this.runtimeId, this.layout);
    }
  }

  protected onJsonInput(event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.jsonInput = value;

    try {
      const parsed = JSON.parse(value) as UINode;
      this.layout = parsed;
      this.storage.saveLayout(this.runtimeId, parsed);
      this.parseError = '';
    } catch {
      this.parseError = 'Invalid JSON';
    }
  }
}
