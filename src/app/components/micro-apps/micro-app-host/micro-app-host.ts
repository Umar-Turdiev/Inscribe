import { Component, DestroyRef, ElementRef, HostListener, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UiRuntimeShell } from '../../ui-runtime/shell/ui-runtime-shell';
import { MicroAppRegistryService } from '../../../services/core/micro-app-registry';
import { CodeAppBridge } from '../../../services/core/code-app-bridge';
import { CodeAppCompiler } from '../../../services/core/code-app-compiler';
import { codeAppDocument } from '../../../services/core/code-app-frame';
import { AppBuilderService } from '../../../services/core/app-builder';
import { UINode } from '../../../models/ui-node';
import { BuildScaffold } from '../../build-scaffold/build-scaffold';
import { BuildActivity } from '../../build-activity/build-activity';

@Component({
  selector: 'app-micro-app-host',
  imports: [UiRuntimeShell, BuildScaffold, BuildActivity],
  templateUrl: './micro-app-host.html',
  styleUrl: './micro-app-host.scss',
})
export class MicroAppHost {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly registry = inject(MicroAppRegistryService);
  private readonly bridge = inject(CodeAppBridge);
  private readonly compiler = inject(CodeAppCompiler);
  protected readonly builder = inject(AppBuilderService);
  private mountElement: HTMLDivElement | null = null;
  private frame: HTMLIFrameElement | null = null;
  private closeBridge: (() => void) | null = null;
  private generation = 0;
  private renderKey = '';

  readonly appId = signal<string | null>(null);
  readonly appTitle = signal<string>('Micro App');
  readonly layout = signal<UINode | null>(null);
  readonly runtimeKind = signal<'legacy-ui' | 'react-v1'>('legacy-ui');
  readonly frameStatus = signal<'loading' | 'ready' | 'error'>('loading');
  readonly frameError = signal('');
  protected readonly detailsOpen = signal(false);
  protected readonly buildLabel = computed(() => {
    const status = this.builder.status();
    const layout = this.builder.buildLayout();
    if (status.message.startsWith('Requesting app code') && !this.builder.previewCandidate()) {
      if (this.builder.buildStreamPhase() === 'styles') return 'Styling your app';
      const section = layout?.sections.find(item => item.state === 'coding');
      return section ? `Building ${section.label}` : layout ? 'Building your app' : 'Planning your layout';
    }
    return status.message.replace(/ · attempt \d+ of \d+$/, '').replace(/^Requesting app code/, 'Writing app code');
  });
  readonly isPending = computed(() => !!this.appId() && this.appId() === this.builder.pendingAppId() &&
    (this.builder.status().phase === 'building' || this.builder.status().phase === 'error'));
  readonly previewing = computed(() => this.isPending() && this.builder.status().phase === 'building' &&
    !!this.builder.previewCandidate() && !!this.builder.previewDataId());
  readonly showFrame = computed(() => this.previewing() ||
    this.registry.getApp(this.appId() ?? '')?.runtimeKind === 'react-v1');
  readonly runtimeId = computed(() =>
    this.appId() ? this.registry.runtimeIdFor(this.appId() as string) : 'micro-app:unknown',
  );

  @ViewChild('frameMount')
  set frameMount(ref: ElementRef<HTMLDivElement> | undefined) {
    this.mountElement = ref?.nativeElement ?? null;
    if (this.mountElement) void this.mountCodeApp();
  }

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.appId.set(params.get('id'));
    });
    effect(() => {
      this.registry.revision();
      const id = this.appId();
      const app = id ? this.registry.getApp(id) : null;
      const pending = !!id && id === this.builder.pendingAppId();
      const phase = this.builder.status().phase;
      const candidate = pending && phase === 'building' ? this.builder.previewCandidate() : null;
      const previewId = pending && phase === 'building' ? this.builder.previewDataId() : null;
      this.appTitle.set(candidate?.manifest.title ?? app?.title ?? (pending ? this.builder.buildLayout()?.title ?? 'Making your app' : 'Micro App'));
      this.runtimeKind.set(app?.runtimeKind === 'react-v1' || pending ? 'react-v1' : 'legacy-ui');
      this.layout.set(id && app?.runtimeKind !== 'react-v1' ? this.registry.getLayout(id) : null);
      const key = candidate && previewId ? `preview:${candidate.versionId}:${previewId}` :
        app?.runtimeKind === 'react-v1' ? `saved:${app.activeVersionId}` : `waiting:${id}`;
      if (key === this.renderKey) return;
      this.renderKey = key;
      this.clearFrame();
      if (candidate || app?.runtimeKind === 'react-v1') void this.mountCodeApp();
    });
    this.destroyRef.onDestroy(() => this.clearFrame());
  }

  private clearFrame(): void {
    this.generation += 1;
    this.closeBridge?.();
    this.closeBridge = null;
    this.frame?.remove();
    this.frame = null;
  }

  private async mountCodeApp(): Promise<void> {
    const id = this.appId();
    const mount = this.mountElement;
    if (!id || !mount || this.runtimeKind() !== 'react-v1') return;
    const preview = this.previewing() ? this.builder.previewCandidate() : null;
    const dataId = preview ? this.builder.previewDataId() : id;
    if (!this.showFrame() || !dataId) return;
    const generation = ++this.generation;
    this.frameStatus.set('loading');
    this.frameError.set('');
    try {
      const [artifact, runtime] = await Promise.all([
        preview ? Promise.resolve(preview) : this.registry.getCodeArtifact(id), this.compiler.getReactRuntime(),
      ]);
      if (generation !== this.generation) return;
      if (!artifact) throw new Error('Saved app version is unavailable.');
      if (!(await this.compiler.verifyJavascript(artifact.javascript, artifact.digest))) {
        throw new Error('Saved app code failed its integrity check.');
      }
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('scrolling','no');
      frame.setAttribute('title', artifact.manifest.title);
      if (preview) { frame.setAttribute('inert',''); frame.tabIndex = -1; }
      frame.className = 'code-app-frame';
      frame.style.cssText = 'display:block;width:100%;height:calc(100dvh - 190px);min-height:0;border:0;border-radius:0;background:transparent';
      if (preview) frame.style.pointerEvents = 'none';
      this.closeBridge = this.bridge.attach(frame, dataId, artifact.manifest, {
        ready: () => { this.frameStatus.set('ready'); this.sendViewportHeight(); },
        error: (message) => { this.frameError.set(message); this.frameStatus.set('error'); },
        changed: () => undefined,
        resized: (height) => { frame.style.height = `${Math.ceil(height)}px`; },
        scrollPage: (delta) => {
          const workspace = mount.closest<HTMLElement>('.workspace');
          if (workspace && !workspace.inert) workspace.scrollTop += delta;
        },
      });
      frame.srcdoc = codeAppDocument(artifact, runtime);
      this.frame = frame;
      mount.replaceChildren(frame);
    } catch (error: unknown) {
      if (generation !== this.generation) return;
      this.frameError.set(error instanceof Error ? error.message : 'App could not open.');
      this.frameStatus.set('error');
    }
  }

  protected goHome(): void {
    void this.router.navigate(['/']);
  }

  @HostListener('window:resize')
  protected onViewportResize(): void {
    this.sendViewportHeight();
  }

  private sendViewportHeight(): void {
    const frame = this.frame;
    const mount = this.mountElement;
    if (!frame?.contentWindow || !mount) return;
    const workspace = mount.closest('.workspace') as HTMLElement | null;
    const dock = mount.closest('.shell')?.querySelector('.bottom-bar') as HTMLElement | null;
    const dockTop = dock?.getBoundingClientRect().top ?? window.innerHeight - 86;
    const mountTop = mount.getBoundingClientRect().top + (workspace?.scrollTop ?? 0);
    const height = Math.max(160, Math.round(dockTop - mountTop - 8));
    frame.contentWindow.postMessage({ kind: 'inscribe:viewport', height }, '*');
  }
}
