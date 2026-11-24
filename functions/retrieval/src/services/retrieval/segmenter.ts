import { BlockKind, ExtractedDocument, Granularity, Passage } from '../../models/retrieval';
import { CHARS_PER_TOKEN, SegmentationConfig, estimateTokens } from './retrieval-config';
import { TextRange, splitSentences } from './sentence-splitter';

export interface SegmentedDocument {
  passages: Passage[];
  tokenEstimate: number;
}

// The smallest thing a passage may be cut at: one sentence, or one table row. Offsets index
// the document's normalized text, so any run of consecutive units is one contiguous slice.
interface Unit {
  start: number;
  end: number;
  page?: number;
  section?: string;
  // The last unit of its block: cutting after it ends a passage on a paragraph or row end.
  closesBlock: boolean;
}

// The document's normalized text, and its units grouped by section.
interface UnitLayout {
  text: string;
  sections: Unit[][];
}

// One block's text as placed in the normalized text: where it starts there, and the section
// it falls under.
interface PlacedBlock {
  kind: BlockKind;
  content: string;
  offset: number;
  page?: number;
  section?: string;
}

// An open heading on the way down to the current block.
interface OpenHeading {
  level: number;
  title: string;
}

// What the indexes see: the heading path travels with the passage, so "March 8" under
// "2026 F1 Race Schedule" is findable by year even though the row never states it.
export function indexText(passage: Passage): string {
  return passage.span.section ? `${passage.span.section}\n${passage.text}` : passage.text;
}

// Cuts a document into coarse passages, packed from whole units up to coarseMaxTokens, and fine
// passages: windows of a few units inside each coarse one. tokenEstimate is the size of the
// whole document, the sum of its coarse passages.
export function segmentDocument(
  sourceId: string,
  document: ExtractedDocument,
  config: SegmentationConfig,
): SegmentedDocument {
  const { text, sections } = layOutUnits(document, config.coarseMaxTokens * CHARS_PER_TOKEN);
  const windowSize = Math.max(1, config.fineSentences);
  // A stride larger than the window would skip units, so it is capped at the window size.
  const stride = Math.min(windowSize, Math.max(1, config.fineStride));
  const coarseUnits = sections.flatMap((units) => packCoarse(units, text, config));

  const passages: Passage[] = [];
  let tokenEstimate = 0;
  let fineCount = 0;

  coarseUnits.forEach((units, coarseIndex) => {
    const coarseId = `${sourceId}#c${coarseIndex}`;
    const coarse = toPassage(coarseId, coarseId, 'coarse', sourceId, text, units);
    tokenEstimate += coarse.tokenEstimate;
    passages.push(coarse);

    // Fine windows slide over this coarse passage's units only, so each fine passage has
    // exactly one location: the coarse passage it was cut from.
    for (const window of slidingWindows(units, windowSize, stride)) {
      const fineId = `${sourceId}#f${fineCount}`;
      passages.push(toPassage(fineId, coarseId, 'fine', sourceId, text, window));
      fineCount += 1;
    }
  });

  return { passages, tokenEstimate };
}

// Joins the block texts into the normalized text and cuts each block into units. Passages are
// slices of that text; it is not stored. A heading always starts a new section group, so no
// passage spans two sections.
function layOutUnits(document: ExtractedDocument, maxChars: number): UnitLayout {
  // The open headings, outermost first; their titles make up a unit's section path.
  const headings: OpenHeading[] = [];
  const sections: Unit[][] = [];
  let current: Unit[] = [];
  let text = '';
  let previousKind = '';

  for (const block of document.blocks) {
    const content = block.text.trim();
    if (!content)
      continue;
    if (text)
      text += separatorBetween(previousKind, block.kind);
    const offset = text.length;
    text += content;
    previousKind = block.kind;

    if (block.kind === 'heading') {
      openHeading(headings, block.level ?? 1, content);
      if (current.length) {
        sections.push(current);
        current = [];
      }
      continue;
    }

    const placed = { kind: block.kind, content, offset, page: block.page };
    current.push(...blockUnits({ ...placed, section: sectionPath(headings) }, maxChars));
  }
  if (current.length)
    sections.push(current);

  return { text, sections };
}

// Rows of one table are joined by a newline, and any other neighbouring blocks by a blank line.
function separatorBetween(previousKind: string, kind: string): string {
  return previousKind === 'row' && kind === 'row' ? '\n' : '\n\n';
}

// A heading closes every open heading at its own level or deeper: "## Hotel" under "# Trip"
// replaces "## Flights", giving the path "Trip › Hotel".
function openHeading(headings: OpenHeading[], level: number, title: string): void {
  while (headings.length && headings[headings.length - 1].level >= level) headings.pop();
  headings.push({ level, title });
}

// The open headings' titles joined into a path, or undefined outside any heading.
function sectionPath(headings: OpenHeading[]): string | undefined {
  return headings.map((heading) => heading.title).join(' › ') || undefined;
}

// A row is one unit and a paragraph one unit per sentence. A unit longer than a whole coarse
// passage is cut further at whitespace.
function blockUnits(block: PlacedBlock, maxChars: number): Unit[] {
  const sentences =
    block.kind === 'row'
      ? [{ start: 0, end: block.content.length }]
      : splitSentences(block.content);
  const pieces = sentences.flatMap((range) => splitOversized(block.content, range, maxChars));

  return pieces.map((range, index) => ({
    start: block.offset + range.start,
    end: block.offset + range.end,
    page: block.page,
    section: block.section,
    closesBlock: index === pieces.length - 1,
  }));
}

// Windows of `size` units, a new one starting every `stride` units. The last window is the
// first to reach the final unit; another would only repeat part of it.
function slidingWindows(units: Unit[], size: number, stride: number): Unit[][] {
  const windows: Unit[][] = [];
  for (let first = 0; first < units.length; first += stride) {
    windows.push(units.slice(first, first + size));
    if (first + size >= units.length)
      break;
  }

  return windows;
}

// Greedy packing that never cuts inside a unit and prefers to close on a block end: a passage
// ends at the first block end once it reaches the minimum, or before a unit that would take
// it past the maximum. Sizes are measured on the slice a passage will cover, separators
// included, so the maximum holds exactly for the passage that `toPassage` builds.
function packCoarse(units: Unit[], text: string, config: SegmentationConfig): Unit[][] {
  // Estimated tokens from the start of one unit to the end of another, separators included.
  const tokensBetween = (first: Unit, last: Unit): number =>
    estimateTokens(text.slice(first.start, last.end));
  const packed: Unit[][] = [];
  let bucket: Unit[] = [];

  // Closes the passage being filled, if it holds anything.
  const flush = (): void => {
    if (bucket.length) {
      packed.push(bucket);
      bucket = [];
    }
  };

  for (const unit of units) {
    // This unit would take the passage past the maximum, so the passage closes before it.
    if (bucket.length && tokensBetween(bucket[0], unit) > config.coarseMaxTokens)
      flush();
    bucket.push(unit);
    // A block end past the minimum is the preferred place to close.
    if (unit.closesBlock && tokensBetween(bucket[0], unit) >= config.coarseMinTokens)
      flush();
  }
  flush();

  mergeShortTail(packed, tokensBetween, config);

  return packed;
}

// A stub left at the end of a section carries too little context to embed on its own, so it
// joins the passage before it when both still fit the maximum together.
function mergeShortTail(
  packed: Unit[][],
  tokensBetween: (first: Unit, last: Unit) => number,
  config: SegmentationConfig,
): void {
  if (packed.length < 2)
    return;
  const tail = packed[packed.length - 1];
  const before = packed[packed.length - 2];
  const last = tail[tail.length - 1];
  const tailIsStub = tokensBetween(tail[0], last) < config.coarseMinTokens / 2;
  const fitsTogether = tokensBetween(before[0], last) <= config.coarseMaxTokens;
  if (tailIsStub && fitsTogether) {
    before.push(...tail);
    packed.pop();
  }
}

// Builds a passage from consecutive units: its text is the slice they cover, separators
// included, and its page and section are those of the first unit.
function toPassage(
  id: string,
  locationId: string,
  granularity: Granularity,
  sourceId: string,
  text: string,
  units: Unit[],
): Passage {
  const start = units[0].start;
  const end = units[units.length - 1].end;
  const body = text.slice(start, end);

  return {
    id,
    granularity,
    locationId,
    span: { sourceId, start, end, page: units[0].page, section: units[0].section },
    text: body,
    tokenEstimate: estimateTokens(body),
  };
}

// Last resort for text with no sentence structure (logs, minified data): cut at whitespace.
function splitOversized(content: string, range: TextRange, maxChars: number): TextRange[] {
  const pieces: TextRange[] = [];
  let start = range.start;

  while (range.end - start > maxChars) {
    const cut = cutPoint(content, start, maxChars);
    pieces.push({ start, end: cut });
    // The next piece starts after the spaces at the cut.
    start = skipSpaces(content, cut, range.end);
  }

  if (start < range.end)
    pieces.push({ start, end: range.end });
  
  return pieces;
}

// Where a piece starting at `start` ends: at the last space within maxChars, or at the hard
// limit when that space sits in the first half, so a long unbroken run cannot leave a piece of
// only a few characters.
function cutPoint(content: string, start: number, maxChars: number): number {
  const limit = start + maxChars;
  const lastSpace = content.lastIndexOf(' ', limit);

  return lastSpace <= start + maxChars / 2 ? limit : lastSpace;
}

// The first position from `from` that is not a space, or `end` if there is none before it.
function skipSpaces(content: string, from: number, end: number): number {
  let position = from;
  while (position < end && content[position] === ' ') position += 1;

  return position;
}
