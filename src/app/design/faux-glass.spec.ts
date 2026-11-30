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

it('keeps white text readable for the brightest normal, pressed and dark tinted fills', () => {
  const contrast=(background:string)=>1.05/(luminance(background)+.05);
  for (const amount of [FAUX_GLASS.tint,FAUX_GLASS.tintPressed,FAUX_GLASS.tint*.96+4]) {
    const channel=255*amount/100 + 26*(1-amount/100);
    expect(contrast(`rgb(${channel},${channel},${channel})`)).toBeGreaterThanOrEqual(4.5);
  }
  // Worst case: a white tint and white backdrop, with the dark-base layer composited below.
  const tint=FAUX_GLASS.darkTint/100,base=FAUX_GLASS.darkTintBase/100;
  const channel=255*(tint+(1-tint)*(1-base));
  expect(contrast(`rgb(${channel},${channel},${channel})`)).toBeGreaterThanOrEqual(4.5);
});
