import { ExtractedBlock, ExtractedDocument } from '../../models/retrieval';
import { ExtractionInput, TextExtractor } from './text-extractor';

// The slice of pdf.js this extractor needs. Declared structurally so the module compiles
// without the dependency; the caller supplies the loaded library.
export interface PdfTextItem {
  str: string;
  transform: number[];
  height: number;
  hasEOL?: boolean;
}

export interface PdfPageLike {
  getTextContent(): Promise<{ items: unknown[] }>;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  getMetadata?(): Promise<{ info?: unknown }>;
  destroy?(): Promise<void>;
}

export interface PdfJsLike {
  getDocument(source: { data: Uint8Array }): { promise: Promise<PdfDocumentLike> };
}

export type PdfJsLoader = () => Promise<PdfJsLike>;

// One visual line: y is its baseline and size the type size covering most of its characters.
export interface PdfLine {
  text: string;
  y: number;
  size: number;
  page: number;
}

// Reads PDFs with pdf.js, rebuilding paragraphs and headings from where and how large each run
// of text is set.
export class PdfExtractor implements TextExtractor {
  readonly id = 'pdf';

  // loadPdfJs runs on every extraction; the caller decides how pdf.js is fetched and cached.
  constructor(private readonly loadPdfJs: PdfJsLoader) {}

  // Claims files typed or named as PDF.
  supports(input: ExtractionInput): boolean {
    return input.type === 'application/pdf' || input.name.toLowerCase().endsWith('.pdf');
  }

  // Collects the lines of every page, then rebuilds blocks across the whole document. The
  // title and author from the PDF's own metadata are kept; the document is always released.
  async extract(input: ExtractionInput): Promise<ExtractedDocument> {
    const pdfjs = await this.loadPdfJs();
    const data = new Uint8Array(await input.arrayBuffer());
    const document = await pdfjs.getDocument({ data }).promise;

    try {
      const lines = await readLines(document);
      return { blocks: linesToBlocks(lines), metadata: await readMetadata(document) };
    } finally {
      await document.destroy?.();
    }
  }
}

// The visual lines of every page, in page order.
async function readLines(document: PdfDocumentLike): Promise<PdfLine[]> {
  const lines: PdfLine[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    lines.push(...itemsToLines(content.items.filter(isTextItem), pageNumber));
  }

  return lines;
}

// The page count, plus the title and author when the PDF's own metadata has them.
async function readMetadata(document: PdfDocumentLike): Promise<Record<string, string>> {
  const metadata: Record<string, string> = { pages: String(document.numPages) };
  const info = (await document.getMetadata?.())?.info;
  if (!info || typeof info !== 'object')
    return metadata;
  const fields = info as Record<string, unknown>;
  for (const [key, target] of [
    ['Title', 'title'],
    ['Author', 'author'],
  ]) {
    const value = fields[key];
    if (typeof value === 'string' && value.trim())
      metadata[target] = value.trim();
  }

  return metadata;
}

// Whether a text-content item is a run of text; pdf.js mixes in marked-content markers too.
function isTextItem(item: unknown): item is PdfTextItem {
  const candidate = item as Partial<PdfTextItem> | null;

  return !!candidate && typeof candidate.str === 'string' && Array.isArray(candidate.transform);
}

// A visual line while its text runs are being collected.
interface OpenLine {
  parts: string[];
  y: number;
  // Characters per type size, to find the line's dominant size.
  sizes: Map<number, number>;
}

// Groups pdf.js text runs into visual lines: a change of baseline starts a new line.
export function itemsToLines(items: PdfTextItem[], page: number): PdfLine[] {
  const lines: PdfLine[] = [];
  let open: OpenLine | null = null;

  for (const item of items) {
    // transform is the text matrix: [5] is the baseline y, [3] the vertical scale (type size).
    const y = item.transform[5];
    const size = roundSize(item.height || Math.abs(item.transform[3]));
    if (open && startsNewLine(open, y, size)) {
      closeLine(lines, open, page);
      open = null;
    }
    if (!open)
      open = { parts: [], y, sizes: new Map<number, number>() };
    addRun(open, item, size);
  }
  if (open)
    closeLine(lines, open, page);

  return lines;
}

// Shifts under half the type size are superscripts, subscripts or rounding, not new lines.
function startsNewLine(line: OpenLine, y: number, size: number): boolean {
  return size > 0 && Math.abs(y - line.y) > size * 0.5;
}

// Adds a run's text and counts its characters toward its type size; whitespace does not
// count. A run that ends a line in the source is followed by a space, so words do not run
// together.
function addRun(line: OpenLine, item: PdfTextItem, size: number): void {
  line.parts.push(item.str);
  if (item.str.trim())
    line.sizes.set(size, (line.sizes.get(size) ?? 0) + item.str.length);
  if (item.hasEOL)
    line.parts.push(' ');
}

// Finishes a line; a line of only whitespace is dropped.
function closeLine(lines: PdfLine[], line: OpenLine, page: number): void {
  const text = line.parts.join('').replace(/\s+/g, ' ').trim();
  if (text)
    lines.push({ text, y: line.y, size: dominant(line.sizes), page });
}

// Rebuilds paragraphs and headings from line geometry: a vertical gap wider than normal
// leading ends a paragraph, and a short run set larger than the body text is a heading.
export function linesToBlocks(lines: PdfLine[]): ExtractedBlock[] {
  const kept = dropPageNumbers(lines);
  const bodySize = bodyFontSize(kept);
  const compounds = unbrokenCompounds(kept);

  return groupParagraphs(kept).map((paragraph) => toBlock(paragraph, bodySize, compounds));
}

// A bare number is a page number only as the top or bottom line of its page. Elsewhere it
// is content, such as a year or an amount set on a line of its own.
function dropPageNumbers(lines: PdfLine[]): PdfLine[] {
  const edges = pageEdges(lines);

  return lines.filter((line) => {
    const edge = edges.get(line.page);
    const atEdge = !!edge && (line.y === edge.top || line.y === edge.bottom);

    return !(atEdge && /^\d{1,4}$/.test(line.text));
  });
}

// Hyphenated words written unbroken somewhere in the document, for joinLines.
function unbrokenCompounds(lines: PdfLine[]): Set<string> {
  const compounds = new Set<string>();
  for (const line of lines) {
    for (const match of line.text.matchAll(/\p{L}+(?:-\p{L}+)+/gu)) {
      compounds.add(match[0].toLowerCase());
    }
  }

  return compounds;
}

// Splits the lines into paragraphs: each line either continues the paragraph above it or
// starts a new one.
function groupParagraphs(lines: PdfLine[]): PdfLine[][] {
  const paragraphs: PdfLine[][] = [];
  for (const line of lines) {
    const paragraph = paragraphs[paragraphs.length - 1];
    if (paragraph && continuesParagraph(paragraph[paragraph.length - 1], line))
      paragraph.push(line);
    else
      paragraphs.push([line]);
  }

  return paragraphs;
}

// PDF y grows upwards, so the next line down has a positive gap. Body leading is about 1.2
// times the type size; past 1.6 times there is paragraph spacing. Sizes are rounded to half
// points, so "same style" allows one rounding step.
function continuesParagraph(previous: PdfLine, line: PdfLine): boolean {
  const gap = previous.y - line.y;
  const sameStyle = Math.abs(previous.size - line.size) < 0.6;

  return previous.page === line.page && sameStyle && gap > 0 && gap <= previous.size * 1.6;
}

// At most two short lines set clearly larger than the body make a heading: level 1 from half
// again the body size, level 2 below that. Anything else is a paragraph.
function toBlock(paragraph: PdfLine[], bodySize: number, compounds: Set<string>): ExtractedBlock {
  const first = paragraph[0];
  const text = joinLines(paragraph, compounds);
  const isHeading = first.size >= bodySize * 1.15 && paragraph.length <= 2 && text.length <= 160;
  if (!isHeading)
    return { kind: 'paragraph', text, page: first.page };

  return { kind: 'heading', level: first.size >= bodySize * 1.5 ? 1 : 2, text, page: first.page };
}

// A hyphen at a line end is either typesetting ("personal-" + "ization") or part of the word
// ("retrieval-" + "augmented"). The document settles it: if the hyphenated form also occurs
// unbroken inside a line, the hyphen is real.
function joinLines(lines: PdfLine[], compounds: Set<string>): string {
  let text = '';
  for (const line of lines) {
    if (!text) {
      text = line.text;
      continue;
    }
    // The word broken by a hyphen at the end of the text so far, and the word that continues it.
    const tail = text.match(/([\p{L}-]*\p{L})-$/u);
    const head = line.text.match(/^\p{L}[\p{L}-]*/u);
    if (!tail || !head) {
      text += ` ${line.text}`;
      continue;
    }
    const kept = isRealHyphen(tail[1], head[0], compounds) ? text : text.slice(0, -1);
    text = kept + line.text;
  }

  return text;
}

// A capital after the break ("Micro-" + "App") marks a real hyphen, and so does the hyphenated
// form occurring unbroken elsewhere in the document.
function isRealHyphen(before: string, after: string, compounds: Set<string>): boolean {
  return /^\p{Lu}/u.test(after) || compounds.has(`${before}-${after}`.toLowerCase());
}

// The highest and lowest baseline on each page. PDF y grows upwards, so the top is the maximum.
function pageEdges(lines: PdfLine[]): Map<number, { top: number; bottom: number }> {
  const edges = new Map<number, { top: number; bottom: number }>();
  for (const line of lines) {
    const edge = edges.get(line.page);
    if (edge) {
      edge.top = Math.max(edge.top, line.y);
      edge.bottom = Math.min(edge.bottom, line.y);
    } else {
      edges.set(line.page, { top: line.y, bottom: line.y });
    }
  }

  return edges;
}

// The body text size: the type size that covers the most characters in the document.
function bodyFontSize(lines: PdfLine[]): number {
  const weights = new Map<number, number>();
  for (const line of lines) {
    weights.set(line.size, (weights.get(line.size) ?? 0) + line.text.length);
  }

  return dominant(weights) || 1;
}

// The key with the largest weight; the first one seen wins a tie, and an empty map gives 0.
function dominant(weights: Map<number, number>): number {
  let best = 0;
  let bestWeight = -1;
  for (const [value, weight] of weights) {
    if (weight > bestWeight) {
      best = value;
      bestWeight = weight;
    }
  }

  return best;
}

// Rounds a type size to the nearest half point, so rendering noise does not split one style.
function roundSize(size: number): number {
  return Math.round(size * 2) / 2;
}
