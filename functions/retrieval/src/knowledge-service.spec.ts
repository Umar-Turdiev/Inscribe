import { Caller, FileIngest, KnowledgeService, RequestError } from './knowledge-service';
import { KnowledgeRepository } from './repository';
import { ContextScope, RetrievalQuery } from './models/retrieval';
import {
  EmbeddingInput,
  EmbeddingProvider,
  HashingEmbeddingProvider,
} from './services/retrieval/embedding-provider';
import { RetrievalPipeline } from './services/retrieval/retrieval-pipeline';
import { textInput } from './services/retrieval/text-extractor';
import {
  CHECKLIST_APP,
  CHECKLIST_STATE,
  LIBRARY_FILES,
  LIBRARY_QUERIES,
  SCHEDULE,
  TRIP,
  fileSource,
  librarySources,
} from './testing/fixtures';
import { backends } from './testing/backends';

// Holds embedDocuments for passages containing a word until released, so a test can interleave
// requests at the point where the app's pipeline awaited its embedding call.
class GatedEmbedder implements EmbeddingProvider {
  readonly id = 'gated';
  private readonly inner = new HashingEmbeddingProvider();
  private readonly gates: Array<{ word: string; open: Promise<void>; reach: () => void }> = [];

  // Each hold stops one embedding call. reached settles once that call is waiting.
  hold(word: string): { reached: Promise<void>; release: () => void } {
    let release!: () => void;
    let reach!: () => void;
    const open = new Promise<void>((resolve) => (release = resolve));
    const reached = new Promise<void>((resolve) => (reach = resolve));
    this.gates.push({ word, open, reach });

    return { reached, release };
  }

  async embedDocuments(inputs: EmbeddingInput[]): Promise<Float32Array[]> {
    const index = this.gates.findIndex((gate) =>
      inputs.some((input) => input.text.includes(gate.word)),
    );
    if (index >= 0) {
      const [gate] = this.gates.splice(index, 1);
      gate.reach();
      await gate.open;
    }

    return this.inner.embedDocuments(inputs);
  }

  embedQuery(text: string): Promise<Float32Array> {
    return this.inner.embedQuery(text);
  }
}

class FailingEmbedder implements EmbeddingProvider {
  readonly id = 'failing';

  embedDocuments(): Promise<Float32Array[]> {
    return Promise.reject(new Error('Embedding service unavailable.'));
  }

  embedQuery(): Promise<Float32Array> {
    return Promise.reject(new Error('Embedding service unavailable.'));
  }
}

const me: Caller = { tenant: 'user-1', sessionId: 'session-1' };
const otherTab: Caller = { tenant: 'user-1', sessionId: 'session-2' };

function upload(
  id: string,
  name: string,
  text: string,
  scope: ContextScope = 'session',
): FileIngest {
  return { id, name, type: '', scope, content: Buffer.from(text) };
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const hotelQuery: RetrievalQuery = {
  text: 'hotel confirmation QX7-4410',
  scopes: ['session'],
  budgetTokens: 200,
};

// Every test runs on each backend: memory always, and Firestore with Cloud Storage when their
// emulators are running (npm run test:emulators).
describe.each(backends())('KnowledgeService on $name', (backend) => {
  async function setup(
    embedder: EmbeddingProvider = new HashingEmbeddingProvider(),
    options: { indexingWaitMs?: number } = {},
  ): Promise<{ service: KnowledgeService; repository: KnowledgeRepository }> {
    const repository = await backend.create();
    const service = new KnowledgeService({
      repository,
      createPipeline: () => new RetrievalPipeline({ embedder }),
      pollMs: 5,
      ...options,
    });

    return { service, repository };
  }

  it('answers every query exactly as the app pipeline does over the same sources', async () => {
    const reference = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
    for (const input of librarySources()) await reference.ingest(input);
    const { service } = await setup();
    for (const file of LIBRARY_FILES) {
      await service.ingestFile(me, upload(file.id, file.name, file.text, file.scope));
      // Distinct ingest times, so the order sources were added in is unambiguous.
      await pause(2);
    }
    await service.ingestAppState(me, CHECKLIST_APP.appId, CHECKLIST_APP.title, CHECKLIST_STATE);

    for (const query of LIBRARY_QUERIES) {
      expect(await service.retrieve(me, query)).toEqual(await reference.retrieve(query));
    }
  });

  it('reports each source with the status the app showed', async () => {
    const { service } = await setup();

    const status = await service.ingestFile(me, upload('trip', 'trip.md', TRIP));

    expect(status).toEqual({
      id: 'trip',
      name: 'trip.md',
      phase: 'ready',
      detail: expect.stringMatching(/^\d+ passages$/),
    });
    expect(await service.sources(me)).toEqual([expect.objectContaining({ ...status, scope: 'session', updatedAt: expect.any(Number) })]);
  });

  it('falls back to lexical-only retrieval when embedding fails, as the app does', async () => {
    const { service } = await setup(new FailingEmbedder());
    const reference = new RetrievalPipeline({ embedder: new FailingEmbedder() });
    await reference.ingest(fileSource('trip', 'trip.md', TRIP));

    const status = await service.ingestFile(me, upload('trip', 'trip.md', TRIP));

    expect(status).toEqual({
      id: 'trip',
      name: 'trip.md',
      phase: 'lexical-only',
      detail: 'Embedding service unavailable.',
    });
    expect(await service.retrieve(me, hotelQuery)).toEqual(await reference.retrieve(hotelQuery));
  });

  it('keeps the previous content when a re-ingest fails, as the app pipeline does', async () => {
    const { service } = await setup();
    const reference = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
    await reference.ingest(fileSource('doc', 'trip.md', TRIP));
    await expect(
      reference.ingest({
        id: 'doc',
        name: 'photo.png',
        origin: 'file',
        scope: 'session',
        content: textInput('photo.png', 'image/png', ''),
      }),
    ).rejects.toThrow();
    await service.ingestFile(me, upload('doc', 'trip.md', TRIP));

    const status = await service.ingestFile(me, {
      ...upload('doc', 'photo.png', ''),
      type: 'image/png',
    });

    expect(status?.phase).toBe('unsupported');
    expect(await service.retrieve(me, hotelQuery)).toEqual(await reference.retrieve(hotelQuery));
  });

  it('lets the latest request for a source win when requests overlap', async () => {
    const embedder = new GatedEmbedder();
    const { service } = await setup(embedder);
    const gate = embedder.hold('Lisbon');

    const first = service.ingestFile(me, upload('doc', 'trip.md', TRIP));
    await gate.reached;
    const second = await service.ingestFile(me, upload('doc', 'schedule.txt', SCHEDULE));
    gate.release();

    expect(await first).toBeNull();
    expect(second?.phase).toBe('ready');
    expect((await service.sources(me)).map((source) => source.name)).toEqual(['schedule.txt']);
    const pack = await service.retrieve(me, { text: 'Lisbon hotel', scopes: ['session'] });
    expect(pack.items.some((item) => item.text.includes('Lisbon'))).toBe(false);
    expect(await backend.snapshotCount()).toBe(1);
  });

  it('leaves nothing behind when a source is removed while it is indexing', async () => {
    const embedder = new GatedEmbedder();
    const { service } = await setup(embedder);
    const gate = embedder.hold('Lisbon');

    const pending = service.ingestFile(me, upload('doc', 'trip.md', TRIP));
    await gate.reached;
    await service.removeSource(me, 'doc');
    gate.release();

    expect(await pending).toBeNull();
    expect(await service.sources(me)).toEqual([]);
    expect((await service.retrieve(me, hotelQuery)).mode).toBe('empty');
    expect(await backend.snapshotCount()).toBe(0);
  });

  it('does not let a run from before a removal undo a re-add', async () => {
    const embedder = new GatedEmbedder();
    const { service } = await setup(embedder);
    const gate = embedder.hold('Lisbon');

    const beforeRemoval = service.ingestFile(me, upload('doc', 'trip.md', TRIP));
    await gate.reached;
    await service.removeSource(me, 'doc');
    await service.ingestFile(me, upload('doc', 'schedule.txt', SCHEDULE));
    gate.release();

    expect(await beforeRemoval).toBeNull();
    expect((await service.sources(me)).map((source) => source.name)).toEqual(['schedule.txt']);
    expect(await backend.snapshotCount()).toBe(1);
  });

  it('waits for indexing in progress, so a retrieve right after a drop sees the file', async () => {
    const embedder = new GatedEmbedder();
    const { service } = await setup(embedder);
    const gate = embedder.hold('Lisbon');

    const ingesting = service.ingestFile(me, upload('trip', 'trip.md', TRIP));
    await gate.reached;
    const answer = service.retrieve(me, hotelQuery);
    // Let retrieve start polling before the indexing finishes.
    await new Promise((resolve) => setTimeout(resolve, 30));
    gate.release();
    await ingesting;

    const pack = await answer;
    expect(pack.mode).toBe('retrieved');
    expect(pack.items[0].text).toContain('QX7-4410');
  });

  it('answers without a source whose indexing outlasts the wait', async () => {
    const embedder = new GatedEmbedder();
    const { service } = await setup(embedder, { indexingWaitMs: 40 });
    const gate = embedder.hold('Lisbon');

    const ingesting = service.ingestFile(me, upload('trip', 'trip.md', TRIP));
    await gate.reached;
    const pack = await service.retrieve(me, hotelQuery);
    gate.release();
    await ingesting;

    expect(pack.mode).toBe('empty');
  });

  it('reports indexing that died with its instance as an error and does not wait for it', async () => {
    let now = 1_000_000;
    const repository = await backend.create(() => now);
    const service = new KnowledgeService({
      repository,
      createPipeline: () => new RetrievalPipeline(),
      staleIndexingMs: 60_000,
      now: () => now,
    });
    await repository.claim(me.tenant, {
      id: 'doc',
      name: 'trip.md',
      scope: 'personal',
      request: 'lost',
    });
    now += 60_001;

    expect(await service.sources(me)).toEqual([
      expect.objectContaining({ id: 'doc', name: 'trip.md', phase: 'error', detail: 'Indexing did not finish.', scope: 'personal' }),
    ]);
    // The clock is frozen, so waiting on this source would never end.
    expect((await service.retrieve(me, { text: 'hotel', scopes: ['personal'] })).mode).toBe(
      'empty',
    );
  });

  it('shows session sources only to their session and other scopes to every session', async () => {
    const { service } = await setup();
    await service.ingestFile(me, upload('trip', 'trip.md', TRIP, 'session'));
    await service.ingestFile(me, upload('f1', 'f1.txt', SCHEDULE, 'personal'));

    expect((await service.sources(me)).map((source) => source.id).sort()).toEqual(['f1', 'trip']);
    expect((await service.sources(otherTab)).map((source) => source.id)).toEqual(['f1']);
    const pack = await service.retrieve(otherTab, {
      text: 'hotel QX7-4410',
      scopes: ['session', 'personal'],
    });
    expect(pack.items.every((item) => item.sourceId === 'f1')).toBe(true);

    // A session cannot remove what it cannot see.
    await service.removeSource(otherTab, 'trip');
    expect((await service.sources(me)).map((source) => source.id).sort()).toEqual(['f1', 'trip']);
  });

  it('requires a session id for a session-scoped source', async () => {
    const { service } = await setup();

    await expect(
      service.ingestFile({ tenant: 'user-1' }, upload('trip', 'trip.md', TRIP, 'session')),
    ).rejects.toBeInstanceOf(RequestError);
  });

  it('keeps tenants apart', async () => {
    const { service } = await setup();
    await service.ingestFile(me, upload('f1', 'f1.txt', SCHEDULE, 'personal'));
    const stranger: Caller = { tenant: 'user-2', sessionId: 'session-1' };

    expect(await service.sources(stranger)).toEqual([]);
    expect((await service.retrieve(stranger, { text: 'Monaco', scopes: ['personal'] })).mode).toBe(
      'empty',
    );
  });

  it("replaces an app's previous state on re-ingest", async () => {
    const { service } = await setup();
    await service.ingestAppState(me, 'notes', 'Notes', { text: 'Buy sunscreen' });
    await service.ingestAppState(me, 'notes', 'Notes', { text: 'Book the Sintra train' });

    const pack = await service.retrieve(me, { text: 'notes', scopes: ['app'], appId: 'notes' });

    expect((await service.sources(me)).map((source) => source.id)).toEqual(['app-state:notes']);
    expect(pack.items.map((item) => item.text).join(' ')).toContain('Sintra');
    expect(pack.items.map((item) => item.text).join(' ')).not.toContain('sunscreen');
  });

  it('loads each snapshot from storage once per instance', async () => {
    const { service, repository } = await setup();
    await service.ingestFile(me, upload('trip', 'trip.md', TRIP));
    await service.ingestFile(me, upload('f1', 'f1.txt', SCHEDULE, 'personal'));
    const load = vi.spyOn(repository, 'load');

    await service.retrieve(me, hotelQuery);
    await service.retrieve(me, hotelQuery);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('notes a stored source whose snapshot can no longer be read', async () => {
    const { service } = await setup();
    await service.ingestFile(me, upload('trip', 'trip.md', TRIP));
    await backend.dropSnapshots();

    const pack = await service.retrieve(me, hotelQuery);

    expect(pack.mode).toBe('empty');
    expect(pack.diagnostics.notes).toContain('1 stored source(s) could not be loaded.');
  });
});
