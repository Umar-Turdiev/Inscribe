import {
  DelimitedExtractor,
  ExtractorRegistry,
  JsonExtractor,
  createDefaultExtractors,
  jsonToBlocks,
  parseDelimited,
  parsePlainText,
  textInput,
} from './text-extractor';

describe('parsePlainText', () => {
  it('turns a titled tab-separated schedule into a heading and self-describing rows', () => {
    const blocks = parsePlainText(
      '2026 F1 Race Schedule\nRound \tGrand Prix\tVenue\tRace Date\n1\tAustralian Grand Prix\tMelbourne\tMarch 8\n8\tMonaco Grand Prix\tMonaco\tJune 7',
      false,
    );
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: '2026 F1 Race Schedule' },
      {
        kind: 'row',
        text: 'Round: 1; Grand Prix: Australian Grand Prix; Venue: Melbourne; Race Date: March 8',
      },
      {
        kind: 'row',
        text: 'Round: 8; Grand Prix: Monaco Grand Prix; Venue: Monaco; Race Date: June 7',
      },
    ]);
  });

  it('joins hard-wrapped prose into one paragraph', () => {
    const blocks = parsePlainText(
      'We land in Lisbon on the second of May and stay for a full week before\ncontinuing north by train. The hotel is already booked and paid for in full.',
      false,
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind).toBe('paragraph');
    expect(blocks[0].text).toContain('before continuing north');
  });

  it('keeps list entries apart and does not mistake the first entry for a title', () => {
    expect(parsePlainText('milk\neggs\nbread', false)).toEqual([
      { kind: 'row', text: 'milk' },
      { kind: 'row', text: 'eggs' },
      { kind: 'row', text: 'bread' },
    ]);
    expect(parsePlainText('- passport\n- charger', false).map((block) => block.text)).toEqual([
      'passport',
      'charger',
    ]);
  });

  it('reads markdown headings with their depth', () => {
    const blocks = parsePlainText('# Trip\n\n## Budget\n\nFlights cost 420 euros.', true);
    expect(blocks.map((block) => [block.kind, block.level ?? 0, block.text])).toEqual([
      ['heading', 1, 'Trip'],
      ['heading', 2, 'Budget'],
      ['paragraph', 0, 'Flights cost 420 euros.'],
    ]);
  });
});

describe('delimited and json extraction', () => {
  it('parses quoted cells that contain the delimiter, quotes and newlines', () => {
    expect(parseDelimited('name,note\n"Smith, J.","said ""hi""\nthen left"', ',')).toEqual([
      ['name', 'note'],
      ['Smith, J.', 'said "hi"\nthen left'],
    ]);
  });

  it('sniffs the delimiter and labels each row with its columns', async () => {
    const document = await new DelimitedExtractor().extract(
      textInput('expenses.csv', 'text/csv', 'title;amount\nGroceries;42.5\nRent;900'),
    );
    expect(document.blocks.map((block) => block.text)).toEqual([
      'title: Groceries; amount: 42.5',
      'title: Rent; amount: 900',
    ]);
    expect(document.metadata).toEqual({ rows: '2', columns: 'title, amount' });
  });

  it('flattens app state into rows grouped under the collection name', () => {
    expect(
      jsonToBlocks({
        newTitle: '',
        owner: 'Sam',
        expenses: [
          { title: 'Groceries', amount: 42.5 },
          { title: 'Rent', amount: 900 },
        ],
      }),
    ).toEqual([
      { kind: 'row', text: 'owner: Sam' },
      { kind: 'heading', level: 1, text: 'expenses' },
      { kind: 'row', text: 'title: Groceries; amount: 42.5' },
      { kind: 'row', text: 'title: Rent; amount: 900' },
    ]);
  });

  it('falls back to plain text when a json file does not parse', async () => {
    const document = await new JsonExtractor().extract(
      textInput('broken.json', 'application/json', '{ not json'),
    );
    expect(document.blocks).toEqual([{ kind: 'paragraph', text: '{ not json' }]);
  });
});

describe('ExtractorRegistry', () => {
  const registry = new ExtractorRegistry(createDefaultExtractors());

  it('routes each input to the most specific extractor', () => {
    expect(registry.find(textInput('a.csv', 'text/csv', ''))?.id).toBe('delimited');
    expect(registry.find(textInput('a.json', 'application/json', ''))?.id).toBe('json');
    expect(registry.find(textInput('a.md', '', ''))?.id).toBe('plain-text');
  });

  it('claims nothing it cannot read', () => {
    expect(registry.find(textInput('photo.png', 'image/png', ''))).toBeNull();
    expect(registry.find(textInput('paper.pdf', 'application/pdf', ''))).toBeNull();
  });
});

describe('table headers', () => {
  it('keeps a first record of plain words as a row', async () => {
    const document = await new DelimitedExtractor().extract(
      textInput(
        'merchants.csv',
        'text/csv',
        'Green Leaf Market,Groceries,Card\nCity Parking,Transport,Card\n' +
          'Brightside Hardware,Home,Cash',
      ),
    );
    expect(document.blocks.map((block) => block.text)).toEqual([
      'Green Leaf Market | Groceries | Card',
      'City Parking | Transport | Card',
      'Brightside Hardware | Home | Cash',
    ]);
    expect(document.metadata).toEqual({ rows: '3' });
  });

  it('keeps a first record whose words repeat as values below it', () => {
    const blocks = parsePlainText(
      'Pending\tGreen Leaf Market\tCard\nPaid\tCity Parking\t12.50\nPending\tBrightside\t7.00',
      false,
    );
    expect(blocks.map((block) => block.text)).toEqual([
      'Pending | Green Leaf Market | Card',
      'Paid | City Parking | 12.50',
      'Pending | Brightside | 7.00',
    ]);
  });

  it('reads a header above a column of amounts', () => {
    const blocks = parsePlainText('Item\tPrice\nOat milk\t2.49\nBananas\t1.43', false);
    expect(blocks.map((block) => block.text)).toEqual([
      'Item: Oat milk; Price: 2.49',
      'Item: Bananas; Price: 1.43',
    ]);
  });
});
