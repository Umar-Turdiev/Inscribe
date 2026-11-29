import { Component, computed, input } from '@angular/core';
import { BuildLayout, LayoutSection } from '../../services/core/build-layout';

const preparing: LayoutSection[] = [
  { id: 'outline', kind: 'metric', label: '', span: 1, state: 'planned' },
  { id: 'content', kind: 'list', label: '', span: 1, state: 'planned' },
];

@Component({
  selector: 'app-build-scaffold',
  template: `<section class="scaffold" aria-label="App layout in progress" [style.--layout-accent]="layout()?.accent ?? '#b8b8bc'" [class.columns]="layout()?.columns === 2">
    @for (section of sections(); track section.id) {
      <section class="part" [class.coding]="section.state === 'coding'" [class.drafted]="section.state === 'drafted'" [attr.data-kind]="section.kind" [style.grid-column]="section.span === 2 ? '1 / -1' : null">
        @if (section.label) { <header><h2>{{ section.label }}</h2>@if (section.state === 'coding') { <span>Building</span> }</header> }
        <div class="placeholder" aria-hidden="true">
          @switch (section.kind) {
            @case ('metric') { <i class="line short"></i><i class="number"></i><i class="line medium"></i> }
            @case ('form') { <i class="field"></i><i class="field"></i><i class="action"></i> }
            @case ('actions') { <div class="action-row"><i class="action"></i><i class="action"></i></div> }
            @case ('chart') { <div class="chart"><i></i><i></i><i></i><i></i><i></i></div> }
            @case ('canvas') { <div class="canvas"><i class="line medium"></i><i class="action"></i></div> }
            @default { <i class="line medium"></i><i class="line"></i><i class="line short"></i><i class="line"></i> }
          }
        </div>
      </section>
    }
  </section>`,
  styles: `:host{display:block}.scaffold{display:grid;gap:14px;padding:8px 0 20px}.scaffold.columns{grid-template-columns:repeat(2,minmax(0,1fr))}.part{min-width:0;padding:20px;border-radius:28px;background:rgb(255 255 255 / 3.5%);animation:arrive 240ms ease-out}.part.coding{background:rgb(255 255 255 / 7%)}.part.drafted{background:rgb(255 255 255 / 5%)}header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:18px}h2{font:500 14px system-ui;margin:0;color:#c8c8cb;letter-spacing:-.02em}header span{color:#999;font-size:11px}.placeholder{display:grid;gap:12px;opacity:.6;animation:breathe 1.8s ease-in-out infinite alternate}.drafted .placeholder{opacity:.85;animation:none}.line,.number,.field,.action{display:block;border-radius:999px;background:rgb(255 255 255 / 10%)}.line{height:9px;width:100%}.short{width:35%}.medium{width:65%}.number{height:44px;width:54%;margin:7px 0;background:color-mix(in srgb,var(--layout-accent) 22%,transparent)}.field{height:40px;border-radius:14px}.action{height:34px;width:90px;max-width:100%;background:color-mix(in srgb,var(--layout-accent) 17%,transparent)}.action-row{display:flex;gap:10px;justify-content:center}.chart{height:100px;display:flex;align-items:flex-end;gap:10px}.chart i{flex:1;border-radius:9px 9px 0 0;background:rgb(255 255 255 / 10%);height:35%}.chart i:nth-child(2){height:65%}.chart i:nth-child(3){height:45%}.chart i:nth-child(4){height:90%}.chart i:nth-child(5){height:70%}.canvas{min-height:190px;display:grid;place-content:center;justify-items:center;gap:24px}.canvas .line{width:100px}@keyframes arrive{from{opacity:0;transform:translateY(8px)}}@keyframes breathe{to{opacity:.35}}@media(prefers-reduced-motion:reduce){.part,.placeholder{animation:none}}`,
})
export class BuildScaffold {
  readonly layout = input<BuildLayout | null>(null);
  protected readonly sections = computed(() => this.layout()?.sections.length ? this.layout()!.sections : preparing);
}
