import { GeminiEmbeddingProvider } from './gemini-embedding';

interface SentRequest {
  url: string;
  headers: Record<string, string>;
  body: { requests: Array<{ model: string; content: { parts: Array<{ text: string }> } }> };
}

// A fetch that records each call and answers with one small vector per requested text, unless
// a canned response is given.
function fakeFetch(respond?: () => Response): { fetch: typeof fetch; sent: SentRequest[] } {
  const sent: SentRequest[] = [];
  const fetchStub = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as SentRequest['body'];
    sent.push({ url: String(url), headers: init?.headers as Record<string, string>, body });
    if (respond)
      return respond();

    return Response.json({
      embeddings: body.requests.map((_, index) => ({ values: [index + 1, 0.5] })),
    });
  }) as typeof fetch;

  return { fetch: fetchStub, sent };
}

describe('GeminiEmbeddingProvider', () => {
  it('sends the same request body as the app service, with the key in a header', async () => {
    const { fetch, sent } = fakeFetch();
    const provider = new GeminiEmbeddingProvider({ apiKey: ' key-123 ', fetch });

    await provider.embedDocuments([
      { text: 'Hotel Aurora', title: 'Lisbon trip › Hotel' },
      { text: 'No title' },
    ]);
    await provider.embedQuery('where do we stay');

    expect(provider.id).toBe('gemini-embedding-2-768');
    expect(sent[0].url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents',
    );
    expect(sent[0].url).not.toContain('key-123');
    expect(sent[0].headers['x-goog-api-key']).toBe('key-123');
    // The exact body GeminiEmbeddingService builds for the same inputs.
    expect(sent[0].body).toEqual({
      requests: [
        {
          model: 'models/gemini-embedding-2',
          content: { parts: [{ text: 'title: Lisbon trip › Hotel | text: Hotel Aurora' }] },
          outputDimensionality: 768,
        },
        {
          model: 'models/gemini-embedding-2',
          content: { parts: [{ text: 'title: none | text: No title' }] },
          outputDimensionality: 768,
        },
      ],
    });
    expect(sent[1].body.requests[0].content.parts[0].text).toBe(
      'task: search result | query: where do we stay',
    );
  });

  it('splits documents into batches of 64 and keeps the vectors in input order', async () => {
    const { fetch, sent } = fakeFetch();
    const provider = new GeminiEmbeddingProvider({ apiKey: 'key', fetch });
    const inputs = Array.from({ length: 130 }, (_, index) => ({ text: `passage ${index}` }));

    const vectors = await provider.embedDocuments(inputs);

    expect(sent.map((request) => request.body.requests.length)).toEqual([64, 64, 2]);
    expect(vectors).toHaveLength(130);
    expect(Array.from(vectors[64])).toEqual([1, 0.5]);
    expect(Array.from(vectors[129])).toEqual([2, 0.5]);
  });

  it('uses a configured base URL', async () => {
    const { fetch, sent } = fakeFetch();
    const provider = new GeminiEmbeddingProvider({
      apiKey: 'key',
      apiBaseUrl: 'http://localhost:9000/v1',
      fetch,
    });

    await provider.embedQuery('q');

    expect(sent[0].url).toBe(
      'http://localhost:9000/v1/models/gemini-embedding-2:batchEmbedContents',
    );
  });

  it('fails without an API key, before sending anything', async () => {
    const { fetch, sent } = fakeFetch();
    const provider = new GeminiEmbeddingProvider({ apiKey: '  ', fetch });

    await expect(provider.embedQuery('q')).rejects.toThrow('Gemini API key is missing');
    expect(sent).toHaveLength(0);
  });

  it('reports the API error message on a failed response', async () => {
    const { fetch } = fakeFetch(() =>
      Response.json({ error: { message: 'API key not valid.' } }, { status: 400 }),
    );
    const provider = new GeminiEmbeddingProvider({ apiKey: 'key', fetch });

    await expect(provider.embedQuery('q')).rejects.toThrow(
      'Gemini embedding request failed (400): API key not valid.',
    );
  });

  it('rejects a response with the wrong number of embeddings or an empty one', async () => {
    const short = new GeminiEmbeddingProvider({
      apiKey: 'key',
      fetch: fakeFetch(() => Response.json({ embeddings: [] })).fetch,
    });
    const empty = new GeminiEmbeddingProvider({
      apiKey: 'key',
      fetch: fakeFetch(() => Response.json({ embeddings: [{ values: [] }] })).fetch,
    });

    await expect(short.embedQuery('q')).rejects.toThrow('unexpected number of embeddings');
    await expect(empty.embedQuery('q')).rejects.toThrow('empty embedding');
  });
});
