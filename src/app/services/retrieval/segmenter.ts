import { ExtractedDocument, Granularity, Passage } from '../../models/retrieval';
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
  const maxChars = config.coarseMaxTokens * CHARS_PER_TOKEN;
  // The open headings, outermost first; their titles make up a unit's section path.
  const headings: Array<{ level: number; title: string }> = [];
  // Units grouped by section. A heading always starts a new group, so no passage spans two.
  const groups: Unit[][] = [];
  let current: Unit[] = [];
  // The normalized text: block texts in reading order, rows of one table joined by a newline
  // and other blocks by a blank line. Passages are slices of it; it is not stored.
  let text = '';
  let previousKind = '';

  for (const block of document.blocks) {
    const content = block.text.trim();
    if (!content) {
      continue;
    }
    if (text) {
      text += previousKind === 'row' && block.kind === 'row' ? '\n' : '\n\n';
    }
    const offset = text.length;
    text += content;
    previousKind = block.kind;

    if (block.kind === 'heading') {
      // A heading closes every open heading at its own level or deeper: "## Hotel" under
      // "# Trip" replaces "## Flights", giving the path "Trip › Hotel".
      const level = block.level ?? 1;
      while (headings.length && headings[headings.length - 1].level >= level) {
        headings.pop();
      }
      headings.push({ level, title: content });
      if (current.length) {
        groups.push(current);
        current = [];
      }
      continue;
    }

    const section = headings.map((heading) => heading.title).join(' › ') || undefined;
    // A row is one unit and a paragraph one unit per sentence. A unit longer than a whole
    // coarse passage is cut further at whitespace.
    const sentences =
      block.kind === 'row' ? [{ start: 0, end: content.length }] : splitSentences(content);
    const pieces = sentences.flatMap((range) => splitOversized(content, range, maxChars));
    pieces.forEach((range, index) => {
      current.push({
        start: offset + range.start,
        end: offset + range.end,
        page: block.page,
        section,
        closesBlock: index === pieces.length - 1,
      });
    });
  }
  if (current.length) {
    groups.push(current);
  }

  const passages: Passage[] = [];
  let tokenEstimate = 0;
  let coarseCount = 0;
  let fineCount = 0;
  const size = Math.max(1, config.fineSentences);
  // A stride larger than the window would skip units, so it is capped at the window size.
  const stride = Math.min(size, Math.max(1, config.fineStride));

  for (const units of groups.flatMap((group) => packCoarse(group, text, config))) {
    const coarseId = `${sourceId}#c${coarseCount}`;
    coarseCount += 1;
    const coarse = toPassage(coarseId, coarseId, 'coarse', sourceId, text, units);
    tokenEstimate += coarse.tokenEstimate;
    passages.push(coarse);

    // Fine windows slide over this coarse passage's units only, so each fine passage has
    // exactly one location: the coarse passage it was cut from.
    for (let first = 0; first < units.length; first += stride) {
      const window = units.slice(first, first + size);
      passages.push(
        toPassage(`${sourceId}#f${fineCount}`, coarseId, 'fine', sourceId, text, window),
      );
      fineCount += 1;
      // This window reached the last unit; another would only repeat part of it.
      if (first + size >= units.length) {
        break;
      }
    }
  }

  return { passages, tokenEstimate };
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
    if (bucket.length && tokensBetween(bucket[0], unit) > config.coarseMaxTokens) {
      flush();
    }
    bucket.push(unit);
    if (unit.closesBlock && tokensBetween(bucket[0], unit) >= config.coarseMinTokens) {
      flush();
    }
  }
  flush();

  // A stub left at the end of a section carries too little context to embed on its own, so it
  // joins the passage before it when both still fit the maximum together.
  if (packed.length > 1) {
    const tail = packed[packed.length - 1];
    const before = packed[packed.length - 2];
    const last = tail[tail.length - 1];
    if (
      tokensBetween(tail[0], last) < config.coarseMinTokens / 2 &&
      tokensBetween(before[0], last) <= config.coarseMaxTokens
    ) {
      before.push(...tail);
      packed.pop();
    }
  }

  return packed;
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
// When the last space sits in the first half of the window the cut goes at the hard limit
// instead, so a long unbroken run cannot leave a piece of only a few characters.
function splitOversized(content: string, range: TextRange, maxChars: number): TextRange[] {
  const pieces: TextRange[] = [];
  let start = range.start;

  while (range.end - start > maxChars) {
    const limit = start + maxChars;
    let cut = content.lastIndexOf(' ', limit);
    if (cut <= start + maxChars / 2) {
      cut = limit;
    }
    pieces.push({ start, end: cut });
    // The next piece starts after the spaces at the cut.
    start = cut;
    while (start < range.end && content[start] === ' ') {
      start += 1;
    }
  }

  if (start < range.end) {
    pieces.push({ start, end: range.end });
  }
  return pieces;
}
