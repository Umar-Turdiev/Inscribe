import { Granularity, Passage, SourceDocument } from '../../models/retrieval';

// Synchronous on purpose: the indexes live in memory, so a durable backend hydrates this
// working set at startup and writes behind it instead of being awaited per lookup.
export interface KnowledgeStore {
  put(source: SourceDocument, passages: Passage[]): void;
  remove(sourceId: string): Passage[];
  source(sourceId: string): SourceDocument | undefined;
  sources(): SourceDocument[];
  passage(passageId: string): Passage | undefined;
  passages(sourceId: string, granularity: Granularity): Passage[];
}

// Keeps sources and passages in maps, so the knowledge base is empty after a page reload.
export class InMemoryKnowledgeStore implements KnowledgeStore {
  private readonly sourcesById = new Map<string, SourceDocument>();
  private readonly passagesById = new Map<string, Passage>();
  // Each source's passages in reading order, coarse and fine interleaved.
  private readonly passagesBySource = new Map<string, Passage[]>();

  // Stores a source with its passages, replacing whatever was stored under its id.
  put(source: SourceDocument, passages: Passage[]): void {
    this.remove(source.id);
    this.sourcesById.set(source.id, source);
    this.passagesBySource.set(source.id, passages);
    for (const passage of passages) {
      this.passagesById.set(passage.id, passage);
    }
  }

  // Removes a source and returns its passages, so the caller can drop them from the indexes.
  remove(sourceId: string): Passage[] {
    const passages = this.passagesBySource.get(sourceId) ?? [];
    for (const passage of passages) {
      this.passagesById.delete(passage.id);
    }
    this.passagesBySource.delete(sourceId);
    this.sourcesById.delete(sourceId);
    return passages;
  }

  // The source stored under an id, if any.
  source(sourceId: string): SourceDocument | undefined {
    return this.sourcesById.get(sourceId);
  }

  // Every stored source.
  sources(): SourceDocument[] {
    return [...this.sourcesById.values()];
  }

  // The passage stored under an id, coarse or fine, if any.
  passage(passageId: string): Passage | undefined {
    return this.passagesById.get(passageId);
  }

  // One source's passages of one granularity, in reading order.
  passages(sourceId: string, granularity: Granularity): Passage[] {
    return (this.passagesBySource.get(sourceId) ?? []).filter(
      (passage) => passage.granularity === granularity,
    );
  }
}
