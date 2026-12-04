import { SourceSnapshot } from './services/retrieval/retrieval-pipeline';
import { KnowledgeRepository, SourceClaim, SourceOutcome, SourceRecord } from './repository';
import { decodeSnapshot, encodeSnapshot } from './snapshot-codec';

// Keeps records and snapshots in process memory, for tests and local runs; everything is lost
// when the process exits. Snapshots still go through the codec, as they do in cloud storage.
export class MemoryRepository implements KnowledgeRepository {
  private readonly records = new Map<string, Map<string, SourceRecord>>();
  private readonly snapshots = new Map<string, Buffer>();

  constructor(private readonly now: () => number = Date.now) {}

  // Copies, so callers never hold the stored records.
  async list(tenant: string): Promise<SourceRecord[]> {
    return [...this.tenant(tenant).values()].map((record) => ({ ...record }));
  }

  async get(tenant: string, sourceId: string): Promise<SourceRecord | undefined> {
    const record = this.tenant(tenant).get(sourceId);

    return record && { ...record };
  }

  async claim(tenant: string, claim: SourceClaim): Promise<void> {
    const now = this.now();
    const existing = this.tenant(tenant).get(claim.id);
    this.tenant(tenant).set(claim.id, {
      ...claim,
      phase: 'indexing',
      detail: '',
      startedAt: now,
      updatedAt: now,
      snapshot: existing?.snapshot,
    });
  }

  async commit(
    tenant: string,
    claim: SourceClaim,
    outcome: SourceOutcome,
    snapshot?: SourceSnapshot,
  ): Promise<boolean> {
    const record = this.tenant(tenant).get(claim.id);
    if (!record || record.request !== claim.request)
      return false;
    if (snapshot) {
      const key = `${tenant}/${claim.id}/${claim.request}`;
      this.snapshots.set(key, encodeSnapshot(snapshot));
      if (record.snapshot && record.snapshot !== key)
        this.snapshots.delete(record.snapshot);
      record.snapshot = key;
    }
    record.phase = outcome.phase;
    record.detail = outcome.detail;
    record.updatedAt = this.now();

    return true;
  }

  async remove(tenant: string, sourceId: string): Promise<void> {
    const record = this.tenant(tenant).get(sourceId);
    if (record?.snapshot)
      this.snapshots.delete(record.snapshot);
    this.tenant(tenant).delete(sourceId);
  }

  async load(key: string): Promise<SourceSnapshot | undefined> {
    const data = this.snapshots.get(key);

    return data && decodeSnapshot(data);
  }

  // One tenant's records, created on first use.
  private tenant(tenant: string): Map<string, SourceRecord> {
    let records = this.records.get(tenant);
    if (!records) {
      records = new Map();
      this.records.set(tenant, records);
    }

    return records;
  }
}
