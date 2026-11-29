export const LAYOUT_MARKER = '<<<INSCRIBE_LAYOUT>>>';
export const INTAKE_LAYOUT_PROMPT = `For a new-app summary only, also include a compact blueprint object {"title":"App name","columns":1,"sections":[{"id":"summary","kind":"metric","label":"Summary","span":1}]}. Use 2 to 6 actual planned interface sections in display order. Allowed kinds: metric, form, list, chart, canvas, actions, text. Use the requested layout; default to one column. Do not put data, code or HTML in this outline, and do not add a blueprint for ordinary chat or existing-app edits.`;
export type LayoutKind = 'metric' | 'form' | 'list' | 'chart' | 'canvas' | 'actions' | 'text';
export interface LayoutSection { id: string; kind: LayoutKind; label: string; span: number; state: 'planned' | 'coding' | 'drafted' }
export interface BuildLayout { title: string; accent: string; columns: number; sections: LayoutSection[] }
const kinds = new Set(['metric','form','list','chart','canvas','actions','text']);

export function safeBuildLayout(value: unknown): BuildLayout | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (typeof item['title'] !== 'string' || !item['title'].trim() || !Array.isArray(item['sections'])) return null;
  const seen = new Set<string>();
  const sections = item['sections'].slice(0,6).flatMap((section): LayoutSection[] => {
    if (!section || typeof section !== 'object' || typeof section.id !== 'string' || !/^[a-z][a-z0-9-]{0,29}$/.test(section.id) ||
        !kinds.has(section.kind) || typeof section.label !== 'string' || seen.has(section.id)) return [];
    seen.add(section.id);
    return [{ id: section.id, kind: section.kind, label: section.label.slice(0,48), span: section.span === 2 ? 2 : 1, state: 'planned' }];
  });
  return { title: item['title'].slice(0,70), accent: typeof item['accent'] === 'string' && /^#[\da-f]{6}$/i.test(item['accent']) ? item['accent'] : '#b8b8bc',
    columns: item['columns'] === 2 ? 2 : 1, sections };
}

/** Only complete outline lines are rendered; streamed code is never evaluated. */
export function streamedBuildLayout(text: string): BuildLayout | null {
  const start = text.indexOf(LAYOUT_MARKER), manifest = text.indexOf('<<<INSCRIBE_MANIFEST>>>');
  if (start < 0 || start > 80) return null;
  const end = manifest >= 0 ? manifest : text.lastIndexOf('\n');
  const body = text.slice(start + LAYOUT_MARKER.length, Math.min(end, start + 4000));
  const lines = body.split('\n').map(line => line.trim()).filter(Boolean);
  const values = lines.flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
  let complete: unknown;
  try { complete = JSON.parse(body); } catch { /* Normal outline is newline-delimited JSON. */ }
  const layout = safeBuildLayout(complete) ?? safeBuildLayout({ ...values[0], sections: values[0]?.sections ?? values.slice(1) });
  if (!layout) return null;
  const sourceAt = text.indexOf('<<<INSCRIBE_TSX>>>'), cssAt = text.indexOf('<<<INSCRIBE_CSS>>>');
  const code = sourceAt < 0 ? '' : text.slice(sourceAt, cssAt < 0 ? undefined : cssAt);
  const markers = [...code.matchAll(/INSCRIBE_SECTION:\s*([a-z][a-z0-9-]*)/g)].map(match => match[1]);
  const current = cssAt < 0 ? markers.at(-1) : null;
  return { ...layout, sections: layout.sections.map(section => ({ ...section,
    state: section.id === current ? 'coding' : markers.includes(section.id) ? 'drafted' : 'planned' })) };
}

export const BUILD_LAYOUT_PROMPT = `Before the app package, output ${LAYOUT_MARKER} on its own line, then one JSON line {"title":"Short app name","accent":"#aabbcc","columns":1}, then 2 to 6 JSON lines like {"id":"summary","kind":"metric","label":"Summary","span":1}. Kinds: metric, form, list, chart, canvas, actions, text. These are the actual sections you intend to implement, in display order, not fabricated app data. Use concise labels and the requested visual style. End the outline by starting <<<INSCRIBE_MANIFEST>>> normally. In TSX put a comment // INSCRIBE_SECTION: section-id immediately before implementing each corresponding component/helper or JSX section (use valid JSX comments within JSX). Do not output HTML or code in the outline. Keep it under 1,500 characters.`;
