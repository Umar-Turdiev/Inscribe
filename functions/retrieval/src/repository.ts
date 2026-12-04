import { ContextScope } from './models/retrieval';
import { SourceSnapshot } from './services/retrieval/retrieval-pipeline';

// lexical-only: indexed, but embedding failed, so only keyword search can find the source.
export type KnowledgeSourcePhase = 'indexing' | 'ready' | 'lexical-only' | 'unsupported' | 'error';

// A source's status, in the shape the app's KnowledgeBaseService publishes it.
export interface KnowledgeSourceStatus {
  id: string;
  name: string;
  phase: KnowledgeSourcePhase;
  detail: string;
  scope?: ContextScope;
  appId?: string;
  updatedAt?: number;
}

export type SourceOutcome = Pick<KnowledgeSourceStatus, 'phase' | 'detail'>;

// A request to (re)index a source: what it is, who may see it, and the token that lets only
// the latest request for the source commit.
export interface SourceClaim {
  id: string;
  name: string;
  scope: ContextScope;
  appId?: string;
  // Set for session-scoped sources, which only requests from the same session can see.
  sessionId?: string;
  request: string;
}

// A source as the repository tracks it between requests.
export interface SourceRecord extends SourceClaim {
  phase: KnowledgeSourcePhase;
  detail: string;
  startedAt: number;
  updatedAt: number;
  // Storage key of the last snapshot a request committed; absent until one succeeds.
  snapshot?: string;
}

// Where the function keeps sources between requests, partitioned by tenant.
export interface KnowledgeRepository {
  // Every source record of a tenant.
  list(tenant: string): Promise<SourceRecord[]>;
  // One source record, if there is one.
  get(tenant: string, sourceId: string): Promise<SourceRecord | undefined>;
  // Makes claim.request the latest request for its source and marks the source as indexing.
  // A snapshot already committed stays readable until a newer one replaces it.
  claim(tenant: string, claim: SourceClaim): Promise<void>;
  // Records a request's outcome, and its snapshot when it produced one, only while the request
  // is still the latest for its source; returns whether it was. Without a snapshot the
  // committed one stays, as a failed re-ingest left the old content in the app's pipeline.
  commit(
    tenant: string,
    claim: SourceClaim,
    outcome: SourceOutcome,
    snapshot?: SourceSnapshot,
  ): Promise<boolean>;
  // Deletes a source's record and its stored snapshot.
  remove(tenant: string, sourceId: string): Promise<void>;
  // A committed snapshot by storage key; undefined when it no longer exists.
  load(key: string): Promise<SourceSnapshot | undefined>;
}
