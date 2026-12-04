import { TRIP, fileSource, SCHEDULE } from '../../testing/fixtures';
import { HashingEmbeddingProvider } from './embedding-provider';
import { RetrievalPipeline } from './retrieval-pipeline';

// The two additions this copy makes to the app's pipeline: snapshot and restore.
describe('RetrievalPipeline snapshot and restore', () => {
  it('returns no snapshot for an unknown source', () => {
    expect(new RetrievalPipeline().snapshot('missing')).toBeUndefined();
  });

  it('snapshots every passage and a vector for each passage at the dense granularity', async () => {
    const kb = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
    const result = await kb.ingest(fileSource('trip', 'trip.md', TRIP));
    const snapshot = kb.snapshot('trip')!;

    expect(snapshot.source).toBe(result.source);
    expect(snapshot.passages.filter((passage) => passage.granularity === 'coarse')).toHaveLength(
      result.coarsePassages,
    );
    expect(snapshot.passages.filter((passage) => passage.granularity === 'fine')).toHaveLength(
      result.finePassages,
    );
    const coarseIds = snapshot.passages
      .filter((passage) => passage.granularity === 'coarse')
      .map((passage) => passage.id);
    expect(Object.keys(snapshot.vectors).sort()).toEqual([...coarseIds].sort());
  });

  it('has no vectors when the source was never embedded', async () => {
    const kb = new RetrievalPipeline();
    await kb.ingest(fileSource('trip', 'trip.md', TRIP));

    expect(kb.snapshot('trip')!.vectors).toEqual({});
  });

  it('restores a source so it is retrievable without extracting or embedding again', async () => {
    const original = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
    await original.ingest(fileSource('trip', 'trip.md', TRIP));
    // This embedder would fail the query if restore had dropped the vectors and fallen back.
    const embedder = new HashingEmbeddingProvider();
    const embedDocuments = vi.spyOn(embedder, 'embedDocuments');
    const restored = new RetrievalPipeline({ embedder });

    restored.restore(original.snapshot('trip')!);
    const pack = await restored.retrieve({
      text: 'hotel confirmation QX7-4410',
      scopes: ['session'],
      budgetTokens: 200,
    });

    expect(embedDocuments).not.toHaveBeenCalled();
    expect(restored.sources().map((source) => source.id)).toEqual(['trip']);
    expect(pack.mode).toBe('retrieved');
    expect(pack.items[0].text).toContain('QX7-4410');
    expect(pack.items[0].retrievers).toEqual(['lexical', 'dense']);
  });

  it('replaces whatever was stored under the same id', async () => {
    const source = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
    await source.ingest(fileSource('doc', 'schedule.txt', SCHEDULE));
    const kb = new RetrievalPipeline({ embedder: new HashingEmbeddingProvider() });
    await kb.ingest(fileSource('doc', 'trip.md', TRIP));

    kb.restore(source.snapshot('doc')!);
    const pack = await kb.retrieve({
      text: 'Lisbon hotel',
      scopes: ['session'],
      budgetTokens: 100,
    });

    expect(kb.sources().map((stored) => stored.name)).toEqual(['schedule.txt']);
    expect(pack.items.every((item) => !item.text.includes('Lisbon'))).toBe(true);
  });
});
