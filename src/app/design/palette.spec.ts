import { PALETTES, suggestPalette, createPalette, luminance, contrastInk } from './palette';
describe('approved palette pairs',()=>{
  it('keeps the four requested colors exact and the budget text white',()=>{
    expect([PALETTES.workout.color,PALETTES.workout.edge]).toEqual(['rgb(11, 65, 63)','#57cfa4']);
    expect([PALETTES.focus.color,PALETTES.focus.edge]).toEqual(['rgb(19, 25, 45)','#3e4b83']);
    expect([PALETTES.budget.color,PALETTES.budget.edge,PALETTES.budget.ink]).toEqual(['rgb(231, 143, 53)','#f7ecdd','#ffffff']);
    expect([PALETTES.reminders.color,PALETTES.reminders.edge]).toEqual(['rgb(23, 21, 27)','#964b66']);
  });
  it('suggests stable varied pairs with brighter edges and readable derived ink',()=>{
    const themes=['garden','recipes','travel','journal','music','books'];
    const colors=themes.map(theme=>suggestPalette(theme));
    expect(new Set(colors.map(color=>color.color)).size).toBeGreaterThan(3);
    for(const [index,color] of colors.entries()){
      expect(color).toEqual(suggestPalette(themes[index]));
      expect(luminance(color.edge)).toBeGreaterThan(luminance(color.color));
      const a=luminance(color.color),b=luminance(color.ink);
      expect((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('uses approved intent families and recovers from invalid paint values',()=>{
    expect(suggestPalette('weekly expenses')).toBe(PALETTES.budget);
    expect(suggestPalette('focus timer')).toBe(PALETTES.focus);
    expect(createPalette('url(https://example.com/image)').color).toBe('#3f4743');
    expect(contrastInk('rgb(11, 65, 63)')).toBe('#faf8f3');
  });
});
