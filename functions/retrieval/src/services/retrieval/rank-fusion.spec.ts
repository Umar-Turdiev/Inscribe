import { Passage, RankedCandidate } from '../../models/retrieval';
import {
  evidenceCost,
  formatEvidence,
  orderForContext,
  selectCandidates,
  toEvidence,
} from './context-assembler';
import { pruneByScoreRatio, reciprocalRankFusion, toLocationRanking } from './rank-fusion';
import { CoverageReranker } from './reranker';
import { DEFAULT_RETRIEVAL_CONFIG } from './retrieval-config';
import { createTokenizer } from './tokenizer';

const tokenizer = createTokenizer({ stopwords: true, stem: true });

// A passage of one test source: coarse when it is its own location, fine otherwise.
function passage(id: string, text: string, locationId = id, start = 0): Passage {
  return {
    id,
    granularity: locationId === id ? 'coarse' : 'fine',
    locationId,
    span: { sourceId: 'doc', start, end: start + text.length },
    text,
    tokenEstimate: Math.ceil(text.length / 4),
  };
}

// A candidate with the given relevance; the default text differs per id, so none is a copy.
function ranked(id: string, relevance: number, text = `content of passage-${id}`): RankedCandidate {
  return { location: passage(id, text), fusedScore: relevance, relevance };
}

describe('mapping and fusion', () => {
  const passages = [
    passage('c0', 'coarse zero'),
    passage('c1', 'coarse one'),
    passage('f0', 'fine a', 'c0'),
    passage('f1', 'fine b', 'c0', 10),
    passage('f2', 'fine c', 'c1'),
  ];
  const passageOf = (id: string) => passages.find((entry) => entry.id === id);

  it('collapses fine hits onto their coarse location, ranked by the best hit', () => {
    const ranking = toLocationRanking(
      [
        { passageId: 'f2', score: 9 },
        { passageId: 'f0', score: 5 },
        { passageId: 'f1', score: 4 },
        { passageId: 'gone', score: 3 },
      ],
      passageOf,
    );
    expect(ranking.map((hit) => [hit.locationId, hit.score, hit.matches.length])).toEqual([
      ['c1', 9, 1],
      ['c0', 5, 2],
    ]);
  });

  it('rewards agreement between retrievers over a single high rank', () => {
    const fused = reciprocalRankFusion(
      [
        { locationId: 'only-lexical', score: 9, matches: [] },
        { locationId: 'both', score: 5, matches: [] },
      ],
      [
        { locationId: 'only-dense', score: 0.9, matches: [] },
        { locationId: 'both', score: 0.8, matches: [] },
      ],
      DEFAULT_RETRIEVAL_CONFIG.fusion,
    );
    expect(fused[0].locationId).toBe('both');
    expect(fused[0].lexical?.rank).toBe(2);
    expect(fused[0].dense?.rank).toBe(2);
    expect(fused).toHaveLength(3);
  });

  it('lets a weight silence one retriever', () => {
    const fused = reciprocalRankFusion(
      [{ locationId: 'lexical', score: 1, matches: [] }],
      [{ locationId: 'dense', score: 1, matches: [] }],
      { ...DEFAULT_RETRIEVAL_CONFIG.fusion, denseWeight: 0 },
    );
    expect(fused[0].locationId).toBe('lexical');
    expect(fused[1].fusedScore).toBe(0);
  });

  it('prunes hits far below the best score before ranks hide the gap', () => {
    const hits = [
      { passageId: 'a', score: 10 },
      { passageId: 'b', score: 2.5 },
      { passageId: 'c', score: 0.4 },
    ];
    expect(pruneByScoreRatio(hits, 0.2).map((hit) => hit.passageId)).toEqual(['a', 'b']);
    expect(pruneByScoreRatio([], 0.2)).toEqual([]);
  });
});

describe('CoverageReranker', () => {
  it('promotes the candidate that contains the rare query terms', async () => {
    const idf = (term: string) => (term === 'qx7-4410' ? 5 : 0.1);
    const reranker = new CoverageReranker({ tokenizer, idf, coverageWeight: 0.6 });
    const result = await reranker.rerank('hotel confirmation QX7-4410', [
      { location: passage('generic', 'The hotel has a pool and a hotel bar.'), fusedScore: 0.033 },
      { location: passage('exact', 'Confirmation QX7-4410 for the stay.'), fusedScore: 0.03 },
    ]);
    expect(result.map((candidate) => candidate.location.id)).toEqual(['exact', 'generic']);
    expect(result[0].relevance).toBeLessThanOrEqual(1);
  });
});

describe('context assembly', () => {
  const config = DEFAULT_RETRIEVAL_CONFIG.assembly;

  it('stops at the relevance floor', () => {
    const selected = selectCandidates([ranked('a', 1), ranked('b', 0.5), ranked('c', 0.2)], {
      config: { ...config, minRelevanceRatio: 0.35 },
      budgetTokens: 1000,
      tokenizer,
    });
    expect(selected.map((candidate) => candidate.location.id)).toEqual(['a', 'b']);
  });

  it('skips near-duplicates and anything that would break the budget', () => {
    const body = 'Flight TP 1361 departs Lisbon at 08:15 on the ninth of May.';
    const long = ranked('long', 0.9, 'filler '.repeat(200));
    const selected = selectCandidates(
      [ranked('a', 1, body), ranked('copy', 0.95, body), long, ranked('b', 0.8)],
      { config, budgetTokens: 80, tokenizer },
    );
    expect(selected.map((candidate) => candidate.location.id)).toEqual(['a', 'b']);
    expect(
      selected.reduce((sum, candidate) => sum + evidenceCost(candidate.location), 0),
    ).toBeLessThanOrEqual(80);
  });

  it('caps the number of passages', () => {
    const many = Array.from({ length: 12 }, (_, index) => ranked(`p${index}`, 1 - index * 0.01));
    expect(selectCandidates(many, { config, budgetTokens: 100000, tokenizer })).toHaveLength(
      config.maxPassages,
    );
  });

  it('places the strongest evidence at both ends and the weakest in the middle', () => {
    const items = [1, 2, 3, 4, 5].map((rank) => ({
      rank,
      sourceId: 'doc',
      span: { sourceId: 'doc', start: 100 - rank, end: 100 },
    }));
    const order = (name: Parameters<typeof orderForContext>[1]) =>
      orderForContext(items, name).map((item) => item.rank);
    expect(order('edges')).toEqual([1, 3, 5, 4, 2]);
    expect(order('descending')).toEqual([1, 2, 3, 4, 5]);
    expect(order('ascending')).toEqual([5, 4, 3, 2, 1]);
    expect(order('source')).toEqual([5, 4, 3, 2, 1]);
  });

  it('numbers references in presentation order and cites source, page and section', () => {
    const first = ranked('a', 1, 'Alpha body.');
    first.location.span.page = 3;
    first.location.span.section = 'Trip › Flights';
    first.lexical = { rank: 1, score: 2, matches: [] };
    const evidence = toEvidence([first, ranked('b', 0.8, 'Beta body.')], 'edges', () => 'trip.pdf');
    expect(evidence.map((item) => [item.ref, item.rank, item.retrievers])).toEqual([
      ['E1', 1, ['lexical']],
      ['E2', 2, []],
    ]);
    expect(formatEvidence(evidence)).toBe(
      '[E1] trip.pdf · p. 3 · Trip › Flights\nAlpha body.\n\n[E2] trip.pdf\nBeta body.',
    );
  });
});
