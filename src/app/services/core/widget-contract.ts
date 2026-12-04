import { RenderedUiSummary } from './generated-app-design';
import { WIDGET_SAFE_AREA } from '../../design/widget-geometry';
import { isWidgetBackgroundOpenRequest } from './widget-navigation';

export function isWidgetOnlyRequest(request: string): boolean {
  if (/\bboth\b|\bapp\s+and\s+(?:its\s+|the\s+)?widget\b|\bwidget\s+and\s+(?:the\s+|its\s+)?app\b/i.test(request)) return false;
  if (isWidgetBackgroundOpenRequest(request)) return true;
  const targets = request.split(/[.;]|\b(?:and|but|while)\b/i).flatMap((clause) => {
    if (/^\s*(?:keep|preserve|retain|leave|do not|don't|dont|without)\b/i.test(clause)) return [];
    const action = clause.match(/\b(?:add|create|build|design|redesign|restyle|fix|edit|update|change|improve|make|turn)\b([\s\S]*)/i);
    const target = action?.[1].match(/\b(widgets?|app)\b/i)?.[1].toLowerCase();
    return target ? [target] : [];
  });
  return targets.some((target) => target.startsWith('widget')) && !targets.includes('app');
}

/** A size/color/position edit can retain the widget's component and record calculations. */
export function isWidgetStyleRequest(request: string): boolean {
  const active = request.split(/[.;]|\b(?:and|but|while)\b/i)
    .filter((clause) => !/^\s*(?:keep|preserve|retain|leave|do not|don't|dont|without)\b/i.test(clause)).join('. ');
  if (/\b(?:calculate|formula|schema|collection|save|store|track|implement)\b|\b(?:show|use|change|switch|display)\b[^.;]{0,45}\b(?:longest|current|best)[ -]+streak\b|\b(?:add|remove|create)\s+(?:(?:a|the|new)\s+)?(?:button|field|input|metric|feature|interaction)\b/i.test(active)) return false;
  return /\b(?:bigger|larger|smaller|font|typography|colou?r|background|contrast|spacing|padding|margin|alignment|position|move|reposition|resize|rounded|radius|uppercase|lowercase)\b|\b\d+(?:\.\d+)?(?:px|rem|em)\b|\b(?:sentence|title)\s+case\b/i.test(active);
}

/** Full-app global selectors and theme overrides must not leak into the home card. */
export function widgetStyles(css: string): string {
  const sheet = new CSSStyleSheet();
  try { sheet.insertRule(`@media all { ${css} }`, 0); } catch { return ''; }
  const collect = (rules: CSSRuleList): string => Array.from(rules).map((rule) => {
    if (rule.type === 1) {
      const style = rule as CSSStyleRule;
      return style.selectorText.split(',').every((selector) => /^\s*\.home-widget(?=$|[\s.#[:>])/.test(selector) && !/[+~]/.test(selector)) ? rule.cssText : '';
    }
    if (rule.type === 7) return (rule as CSSKeyframesRule).name.startsWith('widget-') ? rule.cssText : '';
    if ('cssRules' in rule) {
      const nested = collect((rule as CSSGroupingRule).cssRules);
      return nested ? rule.cssText.slice(0, rule.cssText.indexOf('{')) + '{' + nested + '}' : '';
    }
    return '';
  }).filter(Boolean).join('\n');
  return collect(sheet.cssRules);
}

export function widgetAppearance(css: string): { background: string; foreground: string; edge?: string } {
  const appearance: { background: string; foreground: string; edge?: string } = { background: '#1c1e20', foreground: '#f6f6f4' };
  const sheet = new CSSStyleSheet();
  try { sheet.insertRule(`@media all { ${widgetStyles(css)} }`, 0); } catch { return appearance; }
  const visit = (rules: CSSRuleList): void => {
    for (const rule of Array.from(rules)) {
      if (rule.type === 1 && (rule as CSSStyleRule).selectorText.trim() === '.home-widget') {
        const style = (rule as CSSStyleRule).style;
        for (const [key, variable] of [['background', '--widget-background'], ['foreground', '--widget-foreground'], ['edge', '--widget-edge']] as const) {
          const value = style.getPropertyValue(variable).trim();
          if (/^(?:#[\da-f]{3,8}|(?:rgb|hsl)a?\([\d\s.,%/]+\)|black|white)$/i.test(value)) appearance[key] = value;
        }
      } else if ('cssRules' in rule && rule.type !== 7) visit((rule as CSSGroupingRule).cssRules);
    }
  };
  visit(sheet.cssRules);
  return appearance;
}

/** Geometry is opt-in per widget; existing text-heavy widgets keep the normal safe inset. */
export function widgetContentInset(css: string): 8 | 16 {
  let inset: 8 | 16 = 16;
  const sheet = new CSSStyleSheet();
  try { sheet.insertRule(`@media all { ${widgetStyles(css)} }`,0); } catch { return inset; }
  const visit = (rules: CSSRuleList): void => {
    for (const rule of Array.from(rules)) {
      if (rule.type === 1 && (rule as CSSStyleRule).selectorText.trim() === '.home-widget') {
        const value = (rule as CSSStyleRule).style.getPropertyValue('--widget-content-inset').trim();
        if (value === '8px' || value === '16px') inset = value === '8px' ? 8 : 16;
      } else if ('cssRules' in rule && rule.type !== 7) visit((rule as CSSGroupingRule).cssRules);
    }
  };
  visit(sheet.cssRules);
  return inset;
}

/** A bounded footer opt-in leaves the host's 44px app-name target plus a 6px gap. */
export function widgetContentBottom(css: string): 50 | 62 {
  let bottom: 50 | 62 = 62;
  const sheet = new CSSStyleSheet();
  try { sheet.insertRule(`@media all { ${widgetStyles(css)} }`,0); } catch { return bottom; }
  const visit = (rules: CSSRuleList): void => {
    for (const rule of Array.from(rules)) {
      if (rule.type === 1 && (rule as CSSStyleRule).selectorText.trim() === '.home-widget') {
        const value = (rule as CSSStyleRule).style.getPropertyValue('--widget-content-bottom').trim();
        if (value === '50px' || value === '62px') bottom = value === '50px' ? 50 : 62;
      } else if ('cssRules' in rule && rule.type !== 7) visit((rule as CSSGroupingRule).cssRules);
    }
  };
  visit(sheet.cssRules); return bottom;
}

export function validateWidgetCss(css: string): void {
  if (!css.trim()) return;
  if (css.length > 4_000 || /@import\b|url\s*\(/i.test(css)) throw new Error('Keep widget CSS under 4,000 characters without external assets.');
  const sheet = new CSSStyleSheet();
  sheet.insertRule(`@media all { ${css} }`, 0);
  const visit = (rules: CSSRuleList): void => {
    for (const rule of Array.from(rules)) {
      if (rule.type === 1) {
        if (!(rule as CSSStyleRule).selectorText.split(',').every((selector) => /^\s*\.home-widget(?=$|[\s.#[:>])/.test(selector) && !/[+~]/.test(selector))) {
          throw new Error(`Widget CSS selector "${(rule as CSSStyleRule).selectorText.slice(0, 160)}" is outside .home-widget. Prefix every selector, including each comma-separated selector, with .home-widget; do not include full-app selectors, :root, html or body.`);
        }
      } else if (rule.type === 7) {
        if (!(rule as CSSKeyframesRule).name.startsWith('widget-')) throw new Error('Prefix widget keyframe names with widget-.');
      } else if ('cssRules' in rule) visit((rule as CSSGroupingRule).cssRules);
      else throw new Error('Unsupported widget CSS rule.');
    }
  };
  visit(sheet.cssRules);
}

export class WidgetLayoutError extends Error {
  constructor(message: string, readonly summary: RenderedUiSummary) { super(message); this.name = 'WidgetLayoutError'; }
}

export function validateWidgetSummary(summary: RenderedUiSummary): void {
  if (summary.documentWidth > summary.viewportWidth + 2 ||
      (summary.contentHeight ?? 0) > (summary.viewportHeight ?? Infinity) + 2) {
    const elements = summary.overflow?.map(item => `${item.selector}: x=${item.x}, y=${item.y}, ${item.width}×${item.height}px, min-width=${item.minWidth}, padding=${item.padding}, display=${item.display}, gap=${item.gap}`).join('; ');
    throw new WidgetLayoutError(`The home widget overflows its safe area: content ${summary.documentWidth}×${summary.contentHeight ?? '?'}px, available ${summary.viewportWidth}×${summary.viewportHeight ?? '?'}px. ${elements ? `Overflowing elements: ${elements}. ` : ''}Fit without scrolling or hiding requested controls; preserve the full app.`,summary);
  }
  const small = summary.controls.filter(control => control.height < 43.5 || control.width < 43.5);
  if (small.length) {
    throw new WidgetLayoutError(`Widget controls need at least 44px touch targets. Too small: ${small.slice(0,8).map(control => `${JSON.stringify(control.label)} ${control.width}×${control.height}px`).join('; ')}. Available area: ${summary.viewportWidth}×${summary.viewportHeight ?? '?'}px. Keep the requested row/column arrangement and correct the reported CSS constraints. Three 44px buttons need at least 132px plus gaps in one row. Adjust only Widget and its scoped CSS.`,summary);
  }
}

/** Shared by initial generation and targeted edits; the same source owns both views. */
export const WIDGET_CONTRACT = `Home widgets:
Define an additional top-level function Widget() in the same TSX file. The host mounts it separately from App().
The home host supplies two faux-glass modes behind native .home-widget buttons and text fields: normal 6% white tint on dark cards, or a darkened tint on light cards, both with 12px blur and matching edge highlights. Darkened faux glass always uses white text, placeholders and icons. The host adapts to --widget-background. Keep native button and input backgrounds transparent; retain real accessible labels and handlers, and do not add another solid pill, nested glass canvas or decorative ring. Preserve 44px touch targets, compact visual pills and circular icon actions. Only add data-glass-ignore when the user explicitly requests a different material.
The host renders the app name as a small, centered, tappable label at the BOTTOM of the card, opening the app. There is no top header or open arrow: put the meaningful content first, do not reserve title space above it. Every outer widget has a universal 60px Lisse squircle profile (smoothing 0.65). This shape belongs to the host: keep Widget itself transparent, do not add a nested rounded background, and keep text and controls inside the padded safe area. The standard safe area is ${WIDGET_SAFE_AREA.width}px wide by ${WIDGET_SAFE_AREA.height}px high, with 16px side insets that protect text from the curved edges. Only a widget that needs a wider control row may explicitly opt in with --widget-content-inset:8px on the exact .home-widget rule; its minimum area becomes 140px wide by 168px high. Keep text-heavy widgets at the standard inset. In a wide widget, inset top-aligned text by another 8px while allowing the action row to use the full width. Larger cards provide more space. Design responsively for that minimum. Do not set a fixed page width/height, use viewport positioning, or make the widget scroll. Every requested quick action must remain present. For three 44px targets in one row, opt this widget into the 8px inset; the resulting 140px width fits two 4px gaps (132+8=140px). Do not change the insets of other widgets. For a requested single row use three equal grid columns, gap:4px, min-width:0 on the row, and compact button padding. Do not force two rows when the user asked for one. A 108–112px ring with its percentage inside, an 8px gap and a 44px action row fits the 168px height. A quick-glance widget should show the primary visual and requested actions; omit remaining amounts, extra totals and explanatory copy when the user does not need them. Avoid default button padding that makes target widths overflow. Keep summaries compact and controls at least 44px wide and tall. Do not duplicate the app title or add nested cards, decorative borders, fake data or record counts as the main summary.
For a bottom action stack that needs more breathing room, opt only this widget into --widget-content-bottom:50px on the exact .home-widget rule. Its standard minimum content area becomes 124px by 180px, preserving the host’s 44px app-name button and a 6px gap. The default bottom reserve is 62px. Never push controls outside the measured safe area.
Compose the main metric deliberately. If the widget's job is one number, amount, percentage or timer, center it horizontally and vertically in the available space above its action, with a quieter nearby label; alternatively use one deliberate side anchor when a real chart or secondary content balances it. Do not default every widget to a top-left text stack or leave a lone metric stranded in a corner. Use flexible metric and footer regions so actions remain inside the safe area. Input text and placeholders need at least 4.5:1 contrast against the actual composited field background, especially on bright cards. Use a dark field with white text on light or vivid backgrounds instead of pale text on a translucent light wash.
Widget has the same React, UI, and SDK globals and exactly the same saved records as App. sdk.view is 'widget' or 'app'; sdk.openApp() opens only this app. No network, browser storage, parent access or additional permissions.
Load the actual app collections with sdk.list. Show a useful current metric, progress or next action; calculate periods and defaults exactly as the app does. Subscribe with React.useEffect(() => sdk.onRecordsChanged(reload), []) to refresh after changes. Handle loading, empty states and storage failures. Clean up subscriptions. Share pure helpers when useful, but never mount App inside Widget.
Preserve meaningful precision: money must retain cents when present, never silently Math.round() expense or remaining totals. Fit longer values responsively. Show storage failures visibly and retain entered values on failure; never silently swallow SDK errors or invent a zero total when loading fails.
Include one quick action only when it genuinely helps (log water, toggle a task, start a timer). Use the same record IDs, field semantics and validation as the app, disable repeat writes while busy, and reload after saving. Keep forms short; open the full app for longer flows. If there is no useful quick action, provide a read-only summary. Tapping its background automatically opens the full app. Buttons/fields stay interactive without navigating; use sdk.openApp() for explicit open actions. Mark only actual custom interactive regions data-widget-interactive, never the entire .home-widget root. Root markers do not suppress background navigation. Native buttons and fields are detected automatically; no extra marker is needed.
Keep single widget actions compact: fit the label rather than stretching across the full card width. Use a 44px hit area with a smaller visual pill when useful. Keep footer controls inset from the 60px outer corners; inline amount inputs must flex down without pushing their circular add button out of bounds.
Buttons follow Inscribe's shared shape language: text actions are fully rounded pills (border-radius:999px); icon-only actions are circles with equal width and height, at least 44px. Prefer UI.Button. Keep press, focus, busy and disabled feedback. Do not generate rectangular or slightly rounded action buttons.
Scope widget CSS under .home-widget (put className="home-widget" on its root). Prefix EVERY comma-separated selector, e.g. .home-widget .rank, .home-widget .score. Never include :root, html, body or full-app selectors in widget CSS. Only .home-widget CSS and widget- prefixed keyframes are loaded in widget mode; full-app styles and light-theme overrides are excluded. Set --widget-background and --widget-foreground to hex colors on the exact .home-widget rule; the host uses these for the whole card and its bottom name label. Set color:var(--widget-foreground) on the widget root. Pick any legible palette appropriate to the task; you are not limited to the manifest tone. Do not paint another nested card background inside the safe area.
Art direction, based on the user's widget references: soft squared perimeter light following the rounded rectangular card, with edges brighter than a calm, readable center. Set --widget-background to the center color, --widget-foreground to a contrasting text color and optional --widget-edge to a restrained rim-light color on the exact .home-widget rule. The host paints the perimeter glow; do not draw nested glowing panels or thick borders inside Widget. Use a soft ambient falloff on all four sides rather than a diagonal or rainbow wash. Use a varied family of deep colored centers and luminous related rim lights, as in an observatory-style personal dashboard: saturated jade/mint, lagoon/cyan, berry/pink, fern/lime, cobalt/ice, iris/lilac. Do not default to orange, brown, amber, clay, neon lime or a repeated teal. Blue and violet may be one considered accent, never the automatic palette for every card. Keep the center visibly tinted rather than pure black. Pick a different pair from neighboring widgets; explicit user colors take priority. Keep bold editorial numbers, precise compact labels and one genuinely useful data graphic. Keep color vivid and intentional; do not desaturate every palette into gray or muddy brown. Use white text or a carefully contrasted foreground. Avoid dusty purple/teal fills, generic gradient dashboards, washed-out secondary text, tiny all-caps labels, repeated stock progress bars, thick arrows inside circles and rows of equally loud buttons. Give the main metric visual weight, units quieter, and the action its own clean 44px target. There is no fixed internal template or font-size ceiling. The user's explicit layout, font and size instructions take priority over these defaults. If asked to make a metric much bigger, visibly increase its rendered size, update any clamp()/media rules that were limiting it, and rebalance surrounding space instead of shrinking it back to the old size. Check the actual narrow iframe width; vw is relative to the widget frame, not the phone. A water widget can use eight purposeful cup segments or a small ring; a budget can show a large remaining amount and a compact proportional spending graphic. Charts must use actual data, never decoration posing as data. Start with the app's job and compose the widget around it; do not squeeze a miniature full app into a card.
When adding or editing only a widget, preserve App(), its helpers, existing CSS, record schema and all saved data. Insert Widget near an existing unique source anchor. Use exact section replacements; never regenerate the full app.`;
