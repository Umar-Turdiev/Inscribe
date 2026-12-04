import { Injectable, signal } from '@angular/core';
import { MicroAppRegistryService } from './micro-app-registry';
import { luminance, MaterialPalette, PALETTES, sameColor, suggestPalette } from '../../design/palette';
import { widgetAppearance, widgetStyles } from './widget-contract';
import { STARTER_IDS } from './starter-apps';

const KEY = 'inscribe.widget-reference-style.v4';
const MARKER = '/* INSCRIBE REFERENCE PALETTE V4 */';
const END = '/* INSCRIBE REFERENCE PALETTE END */';

/** Only widget-scoped CSS changes. The app stylesheet, source and records stay intact. */
export function recolorWidgetCss(css: string, palette: MaterialPalette): string {
  const original = css.replace(/\n\/\* INSCRIBE REFERENCE PALETTE V\d+ \*\/[\s\S]*?(?:\/\* INSCRIBE REFERENCE PALETTE END \*\/|$)/g, '');
  const previous = widgetAppearance(original);
  const sheet = new CSSStyleSheet();
  sheet.insertRule(`@media all { ${widgetStyles(original)} }`, 0);
  const overrides = (rules: CSSRuleList): string => Array.from(rules).map(rule => {
      if (rule.type === 1) {
        const item = rule as CSSStyleRule, style = item.style, changed: string[] = [];
        for (const property of ['color', 'caret-color', '-webkit-text-fill-color']) {
          const value = style.getPropertyValue(property), light = luminance(value), base = luminance(palette.color);
          const darkText = /^(?:#[\da-f]{3,8}|rgba?\([\d\s.,%/]+\)|black)$/i.test(value.trim()) &&
            light < .16 && (Math.max(light,base)+.05)/(Math.min(light,base)+.05) < 4.5;
          if (sameColor(value, previous.foreground) || darkText) changed.push(`${property}:${palette.ink}${style.getPropertyPriority(property) ? '!important' : ''}`);
        }
        return changed.length ? `${item.selectorText}{${changed.join(';')}}` : '';
      }
      if ('cssRules' in rule && rule.type !== 7) {
        const nested = overrides((rule as CSSGroupingRule).cssRules);
        return nested ? rule.cssText.slice(0,rule.cssText.indexOf('{'))+'{'+nested+'}' : '';
      }
      return '';
  }).join('\n');
  return original + '\n' + MARKER + '\n' + overrides(sheet.cssRules) +
    `\n.home-widget{--widget-background:${palette.color};--widget-foreground:${palette.ink};--widget-edge:${palette.edge};color:var(--widget-foreground)}\n${END}`;
}

/** One retrofit of installed widgets. Later generated or user-edited palettes remain unrestricted. */
@Injectable({ providedIn: 'root' })
export class WidgetRestyleService {
  readonly error = signal(false);
  private pending: Promise<void> | null = null;
  constructor(private readonly registry: MicroAppRegistryService) {}
  applyOnce(): Promise<void> {
    if (localStorage.getItem(KEY)) return Promise.resolve();
    return this.pending ??= this.apply().finally(() => { this.pending = null; });
  }
  private async apply(): Promise<void> {
    this.error.set(false);
    try {
      // Reserve the four built-in pairs, so custom apps do not repeat their neighbors.
      const used = ['workout', 'focus', 'budget', 'reminders'].map(key => PALETTES[key as keyof typeof PALETTES].color);
      const apps = [...this.registry.apps()];
      for (const app of apps) {
        if (app.runtimeKind !== 'react-v1' || STARTER_IDS.includes(app.id)) continue;
        const artifact = await this.registry.getCodeArtifact(app.id);
        if (!artifact?.hasWidget) continue;
        if (artifact.css.includes(MARKER)) { used.push(widgetAppearance(artifact.css).background); continue; }
        const palette = suggestPalette(app.title, used);
        if (this.registry.getApp(app.id)?.activeVersionId !== artifact.versionId) continue;
        await this.registry.installCodeVersion(app.id, { ...artifact,
          versionId: `widget-style-${crypto.randomUUID()}`, createdAt: Date.now(), css: recolorWidgetCss(artifact.css, palette),
        });
        used.push(palette.color);
      }
      localStorage.setItem(KEY, '1');
    } catch { this.error.set(true); }
  }
}
