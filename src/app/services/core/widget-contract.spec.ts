import { validateWidgetSummary, validateWidgetCss, isWidgetOnlyRequest, isWidgetStyleRequest, widgetStyles, widgetAppearance, widgetContentInset, widgetContentBottom, WIDGET_CONTRACT } from './widget-contract';
import { WIDGET_GEOMETRY, WIDGET_SAFE_AREA, widgetSafeAreaFor } from '../../design/widget-geometry';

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
  it('reports the exact bad controls and measured area instead of sending a generic repair loop', () => {
    expect(() => validateWidgetSummary({ ...summary, controls:[{label:'100 ml',width:38,height:44},{label:'200 ml',width:44,height:32}] }))
      .toThrow('"100 ml" 38×44px; "200 ml" 44×32px');
    expect(() => validateWidgetSummary({...summary,documentWidth:160,contentHeight:180})).toThrow('content 160×180px, available 128×150px');
    expect(() => validateWidgetSummary({...summary,documentWidth:160,overflow:[{selector:'div.actions',x:4,y:120,width:156,height:44,display:'grid',minWidth:'156px',padding:'0px 6px',gap:'4px'}]}))
      .toThrow('div.actions: x=4, y=120, 156×44px, min-width=156px, padding=0px 6px');
  });
  it('uses the real minimum home safe area and fits three buttons in one row without enlarging cards', () => {
    expect(WIDGET_GEOMETRY.minCardHeight).toBe(254);
    expect(WIDGET_GEOMETRY.side).toBe(16);
    expect(WIDGET_SAFE_AREA).toEqual({width:124,height:168});
    expect(widgetSafeAreaFor(8)).toEqual({width:140,height:168});
    expect(44*3 + 4*2).toBeLessThanOrEqual(widgetSafeAreaFor(8).width);
    expect(112+8+44).toBeLessThanOrEqual(WIDGET_SAFE_AREA.height);
    expect(WIDGET_CONTRACT).toContain('124px wide by 168px high');
    expect(WIDGET_CONTRACT).toContain('Every requested quick action must remain present');
  });
  it('keeps existing widgets inset and accepts a bounded opt-in on this widget root only', () => {
    expect(widgetContentInset('.home-widget{color:white}')).toBe(16);
    expect(widgetContentInset('.home-widget{--widget-content-inset:8px}')).toBe(8);
    expect(widgetContentInset('.home-widget{--widget-content-inset:8px}.home-widget{--widget-content-inset:16px}')).toBe(16);
    for (const css of ['.app{--widget-content-inset:8px}', '.home-widget .row{--widget-content-inset:8px}', '.home-widget{--widget-content-inset:0px}', '.home-widget{--widget-content-inset:url(https://bad.test)}']) {
      expect(widgetContentInset(css)).toBe(16);
    }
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

it('bounds the lower action area consistently without changing default widget geometry',()=>{
  expect(widgetContentBottom('.home-widget{color:white}')).toBe(62);
  expect(widgetContentBottom('.home-widget{--widget-content-bottom:50px}')).toBe(50);
  expect(widgetContentBottom('.home-widget{--widget-content-bottom:50px}.home-widget{--widget-content-bottom:62px}')).toBe(62);
  expect(widgetSafeAreaFor(16,50)).toEqual({width:124,height:180});
  expect(widgetSafeAreaFor()).toEqual({width:124,height:168});
  for(const css of ['.app{--widget-content-bottom:50px}', '.home-widget .actions{--widget-content-bottom:50px}', '.home-widget{--widget-content-bottom:0px}', '.home-widget{--widget-content-bottom:44px}']) expect(widgetContentBottom(css)).toBe(62);
});
