import { DestroyRef, Directive, ElementRef, NgZone, effect, inject, input, signal } from '@angular/core';
import { MONO_PULSE_CONFIG } from '../../vendor/border-beam/mono-config';
import { registerPulseInstance } from '../../vendor/border-beam/pulseDriver';

/** Angular lifecycle for Libraries.dev's unmodified Mono Pulse Inside renderer. */
@Directive({ selector: '[appMonoPulse]', host: { 'data-beam': 'inscribe-composer' } })
export class MonoPulse {
  readonly active = input(false, { alias: 'appMonoPulse' });
  readonly pulseVisible = input(true);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly destroy = inject(DestroyRef);
  private readonly fading = signal(false);
  private readonly reducedMotion = signal(false);
  private readonly pageVisible = signal(document.visibilityState !== 'hidden');

  constructor() {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.reducedMotion.set(media?.matches ?? false);
    const motionChanged = () => this.reducedMotion.set(media?.matches ?? false);
    const visibilityChanged = () => this.pageVisible.set(document.visibilityState !== 'hidden');
    media?.addEventListener('change', motionChanged);
    document.addEventListener('visibilitychange', visibilityChanged);
    this.destroy.onDestroy(() => {
      media?.removeEventListener('change', motionChanged);
      document.removeEventListener('visibilitychange', visibilityChanged);
    });

    effect((onCleanup) => {
      if (this.active()) {
        this.element.removeAttribute('data-fading');
        this.element.setAttribute('data-active', '');
        this.fading.set(false);
      } else if (this.element.hasAttribute('data-active')) {
        this.element.removeAttribute('data-active');
        this.element.setAttribute('data-fading', '');
        this.fading.set(true);
        const timeout = setTimeout(() => {
          this.element.removeAttribute('data-fading');
          this.fading.set(false);
        }, 500);
        onCleanup(() => clearTimeout(timeout));
      }
    });

    effect((onCleanup) => {
      const active = this.active() || this.fading();
      const reduce = this.reducedMotion();
      if (reduce && active) this.element.style.setProperty('--beam-opacity-inscribe-composer', '1');
      else this.element.style.removeProperty('--beam-opacity-inscribe-composer');
      if (!active || reduce || !this.pulseVisible() || !this.pageVisible()) return;
      this.zone.runOutsideAngular(() => {
        onCleanup(registerPulseInstance(this.element, MONO_PULSE_CONFIG));
      });
    });
  }
}
