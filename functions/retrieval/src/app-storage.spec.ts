import { createHash } from 'node:crypto';
import { firebaseTenant } from './auth';
import { RunningFunction, serveFunction } from './testing/server';

const javascript = 'function App() { return null; }';
const artifact = (versionId = 'v1') => ({
  appId: 'cloud-test', versionId, createdAt: 123,
  manifest: { schemaVersion: 1, sdkVersion: 1, toolchain: 'react-tsx-v1', title: 'Cloud test',
    collections: [{ name: 'entries', fields: { label: 'string', amount: 'number' } }],
    widget: { caption: 'Test', tone: 'teal', surface: 'solid' }, actions: [{ id: 'open', label: 'Open app', presentation: 'open-app' }] },
  source: javascript, css: '', javascript, digest: createHash('sha256').update(javascript).digest('hex'), diagnostics: [],
});
let running: RunningFunction;
afterEach(async () => { await running?.close(); });

async function send(body: Record<string, unknown>, tenant = 'alice', token?: string) {
  return fetch(running.url + '/app-storage', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tenant-Id': tenant, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body) });
}
async function request(operation: string, extra: Record<string, unknown> = {}, tenant = 'alice') {
  const response = await send({ operation, appId: 'cloud-test', ...extra }, tenant);
  expect(response.status).toBe(200);
  return response.json();
}

it('round-trips app versions and shared records through the authenticated storage HTTP contract', async () => {
  running = await serveFunction();
  expect(await request('status')).toEqual({ backend: 'memory' });
  await request('save-artifact', { artifact: artifact() });
  await request('save-artifact', { artifact: artifact('v2') });
  expect(await request('list-apps')).toEqual([expect.objectContaining({ id: 'cloud-test', activeVersionId: 'v2', runtimeKind: 'react-v1' })]);
  expect(await request('get-artifact', { versionId: 'v1' })).toEqual(artifact());
  expect(await request('list-artifacts')).toHaveLength(2);
  await request('put-record', { collection: 'entries', id: 'row-1', value: { label: 'Lunch', amount: 12 } });
  await request('put-record', { collection: 'entries', id: 'row-1', value: { label: 'Dinner', amount: 18 } });
  expect(await request('count-records')).toBe(1);
  expect(await request('list-records', { collection: 'entries' })).toEqual([expect.objectContaining({ id: 'row-1', value: { label: 'Dinner', amount: 18 } })]);
  await request('activate', { versionId: 'v1' });
  expect((await request('list-apps'))[0].activeVersionId).toBe('v1');
  await request('rename', { title: 'Renamed app' });
  expect((await request('list-apps'))[0].title).toBe('Renamed app');
  expect(await request('count-records')).toBe(1);
  await request('remove-record', { collection: 'entries', id: 'row-1' });
  expect(await request('count-records')).toBe(0);
  await request('delete-app');
  expect(await request('list-apps')).toEqual([]);
  expect(await request('get-artifact', { versionId: 'v1' })).toBeNull();
  expect(await request('list-artifacts')).toEqual([]);
});

it('isolates tenants and rejects forged paths, bad code hashes and invalid record schemas', async () => {
  running = await serveFunction();
  await request('save-artifact', { artifact: artifact() });
  expect(await request('list-apps', {}, 'bob')).toEqual([]);
  expect(await request('get-artifact', { versionId: 'v1', tenant: 'alice' }, 'bob')).toBeNull();
  expect((await send({ operation: 'put-record', appId: 'cloud-test', collection: 'entries', id: 'x', value: { amount: 1 } }, 'bob')).status).toBe(400);
  expect((await send({ operation: 'get-artifact', appId: '../alice', versionId: 'v1' })).status).toBe(400);
  expect((await send({ operation: 'save-artifact', artifact: { ...artifact(), digest: 'forged' } })).status).toBe(400);
  expect((await send({ operation: 'put-record', appId: 'cloud-test', collection: 'entries', id: 'x', value: { amount: 'wrong' } })).status).toBe(400);
  expect((await send({ operation: 'put-record', appId: 'cloud-test', collection: 'secrets', id: 'x', value: {} })).status).toBe(400);
  expect(await request('count-records')).toBe(0);
});

it('requires Firebase identity in cloud auth mode and ignores the tenant header', async () => {
  running = await serveFunction({}, { resolveTenant: firebaseTenant(async token => {
    if (token !== 'valid') throw new Error('bad token');
    return { uid: 'verified-user' };
  }) });
  expect((await send({ operation: 'list-apps' })).status).toBe(401);
  expect((await send({ operation: 'list-apps' }, 'alice', 'invalid')).status).toBe(401);
  expect((await send({ operation: 'save-artifact', artifact: artifact() }, 'forged-tenant', 'valid')).status).toBe(200);
  const response = await send({ operation: 'list-apps' }, 'other-forged-tenant', 'valid');
  expect(await response.json()).toHaveLength(1);
});

