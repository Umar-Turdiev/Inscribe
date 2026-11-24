import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import { ContextScope, EvidencePack, RetrievalQuery } from '../../models/retrieval';
import { GeminiEmbeddingService } from './gemini-embedding';
import { PdfExtractor, PdfJsLoader } from './pdf-extractor';
import { RetrievalConfigOverrides } from './retrieval-config';
import { IngestInput, RetrievalPipeline } from './retrieval-pipeline';
import { UnsupportedSourceError, createDefaultExtractors, textInput } from './text-extractor';

// PDF support is opt-in: provide a loader for pdf.js and PDFs become extractable.
export const PDF_JS_LOADER = new InjectionToken<PdfJsLoader>('PDF_JS_LOADER');

// Optional overrides of the pipeline defaults, so the app can tune retrieval without editing
// this module. Settings left out keep their defaults.
export const RETRIEVAL_CONFIG = new InjectionToken<RetrievalConfigOverrides>('RETRIEVAL_CONFIG');

// lexical-only: indexed, but embedding failed, so only keyword search can find the source.
export type KnowledgeSourcePhase = 'indexing' | 'ready' | 'lexical-only' | 'unsupported' | 'error';

export interface KnowledgeSourceStatus {
  id: string;
  name: string;
  phase: KnowledgeSourcePhase;
  detail: string;
}

export interface FileIngestOptions {
  id: string;
  scope: ContextScope;
  appId?: string;
}

// The Angular entry point to retrieval: ingests files and app state, publishes each source's
// status as a signal, and answers queries once pending indexing has finished.
@Injectable({
  providedIn: 'root',
})
export class KnowledgeBaseService {
  private readonly pdfLoader = inject(PDF_JS_LOADER, { optional: true });
  private readonly pipeline = new RetrievalPipeline({
    config: inject(RETRIEVAL_CONFIG, { optional: true }) ?? undefined,
    embedder: inject(GeminiEmbeddingService),
    extractors: [
      ...(this.pdfLoader ? [new PdfExtractor(this.pdfLoader)] : []),
      ...createDefaultExtractors(),
    ],
  });
  // Requests for one source id run one at a time, in call order. `queues` holds the last
  // request queued for each id; `latest` holds the request whose content each id should end
  // up with. Removing a source forgets it in `latest` but leaves its queue alone, so a request
  // made right after the removal still waits for the earlier run to finish and clean up.
  private readonly queues = new Map<string, Promise<void>>();
  private readonly latest = new Map<string, symbol>();

  readonly sources = signal<KnowledgeSourceStatus[]>([]);

  // Indexes an attached file under the id the caller gives it.
  ingestFile(file: File, options: FileIngestOptions): Promise<void> {
    return this.ingest({ ...options, name: file.name, origin: 'file', content: file });
  }

  // Feeds a micro-app's data back into the knowledge base. Re-ingesting replaces the
  // previous snapshot for that app.
  ingestAppState(appId: string, title: string, state: Record<string, unknown>): Promise<void> {
    return this.ingest({
      id: `app-state:${appId}`,
      name: title,
      origin: 'app-state',
      scope: 'app',
      appId,
      content: textInput(`${title}.json`, 'application/json', JSON.stringify(state)),
    });
  }

  // Removes a source and its status. Safe while the source is still indexing: the run in
  // progress removes what it stored.
  removeSource(id: string): void {
    this.latest.delete(id);
    this.pipeline.removeSource(id);
    this.sources.update((current) => current.filter((source) => source.id !== id));
  }

  // Waits for in-flight indexing so a build started right after a drop still sees the file.
  async retrieve(query: RetrievalQuery): Promise<EvidencePack> {
    await Promise.allSettled([...this.queues.values()]);
    return this.pipeline.retrieve(query);
  }

  // Queues an ingest behind any earlier request for the same id and keeps its status current.
  // Only the latest request for an id may leave content behind.
  private ingest(input: IngestInput & { id: string }): Promise<void> {
    const { id, name } = input;
    const request = Symbol(id);
    // Whether this request is still the one the id should end up with.
    const isLatest = (): boolean => this.latest.get(id) === request;
    this.latest.set(id, request);
    this.setStatus({ id, name, phase: 'indexing', detail: '' });

    // This request's turn in the queue: ingest, then report, unless a newer request took over.
    const run = async (): Promise<void> => {
      // A newer request or a removal arrived while this one waited: there is nothing to do.
      if (!isLatest()) {
        return;
      }
      try {
        const result = await this.pipeline.ingest(input);
        if (!isLatest()) {
          // Superseded or removed while running. No other run for this id can be in progress,
          // so removing what this one stored cannot touch newer data.
          this.pipeline.removeSource(id);
          return;
        }
        const lexicalOnly = result.dense === 'failed';
        this.setStatus({
          id,
          name,
          phase: lexicalOnly ? 'lexical-only' : 'ready',
          detail: lexicalOnly
            ? (result.denseError ?? 'Embedding failed.')
            : `${result.coarsePassages} passages`,
        });
        console.log(
          `[KnowledgeBase] Indexed ${name}: ${result.coarsePassages} passages via ${result.extractor}, dense ${result.dense}.`,
        );
      } catch (error: unknown) {
        // A superseded request's failure is not reported: its status belongs to the newer one.
        if (!isLatest()) {
          return;
        }
        const detail = error instanceof Error ? error.message : 'Failed to index source.';
        this.setStatus({
          id,
          name,
          phase: error instanceof UnsupportedSourceError ? 'unsupported' : 'error',
          detail,
        });
        console.warn(`[KnowledgeBase] ${name}: ${detail}`);
      }
    };

    // Chain behind the previous request for this id, and drop the queue entry once it drains.
    const previous = this.queues.get(id) ?? Promise.resolve();
    const task: Promise<void> = previous.then(run).finally(() => {
      if (this.queues.get(id) === task) {
        this.queues.delete(id);
      }
    });
    this.queues.set(id, task);
    return task;
  }

  // Replaces one source's status, keeping the others.
  private setStatus(status: KnowledgeSourceStatus): void {
    this.sources.update((current) => [
      ...current.filter((source) => source.id !== status.id),
      status,
    ]);
  }
}
