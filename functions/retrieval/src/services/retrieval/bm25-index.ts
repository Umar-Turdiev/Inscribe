import { RetrieverHit } from '../../models/retrieval';
import { Tokenizer } from './tokenizer';

export interface Bm25Options {
  k1: number;
  b: number;
  tokenizer: Tokenizer;
}

// In-memory inverted index over passages, scored with Okapi BM25.
export class Bm25Index {
  // term -> passage id -> how often the term occurs in that passage
  private readonly postings = new Map<string, Map<string, number>>();
  // passage id -> length in tokens, for length normalisation
  private readonly lengths = new Map<string, number>();
  // passage id -> its distinct terms, so removal visits only the postings it is in
  private readonly terms = new Map<string, string[]>();
  private totalLength = 0;

  constructor(private readonly options: Bm25Options) {}

  // Number of indexed passages.
  get size(): number {
    return this.lengths.size;
  }

  // Indexes a passage's text, replacing any text indexed earlier under the same id.
  add(id: string, text: string): void {
    this.remove(id);

    const tokens = this.options.tokenizer(text);
    const frequencies = countTerms(tokens);
    for (const [term, frequency] of frequencies) this.postingFor(term).set(id, frequency);

    this.lengths.set(id, tokens.length);
    this.terms.set(id, [...frequencies.keys()]);
    this.totalLength += tokens.length;
  }

  // Drops a passage from every posting it is in; an unknown id is ignored.
  remove(id: string): void {
    const length = this.lengths.get(id);
    if (length === undefined)
      return;

    for (const term of this.terms.get(id) ?? []) {
      const posting = this.postings.get(term);
      posting?.delete(id);
      // An empty posting would still count toward the vocabulary; drop it.
      if (posting?.size === 0)
        this.postings.delete(term);
    }

    this.lengths.delete(id);
    this.terms.delete(id);
    this.totalLength -= length;
  }

  // Lucene's BM25 idf: never negative, so a term found in most passages cannot subtract score.
  idf(term: string): number {
    const documentFrequency = this.postings.get(term)?.size ?? 0;

    return Math.log(1 + (this.size - documentFrequency + 0.5) / (documentFrequency + 0.5));
  }

  // Scores every passage that shares a term with the query and returns the best topK. accept
  // runs inside the scan, so a passage it rejects is never scored.
  search(query: string, topK: number, accept?: (id: string) => boolean): RetrieverHit[] {
    if (this.size === 0)
      return [];

    const averageLength = this.totalLength / this.size || 1;
    const scores = new Map<string, number>();

    // A term repeated in the query counts once.
    for (const term of new Set(this.options.tokenizer(query))) {
      const posting = this.postings.get(term);
      if (!posting)
        continue;

      const idf = this.idf(term);
      for (const [id, frequency] of posting) {
        if (accept && !accept(id))
          continue;
        const gain = this.termScore(idf, frequency, this.lengths.get(id) ?? 0, averageLength);
        scores.set(id, (scores.get(id) ?? 0) + gain);
      }
    }

    return topHits(scores, topK);
  }

  // Okapi BM25 for one term in one passage. Repeats of a term add less and less (k1 sets how
  // fast that saturates), and b scales the penalty for a passage longer than the average.
  private termScore(idf: number, frequency: number, length: number, averageLength: number): number {
    const { k1, b } = this.options;
    const norm = k1 * (1 - b + (b * length) / averageLength);

    return (idf * (frequency * (k1 + 1))) / (frequency + norm);
  }

  // The posting list for a term, created on first use.
  private postingFor(term: string): Map<string, number> {
    let posting = this.postings.get(term);
    if (!posting) {
      posting = new Map<string, number>();
      this.postings.set(term, posting);
    }

    return posting;
  }
}

// How often each term occurs.
function countTerms(tokens: string[]): Map<string, number> {
  const frequencies = new Map<string, number>();
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);

  return frequencies;
}

// The topK passages by score, best first. Ties go to the lower id, so the order is stable.
function topHits(scores: Map<string, number>, topK: number): RetrieverHit[] {
  return [...scores]
    .map(([passageId, score]) => ({ passageId, score }))
    .sort(
      (left, right) => right.score - left.score || left.passageId.localeCompare(right.passageId),
    )
    .slice(0, topK);
}
