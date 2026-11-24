export interface TokenizerOptions {
  stopwords: boolean;
  stem: boolean;
}

export type Tokenizer = (text: string) => string[];

// Common English function words, dropped when options.stopwords is set.
const STOPWORDS = new Set(
  (
    'a an and are as at be been but by can could did do does for from had has have he her his ' +
    'how i if in into is it its just me my no not of on or our she so than that the their them ' +
    'then there these they this to up us was we were what when where which who will with would ' +
    'you your'
  ).split(' '),
);

// A run of letters and digits, optionally chained by . - / : @ _ or ' into one compound such
// as a date, a time, an email or a booking code. A separator at either end is not part of it.
const RAW_TOKEN = /[\p{L}\p{N}]+(?:[.\-/:@_'][\p{L}\p{N}]+)*/gu;
const SEPARATOR = /[.\-/:@_']/;

// A tokenizer bound to one set of options, so the indexes and the reranker split text alike.
export function createTokenizer(options: TokenizerOptions): Tokenizer {
  return (text) => tokenize(text, options);
}

// Splits text into the terms the indexes match on: folded words, and compounds such as dates,
// amounts and ids both whole and in parts.
export function tokenize(text: string, options: TokenizerOptions): string[] {
  const tokens: string[] = [];
  for (const match of normalize(text).matchAll(RAW_TOKEN)) {
    const raw = match[0];
    if (SEPARATOR.test(raw)) {
      pushCompound(tokens, raw, options);
    } else {
      // A single word or number.
      pushWord(tokens, raw, options);
    }
  }

  return tokens;
}

// Adds a compound such as "U.S.", "2026-03-08" or "micro-app": whole, in the form other writers
// would match, and then part by part.
function pushCompound(tokens: string[], raw: string, options: TokenizerOptions): void {
  const parts = raw.split(SEPARATOR);
  if (parts.every((part) => /^\p{L}$/u.test(part))) {
    // Dotted acronym: "U.S." -> "us".
    tokens.push(parts.join(''));
    return;
  }

  // Dates, times, amounts, ids and emails stay matchable as written: "2026-03-08", "aa-1234".
  if (/[\p{N}@]/u.test(raw)) {
    tokens.push(raw);
  } else if (/^[\p{L}-]+$/u.test(raw)) {
    // Hyphenation varies between writers: "micro-app" should also meet "microapp".
    pushWord(tokens, parts.join(''), options);
  }
  // Every compound also yields its parts, so "2026" alone still matches "2026-03-08".
  for (const part of parts) pushWord(tokens, part, options);
}

// Folds case, accents and curly apostrophes, so different spellings of a word meet.
// NFKD splits "ã" into "a" plus a combining mark, which the next step drops. The last step
// removes thousands separators only between digit groups: "1,204.50" becomes "1204.50".
function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/(?<=\d),(?=\d{3}(?!\d))/g, '');
}

// Adds one word unless it is a single letter or a stopword, plural-stemmed when asked.
// Anything containing a digit is kept exactly as written: "08", "2026" and "qx7" are never
// dropped as too short or stemmed.
function pushWord(tokens: string[], word: string, options: TokenizerOptions): void {
  if (!word)
    return;
  if (/\p{N}/u.test(word)) {
    tokens.push(word);
    return;
  }
  if (word.length === 1 || (options.stopwords && STOPWORDS.has(word)))
    return;
  tokens.push(options.stem ? stemPlural(word) : word);
}

// Plural-only stemming: "flights" and "flight" should meet, anything stronger blurs names.
// "-ies", "-ie" and consonant + "y" share one key so "categories"/"category" and
// "calories"/"calorie" both conflate without a dictionary.
export function stemPlural(word: string): string {
  // Short words are rarely plurals worth folding: "bus", "gas", "yes".
  if (word.length < 4)
    return word;
  if (word.endsWith('ies'))
    return `${word.slice(0, -3)}i`;
  if (word.endsWith('ie'))
    return `${word.slice(0, -2)}i`;
  if (/[^aeiou]y$/.test(word))
    return `${word.slice(0, -1)}i`;
  // "-es" after a hissing sound: "boxes" -> "box", "glasses" -> "glass".
  if (/(?:ss|ch|sh|x|z)es$/.test(word))
    return word.slice(0, -2);
  // Any other final "s", except in "-ss", "-us" and "-is" words such as "glass", "status", "Paris".
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word))
    return word.slice(0, -1);

  return word;
}
