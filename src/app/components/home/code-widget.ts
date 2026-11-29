import { Component, DestroyRef, ElementRef, ViewChild, computed, effect, inject, input, output, signal } from '@angular/core';
import { CodeAppArtifact } from '../../models/code-app';
import { CodeAppBridge } from '../../services/core/code-app-bridge';
import { CodeAppCompiler } from '../../services/core/code-app-compiler';
import { codeAppDocument } from '../../services/core/code-app-frame';
import { WidgetGlassControl } from '../../services/core/widget-glass';
import { widgetAppearance } from '../../services/core/widget-contract';
import { luminance } from '../../design/palette';

/** A widget gets its own opaque-origin sandbox and the owning app's existing storage grant. */
@Component({
  selector: 'app-code-widget',
  template: `<div class="widget-glass-layer" [class.on-light]="lightBackground()" aria-hidden="true">
      @for (control of controls(); track $index) {
        <div class="widget-glass-button" [class.widget-field]="control.kind === 'field'" [style.left.px]="control.x" [style.top.px]="control.y"
          [style.width.px]="control.width" [style.height.px]="control.height" [style.opacity]="control.disabled ? 0.45 : 1"></div>
      }
    </div><div #mount class="canvas" [class.failed]="failed()"></div>
    @if (failed()) {
      <button type="button" (click)="openApp.emit()">Open app</button>
    }`,
  styles: `:host{display:block;position:relative;width:100%;height:100%;min-height:0;overflow:hidden}
    .canvas{position:relative;z-index:1;width:100%;height:100%}.failed{display:none}
    .widget-glass-layer{position:absolute;inset:0;z-index:0;pointer-events:none}
    .widget-glass-button{position:absolute;border:0;border-radius:999px;pointer-events:none;background:rgb(255 255 255 / 6%);
      -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);
      box-shadow:inset 0 1.2px 0 rgba(181,185,202,.34),inset 0 -.9px 0 rgba(150,154,173,.42)}
    .on-light .widget-glass-button{background:rgb(0 0 0 / 56%);
      box-shadow:inset 0 0 0 1px rgb(255 255 255 / 24%),inset 0 1.2px 0 rgb(255 255 255 / 62%),inset 0 -.9px 0 rgb(255 255 255 / 42%)}
    button{width:100%;min-height:44px;border:0;border-radius:16px;color:white;background:#ffffff20;font:inherit}`,
})
export class CodeWidget {
  readonly artifact = input.required<CodeAppArtifact>();
  protected readonly lightBackground = computed(() => luminance(widgetAppearance(this.artifact().css).background) > .22);
  readonly openApp = output<void>();
  protected readonly failed = signal(false);
  protected readonly controls = signal<WidgetGlassControl[]>([]);
  private readonly bridge = inject(CodeAppBridge);
  private readonly compiler = inject(CodeAppCompiler);
  private readonly destroy = inject(DestroyRef);
  private element: HTMLDivElement | null = null;
  private close: (() => void) | null = null;
  private generation = 0;

  @ViewChild('mount') set mount(ref: ElementRef<HTMLDivElement> | undefined) {
    this.element = ref?.nativeElement ?? null;
    if (this.element) void this.render(this.artifact());
  }

  constructor() {
    effect(() => { const artifact = this.artifact(); if (this.element) void this.render(artifact); });
    this.destroy.onDestroy(() => { this.generation++; this.close?.(); });
  }

  private async render(artifact: CodeAppArtifact): Promise<void> {
    const generation = ++this.generation;
    this.close?.();
    this.close = null;
    this.element?.replaceChildren();
    this.failed.set(false);
    this.controls.set([]);
    try {
      const [runtime, valid] = await Promise.all([
        this.compiler.getReactRuntime(), this.compiler.verifyJavascript(artifact.javascript, artifact.digest),
      ]);
      if (generation !== this.generation || !this.element) return;
      if (!valid || !artifact.hasWidget) throw new Error('Widget is unavailable.');
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('title', `${artifact.manifest.title} widget`);
      frame.style.cssText = 'display:block;width:100%;height:100%;border:0;background:transparent;color-scheme:dark';
      this.close = this.bridge.attach(frame, artifact.appId, artifact.manifest, {
        ready: () => undefined,
        error: () => { if (generation === this.generation) { this.failed.set(true); this.controls.set([]); this.close?.(); frame.remove(); } },
        changed: () => undefined,
        widgetControls: controls => { if (generation === this.generation) this.controls.set(controls); },
        openApp: () => this.openApp.emit(),
      });
      frame.srcdoc = codeAppDocument(artifact, runtime, 'widget');
      this.element.replaceChildren(frame);
    } catch {
      if (generation === this.generation) this.failed.set(true);
    }
  }
}
