import { createHash } from 'node:crypto';
import { CloudRepository } from './cloud-repository';
import { SourceClaim } from './repository';
import { HashingEmbeddingProvider } from './services/retrieval/embedding-provider';
import { RetrievalPipeline, SourceSnapshot } from './services/retrieval/retrieval-pipeline';
import { emptyEmulatorStorage, emulatorsRunning } from './testing/backends';
import { SCHEDULE, TRIP, fileSource } from './testing/fixtures';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const DAY = 24 * 60 * 60 * 1000;

async function snapshotOf(text: string): Promise<SourceSnapshot> {
  const pipeline = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
  await pipeline.ingest(fileSource('doc', 'doc.md', text));

  return pipeline.snapshot('doc')!;
}

function claim(request: string, overrides: Partial<SourceClaim> = {}): SourceClaim {
  return { id: 'notes/2026.md', name: '2026.md', scope: 'personal', request, ...overrides };
}

const ready = { phase: 'ready', detail: '1 passages' } as const;

// The storage layout and its cleanup. Behaviour through the service is covered by
// knowledge-service.spec.ts, which runs against these emulators too.
describe.skipIf(!emulatorsRunning)('CloudRepository on the emulators', () => {
  const now = Date.UTC(2026, 10, 23);
  let storage: Awaited<ReturnType<typeof emptyEmulatorStorage>>;
  let repository: CloudRepository;

  beforeEach(async () => {
    storage = await emptyEmulatorStorage();
    repository = new CloudRepository({ ...storage, sessionTtlHours: 24, now: () => now });
  });

  async function objectNames(): Promise<string[]> {
    const [files] = await storage.bucket.getFiles();

    return files.map((file) => file.name).sort();
  }

  it('files records under hashed source ids and snapshots under request keys', async () => {
    const snapshot = await snapshotOf(TRIP);
    await repository.claim('user-1', claim('r1'));

    expect(await repository.commit('user-1', claim('r1'), ready, snapshot)).toBe(true);

    const key = `tenants/user-1/${sha256('notes/2026.md')}/r1.json`;
    const doc = await storage.firestore
      .doc(`retrievalTenants/user-1/sources/${sha256('notes/2026.md')}`)
      .get();
    expect(doc.data()).toMatchObject({ id: 'notes/2026.md', phase: 'ready', snapshot: key });
    expect(doc.data()?.['expiresAt']).toBeUndefined();
    expect(await objectNames()).toEqual([key]);
    expect(await repository.load(key)).toEqual(snapshot);
    expect(await repository.list('user-1')).toEqual([
      {
        id: 'notes/2026.md',
        name: '2026.md',
        scope: 'personal',
        appId: undefined,
        sessionId: undefined,
        request: 'r1',
        phase: 'ready',
        detail: '1 passages',
        startedAt: now,
        updatedAt: now,
        snapshot: key,
      },
    ]);
  });

  it('hashes a tenant id that is not safe as a path segment', async () => {
    await repository.claim('local/dev', claim('r1'));

    const doc = await storage.firestore
      .doc(`retrievalTenants/${sha256('local/dev')}/sources/${sha256('notes/2026.md')}`)
      .get();
    expect(doc.exists).toBe(true);
    expect(await repository.get('local/dev', 'notes/2026.md')).toMatchObject({ request: 'r1' });
  });

  it('expires session sources and keeps their snapshots under the session prefix', async () => {
    const session = claim('r1', { scope: 'session', sessionId: 'tab-1' });
    await repository.claim('user-1', session);
    await repository.commit('user-1', session, ready, await snapshotOf(TRIP));
    const ref = storage.firestore.doc(`retrievalTenants/user-1/sources/${sha256('notes/2026.md')}`);

    expect((await ref.get()).data()?.['expiresAt'].toMillis()).toBe(now + DAY);
    expect(await objectNames()).toEqual([
      `sessions/user-1/${sha256('tab-1')}/${sha256('notes/2026.md')}/r1.json`,
    ]);

    // Claimed again outside the session: the session fields go, the committed snapshot stays.
    await repository.claim('user-1', claim('r2', { scope: 'app', appId: 'notes' }));
    const data = (await ref.get()).data();
    expect(data).toMatchObject({ scope: 'app', appId: 'notes', request: 'r2' });
    expect(data?.['sessionId']).toBeUndefined();
    expect(data?.['expiresAt']).toBeUndefined();
    expect(data?.['snapshot']).toContain('/r1.json');
  });

  it('deletes the snapshot a newer commit replaces', async () => {
    await repository.claim('user-1', claim('r1'));
    await repository.commit('user-1', claim('r1'), ready, await snapshotOf(TRIP));
    await repository.claim('user-1', claim('r2'));

    await repository.commit('user-1', claim('r2'), ready, await snapshotOf(SCHEDULE));

    expect(await objectNames()).toEqual([`tenants/user-1/${sha256('notes/2026.md')}/r2.json`]);
  });

  it('keeps the committed snapshot when a request fails', async () => {
    await repository.claim('user-1', claim('r1'));
    await repository.commit('user-1', claim('r1'), ready, await snapshotOf(TRIP));
    await repository.claim('user-1', claim('r2'));

    await repository.commit('user-1', claim('r2'), { phase: 'unsupported', detail: 'No.' });

    expect(await repository.get('user-1', 'notes/2026.md')).toMatchObject({
      phase: 'unsupported',
      snapshot: `tenants/user-1/${sha256('notes/2026.md')}/r1.json`,
    });
    expect(await objectNames()).toHaveLength(1);
  });

  it('refuses a superseded commit and deletes what it uploaded', async () => {
    await repository.claim('user-1', claim('r1'));
    await repository.claim('user-1', claim('r2'));

    expect(await repository.commit('user-1', claim('r1'), ready, await snapshotOf(TRIP))).toBe(
      false,
    );

    expect(await repository.get('user-1', 'notes/2026.md')).toMatchObject({
      request: 'r2',
      phase: 'indexing',
    });
    expect(await objectNames()).toEqual([]);
  });

  it('refuses a commit for a removed source and deletes what it uploaded', async () => {
    await repository.claim('user-1', claim('r1'));
    await repository.remove('user-1', 'notes/2026.md');

    expect(await repository.commit('user-1', claim('r1'), ready, await snapshotOf(TRIP))).toBe(
      false,
    );

    expect(await repository.list('user-1')).toEqual([]);
    expect(await objectNames()).toEqual([]);
  });

  it('removes a record together with its snapshot', async () => {
    await repository.claim('user-1', claim('r1'));
    await repository.commit('user-1', claim('r1'), ready, await snapshotOf(TRIP));

    await repository.remove('user-1', 'notes/2026.md');
    await repository.remove('user-1', 'notes/2026.md');

    expect(await repository.get('user-1', 'notes/2026.md')).toBeUndefined();
    expect(await objectNames()).toEqual([]);
  });

  it('loads nothing for a snapshot that is gone', async () => {
    expect(await repository.load('tenants/user-1/missing/r1.json')).toBeUndefined();
  });
});
