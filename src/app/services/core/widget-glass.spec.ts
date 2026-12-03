import { installWidgetGlass, validWidgetGlassControls, WIDGET_GLASS_STYLE } from './widget-glass';

describe('widget glass geometry', () => {
  let listeners: Array<{ target: EventTarget; type: string; listener: EventListenerOrEventListenerObject; capture: boolean }>;
  beforeEach(() => {
    listeners = [];
    for (const target of [document, window]) {
      const add = target.addEventListener.bind(target);
      vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
        listeners.push({ target, type, listener, capture: options === true || typeof options === 'object' && !!options.capture });
        add(type, listener, options);
      });
    }
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => {
    window.dispatchEvent(new Event('pagehide'));
    for (const { target, type, listener, capture } of listeners) target.removeEventListener(type, listener, capture);
    delete document.documentElement.dataset['widgetGlass']; document.body.replaceChildren();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  });
  it('reports compact visual pills while preserving native 44px targets and button behavior', async () => {
    document.body.innerHTML = '<div id="root"><section class="home-widget"><button>Start</button></section></div>';
    const button = document.querySelector('button')!;
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ left: 5, top: 70, width: 100, height: 44 } as DOMRect);
    const send = vi.fn(), click = vi.fn(); button.addEventListener('click', click);
    new Function('doc', 'send', `(${installWidgetGlass.toString()})(doc, send)`)(document, send);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith([{ x: 5, y: 75, width: 100, height: 34, disabled: false }]));
    button.click(); expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector('canvas')).toBeNull(); expect(button.getBoundingClientRect().height).toBe(44);
    vi.mocked(button.getBoundingClientRect).mockReturnValue({ left: 5, top: 70, width: 100, height: 43.994 } as DOMRect);
    button.disabled = true;
    await vi.waitFor(() => expect(send.mock.calls.at(-1)![0][0].disabled).toBe(true));
    expect(send.mock.calls.at(-1)![0][0].height).toBeCloseTo(33.994);
    expect(document.documentElement.dataset['widgetGlass']).toBe('true');
  });
  it('rejects malformed or unbounded surfaces from an opaque widget', () => {
    const valid = { x: 5, y: 50, width: 44, height: 44, disabled: false };
    expect(validWidgetGlassControls([valid])).toBe(true);
    for (const invalid of [{ ...valid, x: -1 }, { ...valid, height: Infinity }, { ...valid, width: 9000 }, { ...valid, disabled: 'no' }]) {
      expect(validWidgetGlassControls([invalid])).toBe(false);
    }
    expect(validWidgetGlassControls(Array(9).fill(valid))).toBe(false);
  });
  it('reports text fields beside their circular action without changing native inputs', async () => {
    document.body.innerHTML = '<div id="root"><section class="home-widget"><form><input aria-label="Amount"><button>+</button></form></section></div>';
    const field = document.querySelector('input')!, button = document.querySelector('button')!;
    vi.spyOn(field, 'getBoundingClientRect').mockReturnValue({ left: 5, top: 90, width: 90, height: 44 } as DOMRect);
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ left: 103, top: 90, width: 44, height: 44 } as DOMRect);
    const send = vi.fn(); installWidgetGlass(document, send);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith([
      { x: 5, y: 90, width: 90, height: 44, disabled: false, kind: 'field' },
      { x: 103, y: 90, width: 44, height: 44, disabled: false },
    ]));
    expect(validWidgetGlassControls(send.mock.calls.at(-1)![0])).toBe(true);
    field.value = '12.50'; expect(field.value).toBe('12.50');
  });
});

it('keeps focused widget field outlines inside the pill instead of outside the clipped iframe',()=>{
  const style=document.createElement('style');style.textContent='.home-widget input:focus-visible{outline:2px solid white;outline-offset:2px}'+WIDGET_GLASS_STYLE;document.head.append(style);
  const wrapper=document.createElement('div');wrapper.className='home-widget';wrapper.style.overflow='hidden';const input=document.createElement('input');input.setAttribute('aria-label','Grams');wrapper.append(input);document.body.append(wrapper);
  try {input.focus();const computed=getComputedStyle(input);expect(document.activeElement).toBe(input);expect(computed.outlineOffset).toBe('-3px');expect(computed.borderRadius).toBe('999px');expect(computed.outline).toContain('2px');} finally {wrapper.remove();style.remove();}
});

it('removes the native field skin and gradient without disabling editing or the inset focus ring',()=>{
  const style=document.createElement('style');style.textContent='input{appearance:auto;-webkit-appearance:textfield;background-image:linear-gradient(black,white)}'+WIDGET_GLASS_STYLE;document.head.append(style);
  const wrapper=document.createElement('div');wrapper.className='home-widget';const input=document.createElement('input');wrapper.append(input);document.body.append(wrapper);
  try {input.focus();input.value='300';const computed=getComputedStyle(input);expect(computed.appearance).toBe('none');expect(computed.backgroundImage).toBe('none');expect(computed.outlineOffset).toBe('-3px');expect(document.activeElement).toBe(input);expect(input.value).toBe('300');} finally {wrapper.remove();style.remove();}
});
