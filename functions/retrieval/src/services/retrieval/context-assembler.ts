import { Evidence, Passage, RankedCandidate, RetrieverName } from '../../models/retrieval';
import { AssemblyConfig, EvidenceOrder, estimateTokens } from './retrieval-config';
import { Tokenizer } from './tokenizer';

// Estimated cost of one citation line, such as "[E1] trip.pdf · p. 3 · Lisbon trip › Hotel".
// A long file name or heading path costs more; the budget is an estimate either way.
const HEADER_TOKENS = 12;

// Estimated tokens a passage takes in the evidence block, its citation line included.
export function evidenceCost(passage: Passage): number {
  return passage.tokenEstimate + HEADER_TOKENS;
}

export interface SelectionOptions {
  config: AssemblyConfig;
  budgetTokens: number;
  tokenizer: Tokenizer;
}

// Walks candidates best-first and keeps what earns its place: above the relevance floor,
// not a restatement of something already kept, and within the passage cap and token budget.
export function selectCandidates(
  ranked: RankedCandidate[],
  options: SelectionOptions,
): RankedCandidate[] {
  const { config, budgetTokens, tokenizer } = options;
  const floor = (ranked[0]?.relevance ?? 0) * config.minRelevanceRatio;
  const selected: RankedCandidate[] = [];
  const selectedTerms: Array<Set<string>> = [];
  let used = 0;

  for (const candidate of ranked) {
    // Candidates are sorted, so once one falls below the floor the rest do too. The budget and
    // duplicate checks below skip only this candidate: a later, smaller one may still fit.
    if (selected.length >= config.maxPassages || candidate.relevance < floor)
      break;
    const cost = evidenceCost(candidate.location);
    if (used + cost > budgetTokens)
      continue;
    const terms = new Set(tokenizer(candidate.location.text));
    if (selectedTerms.some((kept) => jaccard(kept, terms) >= config.duplicateThreshold))
      continue;
    selected.push(candidate);
    selectedTerms.push(terms);
    used += cost;
  }

  return selected;
}

// Turns candidates into citable evidence. rank is each candidate's position in the list given
// (relevance order, or reading order in full mode); the refs E1, E2, ... follow the
// presentation order that `order` produces.
export function toEvidence(
  candidates: RankedCandidate[],
  order: EvidenceOrder,
  sourceName: (sourceId: string) => string,
): Evidence[] {
  const byRelevance = candidates.map((candidate, index) => ({
    ref: '',
    sourceId: candidate.location.span.sourceId,
    sourceName: sourceName(candidate.location.span.sourceId),
    span: candidate.location.span,
    text: candidate.location.text,
    rank: index + 1,
    relevance: candidate.relevance,
    retrievers: retrieversOf(candidate),
  }));

  return orderForContext(byRelevance, order).map((item, index) => ({
    ...item,
    ref: `E${index + 1}`,
  }));
}

// Models use the start and end of a long context more reliably than its middle, so 'edges'
// puts rank 1 first, rank 2 last, and lets relevance fall off toward the centre.
export function orderForContext<T extends Pick<Evidence, 'rank' | 'sourceId' | 'span'>>(
  byRelevance: T[],
  order: EvidenceOrder,
): T[] {
  const ranked = [...byRelevance].sort((left, right) => left.rank - right.rank);
  switch (order) {
    case 'descending':
      return ranked;
    case 'ascending':
      return ranked.reverse();
    case 'source':
      return ranked.sort(
        (left, right) =>
          left.sourceId.localeCompare(right.sourceId) || left.span.start - right.span.start,
      );
    case 'edges':
      return edgesOrder(ranked);
  }
}

// Ranks 1, 3, 5, ... fill the front in order; ranks 2, 4, ... fill the back from the end, so
// five items come out as 1, 3, 5, 4, 2.
function edgesOrder<T>(ranked: T[]): T[] {
  const front = ranked.filter((_, index) => index % 2 === 0);
  const back = ranked.filter((_, index) => index % 2 === 1).reverse();

  return [...front, ...back];
}

// Which retrievers found a candidate, lexical first.
function retrieversOf(candidate: RankedCandidate): RetrieverName[] {
  const retrievers: RetrieverName[] = [];
  if (candidate.lexical)
    retrievers.push('lexical');
  if (candidate.dense)
    retrievers.push('dense');

  return retrievers;
}

// Renders evidence for a prompt: each item's text under a citation line naming its ref,
// source, page and heading path, with a blank line between items.
export function formatEvidence(items: Evidence[]): string {
  return items.map((item) => `${citationLine(item)}\n${item.text}`).join('\n\n');
}

// "[E1] trip.pdf · p. 3 · Lisbon trip › Hotel": the ref, then whichever of source, page and
// heading path the item has.
function citationLine(item: Evidence): string {
  const where = [
    item.sourceName,
    item.span.page ? `p. ${item.span.page}` : '',
    item.span.section ?? '',
  ].filter(Boolean);

  return `[${item.ref}] ${where.join(' · ')}`;
}

// Estimated tokens of rendered evidence, citation lines included.
export function evidenceTokens(items: Evidence[]): number {
  return items.reduce((sum, item) => sum + estimateTokens(item.text) + HEADER_TOKENS, 0);
}

// Shared terms as a share of all distinct terms; 0 when either set is empty.
function jaccard(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size)
    return 0;
  let shared = 0;
  for (const term of left) {
    if (right.has(term))
      shared += 1;
  }

  return shared / (left.size + right.size - shared);
}
