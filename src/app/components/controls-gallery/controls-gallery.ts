import { Component, DestroyRef, ElementRef, HostListener, ViewChild, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { CodeAppCompiler } from '../../services/core/code-app-compiler';
import { codeAppDocument } from '../../services/core/code-app-frame';
import { GALLERY_COMPONENTS, GALLERY_CSS, GALLERY_MANIFEST, GALLERY_SOURCE } from './gallery-content';

@Component({
  selector: 'app-controls-gallery',
  imports: [RouterLink],
  template: `
    <aside class="sidebar">
      <a routerLink="/">← Back</a>
      <nav aria-label="Components">
        @for (component of components; track component.id) {
          <a routerLink="/controls" [fragment]="component.id" queryParamsHandling="preserve"
            [attr.aria-current]="selected() === component.id ? 'location' : null"
            (click)="onSectionClick($event, component.id)">{{ component.name }}</a>
        }
      </nav>
    </aside>
    <div class="content">
    @if (document(); as content) {
      <iframe #preview title="Built-in controls gallery" sandbox="allow-scripts" [srcdoc]="content" (load)="sendSection()"></iframe>
    } @else {
      <div class="loading" role="status">
        <p>{{ error() || 'Loading controls…' }}</p>
        @if (error()) { <button type="button" (click)="load()">Try again</button> }
      </div>
    }
    </div>
  `,
  styles: `
    :host{display:grid;grid-template-columns:176px minmax(0,1fr);height:100%;background:#101113;color:#f4f4f6;-webkit-user-select:none;user-select:none}
    .sidebar{display:flex;flex-direction:column;gap:12px;padding:12px;overflow-y:auto;background:#121315}
    nav{display:flex;flex-direction:column;gap:2px}
    a{color:#b1b2bb;text-decoration:none;min-height:44px;display:flex;align-items:center;padding:0 12px;border-radius:14px;font-size:13px}
    a[aria-current]{background:#222327;color:#f4f4f6}
    @media(hover:hover) and (pointer:fine){a:hover{background:#ffffff09;color:#f4f4f6}}
    a:focus-visible,button:focus-visible{outline:2px solid #e0e2e8;outline-offset:3px}
    .content{display:flex;flex-direction:column;min-width:0;min-height:0}
    iframe{border:0;width:100%;flex:1;min-height:0;background:#101113}
    .loading{padding:32px}.loading p{color:#b1b2bb;white-space:pre-line}
    button{padding:12px 20px;border:0;border-radius:999px;font:inherit;cursor:pointer}
    @media(max-width:650px){:host{grid-template-columns:120px minmax(0,1fr)}.sidebar{padding:8px}a{padding:0 8px;font-size:12px}}
  `,
})
export class ControlsGallery {
  private readonly compiler = inject(CodeAppCompiler);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  @ViewChild('preview') private preview?: ElementRef<HTMLIFrameElement>;
  protected readonly components = GALLERY_COMPONENTS;
  protected readonly selected = signal('button');
  protected readonly document = signal<SafeHtml | null>(null);
  protected readonly error = signal('');

  constructor() {
    this.syncSection();
    this.router.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      if (event instanceof NavigationEnd) this.syncSection();
    });
    void this.load();
  }

  protected onSectionClick(event: MouseEvent, id: string): void {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    this.selected.set(id);
    // Also jump when the selected hash is clicked again after manually scrolling away.
    this.sendSection();
  }

  @HostListener('window:message', ['$event'])
  protected onPreviewMessage(event: MessageEvent): void {
    const frame = this.preview?.nativeElement.contentWindow;
    if (frame && event.source === frame && event.data?.kind === 'inscribe:gallery-ready') this.sendSection();
  }

  protected sendSection(): void {
    this.preview?.nativeElement.contentWindow?.postMessage({ kind: 'inscribe:gallery-section', id: this.selected() }, '*');
  }

  private syncSection(): void {
    const fragment = this.router.parseUrl(this.router.url).fragment;
    this.selected.set(this.components.some(component => component.id === fragment) ? fragment! : 'button');
    this.sendSection();
  }

  protected async load(): Promise<void> {
    this.error.set('');
    try {
      const [compiled, runtime] = await Promise.all([
        this.compiler.compile(GALLERY_SOURCE), this.compiler.getReactRuntime(),
      ]);
      if (this.destroyRef.destroyed) return;
      // Trusted, checked-in showcase, rendered through the same sandbox and UI kit as generated apps.
      // Only section navigation crosses the sandbox. Previews have no app-record bridge.
      this.document.set(this.sanitizer.bypassSecurityTrustHtml(codeAppDocument({
        appId: 'controls-gallery', versionId: 'preview', createdAt: 0,
        manifest: GALLERY_MANIFEST, source: GALLERY_SOURCE, css: GALLERY_CSS, ...compiled,
      }, runtime, 'app', { scrollMode: 'frame' })));
    } catch (error: unknown) {
      if (!this.destroyRef.destroyed) this.error.set(error instanceof Error ? error.message : 'Could not load the control library.');
    }
  }
}
