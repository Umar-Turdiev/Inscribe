import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { MobileUiService } from './services/core/mobile-ui';
import { Router, provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { AppBuilderService } from './services/core/app-builder';
import { CodeAppCompiler } from './services/core/code-app-compiler';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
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
  });

  it('opens the gallery in its own unbounded shell and restores home on exit', async () => {
    vi.spyOn(TestBed.inject(CodeAppCompiler), 'compile').mockResolvedValue({
      javascript: 'Inscribe.mount(App);', diagnostics: [], digest: 'preview',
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
});
