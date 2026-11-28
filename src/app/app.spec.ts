import { TestBed } from '@angular/core/testing';
import { Component, Input } from '@angular/core';
import { App } from './app';
import { MobileUiService } from './services/core/mobile-ui';
import { Router, provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { AppBuilderService } from './services/core/app-builder';
import { CodeAppCompiler } from './services/core/code-app-compiler';
import { Sidebar } from './components/sidebar/sidebar';
import { ThinkingOrbComponent } from './components/thinking-orb/thinking-orb';
import { ContextService } from './services/core/context';
import { RETRIEVAL_SETTINGS } from './services/core/retrieval';
import { StarterAppsService } from './services/core/starter-apps';
import { signal } from '@angular/core';

@Component({ selector: 'app-thinking-orb', template: '' })
class StubThinkingOrb {
  @Input() state: unknown;
}

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), { provide: RETRIEVAL_SETTINGS, useValue: {} },
        { provide: StarterAppsService, useValue: { ensureInstalled: vi.fn().mockResolvedValue(undefined), installing: signal(false), error: signal('') } }],
    }).overrideComponent(Sidebar, {
      remove: { imports: [ThinkingOrbComponent] },
      add: { imports: [StubThinkingOrb] },
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the mobile shell', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.bottom-bar')).toBeTruthy();
    expect(compiled.querySelector('[aria-label="Ask Inscribe"]')).toBeTruthy();
    expect(compiled.querySelector('.bottom-bar .material-surface')).toBeNull();
    expect(compiled.querySelector('.bottom-bar canvas')).toBeNull();
  });

  it('opens the gallery in its own unbounded shell and restores home on exit', async () => {
    vi.spyOn(TestBed.inject(CodeAppCompiler), 'compile').mockResolvedValue({
      javascript: 'Inscribe.mount(App);', diagnostics: [], digest: 'preview', hasWidget: false,
    });
    vi.spyOn(TestBed.inject(CodeAppCompiler), 'getReactRuntime').mockResolvedValue('');
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/controls?preview=1');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.shell.gallery-mode')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-controls-gallery iframe')).not.toBeNull();
    await router.navigateByUrl('/');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.shell.gallery-mode')).toBeNull();
    expect(fixture.nativeElement.querySelector('a[href="/controls"]')).not.toBeNull();
  });

  it('keeps focus inside the assistant and hides background widgets', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const opener = compiled.querySelector('.inscribe-control') as HTMLButtonElement;
    opener.focus();
    opener.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const workspace = compiled.querySelector('.workspace') as HTMLElement;
    const dialog = compiled.querySelector('.assistant-panel') as HTMLElement;
    expect(workspace.hasAttribute('inert')).toBe(true);
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    const textarea = dialog.querySelector('textarea') as HTMLTextAreaElement;
    textarea.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
    }));
    expect(document.activeElement).toBe(opener);

    TestBed.inject(MobileUiService).closeAssistant();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(workspace.hasAttribute('inert')).toBe(false);
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('keeps chat open while navigating to the building app', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const ui = TestBed.inject(MobileUiService);
    const router = TestBed.inject(Router);
    const builder = TestBed.inject(AppBuilderService);
    builder.pendingAppId.set('app-building');
    builder.status.set({ phase: 'building', message: 'Checking TypeScript' });
    ui.openAssistant();
    fixture.detectChanges();
    await router.navigateByUrl('/app/app-building');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(ui.assistantOpen()).toBe(true);
    expect(fixture.nativeElement.querySelector('app-micro-app-host')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.app-heading button')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.bottom-bar [aria-label="Back to widgets"]')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.workspace').hasAttribute('inert')).toBe(true);
  });

  it('prevents Sources from starting a second build while chat is building', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const builder = TestBed.inject(AppBuilderService);
    const start = vi.spyOn(builder, 'buildFromContext');
    TestBed.inject(ContextService).addIntent('Build a coin toss game');
    builder.status.set({ phase: 'building', message: 'Writing app code' });
    TestBed.inject(MobileUiService).openSources();
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.build-source') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    button.click();
    expect(start).not.toHaveBeenCalled();
    expect(builder.status().message).toBe('Writing app code');
  });
  it('keeps Sources focused on files when there is no build idea', async () => {
    const fixture = TestBed.createComponent(App); await fixture.whenStable();
    TestBed.inject(MobileUiService).openSources(); fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('.sources-panel');
    expect(panel.querySelector('.add-source')).not.toBeNull();
    expect(panel.querySelector('.build-source')).toBeNull();
    expect(panel.textContent).not.toContain('YOUR SPACE');
  });
});
