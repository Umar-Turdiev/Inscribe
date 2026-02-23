import { Component, Input } from '@angular/core';

type Orientation = 'vertical' | 'horizontal';
type Justify = 'start' | 'center' | 'end' | 'between' | 'around';
type Align = 'start' | 'center' | 'end';

@Component({
  selector: 'app-stack',
  imports: [],
  templateUrl: './stack.html',
  styleUrl: './stack.scss',
})
export class Stack {
  @Input() orientation: Orientation = 'vertical';
  @Input() justify: Justify = 'start';
  @Input() align: Align = 'start';

  protected justifyContent(): string {
    switch (this.justify) {
      case 'center':
        return 'center';
      case 'end':
        return 'flex-end';
      case 'between':
        return 'space-between';
      case 'around':
        return 'space-around';
      default:
        return 'flex-start';
    }
  }

  protected alignItems(): string {
    switch (this.align) {
      case 'center':
        return 'center';
      case 'end':
        return 'flex-end';
      default:
        return 'flex-start';
    }
  }
}
