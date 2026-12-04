import {
  Candidate,
  ContextScope,
  EvidencePack,
  Passage,
  RankedCandidate,
  RetrievalDiagnostics,
  RetrievalQuery,
  RetrieverHit,
  SourceDocument,
  SourceOrigin,
} from '../../models/retrieval';
import { Bm25Index } from './bm25-index';
import { evidenceCost, evidenceTokens, selectCandidates, toEvidence } from './context-assembler';
import { EmbeddingProvider } from './embedding-provider';
import { InMemoryKnowledgeStore, KnowledgeStore } from './knowledge-store';
import { pruneByScoreRatio, reciprocalRankFusion, toLocationRanking } from './rank-fusion';
import { CoverageReranker, PassthroughReranker, Reranker } from './reranker';
import {
  RetrievalConfig,
  RetrievalConfigOverrides,
  resolveRetrievalConfig,
} from './retrieval-config';
import { indexText, segmentDocument } from './segmenter';
import {
  ExtractionInput,
  ExtractorRegistry,
  TextExtractor,
  UnsupportedSourceError,
  createDefaultExtractors,
} from './text-extractor';
import { Tokenizer, createTokenizer } from './tokenizer';
import { VectorIndex } from './vector-index';

// Anything left out gets a default: the built-in extractors, no embedder (lexical retrieval
// only), the reranker the configuration asks for, and an in-memory store.
export interface PipelineOptions {
  config?: RetrievalConfigOverrides;
  extractors?: TextExtractor[];
  embedder?: EmbeddingProvider;
  reranker?: Reranker;
  store?: KnowledgeStore;
}

export interface IngestInput {
  id?: string;
  name: string;
  origin: SourceOrigin;
  scope: ContextScope;
  appId?: string;
  content: ExtractionInput;
}

export type DenseStatus = 'indexed' | 'disabled' | 'failed';

export interface IngestResult {
  source: SourceDocument;
  extractor: string;
  coarsePassages: number;
  finePassages: number;
  dense: DenseStatus;
  denseError?: string;
}

// One indexed source in a form that can be saved outside the pipeline and restored later without
// extracting or embedding it again. vectors holds each embedded passage's vector by passage id.
export interface SourceSnapshot {
  source: SourceDocument;
  passages: Passage[];
  vectors: Record<string, Float32Array>;
}

// Ingests sources into a store and two indexes, and answers queries with a cited evidence pack
// that fits a token budget. Plain TypeScript; KnowledgeBaseService wraps it for Angular.
export class RetrievalPipeline {
  readonly config: RetrievalConfig;
  private readonly extractors: ExtractorRegistry;
  private readonly embedder: EmbeddingProvider | null;
  private readonly store: KnowledgeStore;
  private readonly tokenizer: Tokenizer;
  private readonly lexical: Bm25Index;
  private readonly dense = new VectorIndex();
  private readonly reranker: Reranker;

  // Builds the collaborators the options leave out. One tokenizer serves BM25, the reranker and
  // selection, so all three agree on what a term is.
  constructor(options: PipelineOptions = {}) {
    this.config = resolveRetrievalConfig(options.config);
    this.extractors = new ExtractorRegistry(options.extractors ?? createDefaultExtractors());
    this.embedder = options.embedder ?? null;
    this.store = options.store ?? new InMemoryKnowledgeStore();
    this.tokenizer = createTokenizer({
      stopwords: this.config.lexical.stopwords,
      stem: this.config.lexical.stem,
    });
    this.lexical = new Bm25Index({
      k1: this.config.lexical.k1,
      b: this.config.lexical.b,
      tokenizer: this.tokenizer,
    });
    this.reranker =
      options.reranker ??
      (this.config.rerank.enabled
        ? new CoverageReranker({
            tokenizer: this.tokenizer,
            idf: (term) => this.lexical.idf(term),
            coverageWeight: this.config.rerank.coverageWeight,
          })
        : new PassthroughReranker());
  }

  // Every stored source, whatever its scope.
  sources(): SourceDocument[] {
    return this.store.sources();
  }

  // Extracts, segments and indexes one source, replacing any source stored under the same id.
  // Throws UnsupportedSourceError when no extractor claims it. A failed embedding does not fail
  // the ingest: the source stays searchable by BM25 and the result reports dense 'failed'.
  async ingest(input: IngestInput): Promise<IngestResult> {
    const extractor = this.extractors.find(input.content);
    if (!extractor)
      throw new UnsupportedSourceError(`No text extractor for "${input.name}".`);

    const extracted = await extractor.extract(input.content);
    const id = input.id ?? generatedSourceId();
    const { passages, tokenEstimate } = segmentDocument(id, extracted, this.config.segmentation);
    const source: SourceDocument = {
      id,
      name: input.name,
      origin: input.origin,
      mediaType: input.content.type,
      scope: input.scope,
      appId: input.appId,
      addedAt: Date.now(),
      tokenEstimate,
      metadata: extracted.metadata,
    };

    this.storeAndIndex(source, passages);

    const dense = await this.embedSource(source);

    return {
      source,
      extractor: extractor.id,
      coarsePassages: this.store.passages(id, 'coarse').length,
      finePassages: this.store.passages(id, 'fine').length,
      ...dense,
    };
  }

  // Removes a source from the store and from both indexes.
  removeSource(sourceId: string): void {
    for (const passage of this.store.remove(sourceId)) {
      this.lexical.remove(passage.id);
      this.dense.remove(passage.id);
    }
  }

  // A stored source with its passages and vectors, for saving outside the pipeline; undefined
  // when no source has that id.
  snapshot(sourceId: string): SourceSnapshot | undefined {
    const source = this.store.source(sourceId);
    if (!source)
      return undefined;
    // The store hands out passages one granularity at a time, each in reading order, and nothing
    // reads them across granularities, so coarse then fine restores an equivalent store.
    const passages = [
      ...this.store.passages(sourceId, 'coarse'),
      ...this.store.passages(sourceId, 'fine'),
    ];
    const vectors: Record<string, Float32Array> = {};
    for (const passage of passages) {
      const vector = this.dense.get(passage.id);
      if (vector)
        vectors[passage.id] = vector;
    }

    return { source, passages, vectors };
  }

  // Puts a snapshotted source back into the store and both indexes, replacing any source stored
  // under its id. Nothing is extracted or embedded.
  restore(snapshot: SourceSnapshot): void {
    const { source, passages, vectors } = snapshot;
    this.storeAndIndex(source, passages);
    for (const passage of passages) {
      const vector = vectors[passage.id];
      if (vector)
        this.dense.add(passage.id, vector);
    }
  }

  // Stores a source and adds its passages to the lexical index. Ingest and restore share it, so
  // a restored source is indexed exactly like a freshly ingested one.
  private storeAndIndex(source: SourceDocument, passages: Passage[]): void {
    // Clear the old version first, so its passages never mix with the new ones in an index.
    this.removeSource(source.id);
    this.store.put(source, passages);
    if (this.config.lexical.enabled) {
      for (const passage of this.store.passages(source.id, this.config.lexical.granularity)) {
        this.lexical.add(passage.id, indexText(passage));
      }
    }
  }

  // Answers a query from the sources it may read: all of their content when it fits the budget,
  // otherwise the passages that win hybrid search, fusion, reranking and selection.
  async retrieve(query: RetrievalQuery): Promise<EvidencePack> {
    const diagnostics: RetrievalDiagnostics = {
      lexicalHits: 0,
      denseHits: 0,
      fused: 0,
      selected: 0,
      notes: [],
    };
    const text = query.text.trim();
    const sources = this.permitted(query);
    const sourceName = nameLookup(sources);
    const budgetTokens = query.budgetTokens ?? this.config.assembly.budgetTokens;
    const everything = sources.flatMap((source) => this.store.passages(source.id, 'coarse'));

    if (!everything.length)
      return this.pack(text, 'empty', [], sourceName, diagnostics);

    // Ranking exists to cut context down. When all permitted content already fits the budget,
    // dropping any of it only risks losing rows the app needs, so pass it through in reading order.
    // Nothing is scored in this mode: every item has relevance 1 and its rank is its position.
    // This runs before the blank-query check so that small sources reach a query-less build.
    if (this.config.assembly.includeAllWhenFits && fitsBudget(everything, budgetTokens)) {
      const all = everything.map((location) => ({ location, fusedScore: 0, relevance: 1 }));
      return this.pack(text, 'full', all, sourceName, diagnostics);
    }
    if (!text)
      return this.pack(text, 'empty', [], sourceName, diagnostics);

    const candidates = await this.hybridCandidates(text, sources, diagnostics);
    const ranked = await this.reranker.rerank(text, candidates);
    const selected = selectCandidates(ranked, {
      config: this.config.assembly,
      budgetTokens,
      tokenizer: this.tokenizer,
    });

    return this.pack(
      text,
      selected.length ? 'retrieved' : 'empty',
      selected,
      sourceName,
      diagnostics,
    );
  }

  // Runs both retrievers over the permitted sources and fuses their hits into candidates. Both
  // lists are mapped onto coarse locations first, so a fine BM25 hit and a coarse vector hit on
  // the same paragraph count as agreement.
  private async hybridCandidates(
    text: string,
    sources: SourceDocument[],
    diagnostics: RetrievalDiagnostics,
  ): Promise<Candidate[]> {
    const accept = this.readableBy(sources);
    const lexicalHits = this.lexicalSearch(text, accept);
    const denseHits = await this.denseSearch(text, accept, diagnostics);
    diagnostics.lexicalHits = lexicalHits.length;
    diagnostics.denseHits = denseHits.length;

    // Hits name passages by id; this resolves them, coarse or fine.
    const passageOf = (passageId: string): Passage | undefined => this.store.passage(passageId);
    const fused = reciprocalRankFusion(
      toLocationRanking(lexicalHits, passageOf),
      toLocationRanking(denseHits, passageOf),
      this.config.fusion,
    );
    const candidates: Candidate[] = [];
    for (const hit of fused) {
      const location = passageOf(hit.locationId);
      if (location)
        candidates.push({ location, ...hit });
    }
    diagnostics.fused = candidates.length;

    return candidates;
  }

  // Both indexes call this inside their scans, so passages of sources the query may not read
  // are never scored, fused or returned.
  private readableBy(sources: SourceDocument[]): (passageId: string) => boolean {
    const permittedIds = new Set(sources.map((source) => source.id));

    return (passageId) => {
      const passage = this.store.passage(passageId);

      return !!passage && permittedIds.has(passage.span.sourceId);
    };
  }

  // BM25 hits, with those far below the best one dropped before fusion.
  private lexicalSearch(text: string, accept: (passageId: string) => boolean): RetrieverHit[] {
    if (!this.config.lexical.enabled)
      return [];
    const hits = this.lexical.search(text, this.config.lexical.topK, accept);

    return pruneByScoreRatio(hits, this.config.lexical.minScoreRatio);
  }

  // A source is readable when the query lists its scope, an app-scoped source belongs to the
  // query's app, and the query's source list, if it has one, names it.
  private permitted(query: RetrievalQuery): SourceDocument[] {
    return this.store.sources().filter((source) => {
      if (!query.scopes.includes(source.scope))
        return false;
      if (source.scope === 'app' && source.appId !== query.appId)
        return false;

      return !query.sourceIds || query.sourceIds.includes(source.id);
    });
  }

  // Embeds a source's passages at the dense granularity. 'disabled' means there was nothing to
  // do: dense retrieval is off, there is no embedder, or the source has no passages.
  private async embedSource(
    source: SourceDocument,
  ): Promise<{ dense: DenseStatus; denseError?: string }> {
    const passages = this.store.passages(source.id, this.config.dense.granularity);
    if (!this.config.dense.enabled || !this.embedder || !passages.length)
      return { dense: 'disabled' };

    try {
      const vectors = await this.embedder.embedDocuments(
        passages.map((passage) => ({
          text: passage.text,
          title: passage.span.section ?? source.name,
        })),
      );
      // The source may have been removed or replaced while the request was in flight. Comparing
      // the object, not the id, tells a replacement apart from the source this call embedded.
      if (this.store.source(source.id) === source)
        passages.forEach((passage, index) => this.dense.add(passage.id, vectors[index]));
      return { dense: 'indexed' };
    } catch (error: unknown) {
      // Lexical retrieval still covers this source; losing the dense half is a degradation.
      return { dense: 'failed', denseError: errorMessage(error) };
    }
  }

  // Searches the vector index. When that cannot run or fails, it returns no hits and leaves a
  // note in the diagnostics, so retrieval carries on with BM25 alone.
  private async denseSearch(
    text: string,
    accept: (passageId: string) => boolean,
    diagnostics: RetrievalDiagnostics,
  ): Promise<ReturnType<VectorIndex['search']>> {
    if (!this.config.dense.enabled || !this.embedder || this.dense.size === 0) {
      diagnostics.notes.push('Dense retrieval inactive: lexical ranking only.');
      return [];
    }
    try {
      const vector = await this.embedder.embedQuery(text);
      return this.dense.search(vector, this.config.dense.topK, accept);
    } catch (error: unknown) {
      diagnostics.notes.push(`Dense retrieval failed: ${errorMessage(error)}`);
      return [];
    }
  }

  // Orders the candidates for presentation, turns them into cited evidence and counts it.
  private pack(
    query: string,
    mode: EvidencePack['mode'],
    candidates: RankedCandidate[],
    sourceName: (sourceId: string) => string,
    diagnostics: RetrievalDiagnostics,
  ): EvidencePack {
    // Full-mode candidates arrive in reading order and their ranks follow it, so 'descending'
    // keeps reading order; reordering for relevance would be meaningless there.
    const order = mode === 'full' ? 'descending' : this.config.assembly.order;
    const items = toEvidence(candidates, order, sourceName);
    diagnostics.selected = items.length;

    return { query, mode, items, tokenEstimate: evidenceTokens(items), diagnostics };
  }
}

// A unique enough id for a source ingested without one.
function generatedSourceId(): string {
  return `source-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// The name a citation shows for a source id, falling back to the id.
function nameLookup(sources: SourceDocument[]): (sourceId: string) => string {
  const names = new Map(sources.map((source) => [source.id, source.name]));

  return (sourceId) => names.get(sourceId) ?? sourceId;
}

// Whether passing these passages through whole, citation lines included, fits the budget.
function fitsBudget(passages: Passage[], budgetTokens: number): boolean {
  return passages.reduce((sum, passage) => sum + evidenceCost(passage), 0) <= budgetTokens;
}

// A readable message from anything thrown. Angular's HttpErrorResponse carries a message
// without being an Error.
function errorMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message;

  return typeof message === 'string' && message ? message : String(error);
}
