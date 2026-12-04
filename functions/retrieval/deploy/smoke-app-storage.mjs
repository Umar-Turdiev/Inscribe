// Manual deployed-storage check. No Gemini calls; only its own disposable app is removed.
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const base = new URL(process.env.FUNCTION_URL || '');
if (base.protocol !== 'https:' || ['localhost','127.0.0.1','[::1]'].includes(base.hostname))
  throw new Error('FUNCTION_URL must be a deployed HTTPS function.');
let token = process.env.ID_TOKEN;
if (!token) {
  if (!process.env.FIREBASE_WEB_API_KEY) throw new Error('Set FIREBASE_WEB_API_KEY or ID_TOKEN.');
  const response = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + encodeURIComponent(process.env.FIREBASE_WEB_API_KEY), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }),
  });
  if (!response.ok) throw new Error('Firebase sign-in failed: HTTP ' + response.status);
  token = (await response.json()).idToken;
}
if (!token) throw new Error('Firebase did not return an ID token.');
const appId = 'storage-smoke-' + randomUUID();
async function call(operation, extra = {}) {
  const response = await fetch(base.href.replace(/\/$/,'') + '/app-storage', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation, appId, ...extra }),
  });
  if (!response.ok) throw new Error(operation + ' failed: HTTP ' + response.status);
  return response.json();
}
assert.equal((await call('status')).backend, 'cloud', 'The backend must use Firestore/Cloud Storage.');
const javascript = 'function App() { return null; }';
const artifact = { appId, versionId: 'v1', createdAt: Date.now(), source: javascript, javascript, css: '', diagnostics: [],
  digest: createHash('sha256').update(javascript).digest('hex'), hasWidget: false,
  manifest: { schemaVersion: 1, sdkVersion: 1, toolchain: 'react-tsx-v1', title: 'Storage smoke test', description: 'Disposable storage check',
    collections: [{ name: 'entries', fields: { label: 'string', amount: 'number' } }],
    widget: { caption: 'Storage check', tone: 'neutral', surface: 'solid' }, actions: [{ id: 'open', label: 'Open app', presentation: 'open-app' }] } };
try {
  await call('save-artifact', { artifact });
  assert.equal((await call('get-artifact', { versionId: 'v1' })).javascript, javascript);
  assert.ok((await call('list-apps')).some(app => app.id === appId));
  await call('put-record', { collection: 'entries', id: 'row', value: { label: 'Stored', amount: 12 } });
  assert.equal((await call('list-records', { collection: 'entries' }))[0].value.amount, 12);
  await call('save-artifact', { artifact: { ...artifact, versionId: 'v2' } });
  await call('activate', { versionId: 'v1' });
  assert.equal((await call('list-apps')).find(app => app.id === appId).activeVersionId, 'v1');
  assert.equal(await call('count-records'), 1);
  await call('remove-record', { collection: 'entries', id: 'row' });
  assert.equal(await call('count-records'), 0);
} finally { await call('delete-app'); }
assert.equal(await call('get-artifact', { versionId: 'v1' }), null);
console.log('Cloud app storage smoke test passed; disposable app removed.');
