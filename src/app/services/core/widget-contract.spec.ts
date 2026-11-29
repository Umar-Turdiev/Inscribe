import { validateWidgetSummary, validateWidgetCss, isWidgetOnlyRequest, isWidgetStyleRequest, widgetStyles, widgetAppearance, WIDGET_CONTRACT } from './widget-contract';

describe('widget safe area checks', () => {
  it('accepts a scoped ambient edge color without allowing external paint assets', () => {
    expect(widgetAppearance('.home-widget{--widget-background:#151713;--widget-foreground:#f2f3e9;--widget-edge:#6b7566}')).toEqual({ background:'#151713', foreground:'#f2f3e9', edge:'#6b7566' });
    expect(widgetAppearance('.home-widget{--widget-edge:url(https://example.com/paint)}').edge).toBeUndefined();
    expect(WIDGET_CONTRACT).toContain('edges brighter');
    expect(WIDGET_CONTRACT).toContain('never the automatic palette for every card');
  });
  const summary = { viewportWidth: 128, documentWidth: 128, viewportHeight: 150, contentHeight: 150,
    controls: [{ label: 'Add cup', width: 128, height: 44 }], unlabeledInputs: 0, headings: [] };
  it('permits compact accessible widgets', () => expect(() => validateWidgetSummary(summary)).not.toThrow());
  it('rejects horizontal and vertical overflow before saving', () => {
    expect(() => validateWidgetSummary({ ...summary, documentWidth: 300 })).toThrow('safe area');
    expect(() => validateWidgetSummary({ ...summary, contentHeight: 180 })).toThrow('safe area');
  });
  it('rejects small widget controls', () => {
    expect(() => validateWidgetSummary({ ...summary, controls: [{ label: 'Add', width: 30, height: 44 }] })).toThrow('44px');
    expect(() => validateWidgetSummary({ ...summary, controls: [{ label: 'Add', width: 128, height: 32 }] })).toThrow('44px');
  });
  it('limits isolated widget edits to requests about the widget', () => {
    expect(isWidgetOnlyRequest('Add a useful home widget. Keep the full app unchanged.')).toBe(true);
    expect(isWidgetOnlyRequest('Change the app and widget to white mode')).toBe(false);
    expect(isWidgetOnlyRequest('Change the app font')).toBe(false);
    expect(isWidgetOnlyRequest('Change the app font. Keep the widget unchanged.')).toBe(false);
    expect(isWidgetOnlyRequest('Add a home widget for this app')).toBe(true);
    expect(isWidgetOnlyRequest('Make the app white and update the widget too')).toBe(false);
  });
  it('allows typography changes without regenerating widget calculations', () => {
    expect(isWidgetStyleRequest('make that % much bigger in the widget')).toBe(true);
    expect(isWidgetStyleRequest('move the percentage above the label in the widget')).toBe(true);
    expect(isWidgetStyleRequest('Make the percentage bigger in the widget. Preserve its longest-streak calculations.')).toBe(true);
    expect(isWidgetStyleRequest('Move the longest streak under the percentage in the widget')).toBe(true);
    expect(isWidgetStyleRequest('Make the Win rate label 12px in the widget')).toBe(true);
    expect(isWidgetStyleRequest('Make that label sentence case in the widget')).toBe(true);
    expect(isWidgetStyleRequest('change to the longest streak in the widget')).toBe(false);
    expect(isWidgetStyleRequest('add a button to the widget')).toBe(false);
    expect(WIDGET_CONTRACT).toContain('no fixed internal template or font-size ceiling');
    expect(WIDGET_CONTRACT).not.toContain('38–52px');
  });
  it('allows scoped responsive styling and rejects rules affecting the full app', () => {
    expect(() => validateWidgetCss('.home-widget{display:flex}.home-widget button{height:44px}@media(max-width:160px){.home-widget .metric{font-size:24px}}')).not.toThrow();
    expect(() => validateWidgetCss('body{background:black}')).toThrow('selector "body" is outside .home-widget');
    expect(() => validateWidgetCss('.home-widget button, .app button{color:white}')).toThrow('.app button');
    expect(() => validateWidgetCss('.home-widget + main{display:none}')).toThrow('outside .home-widget');
  });
  it('keeps full-app theme rules out of widgets and lets a widget choose its own whole-card surface', () => {
    const css = ':root{color:black;background:white}.app{padding:40px}.home-widget{--widget-background:#dfff80;--widget-foreground:#1c201b;color:var(--widget-foreground)}@media(max-width:160px){.home-widget button{height:44px}.app button{color:red}}';
    const widget = widgetStyles(css);
    expect(widget).toContain('.home-widget');
    expect(widget).toContain('@media');
    expect(widget).not.toContain(':root');
    expect(widget).not.toContain('.app');
    expect(widgetAppearance(css)).toEqual({ background: '#dfff80', foreground: '#1c201b' });
    expect(widgetAppearance('.home-widget{--widget-background:url(https://example.com/image)}').background).toBe('#1c1e20');
    expect(widgetStyles('.app{color:white}.home-widget{color:black}')).toBe(widgetStyles('.app{color:red}.extra-app-rule{display:flex}.home-widget{color:black}'));
  });
});
