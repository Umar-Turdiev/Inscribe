import { http } from '@google-cloud/functions-framework';
import { getTestServer } from '@google-cloud/functions-framework/testing';
import type { AddressInfo } from 'node:net';
import { AppOverrides, createApp } from '../app';
import { HashingEmbeddingProvider } from '../services/retrieval/embedding-provider';
import { readSettings } from '../settings';

export interface RunningFunction {
  url: string;
  close: () => Promise<void>;
}

let registered = 0;

// Serves the function through the Functions Framework's own server, body parsing included, on
// a free local port. Unless overridden: in-memory store, no auth, the offline hashing embedder.
export async function serveFunction(
  env: Record<string, string> = {},
  overrides: AppOverrides = {},
): Promise<RunningFunction> {
  const settings = readSettings({ RETRIEVAL_STORE: 'memory', RETRIEVAL_AUTH: 'none', ...env });
  const name = `retrieval-test-${(registered += 1)}`;
  http(name, createApp(settings, { embedder: new HashingEmbeddingProvider(), ...overrides }));
  const server = getTestServer(name);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
