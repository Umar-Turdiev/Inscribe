import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { CodeAppStore } from './code-app-store';
import { MicroAppRegistryService } from './micro-app-registry';
import { RetrievalService } from './retrieval';
import { REFERENCE_MANIFEST } from '../../testing/reference-code-app';
import { CodeAppArtifact } from '../../models/code-app';

const artifact: CodeAppArtifact = { appId: 'cloud-app', versionId: 'v1', createdAt: 1, manifest: REFERENCE_MANIFEST,
  source: 'function App() { return null; }', css: '', javascript: '', digest: '', diagnostics: [] };
function transport() { return { appStorage: vi.fn().mockResolvedValue(null) }; }

it('defaults to IndexedDB and never calls the cloud transport for local writes', async () => {
  const remote = transport(), store = new CodeAppStore('indexeddb', remote as unknown as RetrievalService);
  expect(TestBed.inject(CodeAppStore).cloudEnabled).toBe(false);
  const id = 'local-' + crypto.randomUUID();
  await store.saveArtifact({ ...artifact, appId: id });
  await store.putRecord(id, REFERENCE_MANIFEST, 'entries', { label: 'Local', amount: 3 });
  expect(await store.getArtifact(id, 'v1')).toMatchObject({ appId: id });
  expect(await store.countAppRecords(id)).toBe(1);
  expect(remote.appStorage).not.toHaveBeenCalled();
  await store.deleteApp(id);
});

it('routes cloud artifact/record writes, reads, version activation and deletion through the authenticated backend', async () => {
  const remote = transport(), store = new CodeAppStore('cloud', remote as unknown as RetrievalService);
  await store.saveArtifact(artifact);
  expect(remote.appStorage).toHaveBeenLastCalledWith({ operation: 'save-artifact', artifact });
  remote.appStorage.mockResolvedValueOnce(artifact);
  expect(await store.getArtifact('cloud-app', 'v1')).toBe(artifact);
  remote.appStorage.mockResolvedValueOnce([artifact]);
  expect(await store.listArtifacts('cloud-app')).toEqual([artifact]);
  const record = { id: 'r1', collection: 'entries', value: { amount: 4 }, updatedAt: 1 };
  remote.appStorage.mockResolvedValueOnce(record);
  expect(await store.putRecord('cloud-app', REFERENCE_MANIFEST, 'entries', record.value, 'r1')).toBe(record);
  expect(remote.appStorage).toHaveBeenLastCalledWith({ operation: 'put-record', appId: 'cloud-app', collection: 'entries', value: { amount: 4 }, id: 'r1' });
  remote.appStorage.mockResolvedValueOnce([record]);
  expect(await store.listRecords('cloud-app', 'entries')).toEqual([record]);
  remote.appStorage.mockResolvedValueOnce(1);
  expect(await store.countAppRecords('cloud-app')).toBe(1);
  await store.activateArtifact('cloud-app', 'v1');
  expect(remote.appStorage).toHaveBeenLastCalledWith({ operation: 'activate', appId: 'cloud-app', versionId: 'v1' });
  await store.removeRecord('cloud-app', REFERENCE_MANIFEST, 'entries', 'r1');
  await store.deleteApp('cloud-app');
  expect(remote.appStorage).toHaveBeenLastCalledWith({ operation: 'delete-app', appId: 'cloud-app' });
});

it('copies cloud records into a disposable local preview and keeps preview interactions off the network', async () => {
  const remote = transport(), store = new CodeAppStore('cloud', remote as unknown as RetrievalService);
  remote.appStorage.mockResolvedValueOnce([{ id: 'r1', collection: 'entries', value: { label: 'Saved', amount: 3 }, updatedAt: 1 }]);
  const preview = 'preview-' + crypto.randomUUID();
  await store.copyAppRecords('cloud-app', preview, REFERENCE_MANIFEST);
  expect(remote.appStorage).toHaveBeenCalledTimes(1);
  expect((await store.listRecords(preview, 'entries'))[0].value['label']).toBe('Saved');
  await store.putRecord(preview, REFERENCE_MANIFEST, 'entries', { label: 'Preview only', amount: 9 }, 'r1');
  await store.deleteApp(preview);
  expect(remote.appStorage).toHaveBeenCalledTimes(1);
});

it('surfaces a failed cloud write without saving it silently into IndexedDB', async () => {
  const remote = transport(), store = new CodeAppStore('cloud', remote as unknown as RetrievalService);
  remote.appStorage.mockRejectedValue(new Error('offline'));
  const id = 'failed-cloud-' + crypto.randomUUID();
  await expect(store.putRecord(id, REFERENCE_MANIFEST, 'entries', { amount: 1 })).rejects.toThrow('offline');
  expect(await new CodeAppStore().listRecords(id, 'entries')).toEqual([]);
});

it('restores remote app metadata on a fresh registry without replacing the local-mode index', async () => {
  const localKey = 'inscribe.micro-apps.index', cloudKey = 'inscribe.micro-apps.cloud.index';
  const local = JSON.stringify([{ id: 'local-only', title: 'Local', createdAt: 1 }]);
  localStorage.setItem(localKey, local); localStorage.removeItem(cloudKey);
  const remote = transport(), store = new CodeAppStore('cloud', remote as unknown as RetrievalService);
  remote.appStorage.mockResolvedValue([{ id: 'cloud-app', title: 'Cloud', createdAt: 1, runtimeKind: 'react-v1', activeVersionId: 'v1' }]);
  const registry = new MicroAppRegistryService({} as any, store);
  try {
    await registry.ready;
    expect(registry.getApp('cloud-app')?.activeVersionId).toBe('v1');
    expect(registry.getApp('local-only')).toBeNull();
    expect(localStorage.getItem(localKey)).toBe(local);
    expect(registry.cloudError()).toBe('');
  } finally { registry.ngOnDestroy(); localStorage.removeItem(localKey); localStorage.removeItem(cloudKey); }
});
