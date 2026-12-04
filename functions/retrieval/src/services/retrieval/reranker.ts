import { Candidate, RankedCandidate } from '../../models/retrieval';
import { indexText } from './segmenter';
import { Tokenizer } from './tokenizer';

// Rescores fused candidates. An implementation returns every candidate, best first, with a
// relevance between 0 and 1.
export interface Reranker {
  rerank(query: string, candidates: Candidate[]): Promise<RankedCandidate[]>;
}

// Rescoring switched off: the fusion order stands.
export class PassthroughReranker implements Reranker {
  // Relevance is each candidate's fused score as a share of the best one.
  rerank(_query: string, candidates: Candidate[]): Promise<RankedCandidate[]> {
    const top = Math.max(0, ...candidates.map((candidate) => candidate.fusedScore));
    const ranked = candidates.map((candidate) => ({
      ...candidate,
      relevance: shareOfBest(candidate.fusedScore, top),
    }));

    return Promise.resolve(sortByRelevance(ranked));
  }
}

export interface CoverageRerankerOptions {
  tokenizer: Tokenizer;
  idf: (term: string) => number;
  coverageWeight: number;
}

// After fusion every candidate is a coarse location, but its score came from whichever
// retriever found it. This rescoring puts them on one footing: how much of the query's
// informative vocabulary the location actually contains, weighted by idf so rare terms
// (names, dates, ids) count for more than common ones.
export class CoverageReranker implements Reranker {
  constructor(private readonly options: CoverageRerankerOptions) {}

  // Relevance blends the fused score and the idf-weighted coverage, each scaled so the best
  // candidate on that measure scores 1, in the proportion set by coverageWeight.
  rerank(query: string, candidates: Candidate[]): Promise<RankedCandidate[]> {
    const { tokenizer, idf, coverageWeight } = this.options;
    const terms = [...new Set(tokenizer(query))];
    const weights = terms.map((term) => idf(term));
    const coverages = candidates.map((candidate) =>
      idfCoverage(tokenizer(indexText(candidate.location)), terms, weights),
    );
    const topCoverage = Math.max(0, ...coverages);
    const topFused = Math.max(0, ...candidates.map((candidate) => candidate.fusedScore));

    const ranked = candidates.map((candidate, index) => {
      const fused = shareOfBest(candidate.fusedScore, topFused);
      const coverage = shareOfBest(coverages[index], topCoverage);

      return { ...candidate, relevance: (1 - coverageWeight) * fused + coverageWeight * coverage };
    });

    return Promise.resolve(sortByRelevance(ranked));
  }
}

// Coverage: the summed idf of the query terms found among a candidate's tokens, heading path
// included.
function idfCoverage(tokens: string[], terms: string[], weights: number[]): number {
  const present = new Set(tokens);

  return terms.reduce((sum, term, index) => sum + (present.has(term) ? weights[index] : 0), 0);
}

// A value as a share of the best one, so the best scores 1; 0 when nothing scored.
function shareOfBest(value: number, best: number): number {
  return best > 0 ? value / best : 0;
}

// Best relevance first. Ties go to the higher fused score, then to the id, so the order is stable.
function sortByRelevance(candidates: RankedCandidate[]): RankedCandidate[] {
  return candidates.sort(
    (left, right) =>
      right.relevance - left.relevance ||
      right.fusedScore - left.fusedScore ||
      left.location.id.localeCompare(right.location.id),
  );
}
