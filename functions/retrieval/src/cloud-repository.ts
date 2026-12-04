import { createHash } from 'node:crypto';
import {
  DocumentData,
  DocumentReference,
  FieldValue,
  Firestore,
  Timestamp,
} from 'firebase-admin/firestore';
import type { Storage } from 'firebase-admin/storage';
import { KnowledgeRepository, SourceClaim, SourceOutcome, SourceRecord } from './repository';
import { SourceSnapshot } from './services/retrieval/retrieval-pipeline';
import { decodeSnapshot, encodeSnapshot } from './snapshot-codec';

type Bucket = ReturnType<Storage['bucket']>;

export interface CloudRepositoryOptions {
  firestore: Firestore;
  bucket: Bucket;
  // How long a session-scoped source lives; a Firestore TTL policy on expiresAt deletes it.
  sessionTtlHours: number;
  now?: () => number;
}

// Records live in Firestore at retrievalTenants/{tenant}/sources/{key}, where they can change in
// transactions. Snapshots, which can outgrow Firestore's 1 MiB document limit, live in Cloud
// Storage under a key that includes the request id, so a stored object never changes.
export class CloudRepository implements KnowledgeRepository {
  private readonly firestore: Firestore;
  private readonly bucket: Bucket;
  private readonly sessionTtlMs: number;
  private readonly now: () => number;

  constructor(options: CloudRepositoryOptions) {
    this.firestore = options.firestore;
    this.bucket = options.bucket;
    this.sessionTtlMs = options.sessionTtlHours * 60 * 60 * 1000;
    this.now = options.now ?? Date.now;
  }

  async list(tenant: string): Promise<SourceRecord[]> {
    const snapshot = await this.sources(tenant).get();

    return snapshot.docs.map((doc) => toRecord(doc.data()));
  }

  async get(tenant: string, sourceId: string): Promise<SourceRecord | undefined> {
    const doc = await this.record(tenant, sourceId).get();

    return doc.exists ? toRecord(doc.data()!) : undefined;
  }

  // A merge keeps the committed snapshot. Fields this claim lacks are deleted, so a source that
  // moves out of an app or a session does not keep the old appId or sessionId.
  async claim(tenant: string, claim: SourceClaim): Promise<void> {
    const now = this.now();
    await this.record(tenant, claim.id).set(
      {
        id: claim.id,
        name: claim.name,
        scope: claim.scope,
        appId: claim.appId ?? FieldValue.delete(),
        sessionId: claim.sessionId ?? FieldValue.delete(),
        request: claim.request,
        phase: 'indexing',
        detail: '',
        startedAt: now,
        updatedAt: now,
        expiresAt:
          claim.scope === 'session'
            ? Timestamp.fromMillis(now + this.sessionTtlMs)
            : FieldValue.delete(),
      },
      { merge: true },
    );
  }

  // The snapshot is uploaded first and only then recorded, in a transaction that checks the
  // request is still the latest. A request that lost deletes its upload; one that won deletes
  // the snapshot it replaced.
  async commit(
    tenant: string,
    claim: SourceClaim,
    outcome: SourceOutcome,
    snapshot?: SourceSnapshot,
  ): Promise<boolean> {
    let key: string | undefined;
    if (snapshot) {
      key = this.snapshotKey(tenant, claim);
      await this.upload(key, snapshot);
    }

    const { committed, replaced } = await this.recordOutcome(tenant, claim, outcome, key);
    if (!committed) {
      if (key)
        await this.deleteObject(key);
      return false;
    }
    if (replaced && replaced !== key)
      await this.deleteObject(replaced);

    return true;
  }

  // Deletes the record in a transaction, so a commit cannot slip in between reading which
  // snapshot it points at and deleting it.
  async remove(tenant: string, sourceId: string): Promise<void> {
    const ref = this.record(tenant, sourceId);
    const key = await this.firestore.runTransaction(async (transaction) => {
      const doc = await transaction.get(ref);
      if (!doc.exists)
        return undefined;
      transaction.delete(ref);

      return doc.data()?.['snapshot'] as string | undefined;
    });
    if (key)
      await this.deleteObject(key);
  }

  async load(key: string): Promise<SourceSnapshot | undefined> {
    try {
      const [data] = await this.bucket.file(key).download();
      return decodeSnapshot(data);
    } catch (error: unknown) {
      if ((error as { code?: unknown } | null)?.code === 404)
        return undefined;
      throw error;
    }
  }

  // Writes the outcome to the record if claim.request is still its latest request. With a key,
  // the record now points at that snapshot, and the key it pointed at before is returned.
  private recordOutcome(
    tenant: string,
    claim: SourceClaim,
    outcome: SourceOutcome,
    key?: string,
  ): Promise<{ committed: boolean; replaced?: string }> {
    const ref = this.record(tenant, claim.id);

    return this.firestore.runTransaction(async (transaction) => {
      const data = (await transaction.get(ref)).data();
      if (!data || data['request'] !== claim.request)
        return { committed: false };
      transaction.update(ref, {
        phase: outcome.phase,
        detail: outcome.detail,
        updatedAt: this.now(),
        ...(key ? { snapshot: key } : {}),
      });

      return {
        committed: true,
        replaced: key ? (data['snapshot'] as string | undefined) : undefined,
      };
    });
  }

  private async upload(key: string, snapshot: SourceSnapshot): Promise<void> {
    await this.bucket.file(key).save(encodeSnapshot(snapshot), {
      contentType: 'application/json',
      resumable: false,
    });
  }

  private sources(tenant: string) {
    return this.firestore.collection('retrievalTenants').doc(segment(tenant)).collection('sources');
  }

  private record(tenant: string, sourceId: string): DocumentReference<DocumentData> {
    return this.sources(tenant).doc(sha256(sourceId));
  }

  // Session snapshots sit under their own prefix, so a bucket lifecycle rule can expire them.
  private snapshotKey(tenant: string, claim: SourceClaim): string {
    const file = `${sha256(claim.id)}/${claim.request}.json`;

    return claim.scope === 'session'
      ? `sessions/${segment(tenant)}/${sha256(claim.sessionId ?? '')}/${file}`
      : `tenants/${segment(tenant)}/${file}`;
  }

  private async deleteObject(key: string): Promise<void> {
    await this.bucket.file(key).delete({ ignoreNotFound: true });
  }
}

// A record as stored, without the fields only storage uses.
function toRecord(data: DocumentData): SourceRecord {
  return {
    id: data['id'],
    name: data['name'],
    scope: data['scope'],
    appId: data['appId'],
    sessionId: data['sessionId'],
    request: data['request'],
    phase: data['phase'],
    detail: data['detail'],
    startedAt: data['startedAt'],
    updatedAt: data['updatedAt'],
    snapshot: data['snapshot'],
  };
}

// Firebase uids are already safe as a path segment and stay readable in the console. Anything
// else is hashed, since Firestore refuses ids such as '.', '..', '__x__' or any containing '/'.
function segment(value: string): string {
  return /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : sha256(value);
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
