import { Component, DestroyRef, inject, signal } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { CodeAppCompiler } from '../../services/core/code-app-compiler';
import { codeAppDocument } from '../../services/core/code-app-frame';
import { GALLERY_CSS, GALLERY_MANIFEST, GALLERY_SOURCE } from './gallery-content';

@Component({
  selector: 'app-controls-gallery',
  imports: [RouterLink],
  template: `
    <header class="host-bar">
      <a routerLink="/">← Inscribe</a>
      <span>CONTROL ROOM <i aria-hidden="true">/</i> UI KIT V1</span>
      <a routerLink="/runtime-lab">JSON runtime lab ↗</a>
    </header>
    @if (document(); as content) {
      <iframe title="Inscribe built-in controls gallery" sandbox="allow-scripts" [srcdoc]="content"></iframe>
    } @else {
      <div class="loading" role="status">
        <p class="eyebrow">INSCRIBE WORKSHOP</p>
        <h1>Control room.</h1>
        <p>{{ error() || 'Preparing your live component library…' }}</p>
        @if (error()) { <button type="button" (click)="load()">Try again</button> }
      </div>
    }
  `,
  styles: `
    :host{display:flex;flex-direction:column;height:100%;background:#101113;color:#f4f4f6}
    .host-bar{min-height:48px;padding:0 26px;display:flex;gap:16px;align-items:center;justify-content:space-between;border-bottom:1px solid #292a2e;font-size:12px}
    a{color:#b1b2bb;text-decoration:none;min-height:44px;display:inline-flex;align-items:center;transition:color 120ms ease}
    @media(hover:hover) and (pointer:fine){a:hover{color:#f4f4f6}}
    a:active{color:#e0e2e8}
    @media(prefers-reduced-motion:reduce){a{transition:none}a:active{transform:none}}
    a:focus-visible,button:focus-visible{outline:2px solid #e0e2e8;outline-offset:3px}
    .host-bar span{font:10px ui-monospace,monospace;letter-spacing:.1em;color:#a4a5ac}.host-bar i{margin:0 12px;color:#666}
    iframe{border:0;width:100%;flex:1;min-height:0;background:#101113}
    .loading{padding:12vh 9vw}.loading h1{font-size:60px;letter-spacing:-.06em;margin:12px 0}.loading p{color:#b1b2bb;white-space:pre-line}
    .eyebrow{font-size:12px;letter-spacing:.12em}button{padding:12px 20px;border:0;border-radius:10px;font:inherit;cursor:pointer}
    @media(max-width:600px){.host-bar{padding:0 16px}.host-bar span{display:none}}
  `,
})
export class ControlsGallery {
  private readonly compiler = inject(CodeAppCompiler);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly document = signal<SafeHtml | null>(null);
  protected readonly error = signal('');

  constructor() { void this.load(); }

  protected async load(): Promise<void> {
    this.error.set('');
    try {
      const [compiled, runtime] = await Promise.all([
        this.compiler.compile(GALLERY_SOURCE), this.compiler.getReactRuntime(),
      ]);
      if (this.destroyRef.destroyed) return;
      // Trusted, checked-in showcase, rendered through the same sandbox and UI kit as generated apps.
      // No bridge or record collections: all preview interactions stay in memory.
      this.document.set(this.sanitizer.bypassSecurityTrustHtml(codeAppDocument({
        appId: 'controls-gallery', versionId: 'preview', createdAt: 0,
        manifest: GALLERY_MANIFEST, source: GALLERY_SOURCE, css: GALLERY_CSS, ...compiled,
      }, runtime)));
    } catch (error: unknown) {
      if (!this.destroyRef.destroyed) this.error.set(error instanceof Error ? error.message : 'Could not load the control library.');
    }
  }
}
