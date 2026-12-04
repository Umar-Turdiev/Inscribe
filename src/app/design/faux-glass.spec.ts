import { FAUX_GLASS, GLASS_BUTTON_STYLE, glassTintInk } from './faux-glass';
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

it('keeps the requested colored glass fills readable at normal, pressed and hover strengths', () => {
  const colors=['#1a5bdf','#ff0000','#5efbf4','#ff7700','#8100ff','#e0e2e8','#ffffff'];
  const serialized = new Function('color','amount',`return (${glassTintInk.toString()})(color,amount)`);
  for (const color of colors) {
    const ink=serialized(color,FAUX_GLASS.tintPressed), foreground=luminance(ink);
    for (const amount of [FAUX_GLASS.tint,FAUX_GLASS.tintPressed,FAUX_GLASS.tint*.96+4]) {
      const rgb=[1,3,5].map(index=>parseInt(color.slice(index,index+2),16)*amount/100 + 26*(1-amount/100));
      const background=luminance(`rgb(${rgb.join(',')})`);
      expect((Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05)).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(glassTintInk('var(--inscribe-accent)',FAUX_GLASS.tint)).toBe('var(--inscribe-glass-accent-ink,#fff)');
  const tint=FAUX_GLASS.darkTint/100,base=FAUX_GLASS.darkTintBase/100;
  const channel=255*(tint+(1-tint)*(1-base));
  expect(1.05/(luminance(`rgb(${channel},${channel},${channel})`)+.05)).toBeGreaterThanOrEqual(4.5);
});
