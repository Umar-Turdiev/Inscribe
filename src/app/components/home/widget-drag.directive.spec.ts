import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WidgetDragDirective, WidgetDragPoint } from './widget-drag.directive';

@Component({
  imports: [WidgetDragDirective],
  template: `<div [appWidgetDrag]="enabled()" (widgetDragStart)="starts.push($event)"
    (widgetDragMove)="moves.push($event)" (widgetDragEnd)="ends.push($event)"><button>Remove</button></div>`,
})
class DragHost {
  enabled = signal(false);
  starts: WidgetDragPoint[] = [];
  moves: WidgetDragPoint[] = [];
  ends: Array<{ cancelled: boolean }> = [];
}

describe('widget pointer dragging', () => {
  function setup() {
    TestBed.configureTestingModule({ imports: [DragHost] });
    const fixture = TestBed.createComponent(DragHost);
    fixture.detectChanges();
    const element = fixture.nativeElement.querySelector('div') as HTMLElement;
    const capture = vi.fn(), release = vi.fn();
    Object.defineProperties(element, {
      setPointerCapture: { value: capture }, hasPointerCapture: { value: () => true },
      releasePointerCapture: { value: release },
    });
    const pointer = (type: string, x = 20, y = 20, target: Element = element, id = 1) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
      Object.defineProperties(event, { pointerId: { value: id }, isPrimary: { value: true }, pointerType: { value: 'touch' } });
      target.dispatchEvent(event);
    };
    return { fixture, element, host: fixture.componentInstance, capture, release, pointer };
  }

  it('starts after the movement threshold, tracks touch outside the widget, and ignores other pointers', () => {
    const { fixture, host, pointer, capture, release } = setup();
    host.enabled.set(true); fixture.detectChanges();
    pointer('pointerdown'); pointer('pointermove', 23, 23);
    expect(host.starts).toHaveLength(0);
    pointer('pointermove', 60, 90);
    expect(host.starts).toEqual([{ x: 20, y: 20 }]);
    expect(host.moves).toEqual([{ x: 60, y: 90 }]);
    expect(capture).toHaveBeenCalledWith(1);
    pointer('pointerup', 60, 90, undefined, 2);
    expect(host.ends).toHaveLength(0);
    pointer('pointerup', 60, 90);
    pointer('lostpointercapture');
    expect(host.ends).toEqual([{ cancelled: false }]);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('leaves action buttons and normal dashboard interactions alone', () => {
    const { fixture, host, pointer, capture, element } = setup();
    pointer('pointerdown'); pointer('pointermove', 80, 90);
    host.enabled.set(true); fixture.detectChanges();
    pointer('pointerdown', 20, 20, element.querySelector('button')!);
    pointer('pointermove', 80, 90);
    expect(capture).not.toHaveBeenCalled();
    expect(host.starts).toHaveLength(0);
  });

  it('cancels on Escape, pointer cancellation, and leaving edit mode', () => {
    const { fixture, host, pointer } = setup();
    host.enabled.set(true); fixture.detectChanges();
    pointer('pointerdown'); pointer('pointermove', 60, 90);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    pointer('pointerdown'); pointer('pointermove', 60, 90); pointer('pointercancel');
    pointer('pointerdown'); pointer('pointermove', 60, 90);
    host.enabled.set(false); fixture.detectChanges(); pointer('pointerup');
    expect(host.ends).toEqual([{ cancelled: true }, { cancelled: true }, { cancelled: true }]);
  });
});
