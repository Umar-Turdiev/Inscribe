import { Bm25Index } from './bm25-index';
import { createTokenizer, tokenize } from './tokenizer';

const options = { stopwords: true, stem: true };

describe('tokenize', () => {
  it('keeps dates, times, ids, amounts and emails matchable as written and by part', () => {
    const tokens = tokenize('AA-1234 leaves 2026-03-08 at 10:30, $1,204.50, a@b.edu', options);
    expect(tokens).toEqual(
      expect.arrayContaining([
        'aa-1234',
        '1234',
        '2026-03-08',
        '2026',
        '10:30',
        '1204.50',
        'a@b.edu',
      ]),
    );
  });

  it('folds case, diacritics, plurals and hyphenation variants', () => {
    expect(tokenize('São Paulo', options)).toEqual(['sao', 'paulo']);
    expect(tokenize('Flights', options)).toEqual(tokenize('flight', options));
    expect(tokenize('categories', options)).toEqual(tokenize('category', options));
    expect(tokenize('calories', options)).toEqual(tokenize('calorie', options));
    expect(tokenize('micro-apps', options)).toEqual(
      expect.arrayContaining(tokenize('microapp', options)),
    );
  });

  it('drops stopwords only when asked', () => {
    expect(tokenize('the cost of the trip', options)).toEqual(['cost', 'trip']);
    expect(tokenize('the cost', { stopwords: false, stem: false })).toEqual(['the', 'cost']);
  });
});

describe('Bm25Index', () => {
  // Three passages that all mention Lisbon; only one holds the confirmation code.
  function build(): Bm25Index {
    const index = new Bm25Index({ k1: 1.2, b: 0.75, tokenizer: createTokenizer(options) });
    index.add('hotel', 'Hotel Aurora, Lisbon. Check-in 2026-05-02. Confirmation QX7-4410.');
    index.add('flight', 'Flight TP 1361 departs Lisbon at 08:15 on 2026-05-09.');
    index.add('notes', 'Lisbon has many hills, so pack comfortable shoes for walking in Lisbon.');

    return index;
  }

  it('ranks the passage holding a rare exact term first', () => {
    const hits = build().search('confirmation QX7-4410 Lisbon', 3);
    expect(hits[0].passageId).toBe('hotel');
    expect(hits).toHaveLength(3);
  });

  it('weights a rare term above one that every passage contains', () => {
    const index = build();
    expect(index.idf('qx7-4410')).toBeGreaterThan(index.idf('lisbon'));
    expect(index.idf('lisbon')).toBeGreaterThan(0);
  });

  it('honours the accept filter and removal', () => {
    const index = build();
    expect(
      index.search('Lisbon', 3, (id) => id !== 'notes').map((hit) => hit.passageId),
    ).not.toContain('notes');
    index.remove('hotel');
    expect(index.size).toBe(2);
    expect(index.search('QX7-4410', 3)).toEqual([]);
  });

  it('replaces a passage that is added again under the same id', () => {
    const index = build();
    index.add('hotel', 'Cancelled.');
    expect(index.size).toBe(3);
    expect(index.search('Aurora', 3)).toEqual([]);
  });
});
