import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CodeAppCompiler } from '../services/core/code-app-compiler';
import { MicroAppRegistryService } from '../services/core/micro-app-registry';
import { REFERENCE_CSS, REFERENCE_MANIFEST, REFERENCE_SOURCE } from './reference-code-app';
import { AppBuilderService } from '../services/core/app-builder';
import { reviewGeneratedAppDesign } from '../services/core/generated-app-design';

@Component({
  standalone: true,
  selector: 'app-code-runtime-lab',
  template: `<main style="padding:24px;background:#0b0c12;color:white;min-height:100dvh">
    <h1>Code runtime lab</h1><button type="button" (click)="install()">Install reference app</button>
    <button type="button" (click)="inspect()">Inspect reference preview</button>
    <label>Saved app ID <input [value]="appId()" (input)="setAppId($event)" /></label>
    <button type="button" (click)="inspectSaved()" [disabled]="!appId().trim()">Inspect saved app</button>
    <button type="button" (click)="openSaved()" [disabled]="!appId().trim()">Open saved app</button>
    <p role="status">{{ status() }}</p></main>`,
})
export class CodeRuntimeLab {
  private readonly compiler = inject(CodeAppCompiler);
  private readonly registry = inject(MicroAppRegistryService);
  private readonly builder = inject(AppBuilderService);
  private readonly router = inject(Router);
  readonly status = signal('Ready');
  readonly appId = signal('');

  setAppId(event: Event): void {
    this.appId.set((event.target as HTMLInputElement).value);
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

  async inspectSaved(): Promise<void> {
    this.status.set('Inspecting saved app preview...');
    try {
      const artifact = await this.registry.getCodeArtifact(this.appId().trim());
      if (!artifact) throw new Error('Saved code app not found.');
      const summary = await this.builder.inspectCandidate(artifact);
      const findings = reviewGeneratedAppDesign(artifact.manifest, artifact.source, artifact.css,
        artifact.manifest.description, summary);
      this.status.set(summary
        ? `Rendered: ${summary.controls.length} controls, ${summary.unlabeledInputs} unlabeled fields, ${summary.documentWidth}px wide. Findings: ${findings.map((item) => item.id).join(', ') || 'none'}.`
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
