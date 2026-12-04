import { getFunction } from '@google-cloud/functions-framework/testing';

describe('entry point', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('registers the retrieval function from the environment', async () => {
    vi.stubEnv('RETRIEVAL_STORE', 'memory');
    vi.stubEnv('RETRIEVAL_AUTH', 'none');

    await import('./index.js');

    expect(getFunction('retrieval')).toBeTypeOf('function');
  });
});
