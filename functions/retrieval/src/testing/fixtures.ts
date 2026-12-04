import { ContextScope, RetrievalQuery } from '../models/retrieval';
import { IngestInput } from '../services/retrieval/retrieval-pipeline';
import { textInput } from '../services/retrieval/text-extractor';

// SCHEDULE and TRIP are the fixtures of the copied retrieval-pipeline.spec.ts.
export const SCHEDULE = [
  '2026 F1 Race Schedule',
  'Round \tGrand Prix\tVenue\tRace Date',
  '1\tAustralian Grand Prix\tMelbourne\tMarch 8',
  '2\tChinese Grand Prix (Sprint)\tShanghai\tMarch 15',
  '8\tMonaco Grand Prix\tMonaco\tJune 7',
  '21\tSão Paulo Grand Prix\tSão Paulo\tNovember 8',
].join('\n');

export const TRIP = `# Lisbon trip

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

export const EXPENSES = [
  'Date,Category,Amount,Note',
  '2026-05-02,Food,42.50,Lunch at Time Out Market',
  '2026-05-02,Transit,6.40,Tram 28 day pass',
  '2026-05-03,Museums,15.00,Jerónimos Monastery',
  '2026-05-04,Food,63.20,Dinner in Bairro Alto',
  '2026-05-05,Transit,4.10,Train to Sintra',
].join('\n');

export const CHECKLIST_STATE = {
  items: [
    { title: 'Pack walking shoes', done: false },
    { title: 'Print the hotel confirmation QX7-4410', done: true },
    { title: 'Buy a universal power adapter', done: false },
  ],
};

// A file source; with no media type, its extension picks the extractor.
export function fileSource(
  id: string,
  name: string,
  text: string,
  scope: ContextScope = 'session',
): IngestInput {
  return { id, name, origin: 'file', scope, content: textInput(name, '', text) };
}

export interface LibraryFile {
  id: string;
  name: string;
  text: string;
  scope: ContextScope;
}

// The library's files, in the order they are ingested. The checklist app state follows them.
export const LIBRARY_FILES: LibraryFile[] = [
  { id: 'trip', name: 'trip.md', text: TRIP, scope: 'session' },
  { id: 'f1', name: 'f1-2026-schedule.txt', text: SCHEDULE, scope: 'personal' },
  { id: 'expenses', name: 'expenses.csv', text: EXPENSES, scope: 'personal' },
];

export const CHECKLIST_APP = { appId: 'checklist', title: 'Packing checklist' };

// The library as pipeline inputs: three files across two scopes, then an app's state, exactly
// as KnowledgeBaseService.ingestAppState builds it.
export function librarySources(): IngestInput[] {
  return [
    ...LIBRARY_FILES.map((file) => fileSource(file.id, file.name, file.text, file.scope)),
    {
      id: `app-state:${CHECKLIST_APP.appId}`,
      name: CHECKLIST_APP.title,
      origin: 'app-state',
      scope: 'app',
      appId: CHECKLIST_APP.appId,
      content: textInput(
        `${CHECKLIST_APP.title}.json`,
        'application/json',
        JSON.stringify(CHECKLIST_STATE),
      ),
    },
  ];
}

// Queries that exercise every mode: full, ranked within tight budgets, blank, and filtered by
// app and by source list.
export const LIBRARY_QUERIES: RetrievalQuery[] = [
  { text: 'countdown to every race', scopes: ['personal'] },
  {
    text: 'What is the hotel confirmation number QX7-4410?',
    scopes: ['session'],
    budgetTokens: 200,
  },
  {
    text: 'When is the Monaco Grand Prix and where do we stay in Lisbon?',
    scopes: ['session', 'personal'],
    budgetTokens: 300,
  },
  { text: 'how much did we spend on food', scopes: ['personal'], budgetTokens: 120 },
  { text: 'power adapter', scopes: ['session', 'app'], appId: 'checklist', budgetTokens: 150 },
  { text: 'power adapter', scopes: ['session', 'app'], appId: 'other-app', budgetTokens: 150 },
  { text: 'train', scopes: ['session', 'personal'], sourceIds: ['expenses'], budgetTokens: 80 },
  { text: '', scopes: ['session', 'personal'], budgetTokens: 100 },
  { text: 'anything at all', scopes: [] },
];
