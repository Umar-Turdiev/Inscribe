import { RetrievalClient } from './retrieval-client';

describe('retrieval cancellation', () => {
  it('aborts while waiting for an upload without starting a retrieval request', async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    const client = new RetrievalClient({ baseUrl: 'http://localhost:8080', fetch });
    const upload = client.ingestFile({ name: 'a.txt', type: 'text/plain', arrayBuffer: async () => new ArrayBuffer(1) }, { id: 'a', scope: 'session' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    const controller = new AbortController();
    const pending = client.retrieve({ text: 'hello', scopes: ['session'] }, controller.signal);
    const stopped = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await stopped;
    expect(fetch).toHaveBeenCalledOnce();
    finish(Response.json({ status: { id: 'a', name: 'a.txt', phase: 'ready', detail: '' } }));
    await upload;
  });

  it('passes cancellation to the HTTP fetch and sends local identity only when explicitly configured', async () => {
    const fetch = vi.fn(async () => Response.json({ items: [] }));
    const client = new RetrievalClient({ baseUrl: 'http://localhost:8080', localTenantId: 'dev', fetch });
    const controller = new AbortController();
    await client.retrieve({ text: 'hello', scopes: ['session'] }, controller.signal);
    expect(fetch).toHaveBeenCalledWith('http://localhost:8080/retrieve', expect.objectContaining({ signal: controller.signal,
      headers: expect.objectContaining({ 'X-Tenant-Id': 'dev' }) }));
  });
});
