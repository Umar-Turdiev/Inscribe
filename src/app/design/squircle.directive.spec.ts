import {ElementRef} from '@angular/core';
import {SquircleDirective} from './squircle.directive';
import {WIDGET_RADIUS} from './materials';
describe('universal widget shape',()=>{
  it('uses the real 60px Lisse path without making the widget glass, and cleans up',()=>{
    const element=document.createElement('article');element.style.cssText='position:relative;width:202px;height:254px;box-sizing:border-box';document.body.append(element);
    const shape=new SquircleDirective(new ElementRef(element));shape.squircleEdge='#57cfa4';shape.ngAfterViewInit();
    expect(WIDGET_RADIUS).toBe(60);expect(element.dataset['cornerRadius']).toBe('60');
    expect(element.style.clipPath).toContain('path(');expect(element.style.clipPath).not.toContain('NaN');
    expect(element.querySelector('svg')).not.toBeNull();expect(element.classList.contains('material-surface')).toBe(false);
    shape.ngOnDestroy();expect(element.querySelector('svg')).toBeNull();expect(element.style.clipPath).toBe('');element.remove();
  });
});
