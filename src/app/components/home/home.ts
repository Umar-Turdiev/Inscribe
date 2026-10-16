import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MicroAppRecord } from '../../models/micro-app';
import { UINode } from '../../models/ui-node';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';
import { MobileUiService } from '../../services/core/mobile-ui';
import { UiRuntimeStorageService } from '../../services/core/ui-runtime-storage.service';

type WidgetTone = 'teal' | 'violet' | 'rose' | 'orange' | 'blue' | 'neutral';
type WidgetVariant = 'bars' | 'progress' | 'ring' | 'timer' | 'number';

interface WidgetCard {
  id: string;
  title: string;
  metric: string;
  unit: string;
  caption: string;
  tone: WidgetTone;
  solid: boolean;
  variant: WidgetVariant;
  example: boolean;
  progress: number | null;
  bars: number[];
  actions: string[];
}

const EXAMPLES: WidgetCard[] = [
  {
    id: 'example-workout', title: 'Workout tracker', metric: '12', unit: 'sessions',
    caption: '3 this week', tone: 'teal', solid: false, variant: 'bars', example: true,
    progress: 60, bars: [72, 25, 42, 78, 90, 28, 54],
    actions: ['Log workout', 'Start session', 'View history', 'Set a goal'],
  },
  {
    id: 'example-reading', title: 'Reading log', metric: '4 of 12', unit: 'books',
    caption: '33% complete', tone: 'violet', solid: true, variant: 'progress', example: true,
    progress: 33, bars: [], actions: ['Add a book', 'Set a goal', 'View reading list', 'See progress'],
  },
  {
    id: 'example-budget', title: 'Monthly budget', metric: '$240', unit: 'left',
    caption: '$560 of $800', tone: 'rose', solid: false, variant: 'ring', example: true,
    progress: 70, bars: [], actions: ['Log expense', 'View spending', 'Edit budget', 'See history'],
  },
  {
    id: 'example-focus', title: 'Focus timer', metric: '25:00', unit: '',
    caption: 'Focus session', tone: 'blue', solid: true, variant: 'timer', example: true,
    progress: 75, bars: [], actions: ['Start focus', 'Change duration', 'View sessions', 'Set a goal'],
  },
];

@Component({
  selector: 'app-home',
  imports: [],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly router = inject(Router);
  private readonly registry = inject(MicroAppRegistryService);
  private readonly storage = inject(UiRuntimeStorageService);
  protected readonly ui = inject(MobileUiService);

  protected readonly focusedId = signal<string | null>(null);
  protected readonly cards = computed(() => {
    this.registry.revision();
    const apps = this.registry.apps();
    return apps.length ? apps.map((app) => this.toCard(app)) : EXAMPLES;
  });
  protected readonly focusedCard = computed(() =>
    this.cards().find((card) => card.id === this.focusedId()) ?? null,
  );

  protected focus(card: WidgetCard): void {
    if (this.ui.arranging()) {
      return;
    }
    const nextId = this.focusedId() === card.id ? null : card.id;
    this.focusedId.set(nextId);
    this.ui.scopedAppId.set(nextId && !card.example ? nextId : null);
  }

  protected closeDrawer(): void {
    this.focusedId.set(null);
    this.ui.scopedAppId.set(null);
  }

  protected openCard(card: WidgetCard, event?: Event): void {
    event?.stopPropagation();
    if (card.example) {
      this.ui.openAssistant(null, `Build me a ${card.title.toLowerCase()} app.`);
      return;
    }
    this.focusedId.set(null);
    this.ui.scopedAppId.set(null);
    void this.router.navigate(['/app', card.id]);
  }

  protected runAction(card: WidgetCard, action: string): void {
    if (card.example) {
      this.ui.openAssistant(null, `Build me a ${card.title.toLowerCase()} app where I can ${action.toLowerCase()}.`);
      return;
    }
    if (action === 'Ask Inscribe') {
      this.ui.openAssistant(card.id);
      return;
    }
    if (action === 'Open app') this.openCard(card);
  }

  protected actionsFor(card: WidgetCard): string[] {
    return card.example ? card.actions : ['Open app', 'Ask Inscribe'];
  }

  protected move(card: WidgetCard, direction: -1 | 1): void {
    if (card.example) {
      return;
    }
    const apps = [...this.registry.apps()];
    const index = apps.findIndex((app) => app.id === card.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= apps.length) {
      return;
    }
    [apps[index], apps[target]] = [apps[target], apps[index]];
    this.registry.reorderApps(apps.map((app) => app.id));
  }

  protected remove(card: WidgetCard): void {
    if (card.example || !window.confirm(`Remove ${card.title}? Its saved data will also be deleted.`)) {
      return;
    }
    this.registry.deleteApp(card.id);
    if (this.focusedId() === card.id) {
      this.focusedId.set(null);
    }
  }

  private toCard(app: MicroAppRecord): WidgetCard {
    const layout = this.registry.getLayout(app.id);
    const state = this.storage.loadState(this.registry.runtimeIdFor(app.id));
    const config = layout?.props?.widget as Record<string, unknown> | undefined;
    const tone = this.asTone(config?.['tone'] ?? layout?.props?.theme);
    const configuredValue = this.displayText(this.resolveWidgetData(config?.['value'], state));
    const caption = this.displayText(this.resolveWidgetData(config?.['caption'], state)) ||
      this.firstLabel(layout) || 'Open to explore';
    const bars = this.asBars(this.resolveWidgetData(config?.['bars'], state));
    const progress = this.asProgress(this.resolveWidgetData(config?.['progress'], state));
    const requestedVariant = this.asVariant(config?.['variant']);
    const variant = (requestedVariant === 'bars' && !bars.length) ||
      ((requestedVariant === 'progress' || requestedVariant === 'ring') && progress === null) ||
      (requestedVariant === 'timer' && !configuredValue)
      ? 'number' : requestedVariant;
    const requestedSurface = config?.['surface'];
    return {
      id: app.id,
      title: app.title,
      metric: configuredValue || (progress !== null ? `${progress}%` : 'Ready'),
      unit: this.displayText(this.resolveWidgetData(config?.['unit'], state)),
      caption,
      tone,
      solid: requestedSurface === 'solid' || requestedSurface === 'dark' ||
        (requestedSurface !== 'gradient' && layout?.props?.fill === 'solid'),
      variant,
      example: false,
      progress,
      bars,
      actions: [],
    };
  }

  private asTone(value: unknown): WidgetTone {
    return value === 'teal' || value === 'violet' || value === 'rose' ||
      value === 'orange' || value === 'blue' ? value : 'neutral';
  }

  private asVariant(value: unknown): WidgetVariant {
    return value === 'bars' || value === 'progress' || value === 'ring' || value === 'timer' ? value : 'number';
  }

  private asProgress(value: unknown): number | null {
    const numeric = typeof value === 'number' ? value :
      typeof value === 'string' && value.trim() ? Number(value) : NaN;
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 100 ? numeric : null;
  }

  private asBars(value: unknown): number[] {
    if (!Array.isArray(value) || value.length === 0 || value.length > 7 ||
      !value.every((bar) => typeof bar === 'number' && Number.isFinite(bar) && bar >= 0 && bar <= 100)) {
      return [];
    }
    return value;
  }

  private displayText(value: unknown): string {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return typeof value === 'string' && !value.includes('{{') ? value.trim().slice(0, 48) : '';
  }

  private resolveWidgetData(value: unknown, state: Record<string, unknown>): unknown {
    if (typeof value !== 'string') return value;
    const match = value.trim().match(/^\{\{\s*state\.([\w$]+(?:\.[\w$]+)*)\s*\}\}$/);
    if (!match) return value;
    let current: unknown = state;
    for (const key of match[1].split('.')) {
      if (!current || typeof current !== 'object' || !(key in current)) return undefined;
      current = (current as Record<string, unknown>)[key];
    }
    return current;
  }

  private firstLabel(node: UINode | null): string {
    if (!node) {
      return '';
    }
    if (node.type === 'card' && typeof node.props?.title === 'string') {
      return node.props.title.slice(0, 48);
    }
    if (node.type === 'label' && typeof node.props?.text === 'string' && !node.props.text.includes('{{')) {
      return node.props.text.slice(0, 48);
    }
    for (const child of node.children ?? []) {
      const found = this.firstLabel(child);
      if (found) {
        return found;
      }
    }
    return '';
  }

}
