import { EmbeddingInput, EmbeddingProvider } from './services/retrieval/embedding-provider';

// These match the app's GeminiEmbeddingService (src/app/services/retrieval/gemini-embedding.ts).
// Change them together: vectors from different models or prefixes cannot be compared.
const MODEL = 'gemini-embedding-2';
const DIMENSIONS = 768;
// Texts per batchEmbedContents call, so a large source goes out as several smaller requests.
const BATCH_SIZE = 64;

export const DEFAULT_GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

interface BatchEmbedResponse {
  embeddings?: Array<{ values?: number[] }>;
  error?: { message?: string };
}

export interface GeminiEmbeddingOptions {
  apiKey?: string;
  apiBaseUrl?: string;
  fetch?: typeof fetch;
}

// Embeds passages and queries with Google's Gemini embedding model over its REST API: the
// server-side twin of the app's GeminiEmbeddingService, sending the same requests with fetch.
export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly id = `${MODEL}-${DIMENSIONS}`;
  private readonly apiKey: string | undefined;
  private readonly apiBaseUrl: string;
  private readonly fetch: typeof fetch;

  constructor(options: GeminiEmbeddingOptions = {}) {
    this.apiKey = options.apiKey?.trim();
    this.apiBaseUrl = options.apiBaseUrl ?? DEFAULT_GEMINI_API_BASE_URL;
    this.fetch = options.fetch ?? fetch;
  }

  // Embeds documents BATCH_SIZE at a time, each marked as a titled search document.
  async embedDocuments(inputs: EmbeddingInput[]): Promise<Float32Array[]> {
    const vectors: Float32Array[] = [];
    for (let start = 0; start < inputs.length; start += BATCH_SIZE) {
      const batch = inputs.slice(start, start + BATCH_SIZE);
      vectors.push(...(await this.embed(batch.map(documentText))));
    }

    return vectors;
  }

  // Embeds one query, marked as a search query.
  async embedQuery(text: string): Promise<Float32Array> {
    const [vector] = await this.embed([queryText(text)]);

    return vector;
  }

  // Sends one batchEmbedContents call and returns one vector per text, in order.
  // gemini-embedding-2 has no taskType field: the retrieval role is declared by the text
  // prefixes above, and queries and documents must keep using the matching pair.
  private async embed(texts: string[]): Promise<Float32Array[]> {
    if (!this.apiKey)
      throw new Error('Gemini API key is missing: set GEMINI_API_KEY.');

    // The key goes in a header rather than the URL, so it stays out of request logs.
    const response = await this.fetch(`${this.apiBaseUrl}/models/${MODEL}:batchEmbedContents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify(batchRequest(texts)),
    });
    const body = (await response.json().catch(() => ({}))) as BatchEmbedResponse;
    if (!response.ok) {
      const reason = body.error?.message ?? response.statusText;
      throw new Error(`Gemini embedding request failed (${response.status}): ${reason}`);
    }

    const embeddings = body.embeddings ?? [];
    if (embeddings.length !== texts.length)
      throw new Error('Gemini returned an unexpected number of embeddings.');
    // An empty vector would be stored and then skipped by every search without a trace.
    if (embeddings.some((embedding) => !embedding.values?.length))
      throw new Error('Gemini returned an empty embedding.');

    return embeddings.map((embedding) => Float32Array.from(embedding.values ?? []));
  }
}

// A document as gemini-embedding-2 expects it for retrieval: titled by its heading path or file
// name.
function documentText(input: EmbeddingInput): string {
  return `title: ${input.title?.trim() || 'none'} | text: ${input.text}`;
}

// A query in the format that pairs with documentText.
function queryText(text: string): string {
  return `task: search result | query: ${text}`;
}

// One request per text: parts inside a single request are pooled into one vector.
function batchRequest(texts: string[]) {
  return {
    requests: texts.map((text) => ({
      model: `models/${MODEL}`,
      content: { parts: [{ text }] },
      outputDimensionality: DIMENSIONS,
    })),
  };
}
