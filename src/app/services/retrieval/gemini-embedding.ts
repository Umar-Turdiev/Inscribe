import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { EmbeddingInput, EmbeddingProvider } from './embedding-provider';

const MODEL = 'gemini-embedding-2';
const DIMENSIONS = 768;
// Texts per batchEmbedContents call, so a large source goes out as several smaller requests.
const BATCH_SIZE = 64;

interface BatchEmbedResponse {
  embeddings?: Array<{ values?: number[] }>;
}

// Embeds passages and queries with Google's Gemini embedding model over its REST API.
@Injectable({
  providedIn: 'root',
})
export class GeminiEmbeddingService implements EmbeddingProvider {
  private readonly http = inject(HttpClient);
  readonly id = `${MODEL}-${DIMENSIONS}`;

  // Embeds documents BATCH_SIZE at a time, each marked as a titled search document.
  async embedDocuments(inputs: EmbeddingInput[]): Promise<Float32Array[]> {
    const vectors: Float32Array[] = [];
    for (let start = 0; start < inputs.length; start += BATCH_SIZE) {
      const batch = inputs.slice(start, start + BATCH_SIZE);
      vectors.push(
        ...(await this.embed(
          batch.map((input) => `title: ${input.title?.trim() || 'none'} | text: ${input.text}`),
        )),
      );
    }
    return vectors;
  }

  // Embeds one query, marked as a search query.
  async embedQuery(text: string): Promise<Float32Array> {
    const [vector] = await this.embed([`task: search result | query: ${text}`]);
    return vector;
  }

  // Sends one batchEmbedContents call and returns one vector per text, in order.
  // gemini-embedding-2 has no taskType field: the retrieval role is declared by the text
  // prefixes above, and queries and documents must keep using the matching pair.
  private async embed(texts: string[]): Promise<Float32Array[]> {
    const apiKey = environment.gemini.apiKey?.trim();
    if (!apiKey) {
      throw new Error('Gemini API key is missing in environment.gemini.apiKey.');
    }

    const endpoint = `${environment.gemini.apiBaseUrl}/models/${MODEL}:batchEmbedContents?key=${encodeURIComponent(apiKey)}`;
    const response = await firstValueFrom(
      this.http.post<BatchEmbedResponse>(endpoint, {
        // One request per text: parts inside a single request are pooled into one vector.
        // The API reference marks a per-request outputDimensionality as deprecated in favour
        // of embedContentConfig, but Google's embedding guide still sends it this way.
        requests: texts.map((text) => ({
          model: `models/${MODEL}`,
          content: { parts: [{ text }] },
          outputDimensionality: DIMENSIONS,
        })),
      }),
    );

    const embeddings = response.embeddings ?? [];
    if (embeddings.length !== texts.length) {
      throw new Error('Gemini returned an unexpected number of embeddings.');
    }
    // An empty vector would be stored and then skipped by every search without a trace.
    if (embeddings.some((embedding) => !embedding.values?.length)) {
      throw new Error('Gemini returned an empty embedding.');
    }
    return embeddings.map((embedding) => Float32Array.from(embedding.values ?? []));
  }
}
