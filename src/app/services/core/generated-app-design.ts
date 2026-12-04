import { CodeAppManifest } from '../../models/code-app';

export const GENERATED_APP_BORDER_RULE = `Keep app UI borderless by default. Use border: 0 for cards, sections, rows, buttons, and input surfaces. Do not add decorative borders, outlines, separator lines, thin rings, or 1px inset box shadows as a substitute. Separate content with spacing, typography, and surface contrast. Keep accessible keyboard-focus indicators and strokes that are actual content, such as a chart or game drawing. Only add decorative borders when the user explicitly requests them.`;

/** Inscribe's own design direction for apps inside its mobile shell. */
export const GENERATED_APP_DESIGN_CONTEXT = `
Design the interface for the user's job, inside Inscribe's near-black mobile shell. The generated app may have its own character, but its controls should feel related to the surrounding product.
The host owns the page canvas and vertical scrolling. Keep html, body, #root and App's outer page wrapper background transparent; use color on meaningful inner surfaces or a game playfield, not a full-page fill. Use normal document flow for app pages so the host can measure their height. Do not create a second viewport-height scrolling page inside the app; bounded lists and textareas may scroll locally.
Before coding, choose one specific visual idea appropriate to the task. A reading app can be quiet and typographic; a game can have expressive art inside its playfield. Do not use the same dashboard layout for both.
Build a clear hierarchy: the primary task and one primary action should be obvious within a glance. Group related controls with spacing and alignment. Use a distinct surface only when it marks a real section; avoid cards nested inside cards.
Keep the chrome calm: one accent color, supporting neutrals, and restrained contrast. Gradients, glow, glass, shadows, and decorative icons need a task-specific reason. Do not combine them as generic decoration. Game art may be lively; navigation, forms, and controls should remain legible.
${GENERATED_APP_BORDER_RULE}
Use a coherent type scale and comfortable spacing. Body and control text should be readable on a phone; tap targets should be at least 44px high. Keep important labels visible and write concrete, short copy. Do not repeat the host's app title inside the page without a reason.
Keep one visible primary action for a task. If the header already offers Add, do not repeat the same Add button in the empty state. An inline form needs one way to cancel, not both Close and Cancel.
Support narrow widths, long user text, empty data, loading, errors, and keyboard focus. Do not rely on hover for meaning or interaction. Motion should communicate an action or state change, and respect reduced-motion preferences.
Use the host's CSS variables when helpful: --inscribe-bg, --inscribe-surface, --inscribe-text, --inscribe-muted, --inscribe-accent. You can choose the manifest widget tone to align the home widget with the app's accent. Custom CSS remains inside the sandbox.
Preserve the user's requested behavior while refining appearance. Do not add fake metrics, stock illustrations, promotional copy, or extra panels to fill space.`.trim();

export interface DesignFinding {
  id: string;
  severity: 'refine' | 'note';
  message: string;
}

export interface RenderedUiSummary {
  viewportWidth: number;
  documentWidth: number;
  viewportHeight?: number;
  contentHeight?: number;
  controls: Array<{ label: string; width: number; height: number }>;
  overflow?: Array<{ selector: string; x: number; y: number; width: number; height: number; display: string; minWidth: string; padding: string; gap: string }>;
  unlabeledInputs: number;
  headings: string[];
  text?: Array<{ text: string; fontSize: number; width: number; height: number }>;
  screenshot?: { mimeType: 'image/png'; data: string; width: number; height: number };
  captureError?: string;
}

export function isRenderedUiSummary(value: unknown): value is RenderedUiSummary {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<RenderedUiSummary>;
  return typeof item.viewportWidth === 'number' && Number.isFinite(item.viewportWidth) &&
    (item.viewportHeight === undefined || Number.isFinite(item.viewportHeight)) &&
    (item.contentHeight === undefined || Number.isFinite(item.contentHeight)) &&
    (item.captureError === undefined || typeof item.captureError === 'string' && item.captureError.length <= 300) &&
    (item.text === undefined || Array.isArray(item.text) && item.text.length <= 60 && item.text.every((entry) =>
      !!entry && typeof entry.text === 'string' && entry.text.length <= 120 && Number.isFinite(entry.fontSize) && Number.isFinite(entry.width) && Number.isFinite(entry.height))) &&
    (item.screenshot === undefined || !!item.screenshot && item.screenshot.mimeType === 'image/png' &&
      typeof item.screenshot.data === 'string' && item.screenshot.data.length <= 2_000_000 &&
      /^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(item.screenshot.data) &&
      Number.isFinite(item.screenshot.width) && item.screenshot.width > 0 && item.screenshot.width <= 680 &&
      Number.isFinite(item.screenshot.height) && item.screenshot.height > 0 && item.screenshot.height <= 1400) &&
    typeof item.documentWidth === 'number' && Number.isFinite(item.documentWidth) &&
    (item.overflow === undefined || Array.isArray(item.overflow) && item.overflow.length <= 12 && item.overflow.every(entry =>
      entry && ['x','y','width','height'].every(key => Number.isFinite(entry[key as 'x'])) &&
      ['selector','display','minWidth','padding','gap'].every(key => typeof entry[key as 'selector'] === 'string' && entry[key as 'selector'].length <= 160))) &&
    typeof item.unlabeledInputs === 'number' && item.unlabeledInputs >= 0 && item.unlabeledInputs <= 100 &&
    Array.isArray(item.controls) && item.controls.length <= 50 &&
    item.controls.every((control) => !!control && typeof control.label === 'string' && control.label.length <= 80 &&
      Number.isFinite(control.width) && Number.isFinite(control.height)) &&
    Array.isArray(item.headings) && item.headings.length <= 20 &&
    item.headings.every((heading) => typeof heading === 'string' && heading.length <= 80);
}

function count(source: string, pattern: RegExp): number {
  return [...source.matchAll(pattern)].length;
}

/** Small, original checks for high-confidence patterns. This is not a visual review. */
export function reviewGeneratedAppDesign(
  manifest: CodeAppManifest,
  source: string,
  css: string,
  intent: string,
  rendered?: RenderedUiSummary | null,
): DesignFinding[] {
  const findings: DesignFinding[] = [];
  const visual = `${source}\n${css}`;
  const game = /\b(game|arcade|invader|playfield)\b/i.test(intent);
  const gradients = count(visual, /(?:linear|radial|conic)-gradient\s*\(/gi);
  const shadows = count(visual, /(?:box-shadow|boxShadow|text-shadow|textShadow)\s*[:=]/gi);
  const glows = count(visual, /(?:filter|backdrop-filter)\s*:\s*[^;\n]*blur\s*\(/gi);
  if (gradients >= (game ? 5 : 3) || (gradients >= 2 && shadows >= 3 && glows > 0)) {
    findings.push({ id: 'decorative-effects', severity: 'refine',
      message: 'Too many gradients, glows, or shadows compete with the content. Keep only effects that explain the task.' });
  }
  if (shadows >= (game ? 7 : 5)) {
    findings.push({ id: 'shadow-overuse', severity: 'refine',
      message: 'Repeated shadows flatten the hierarchy. Let spacing and surface contrast define most groups.' });
  }
  if (/:hover\b/i.test(css)) {
    findings.push({ id: 'hover-dependence', severity: 'refine',
      message: 'The app is mobile first. Replace hover styling or behavior with visible controls and press/focus feedback.' });
  }
  if (/<UI\.Card\b(?:(?!<\/UI\.Card>).){0,3000}<UI\.Card\b/s.test(source)) {
    findings.push({ id: 'nested-cards', severity: 'refine',
      message: 'A card is nested inside another card. Flatten this area with spacing, type, and surface contrast. Do not replace the card with a decorative border or divider.' });
  }
  const tinySizes = [...css.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/gi)]
    .map((match) => Number(match[1]));
  if (tinySizes.some((size) => size < 12)) {
    findings.push({ id: 'tiny-type', severity: game ? 'note' : 'refine',
      message: 'Text smaller than 12px may be hard to read on a phone. Increase small labels unless it is essential to the visual concept.' });
  }
  if (!game && count(source, /<UI\.Card\b/g) >= 4) {
    findings.push({ id: 'card-repetition', severity: 'note',
      message: 'Several identical cards may hide the primary task. Consider a stronger hierarchy and fewer surfaces.' });
  }
  if (!game && manifest.title && source.includes(`<h1>${manifest.title}</h1>`)) {
    findings.push({ id: 'repeated-title', severity: 'note',
      message: 'The host already shows the app title. Use the in-app heading for task context instead of repeating it.' });
  }
  if (/toISOString\s*\(\s*\)\s*\.slice\s*\(\s*0\s*,\s*10\s*\)/.test(source)) {
    findings.push({ id: 'utc-date-only', severity: 'refine',
      message: 'A date-only value is being derived in UTC. Use sdk.todayLocal() so the displayed day matches the user’s timezone.' });
  }
  if (rendered) {
    if (rendered.documentWidth > rendered.viewportWidth + 2) {
      findings.push({ id: 'horizontal-overflow', severity: 'refine',
        message: 'The rendered app scrolls sideways at phone width. Make content wrap or shrink within the viewport.' });
    }
    const smallControls = rendered.controls.filter((control) => control.height > 0 && control.height < 44);
    if (smallControls.length) {
      findings.push({ id: 'small-touch-targets', severity: 'refine',
        message: `${smallControls.length} visible control${smallControls.length === 1 ? '' : 's'} are shorter than 44px. Increase their touch area.` });
    }
    if (rendered.unlabeledInputs) {
      findings.push({ id: 'unlabeled-fields', severity: 'refine',
        message: `${rendered.unlabeledInputs} visible field${rendered.unlabeledInputs === 1 ? '' : 's'} lack an accessible label.` });
    }
    const actions = rendered.controls.map((control) => control.label.toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ').replace(/\b(a|the)\b/g, '').replace(/\s+/g, ' ').trim());
    const repeated = actions.find((action, index) =>
      action.length >= 5 && /^(add|save|start|cancel|close)\b/.test(action) && actions.indexOf(action) !== index);
    if (repeated) {
      findings.push({ id: 'duplicate-actions', severity: 'refine',
        message: `The visible screen repeats “${repeated}”. Keep one clear action in this state.` });
    }
    if (!game && manifest.title && rendered.headings.some((heading) =>
      heading.trim().toLowerCase() === manifest.title.trim().toLowerCase()) &&
      !findings.some((finding) => finding.id === 'repeated-title')) {
      findings.push({ id: 'repeated-title', severity: 'note',
        message: 'The host already shows the app title. Use the in-app heading for task context instead of repeating it.' });
    }
  }
  return findings;
}
