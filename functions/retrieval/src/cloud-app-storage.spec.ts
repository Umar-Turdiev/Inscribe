import { createHash } from 'node:crypto';
import { CloudAppPersistence } from './cloud-app-storage';
import type { StoredArtifact } from './app-storage';

// Firebase API doubles exercise metadata/code separation and interrupted writes without a cloud account.
function storage() {
  const documents = new Map<string, any>(), objects = new Map<string, Buffer>();
  let failCommit = false;
  const doc = (path: string): any => ({
    path, collection: (name: string) => collection(path + '/' + name),
    get: async () => { const value = structuredClone(documents.get(path)); return { exists: value !== undefined, data: () => value }; },
    set: async (value: unknown) => { documents.set(path, structuredClone(value)); },
    delete: async () => { documents.delete(path); },
  });
  const collection = (path: string, filter?: [string, unknown]): any => ({
    doc: (id: string) => doc(path + '/' + id),
    where: (field: string, _op: string, value: unknown) => collection(path, [field, value]),
    get: async () => ({ docs: [...documents.entries()].filter(([key, value]) => key.startsWith(path + '/') &&
      !key.slice(path.length + 1).includes('/') && (!filter || value[filter[0]] === filter[1]))
      .map(([key, value]) => ({ id: key.split('/').at(-1), data: () => structuredClone(value) })) }),
  });
  const firestore: any = {
    collection,
    batch: () => {
      const writes: Array<[string, unknown]> = [];
      return { set: (ref: { path: string }, value: unknown) => { writes.push([ref.path, value]); },
        commit: async () => { if (failCommit) throw new Error('Firestore unavailable'); for (const [path, value] of writes) documents.set(path, structuredClone(value)); } };
    },
    recursiveDelete: async (ref: { path: string }) => { for (const key of documents.keys()) if (key === ref.path || key.startsWith(ref.path + '/')) documents.delete(key); },
  };
  const bucket: any = { file: (path: string) => ({
    save: async (value: string) => { objects.set(path, Buffer.from(value)); },
    download: async () => { if (!objects.has(path)) throw new Error('not found'); return [objects.get(path)]; },
    delete: async () => { objects.delete(path); },
  }) };
  return { documents, objects, firestore, bucket, fail: () => { failCommit = true; } };
}

function artifact(versionId = 'v1'): StoredArtifact {
  const javascript = 'function App() { return null; }';
  return { appId: 'app-1', versionId, createdAt: 123, manifest: { title: 'Test',
    collections: [{ name: 'entries', fields: { amount: 'number' } }], widget: { caption: 'Test', tone: 'teal', surface: 'solid' } },
    source: javascript, css: '', javascript, digest: createHash('sha256').update(javascript).digest('hex') };
}

it('stores code in Cloud Storage, metadata/records in Firestore, and restores through a fresh adapter', async () => {
  const backend = storage();
  const first = new CloudAppPersistence(backend.firestore, backend.bucket);
  await first.saveArtifact('alice', artifact());
  await first.putRecord('alice', 'app-1', { id: 'r1', collection: 'entries', value: { amount: 5 }, updatedAt: 1 });
  expect(backend.objects.size).toBe(1);
  expect([...backend.objects.values()][0].toString()).toContain('function App()');
  expect([...backend.documents.values()].some(item => 'javascript' in item)).toBe(false);
  expect([...backend.documents.values()].some(item => item.value?.amount === 5)).toBe(true);
  const fresh = new CloudAppPersistence(backend.firestore, backend.bucket);
  expect(await fresh.getArtifact('alice', 'app-1', 'v1')).toEqual(artifact());
  expect(await fresh.listRecords('alice', 'app-1', 'entries')).toHaveLength(1);
  expect(await fresh.listApps('bob')).toEqual([]);
  expect(await fresh.getArtifact('bob', 'app-1', 'v1')).toBeNull();
  await fresh.saveArtifact('alice', artifact('v2'));
  expect(await fresh.listArtifacts('alice', 'app-1')).toHaveLength(2);
  await fresh.removeRecord('alice', 'app-1', 'entries', 'r1');
  expect(await fresh.listRecords('alice', 'app-1')).toEqual([]);
  await fresh.deleteApp('alice', 'app-1');
  expect(await fresh.listApps('alice')).toEqual([]);
  expect(backend.objects.size).toBe(0);
  expect(backend.documents.size).toBe(0);
});

it('keeps the previous version readable and removes an orphan upload when Firestore commit fails', async () => {
  const backend = storage();
  const store = new CloudAppPersistence(backend.firestore, backend.bucket);
  await store.saveArtifact('alice', artifact()); backend.fail();
  await expect(store.saveArtifact('alice', artifact('v2'))).rejects.toThrow('Firestore unavailable');
  expect(backend.objects.size).toBe(1);
  expect(await store.getArtifact('alice', 'app-1', 'v1')).toEqual(artifact());
  expect(await store.getArtifact('alice', 'app-1', 'v2')).toBeNull();
  expect((await store.listApps('alice'))[0].activeVersionId).toBe('v1');
});
