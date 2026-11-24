import { LocationHit, Passage, RetrieverHit, SourceSpan } from '../../models/retrieval';
import { FusionConfig } from './retrieval-config';

export interface FusedHit {
  locationId: string;
  fusedScore: number;
  lexical?: { rank: number; score: number; matches: SourceSpan[] };
  dense?: { rank: number; score: number };
}

// Drops hits scoring below minScoreRatio of the best one. Rank fusion throws score magnitude
// away, so a hit that only shares common words would otherwise count the same as a near-tie.
// Hits must arrive best-first.
export function pruneByScoreRatio(hits: RetrieverHit[], minScoreRatio: number): RetrieverHit[] {
  const top = hits[0]?.score ?? 0;
  return hits.filter((hit) => hit.score >= top * minScoreRatio);
}

// Retrievers index different passage sizes. Collapsing each hit onto its coarse location puts
// both rankings in one id space; a location ranks by its best hit and keeps every matched span.
// Hits must arrive best-first.
export function toLocationRanking(
  hits: RetrieverHit[],
  passageOf: (passageId: string) => Passage | undefined,
): LocationHit[] {
  const byLocation = new Map<string, LocationHit>();
  for (const hit of hits) {
    const passage = passageOf(hit.passageId);
    if (!passage) {
      continue;
    }
    // The first hit to reach a location is its best; later ones only add their spans.
    const existing = byLocation.get(passage.locationId);
    if (existing) {
      existing.matches.push(passage.span);
    } else {
      byLocation.set(passage.locationId, {
        locationId: passage.locationId,
        score: hit.score,
        matches: [passage.span],
      });
    }
  }
  return [...byLocation.values()];
}

// Reciprocal rank fusion: each list adds weight / (rrfK + rank) to every location it ranks, and
// the sums set the order. BM25 scores and cosine similarities are not on a comparable scale,
// ranks are. Returns the best fusion.topK locations.
export function reciprocalRankFusion(
  lexical: LocationHit[],
  dense: LocationHit[],
  config: FusionConfig,
): FusedHit[] {
  const fused = new Map<string, FusedHit>();
  // The fused entry for a location, created the first time either list mentions it.
  const entry = (locationId: string): FusedHit => {
    let hit = fused.get(locationId);
    if (!hit) {
      hit = { locationId, fusedScore: 0 };
      fused.set(locationId, hit);
    }
    return hit;
  };

  lexical.forEach((hit, index) => {
    const target = entry(hit.locationId);
    target.fusedScore += config.lexicalWeight / (config.rrfK + index + 1);
    target.lexical = { rank: index + 1, score: hit.score, matches: hit.matches };
  });
  dense.forEach((hit, index) => {
    const target = entry(hit.locationId);
    target.fusedScore += config.denseWeight / (config.rrfK + index + 1);
    target.dense = { rank: index + 1, score: hit.score };
  });

  return [...fused.values()]
    .sort(
      (left, right) =>
        right.fusedScore - left.fusedScore || left.locationId.localeCompare(right.locationId),
    )
    .slice(0, config.topK);
}
