import { PreparedAppsService, PARKING_DEMO_PROMPT } from '../services/core/prepared-apps';
import { CodeAppArtifact } from '../models/code-app';
import { Component, DestroyRef, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CodeAppCompiler } from '../services/core/code-app-compiler';
import { MicroAppRegistryService } from '../services/core/micro-app-registry';
import { REFERENCE_CSS, REFERENCE_MANIFEST, REFERENCE_SOURCE } from './reference-code-app';
import { AppBuilderService } from '../services/core/app-builder';
import { reviewGeneratedAppDesign } from '../services/core/generated-app-design';
import { CodeAppStore } from '../services/core/code-app-store';
import { CodeAppBridge } from '../services/core/code-app-bridge';
import { codeAppDocument } from '../services/core/code-app-frame';
import { WIDGET_SAFE_AREA, widgetSafeAreaFor } from '../design/widget-geometry';
import { widgetContentInset, widgetContentBottom, widgetAppearance } from '../services/core/widget-contract';

@Component({
  standalone: true,
  selector: 'app-code-runtime-lab',
  template: `<main style="padding:24px;background:#0b0c12;color:white;min-height:100dvh">
    <h1>Code runtime lab</h1>
    <fieldset><legend>Prepared build rehearsal</legend><label><input type="checkbox" [checked]="prepared.enabled()" (change)="prepared.setEnabled($any($event.target).checked)" /> Use the prepared parking app for matching new-build requests</label><p>{{ parkingPrompt }}</p><button type="button" (click)="previewPrepared()">Preview prepared parking app</button><p>Progressive preview timing is rehearsed. App and widget checks and saving are real. Other requests use the normal builder.</p></fieldset><button type="button" (click)="install()">Install reference app</button>
    <button type="button" (click)="inspect()">Inspect reference preview</button>
    <label>Saved app ID <input [value]="appId()" (input)="setAppId($event)" /></label>
    <button type="button" (click)="inspectSaved()" [disabled]="!appId().trim()">Inspect saved app</button>
    <button type="button" (click)="inspectSaved('widget')" [disabled]="!appId().trim()">Inspect saved widget</button>
    <button type="button" (click)="openSaved()" [disabled]="!appId().trim()">Open saved app</button>
    <button type="button" (click)="testWidget()" [disabled]="!appId().trim()">Test widget with isolated records</button>
    <button type="button" (click)="testWidget('app')" [disabled]="!appId().trim()">Test app with isolated records</button>
    <button type="button" (click)="testWidget('widget', true)" [disabled]="!snapshot()">Show isolated widget</button>
    <button type="button" (click)="testWidget('app', true)" [disabled]="!snapshot()">Show isolated app</button>
    <button type="button" (click)="useWideControls()" [disabled]="!appId().trim()">Use wide widget controls</button>
    <button type="button" (click)="loadEditable()" [disabled]="!appId().trim()">Load editable app</button>
    @if (draftManifest()) {
      <details><summary>App manifest</summary><pre style="white-space:pre-wrap">{{ draftManifest() }}</pre></details>
      <label>App description<input aria-label="App description" [value]="draftDescription()" (input)="draftDescription.set($any($event.target).value)" /></label>
      <label>App source<textarea aria-label="App source" style="display:block;width:100%;min-height:160px" [value]="draftSource()" (input)="draftSource.set($any($event.target).value)"></textarea></label>
      <label>App styles<textarea aria-label="App styles" style="display:block;width:100%;min-height:120px" [value]="draftCss()" (input)="draftCss.set($any($event.target).value)"></textarea></label>
      <button type="button" (click)="saveEditable()">Install checked update</button>
    }
    <p role="status">{{ status() }}</p>
    @if (inspectionImage()) { <img [src]="inspectionImage()" alt="Captured rendered view" style="display:block;max-width:100%;height:auto" /> }
    <div #widgetMount [style.width.px]="testView() === 'widget' ? widgetSafeArea().width : 375" [style.height.px]="testView() === 'widget' ? widgetSafeArea().height : 760" [style.background]="testBackground()" style="border-radius:20px;overflow:hidden"></div>
    @if (snapshot()) { <h2>Isolated test records</h2><pre style="white-space:pre-wrap">{{ snapshot() }}</pre> }
    @if (savedSource()) { <details><summary>Saved source</summary><pre style="white-space:pre-wrap">{{ savedSource() }}</pre></details> }
    </main>`,
})
export class CodeRuntimeLab {
  readonly prepared = inject(PreparedAppsService);
  readonly parkingPrompt = PARKING_DEMO_PROMPT;
  readonly widgetSafeArea = signal(WIDGET_SAFE_AREA);
  private readonly compiler = inject(CodeAppCompiler);
  private readonly registry = inject(MicroAppRegistryService);
  private readonly builder = inject(AppBuilderService);
  private readonly router = inject(Router);
  private readonly store = inject(CodeAppStore);
  private readonly bridge = inject(CodeAppBridge);
  private readonly destroy = inject(DestroyRef);
  @ViewChild('widgetMount') private widgetMount?: ElementRef<HTMLDivElement>;
  private testId: string | null = null;
  private testAppId: string | null = null;
  readonly testView = signal<'app' | 'widget'>('widget');
  readonly testBackground = signal('#080808');
  private closeTest: (() => void) | null = null;
  readonly status = signal('Ready');
  readonly appId = signal('');
  readonly snapshot = signal('');
  readonly savedSource = signal('');
  readonly inspectionImage = signal('');
  readonly draftSource = signal('');
  readonly draftDescription = signal('');
  readonly draftCss = signal('');
  readonly draftManifest = signal('');
  private draftArtifact: CodeAppArtifact | null = null;

  constructor() {
    this.destroy.onDestroy(() => { this.closeTest?.(); if (this.testId) void this.store.deleteApp(this.testId); });
  }

  async previewPrepared(): Promise<void> { this.appId.set('prepared-parking-timer'); await this.testWidget('app'); }
  private selectedArtifact(): Promise<CodeAppArtifact | null> {
    return this.appId().trim() === 'prepared-parking-timer' ? this.prepared.load('parking-timer') : this.registry.getCodeArtifact(this.appId().trim());
  }

  async loadEditable(): Promise<void> {
    const artifact = await this.selectedArtifact();
    if (!artifact) { this.status.set('Saved code app not found.'); return; }
    this.draftArtifact = artifact;
    this.draftDescription.set(artifact.manifest.description); this.draftSource.set(artifact.source); this.draftCss.set(artifact.css);
    this.draftManifest.set(JSON.stringify(artifact.manifest, null, 2));
    this.status.set('Editable copy loaded. Nothing has been saved.');
  }

  async saveEditable(): Promise<void> {
    const previous = this.draftArtifact;
    if (!previous || previous.appId !== this.appId().trim()) { this.status.set('Load the selected app first.'); return; }
    const source = this.draftSource(), css = this.draftCss();
    this.status.set('Checking the local update. No model calls.');
    try {
      if (css.length > 32000) throw new Error('App styles are too large.');
      const compiled = await this.compiler.compile(source);
      const candidate = {...previous, ...compiled, manifest: {...previous.manifest, description: this.draftDescription().slice(0,500)}, source, css, versionId: crypto.randomUUID(), createdAt: Date.now()};
      await this.builder.inspectCandidate(candidate, false, 'app');
      if (compiled.hasWidget) await this.builder.inspectCandidate(candidate, false, 'widget');
      if (this.registry.getApp(previous.appId)?.activeVersionId !== previous.versionId) throw new Error('The app changed while this draft was open. Reload it before saving.');
      await this.registry.installCodeVersion(previous.appId, candidate);
      this.draftArtifact = candidate;
      this.status.set('Checked update saved. Records and previous versions were kept.');
    } catch (error) { this.status.set(error instanceof Error ? error.message : 'The update could not be saved.'); }
  }

  async testWidget(view: 'app' | 'widget' = 'widget', reuse = false): Promise<void> {
    this.status.set('Opening an isolated ' + view + ' test...');
    try {
      this.closeTest?.();
      const keep = reuse && this.testId && this.testAppId === this.appId().trim();
      if (this.testId && !keep) { await this.store.deleteApp(this.testId); this.testId = null; }
      const artifact = await this.selectedArtifact();
      if (!artifact?.hasWidget) throw new Error('This saved app has no widget component.');
      this.widgetSafeArea.set(widgetSafeAreaFor(widgetContentInset(artifact.css), widgetContentBottom(artifact.css)));
      this.testBackground.set(view === 'app' ? '#080808' : widgetAppearance(artifact.css).background);
      this.savedSource.set(artifact.source);
      const id = keep ? this.testId! : `widget-test-${crypto.randomUUID()}`;
      this.testId = id; this.testAppId = artifact.appId; this.testView.set(view);
      if (!keep) await this.store.copyAppRecords(artifact.appId, id, artifact.manifest);
      const refresh = async () => {
        const records = await Promise.all(artifact.manifest.collections.map(async (collection) =>
          ({ collection: collection.name, records: await this.store.listRecords(id, collection.name) })));
        if (this.testId === id) this.snapshot.set(JSON.stringify(records, null, 2));
      };
      await refresh();
      const runtime = await this.compiler.getReactRuntime();
      if (this.destroy.destroyed) { await this.store.deleteApp(id); return; }
      const frame = document.createElement('iframe');
      frame.title = 'Isolated ' + view + ' test';
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.style.cssText = 'width:100%;height:100%;border:0;background:transparent';
      this.closeTest = this.bridge.attach(frame, id, artifact.manifest, {
        ready: () => this.status.set('Isolated ' + view + ' ready. Changes affect disposable test records only.'),
        changed: () => void refresh(),
        error: (message) => this.status.set(message),
        openApp: () => this.status.set('Widget requested its own app. Test records remain isolated.'),
      });
      frame.srcdoc = codeAppDocument(artifact, runtime, view);
      this.widgetMount?.nativeElement.replaceChildren(frame);
    } catch (error: unknown) {
      this.status.set(error instanceof Error ? error.message : 'Widget test failed.');
    }
  }

  setAppId(event: Event): void {
    this.appId.set((event.target as HTMLInputElement).value);
  }

  async useWideControls(): Promise<void> {
    try {
      const artifact = await this.selectedArtifact();
      if (!artifact?.hasWidget) throw new Error('This saved app has no widget component.');
      if (widgetContentInset(artifact.css) !== 8) await this.registry.installCodeVersion(artifact.appId, {
        ...artifact, versionId: crypto.randomUUID(), createdAt: Date.now(),
        css: artifact.css + '\n.home-widget{--widget-content-inset:8px}',
      });
      this.status.set('Wide controls enabled for this widget only. App source and records unchanged.');
    } catch (error: unknown) { this.status.set(error instanceof Error ? error.message : 'Could not configure the widget.'); }
  }

  async install(): Promise<void> {
    this.status.set('Compiling reference app...');
    try {
      const compiled = await this.compiler.compile(REFERENCE_SOURCE);
      const appId = `app-${crypto.randomUUID()}`;
      await this.registry.createCodeApp({
        appId, versionId: crypto.randomUUID(), createdAt: Date.now(),
        manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: REFERENCE_CSS,
        javascript: compiled.javascript, digest: compiled.digest, diagnostics: compiled.diagnostics,
      });
      await this.router.navigate(['/app', appId]);
    } catch (error: unknown) {
      this.status.set(error instanceof Error ? error.message : 'Reference app failed.');
    }
  }

  async inspect(): Promise<void> {
    this.status.set('Inspecting reference preview...');
    try {
      const compiled = await this.compiler.compile(REFERENCE_SOURCE);
      const summary = await this.builder.inspectCandidate({
        appId: `test-${crypto.randomUUID()}`, versionId: 'preview', createdAt: Date.now(),
        manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: REFERENCE_CSS,
        javascript: compiled.javascript, digest: compiled.digest, diagnostics: [],
      });
      this.status.set(summary ? `Rendered: ${summary.controls.length} controls, ${summary.unlabeledInputs} unlabeled fields, ${summary.documentWidth}px wide.` : 'Preview opened, but no rendered summary arrived.');
    } catch (error: unknown) {
      this.status.set(error instanceof Error ? error.message : 'Preview inspection failed.');
    }
  }

  async inspectSaved(view: 'app' | 'widget' = 'app'): Promise<void> {
    this.status.set('Inspecting saved app preview...');
    try {
      const artifact = await this.selectedArtifact();
      if (!artifact) throw new Error('Saved code app not found.');
      const summary = await this.builder.inspectCandidate(artifact, false, view);
      if (summary && view === 'widget') validateWidgetSummary(summary);
      this.inspectionImage.set(summary?.screenshot ? `data:image/png;base64,${summary.screenshot.data}` : '');
      const findings = reviewGeneratedAppDesign(artifact.manifest, artifact.source, artifact.css,
        artifact.manifest.description, summary);
      this.status.set(summary
        ? `Rendered: ${summary.controls.length} controls, ${summary.unlabeledInputs} unlabeled fields, ${summary.documentWidth}px wide${view === 'widget' ? ', ' + summary.contentHeight + 'px tall; widget safe area passed' : ''}. Capture: ${summary.screenshot ? 'PNG ready' : summary.captureError || 'unavailable'}. Findings: ${findings.map((item) => item.id).join(', ') || 'none'}.`
        : 'Preview opened, but no rendered summary arrived.');
    } catch (error: unknown) {
      this.status.set(error instanceof Error ? error.message : 'Saved-app inspection failed.');
    }
  }

  async openSaved(): Promise<void> {
    const id = this.appId().trim();
    const artifact = await this.registry.getCodeArtifact(id);
    if (!artifact) {
      this.status.set('Saved code app not found.');
      return;
    }
    await this.router.navigate(['/app', id]);
  }
}
import { validateWidgetSummary } from '../services/core/widget-contract';
