import { PdfExtractor, PdfJsLike, PdfTextItem, itemsToLines, linesToBlocks } from './pdf-extractor';
import { textInput } from './text-extractor';

// A pdf.js text run at x 72 on baseline y, set at the given type size.
function item(str: string, y: number, size = 10, hasEOL = false): PdfTextItem {
  return { str, transform: [size, 0, 0, size, 72, y], height: size, hasEOL };
}

describe('itemsToLines', () => {
  it('groups runs that share a baseline and starts a line when it changes', () => {
    const lines = itemsToLines(
      [item('Hello', 700), item(' ', 700), item('world', 700, 10, true), item('Next line', 688)],
      1,
    );
    expect(lines.map((line) => [line.text, line.y, line.page])).toEqual([
      ['Hello world', 700, 1],
      ['Next line', 688, 1],
    ]);
  });
});

describe('linesToBlocks', () => {
  // A visual line as itemsToLines produces it.
  const line = (text: string, y: number, size = 10, page = 1) => ({ text, y, size, page });

  it('rebuilds paragraphs from leading and detects headings from type size', () => {
    const blocks = linesToBlocks([
      line('Lisbon Trip Plan', 760, 17),
      line('1 Flights and transfers', 720, 12),
      line('The outbound flight leaves San Jose in the evening and', 700),
      line('lands in Lisbon the next morning after one connection.', 688),
      line('A second paragraph starts after a wider gap.', 660),
      line('2', 40),
    ]);
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Lisbon Trip Plan', page: 1 },
      { kind: 'heading', level: 2, text: '1 Flights and transfers', page: 1 },
      {
        kind: 'paragraph',
        text: 'The outbound flight leaves San Jose in the evening and lands in Lisbon the next morning after one connection.',
        page: 1,
      },
      { kind: 'paragraph', text: 'A second paragraph starts after a wider gap.', page: 1 },
    ]);
  });

  it('rejoins a word broken by typesetting but keeps a real hyphen', () => {
    const blocks = linesToBlocks([
      line('The well-known museum offers a discount for early reser-', 700),
      line('vations. Tickets for the guided tour are sold by a well-', 688),
      line('known agency next to the Santa-', 676),
      line('Justa lift.', 664),
    ]);
    expect(blocks[0].text).toBe(
      'The well-known museum offers a discount for early reservations. ' +
        'Tickets for the guided tour are sold by a well-known agency next to the Santa-Justa lift.',
    );
  });

  it('drops page numbers at the top or bottom of a page but keeps a year on its own line', () => {
    const blocks = linesToBlocks([
      line('12', 780),
      line('Annual report', 740, 14),
      line('2026', 720, 14),
      line('Revenue grew in every quarter.', 690),
      line('13', 40),
    ]);
    expect(blocks).toEqual([
      { kind: 'heading', level: 2, text: 'Annual report 2026', page: 1 },
      { kind: 'paragraph', text: 'Revenue grew in every quarter.', page: 1 },
    ]);
  });

  it('does not continue a paragraph across a page break', () => {
    const blocks = linesToBlocks([
      line('End of page one', 80),
      line('start of page two', 760, 10, 2),
    ]);
    expect(blocks.map((block) => block.page)).toEqual([1, 2]);
  });
});

describe('PdfExtractor', () => {
  it('reads every page through the supplied pdf.js and releases the document', async () => {
    let destroyed = false;
    const pdfjs: PdfJsLike = {
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 2,
          getPage: (pageNumber: number) =>
            Promise.resolve({
              getTextContent: () =>
                Promise.resolve({
                  items: [item(`Text on page ${pageNumber}.`, 700), { type: 'beginMarkedContent' }],
                }),
            }),
          getMetadata: () => Promise.resolve({ info: { Title: ' Trip plan ', Author: '' } }),
          destroy: () => {
            destroyed = true;

            return Promise.resolve();
          },
        }),
      }),
    };
    const extractor = new PdfExtractor(() => Promise.resolve(pdfjs));
    const input = textInput('trip.PDF', '', '');

    expect(extractor.supports(input)).toBe(true);
    const document = await extractor.extract(input);
    expect(document.metadata).toEqual({ pages: '2', title: 'Trip plan' });
    expect(document.blocks).toEqual([
      { kind: 'paragraph', text: 'Text on page 1.', page: 1 },
      { kind: 'paragraph', text: 'Text on page 2.', page: 2 },
    ]);
    expect(destroyed).toBe(true);
  });
});
