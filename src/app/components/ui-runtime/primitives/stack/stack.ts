import { Component, Input } from '@angular/core';

type Orientation = 'vertical' | 'horizontal';
type Justify =
  | 'start'
  | 'center'
  | 'end'
  | 'between'
  | 'around'
  | 'space-between'
  | 'space-around';
type Align = 'start' | 'center' | 'end' | 'stretch';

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
  @Input() gap = 12;

  protected justifyContent(): string {
    switch (this.justify) {
      case 'center':
        return 'center';
      case 'end':
        return 'flex-end';
      case 'between':
      case 'space-between':
        return 'space-between';
      case 'around':
      case 'space-around':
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
      case 'stretch':
        return 'stretch';
      default:
        return 'flex-start';
    }
  }
}
