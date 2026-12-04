import { MicroAppRecord } from '../../models/micro-app';
import { EditingSurface } from './mobile-ui';
import { VisualReference } from './visual-feedback';
import { isWidgetBackgroundOpenRequest } from './widget-navigation';

export type ChatSurface = EditingSurface | 'both';
export interface NamedChatTarget { appId: string; surface?: ChatSurface }

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
const generic = new Set(['app', 'apps', 'widget', 'widgets', 'weekly', 'monthly', 'daily', 'tracker', 'tracking', 'log', 'manager', 'tally', 'arcade', 'game', 'tool', 'counter', 'space', 'timer']);

/** Keep the source of a visual comparison separate from the surface being edited. */
export function styleReferenceMention(text: string): { clause: string; phrase: string } | null {
  const matchTo = text.match(/\bmatch\s+(?:(?:the|this|its)\s+)?(?:app|widget)\s+(to\s+([^,;.!?\n]+))/i);
  if (matchTo) return { clause: matchTo[1], phrase: matchTo[2] };
  const useStyle = text.match(/\b(?:use|copy|adopt|apply)\s+((?:[^,;.!?\n]{0,65}?\b(?:widget|app))(?:'s)?\s+(?:style|look|design|palette|colou?rs?|aesthetic))\b/i);
  if (useStyle) return { clause: useStyle[0], phrase: useStyle[1] };
  const comparison = text.match(/\b(?:like|similar to|inspired by|same (?:style|look|design|palette|colou?rs?) as|match(?:es|ing)?|(?:style|look|design|palette|colou?rs?|aesthetic) of)\s+([^,;.!?\n]+)/i);
  return comparison ? { clause: comparison[0], phrase: comparison[1] } : null;
}

export function chatStyleReference(text: string, targetId: string, apps: ReadonlyArray<Pick<MicroAppRecord, 'id' | 'title'>>): VisualReference | null {
  const mention = styleReferenceMention(text);
  if (!mention) return null;
  const named = namedChatTarget(mention.phrase, apps);
  const view = /\bwidget\b/i.test(mention.phrase) ? 'widget' : /\bapp\b/i.test(mention.phrase) || named ? 'app' : null;
  if (!view) return null;
  // An unqualified paired surface belongs to the app being discussed, never the last app in history.
  return { appId: named?.appId ?? targetId, view };
}

/** Exclude preservation and comparison clauses: "make Budget look like Coin Toss" targets Budget. */
function primaryRequest(text: string): string {
  let request = text.split(/[.;]|\b(?:and|but|while)\b(?=\s+(?:keep|preserve|retain|leave|do not|don't|dont|without|no|make|edit|update|change|switch|open|select|choose|rename|show|add|remove|set|move)\b)|,(?=\s*(?:no|keep|preserve|retain|leave|do not|don't|dont|without)\b)/i)
    .filter(clause => !/^\s*(?:keep|preserve|retain|leave|do not|don't|dont|without)\b/i.test(clause) &&
      !/^\s*no\b.*\b(?:changes?|edits?|modifications?)\b/i.test(clause)).join('. ');
  const reference = styleReferenceMention(request);
  if (reference) request = request.replace(reference.clause, '');
  request = request.replace(/\b(?:like|similar to|inspired by|same as|same (?:style|look) as|instead of)\b[^,;.!?]*/gi, '')
    .replace(/\bnot\s+(?:the\s+)?(?:(?!\b(?:on|in|when|so|to|because|and|but|while|then)\b)[^,;.!?\n])*/gi, '');
  if (/\b(?:rename|name|title|call it)\b/i.test(request)) request = request.split(/\bto\b/i)[0];
  const destination = request.match(/\b(?:switch|move|go|return)\b[^.;!?]*?\bto\s+(.+)/i);
  return destination?.[1] ?? request;
}

export function explicitChatSurface(text: string): ChatSurface | undefined {
  const request = primaryRequest(text);
  if (/\bboth\b.*\b(?:app|widget)\b|\bapp\s+and\s+(?:the\s+)?widget\b|\bwidget\s+and\s+(?:the\s+)?app\b/i.test(request)) return 'both';
  if (isWidgetBackgroundOpenRequest(text)) return 'widget';
  const exclusive = request.match(/\bonly\b[^.;!\n]{0,60}?\b(widget|app)\b|\b(widget|app)\s+only\b/i);
  if (exclusive) return (exclusive[1] ?? exclusive[2]).toLowerCase() as EditingSurface;
  // Later explanations may refer to the paired surface's handlers or data semantics.
  const clause = request.split(/[.;!\n]/).find(part => /\b(?:widget|app)\b/i.test(part)) ?? request;
  if (/\b(?:switch|change|move|go)\b.*\bto\s+(?:the\s+)?(?:full\s+)?app\b|\b(?:full|main)\s+app\b/i.test(clause)) return 'app';
  if (/\bwidget\b/i.test(clause)) return 'widget';
  if (/\bapp\b/i.test(clause)) return 'app';
  return undefined;
}

/** Only unique app names/aliases are authoritative; ambiguous references stay with the router. */
export function namedChatTarget(text: string, apps: ReadonlyArray<Pick<MicroAppRecord, 'id' | 'title'>>): NamedChatTarget | null {
  const request = ` ${normalize(primaryRequest(text))} `;
  const aliases = new Map<string, Set<string>>();
  const fullNames = new Set(apps.map(app => normalize(app.title)));
  for (const app of apps) {
    const title = normalize(app.title);
    const tokens = title.split(' ');
    const names = new Set([title, tokens.filter(word => !generic.has(word)).join(' '),
      ...tokens.filter(word => word.length >= 4 && !generic.has(word))]);
    for (const name of names) {
      if (!name) continue;
      const owners = aliases.get(name) ?? new Set<string>(); owners.add(app.id); aliases.set(name, owners);
    }
  }
  const matches = [...aliases].filter(([name, owners]) => {
    if (owners.size !== 1 || !request.includes(` ${name} `)) return false;
    if (fullNames.has(name) || name.includes(' ') || request.trim() === name) return true;
    const position = request.indexOf(` ${name} `);
    const before = request.slice(0, position).trim(), after = request.slice(position + name.length + 2).trim();
    // Short aliases such as Water must identify an app, rather than an expense or record value.
    return /^(?:app|widget)\b/.test(after) ||
      /\b(?:make|edit|update|change|redesign|restyle|open|select|choose|turn|rename|about|in|on|to|does) (?:the )?$/.test(`${before} `);
  })
    .sort(([a], [b]) => b.length - a.length);
  const ids = new Set<string>();
  const consumed: string[] = [];
  for (const [name, owners] of matches) {
    if (consumed.some(longer => ` ${longer} `.includes(` ${name} `))) continue;
    consumed.push(name); ids.add([...owners][0]);
  }
  return ids.size === 1 ? { appId: [...ids][0], surface: explicitChatSurface(text) } : null;
}

export function isTargetSelectionRequest(text: string): boolean {
  return !/\b(?:add|remove|make|font|colou?r|white|dark|layout|bigger|smaller|background|rename)\b|\d/i.test(text) &&
    /\b(?:switch to|select|choose|work on|go back to|let'?s (?:edit|work on)|want to edit)\b/i.test(text);
}

/** A semantic target switch must be grounded in this turn, rather than inferred from stale history. */
export function groundedTargetReference(reference: string | undefined, text: string): boolean {
  const phrase = normalize(primaryRequest(reference ?? ''));
  if (!phrase || !(` ${normalize(primaryRequest(text))} `).includes(` ${phrase} `)) return false;
  if (/^(?:(?:the|this|that|current|selected|same|my) )?(?:it|one|app|widget|screen)$/.test(phrase)) return false;
  return /\b(?:app|widget|game|tracker|timer|tool|card|screen|previous|other|last)\b/.test(phrase);
}
