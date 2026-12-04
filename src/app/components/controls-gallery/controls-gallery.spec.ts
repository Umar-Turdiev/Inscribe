import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { CodeAppCompiler } from '../../services/core/code-app-compiler';
import { ControlsGallery } from './controls-gallery';
import { GALLERY_SOURCE } from './gallery-content';

describe('Control room', () => {
  const compiler = {
    compile: vi.fn(),
    getReactRuntime: vi.fn(),
  };

  beforeEach(async () => {
    compiler.compile.mockReset().mockResolvedValue({ javascript: 'Inscribe.mount(App);', diagnostics: [], digest: 'preview' });
    compiler.getReactRuntime.mockReset().mockResolvedValue('/* shared runtime */');
    await TestBed.configureTestingModule({
      imports: [ControlsGallery],
      providers: [provideRouter([{ path: 'controls', component: ControlsGallery }]), { provide: CodeAppCompiler, useValue: compiler }],
    }).compileComponents();
  });

  it('uses the real sandbox without storage or navigation grants', async () => {
    const fixture = TestBed.createComponent(ControlsGallery);
    await fixture.whenStable();
    fixture.detectChanges();
    const frame = fixture.nativeElement.querySelector('iframe') as HTMLIFrameElement;
    expect(compiler.compile).toHaveBeenCalledWith(GALLERY_SOURCE);
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.srcdoc).toContain('window.UI = Object.freeze');
    expect(frame.srcdoc).toContain('connect-src \'none\'');
    expect(frame.srcdoc).toContain('data-scroll-mode="frame"');
    expect(frame.title).toContain('controls gallery');
    expect(fixture.nativeElement.querySelector('a').getAttribute('href')).toBe('/');
  });

  it('offers a working retry when local toolchain loading fails', async () => {
    compiler.compile.mockRejectedValueOnce(new Error('Compiler unavailable'));
    const fixture = TestBed.createComponent(ControlsGallery);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Compiler unavailable');
    expect(fixture.nativeElement.querySelector('iframe')).toBeNull();
    fixture.nativeElement.querySelector('button').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('iframe')).not.toBeNull();
  });

  it('restores a URL fragment when the preview becomes ready after loading', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/controls#slider');
    const fixture = TestBed.createComponent(ControlsGallery);
    await fixture.whenStable();
    fixture.detectChanges();
    const frame = fixture.nativeElement.querySelector('iframe') as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined);

    window.dispatchEvent(new MessageEvent('message', {
      source: frame.contentWindow, data: { kind: 'inscribe:gallery-ready' },
    }));
    expect(post).toHaveBeenCalledWith({ kind: 'inscribe:gallery-section', id: 'slider' }, '*');
    expect(fixture.nativeElement.querySelector('nav [aria-current]').textContent.trim()).toBe('Slider');
    expect(fixture.nativeElement.querySelector('nav a[href="/controls#chart"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('nav a[href="/controls#line-chart"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('nav a[href="/controls#donut-chart"]')).not.toBeNull();

    post.mockClear();
    window.dispatchEvent(new MessageEvent('message', {
      source: window, data: { kind: 'inscribe:gallery-ready' },
    }));
    expect(post).not.toHaveBeenCalled();
  });

  it('updates the hash without recreating the iframe and supports reselecting the same section', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/controls?preview=1#button');
    const fixture = TestBed.createComponent(ControlsGallery);
    await fixture.whenStable();
    fixture.detectChanges();
    const frame = fixture.nativeElement.querySelector('iframe') as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined);
    const link = fixture.nativeElement.querySelector('nav a[href="/controls?preview=1#chart"]') as HTMLAnchorElement;
    link.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(router.url).toBe('/controls?preview=1#chart');
    expect(fixture.nativeElement.querySelector('iframe')).toBe(frame);
    expect(compiler.compile).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith({ kind: 'inscribe:gallery-section', id: 'chart' }, '*');

    post.mockClear();
    link.click();
    await fixture.whenStable();
    expect(post).toHaveBeenCalledWith({ kind: 'inscribe:gallery-section', id: 'chart' }, '*');

    await router.navigateByUrl('/controls?preview=1#slider');
    await fixture.whenStable();
    expect(post).toHaveBeenCalledWith({ kind: 'inscribe:gallery-section', id: 'slider' }, '*');
  });
});
