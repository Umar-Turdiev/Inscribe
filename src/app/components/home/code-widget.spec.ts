import { TestBed } from '@angular/core/testing';
import { CodeWidget } from './code-widget';
import { CodeAppBridge } from '../../services/core/code-app-bridge';
import { CodeAppCompiler } from '../../services/core/code-app-compiler';
import { REFERENCE_MANIFEST } from '../../testing/reference-code-app';

describe('sandboxed home widget', () => {
  const artifact = { appId: 'water', versionId: 'v1', createdAt: 1, manifest: REFERENCE_MANIFEST,
    source: 'function App() {} function Widget() {}', css: '', javascript: 'code', digest: 'valid', diagnostics: [], hasWidget: true };
  let close: ReturnType<typeof vi.fn>;
  let bridge: { attach: ReturnType<typeof vi.fn> };
  let compiler: { getReactRuntime: ReturnType<typeof vi.fn>; verifyJavascript: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    close = vi.fn(); bridge = { attach: vi.fn().mockReturnValue(close) };
    compiler = { getReactRuntime: vi.fn().mockResolvedValue(''), verifyJavascript: vi.fn().mockResolvedValue(true) };
    TestBed.configureTestingModule({ imports: [CodeWidget], providers: [
      { provide: CodeAppBridge, useValue: bridge }, { provide: CodeAppCompiler, useValue: compiler },
    ] });
  });
  it('uses a bounded opaque-origin iframe, opens its owner, and closes the bridge on destroy', async () => {
    const fixture = TestBed.createComponent(CodeWidget);
    fixture.componentRef.setInput('artifact', artifact);
    const open = vi.fn(); fixture.componentInstance.openApp.subscribe(open);
    fixture.detectChanges(); await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.nativeElement.querySelector('iframe')).not.toBeNull());
    const frame = fixture.nativeElement.querySelector('iframe');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.srcdoc).toContain('data-view="widget"');
    expect(bridge.attach.mock.calls.at(-1)?.[1]).toBe('water');
    bridge.attach.mock.calls.at(-1)![3].widgetControls([{ x: 12, y: 90, width: 110, height: 34, disabled: false }]);
    fixture.detectChanges();
    const glass = fixture.nativeElement.querySelector('.widget-glass-button') as HTMLElement;
    expect(glass.style.left).toBe('12px'); expect(glass.style.height).toBe('34px');
    expect(glass.classList.contains('material-surface')).toBe(false);
    expect(glass.querySelector('canvas')).toBeNull();
    expect(glass.getAttribute('aria-hidden') ?? glass.parentElement?.getAttribute('aria-hidden')).toBe('true');
    expect(fixture.nativeElement.querySelector('iframe')).toBe(frame);
    bridge.attach.mock.calls.at(-1)![3].openApp();
    expect(open).toHaveBeenCalledOnce();
    fixture.destroy(); expect(close).toHaveBeenCalled();
  });
  it('falls back to opening the app when code integrity fails', async () => {
    compiler.verifyJavascript.mockResolvedValue(false);
    const fixture = TestBed.createComponent(CodeWidget);
    fixture.componentRef.setInput('artifact', artifact);
    fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('button')).not.toBeNull(); });
    expect(bridge.attach).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('iframe')).toBeNull();
    expect(fixture.nativeElement.querySelector('button').textContent).toContain('Open app');
  });
  it('ignores late runtime loading after navigating away', async () => {
    let resolve!: (runtime: string) => void;
    compiler.getReactRuntime.mockReturnValue(new Promise<string>(done => resolve = done));
    const fixture = TestBed.createComponent(CodeWidget);
    fixture.componentRef.setInput('artifact', artifact); fixture.detectChanges();
    fixture.destroy(); resolve(''); await Promise.resolve(); await Promise.resolve();
    expect(bridge.attach).not.toHaveBeenCalled();
  });
  it('uses the darkened light-background material for both text fields and buttons', async () => {
    const fixture = TestBed.createComponent(CodeWidget);
    fixture.componentRef.setInput('artifact', { ...artifact, css: '.home-widget{--widget-background:#e78f35;--widget-foreground:#fff}' });
    fixture.detectChanges(); await fixture.whenStable();
    await vi.waitFor(() => expect(bridge.attach).toHaveBeenCalled());
    bridge.attach.mock.calls.at(-1)![3].widgetControls([
      { x: 4, y: 90, width: 90, height: 44, disabled: false, kind: 'field' },
      { x: 102, y: 90, width: 44, height: 44, disabled: false },
    ]);
    fixture.detectChanges();
    const layer = fixture.nativeElement.querySelector('.widget-glass-layer.on-light');
    expect(layer).not.toBeNull(); expect(layer.querySelectorAll('.widget-glass-button')).toHaveLength(2);
    expect(layer.querySelectorAll('.widget-field')).toHaveLength(1); expect(layer.querySelector('canvas')).toBeNull();
  });
});
