import { installWidgetNavigation, isWidgetBackgroundOpenRequest } from './widget-navigation';

describe('widget background navigation', () => {
  let cleanup: () => void;
  const open = vi.fn(), report = vi.fn();
  beforeEach(() => {
    open.mockReset().mockResolvedValue(undefined); report.mockReset();
    document.body.innerHTML = '<div id="root"><div class="home-widget" data-widget-interactive><div id="ring"><svg><circle id="arc"/></svg></div><button id="add"><span id="amount">100</span></button><label><input id="field"/></label><div id="custom" data-widget-interactive>Drag me</div></div></div>';
    cleanup = installWidgetNavigation(document,open,report);
  });
  afterEach(() => { cleanup(); document.body.replaceChildren(); });
  it('opens from the ring and empty root even when an old widget marked its entire container interactive', () => {
    document.getElementById('arc')!.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    (document.querySelector('.home-widget') as HTMLElement).click();
    expect(open).toHaveBeenCalledTimes(2);
  });
  it('leaves buttons, fields, custom interactive regions and prevented clicks in place', () => {
    const add = vi.fn(); document.getElementById('add')!.addEventListener('click',add);
    document.getElementById('amount')!.click();
    document.getElementById('field')!.click();
    document.getElementById('custom')!.click();
    const prevented = new MouseEvent('click',{bubbles:true,cancelable:true}); prevented.preventDefault();
    document.getElementById('ring')!.dispatchEvent(prevented);
    expect(add).toHaveBeenCalledOnce(); expect(open).not.toHaveBeenCalled();
  });
  it('recognizes a host navigation request but keeps negative and mixed design requests out of the shortcut', () => {
    expect(isWidgetBackgroundOpenRequest('i want when i press just anyehere not the 3 buttons on the widget i can just open the app')).toBe(true);
    expect(isWidgetBackgroundOpenRequest('Tap the widget background to open its app')).toBe(true);
    expect(isWidgetBackgroundOpenRequest('Tapping the widget background should open the app')).toBe(true);
    expect(isWidgetBackgroundOpenRequest('Do not open the app when I tap the widget background')).toBe(false);
    expect(isWidgetBackgroundOpenRequest('Make the widget background blue and open the app when clicked')).toBe(false);
    expect(isWidgetBackgroundOpenRequest('Tap the widget background to open the Budget app')).toBe(false);
  });
});
