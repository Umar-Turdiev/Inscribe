/** Self-contained: host-owned app scrolling; native-scroll previews opt out. */
export function installAppScrollBridge(doc: Document, send: (delta: number) => void): void {
  if (doc.documentElement.getAttribute('data-scroll-mode') === 'frame') return;
  function scrollsLocally(target: EventTarget | null, delta: number): boolean {
    let element = target instanceof Element ? target : null;
    while (element && element !== doc.body && element !== doc.documentElement) {
      const style = getComputedStyle(element);
      if (/(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1 &&
          (delta < 0 ? element.scrollTop > 0 : element.scrollTop + element.clientHeight < element.scrollHeight - 1)) {
        return true;
      }
      element = element.parentElement;
    }
    return false;
  }
  doc.addEventListener('wheel', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
    if (!delta || scrollsLocally(event.target, delta)) return;
    // Prevent native chaining as well, so browsers that already chain do not scroll twice.
    event.preventDefault();
    send(Math.max(-2048, Math.min(2048, delta)));
  }, { passive: false });

  let touchY: number | null = null;
  doc.addEventListener('touchstart', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    touchY = event.touches.length === 1 && !target?.closest('canvas,input[type="range"],[role="slider"],[data-app-gesture]')
      ? event.touches[0].clientY : null;
  }, { passive: true });
  doc.addEventListener('touchmove', (event) => {
    if (touchY === null || event.touches.length !== 1) { touchY = null; return; }
    const nextY = event.touches[0].clientY;
    const delta = touchY - nextY;
    touchY = nextY;
    if (!delta || event.defaultPrevented || scrollsLocally(event.target, delta)) return;
    event.preventDefault();
    send(Math.max(-2048, Math.min(2048, delta)));
  }, { passive: false });
  doc.addEventListener('touchend', () => { touchY = null; }, { passive: true });
  doc.addEventListener('touchcancel', () => { touchY = null; }, { passive: true });
}
