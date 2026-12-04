export interface WidgetGlassControl { x: number; y: number; width: number; height: number; disabled: boolean; kind?: 'button' | 'field' }

export function validWidgetGlassControls(value: unknown): value is WidgetGlassControl[] {
  return Array.isArray(value) && value.length <= 8 && value.every(item => item &&
    ['x','y','width','height'].every(key => typeof item[key] === 'number' && Number.isFinite(item[key])) &&
    item.x >= 0 && item.x <= 720 && item.y >= 0 && item.y <= 1000 &&
    item.width > 0 && item.width <= 720 && item.height > 0 && item.height <= 400 && typeof item.disabled === 'boolean' &&
    (item.kind === undefined || item.kind === 'button' || item.kind === 'field'));
}

/** Serialized into the widget sandbox. The host paints behind native, interactive buttons. */
export function installWidgetGlass(doc: Document, send: (controls: WidgetGlassControl[]) => void): void {
  doc.documentElement.dataset['widgetGlass'] = 'true';
  let queued = 0, previous = '';
  const watched = new Set<Element>();
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(queue) : null;
  function report() {
    queued = 0;
    const buttons = [...doc.querySelectorAll<HTMLButtonElement | HTMLInputElement>('.home-widget button:not([data-glass-ignore]),.home-widget input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=hidden]):not([type=file]):not([data-glass-ignore])')].slice(0, 8);
    for (const old of watched) if (!buttons.includes(old as HTMLButtonElement | HTMLInputElement)) { resize?.unobserve(old); watched.delete(old); }
    const controls = buttons.flatMap(button => {
      if (!watched.has(button)) { resize?.observe(button); watched.add(button); }
      const rect = button.getBoundingClientRect(), style = getComputedStyle(button);
      if (!rect.width || !rect.height || style.visibility === 'hidden') return [];
      // Keep the existing compact 34px visual pill inside its 44px touch target.
      const inset = button.matches('.home-widget>button') ? Math.min(5, rect.height / 4) : 0;
      const control: WidgetGlassControl = { x: Math.max(0, rect.left), y: Math.max(0, rect.top + inset), width: rect.width,
        height: rect.height - inset * 2, disabled: button.disabled };
      if (button.tagName === 'INPUT') control.kind = 'field';
      return [control];
    });
    const signature = JSON.stringify(controls);
    if (signature !== previous) { previous = signature; send(controls); }
  }
  function queue() { if (!queued) queued = requestAnimationFrame(report); }
  const observer = new MutationObserver(queue);
  const root = doc.getElementById('root');
  if (root) observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled','class','style'] });
  doc.addEventListener('pointerdown', queue, { passive: true });
  doc.addEventListener('pointerup', queue, { passive: true });
  doc.addEventListener('pointercancel', queue, { passive: true });
  doc.defaultView?.addEventListener('resize', queue);
  doc.defaultView?.addEventListener('pagehide', () => { observer.disconnect(); resize?.disconnect(); cancelAnimationFrame(queued); }, { once: true });
  queue();
}

export const WIDGET_GLASS_STYLE = `
/* The native textfield skin can paint a rectangular inset over the rounded glass in WebKit. */
.home-widget input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=hidden]):not([type=file]){appearance:none;-webkit-appearance:none;background-image:none}
.home-widget input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=hidden]):not([type=file]):focus{outline:2px solid rgb(255 255 255 / 88%);outline-offset:-3px;border-radius:999px}
html[data-widget-glass] .home-widget button:not([data-glass-ignore]){background:transparent!important;color:var(--widget-foreground,#fff)!important;box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}
html[data-widget-glass] .home-widget button:not([data-glass-ignore])::before{background:transparent!important;box-shadow:none!important}
html[data-widget-light=true] .home-widget input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]){background:rgb(35 25 18 / 78%)!important;color:#fff!important;caret-color:#fff!important}
html[data-widget-light=true] .home-widget input::placeholder{color:#fff!important;opacity:1!important}
html[data-widget-glass] .home-widget input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=hidden]):not([type=file]):not([data-glass-ignore]){background:transparent!important;box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}
html[data-widget-light=true][data-widget-glass] .home-widget :is(button,input):not([data-glass-ignore]){color:#fff!important;caret-color:#fff!important}
html[data-widget-light=true][data-widget-glass] .home-widget .widget-amount>span{color:#fff!important;opacity:1!important}
`;
