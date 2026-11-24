import { ContextScope } from '../../models/retrieval';
import { formatEvidence } from './context-assembler';
import { EmbeddingProvider, HashingEmbeddingProvider } from './embedding-provider';
import { IngestInput, RetrievalPipeline } from './retrieval-pipeline';
import { UnsupportedSourceError, textInput } from './text-extractor';

const SCHEDULE = [
  '2026 F1 Race Schedule',
  'Round \tGrand Prix\tVenue\tRace Date',
  '1\tAustralian Grand Prix\tMelbourne\tMarch 8',
  '2\tChinese Grand Prix (Sprint)\tShanghai\tMarch 15',
  '8\tMonaco Grand Prix\tMonaco\tJune 7',
  '21\tSão Paulo Grand Prix\tSão Paulo\tNovember 8',
].join('\n');

const TRIP = `# Lisbon trip

## Flights

The outbound flight is TP 1361, leaving San Jose on 2026-05-01 and landing in Lisbon the next morning. Seats 14A and 14B are confirmed and both checked bags are included in the fare. Online check-in opens exactly one day before departure.

The return flight is TP 1362 on 2026-05-09 at 08:15. It connects through Newark with a layover of just under three hours. Keep the boarding passes because the airline asks for them at the connection.

## Hotel

Hotel Aurora in the Alfama district is booked for eight nights under confirmation QX7-4410. Breakfast is included and the front desk is staffed around the clock. The room has a small balcony facing the river and a safe for passports.

Late checkout until two in the afternoon was requested but is not guaranteed. The hotel can store luggage on the last day at no charge. A city tourist tax is paid in cash on arrival.

## Budget

The total budget for the trip is 3,200 euros for two people. Flights took 1,180 euros and the hotel another 1,040 euros, which leaves 980 euros for food, transit and museums. A daily allowance of about 120 euros keeps the plan on track.

## Packing

Lisbon is built on steep hills, so comfortable walking shoes matter more than anything else. Bring a light rain jacket because spring showers are common. A universal power adapter and a spare phone battery are also worth the space.`;

// A file source; with no media type, its extension picks the extractor.
function source(
  id: string,
  name: string,
  text: string,
  scope: ContextScope = 'session',
): IngestInput {
  return { id, name, origin: 'file', scope, content: textInput(name, '', text) };
}

// A pipeline with the default configuration and the offline hashing embedder.
function pipeline(
  embedder: EmbeddingProvider | undefined = new HashingEmbeddingProvider(),
): RetrievalPipeline {
  return new RetrievalPipeline({ embedder });
}

describe('RetrievalPipeline', () => {
  it('passes a small source through whole, in reading order, when it fits the budget', async () => {
    const kb = pipeline();
    const result = await kb.ingest(source('f1', 'f1-2026-schedule.txt', SCHEDULE));
    const pack = await kb.retrieve({ text: 'countdown to every race', scopes: ['session'] });

    expect(result.extractor).toBe('plain-text');
    expect(result.dense).toBe('indexed');
    expect(pack.mode).toBe('full');
    // Nothing was ranked: every passage is equally included and rank is reading position.
    expect(pack.items.every((item) => item.relevance === 1)).toBe(true);
    expect(pack.items.map((item) => item.rank)).toEqual(pack.items.map((_, index) => index + 1));
    const text = formatEvidence(pack.items);
    expect(text).toContain('[E1] f1-2026-schedule.txt · 2026 F1 Race Schedule');
    expect(text.indexOf('Round: 1;')).toBeLessThan(text.indexOf('Round: 21;'));
    expect(text).toContain('Venue: São Paulo; Race Date: November 8');
  });

  it('retrieves the passage holding an exact identifier and returns its whole coarse location', async () => {
    const kb = pipeline();
    await kb.ingest(source('trip', 'trip.md', TRIP));
    const pack = await kb.retrieve({
      text: 'What is the hotel confirmation number QX7-4410?',
      scopes: ['session'],
      budgetTokens: 200,
    });

    expect(pack.mode).toBe('retrieved');
    expect(pack.tokenEstimate).toBeLessThanOrEqual(200);
    expect(pack.items[0].rank).toBe(1);
    expect(pack.items[0].span.section).toBe('Lisbon trip › Hotel');
    expect(pack.items[0].retrievers).toContain('lexical');
    // The lexical hit is a three-sentence window; the evidence is the paragraph around it.
    expect(pack.items[0].text).toContain('QX7-4410');
    expect(pack.items[0].text).toContain('safe for passports');
    expect(pack.diagnostics.lexicalHits).toBeGreaterThan(0);
    expect(pack.diagnostics.denseHits).toBeGreaterThan(0);
  });

  it('orders retrieved evidence with the best passage first and the runner-up last', async () => {
    const kb = new RetrievalPipeline({
      embedder: new HashingEmbeddingProvider(),
      config: { assembly: { includeAllWhenFits: false, minRelevanceRatio: 0 } },
    });
    await kb.ingest(source('trip', 'trip.md', TRIP));
    const pack = await kb.retrieve({
      text: 'flight TP 1361 departure date, seats and return flight TP 1362',
      scopes: ['session'],
    });

    expect(pack.mode).toBe('retrieved');
    expect(pack.items.length).toBeGreaterThanOrEqual(3);
    expect(pack.items[0].span.section).toBe('Lisbon trip › Flights');
    expect(pack.items[0].rank).toBe(1);
    expect(pack.items[pack.items.length - 1].rank).toBe(2);
    expect(pack.items.map((item) => item.ref)).toEqual(
      pack.items.map((_, index) => `E${index + 1}`),
    );
  });

  it('answers from lexical ranking alone when embedding fails, and says so', async () => {
    const failing: EmbeddingProvider = {
      id: 'offline',
      embedDocuments: () => Promise.reject(new Error('network down')),
      embedQuery: () => Promise.reject(new Error('network down')),
    };
    const kb = pipeline(failing);
    const result = await kb.ingest(source('trip', 'trip.md', TRIP));
    const pack = await kb.retrieve({ text: 'tourist tax', scopes: ['session'], budgetTokens: 200 });

    expect(result.dense).toBe('failed');
    expect(result.denseError).toBe('network down');
    expect(pack.items[0].text).toContain('tourist tax');
    expect(pack.items[0].retrievers).toEqual(['lexical']);
    expect(pack.diagnostics.notes).toHaveLength(1);
  });

  it('only searches sources the query is permitted to see', async () => {
    const kb = pipeline();
    await kb.ingest(
      source('session-notes', 'notes.txt', 'The wifi password is hunter2 at the cabin.'),
    );
    await kb.ingest({
      ...source('budget-state', 'Budget', '{"expenses":[{"title":"Rent","amount":900}]}', 'app'),
      origin: 'app-state',
      appId: 'app-1',
      content: textInput(
        'Budget.json',
        'application/json',
        '{"expenses":[{"title":"Rent","amount":900}]}',
      ),
    });
    await kb.ingest(
      source('library', 'passport.txt', 'Passport number X1234567 expires in 2031.', 'personal'),
    );

    const sessionOnly = await kb.retrieve({ text: 'rent', scopes: ['session'] });
    expect(formatEvidence(sessionOnly.items)).not.toContain('Rent');

    const otherApp = await kb.retrieve({ text: 'rent', scopes: ['app'], appId: 'app-2' });
    expect(otherApp.mode).toBe('empty');

    const ownApp = await kb.retrieve({ text: 'rent', scopes: ['app'], appId: 'app-1' });
    expect(formatEvidence(ownApp.items)).toContain(
      '[E1] Budget · expenses\ntitle: Rent; amount: 900',
    );

    const pinned = await kb.retrieve({
      text: 'passport',
      scopes: ['session', 'personal'],
      sourceIds: ['library'],
    });
    expect(pinned.items.map((item) => item.sourceId)).toEqual(['library']);
  });

  it('forgets a removed source in both indexes', async () => {
    const kb = pipeline();
    await kb.ingest(source('trip', 'trip.md', TRIP));
    await kb.ingest(source('f1', 'f1.txt', SCHEDULE));
    kb.removeSource('trip');

    const pack = await kb.retrieve({
      text: 'QX7-4410 hotel',
      scopes: ['session'],
      budgetTokens: 60,
    });
    expect(kb.sources().map((entry) => entry.id)).toEqual(['f1']);
    expect(formatEvidence(pack.items)).not.toContain('QX7-4410');
  });

  it('replaces a source that is ingested again under the same id', async () => {
    const kb = pipeline();
    await kb.ingest(source('note', 'note.txt', 'The meeting is on Monday in room 4.'));
    await kb.ingest(source('note', 'note.txt', 'The meeting moved to Thursday in room 9.'));

    const pack = await kb.retrieve({ text: 'meeting', scopes: ['session'] });
    expect(kb.sources()).toHaveLength(1);
    expect(formatEvidence(pack.items)).toContain('Thursday');
    expect(formatEvidence(pack.items)).not.toContain('Monday');
  });

  it('rejects files it has no extractor for and returns nothing when nothing is permitted', async () => {
    const kb = pipeline();
    await expect(
      kb.ingest({
        name: 'photo.png',
        origin: 'file',
        scope: 'session',
        content: textInput('photo.png', 'image/png', ''),
      }),
    ).rejects.toBeInstanceOf(UnsupportedSourceError);

    const pack = await kb.retrieve({ text: 'anything', scopes: ['session'] });
    expect(pack.mode).toBe('empty');
    expect(pack.items).toEqual([]);
  });

  it('respects stage switches in the configuration', async () => {
    const kb = new RetrievalPipeline({
      embedder: new HashingEmbeddingProvider(),
      config: {
        lexical: { enabled: false },
        assembly: { includeAllWhenFits: false, order: 'descending' },
      },
    });
    await kb.ingest(source('trip', 'trip.md', TRIP));
    const pack = await kb.retrieve({
      text: 'walking shoes for steep hills',
      scopes: ['session'],
      budgetTokens: 300,
    });

    expect(pack.mode).toBe('retrieved');
    expect(pack.diagnostics.lexicalHits).toBe(0);
    expect(pack.items.every((item) => item.retrievers.join() === 'dense')).toBe(true);
    expect(pack.items.map((item) => item.rank)).toEqual(pack.items.map((_, index) => index + 1));
  });
});
