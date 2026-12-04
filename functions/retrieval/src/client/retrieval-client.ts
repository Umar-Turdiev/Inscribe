import type { ContextScope, EvidencePack, RetrievalQuery } from '../models/retrieval';
import type { KnowledgeSourceStatus } from '../repository';

// Structurally a browser File, so attachments can be passed in as they are.
export interface FileLike {
  name: string;
  type: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface FileIngestOptions {
  id: string;
  scope: ContextScope;
  appId?: string;
}

export interface RetrievalClientOptions {
  // The deployed function's URL.
  baseUrl: string;
  // The caller's Firebase ID token, or null for a function that runs without auth.
  getIdToken?: () => Promise<string | null>;
  // Defaults to a new id per client. One client per page load gives each load its own session
  // scope, as each load had its own in-memory knowledge base in the app.
  sessionId?: string;
  // Told about every change to the status list, so the app can mirror it in a signal.
  onSourcesChange?: (sources: KnowledgeSourceStatus[]) => void;
  fetch?: typeof fetch;
  // Used only by an explicitly configured, loopback-only development server.
  localTenantId?: string;
}

// The browser side of the retrieval function, with the same methods as the app's
// KnowledgeBaseService. Requests for one source id are sent one at a time, in call order, and a
// request that a newer one replaced before its turn is never sent; this keeps the server from
// seeing a removal before the ingest it follows.
export class RetrievalClient {
  readonly sessionId: string;
  private readonly baseUrl: string;
  private readonly fetch: typeof fetch;
  // As in KnowledgeBaseService: `queues` holds the last request queued for each id, `latest`
  // the request whose content each id should end up with.
  private readonly queues = new Map<string, Promise<void>>();
  private readonly latest = new Map<string, symbol>();
  private statuses: KnowledgeSourceStatus[] = [];

  constructor(private readonly options: RetrievalClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.sessionId = options.sessionId ?? crypto.randomUUID();
    this.fetch = options.fetch ?? ((input, init) => fetch(input, init));
  }

  // The current status of each source, the most recently updated last.
  get sources(): KnowledgeSourceStatus[] {
    return this.statuses;
  }

  // Indexes an attached file under the id the caller gives it.
  ingestFile(file: FileLike, options: FileIngestOptions): Promise<void> {
    return this.ingest(options.id, file.name, async () => ({
      path: '/ingest-file',
      body: {
        id: options.id,
        name: file.name,
        type: file.type,
        scope: options.scope,
        appId: options.appId,
        content: toBase64(new Uint8Array(await file.arrayBuffer())),
      },
    }), options);
  }

  // Feeds a micro-app's data into the knowledge base. Re-ingesting replaces the previous
  // snapshot for that app.
  ingestAppState(appId: string, title: string, state: Record<string, unknown>): Promise<void> {
    return this.ingest(`app-state:${appId}`, title, async () => ({
      path: '/ingest-app-state',
      body: { appId, title, state },
    }));
  }

  /** Host-owned app persistence shares the same Firebase identity and transport configuration. */
  appStorage<T>(request: Record<string, unknown>): Promise<T> {
    return this.send<T>('POST', '/app-storage', request);
  }

  // Forgets a source at once, so requests still queued for it are skipped, and sends the
  // removal once the request in flight for it has answered. Resolves when the server has it.
  removeSource(id: string): Promise<void> {
    this.latest.delete(id);
    this.setStatuses(this.statuses.filter((source) => source.id !== id));

    return this.enqueue(id, async () => {
      await this.send('POST', '/remove-source', { id });
    });
  }

  // Waits for every request still queued, so a build started right after a drop sees the file.
  async retrieve(query: RetrievalQuery, signal?: AbortSignal): Promise<EvidencePack> {
    await abortable(Promise.allSettled([...this.queues.values()]), signal);

    return this.send<EvidencePack>('POST', '/retrieve', { query }, signal);
  }

  moveSource(id: string, scope: ContextScope, appId?: string): Promise<void> {
    return this.enqueue(id, async () => {
      const answer = await this.send<{ status: KnowledgeSourceStatus | null }>('POST', '/scope-source', { id, scope, appId });
      await this.showIngestStatus(id, answer.status);
    });
  }

  // Loads the server's status list: sources kept from earlier visits appear here. Sources with
  // a request of this client still pending keep the status this client gave them.
  refresh(): Promise<void> {
    return this.reload();
  }

  // Queues an ingest behind any earlier request for the same id and keeps its status current.
  // Only the latest request for an id is sent once its turn comes.
  private ingest(
    id: string,
    name: string,
    request: () => Promise<{ path: string; body: unknown }>,
    metadata?: Pick<FileIngestOptions, 'scope' | 'appId'>,
  ): Promise<void> {
    const token = Symbol(id);
    // Whether this request is still the one the id should end up with.
    const isLatest = (): boolean => this.latest.get(id) === token;
    this.latest.set(id, token);
    this.setStatus({ id, name, phase: 'indexing', detail: '', ...metadata });

    return this.enqueue(id, async () => {
      // A newer request or a removal arrived while this one waited: there is nothing to send.
      if (!isLatest())
        return;
      try {
        const status = await this.sendIngest(request);
        // Superseded or removed while in flight: the request queued behind it decides.
        if (isLatest())
          await this.showIngestStatus(id, status ? { ...metadata, ...status } : null);
      } catch (error: unknown) {
        if (isLatest())
          this.setStatus({ id, name, phase: 'error', detail: errorMessage(error), ...metadata });
      }
    });
  }

  // Builds and sends one ingest; resolves to the status the function reports.
  private async sendIngest(
    request: () => Promise<{ path: string; body: unknown }>,
  ): Promise<KnowledgeSourceStatus | null> {
    const { path, body } = await request();
    const answer = await this.send<{ status: KnowledgeSourceStatus | null }>('POST', path, body);

    return answer.status;
  }

  // Shows an answered ingest's status. null means another client's request for this id took
  // over on the server, so the server's status for it is loaded instead.
  private async showIngestStatus(id: string, status: KnowledgeSourceStatus | null): Promise<void> {
    if (status)
      this.setStatus(status);
    else
      await this.reload(id);
  }

  // Replaces the status list with the server's, except for sources with a request of this client
  // still pending. answered names a source whose request just finished, so the server's status
  // for it wins even though its queue has not drained yet.
  private async reload(answered?: string): Promise<void> {
    const { sources } = await this.send<{ sources: KnowledgeSourceStatus[] }>('GET', '/sources');
    const pending = this.statuses.filter(
      (source) => source.id !== answered && this.queues.has(source.id),
    );
    const pendingIds = new Set(pending.map((source) => source.id));
    this.setStatuses([...sources.filter((source) => !pendingIds.has(source.id)), ...pending]);
  }

  // Chains a request behind the previous one for the same id. The chain carries on past a
  // failure, and its entry is dropped once it drains.
  private enqueue(id: string, run: () => Promise<void>): Promise<void> {
    const previous = this.queues.get(id) ?? Promise.resolve();
    const result = previous.then(run);
    const settled: Promise<void> = result
      .catch(() => undefined)
      .finally(() => {
        if (this.queues.get(id) === settled)
          this.queues.delete(id);
      });
    this.queues.set(id, settled);

    return result;
  }

  // One call to the function. Errors carry the function's message.
  private async send<T>(method: 'GET' | 'POST', path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const headers: Record<string, string> = { 'X-Session-Id': this.sessionId };
    if (body !== undefined)
      headers['Content-Type'] = 'application/json';
    if (this.options.localTenantId) headers['X-Tenant-Id'] = this.options.localTenantId;
    const token = await abortable(Promise.resolve(this.options.getIdToken?.()), signal);
    if (token)
      headers['Authorization'] = `Bearer ${token}`;
    const response = await this.fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    if (response.status === 204)
      return undefined as T;
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok)
      throw new Error(payload.error ?? `Request failed with status ${response.status}.`);

    return payload as T;
  }

  // Replaces one source's status, keeping the others.
  private setStatus(status: KnowledgeSourceStatus): void {
    this.setStatuses([...this.statuses.filter((source) => source.id !== status.id), status]);
  }

  private setStatuses(statuses: KnowledgeSourceStatus[]): void {
    this.statuses = statuses;
    this.options.onSourcesChange?.(statuses);
  }
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new DOMException('Stopped.', 'AbortError'));
  return new Promise((resolve, reject) => {
    const stop = () => reject(new DOMException('Stopped.', 'AbortError'));
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

// Base64 without Buffer, which browsers lack. Chunks keep String.fromCharCode's argument list
// within engine limits.
function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }

  return btoa(binary);
}

// A readable message from anything thrown.
function errorMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message;

  return typeof message === 'string' && message ? message : String(error);
}
