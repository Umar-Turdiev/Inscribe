import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MicroAppRecord } from '../../models/micro-app';
import { UINode } from '../../models/ui-node';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';
import { MobileUiService } from '../../services/core/mobile-ui';
import { UiRuntimeStorageService } from '../../services/core/ui-runtime-storage.service';
import { CodeAppStore } from '../../services/core/code-app-store';
import { AppBuilderService } from '../../services/core/app-builder';
import { CodeAppArtifact } from '../../models/code-app';
import { CodeWidget } from './code-widget';
import { widgetAppearance, widgetContentInset, widgetContentBottom } from '../../services/core/widget-contract';
import { StarterAppsService } from '../../services/core/starter-apps';
import { SquircleDirective } from '../../design/squircle.directive';
import { WIDGET_RADIUS } from '../../design/materials';
import { WidgetRestyleService } from '../../services/core/widget-restyle';
import { WIDGET_GEOMETRY } from '../../design/widget-geometry';
import { FAUX_GLASS } from '../../design/faux-glass';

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
  progress: number | null;
  bars: number[];
  artifact?: CodeAppArtifact;
  contentInset?: 8 | 16;
  contentBottom?: 50 | 62;
  appearance?: { background: string; foreground: string; edge?: string };
}

@Component({
  selector: 'app-home',
  imports: [RouterLink, CodeWidget, SquircleDirective],
  templateUrl: './home.html',
  styleUrl: './home.scss',
  host: {
    '[style.--widget-top.px]': 'widgetGeometry.top',
    '[style.--widget-side.px]': 'widgetGeometry.side',
    '[style.--widget-bottom.px]': 'widgetGeometry.bottom',
    '[style.--widget-min-height.px]': 'widgetGeometry.minCardHeight',
    '[style.--arrange-glass]': 'arrangeGlass.dark',
    '[style.--arrange-edge]': 'arrangeGlass.darkEdge',
    '[style.--arrange-blur]': 'arrangeGlass.blur',
  },
})
export class Home {
  private readonly router = inject(Router);
  private readonly registry = inject(MicroAppRegistryService);
  private readonly storage = inject(UiRuntimeStorageService);
  private readonly codeStore = inject(CodeAppStore);
  protected readonly builder = inject(AppBuilderService);
  protected readonly ui = inject(MobileUiService);
  protected readonly starters = inject(StarterAppsService);
  protected readonly widgetRestyle = inject(WidgetRestyleService);
  protected readonly widgetRadius=WIDGET_RADIUS;
  protected readonly widgetGeometry = WIDGET_GEOMETRY;
  protected readonly arrangeGlass = FAUX_GLASS;

  protected readonly focusedId = signal<string | null>(null);
  protected readonly buildBanner = computed(() =>
    this.builder.status().phase === 'building' ||
    (this.builder.status().phase === 'done' && !!this.builder.finishedAppId()) ||
    (this.builder.status().phase === 'error' && !!this.builder.pendingAppId()),
  );
  private readonly recordCounts = signal<Record<string, number | null>>({});
  private readonly recordCollections = signal<Record<string, number>>({});
  private readonly artifacts = signal<Record<string, CodeAppArtifact>>({});
  protected readonly cards = computed(() => {
    this.registry.revision();
    const apps = this.registry.apps();
    return apps.map((app) => this.toCard(app));
  });
  protected readonly focusedCard = computed(() =>
    this.cards().find((card) => card.id === this.focusedId()) ?? null,
  );

  protected openBuild(): void {
    const finished = this.builder.finishedAppId();
    if (this.builder.status().phase === 'done' && finished) {
      void this.builder.openFinishedApp();
    } else {
      const id = this.builder.pendingAppId();
      if (id) void this.router.navigate(['/app', id]);
    }
  }

  constructor() {
    void this.starters.ensureInstalled().then(() => {
      if (!this.starters.error() && this.builder.status().phase !== 'building') void this.widgetRestyle.applyOnce();
    });
    effect(() => {
      this.registry.revision();
      for (const app of this.registry.apps()) {
        if (app.runtimeKind !== 'react-v1') continue;
        void this.registry.getCodeArtifact(app.id).then((artifact) => {
          if (artifact) this.artifacts.update((items) => ({ ...items, [app.id]: artifact }));
          const collections = artifact?.manifest.collections.length ?? 0;
          this.recordCollections.update((counts) => ({ ...counts, [app.id]: collections }));
          return collections ? this.codeStore.countAppRecords(app.id) : undefined;
        }).then((count) => {
          if (count !== undefined) this.recordCounts.update((counts) => ({ ...counts, [app.id]: count }));
        }).catch(() => {
          this.recordCounts.update((counts) => ({ ...counts, [app.id]: null }));
        });
      }
    });
  }

  protected focus(card: WidgetCard): void {
    if (this.ui.arranging()) {
      return;
    }
    const nextId = this.focusedId() === card.id ? null : card.id;
    if (nextId) this.ui.rememberApp(nextId, 'widget');
    this.focusedId.set(nextId);
    this.ui.scopedAppId.set(nextId ? nextId : null);
  }

  protected closeDrawer(): void {
    this.focusedId.set(null);
    this.ui.scopedAppId.set(null);
  }

  protected openCard(card: WidgetCard, event?: Event): void {
    event?.stopPropagation();
    this.focusedId.set(null);
    this.ui.scopedAppId.set(null);
    void this.router.navigate(['/app', card.id]);
  }

  protected openCardBackground(card: WidgetCard, event: MouseEvent): void {
    if (this.ui.arranging() || !(event.target instanceof Element) ||
        event.target.closest('button,input,textarea,select,a,label,[role="button"],[role="slider"],[contenteditable]')) return;
    this.openCard(card,event);
  }

  protected runAction(card: WidgetCard, action: string): void {
    if (action === 'Ask Inscribe') {
      this.closeDrawer();
      this.ui.openAssistant(card.id);
      return;
    }
    if (action === 'Create widget') {
      this.closeDrawer();
      this.ui.openAssistant(card.id, 'Add a useful home widget for this app. Show real saved information and include a quick interaction only if it helps. Keep the full app and all its existing data and design unchanged.');
      return;
    }
    if (action === 'Open app') this.openCard(card);
  }

  protected actionsFor(card: WidgetCard): string[] {
    return ['Open app', 'Ask Inscribe',
      ...(!card.artifact?.hasWidget && card.artifact ? ['Create widget'] : [])];
  }

  protected move(card: WidgetCard, direction: -1 | 1): void {
    const apps = [...this.registry.apps()];
    const index = apps.findIndex((app) => app.id === card.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= apps.length) {
      return;
    }
    [apps[index], apps[target]] = [apps[target], apps[index]];
    this.registry.reorderApps(apps.map((app) => app.id));
  }

  protected async remove(card: WidgetCard): Promise<void> {
    if (!window.confirm(`Remove ${card.title}? Its saved data will also be deleted.`)) {
      return;
    }
    try {
      await this.registry.deleteApp(card.id);
    } catch {
      window.alert('Could not remove this app. Please try again.');
      return;
    }
    if (this.focusedId() === card.id) {
      this.focusedId.set(null);
    }
  }

  private toCard(app: MicroAppRecord): WidgetCard {
    if (app.runtimeKind === 'react-v1') {
      const count = this.recordCounts()[app.id];
      const hasCollections = (app.collectionCount ?? this.recordCollections()[app.id] ?? 0) > 0;
      return {
        id: app.id, title: app.title,
        metric: count === null ? '—' : hasCollections && count !== undefined ? String(count) : 'Ready',
        unit: hasCollections && typeof count === 'number' ? (count === 1 ? 'item' : 'items') : '',
        caption: count === null ? 'Summary unavailable' : app.widget?.caption || 'Open app',
        tone: this.asTone(app.widget?.tone), solid: app.widget?.surface === 'solid',
        variant: 'number', progress: null, bars: [],
        artifact: this.artifacts()[app.id],
        contentInset: this.artifacts()[app.id]?.hasWidget ? widgetContentInset(this.artifacts()[app.id].css) : undefined,
        contentBottom: this.artifacts()[app.id]?.hasWidget ? widgetContentBottom(this.artifacts()[app.id].css) : undefined,
        appearance: this.artifacts()[app.id]?.hasWidget ? widgetAppearance(this.artifacts()[app.id].css) : undefined,
      };
    }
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
      progress,
      bars,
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
