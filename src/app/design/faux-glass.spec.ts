import { FAUX_GLASS, GLASS_BUTTON_STYLE } from './faux-glass';
import { luminance } from './palette';

it('keeps dark glass button text readable over the brightest background', () => {
  const sheet=new CSSStyleSheet(); sheet.insertRule(`@media all {${GLASS_BUTTON_STYLE}}`,0);
  const rules=Array.from((sheet.cssRules[0] as CSSGroupingRule).cssRules) as CSSStyleRule[];
  const foreground=rules.find(rule=>rule.selectorText.includes(':is('))!.style.getPropertyValue('color');
  const alpha=Number(FAUX_GLASS.dark.match(/\/\s*(\d+)%/)![1])/100;
  const channel=255*(1-alpha), background=`rgb(${channel},${channel},${channel})`;
  const a=luminance(foreground),b=luminance(background);
  expect((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toBeGreaterThanOrEqual(4.5);
});
