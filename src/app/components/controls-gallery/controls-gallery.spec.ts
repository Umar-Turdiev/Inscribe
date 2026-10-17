import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
      providers: [provideRouter([]), { provide: CodeAppCompiler, useValue: compiler }],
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
});
