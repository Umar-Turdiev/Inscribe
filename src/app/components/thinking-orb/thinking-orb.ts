import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  ViewChild,
  inject,
} from '@angular/core';
import { MODE_FRAMES, paintFrame, resolvePreset } from '../../vendor/thinking-orbs/engine';

export type ThinkingOrbState = 'connecting' | 'working' | 'solving' | 'searching';

@Component({
  selector: 'app-thinking-orb',
  template: '<canvas #canvas aria-hidden="true"></canvas>',
  host: { '[style.--orb-size]': "size + 'px'" },
  styles: [
    ':host { display: block; flex: 0 0 var(--orb-size, 48px); width: var(--orb-size, 48px); height: var(--orb-size, 48px); }',
    'canvas { display: block; width: 100%; height: 100%; }',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ThinkingOrbComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() state: ThinkingOrbState = 'working';
  @Input() size = 48;
  @ViewChild('canvas', { static: true }) private canvas!: ElementRef<HTMLCanvasElement>;

  private readonly zone = inject(NgZone);
  private readonly renderSize = 64;
  private context: CanvasRenderingContext2D | null = null;
  private frameId = 0;
  private visible = true;
  private running = false;
  private reducedMotion: MediaQueryList | null = null;
  private intersection: IntersectionObserver | null = null;

  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') this.stop();
    else this.start();
  };

  private readonly onMotionChange = (): void => {
    if (this.reducedMotion?.matches) {
      this.stop();
      this.render(0.6);
    } else {
      this.start();
    }
  };

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      const element = this.canvas.nativeElement;
      this.resizeCanvas();
      this.context = element.getContext('2d');
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion.addEventListener('change', this.onMotionChange);
      document.addEventListener('visibilitychange', this.onVisibilityChange);

      if ('IntersectionObserver' in window) {
        this.intersection = new IntersectionObserver(([entry]) => {
          this.visible = entry.isIntersecting;
          if (this.visible) this.start();
          else this.stop();
        });
        this.intersection.observe(element);
      }

      this.render(this.reducedMotion.matches ? 0.6 : performance.now() / 1000);
      this.start();
    });
  }

  ngOnChanges(): void {
    if (this.context) {
      this.resizeCanvas();
      this.render(this.reducedMotion?.matches ? 0.6 : performance.now() / 1000);
    }
  }

  ngOnDestroy(): void {
    this.stop();
    this.intersection?.disconnect();
    this.reducedMotion?.removeEventListener('change', this.onMotionChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  private start(): void {
    if (this.running || !this.context || !this.visible ||
        document.visibilityState === 'hidden' || this.reducedMotion?.matches) return;
    this.running = true;
    const loop = (): void => {
      this.render(performance.now() / 1000);
      if (this.running) this.frameId = requestAnimationFrame(loop);
    };
    this.frameId = requestAnimationFrame(loop);
  }

  private resizeCanvas(): void {
    const pixels = Math.round(Math.max(this.renderSize, this.size) * Math.min(2, window.devicePixelRatio || 1));
    const canvas = this.canvas.nativeElement;
    if (canvas.width !== pixels) canvas.width = pixels;
    if (canvas.height !== pixels) canvas.height = pixels;
  }

  private stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frameId);
  }

  private render(timeSeconds: number): void {
    const ctx = this.context;
    if (!ctx) return;
    const dpr = this.canvas.nativeElement.width / this.renderSize;
    const { mode, speed, opts } = resolvePreset(this.state, 64);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.renderSize, this.renderSize);
    paintFrame(ctx, MODE_FRAMES[mode](this.renderSize, timeSeconds * speed, opts), true);
  }
}
