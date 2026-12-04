import { RenderedUiSummary } from './generated-app-design';
import { widgetStyles } from './widget-contract';

export type AppSurface = 'app' | 'widget';
export interface VisualReference { appId: string; view: AppSurface }
export interface VisualFrame { view: AppSurface; summary: RenderedUiSummary; purpose?: 'edit-target' | 'style-reference'; appId?: string; title?: string }

export function visualReport(frames: VisualFrame[]): string {
  return JSON.stringify(frames.map(({ view, summary, purpose, appId, title }) => ({ view, purpose, appId, title,
    viewport: { width: summary.viewportWidth, height: summary.viewportHeight },
    content: { width: summary.documentWidth, height: summary.contentHeight },
    controls: summary.controls, overflow: summary.overflow ?? [], headings: summary.headings, text: summary.text ?? [],
    screenshot: summary.screenshot ? `${summary.screenshot.width}x${summary.screenshot.height} PNG attached` : summary.captureError || 'unavailable',
  })));
}

export function parseVisualReview(raw: string): { status: 'pass' | 'patch'; reason: string; css: Array<{find: string; replace: string}> } {
  const value = JSON.parse(raw.trim().replace(/^```json\s*/i, '').replace(/\s*```$/, ''));
  if (value?.status === 'pass' && value.css === undefined) value.css = [];
  if (!value || !['pass', 'patch'].includes(value.status) || typeof value.reason !== 'string' || value.reason.length > 800 ||
      !Array.isArray(value.css) || value.css.length > 6 ||
      Object.keys(value).some(key => !['status', 'reason', 'css'].includes(key)) ||
      value.css.some((edit: {find?: unknown; replace?: unknown}) => !edit || typeof edit.find !== 'string' || typeof edit.replace !== 'string') ||
      value.status === 'pass' && value.css.length || value.status === 'patch' && !value.css.length) {
    throw new Error('Visual review did not return a bounded CSS-only decision.');
  }
  return value;
}

export function existingWidgetCss(css: string): string {
  return css.match(/\/\* INSCRIBE WIDGET STYLE START \*\/([\s\S]*?)\/\* INSCRIBE WIDGET STYLE END \*\//)?.[1].trim() ?? widgetStyles(css);
}

export function replaceWidgetCss(css: string, widgetCss: string): string {
  return css.replace(/\/\* INSCRIBE WIDGET STYLE START \*\/[\s\S]*?\/\* INSCRIBE WIDGET STYLE END \*\//g, '').trimEnd() +
    `\n/* INSCRIBE WIDGET STYLE START */\n${widgetCss}\n/* INSCRIBE WIDGET STYLE END */`;
}

/** Return changed declarations only, so the existing color-only validator can check a review patch. */
export function changedCssDeclarations(before: string, after: string): string {
  const declarations = (css: string): Map<string, Map<string, string>> => {
    const sheet = new CSSStyleSheet(); sheet.insertRule(`@media all { ${css} }`, 0);
    const result = new Map<string, Map<string, string>>();
    const visit = (rules: CSSRuleList, parent: string) => {
      for (const rule of Array.from(rules)) {
        if (rule.type === 1) {
          const item = rule as CSSStyleRule;
          const key = parent + item.selectorText;
          const values = result.get(key) ?? new Map<string, string>();
          for (let at = 0; at < item.style.length; at++) values.set(item.style[at], item.style.getPropertyValue(item.style[at]) + (item.style.getPropertyPriority(item.style[at]) ? ' !important' : ''));
          result.set(key, values);
        } else if ('cssRules' in rule) visit((rule as CSSGroupingRule).cssRules, parent + rule.cssText.slice(0, rule.cssText.indexOf('{')));
        else result.set(parent + rule.cssText, new Map([['unsupported-rule', rule.cssText]]));
      }
    };
    visit(sheet.cssRules, ''); return result;
  };
  const old = declarations(before), next = declarations(after);
  const changed: string[] = [];
  for (const selector of new Set([...old.keys(), ...next.keys()])) {
    const previous = old.get(selector), updated = next.get(selector);
    for (const property of new Set([...(previous?.keys() ?? []), ...(updated?.keys() ?? [])])) {
      if (previous?.get(property) !== updated?.get(property)) changed.push(`${property}:${updated?.get(property) ?? 'initial'};`);
    }
  }
  return changed.length ? `.changed{${changed.join('')}}` : '';
}
