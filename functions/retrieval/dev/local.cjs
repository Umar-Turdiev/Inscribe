// Explicit development server: bound to loopback, in-memory storage, no Firebase credentials.
const { http } = require('@google-cloud/functions-framework');
const { getTestServer } = require('@google-cloud/functions-framework/testing');
const { createApp } = require('../lib/app');
const { readSettings } = require('../lib/settings');

const settings = readSettings({
  ...process.env,
  RETRIEVAL_STORE: 'memory', RETRIEVAL_AUTH: 'none',
  CORS_ORIGINS: 'http://localhost:4201,http://127.0.0.1:4201',
});
http('retrieval-local', createApp(settings));
getTestServer('retrieval-local').listen(8080, '127.0.0.1', () => {
  console.log(`Retrieval ready at http://127.0.0.1:8080 (temporary memory storage, ${settings.geminiApiKey ? 'hybrid search' : 'keyword search; no Gemini key set'}).`);
});
