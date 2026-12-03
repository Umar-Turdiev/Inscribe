import { installAppScrollBridge } from './code-app-scroll';

describe('app page scroll forwarding', () => {
  let send: ReturnType<typeof vi.fn>;
  let listeners: Array<[string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined]>;
  beforeEach(() => {
    document.body.innerHTML = '<main><div id="list"><p>Budget entries</p></div><input type="range"></main>';
    listeners = [];
    const add = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
      listeners.push([type, listener, options]);
      add(type, listener, options);
    });
    send = vi.fn();
    // Exercise the same serialization used in the sandbox wrapper.
    new Function('doc', 'send', `(${installAppScrollBridge.toString()})(doc, send)`)(document, send);
  });
  afterEach(() => {
    for (const [type, listener, options] of listeners) document.removeEventListener(type, listener, options);
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });
  function wheel(deltaY: number, options: WheelEventInit = {}): WheelEvent {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, ...options });
    document.querySelector('p')!.dispatchEvent(event);
    return event;
  }
  it('forwards wheel and trackpad deltas once, including upward scrolling and line units', () => {
    expect(wheel(100).defaultPrevented).toBe(true);
    wheel(-40); wheel(3, { deltaMode: 1 });
    expect(send.mock.calls).toEqual([[100], [-40], [48]]);
  });
  it('lets local lists scroll until their boundary, then passes scrolling to the page', () => {
    const list = document.querySelector('#list') as HTMLElement;
    list.style.overflowY = 'auto';
    Object.defineProperties(list, { clientHeight: { value: 100 }, scrollHeight: { value: 300 } });
    expect(wheel(100).defaultPrevented).toBe(false);
    expect(send).not.toHaveBeenCalled();
    list.scrollTop = 200;
    expect(wheel(100).defaultPrevented).toBe(true);
    expect(wheel(-100).defaultPrevented).toBe(false);
    expect(send.mock.calls).toEqual([[100]]);
  });
  it('preserves zoom, horizontal gestures and app-handled wheel events', () => {
    wheel(50, { ctrlKey: true }); wheel(50, { deltaX: 100 });
    document.querySelector('p')!.addEventListener('wheel', event => event.preventDefault());
    wheel(50);
    expect(send).not.toHaveBeenCalled();
  });
  it('leaves wheel and touch scrolling native in standalone previews', () => {
    const preview = document.implementation.createHTMLDocument('Preview');
    preview.documentElement.setAttribute('data-scroll-mode', 'frame');
    preview.body.innerHTML = '<main>Controls</main>';
    new Function('doc', 'send', `(${installAppScrollBridge.toString()})(doc, send)`)(preview, send);
    const target = preview.querySelector('main')!;
    const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100 });
    target.dispatchEvent(wheel);
    const start = new Event('touchstart', { bubbles: true, cancelable: true });
    Object.defineProperty(start, 'touches', { value: [{ clientY: 200 }] });
    target.dispatchEvent(start);
    const move = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.defineProperty(move, 'touches', { value: [{ clientY: 100 }] });
    target.dispatchEvent(move);
    expect(wheel.defaultPrevented).toBe(false);
    expect(move.defaultPrevented).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it('forwards touch drags without hijacking sliders', () => {
    function touch(type: string, y: number, target = document.querySelector('p')!) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: [{ clientY: y }] });
      target.dispatchEvent(event);
      return event;
    }
    touch('touchstart', 200);
    expect(touch('touchmove', 150).defaultPrevented).toBe(true);
    touch('touchend', 150);
    touch('touchstart', 200, document.querySelector('input')!);
    expect(touch('touchmove', 100, document.querySelector('input')!).defaultPrevented).toBe(false);
    expect(send.mock.calls).toEqual([[50]]);
  });
});
