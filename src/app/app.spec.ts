import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { MobileUiService } from './services/core/mobile-ui';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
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
});
