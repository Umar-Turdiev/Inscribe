import { AppOverrides } from './app';
import { firebaseTenant } from './auth';
import { MemoryRepository } from './memory-repository';
import { RetrievalQuery } from './models/retrieval';
import { HashingEmbeddingProvider } from './services/retrieval/embedding-provider';
import { RetrievalPipeline } from './services/retrieval/retrieval-pipeline';
import { CHECKLIST_STATE, TRIP, fileSource } from './testing/fixtures';
import { simplePdf } from './testing/pdf';
import { RunningFunction, serveFunction } from './testing/server';

let running: RunningFunction | undefined;

async function start(
  env: Record<string, string> = {},
  overrides: AppOverrides = {},
): Promise<string> {
  running = await serveFunction(env, overrides);

  return running.url;
}

interface CallOptions {
  method?: string;
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
}

// A JSON call from the default session.
function call(url: string, path: string, options: CallOptions = {}): Promise<Response> {
  return fetch(`${url}${path}`, {
    method: options.method ?? 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Session-Id': 'session-1',
      ...options.headers,
    },
    body:
      options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
}

function base64(text: string | Buffer): string {
  return Buffer.from(text).toString('base64');
}

const hotelQuery: RetrievalQuery = {
  text: 'hotel confirmation QX7-4410',
  scopes: ['session'],
  budgetTokens: 200,
};

describe('retrieval HTTP function', () => {
  afterEach(async () => {
    await running?.close();
    running = undefined;
    vi.restoreAllMocks();
  });

  it('ingests, lists, retrieves and removes a file', async () => {
    const url = await start();
    const reference = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
    await reference.ingest(fileSource('trip', 'trip.md', TRIP));

    const ingested = await call(url, '/ingest-file', {
      body: { id: 'trip', name: 'trip.md', scope: 'session', content: base64(TRIP) },
    });
    const { status } = await ingested.json();
    expect(ingested.status).toBe(200);
    expect(status).toMatchObject({ id: 'trip', name: 'trip.md', phase: 'ready' });

    const listed = await call(url, '/sources', { method: 'GET' });
    expect(await listed.json()).toEqual({ sources: [expect.objectContaining({ ...status, scope: 'session', updatedAt: expect.any(Number) })] });

    const retrieved = await call(url, '/retrieve', { body: { query: hotelQuery } });
    // The pack as the app's pipeline builds it, after the same trip through JSON.
    expect(await retrieved.json()).toEqual(
      JSON.parse(JSON.stringify(await reference.retrieve(hotelQuery))),
    );

    const removed = await call(url, '/remove-source', { body: { id: 'trip' } });
    expect(removed.status).toBe(204);
    expect(await (await call(url, '/sources', { method: 'GET' })).json()).toEqual({ sources: [] });
  });

  it("ingests a micro-app's state", async () => {
    const url = await start();

    const response = await call(url, '/ingest-app-state', {
      body: { appId: 'checklist', title: 'Packing checklist', state: CHECKLIST_STATE },
    });

    expect((await response.json()).status).toMatchObject({
      id: 'app-state:checklist',
      name: 'Packing checklist',
      phase: 'ready',
    });
  });

  it('reads PDFs with the real pdf.js', async () => {
    const url = await start();
    const pdf = simplePdf([
      { text: 'Lisbon trip', size: 20 },
      {
        text: 'Hotel Aurora in the Alfama district is booked under confirmation QX7-4410.',
        size: 11,
      },
      { text: 'Breakfast is included and the front desk is open all night.', size: 11 },
    ]);

    const ingested = await call(url, '/ingest-file', {
      body: {
        id: 'trip-pdf',
        name: 'trip.pdf',
        type: 'application/pdf',
        scope: 'session',
        content: base64(pdf),
      },
    });
    const retrieved = await call(url, '/retrieve', { body: { query: hotelQuery } });

    expect((await ingested.json()).status).toMatchObject({ phase: 'ready' });
    const pack = await retrieved.json();
    expect(pack.items[0].text).toContain('QX7-4410');
    expect(pack.items[0].span).toMatchObject({ page: 1, section: 'Lisbon trip' });
  });

  it('answers a CORS preflight', async () => {
    const url = await start();

    const response = await fetch(`${url}/retrieve`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://app.example', 'Access-Control-Request-Method': 'POST' },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-headers')).toContain('X-Session-Id');
  });

  it('allows only the configured origins', async () => {
    const url = await start({ CORS_ORIGINS: 'https://app.example' });

    const allowed = await call(url, '/sources', {
      method: 'GET',
      headers: { Origin: 'https://app.example' },
    });
    const other = await call(url, '/sources', {
      method: 'GET',
      headers: { Origin: 'https://evil.example' },
    });

    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://app.example');
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it.each<[string, string, CallOptions, string]>([
    [
      'a missing id',
      '/ingest-file',
      { body: { name: 'a.txt', scope: 'session', content: '' } },
      'id must be a non-empty string.',
    ],
    [
      'an unknown scope',
      '/ingest-file',
      { body: { id: 'a', name: 'a.txt', scope: 'global', content: '' } },
      'scope must be one of: session, app, personal.',
    ],
    [
      'a state that is not an object',
      '/ingest-app-state',
      { body: { appId: 'a', title: 'A', state: [1] } },
      'state must be a JSON object.',
    ],
    [
      'a query without scopes',
      '/retrieve',
      { body: { query: { text: 'hotel' } } },
      'query.scopes must be an array.',
    ],
    [
      'a negative budget',
      '/retrieve',
      { body: { query: { text: 'hotel', scopes: [], budgetTokens: -5 } } },
      'query.budgetTokens must be a positive number.',
    ],
    [
      'a body that is not JSON',
      '/retrieve',
      { rawBody: 'hello', headers: { 'Content-Type': 'text/plain' } },
      'Expected a JSON object body.',
    ],
  ])('rejects %s with 400', async (_, path, options, message) => {
    const url = await start();

    const response = await call(url, path, options);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message });
  });

  it('requires a session id for a session-scoped source', async () => {
    const url = await start();

    const response = await call(url, '/ingest-file', {
      body: { id: 'trip', name: 'trip.md', scope: 'session', content: base64(TRIP) },
      headers: { 'X-Session-Id': '' },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'A session-scoped source needs a session id.' });
  });

  it('answers 404 for an unknown route', async () => {
    const url = await start();

    const response = await call(url, '/ingest', { body: {} });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'No route for POST /ingest.' });
  });

  it('refuses a file over the size limit with 413', async () => {
    const url = await start({}, { maxFileBytes: 100 });

    const response = await call(url, '/ingest-file', {
      body: { id: 'trip', name: 'trip.md', scope: 'session', content: base64(TRIP) },
    });

    expect(response.status).toBe(413);
  });

  it('with Firebase auth, serves only callers with a valid token', async () => {
    const verify = async (token: string): Promise<{ uid: string }> => {
      if (token !== 'valid-token')
        throw new Error('bad token');

      return { uid: 'user-1' };
    };
    const url = await start({}, { resolveTenant: firebaseTenant(verify) });

    const missing = await call(url, '/sources', { method: 'GET' });
    const invalid = await call(url, '/sources', {
      method: 'GET',
      headers: { Authorization: 'Bearer forged' },
    });
    const valid = await call(url, '/sources', {
      method: 'GET',
      headers: { Authorization: 'Bearer valid-token' },
    });

    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ error: 'Missing bearer token.' });
    expect(invalid.status).toBe(401);
    expect(await invalid.json()).toEqual({ error: 'Invalid or expired token.' });
    expect(valid.status).toBe(200);
  });

  it('keeps tenants apart', async () => {
    const url = await start();
    await call(url, '/ingest-file', {
      body: { id: 'trip', name: 'trip.md', scope: 'personal', content: base64(TRIP) },
      headers: { 'X-Tenant-Id': 'alice' },
    });

    const alice = await call(url, '/sources', {
      method: 'GET',
      headers: { 'X-Tenant-Id': 'alice' },
    });
    const bob = await call(url, '/sources', { method: 'GET', headers: { 'X-Tenant-Id': 'bob' } });

    expect((await alice.json()).sources).toHaveLength(1);
    expect((await bob.json()).sources).toEqual([]);
  });

  it('answers 500 without details when storage fails', async () => {
    const repository = new MemoryRepository();
    vi.spyOn(repository, 'list').mockRejectedValue(
      new Error('Firestore unavailable: secret detail'),
    );
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const url = await start({}, { repository });

    const response = await call(url, '/sources', { method: 'GET' });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Internal error.' });
    expect(logged).toHaveBeenCalled();
  });
});
