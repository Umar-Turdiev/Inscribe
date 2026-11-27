import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { ContextScope, EvidencePack, RetrievalQuery } from './models/retrieval';
import {
  IngestInput,
  IngestResult,
  RetrievalPipeline,
  SourceSnapshot,
} from './services/retrieval/retrieval-pipeline';
import {
  ExtractionInput,
  UnsupportedSourceError,
  textInput,
} from './services/retrieval/text-extractor';
import {
  KnowledgeRepository,
  KnowledgeSourceStatus,
  SourceClaim,
  SourceOutcome,
  SourceRecord,
} from './repository';

// Who is calling: the tenant whose knowledge base it is and, when known, the browser session.
export interface Caller {
  tenant: string;
  sessionId?: string;
}

// An uploaded file and the options KnowledgeBaseService.ingestFile takes with it.
export interface FileIngest {
  id: string;
  name: string;
  type: string;
  scope: ContextScope;
  appId?: string;
  content: Uint8Array;
}

export interface KnowledgeServiceOptions {
  repository: KnowledgeRepository;
  // A fresh pipeline per request. Requests share nothing but the repository.
  createPipeline: () => RetrievalPipeline;
  // How long retrieve waits for indexing in progress before answering without it.
  indexingWaitMs?: number;
  // How often retrieve checks whether that indexing has finished.
  pollMs?: number;
  // Indexing that started longer ago than this is taken to have died with its instance.
  staleIndexingMs?: number;
  // Decoded snapshots kept per instance. A key's content never changes, so entries never go stale.
  snapshotCacheSize?: number;
  now?: () => number;
}

// Input the caller got wrong; the handler answers it with 400.
export class RequestError extends Error {}

// What indexing one source produced: its status, and on success the snapshot to store and the
// pipeline's report for the log.
interface Indexed {
  outcome: SourceOutcome;
  snapshot?: SourceSnapshot;
  result?: IngestResult;
}

// The cloud counterpart of the app's KnowledgeBaseService. Indexes live in the repository between
// requests: ingest stores a snapshot of the source it indexed, and retrieve rebuilds a pipeline
// from the snapshots the caller can see. Ordering between requests for one source moves from the
// service's in-memory queues to request tokens checked when a request commits.
export class KnowledgeService {
  private readonly repository: KnowledgeRepository;
  private readonly createPipeline: () => RetrievalPipeline;
  private readonly indexingWaitMs: number;
  private readonly pollMs: number;
  private readonly staleIndexingMs: number;
  private readonly snapshotCacheSize: number;
  private readonly now: () => number;
  private readonly snapshotCache = new Map<string, SourceSnapshot>();

  constructor(options: KnowledgeServiceOptions) {
    this.repository = options.repository;
    this.createPipeline = options.createPipeline;
    this.indexingWaitMs = options.indexingWaitMs ?? 30_000;
    this.pollMs = options.pollMs ?? 500;
    this.staleIndexingMs = options.staleIndexingMs ?? 10 * 60_000;
    this.snapshotCacheSize = options.snapshotCacheSize ?? 256;
    this.now = options.now ?? Date.now;
  }

  // Indexes an uploaded file under the id the caller gives it. Resolves to the source's status,
  // or null when a newer request or a removal took over while this one ran.
  ingestFile(caller: Caller, file: FileIngest): Promise<KnowledgeSourceStatus | null> {
    return this.ingest(caller, {
      id: file.id,
      name: file.name,
      origin: 'file',
      scope: file.scope,
      appId: file.appId,
      content: bytesInput(file.name, file.type, file.content),
    });
  }

  // Feeds a micro-app's data into the knowledge base. Re-ingesting replaces the previous
  // snapshot for that app.
  ingestAppState(
    caller: Caller,
    appId: string,
    title: string,
    state: Record<string, unknown>,
  ): Promise<KnowledgeSourceStatus | null> {
    return this.ingest(caller, {
      id: `app-state:${appId}`,
      name: title,
      origin: 'app-state',
      scope: 'app',
      appId,
      content: textInput(`${title}.json`, 'application/json', JSON.stringify(state)),
    });
  }

  // Removes a source the caller can see. Safe while it is still indexing: that request then
  // finds its claim gone and deletes what it stored.
  async removeSource(caller: Caller, sourceId: string): Promise<void> {
    const record = await this.repository.get(caller.tenant, sourceId);
    if (record && this.visible(record, caller))
      await this.repository.remove(caller.tenant, sourceId);
  }

  // Waits for indexing in progress, so a build started right after a drop still sees the file,
  // then answers from every source the caller can see.
  async retrieve(caller: Caller, query: RetrievalQuery): Promise<EvidencePack> {
    const { snapshots, missing } = await this.visibleSnapshots(caller);
    const pack = await this.pipelineFrom(snapshots).retrieve(query);
    if (missing > 0)
      pack.diagnostics.notes.push(`${missing} stored source(s) could not be loaded.`);

    return pack;
  }

  // The status of every source the caller can see, the most recently updated last.
  async sources(caller: Caller): Promise<KnowledgeSourceStatus[]> {
    return (await this.visibleRecords(caller))
      .sort((left, right) => left.updatedAt - right.updatedAt || left.id.localeCompare(right.id))
      .map((record) => this.status(record));
  }

  // Moving a source reuses its passages and vectors; it never calls the embedder.
  async moveSource(caller: Caller, id: string, scope: ContextScope, appId?: string): Promise<KnowledgeSourceStatus | null> {
    if (scope === 'app' && !appId)
      throw new RequestError('An app-scoped source needs an app id.');
    const record = await this.repository.get(caller.tenant, id);
    if (!record || !this.visible(record, caller))
      throw new RequestError('Source not found.');
    if (record.phase === 'indexing' || !record.snapshot)
      throw new RequestError('Wait until this file is ready before moving it.');
    const snapshot = await this.repository.load(record.snapshot);
    if (!snapshot)
      throw new RequestError('Source content is unavailable.');
    const claim = claimFor(caller, { ...snapshot.source, id, scope, appId: scope === 'app' ? appId : undefined });
    await this.repository.claim(caller.tenant, claim);
    const moved = { ...snapshot, source: { ...snapshot.source, scope, appId: claim.appId } };
    const committed = await this.repository.commit(caller.tenant, claim, { phase: record.phase, detail: record.detail }, moved);
    const current = committed ? await this.repository.get(caller.tenant, id) : undefined;
    return current ? this.status(current) : null;
  }

  // Claims the source for a new request, indexes it in a fresh pipeline, and commits the result
  // if no newer request or removal took over meanwhile.
  private async ingest(
    caller: Caller,
    input: IngestInput & { id: string },
  ): Promise<KnowledgeSourceStatus | null> {
    const claim = claimFor(caller, input);
    await this.repository.claim(caller.tenant, claim);
    const indexed = await this.index(input);
    const current = await this.commit(caller.tenant, claim, indexed);

    // A superseded request's result, success or failure, is not reported: its status belongs
    // to the newer one.
    if (!current)
      return null;
    report(input.name, indexed);

    return { id: input.id, name: input.name, ...indexed.outcome };
  }

  // Runs one source through a fresh pipeline. A failure becomes the outcome instead of a throw.
  private async index(input: IngestInput & { id: string }): Promise<Indexed> {
    try {
      const pipeline = this.createPipeline();
      const result = await pipeline.ingest(input);
      if (!result.coarsePassages)
        throw new UnsupportedSourceError('No readable text found. Scanned PDFs need OCR before they can be used.');
      return { outcome: outcomeOf(result), snapshot: pipeline.snapshot(input.id), result };
    } catch (error: unknown) {
      return { outcome: failureOf(error) };
    }
  }

  // Stores the outcome while the request is still the latest; returns whether it was. When
  // storing fails, the failure is recorded instead, so the source does not sit in 'indexing'
  // and hold up every retrieve until it goes stale.
  private async commit(tenant: string, claim: SourceClaim, indexed: Indexed): Promise<boolean> {
    try {
      return await this.repository.commit(tenant, claim, indexed.outcome, indexed.snapshot);
    } catch (error: unknown) {
      const detail = `Failed to store the index: ${errorMessage(error)}`;
      await this.repository
        .commit(tenant, claim, { phase: 'error', detail })
        .catch(() => undefined);
      throw error;
    }
  }

  // The caller's records once none of them is still indexing, or as they stand when the wait
  // runs out. This stands in for KnowledgeBaseService.retrieve awaiting its queues.
  private async settledRecords(caller: Caller): Promise<SourceRecord[]> {
    const deadline = this.now() + this.indexingWaitMs;
    for (;;) {
      const records = await this.visibleRecords(caller);
      const indexing = records.some((record) => this.status(record).phase === 'indexing');
      if (!indexing || this.now() >= deadline)
        return records;
      await delay(this.pollMs);
    }
  }

  private async visibleRecords(caller: Caller): Promise<SourceRecord[]> {
    return (await this.repository.list(caller.tenant)).filter((record) =>
      this.visible(record, caller),
    );
  }

  // A tenant sees all its sources except session-scoped ones from other sessions, as each
  // browser session had its own knowledge base.
  private visible(record: SourceRecord, caller: Caller): boolean {
    return (
      record.scope !== 'session' || (!!caller.sessionId && record.sessionId === caller.sessionId)
    );
  }

  // A record's status. Indexing that has gone stale is reported as the error it became.
  private status(record: SourceRecord): KnowledgeSourceStatus {
    const stale =
      record.phase === 'indexing' && this.now() - record.startedAt > this.staleIndexingMs;

    return {
      id: record.id,
      name: record.name,
      scope: record.scope,
      appId: record.appId,
      updatedAt: record.updatedAt,
      phase: stale ? 'error' : record.phase,
      detail: stale ? 'Indexing did not finish.' : record.detail,
    };
  }

  // The snapshots of every source the caller can see, once indexing in progress has settled.
  // A snapshot can be replaced and deleted between listing and loading; one fresh listing picks
  // up its replacement. missing counts stored sources that still could not be read.
  private async visibleSnapshots(
    caller: Caller,
  ): Promise<{ snapshots: SourceSnapshot[]; missing: number }> {
    let records = await this.settledRecords(caller);
    let snapshots = await this.loadSnapshots(records);
    if (snapshots.length < stored(records).length) {
      records = await this.visibleRecords(caller);
      snapshots = await this.loadSnapshots(records);
    }

    return { snapshots, missing: stored(records).length - snapshots.length };
  }

  // A fresh pipeline holding these snapshots. Every visible source is restored, not only those
  // the query may read: BM25's document statistics and the reranker's idf cover the whole
  // knowledge base in the app as well, and the query's scopes are applied inside the searches,
  // as they are there. Restoring in ingest order keeps 'full' mode in the order the app's store
  // would list sources.
  private pipelineFrom(snapshots: SourceSnapshot[]): RetrievalPipeline {
    const pipeline = this.createPipeline();
    for (const snapshot of [...snapshots].sort(byIngestOrder)) pipeline.restore(snapshot);

    return pipeline;
  }

  // The committed snapshots of these records that still exist.
  private async loadSnapshots(records: SourceRecord[]): Promise<SourceSnapshot[]> {
    const loaded = await Promise.all(
      stored(records).map((record) => this.loadSnapshot(record.snapshot!)),
    );

    return loaded.filter((snapshot): snapshot is SourceSnapshot => !!snapshot);
  }

  // A snapshot from this instance's cache or the repository. The oldest entry leaves first.
  private async loadSnapshot(key: string): Promise<SourceSnapshot | undefined> {
    const cached = this.snapshotCache.get(key);
    if (cached)
      return cached;
    const snapshot = await this.repository.load(key);
    if (snapshot)
      this.cacheSnapshot(key, snapshot);

    return snapshot;
  }

  // Keeps a snapshot for later requests on this instance, evicting the oldest past the limit.
  private cacheSnapshot(key: string, snapshot: SourceSnapshot): void {
    this.snapshotCache.set(key, snapshot);
    if (this.snapshotCache.size > this.snapshotCacheSize)
      this.snapshotCache.delete(this.snapshotCache.keys().next().value!);
  }
}

// A new claim on a source for one request. Session-scoped sources are tied to the caller's
// session, so a request for one needs a session id.
function claimFor(caller: Caller, input: Pick<IngestInput, 'name' | 'scope' | 'appId'> & { id: string }): SourceClaim {
  if (input.scope === 'app' && !input.appId)
    throw new RequestError('An app-scoped source needs an app id.');
  if (input.scope === 'session' && !caller.sessionId)
    throw new RequestError('A session-scoped source needs a session id.');

  return {
    id: input.id,
    name: input.name,
    scope: input.scope,
    appId: input.appId,
    sessionId: input.scope === 'session' ? caller.sessionId : undefined,
    request: randomUUID(),
  };
}

// The status an ingest earns: ready, or lexical-only with the reason embedding failed.
function outcomeOf(result: IngestResult): SourceOutcome {
  if (result.dense === 'failed')
    return { phase: 'lexical-only', detail: result.denseError ?? 'Embedding failed.' };

  return { phase: 'ready', detail: `${result.coarsePassages} passages` };
}

// The status a failed ingest earns: unsupported when no extractor claimed the source.
function failureOf(error: unknown): SourceOutcome {
  const detail = error instanceof Error ? error.message : 'Failed to index source.';

  return { phase: error instanceof UnsupportedSourceError ? 'unsupported' : 'error', detail };
}

// Logs an indexed source, or why a source could not be indexed.
function report(name: string, { outcome, result }: Indexed): void {
  if (result) {
    console.log(
      `[retrieval] Indexed ${name}: ${result.coarsePassages} passages via ${result.extractor}, dense ${result.dense}.`,
    );
  } else {
    console.warn(`[retrieval] ${name}: ${outcome.detail}`);
  }
}

// Oldest first, as the app's store lists sources; ties go to the id.
function byIngestOrder(left: SourceSnapshot, right: SourceSnapshot): number {
  return (
    left.source.addedAt - right.source.addedAt || left.source.id.localeCompare(right.source.id)
  );
}

// The records that have a committed snapshot.
function stored(records: SourceRecord[]): SourceRecord[] {
  return records.filter((record) => !!record.snapshot);
}

// An ExtractionInput over uploaded bytes, read the way a browser File reads: text as UTF-8.
function bytesInput(name: string, type: string, content: Uint8Array): ExtractionInput {
  return {
    name,
    type,
    text: () => Promise.resolve(new TextDecoder().decode(content)),
    // A copy with its own buffer: a Buffer's buffer can be a shared pool much larger than it.
    arrayBuffer: () => Promise.resolve(new Uint8Array(content).buffer),
  };
}

// A readable message from anything thrown.
function errorMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message;

  return typeof message === 'string' && message ? message : String(error);
}
