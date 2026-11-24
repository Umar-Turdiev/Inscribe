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
    return Promise.resolve(
      sortByRelevance(
        candidates.map((candidate) => ({
          ...candidate,
          relevance: top > 0 ? candidate.fusedScore / top : 0,
        })),
      ),
    );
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

    // Coverage: the summed idf of the query terms a candidate contains, heading path included.
    const coverages = candidates.map((candidate) => {
      const present = new Set(tokenizer(indexText(candidate.location)));
      return terms.reduce((sum, term, index) => sum + (present.has(term) ? weights[index] : 0), 0);
    });
    const topCoverage = Math.max(0, ...coverages);
    const topFused = Math.max(0, ...candidates.map((candidate) => candidate.fusedScore));

    return Promise.resolve(
      sortByRelevance(
        candidates.map((candidate, index) => {
          const fused = topFused > 0 ? candidate.fusedScore / topFused : 0;
          const coverage = topCoverage > 0 ? coverages[index] / topCoverage : 0;
          return {
            ...candidate,
            relevance: (1 - coverageWeight) * fused + coverageWeight * coverage,
          };
        }),
      ),
    );
  }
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
