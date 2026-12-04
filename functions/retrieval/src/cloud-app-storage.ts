import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { Storage } from 'firebase-admin/storage';
import { AppPersistence, StoredApp, StoredArtifact, StoredRecord, appSummary } from './app-storage';

type Bucket = ReturnType<Storage['bucket']>;
const key = (value: string) => createHash('sha256').update(value).digest('hex');

/** Admin-only access: Firebase ID-token identity comes from the HTTP handler, never request JSON. */
export class CloudAppPersistence implements AppPersistence {
  readonly kind = 'cloud' as const;
  constructor(private readonly firestore: Firestore, private readonly bucket: Bucket) {}
  private apps(tenant: string) { return this.firestore.collection('appStorageTenants').doc(key(tenant)).collection('apps'); }
  private app(tenant: string, appId: string) { return this.apps(tenant).doc(key(appId)); }

  async listApps(tenant: string): Promise<StoredApp[]> {
    return (await this.apps(tenant).get()).docs.map(doc => doc.data() as StoredApp);
  }
  async saveArtifact(tenant: string, artifact: StoredArtifact): Promise<void> {
    const app = this.app(tenant, artifact.appId), version = app.collection('versions').doc(key(artifact.versionId));
    const [current, previous] = await Promise.all([app.get(), version.get()]);
    const objectKey = `apps/${key(tenant)}/${key(artifact.appId)}/${randomUUID()}.json`;
    const file = this.bucket.file(objectKey);
    await file.save(JSON.stringify(artifact), { resumable: false, contentType: 'application/json' });
    try {
      const batch = this.firestore.batch();
      batch.set(version, { versionId: artifact.versionId, createdAt: artifact.createdAt, objectKey });
      batch.set(app, appSummary(artifact, current.data()?.['createdAt'] as number | undefined));
      await batch.commit();
    } catch (error) {
      await file.delete({ ignoreNotFound: true }).catch(() => undefined);
      throw error;
    }
    const old = previous.data()?.['objectKey'];
    if (typeof old === 'string') await this.bucket.file(old).delete({ ignoreNotFound: true }).catch(() => undefined);
  }
  async getArtifact(tenant: string, appId: string, versionId: string): Promise<StoredArtifact | null> {
    const version = await this.app(tenant, appId).collection('versions').doc(key(versionId)).get();
    const objectKey = version.data()?.['objectKey'];
    if (typeof objectKey !== 'string') return null;
    const [bytes] = await this.bucket.file(objectKey).download();
    return JSON.parse(bytes.toString('utf8')) as StoredArtifact;
  }
  async listArtifacts(tenant: string, appId: string): Promise<StoredArtifact[]> {
    const versions = await this.app(tenant, appId).collection('versions').get();
    const artifacts = await Promise.all(versions.docs.map(doc => this.getArtifact(tenant, appId, doc.data()['versionId'] as string)));
    return artifacts.filter((artifact): artifact is StoredArtifact => !!artifact);
  }
  async activate(tenant: string, app: StoredApp): Promise<void> { await this.app(tenant, app.id).set(app); }
  async listRecords(tenant: string, appId: string, collection?: string): Promise<StoredRecord[]> {
    const records = this.app(tenant, appId).collection('records');
    const snapshot = await (collection ? records.where('collection', '==', collection) : records).get();
    return snapshot.docs.map(doc => doc.data() as StoredRecord);
  }
  async putRecord(tenant: string, appId: string, record: StoredRecord): Promise<void> {
    await this.app(tenant, appId).collection('records').doc(key(JSON.stringify([record.collection, record.id]))).set(record);
  }
  async removeRecord(tenant: string, appId: string, collection: string, id: string): Promise<void> {
    await this.app(tenant, appId).collection('records').doc(key(JSON.stringify([collection, id]))).delete();
  }
  async deleteApp(tenant: string, appId: string): Promise<void> {
    const app = this.app(tenant, appId);
    const versions = await app.collection('versions').get();
    await this.firestore.recursiveDelete(app);
    await Promise.all(versions.docs.map(async doc => {
      const objectKey = doc.data()['objectKey'];
      if (typeof objectKey === 'string') await this.bucket.file(objectKey).delete({ ignoreNotFound: true });
    }));
  }
}
