export interface TextRange {
  start: number;
  end: number;
}

const TITLES = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'mt',
  'gen',
  'col',
  'lt',
  'sgt',
  'rev',
  'hon',
]);

const LATIN_CONNECTIVES = new Set(['e.g', 'i.e', 'cf', 'viz', 'vs', 'v']);

// Only abbreviations when a number follows: "Jan. 5", "No. 12", "p. 4", "c. 1500".
const NUMERIC_PREFIXES = new Set([
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'no',
  'p',
  'pp',
  'fig',
  'eq',
  'vol',
  'sec',
  'ch',
  'ref',
  'approx',
  'ca',
  'c',
]);

// Used where Intl.Segmenter is missing: sentence-ending punctuation, any closing quotes or
// brackets, whitespace, then a capital or a digit, possibly behind an opening quote or bracket.
const FALLBACK_BOUNDARY = /[.!?…]+["')\]]*\s+(?=["'(\[]*[\p{Lu}\p{N}])/gu;

// Returns each sentence as offsets into text: the platform's boundaries minus those that fall
// after an abbreviation, trimmed of surrounding whitespace, with empty ranges dropped.
export function splitSentences(text: string, locale = 'en'): TextRange[] {
  const merged: TextRange[] = [];
  for (const range of rawBoundaries(text, locale)) {
    const previous = merged[merged.length - 1];
    if (previous && endsWithAbbreviation(text, previous, range))
      previous.end = range.end;
    else
      merged.push({ ...range });
  }

  return merged.map((range) => trimRange(text, range)).filter((range) => range.end > range.start);
}

// A first guess at sentence boundaries, covering the whole text, false splits after
// abbreviations included.
function rawBoundaries(text: string, locale: string): TextRange[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(locale, { granularity: 'sentence' });
    return Array.from(segmenter.segment(text), (part) => ({
      start: part.index,
      end: part.index + part.segment.length,
    }));
  }

  // Each match ends a sentence; whatever follows the last match is the final one.
  const ranges: TextRange[] = [];
  let start = 0;
  for (const match of text.matchAll(FALLBACK_BOUNDARY)) {
    const end = match.index + match[0].length;
    ranges.push({ start, end });
    start = end;
  }
  if (start < text.length)
    ranges.push({ start, end: text.length });

  return ranges;
}

// Whether the split between two neighbouring ranges is false because the first ends in an
// abbreviation: a title or Latin connective ("Dr.", "e.g.") always, a number prefix ("Jan.",
// "No.") when a number follows, and a single capital ("F.") when a capital follows.
function endsWithAbbreviation(text: string, previous: TextRange, next: TextRange): boolean {
  const word = wordBeforeFinalPeriod(text.slice(previous.start, previous.end).trimEnd());
  if (!word)
    return false;

  const key = word.toLowerCase();
  const following = text.slice(next.start, next.end).trimStart();
  if (TITLES.has(key) || LATIN_CONNECTIVES.has(key))
    return true;
  // No early return when no number follows: "p" and "c" are also initials, as in "John P. Smith".
  if (NUMERIC_PREFIXES.has(key) && /^\p{N}/u.test(following))
    return true;

  return isInitial(word) && /^\p{Lu}/u.test(following);
}

// The last word before the final period, with any inner periods: "Dr." gives "Dr", "e.g." gives
// "e.g". "U.S." gives "U.S", which is in no list and is not an initial, so it still splits.
// null when the text does not end in a period after a word.
function wordBeforeFinalPeriod(text: string): string | null {
  const match = text.match(/(?:^|[\s(])((?:\p{L}+\.)*\p{L}+)\.$/u);

  return match ? match[1] : null;
}

// A single capital letter, as in "F." of "F. Scott".
function isInitial(word: string): boolean {
  return word.length === 1 && word === word.toUpperCase();
}

// Narrows a range past leading and trailing whitespace without copying the text.
function trimRange(text: string, range: TextRange): TextRange {
  let { start, end } = range;
  while (start < end && /\s/.test(text[start])) start += 1;
  while (end > start && /\s/.test(text[end - 1])) end -= 1;

  return { start, end };
}
