import { ChangeDetectionStrategy, Component, DOCUMENT, DestroyRef, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs/operators';
import { ThinkingOrbComponent } from '../thinking-orb/thinking-orb';

export const INDICATOR_STATES = [
  { id: '1', state: 'connecting', label: 'Connecting' },
  { id: '2', state: 'working', label: 'Working' },
  { id: '3', state: 'solving', label: 'Solving' },
  { id: '4', state: 'searching', label: 'Searching' },
] as const;

@Component({
  selector: 'app-indicators-page',
  imports: [ThinkingOrbComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="indicator" role="img" [attr.aria-label]="indicator().label">
      <app-thinking-orb [state]="indicator().state" [size]="200" />
    </main>
  `,
  styles: `
    :host {
      display: grid;
      place-items: center;
      box-sizing: border-box;
      width: 100%;
      height: 100dvh;
      padding: 28px;
      overflow: hidden;
      background: #000000;
      user-select: none;
    }
    .indicator {
      width: min(200px, max(0px, calc(100vmin - 56px)));
      aspect-ratio: 1;
    }
    app-thinking-orb { width: 100%; height: 100%; }
  `,
})
export class IndicatorsPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly indicator = toSignal(this.route.queryParamMap.pipe(map(params =>
    INDICATOR_STATES.find(indicator => indicator.id === params.get('status')) ?? INDICATOR_STATES[0],
  )), { initialValue: INDICATOR_STATES[0] });

  constructor() {
    const body = inject(DOCUMENT).body;
    body.classList.add('indicators-embed');
    inject(DestroyRef).onDestroy(() => body.classList.remove('indicators-embed'));
  }
}
