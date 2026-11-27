import { firebaseTenant } from '../auth';
import { EvidencePack } from '../models/retrieval';
import { KnowledgeSourceStatus } from '../repository';
import { HashingEmbeddingProvider } from '../services/retrieval/embedding-provider';
import { RetrievalPipeline } from '../services/retrieval/retrieval-pipeline';
import {
  CHECKLIST_APP,
  CHECKLIST_STATE,
  LIBRARY_FILES,
  LIBRARY_QUERIES,
  SCHEDULE,
  TRIP,
  librarySources,
} from '../testing/fixtures';
import { RunningFunction, serveFunction } from '../testing/server';
import { FileLike, RetrievalClient } from './retrieval-client';

// A browser File stand-in over text.
function file(name: string, text: string, type = ''): FileLike {
  return {
    name,
    type,
    arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer,
  };
}

describe('RetrievalClient against a local function', () => {
  let running: RunningFunction;

  afterEach(async () => {
    await running?.close();
    vi.useRealTimers();
  });

  it('keeps a file with an app, exposes its ownership and removes it across visits', async () => {
    running = await serveFunction();
    const client = new RetrievalClient({ baseUrl: running.url });
    await client.ingestFile(file('lease.txt', 'Monthly rent is $800.'), { id: 'lease', scope: 'session' });
    await client.moveSource('lease', 'app', 'budget');
    expect(client.sources[0]).toMatchObject({ scope: 'app', appId: 'budget' });
    const nextVisit = new RetrievalClient({ baseUrl: running.url });
    await nextVisit.refresh();
    expect(nextVisit.sources[0]).toMatchObject({ scope: 'app', appId: 'budget', updatedAt: expect.any(Number) });
    expect((await nextVisit.retrieve({ text: 'rent', scopes: ['app'], appId: 'water' })).items).toEqual([]);
    expect((await nextVisit.retrieve({ text: 'rent', scopes: ['app'], appId: 'budget' })).items[0].text).toContain('$800');
    await nextVisit.removeSource('lease');
    await client.refresh();
    expect(client.sources).toEqual([]);
  });

  it('answers every query exactly as the app pipeline does', async () => {
    // Distinct ingest times, so the order sources were added in is unambiguous.
    vi.useFakeTimers({ toFake: ['Date'] });
    let clock = Date.UTC(2026, 10, 1);
    const reference = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
    for (const input of librarySources()) {
      vi.setSystemTime((clock += 1000));
      await reference.ingest(input);
    }
    running = await serveFunction();
    const client = new RetrievalClient({ baseUrl: running.url });
    for (const source of LIBRARY_FILES) {
      vi.setSystemTime((clock += 1000));
      await client.ingestFile(file(source.name, source.text), {
        id: source.id,
        scope: source.scope,
      });
    }
    vi.setSystemTime((clock += 1000));
    await client.ingestAppState(CHECKLIST_APP.appId, CHECKLIST_APP.title, CHECKLIST_STATE);

    for (const query of LIBRARY_QUERIES) {
      // The pack as the app's pipeline builds it, after the same trip through JSON.
      expect(await client.retrieve(query)).toEqual(
        JSON.parse(JSON.stringify(await reference.retrieve(query))),
      );
    }
  });

  it('keeps the status list as the app did, and a new page load sees only lasting sources', async () => {
    running = await serveFunction();
    const updates: KnowledgeSourceStatus[][] = [];
    const client = new RetrievalClient({
      baseUrl: running.url,
      onSourcesChange: (sources) => updates.push(sources),
    });

    const pending = client.ingestFile(file('trip.md', TRIP), { id: 'trip', scope: 'session' });
    expect(client.sources).toEqual([
      { id: 'trip', name: 'trip.md', phase: 'indexing', detail: '', scope: 'session' },
    ]);
    await pending;
    await client.ingestFile(file('f1.txt', SCHEDULE), { id: 'f1', scope: 'personal' });

    expect(client.sources.map((source) => [source.id, source.phase])).toEqual([
      ['trip', 'ready'],
      ['f1', 'ready'],
    ]);
    expect(updates.length).toBeGreaterThanOrEqual(4);

    const nextPageLoad = new RetrievalClient({ baseUrl: running.url });
    await nextPageLoad.refresh();
    expect(nextPageLoad.sources.map((source) => source.id)).toEqual(['f1']);

    await client.removeSource('f1');
    await nextPageLoad.refresh();
    expect(nextPageLoad.sources).toEqual([]);
  });

  it('reports a file the function cannot read as unsupported', async () => {
    running = await serveFunction();
    const client = new RetrievalClient({ baseUrl: running.url });

    await client.ingestFile(file('photo.png', '', 'image/png'), { id: 'photo', scope: 'session' });

    expect(client.sources).toEqual([
      {
        id: 'photo',
        name: 'photo.png',
        phase: 'unsupported',
        detail: 'No text extractor for "photo.png".',
        scope: 'session',
      },
    ]);
  });

  it('sends the ID token, and reports a refused request as an error', async () => {
    const verify = async (token: string): Promise<{ uid: string }> => {
      if (token !== 'valid-token')
        throw new Error('bad token');

      return { uid: 'user-1' };
    };
    running = await serveFunction({}, { resolveTenant: firebaseTenant(verify) });
    const signedIn = new RetrievalClient({
      baseUrl: running.url,
      getIdToken: async () => 'valid-token',
    });
    const signedOut = new RetrievalClient({ baseUrl: running.url, getIdToken: async () => null });

    await signedIn.ingestFile(file('trip.md', TRIP), { id: 'trip', scope: 'session' });
    await signedOut.ingestFile(file('trip.md', TRIP), { id: 'trip', scope: 'session' });

    expect(signedIn.sources[0].phase).toBe('ready');
    expect(signedOut.sources[0]).toMatchObject({ phase: 'error', detail: 'Missing bearer token.' });
    await expect(signedOut.retrieve({ text: 'hotel', scopes: ['session'] })).rejects.toThrow(
      'Missing bearer token.',
    );
  });
});

interface Call {
  method: string;
  path: string;
  body: { id?: string; name?: string; title?: string } | undefined;
  headers: Record<string, string>;
}

// A fetch that records each call and, while holding, keeps each answer until released.
class ScriptedFetch {
  readonly calls: Call[] = [];
  holding = true;
  inFlight = 0;
  maxInFlight = 0;
  // When set, ingests answer null, as when another client's request took over.
  superseded = false;
  private readonly held: Array<() => void> = [];

  readonly fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const body = init?.body ? (JSON.parse(String(init.body)) as Call['body']) : undefined;
    this.calls.push({
      method: init?.method ?? 'GET',
      path,
      body,
      headers: init?.headers as Record<string, string>,
    });
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    if (this.holding)
      await new Promise<void>((resolve) => this.held.push(resolve));
    this.inFlight -= 1;

    return this.answer(path, body);
  }) as typeof fetch;

  // Answers the oldest held call.
  release(): void {
    this.held.shift()?.();
  }

  // What each call sent, as "path name".
  get sent(): string[] {
    return this.calls.map((call) => {
      const label = call.body?.name ?? call.body?.title ?? call.body?.id ?? '';

      return `${call.path} ${label}`.trim();
    });
  }

  private answer(path: string, body: Call['body']): Response {
    if (path === '/remove-source')
      return new Response(null, { status: 204 });
    if (path === '/sources')
      return Response.json({ sources: [] });
    if (path === '/retrieve')
      return Response.json({ query: '', mode: 'empty', items: [] } as Partial<EvidencePack>);
    const status = this.superseded
      ? null
      : { id: body?.id, name: body?.name, phase: 'ready', detail: '1 passages' };

    return Response.json({ status });
  }
}

describe('RetrievalClient request order', () => {
  function setup(holding = true): { client: RetrievalClient; server: ScriptedFetch } {
    const server = new ScriptedFetch();
    server.holding = holding;
    const client = new RetrievalClient({
      baseUrl: 'https://retrieval.example/',
      sessionId: 'session-1',
      fetch: server.fetch,
    });

    return { client, server };
  }

  it('sends requests for one source one at a time, in call order', async () => {
    const { client, server } = setup();

    const first = client.ingestFile(file('a.txt', 'first'), { id: 'doc', scope: 'session' });
    await vi.waitFor(() => expect(server.calls).toHaveLength(1));
    const second = client.ingestFile(file('b.txt', 'second'), { id: 'doc', scope: 'session' });
    await Promise.resolve();
    expect(server.calls).toHaveLength(1);
    server.release();
    await vi.waitFor(() => expect(server.calls).toHaveLength(2));
    server.release();
    await Promise.all([first, second]);

    expect(server.sent).toEqual(['/ingest-file a.txt', '/ingest-file b.txt']);
    expect(server.maxInFlight).toBe(1);
    expect(client.sources).toEqual([
      { id: 'doc', name: 'b.txt', phase: 'ready', detail: '1 passages', scope: 'session' },
    ]);
  });

  it('never sends a request that a newer one replaced before its turn', async () => {
    const { client, server } = setup();

    const inFlight = client.ingestFile(file('a.txt', 'a'), { id: 'doc', scope: 'session' });
    await vi.waitFor(() => expect(server.calls).toHaveLength(1));
    const replaced = client.ingestFile(file('b.txt', 'b'), { id: 'doc', scope: 'session' });
    const latest = client.ingestFile(file('c.txt', 'c'), { id: 'doc', scope: 'session' });
    server.release();
    await vi.waitFor(() => expect(server.calls).toHaveLength(2));
    server.release();
    await Promise.all([inFlight, replaced, latest]);

    expect(server.sent).toEqual(['/ingest-file a.txt', '/ingest-file c.txt']);
  });

  // As in KnowledgeBaseService, a request's turn comes on a later microtask, so of several
  // requests made back to back only the last is ever sent.
  it('sends only the last of several requests made back to back', async () => {
    const { client, server } = setup(false);

    await Promise.all([
      client.ingestFile(file('a.txt', 'a'), { id: 'doc', scope: 'session' }),
      client.ingestFile(file('b.txt', 'b'), { id: 'doc', scope: 'session' }),
    ]);

    expect(server.sent).toEqual(['/ingest-file b.txt']);
  });

  it('drops a removed source at once and sends the removal after the request in flight', async () => {
    const { client, server } = setup();

    const inFlight = client.ingestFile(file('a.txt', 'a'), { id: 'doc', scope: 'session' });
    await vi.waitFor(() => expect(server.calls).toHaveLength(1));
    const queued = client.ingestFile(file('b.txt', 'b'), { id: 'doc', scope: 'session' });
    const removal = client.removeSource('doc');

    expect(client.sources).toEqual([]);
    server.release();
    await vi.waitFor(() => expect(server.calls).toHaveLength(2));
    server.release();
    await Promise.all([inFlight, queued, removal]);

    expect(server.sent).toEqual(['/ingest-file a.txt', '/remove-source doc']);
    expect(client.sources).toEqual([]);
  });

  it('waits for queued requests before retrieving', async () => {
    const { client, server } = setup();

    const ingest = client.ingestFile(file('a.txt', 'a'), { id: 'doc', scope: 'session' });
    const retrieve = client.retrieve({ text: 'a', scopes: ['session'] });
    await vi.waitFor(() => expect(server.calls).toHaveLength(1));
    await Promise.resolve();
    expect(server.calls).toHaveLength(1);
    server.release();
    await vi.waitFor(() => expect(server.calls).toHaveLength(2));
    server.release();
    await Promise.all([ingest, retrieve]);

    expect(server.sent).toEqual(['/ingest-file a.txt', '/retrieve']);
  });

  it('sends requests for different sources side by side', async () => {
    const { client, server } = setup();

    const requests = [
      client.ingestFile(file('a.txt', 'a'), { id: 'a', scope: 'session' }),
      client.ingestAppState('notes', 'Notes', { text: 'b' }),
    ];
    await vi.waitFor(() => expect(server.calls).toHaveLength(2));
    server.release();
    server.release();
    await Promise.all(requests);

    expect(server.maxInFlight).toBe(2);
    expect([...server.sent].sort()).toEqual(['/ingest-app-state Notes', '/ingest-file a.txt']);
  });

  it('sends the session id, and the token only when there is one', async () => {
    const server = new ScriptedFetch();
    server.holding = false;
    let token: string | null = 'id-token';
    const client = new RetrievalClient({
      baseUrl: 'https://retrieval.example',
      sessionId: 'session-9',
      getIdToken: async () => token,
      fetch: server.fetch,
    });

    await client.refresh();
    token = null;
    await client.refresh();

    expect(server.calls[0].headers).toEqual({
      'X-Session-Id': 'session-9',
      Authorization: 'Bearer id-token',
    });
    expect(server.calls[1].headers).toEqual({ 'X-Session-Id': 'session-9' });
    expect(server.calls[0].path).toBe('/sources');
  });

  it("reloads the status list when another client's request took over", async () => {
    const { client, server } = setup(false);
    server.superseded = true;

    await client.ingestFile(file('a.txt', 'a'), { id: 'doc', scope: 'session' });

    expect(server.sent).toEqual(['/ingest-file a.txt', '/sources']);
    expect(client.sources).toEqual([]);
  });

  it('gives each client its own session id unless one is passed in', () => {
    const first = new RetrievalClient({ baseUrl: 'https://retrieval.example' });
    const second = new RetrievalClient({ baseUrl: 'https://retrieval.example' });

    expect(first.sessionId).not.toBe(second.sessionId);
  });
});
