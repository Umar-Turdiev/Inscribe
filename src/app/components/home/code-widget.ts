import { Component, DestroyRef, ElementRef, ViewChild, effect, inject, input, output, signal } from '@angular/core';
import { CodeAppArtifact } from '../../models/code-app';
import { CodeAppBridge } from '../../services/core/code-app-bridge';
import { CodeAppCompiler } from '../../services/core/code-app-compiler';
import { codeAppDocument } from '../../services/core/code-app-frame';

/** A widget gets its own opaque-origin sandbox and the owning app's existing storage grant. */
@Component({
  selector: 'app-code-widget',
  template: `<div #mount class="canvas" [class.failed]="failed()"></div>
    @if (failed()) {
      <button type="button" (click)="openApp.emit()">Open app</button>
    }`,
  styles: `:host{display:block;position:relative;width:100%;height:100%;min-height:0;overflow:hidden}
    .canvas{width:100%;height:100%}.failed{display:none}
    button{width:100%;min-height:44px;border:0;border-radius:16px;color:white;background:#ffffff20;font:inherit}`,
})
export class CodeWidget {
  readonly artifact = input.required<CodeAppArtifact>();
  readonly openApp = output<void>();
  protected readonly failed = signal(false);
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
        error: () => { if (generation === this.generation) { this.failed.set(true); this.close?.(); frame.remove(); } },
        changed: () => undefined,
        openApp: () => this.openApp.emit(),
      });
      frame.srcdoc = codeAppDocument(artifact, runtime, 'widget');
      this.element.replaceChildren(frame);
    } catch {
      if (generation === this.generation) this.failed.set(true);
    }
  }
}
