import {
  EmbeddingProvider,
  HashingEmbeddingProvider,
} from './services/retrieval/embedding-provider';
import { RetrievalPipeline } from './services/retrieval/retrieval-pipeline';
import { decodeSnapshot, encodeSnapshot } from './snapshot-codec';
import { LIBRARY_QUERIES, TRIP, fileSource, librarySources } from './testing/fixtures';

describe('snapshot codec', () => {
  it('round-trips a snapshot exactly, vectors included', async () => {
    const kb = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
    await kb.ingest(fileSource('trip', 'trip.md', TRIP));
    const snapshot = kb.snapshot('trip')!;

    const decoded = decodeSnapshot(encodeSnapshot(snapshot));

    expect(decoded.source).toEqual(snapshot.source);
    expect(decoded.passages).toEqual(snapshot.passages);
    expect(Object.keys(decoded.vectors)).toEqual(Object.keys(snapshot.vectors));
    for (const [passageId, vector] of Object.entries(snapshot.vectors)) {
      expect(decoded.vectors[passageId]).toBeInstanceOf(Float32Array);
      expect(Array.from(decoded.vectors[passageId])).toEqual(Array.from(vector));
    }
  });

  it('refuses a snapshot in another format', () => {
    const data = Buffer.from(JSON.stringify({ format: 99, passages: [], vectors: {} }));

    expect(() => decodeSnapshot(data)).toThrow('Unsupported snapshot format: 99.');
  });

  // The guarantee the cloud version rests on: a pipeline rebuilt from stored snapshots answers
  // exactly like the pipeline that ingested the sources.
  describe.each<[string, () => EmbeddingProvider | undefined]>([
    ['with embeddings', () => new HashingEmbeddingProvider()],
    ['lexical only', () => undefined],
  ])('restored pipeline, %s', (_, embedder) => {
    it('returns the same evidence pack for every query', async () => {
      const original = new RetrievalPipeline({ embedder: embedder() });
      for (const input of librarySources()) await original.ingest(input);
      const restored = new RetrievalPipeline({ embedder: embedder() });
      for (const source of original.sources()) {
        restored.restore(decodeSnapshot(encodeSnapshot(original.snapshot(source.id)!)));
      }

      for (const query of LIBRARY_QUERIES) {
        expect(await restored.retrieve(query)).toEqual(await original.retrieve(query));
      }
      // The queries reach every mode, so the comparison covers each code path.
      const modes = new Set(
        await Promise.all(
          LIBRARY_QUERIES.map(async (query) => (await original.retrieve(query)).mode),
        ),
      );
      expect([...modes].sort()).toEqual(['empty', 'full', 'retrieved']);
    });
  });
});
