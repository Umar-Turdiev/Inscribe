export const environment = {
  production: false,
  // Demo lock: use IndexedDB. Set to 'cloud' only after configuring the authenticated backend below.
  appStorage: { mode: 'indexeddb' as 'indexeddb' | 'cloud' },
  retrieval: {
    // Deployed HTTPS function URL. Leave empty to disable file reading.
    functionUrl: '',
    firebase: { apiKey: '', projectId: '', authDomain: '' },
    // Local backend only: functionUrl: 'http://127.0.0.1:8080', localTenantId: 'local-dev'.
  },
  gemini: {
    apiKey: '',
    models: {
      chat: 'your-chat-model',
      builder: 'your-builder-model',
    },
    apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    useGoogleSearchByDefault: true,
  },
};
