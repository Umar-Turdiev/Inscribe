import { readSettings } from './settings';

describe('readSettings', () => {
  it('defaults to cloud storage and Firebase auth', () => {
    expect(readSettings({ RETRIEVAL_BUCKET: 'inscribe-retrieval' })).toEqual({
      store: 'cloud',
      bucket: 'inscribe-retrieval',
      auth: 'firebase',
      geminiApiKey: undefined,
      geminiApiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      retrievalConfig: {},
      corsOrigins: ['*'],
      sessionTtlHours: 24,
    });
  });

  it('requires a bucket for cloud storage', () => {
    expect(() => readSettings({})).toThrow('RETRIEVAL_BUCKET is required');
    expect(readSettings({ RETRIEVAL_STORE: 'memory' }).bucket).toBeUndefined();
  });

  it('reads every variable', () => {
    const settings = readSettings({
      RETRIEVAL_STORE: 'memory',
      RETRIEVAL_AUTH: 'none',
      GEMINI_API_KEY: ' key ',
      GEMINI_API_BASE_URL: 'http://localhost:9000/v1',
      RETRIEVAL_CONFIG: '{"assembly":{"budgetTokens":2400}}',
      CORS_ORIGINS: 'https://a.example, https://b.example',
      SESSION_TTL_HOURS: '48',
    });

    expect(settings).toMatchObject({
      store: 'memory',
      auth: 'none',
      geminiApiKey: 'key',
      geminiApiBaseUrl: 'http://localhost:9000/v1',
      retrievalConfig: { assembly: { budgetTokens: 2400 } },
      corsOrigins: ['https://a.example', 'https://b.example'],
      sessionTtlHours: 48,
    });
  });

  it('refuses values it cannot use', () => {
    expect(() => readSettings({ RETRIEVAL_STORE: 'disk' })).toThrow(
      'RETRIEVAL_STORE must be one of: cloud, memory.',
    );
    expect(() => readSettings({ RETRIEVAL_STORE: 'memory', RETRIEVAL_AUTH: 'basic' })).toThrow(
      'RETRIEVAL_AUTH must be one of: firebase, none.',
    );
    expect(() => readSettings({ RETRIEVAL_STORE: 'memory', RETRIEVAL_CONFIG: '{' })).toThrow(
      'RETRIEVAL_CONFIG is not valid JSON.',
    );
    expect(() => readSettings({ RETRIEVAL_STORE: 'memory', SESSION_TTL_HOURS: '0' })).toThrow(
      'SESSION_TTL_HOURS must be a positive number.',
    );
  });
});
