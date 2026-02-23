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

interface LayoutValidationIssue {
  path: string;
  message: string;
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

interface F1Race {
  round: number;
  name: string;
  venue: string;
  isoAt: string;
  sprint?: boolean;
}

const F1_2026_RACES: F1Race[] = [
  { round: 1, name: 'Australian Grand Prix', venue: 'Melbourne', isoAt: '2026-03-08T05:00:00Z' },
  { round: 2, name: 'Chinese Grand Prix', venue: 'Shanghai', isoAt: '2026-03-15T07:00:00Z', sprint: true },
  { round: 3, name: 'Japanese Grand Prix', venue: 'Suzuka', isoAt: '2026-03-29T05:00:00Z' },
  { round: 4, name: 'Bahrain Grand Prix', venue: 'Sakhir', isoAt: '2026-04-12T15:00:00Z' },
  { round: 5, name: 'Saudi Arabian Grand Prix', venue: 'Jeddah', isoAt: '2026-04-19T17:00:00Z' },
  { round: 6, name: 'Miami Grand Prix', venue: 'Miami', isoAt: '2026-05-03T19:00:00Z', sprint: true },
  { round: 7, name: 'Canadian Grand Prix', venue: 'Montreal', isoAt: '2026-05-24T18:00:00Z', sprint: true },
  { round: 8, name: 'Monaco Grand Prix', venue: 'Monaco', isoAt: '2026-06-07T13:00:00Z' },
  { round: 9, name: 'Barcelona-Catalunya GP', venue: 'Barcelona', isoAt: '2026-06-14T13:00:00Z' },
  { round: 10, name: 'Austrian Grand Prix', venue: 'Spielberg', isoAt: '2026-06-28T13:00:00Z' },
  { round: 11, name: 'British Grand Prix', venue: 'Silverstone', isoAt: '2026-07-05T14:00:00Z', sprint: true },
  { round: 12, name: 'Belgian Grand Prix', venue: 'Spa-Francorchamps', isoAt: '2026-07-19T13:00:00Z' },
  { round: 13, name: 'Hungarian Grand Prix', venue: 'Budapest', isoAt: '2026-07-26T13:00:00Z' },
  { round: 14, name: 'Dutch Grand Prix', venue: 'Zandvoort', isoAt: '2026-08-23T13:00:00Z', sprint: true },
  { round: 15, name: 'Italian Grand Prix', venue: 'Monza', isoAt: '2026-09-06T13:00:00Z' },
  { round: 16, name: 'Spanish Grand Prix', venue: 'Madrid', isoAt: '2026-09-13T13:00:00Z' },
  { round: 17, name: 'Azerbaijan Grand Prix', venue: 'Baku', isoAt: '2026-09-26T12:00:00Z' },
  { round: 18, name: 'Singapore Grand Prix', venue: 'Singapore', isoAt: '2026-10-11T12:00:00Z', sprint: true },
  { round: 19, name: 'United States Grand Prix', venue: 'Austin', isoAt: '2026-10-25T19:00:00Z' },
  { round: 20, name: 'Mexico City Grand Prix', venue: 'Mexico City', isoAt: '2026-11-01T20:00:00Z' },
  { round: 21, name: 'Sao Paulo Grand Prix', venue: 'Sao Paulo', isoAt: '2026-11-08T17:00:00Z' },
  { round: 22, name: 'Las Vegas Grand Prix', venue: 'Las Vegas', isoAt: '2026-11-21T06:00:00Z' },
  { round: 23, name: 'Qatar Grand Prix', venue: 'Lusail', isoAt: '2026-11-29T16:00:00Z' },
  { round: 24, name: 'Abu Dhabi Grand Prix', venue: 'Yas Marina', isoAt: '2026-12-06T13:00:00Z' },
];

function raceVarKey(race: F1Race): string {
  return `r${race.round}`;
}

function chunkRaces<T>(items: T[], chunkSize: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    rows.push(items.slice(i, i + chunkSize));
  }
  return rows;
}

function buildF1CountdownLayout(): UINode {
  return {
    type: 'stack',
    initialState: {
      races: F1_2026_RACES.map((race) => ({
        ...race,
        displayName: race.sprint ? `${race.name} (Sprint)` : race.name,
      })),
    },
    derivations: ['derive:vars.nowMs:now()'],
    props: {
      orientation: 'vertical',
      justify: 'start',
      align: 'stretch',
      gap: 12,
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
              forEach: 'state.races',
              itemKey: 'race',
              indexKey: 'i',
              orientation: 'horizontal',
              justify: 'start',
              align: 'stretch',
              gap: 10,
            },
            children: [
              {
                type: 'card',
                props: {
                  title: 'Round {{race.round}}',
                  padding: 12,
                  grow: true,
                  tone: 'blue',
                  fill: 'soft',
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
                        type: 'label',
                        props: {
                          text: '{{race.displayName}}',
                        },
                      },
                      {
                        type: 'label',
                        props: {
                          text: '{{race.venue}}',
                          tone: 'neutral',
                        },
                      },
                      {
                        type: 'label',
                        props: {
                          text: '{{format:datetime(race.isoAt)}}',
                          tone: 'neutral',
                        },
                      },
                      {
                        type: 'label',
                        props: {
                          text: 'Status: {{timeEvent(race.isoAt,Completed,Upcoming)}}',
                          tone: 'blue',
                        },
                      },
                      {
                        type: 'label',
                        props: {
                          text: 'T- {{format:duration(countdown(race.isoAt))}}',
                          tone: 'orange',
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

const EXPENSE_LAYOUT: UINode = buildF1CountdownLayout();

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
  { id: 'expense', label: 'F1 2026 Countdown', layout: EXPENSE_LAYOUT },
  { id: 'finance', label: 'Finance Cockpit', layout: FINANCE_LAYOUT },
  { id: 'llm-test-app', label: 'LLM Test App', layout: LLM_TEST_APP_LAYOUT },
];

const PRESET_LAYOUT_VERSION: Record<PresetId, number> = {
  todo: 1,
  expense: 11,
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

  protected onClearSlot(): void {
    this.storage.clearRuntime(this.activeRuntimeId);
    this.clearLayoutVersion(this.activeRuntimeId);
    this.loadSelection();
  }

  protected onJsonInput(event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.jsonInput = value;

    try {
      const parsed = JSON.parse(value) as UINode;
      const issues = this.validateLayout(parsed);
      if (issues.length > 0) {
        this.parseError = issues.map((issue) => `${issue.path}: ${issue.message}`).join(' | ');
        return;
      }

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

    const issues = this.validateLayout(this.layout);
    if (issues.length > 0) {
      this.layout = this.cloneLayout(selectedPreset.layout);
      this.storage.saveLayout(this.activeRuntimeId, this.layout);
      this.saveLayoutVersion(this.activeRuntimeId, targetVersion);
      this.parseError = issues.map((issue) => `${issue.path}: ${issue.message}`).join(' | ');
    } else {
      this.parseError = '';
    }

    this.jsonInput = JSON.stringify(this.layout, null, 2);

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

  private clearLayoutVersion(runtimeId: string): void {
    try {
      localStorage.removeItem(this.layoutVersionKey(runtimeId));
    } catch {
      // Ignore storage failures for MVP
    }
  }

  private validateLayout(layout: UINode): LayoutValidationIssue[] {
    const issues: LayoutValidationIssue[] = [];
    const allowedTypes = new Set(['stack', 'card', 'label', 'textbox', 'button']);

    if (!layout || typeof layout !== 'object') {
      return [{ path: '$', message: 'Layout must be an object.' }];
    }

    if (layout.derivations && !Array.isArray(layout.derivations)) {
      issues.push({ path: '$.derivations', message: 'derivations must be an array of strings.' });
    } else if (Array.isArray(layout.derivations)) {
      layout.derivations.forEach((row, i) => {
        if (typeof row !== 'string') {
          issues.push({ path: `$.derivations[${i}]`, message: 'Each derivation must be a string.' });
        }
      });
    }

    const walk = (node: unknown, path: string): void => {
      if (!node || typeof node !== 'object') {
        issues.push({ path, message: 'Node must be an object.' });
        return;
      }

      const current = node as Record<string, unknown>;
      const type = current['type'];
      const props = (current['props'] ?? {}) as Record<string, unknown>;
      const children = current['children'];

      if (typeof type !== 'string' || !allowedTypes.has(type)) {
        issues.push({
          path: `${path}.type`,
          message: 'type must be one of stack|card|label|textbox|button.',
        });
      }

      // Common LLM mistake: putting forEach/itemKey/indexKey at node root.
      ['forEach', 'itemKey', 'indexKey'].forEach((key) => {
        if (key in current) {
          issues.push({
            path: `${path}.${key}`,
            message: `${key} must be inside props, not at node root.`,
          });
        }
      });

      if (type === 'stack') {
        const forEach = props['forEach'];
        if (forEach !== undefined && typeof forEach !== 'string') {
          issues.push({
            path: `${path}.props.forEach`,
            message: 'forEach must be a string path.',
          });
        }

        if (forEach !== undefined) {
          const itemKey = props['itemKey'];
          const indexKey = props['indexKey'];
          if (itemKey !== undefined && !this.isIdentifier(itemKey)) {
            issues.push({
              path: `${path}.props.itemKey`,
              message: 'itemKey must be an identifier like "item" or "race" (no dots).',
            });
          }
          if (indexKey !== undefined && !this.isIdentifier(indexKey)) {
            issues.push({
              path: `${path}.props.indexKey`,
              message: 'indexKey must be an identifier like "i" or "idx" (no dots).',
            });
          }
        }
      } else if ('forEach' in props || 'itemKey' in props || 'indexKey' in props) {
        issues.push({
          path: `${path}.props`,
          message: 'forEach/itemKey/indexKey are only valid on stack nodes.',
        });
      }

      if (type === 'card' && Array.isArray(children) && children.length > 1) {
        issues.push({
          path: `${path}.children`,
          message: 'card should have exactly one direct child; wrap multiple elements in a stack.',
        });
      }

      if (children !== undefined && !Array.isArray(children)) {
        issues.push({ path: `${path}.children`, message: 'children must be an array.' });
        return;
      }

      if (Array.isArray(children)) {
        children.forEach((child, i) => walk(child, `${path}.children[${i}]`));
      }
    };

    walk(layout, '$');
    return issues;
  }

  private isIdentifier(value: unknown): boolean {
    return typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value);
  }
}
