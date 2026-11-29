import { Component, DestroyRef, ElementRef, HostListener, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { NavigationEnd, NavigationStart, Router, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs/operators';
import { Sidebar } from '../sidebar/sidebar';
import { AppBuilderService } from '../../services/core/app-builder';
import { ContextService } from '../../services/core/context';
import { MobileUiService } from '../../services/core/mobile-ui';
import { BuildActivity } from '../build-activity/build-activity';
import { OperationCancelledError } from '../../services/core/cancellation';
import { SourceLibrary } from '../source-library/source-library';
import { RetrievalService } from '../../services/core/retrieval';
import { ReminderService } from '../../services/core/reminders';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';
import { PersonalNotes } from '../source-library/personal-notes';
import { ThinkingOrbComponent } from '../thinking-orb/thinking-orb';

@Component({
  selector: 'app-shell',
  imports: [Sidebar, RouterOutlet, BuildActivity, SourceLibrary, PersonalNotes, ThinkingOrbComponent],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly appBuilder = inject(AppBuilderService);
  protected readonly context = inject(ContextService);
  protected readonly retrieval = inject(RetrievalService);
  protected readonly ui = inject(MobileUiService);
  protected readonly registry = inject(MicroAppRegistryService);
  private readonly sourceAppChoice = signal<string | null>(null);
  protected readonly sourceAppId = computed(() => {
    this.registry.revision();
    const id = this.sourceAppChoice(); return id && this.registry.getApp(id) ? id : null;
  });
  @ViewChild('assistantPanel', { static: true }) private assistantPanel?: ElementRef<HTMLElement>;
  @ViewChild('sourcesPanel', { static: true }) private sourcesPanel?: ElementRef<HTMLElement>;
  @ViewChild('inscribeButton', { static: true }) private inscribeButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('workspace',{static:true}) private workspace?:ElementRef<HTMLElement>;
  private gutterResize:ResizeObserver|null=null;
  private gutterFrame=0;
  private homeScroll=0;
  private seenBuildRun = 0;
  private activeModal: 'assistant' | 'sources' | null = null;
  private previousFocus: HTMLElement | null = null;
  private focusFrame = 0;
  protected readonly isRuntime = signal(false);
  protected readonly isGallery = signal(false);
  protected readonly isBuilding = signal(false);
  protected readonly liquidPulse = signal<'left' | 'center' | 'right' | null>(null);
  protected readonly buildStatus = this.appBuilder.status;
  protected readonly hasBuildIntent = computed(() => this.context.items().some(item => item.kind === 'intent'));
  protected readonly canBuild = computed(() =>
    this.hasBuildIntent() && !this.isBuilding() &&
      this.buildStatus().phase !== 'building',
  );
  protected readonly dots = Array.from({ length: 189 }, (_, index) => {
    const column = index % 21;
    const row = Math.floor(index / 21);
    const x = (column - 10) / 10;
    const y = (row - 4) / 4;
    return {
      visible: x * x + y * y * 0.86 < 1.1,
    };
  });

  constructor() {
    inject(ReminderService).start();
    effect(() => {
      const run = this.appBuilder.buildRunId();
      if (run && run !== this.seenBuildRun) {
        this.seenBuildRun = run;
        this.ui.closeAssistant(); this.ui.closeSources(); this.ui.arranging.set(false);
      }
    });
    effect(() => {
      const nextModal = this.ui.assistantOpen() ? 'assistant' : this.ui.sourcesOpen() ? 'sources' : null;
      if (nextModal === this.activeModal) return;
      if (nextModal === 'sources') this.sourceAppChoice.set(this.currentAppId());
      if (nextModal && !this.activeModal) {
        this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      this.activeModal = nextModal;
      cancelAnimationFrame(this.focusFrame);
      this.focusFrame = requestAnimationFrame(() => {
        if (nextModal) {
          this.modalElement(nextModal)?.focus();
        } else {
          const target = this.previousFocus?.isConnected && !this.previousFocus.closest('[inert]')
            ? this.previousFocus : this.inscribeButton?.nativeElement;
          target?.focus();
          this.previousFocus = null;
        }
      });
    });
    this.destroyRef.onDestroy(() => {cancelAnimationFrame(this.focusFrame);cancelAnimationFrame(this.gutterFrame);this.gutterResize?.disconnect();});
    this.syncRoute();
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd||event instanceof NavigationStart), takeUntilDestroyed(this.destroyRef))
      .subscribe(event => {
        if(event instanceof NavigationStart){
          if(this.router.url.split('?')[0]==='/')this.homeScroll=this.workspace?.nativeElement.scrollTop??0;
          return;
        }
        this.syncRoute();this.queueGutters();
        requestAnimationFrame(()=>{if(this.workspace)this.workspace.nativeElement.scrollTop=this.router.url.split('?')[0]==='/'?this.homeScroll:0;});
      });
  }

  ngAfterViewInit(){
    if(this.workspace&&typeof ResizeObserver==='function'){this.gutterResize=new ResizeObserver(()=>this.queueGutters());this.gutterResize.observe(this.workspace.nativeElement);}
    this.queueGutters();
  }
  private queueGutters(){cancelAnimationFrame(this.gutterFrame);this.gutterFrame=requestAnimationFrame(()=>this.measureGutters());}
  private measureGutters(){
    const main=this.workspace?.nativeElement,shell=main?.parentElement;
    const page=main&&Array.from(main.children).find(child=>child.tagName!=='ROUTER-OUTLET')as HTMLElement|undefined;
    if(!main||!shell||!page)return;
    const outer=main.getBoundingClientRect(),inner=page.getBoundingClientRect();
    shell.style.setProperty('--workspace-left-inset',Math.max(0,inner.left-outer.left)+'px');
    shell.style.setProperty('--workspace-right-inset',Math.max(0,outer.right-inner.right)+'px');
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.ui.assistantOpen()) {
      this.ui.closeAssistant();
    } else if (this.ui.sourcesOpen()) {
      this.ui.closeSources();
    } else {
      this.ui.arranging.set(false);
    }
  }

  @HostListener('document:keydown', ['$event'])
  protected trapModalTab(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.activeModal) return;
    const panel = this.modalElement(this.activeModal);
    if (!panel) return;
    const controls = Array.from(panel.querySelectorAll<HTMLElement>('button, textarea, input, [tabindex]'))
      .filter((element) => element.tabIndex >= 0 && !element.hasAttribute('disabled') &&
        !element.closest('[inert]') && getComputedStyle(element).display !== 'none' &&
        getComputedStyle(element).visibility !== 'hidden');
    if (this.activeModal === 'assistant' && this.inscribeButton) controls.push(this.inscribeButton.nativeElement);
    if (!controls.length) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = controls[0];
    const last = controls[controls.length - 1];
    const active = document.activeElement;
    if (active === panel || !controls.includes(active as HTMLElement)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  protected onLeftButton(): void {
    if (this.isRuntime()) {
      void this.router.navigate(['/']);
      return;
    }
    this.ui.arranging.update((value) => !value);
  }

  protected onInscribeButton(): void {
    if (this.ui.assistantOpen()) {
      this.ui.closeAssistant();
      return;
    }
    this.ui.openAssistant();
  }

  protected onSourcesButton(): void {
    if (this.ui.sourcesOpen()) {
      this.ui.closeSources();
    } else {
      this.ui.openSources();
    }
  }

  protected pressControl(control: 'left' | 'center' | 'right'): void {
    this.liquidPulse.set(control);
  }

  protected releaseControl(control: 'left' | 'center' | 'right'): void {
    if (this.liquidPulse() === control) this.liquidPulse.set(null);
  }

  protected onFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      const appId = this.sourceAppId();
      this.context.addFiles(input.files, appId ? { scope: 'app', appId } : { scope: 'personal' });
      input.value = '';
    }
  }

  protected selectSourceApp(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.sourceAppChoice.set(value && this.registry.getApp(value) ? value : null);
  }

  protected async buildApp(): Promise<void> {
    if (!this.canBuild()) {
      return;
    }
    this.isBuilding.set(true);
    try {
      await this.appBuilder.buildFromContext();
      this.context.clear();
      this.ui.closeSources();
    } catch (error: unknown) {
      if (error instanceof OperationCancelledError) return;
      this.appBuilder.status.set({
        phase: 'error',
        message: 'Build stopped. See the activity log for the cause.',
      });
    } finally {
      this.isBuilding.set(false);
    }
  }

  protected removeSource(id: string): void {
    this.context.removeItem(id);
  }

  private currentAppId(): string | null {
    const match = this.router.url.match(/^\/app\/([^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }

  private modalElement(kind: 'assistant' | 'sources'): HTMLElement | undefined {
    return kind === 'assistant' ? this.assistantPanel?.nativeElement : this.sourcesPanel?.nativeElement;
  }

  private syncRoute(): void {
    this.isGallery.set(this.router.url.split(/[?#]/)[0] === '/controls');
    const currentId = this.currentAppId();
    this.isRuntime.set(currentId !== null);
    if (currentId) this.ui.rememberApp(currentId, 'app');
    if (currentId && this.appBuilder.status().phase === 'building' && currentId === this.appBuilder.pendingAppId()) {
      this.ui.arranging.set(false);
      this.ui.scopedAppId.set(currentId);
      return;
    }
    this.ui.closeAssistant();
    this.ui.closeSources();
    this.ui.arranging.set(false);
    this.ui.scopedAppId.set(null);
  }
}
