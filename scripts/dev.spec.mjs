import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usesLocalSources } from './dev.mjs';

test('starts a source service only for explicit development loopback configuration', () => {
  assert.equal(usesLocalSources("retrieval: { functionUrl: 'http://127.0.0.1:8080', localTenantId: 'dev' }"), true);
  assert.equal(usesLocalSources("retrieval: { functionUrl: 'http://localhost:8080/', localTenantId: 'dev' }"), true);
  assert.equal(usesLocalSources("retrieval: { functionUrl: 'https://sources.example.com', localTenantId: 'dev' }"), false);
  assert.equal(usesLocalSources("retrieval: { functionUrl: 'http://127.0.0.1:8080' }"), false);
  assert.equal(usesLocalSources(''), false);
});
