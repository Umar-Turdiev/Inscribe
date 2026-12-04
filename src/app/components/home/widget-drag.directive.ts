import { Directive, ElementRef, OnDestroy, effect, inject, input, output } from '@angular/core';

export interface WidgetDragPoint { x: number; y: number; }

/** Pointer capture keeps mouse, pen and touch drags on the original, mounted widget. */
@Directive({
  selector: '[appWidgetDrag]',
  host: {
    '(pointerdown)': 'press($event)', '(pointermove)': 'move($event)',
    '(pointerup)': 'release($event, false)', '(pointercancel)': 'release($event, true)',
    '(lostpointercapture)': 'release($event, true)', '(document:keydown.escape)': 'finish(true)',
  },
})
export class WidgetDragDirective implements OnDestroy {
  readonly appWidgetDrag = input(false);
  readonly widgetDragStart = output<WidgetDragPoint>();
  readonly widgetDragMove = output<WidgetDragPoint>();
  readonly widgetDragEnd = output<{ cancelled: boolean }>();
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private gesture: { id: number; x: number; y: number; active: boolean } | null = null;

  constructor() { effect(() => { if (!this.appWidgetDrag()) this.finish(true); }); }

  protected press(event: PointerEvent): void {
    if (!this.appWidgetDrag() || !event.isPrimary || event.button !== 0 || this.gesture ||
        (event.target instanceof Element && event.target.closest('button,a,input,textarea,select,[role="button"]'))) return;
    this.gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false };
    this.element.setPointerCapture(event.pointerId);
  }

  protected move(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.id !== event.pointerId) return;
    if (!gesture.active) {
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 7) return;
      gesture.active = true;
      this.widgetDragStart.emit({ x: gesture.x, y: gesture.y });
    }
    event.preventDefault();
    this.widgetDragMove.emit({ x: event.clientX, y: event.clientY });
  }

  protected finish(cancelled: boolean): void {
    const gesture = this.gesture;
    this.gesture = null;
    if (!gesture) return;
    if (this.element.hasPointerCapture(gesture.id)) this.element.releasePointerCapture(gesture.id);
    if (gesture.active) this.widgetDragEnd.emit({ cancelled });
  }

  protected release(event: PointerEvent, cancelled: boolean): void {
    if (this.gesture?.id === event.pointerId) this.finish(cancelled);
  }

  ngOnDestroy(): void { this.finish(true); }
}
