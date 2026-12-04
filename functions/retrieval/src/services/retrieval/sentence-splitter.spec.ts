import { splitSentences } from './sentence-splitter';

// The sentences of a text as strings, for readable expectations.
function sentences(text: string): string[] {
  return splitSentences(text).map((range) => text.slice(range.start, range.end));
}

describe('splitSentences', () => {
  it('keeps titles, abbreviated dates and initials inside one sentence', () => {
    expect(
      sentences(
        'Dr. Smith flew to St. Louis on Jan. 5, 2026. He paid $1,204.50 for the ticket. ' +
          'John F. Kennedy airport was busy.',
      ),
    ).toEqual([
      'Dr. Smith flew to St. Louis on Jan. 5, 2026.',
      'He paid $1,204.50 for the ticket.',
      'John F. Kennedy airport was busy.',
    ]);
  });

  it('treats a number-prefix abbreviation as one only when a number follows', () => {
    expect(sentences('The answer was no. 5 people left.')).toEqual([
      'The answer was no. 5 people left.',
    ]);
    expect(sentences('The answer was no. Everyone left.')).toEqual([
      'The answer was no.',
      'Everyone left.',
    ]);
  });

  it('keeps an initial whole when its letter is also a number prefix', () => {
    expect(sentences('John P. Smith met John C. Calhoun.')).toEqual([
      'John P. Smith met John C. Calhoun.',
    ]);
  });

  it('keeps Latin forms that introduce what follows inside one sentence', () => {
    expect(
      sentences(
        'Pick a city, e.g. Paris, i.e. Lisbon. See cf. Section 3 for Smith vs. Jones. ' +
          'Roe v. Wade named three colours, viz. Red, green and blue. ' +
          'The tower dates from c. 1500 BC and the hall from ca. 1200 AD.',
      ),
    ).toEqual([
      'Pick a city, e.g. Paris, i.e. Lisbon.',
      'See cf. Section 3 for Smith vs. Jones.',
      'Roe v. Wade named three colours, viz. Red, green and blue.',
      'The tower dates from c. 1500 BC and the hall from ca. 1200 AD.',
    ]);
  });

  it('ends a sentence at "etc." only when a capital follows', () => {
    expect(
      sentences('We packed socks, shirts, etc. for the trip. Then we left, etc. Nobody came.'),
    ).toEqual([
      'We packed socks, shirts, etc. for the trip.',
      'Then we left, etc.',
      'Nobody came.',
    ]);
  });

  it('returns ranges that index the original text', () => {
    const text = '  First one.   Second one!  ';
    const ranges = splitSentences(text);
    expect(ranges.map((range) => text.slice(range.start, range.end))).toEqual([
      'First one.',
      'Second one!',
    ]);
  });

  it('returns nothing for blank input and one range for unpunctuated text', () => {
    expect(splitSentences('   ')).toEqual([]);
    expect(sentences('no terminal punctuation here')).toEqual(['no terminal punctuation here']);
  });
});
