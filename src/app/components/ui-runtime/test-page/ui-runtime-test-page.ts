import { Component, inject } from '@angular/core';
import { UINode } from '../../../models/ui-node';
import { UiRuntimeStorageService } from '../../../services/core/ui-runtime-storage.service';
import { UiRuntimeShell } from '../shell/ui-runtime-shell';

const STORAGE_NAMESPACE = 'runtime-lab';
const LAB_SELECTION_KEY = 'intentos.ui-runtime.runtime-lab.selection';
const LAYOUT_VERSION_KEY_PREFIX = 'intentos.ui-runtime.runtime-lab.layout-version';

type PresetId = 'todo' | 'expense' | 'finance' | 'llm-test-app';
type StorageSlotId = 'default' | 'slot-a' | 'slot-b';

interface RuntimePreset {
  id: PresetId;
  label: string;
  layout: UINode;
}

const TODO_LAYOUT: UINode = {
  type: 'stack',
  derivations: ['derive:vars.todoCount:count(state.todos)'],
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
        text: 'My Todo List ({{vars.todoCount}})',
      },
    },
    {
      type: 'card',
      props: {
        title: 'Add Todo',
        padding: 12,
      },
      children: [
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
                bindKey: 'state.newTodo',
              },
            },
            {
              type: 'button',
              props: {
                text: 'Add',
                action: 'append:state.todos:{{state.newTodo}}|set:state.newTodo:',
              },
            },
          ],
        },
      ],
    },
    {
      type: 'card',
      props: {
        title: 'Items',
        padding: 12,
      },
      children: [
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
                forEach: 'state.todos',
                itemKey: 'todo',
                indexKey: 'i',
                orientation: 'horizontal',
                justify: 'space-between',
                align: 'center',
                gap: 8,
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
                    action: 'removeAt:state.todos:{{i}}',
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const EXPENSE_LAYOUT: UINode = {
  type: 'stack',
  derivations: [
    'derive:vars.amounts:map(state.expenses,amount)',
    'derive:vars.total:sum(vars.amounts)',
    'derive:vars.count:count(state.expenses)',
    'derive:vars.avg:avg(vars.amounts)',
  ],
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
        text: 'Expense Tracker',
      },
    },
    {
      type: 'stack',
      props: {
        orientation: 'horizontal',
        justify: 'start',
        align: 'stretch',
        gap: 10,
      },
      children: [
        {
          type: 'card',
          props: {
            title: 'Total Spent',
            padding: 12,
            grow: true,
            tone: 'orange',
            fill: 'gradient-sun',
          },
          children: [
            {
              type: 'label',
              props: {
                text: '{{format:currency(vars.total,USD)}}',
              },
            },
          ],
        },
        {
          type: 'card',
          props: {
            title: 'Avg Spent',
            padding: 12,
            grow: true,
          },
          children: [
            {
              type: 'label',
              props: {
                text: '{{format:currency(vars.avg,USD)}}',
              },
            },
          ],
        },
      ],
    },
    {
      type: 'card',
      props: {
        title: 'Add Expense',
        padding: 12,
      },
      children: [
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
                placeholder: 'Title (e.g. Groceries)',
                bindKey: 'state.newExpenseTitle',
              },
            },
            {
              type: 'textbox',
              props: {
                placeholder: 'New amount (e.g. 42.5)',
                bindKey: 'state.newExpense',
              },
            },
            {
              type: 'button',
              props: {
                text: 'Add',
                action:
                  'append:state.expenses:obj(title={{state.newExpenseTitle}},amount={{state.newExpense}})|set:state.newExpenseTitle:|set:state.newExpense:',
              },
            },
          ],
        },
      ],
    },
    {
      type: 'card',
      props: {
        title: 'Entries',
        padding: 12,
      },
      children: [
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
                forEach: 'state.expenses',
                itemKey: 'expense',
                indexKey: 'i',
                orientation: 'horizontal',
                justify: 'space-between',
                align: 'center',
                gap: 8,
              },
              children: [
                {
                  type: 'label',
                  props: {
                    text: 'Expense #{{i}}: {{expense.title}} - {{format:currency(expense.amount,USD)}}',
                  },
                },
                {
                  type: 'button',
                  props: {
                    text: 'Delete',
                    action: 'removeAt:state.expenses:{{i}}',
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const FINANCE_LAYOUT: UINode = {
  type: 'stack',
  derivations: [
    'derive:vars.amounts:map(state.expenses,amount)',
    'derive:vars.total:sum(vars.amounts)',
    'derive:vars.count:count(state.expenses)',
    'derive:vars.avg:avg(vars.amounts)',
    'derive:vars.food:filter(state.expenses,category,Food)',
    'derive:vars.foodAmounts:map(vars.food,amount)',
    'derive:vars.foodTotal:sum(vars.foodAmounts)',
    'derive:vars.transport:filter(state.expenses,category,Transport)',
    'derive:vars.transportAmounts:map(vars.transport,amount)',
    'derive:vars.transportTotal:sum(vars.transportAmounts)',
    'derive:vars.other:filter(state.expenses,category,Other)',
    'derive:vars.otherAmounts:map(vars.other,amount)',
    'derive:vars.otherTotal:sum(vars.otherAmounts)',
    'derive:vars.budget:add(state.monthlyBudget,0)',
    'derive:vars.remaining:sub(vars.budget,vars.total)',
  ],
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
        text: 'Finance Cockpit',
      },
    },
    {
      type: 'stack',
      props: {
        orientation: 'horizontal',
        justify: 'start',
        align: 'stretch',
        gap: 10,
      },
      children: [
        {
          type: 'card',
          props: {
            title: 'Total Spent',
            padding: 12,
            grow: true,
          },
          children: [
            {
              type: 'label',
              props: {
                text: '{{format:currency(vars.total,USD)}}',
              },
            },
          ],
        },
        {
          type: 'card',
          props: {
            title: 'Average Spend',
            padding: 12,
            grow: true,
            tone: 'blue',
            fill: 'gradient-ocean',
          },
          children: [
            {
              type: 'label',
              props: {
                text: '{{format:currency(vars.avg,USD)}}',
              },
            },
          ],
        },
        {
          type: 'card',
          props: {
            title: 'Transactions',
            padding: 12,
            grow: true,
            tone: 'violet',
            fill: 'gradient-dusk',
          },
          children: [
            {
              type: 'label',
              props: {
                text: '{{vars.count}}',
              },
            },
          ],
        },
      ],
    },
    {
      type: 'card',
      props: {
        title: 'Budget',
        padding: 12,
        tone: 'teal',
        fill: 'soft',
      },
      children: [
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
                placeholder: 'Monthly budget',
                bindKey: 'state.monthlyBudget',
              },
            },
            {
              type: 'label',
              props: {
                text: 'Remaining: {{format:currency(vars.remaining,USD)}}',
              },
            },
          ],
        },
      ],
    },
    {
      type: 'card',
      props: {
        title: 'Category Breakdown',
        padding: 12,
        tone: 'neutral',
        fill: 'solid',
      },
      children: [
        {
          type: 'stack',
          props: {
            orientation: 'horizontal',
            justify: 'start',
            align: 'stretch',
            gap: 10,
          },
          children: [
            {
              type: 'card',
              props: {
                title: 'Food',
                padding: 10,
                grow: true,
                tone: 'orange',
                fill: 'soft',
              },
              children: [
                {
                  type: 'label',
                  props: {
                    text: '{{format:currency(vars.foodTotal,USD)}}',
                  },
                },
              ],
            },
            {
              type: 'card',
              props: {
                title: 'Transport',
                padding: 10,
                grow: true,
                tone: 'blue',
                fill: 'soft',
              },
              children: [
                {
                  type: 'label',
                  props: {
                    text: '{{format:currency(vars.transportTotal,USD)}}',
                  },
                },
              ],
            },
            {
              type: 'card',
              props: {
                title: 'Other',
                padding: 10,
                grow: true,
                tone: 'violet',
                fill: 'soft',
              },
              children: [
                {
                  type: 'label',
                  props: {
                    text: '{{format:currency(vars.otherTotal,USD)}}',
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: 'card',
      props: {
        title: 'Quick Add Expense',
        padding: 12,
        tone: 'teal',
        fill: 'solid',
      },
      children: [
        {
          type: 'stack',
          props: {
            orientation: 'vertical',
            justify: 'start',
            align: 'stretch',
            gap: 10,
          },
          children: [
            {
              type: 'stack',
              props: {
                orientation: 'horizontal',
                justify: 'start',
                align: 'center',
                gap: 8,
              },
              children: [
                {
                  type: 'textbox',
                  props: {
                    placeholder: 'Title',
                    bindKey: 'state.newExpenseTitle',
                  },
                },
                {
                  type: 'textbox',
                  props: {
                    placeholder: 'Amount',
                    bindKey: 'state.newExpenseAmount',
                  },
                },
                {
                  type: 'textbox',
                  props: {
                    placeholder: 'Category',
                    bindKey: 'state.newExpenseCategory',
                  },
                },
              ],
            },
            {
              type: 'stack',
              props: {
                orientation: 'horizontal',
                justify: 'start',
                align: 'center',
                gap: 8,
              },
              children: [
                {
                  type: 'button',
                  props: {
                    text: 'Food',
                    action: 'set:state.newExpenseCategory:Food',
                    tone: 'orange',
                    fill: 'gradient-sun',
                  },
                },
                {
                  type: 'button',
                  props: {
                    text: 'Transport',
                    action: 'set:state.newExpenseCategory:Transport',
                    tone: 'blue',
                    fill: 'gradient-ocean',
                  },
                },
                {
                  type: 'button',
                  props: {
                    text: 'Other',
                    action: 'set:state.newExpenseCategory:Other',
                    tone: 'violet',
                    fill: 'gradient-dusk',
                  },
                },
                {
                  type: 'label',
                  props: {
                    text: 'Selected: {{state.newExpenseCategory}}',
                  },
                },
              ],
            },
            {
              type: 'button',
              props: {
                text: 'Add Expense',
                action:
                  'append:state.expenses:obj(title={{state.newExpenseTitle}},amount={{state.newExpenseAmount}},category={{state.newExpenseCategory}})|set:state.newExpenseTitle:|set:state.newExpenseAmount:',
                tone: 'teal',
                fill: 'gradient-mint',
              },
            },
          ],
        },
      ],
    },
    {
      type: 'card',
      props: {
        title: 'Recent Transactions',
        padding: 12,
        tone: 'neutral',
        fill: 'solid',
      },
      children: [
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
                forEach: 'state.expenses',
                itemKey: 'expense',
                indexKey: 'i',
                orientation: 'horizontal',
                justify: 'space-between',
                align: 'center',
                gap: 8,
              },
              children: [
                {
                  type: 'label',
                  props: {
                    text: '{{expense.title}} ({{expense.category}}) - {{format:currency(expense.amount,USD)}}',
                  },
                },
                {
                  type: 'button',
                  props: {
                    text: 'Delete',
                    action: 'removeAt:state.expenses:{{i}}',
                    tone: 'rose',
                    fill: 'soft',
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const LLM_TEST_APP_LAYOUT: UINode = {
  type: 'stack',
  derivations: ['derive:vars.itemCount:count(state.items)'],
  props: {
    orientation: 'vertical',
    justify: 'start',
    align: 'stretch',
    gap: 12,
  },
  children: [
    {
      type: 'card',
      props: {
        title: 'LLM Test App',
        padding: 12,
        tone: 'violet',
        fill: 'gradient-dusk',
      },
      children: [
        {
          type: 'stack',
          props: {
            orientation: 'vertical',
            justify: 'start',
            align: 'stretch',
            gap: 8,
          },
          children: [
            {
              type: 'label',
              props: {
                text: 'Paste generated JSON into the editor on the left and iterate quickly.',
              },
            },
            {
              type: 'label',
              props: {
                text: 'Current items: {{vars.itemCount}}',
              },
            },
          ],
        },
      ],
    },
    {
      type: 'card',
      props: {
        title: 'Starter Interaction',
        padding: 12,
      },
      children: [
        {
          type: 'stack',
          props: {
            orientation: 'horizontal',
            justify: 'start',
            align: 'center',
            gap: 8,
          },
          children: [
            {
              type: 'textbox',
              props: {
                placeholder: 'New item...',
                bindKey: 'state.newItem',
              },
            },
            {
              type: 'button',
              props: {
                text: 'Add',
                action: 'append:state.items:{{state.newItem}}|set:state.newItem:',
                tone: 'teal',
                fill: 'gradient-mint',
              },
            },
          ],
        },
      ],
    },
    {
      type: 'card',
      props: {
        title: 'Items',
        padding: 12,
      },
      children: [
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
                forEach: 'state.items',
                itemKey: 'item',
                indexKey: 'i',
                orientation: 'horizontal',
                justify: 'space-between',
                align: 'center',
                gap: 8,
              },
              children: [
                {
                  type: 'label',
                  props: {
                    text: '{{item}}',
                  },
                },
                {
                  type: 'button',
                  props: {
                    text: 'Delete',
                    action: 'removeAt:state.items:{{i}}',
                    tone: 'rose',
                    fill: 'soft',
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const PRESETS: RuntimePreset[] = [
  { id: 'todo', label: 'Todo', layout: TODO_LAYOUT },
  { id: 'expense', label: 'Expense', layout: EXPENSE_LAYOUT },
  { id: 'finance', label: 'Finance Cockpit', layout: FINANCE_LAYOUT },
  { id: 'llm-test-app', label: 'LLM Test App', layout: LLM_TEST_APP_LAYOUT },
];

const PRESET_LAYOUT_VERSION: Record<PresetId, number> = {
  todo: 1,
  expense: 6,
  finance: 4,
  'llm-test-app': 1,
};

const STORAGE_SLOTS: Array<{ id: StorageSlotId; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'slot-a', label: 'Slot A' },
  { id: 'slot-b', label: 'Slot B' },
];

@Component({
  selector: 'app-ui-runtime-test-page',
  imports: [UiRuntimeShell],
  templateUrl: './ui-runtime-test-page.html',
  styleUrl: './ui-runtime-test-page.scss',
})
export class UiRuntimeTestPage {
  private readonly storage = inject(UiRuntimeStorageService);

  protected jsonInput = '';
  protected layout: UINode = TODO_LAYOUT;
  protected parseError = '';
  protected activeRuntimeId = '';

  protected readonly presets = PRESETS;
  protected readonly storageSlots = STORAGE_SLOTS;
  protected selectedPresetId: PresetId = 'todo';
  protected selectedStorageSlotId: StorageSlotId = 'default';

  constructor() {
    this.restoreSelection();
    this.loadSelection();
  }

  protected onPresetChange(event: Event): void {
    this.selectedPresetId = (event.target as HTMLSelectElement).value as PresetId;
    this.persistSelection();
    this.loadSelection();
  }

  protected onStorageSlotChange(event: Event): void {
    this.selectedStorageSlotId = (event.target as HTMLSelectElement).value as StorageSlotId;
    this.persistSelection();
    this.loadSelection();
  }

  protected onJsonInput(event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.jsonInput = value;

    try {
      const parsed = JSON.parse(value) as UINode;
      this.layout = parsed;
      this.storage.saveLayout(this.activeRuntimeId, parsed);
      this.parseError = '';
    } catch {
      this.parseError = 'Invalid JSON';
    }
  }

  private loadSelection(): void {
    this.activeRuntimeId = `${STORAGE_NAMESPACE}:${this.selectedPresetId}:${this.selectedStorageSlotId}`;

    const selectedPreset =
      this.presets.find((preset) => preset.id === this.selectedPresetId) ?? this.presets[0];
    const savedLayout = this.storage.loadLayout(this.activeRuntimeId);
    const targetVersion = PRESET_LAYOUT_VERSION[this.selectedPresetId] ?? 1;
    const currentVersion = this.loadLayoutVersion(this.activeRuntimeId);
    const shouldReseed = !savedLayout || currentVersion < targetVersion;

    this.layout = shouldReseed ? this.cloneLayout(selectedPreset.layout) : savedLayout;
    this.jsonInput = JSON.stringify(this.layout, null, 2);
    this.parseError = '';

    if (shouldReseed) {
      this.storage.saveLayout(this.activeRuntimeId, this.layout);
      this.saveLayoutVersion(this.activeRuntimeId, targetVersion);
    }
  }

  private cloneLayout(layout: UINode): UINode {
    return JSON.parse(JSON.stringify(layout)) as UINode;
  }

  private persistSelection(): void {
    try {
      localStorage.setItem(
        LAB_SELECTION_KEY,
        JSON.stringify({
          presetId: this.selectedPresetId,
          storageSlotId: this.selectedStorageSlotId,
        }),
      );
    } catch {
      // Ignore storage failures for MVP
    }
  }

  private restoreSelection(): void {
    try {
      const raw = localStorage.getItem(LAB_SELECTION_KEY);
      if (!raw) {
        return;
      }

      const parsed = JSON.parse(raw) as {
        presetId?: PresetId;
        storageSlotId?: StorageSlotId;
      };

      if (parsed.presetId && this.presets.some((preset) => preset.id === parsed.presetId)) {
        this.selectedPresetId = parsed.presetId;
      }

      if (
        parsed.storageSlotId &&
        this.storageSlots.some((slot) => slot.id === parsed.storageSlotId)
      ) {
        this.selectedStorageSlotId = parsed.storageSlotId;
      }
    } catch {
      // Ignore malformed preference data
    }
  }

  private layoutVersionKey(runtimeId: string): string {
    return `${LAYOUT_VERSION_KEY_PREFIX}.${runtimeId}`;
  }

  private loadLayoutVersion(runtimeId: string): number {
    try {
      const raw = localStorage.getItem(this.layoutVersionKey(runtimeId));
      if (!raw) {
        return 0;
      }
      const parsed = Number(raw);
      return Number.isInteger(parsed) ? parsed : 0;
    } catch {
      return 0;
    }
  }

  private saveLayoutVersion(runtimeId: string, version: number): void {
    try {
      localStorage.setItem(this.layoutVersionKey(runtimeId), String(version));
    } catch {
      // Ignore storage failures for MVP
    }
  }
}
