import { ExtractedBlock, ExtractedDocument } from '../../models/retrieval';

// Structurally a browser File, so attachments can be passed in as they are.
export interface ExtractionInput {
  name: string;
  type: string;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

// Turns one kind of file into blocks. supports decides from the name and type alone, without
// reading the content.
export interface TextExtractor {
  readonly id: string;
  supports(input: ExtractionInput): boolean;
  extract(input: ExtractionInput): Promise<ExtractedDocument>;
}

// Exit when no extractor claims the file; the knowledge base reports it as 'unsupported'.
export class UnsupportedSourceError extends Error {}

export class ExtractorRegistry {
  constructor(private readonly extractors: TextExtractor[]) {}

  // The first extractor, in registration order, that supports the input; null when none does.
  find(input: ExtractionInput): TextExtractor | null {
    return this.extractors.find((extractor) => extractor.supports(input)) ?? null;
  }
}

// An ExtractionInput over a string, for app state and tests.
export function textInput(name: string, type: string, content: string): ExtractionInput {
  return {
    name,
    type,
    text: () => Promise.resolve(content),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(content).buffer as ArrayBuffer),
  };
}

// CSV and TSV files.
export class DelimitedExtractor implements TextExtractor {
  readonly id = 'delimited';

  // Claims .csv and .tsv files, and files typed as either.
  supports(input: ExtractionInput): boolean {
    const extension = extensionOf(input.name);

    return (
      extension === 'csv' ||
      extension === 'tsv' ||
      input.type === 'text/csv' ||
      input.type === 'text/tab-separated-values'
    );
  }

  // Reads the table and labels each row with the header, when the first row is one. A .tsv
  // file splits on tabs; any other has its delimiter guessed from its first line.
  async extract(input: ExtractionInput): Promise<ExtractedDocument> {
    const source = cleanText(await input.text());
    const delimiter = extensionOf(input.name) === 'tsv' ? '\t' : sniffDelimiter(source);
    const table = readTable(parseDelimited(source, delimiter));

    return {
      blocks: rowsToBlocks(table),
      metadata: {
        rows: String(table.body.length),
        ...(table.header ? { columns: table.header.join(', ') } : {}),
      },
    };
  }
}

// JSON files and app state.
export class JsonExtractor implements TextExtractor {
  readonly id = 'json';

  // Claims .json files and files typed as JSON.
  supports(input: ExtractionInput): boolean {
    return extensionOf(input.name) === 'json' || input.type === 'application/json';
  }

  // Flattens the parsed JSON into rows; text that does not parse is read as plain text instead.
  async extract(input: ExtractionInput): Promise<ExtractedDocument> {
    const source = await input.text();
    try {
      return { blocks: jsonToBlocks(JSON.parse(source)), metadata: {} };
    } catch {
      return { blocks: parsePlainText(source, false), metadata: {} };
    }
  }
}

// Plain text and Markdown.
export class PlainTextExtractor implements TextExtractor {
  readonly id = 'plain-text';

  // Claims any text/* type, and .txt, .md, .markdown and .log files whatever their type.
  supports(input: ExtractionInput): boolean {
    return (
      input.type.startsWith('text/') ||
      ['txt', 'md', 'markdown', 'log'].includes(extensionOf(input.name))
    );
  }

  // Reads "#" headings only in Markdown; elsewhere a leading "#" is ordinary text.
  async extract(input: ExtractionInput): Promise<ExtractedDocument> {
    const markdown =
      input.type === 'text/markdown' || ['md', 'markdown'].includes(extensionOf(input.name));

    return { blocks: parsePlainText(await input.text(), markdown), metadata: {} };
  }
}

// Order matters: the first extractor that claims an input wins, and plain text claims any text/*.
export function createDefaultExtractors(): TextExtractor[] {
  return [new DelimitedExtractor(), new JsonExtractor(), new PlainTextExtractor()];
}

// Splits text into headings, paragraphs and rows. Blank lines separate runs of lines, and
// runToBlocks decides what each run is.
export function parsePlainText(source: string, markdown: boolean): ExtractedBlock[] {
  const blocks: ExtractedBlock[] = [];
  const lines = cleanText(source).split('\n');
  let run: string[] = [];

  // Turns the run of lines collected so far into blocks.
  const flush = (): void => {
    if (run.length) {
      blocks.push(...runToBlocks(run));
      run = [];
    }
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      return;
    }

    const heading = markdown ? markdownHeading(trimmed) : null;
    if (heading) {
      flush();
      blocks.push(heading);
      return;
    }

    // Only the very first line of the text can be a title.
    if (!blocks.length && !run.length && isOpeningTitle(lines, index)) {
      blocks.push({ kind: 'heading', level: 1, text: trimmed });
      return;
    }

    // A run is all tab-separated lines or none, so a table never shares a block with prose.
    if (run.length && isTabbed(line) !== isTabbed(run[0]))
      flush();
    run.push(line);
  });
  flush();

  return blocks;
}

// "# Title" to "###### Title" as a heading block, with any closing hashes dropped; null for
// any other line.
function markdownHeading(line: string): ExtractedBlock | null {
  const match = line.match(/^(#{1,6})\s+(.*?)\s*#*$/);

  return match ? { kind: 'heading', level: match[1].length, text: match[2] } : null;
}

// A short unpunctuated opening line set apart from what follows is a title: it scopes
// everything under it. Without the separation it is just the first entry of a list.
function isOpeningTitle(lines: string[], index: number): boolean {
  const next = lines[index + 1] ?? '';
  const standsAlone = !next.trim() || isTabbed(next);

  return standsAlone && isTitleLine(lines[index]) && hasTextAfter(lines, index + 1);
}

// Whether a non-blank line comes at or after the given index.
function hasTextAfter(lines: string[], from: number): boolean {
  return lines.slice(from).some((line) => line.trim());
}

// Whether a line holds tab-separated cells.
function isTabbed(line: string): boolean {
  return line.includes('\t');
}

// One run of lines: tab-separated lines become a table, list-like lines one row each, and
// anything else a single paragraph with its hard line breaks joined.
function runToBlocks(lines: string[]): ExtractedBlock[] {
  if (lines.length > 1 && isTabbed(lines[0]))
    return tableToBlocks(lines.map((line) => line.split('\t')));

  const trimmed = lines.map((line) => line.trim());
  if (isListLike(trimmed))
    return trimmed.map((line) => ({ kind: 'row', text: collapse(stripListMarker(line)) }));

  return [{ kind: 'paragraph', text: collapse(trimmed.join(' ')) }];
}

// A list marker: a dash, star, bullet or en dash, or a number followed by "." or ")".
const LIST_MARKER = /^(?:[-*•–]|\d{1,3}[.)])\s+/;

// Separate entries (lists, schedules, key: value notes) must not be glued into one sentence,
// while hard-wrapped prose must be. Wrapped prose has long lines; entries are short and
// rarely end a sentence.
function isListLike(lines: string[]): boolean {
  if (lines.length < 2)
    return false;
  if (lines.every((line) => LIST_MARKER.test(line)))
    return true;
  const averageLength = lines.reduce((sum, line) => sum + line.length, 0) / lines.length;
  // A sentence end may be followed by a closing quote or bracket.
  const sentenceEnds = lines.filter((line) => /[.!?]["')\]]*$/.test(line)).length;

  return averageLength <= 50 && sentenceEnds / lines.length < 0.3;
}

// Removes a leading list marker, if the line has one.
function stripListMarker(line: string): string {
  return line.replace(LIST_MARKER, '');
}

// Whether a line could be a title: at most 80 characters, not a table or list line, and not
// ending in punctuation.
function isTitleLine(line: string): boolean {
  const trimmed = line.trim();

  return (
    trimmed.length <= 80 &&
    !isTabbed(line) &&
    !LIST_MARKER.test(trimmed) &&
    !/[.!?:;,]$/.test(trimmed)
  );
}

// Each row repeats its column names so a passage cut from the middle of a table still says
// what its values mean.
export function tableToBlocks(rows: string[][]): ExtractedBlock[] {
  return rowsToBlocks(readTable(rows));
}

interface Table {
  header: string[] | null;
  body: string[][];
}

// Cleans the cells, drops empty rows and splits off the header when the first row is one.
// The CSV extractor takes its metadata from the same split, so blocks and metadata agree.
function readTable(rows: string[][]): Table {
  const cleaned = rows
    .map((row) => row.map((cell) => collapse(cell)))
    .filter((row) => row.some((cell) => cell));
  const header =
    cleaned.length > 1 && looksLikeHeader(cleaned[0], cleaned.slice(1)) ? cleaned[0] : null;

  return { header, body: header ? cleaned.slice(1) : cleaned };
}

// One row block per body row: "Column: value" pairs under a header, cells joined by " | "
// without one.
function rowsToBlocks({ header, body }: Table): ExtractedBlock[] {
  return body.map((row) => ({
    kind: 'row',
    text: header ? labelledRow(header, row) : row.filter(Boolean).join(' | '),
  }));
}

// A row as "Column: value" pairs joined by "; ". Empty cells are left out, and a cell beyond
// the header is labelled by its position.
function labelledRow(header: string[], row: string[]): string {
  return row
    .map((cell, index) => (cell ? `${header[index] || `Column ${index + 1}`}: ${cell}` : ''))
    .filter(Boolean)
    .join('; ');
}

// Whether the first row names the columns rather than holding a record: all text, all
// different, no name repeated as a value in its own column ("Card" above "Card" is data), and
// above at least one column of numbers, dates, codes or emails. A first record of plain words,
// such as a receipt's "Green Leaf Market, Groceries, Card", therefore stays a row. So does a
// real header above words only; its names then appear once instead of on every row.
function looksLikeHeader(row: string[], body: string[][]): boolean {
  const names = row.map((cell) => cell.trim());
  if (!areDistinctNames(names))
    return false;
  const columns = names.map((_, index) => columnValues(body, index));

  return !nameRepeatsInColumn(names, columns) && columns.some(isTypedColumn);
}

// Names that are all present, all different, and none starting like a number or an amount.
function areDistinctNames(names: string[]): boolean {
  const allText = names.every((name) => name && !/^[-+$€£]?\d/.test(name));

  return allText && new Set(names).size === names.length;
}

// The non-empty values in one column of the body.
function columnValues(body: string[][], index: number): string[] {
  return body.map((cells) => (cells[index] ?? '').trim()).filter(Boolean);
}

// Whether any name also appears as a value in its own column.
function nameRepeatsInColumn(names: string[], columns: string[][]): boolean {
  return names.some((name, index) =>
    columns[index].some((value) => value.toLowerCase() === name.toLowerCase()),
  );
}

// Values of another kind than the names: at least half of the column holds a digit or an "@".
function isTypedColumn(values: string[]): boolean {
  const typed = values.filter((value) => /[\d@]/.test(value)).length;

  return values.length > 0 && typed * 2 >= values.length;
}

// Splits delimited text into rows of cells. A quoted cell may hold the delimiter, line breaks
// and doubled quotes; the input must use \n line endings (see cleanText).
export function parseDelimited(source: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  const endCell = (): void => {
    row.push(cell);
    cell = '';
  };
  const endRow = (): void => {
    endCell();
    rows.push(row);
    row = [];
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      // Inside quotes, "" is a literal quote and a single " closes the quoted part.
      if (char !== '"') {
        cell += char;
      } else if (source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = false;
      }
    } else if (char === '"' && !cell) {
      // A quote opens a quoted cell only as the cell's first character; elsewhere it is text.
      quoted = true;
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n') {
      endRow();
    } else {
      cell += char;
    }
  }

  // The last row, when no line break follows it.
  if (cell || row.length)
    endRow();

  return rows;
}

// The candidate (, tab ; |) that occurs most often in the first line, quoted text aside; a
// comma when none occurs.
function sniffDelimiter(source: string): string {
  const firstLine = source.split('\n', 1)[0].replace(/"[^"]*"/g, '');
  let best = ',';
  let bestCount = 0;
  for (const candidate of [',', '\t', ';', '|']) {
    const count = firstLine.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }

  return best;
}

// Flattens JSON into blocks. An object's plain fields become "key: value" rows; a nested object,
// or an array of objects, becomes a section headed by its key; an array is one row per item.
export function jsonToBlocks(value: unknown, level = 1): ExtractedBlock[] {
  if (Array.isArray(value))
    return rowBlocks(value.map((item) => flattenRecord(item)));
  if (!isRecord(value))
    return rowBlocks([formatPrimitive(value)]);

  const blocks: ExtractedBlock[] = [];
  const nested: ExtractedBlock[] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (opensSection(entry)) {
      const children = jsonToBlocks(entry, level + 1);
      if (children.length)
        nested.push({ kind: 'heading', level, text: key }, ...children);
      continue;
    }
    const text = inlineText(entry);
    if (text)
      blocks.push({ kind: 'row', text: `${key}: ${text}` });
  }

  // Scalars first: once a heading opens, everything after it would be filed under that heading.
  return [...blocks, ...nested];
}

// One row block per non-empty text.
function rowBlocks(texts: string[]): ExtractedBlock[] {
  return texts.filter(Boolean).map((text) => ({ kind: 'row', text }));
}

// A nested object, or an array holding one, gets a section of its own.
function opensSection(entry: unknown): boolean {
  return isRecord(entry) || (Array.isArray(entry) && entry.some((item) => isRecord(item)));
}

// A plain value as text. An array of plain values stays on one row: "tags: a, b, c".
function inlineText(entry: unknown): string {
  if (Array.isArray(entry))
    return entry.map(formatPrimitive).filter(Boolean).join(', ');

  return formatPrimitive(entry);
}

// One record as one line: "key: value" pairs joined by "; ", nested keys as dotted paths
// ("merchant.city: Lisbon"), and array items joined by ", ".
function flattenRecord(value: unknown, prefix = ''): string {
  if (Array.isArray(value)) {
    const items = value.map((item) => flattenRecord(item)).filter(Boolean);
    return labelled(prefix, items.join(', '));
  }
  if (!isRecord(value))
    return labelled(prefix, formatPrimitive(value));

  return Object.entries(value)
    .map(([key, entry]) => flattenRecord(entry, prefix ? `${prefix}.${key}` : key))
    .filter(Boolean)
    .join('; ');
}

// "prefix: text", or the text alone when there is no prefix; empty text stays empty.
function labelled(prefix: string, text: string): string {
  return text && prefix ? `${prefix}: ${text}` : text;
}

// A plain value as single-line text; null and undefined give ''.
function formatPrimitive(value: unknown): string {
  if (value === null || value === undefined)
    return '';

  return collapse(String(value));
}

// Whether a value is a plain object: not null and not an array.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Drops a leading byte-order mark, turns \r\n and \r into \n and composes accents (NFC).
function cleanText(source: string): string {
  return source.replace(/^﻿/, '').replace(/\r\n?/g, '\n').normalize('NFC');
}

// Collapses every run of whitespace, line breaks included, into one space and trims the ends.
function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

// A file name's extension in lowercase, or '' when it has none.
function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');

  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}
