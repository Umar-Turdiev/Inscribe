import { signal } from '@angular/core';
import { sameColor, WIDGET_PALETTES } from '../../design/palette';
import { widgetAppearance, widgetStyles } from './widget-contract';
import { recolorWidgetCss, WidgetRestyleService } from './widget-restyle';

describe('installed widget palette update', () => {
  beforeEach(() => localStorage.clear());
  const css = '.app{background:white;color:black}.home-widget{--widget-background:#aadd22;--widget-foreground:#112200;color:#112200}.home-widget .number{color:#112200}.home-widget .label{color:#76643a}.home-widget .warning{color:#ff0000}';
  it('updates only scoped widget colors, retaining the full app and meaningful status colors', () => {
    const result = recolorWidgetCss(css,WIDGET_PALETTES.lagoon);
    expect(result.startsWith(css)).toBe(true);
    expect(widgetAppearance(result)).toEqual({background:WIDGET_PALETTES.lagoon.color,foreground:WIDGET_PALETTES.lagoon.ink,edge:WIDGET_PALETTES.lagoon.edge});
    const styles = widgetStyles(result);
    const sheet = new CSSStyleSheet(); sheet.insertRule(`@media all { ${styles} }`,0);
    const numberColors: string[] = [], warningColors: string[] = [], labelColors: string[] = [];
    const read = (rules: CSSRuleList): void => { for (const rule of Array.from(rules)) {
      if (rule.type === 1 && (rule as CSSStyleRule).selectorText === '.home-widget .number') numberColors.push((rule as CSSStyleRule).style.color);
      if (rule.type === 1 && (rule as CSSStyleRule).selectorText === '.home-widget .warning') warningColors.push((rule as CSSStyleRule).style.color);
      if (rule.type === 1 && (rule as CSSStyleRule).selectorText === '.home-widget .label') labelColors.push((rule as CSSStyleRule).style.color);
      else if ('cssRules' in rule) read((rule as CSSGroupingRule).cssRules);
    } };
    read(sheet.cssRules);
    expect(sameColor(numberColors.at(-1)!,WIDGET_PALETTES.lagoon.ink)).toBe(true);
    expect(sameColor(labelColors.at(-1)!,WIDGET_PALETTES.lagoon.ink)).toBe(true);
    expect(warningColors.every(color=>sameColor(color,'#ff0000'))).toBe(true);
    expect(styles).not.toContain('.app');
    const repeated = recolorWidgetCss(result + '\n.extra-app-style{color:blue}',WIDGET_PALETTES.berry);
    expect(repeated).toContain('.extra-app-style{color:blue}');
    expect(repeated.length).toBeLessThan(result.length + 100);
  });
  it('saves separate CSS-only versions once and leaves future edits and generated apps alone', async () => {
    const apps = signal<any[]>([{id:'one',title:'Habit tracker',runtimeKind:'react-v1',activeVersionId:'one-v1'},
      {id:'two',title:'Another habit tracker',runtimeKind:'react-v1',activeVersionId:'two-v1'},
      {id:'starter-workout',title:'Workout tracker',runtimeKind:'react-v1',activeVersionId:'user-edited-starter'}]);
    const artifacts = new Map(apps().map(app=>[app.id,{appId:app.id,versionId:app.activeVersionId,source:'original source',javascript:'original executable',digest:'original hash',hasWidget:true,css}]));
    const registry = {apps,getApp:(id:string)=>apps().find(app=>app.id===id),getCodeArtifact:vi.fn(async(id:string)=>artifacts.get(id)),
      installCodeVersion:vi.fn(async(id:string,artifact:any)=>{artifacts.set(id,artifact);apps.update(items=>items.map(app=>app.id===id?{...app,activeVersionId:artifact.versionId}:app));})};
    await new WidgetRestyleService(registry as any).applyOnce();
    expect(registry.installCodeVersion).toHaveBeenCalledTimes(2);
    expect(artifacts.get('starter-workout')!.css).toBe(css);
    const colors = registry.installCodeVersion.mock.calls.map(([,artifact])=>{
      expect(artifact.source).toBe('original source');expect(artifact.javascript).toBe('original executable');expect(artifact.digest).toBe('original hash');
      return widgetAppearance(artifact.css).background;
    });
    expect(new Set(colors).size).toBe(2);
    artifacts.get('one')!.css='user selected color';
    await new WidgetRestyleService(registry as any).applyOnce();
    expect(registry.installCodeVersion).toHaveBeenCalledTimes(2);
    expect(artifacts.get('one')!.css).toBe('user selected color');
  });
});
