import { TestBed } from '@angular/core/testing';
import { ThinkingOrbComponent } from './thinking-orb';

describe('thinking orb sizing', () => {
  const context = {
    setTransform: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(),
    fill: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
  };

  beforeEach(async () => {
    vi.stubGlobal('devicePixelRatio', 2);
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    await TestBed.configureTestingModule({ imports: [ThinkingOrbComponent] }).compileComponents();
  });

  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('keeps the app size and original backing resolution by default', () => {
    const fixture = TestBed.createComponent(ThinkingOrbComponent);
    fixture.detectChanges();
    const canvas = fixture.nativeElement.querySelector('canvas') as HTMLCanvasElement;
    expect(fixture.componentInstance.size).toBe(48);
    expect(canvas.width).toBe(128);
    expect(canvas.height).toBe(128);
  });

  it('renders the enlarged indicator at device resolution and redraws after resizing', () => {
    const fixture = TestBed.createComponent(ThinkingOrbComponent);
    fixture.componentRef.setInput('size', 200);
    fixture.detectChanges();
    const canvas = fixture.nativeElement.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.width).toBe(400);
    expect(canvas.height).toBe(400);
    expect(context.setTransform).toHaveBeenLastCalledWith(6.25, 0, 0, 6.25, 0, 0);
    fixture.componentRef.setInput('size', 160);
    fixture.detectChanges();
    expect(canvas.width).toBe(320);
    expect(context.setTransform).toHaveBeenLastCalledWith(5, 0, 0, 5, 0, 0);
  });
});
