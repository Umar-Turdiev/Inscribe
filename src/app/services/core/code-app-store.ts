import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { CodeAppArtifact, CodeAppManifest, CodeAppRecord, validateRecord } from '../../models/code-app';

const DB_NAME = 'inscribe-code-apps-v1';

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error ?? new Error('Storage request failed.'));
  });
}

function complete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage transaction aborted.'));
    transaction.onerror = () => reject(transaction.error ?? new Error('Storage transaction failed.'));
  });
}

@Injectable({ providedIn: 'root' })
export class CodeAppStore {
  private readonly recordChanges = new Subject<{ appId: string; collection: string }>();
  readonly changes = this.recordChanges.asObservable();
  private connection: Promise<IDBDatabase> | null = null;

  private async db(): Promise<IDBDatabase> {
    if (!this.connection) {
      this.connection = new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(DB_NAME, 1);
        open.onupgradeneeded = () => {
          const db = open.result;
          const artifacts = db.createObjectStore('artifacts', { keyPath: ['appId', 'versionId'] });
          artifacts.createIndex('byApp', 'appId');
          const records = db.createObjectStore('records', { keyPath: ['appId', 'collection', 'id'] });
          records.createIndex('byCollection', ['appId', 'collection']);
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error ?? new Error('App storage is unavailable.'));
      }).catch((error) => {
        this.connection = null;
        throw error;
      });
    }
    return this.connection!;
  }

  async saveArtifact(artifact: CodeAppArtifact): Promise<void> {
    const transaction = (await this.db()).transaction('artifacts', 'readwrite');
    transaction.objectStore('artifacts').put(artifact);
    await complete(transaction);
  }

  async getArtifact(appId: string, versionId: string): Promise<CodeAppArtifact | null> {
    const transaction = (await this.db()).transaction('artifacts', 'readonly');
    return (await request(transaction.objectStore('artifacts').get([appId, versionId]))) ?? null;
  }

  async listArtifacts(appId: string): Promise<CodeAppArtifact[]> {
    const transaction = (await this.db()).transaction('artifacts', 'readonly');
    return request(transaction.objectStore('artifacts').index('byApp').getAll(appId));
  }

  async listRecords(appId: string, collection: string): Promise<CodeAppRecord[]> {
    const transaction = (await this.db()).transaction('records', 'readonly');
    return request(transaction.objectStore('records').index('byCollection').getAll([appId, collection]));
  }

  async countAppRecords(appId: string): Promise<number> {
    const transaction = (await this.db()).transaction('records', 'readonly');
    const keys = await request(transaction.objectStore('records').getAllKeys());
    return keys.filter((key) => Array.isArray(key) && key[0] === appId).length;
  }

  async copyAppRecords(sourceAppId: string, targetAppId: string, manifest: CodeAppManifest): Promise<void> {
    const db = await this.db();
    const source = db.transaction('records', 'readonly').objectStore('records');
    const range = IDBKeyRange.bound([sourceAppId, ''], [sourceAppId, '\uffff']);
    const records = await request(source.getAll(range)) as Array<CodeAppRecord & { appId: string }>;
    if (!records.length) return;
    const allowed = new Set(manifest.collections.map((item) => item.name));
    const transaction = db.transaction('records', 'readwrite');
    const target = transaction.objectStore('records');
    for (const record of records) {
      if (allowed.has(record.collection)) target.put({ ...record, appId: targetAppId });
    }
    await complete(transaction);
  }

  async putRecord(
    appId: string,
    manifest: CodeAppManifest,
    collection: string,
    value: unknown,
    id?: string,
  ): Promise<CodeAppRecord> {
    const checked = validateRecord(manifest, collection, value);
    if (id !== undefined && !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw new Error('Invalid record ID.');
    const record: CodeAppRecord = {
      id: id ?? crypto.randomUUID(), collection, value: checked, updatedAt: Date.now(),
    };
    const transaction = (await this.db()).transaction('records', 'readwrite');
    transaction.objectStore('records').put({ appId, ...record });
    await complete(transaction);
    this.recordChanges.next({ appId, collection });
    return record;
  }

  async removeRecord(appId: string, manifest: CodeAppManifest, collection: string, id: string): Promise<void> {
    if (!manifest.collections.some((item) => item.name === collection)) {
      throw new Error('Collection is not granted to this app.');
    }
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw new Error('Invalid record ID.');
    const transaction = (await this.db()).transaction('records', 'readwrite');
    transaction.objectStore('records').delete([appId, collection, id]);
    await complete(transaction);
    this.recordChanges.next({ appId, collection });
  }

  async deleteApp(appId: string): Promise<void> {
    const db = await this.db();
    const transaction = db.transaction(['artifacts', 'records'], 'readwrite');
    const artifactStore = transaction.objectStore('artifacts');
    const recordStore = transaction.objectStore('records');
    const artifacts = await request(artifactStore.index('byApp').getAllKeys(appId));
    for (const key of artifacts) artifactStore.delete(key);
    // Each generated app may declare multiple collections. Scan by app ID to avoid trusting a manifest.
    const keys = await request(recordStore.getAllKeys());
    for (const key of keys) {
      if (Array.isArray(key) && key[0] === appId) recordStore.delete(key);
    }
    await complete(transaction);
  }
}
