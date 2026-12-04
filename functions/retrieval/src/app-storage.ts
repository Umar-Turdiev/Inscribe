import { createHash } from 'node:crypto';
import { RequestError } from './knowledge-service';

export interface StoredArtifact {
  appId: string;
  versionId: string;
  createdAt: number;
  manifest: {
    title: string;
    collections: Array<{ name: string; fields: Record<string, 'string' | 'number' | 'boolean'> }>;
    widget: { caption: string; tone: string; surface: string };
  };
  source: string;
  css: string;
  javascript: string;
  digest: string;
}
export interface StoredApp {
  id: string;
  title: string;
  createdAt: number;
  runtimeKind: 'react-v1';
  activeVersionId: string;
  widget: StoredArtifact['manifest']['widget'];
  collectionCount: number;
}
export interface StoredRecord {
  id: string;
  collection: string;
  value: Record<string, string | number | boolean>;
  updatedAt: number;
}
export interface AppPersistence {
  readonly kind: 'memory' | 'cloud';
  listApps(tenant: string): Promise<StoredApp[]>;
  saveArtifact(tenant: string, artifact: StoredArtifact): Promise<void>;
  getArtifact(tenant: string, appId: string, versionId: string): Promise<StoredArtifact | null>;
  listArtifacts(tenant: string, appId: string): Promise<StoredArtifact[]>;
  activate(tenant: string, app: StoredApp): Promise<void>;
  listRecords(tenant: string, appId: string, collection?: string): Promise<StoredRecord[]>;
  putRecord(tenant: string, appId: string, record: StoredRecord): Promise<void>;
  removeRecord(tenant: string, appId: string, collection: string, id: string): Promise<void>;
  deleteApp(tenant: string, appId: string): Promise<void>;
}

export function appSummary(artifact: StoredArtifact, createdAt = artifact.createdAt): StoredApp {
  return { id: artifact.appId, title: artifact.manifest.title, createdAt, runtimeKind: 'react-v1',
    activeVersionId: artifact.versionId, widget: artifact.manifest.widget,
    collectionCount: artifact.manifest.collections.length };
}

/** Authenticated owner storage only. App IDs never select another tenant. */
export class AppStorageService {
  constructor(private readonly persistence: AppPersistence) {}

  async handle(tenant: string, body: Record<string, unknown>): Promise<unknown> {
    const operation = body['operation'];
    if (operation === 'status') return { backend: this.persistence.kind };
    if (operation === 'list-apps') return this.persistence.listApps(tenant);
    if (operation === 'save-artifact') {
      const artifact = validateArtifact(body['artifact']);
      await this.persistence.saveArtifact(tenant, artifact);
      return null;
    }
    const appId = identifier(body['appId']);
    switch (operation) {
      case 'get-artifact': return this.persistence.getArtifact(tenant, appId, identifier(body['versionId']));
      case 'list-artifacts': return this.persistence.listArtifacts(tenant, appId);
      case 'activate': {
        const artifact = await this.persistence.getArtifact(tenant, appId, identifier(body['versionId']));
        if (!artifact) throw new RequestError('Saved app version was not found.');
        const app = (await this.persistence.listApps(tenant)).find(item => item.id === appId);
        await this.persistence.activate(tenant, appSummary(artifact, app?.createdAt));
        return null;
      }
      case 'count-records': return (await this.persistence.listRecords(tenant, appId)).length;
      case 'rename': {
        const title = body['title'];
        if (typeof title !== 'string' || !title.trim() || title.length > 100) throw new RequestError('App title is invalid.');
        const app = (await this.persistence.listApps(tenant)).find(item => item.id === appId);
        if (!app) throw new RequestError('App was not found.');
        await this.persistence.activate(tenant, { ...app, title: title.trim() });
        return null;
      }
      case 'list-records': {
        const collection = identifier(body['collection']);
        if (!(await this.persistence.listApps(tenant)).some(app => app.id === appId)) return [];
        await this.collection(tenant, appId, collection);
        return this.persistence.listRecords(tenant, appId, collection);
      }
      case 'put-record': {
        const collection = identifier(body['collection']);
        const schema = await this.collection(tenant, appId, collection);
        const value = body['value'];
        if (!object(value) || Object.keys(value).length > 24 || JSON.stringify(value).length > 16_384)
          throw new RequestError('Record is invalid or too large.');
        for (const [key, field] of Object.entries(value)) {
          const type = schema.fields[key];
          if (!Object.hasOwn(schema.fields, key) || typeof field !== type ||
              (type === 'number' && !Number.isFinite(field)) || (type === 'string' && (field as string).length > 4000))
            throw new RequestError('Record does not match the app schema.');
        }
        const record: StoredRecord = { id: identifier(body['id']), collection,
          value: value as StoredRecord['value'], updatedAt: Date.now() };
        await this.persistence.putRecord(tenant, appId, record);
        return record;
      }
      case 'remove-record': {
        const collection = identifier(body['collection']);
        await this.collection(tenant, appId, collection);
        await this.persistence.removeRecord(tenant, appId, collection, identifier(body['id']));
        return null;
      }
      case 'delete-app': await this.persistence.deleteApp(tenant, appId); return null;
      default: throw new RequestError('Unknown app-storage operation.');
    }
  }

  private async collection(tenant: string, appId: string, name: string) {
    const app = (await this.persistence.listApps(tenant)).find(item => item.id === appId);
    const artifact = app ? await this.persistence.getArtifact(tenant, appId, app.activeVersionId) : null;
    const collection = artifact?.manifest.collections.find(item => item.name === name);
    if (!collection) throw new RequestError('App collection is unavailable.');
    return collection;
  }
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(value))
    throw new RequestError('Invalid app-storage identifier.');
  return value;
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function validateArtifact(value: unknown): StoredArtifact {
  if (!object(value) || JSON.stringify(value).length > 5_000_000) throw new RequestError('App artifact is invalid or too large.');
  identifier(value['appId']); identifier(value['versionId']);
  const manifest = value['manifest'];
  if (typeof value['createdAt'] !== 'number' || !Number.isFinite(value['createdAt']) ||
      !object(manifest) || manifest['schemaVersion'] !== 1 || manifest['sdkVersion'] !== 1 || manifest['toolchain'] !== 'react-tsx-v1' ||
      typeof manifest['title'] !== 'string' || !manifest['title'].trim() || manifest['title'].length > 100 ||
      !object(manifest['widget']) || !Array.isArray(manifest['collections']) || manifest['collections'].length > 8)
    throw new RequestError('App manifest is invalid.');
  const widget = manifest['widget'];
  if (typeof widget['caption'] !== 'string' || widget['caption'].length > 1000 || !['teal','violet','rose','orange','blue','neutral'].includes(String(widget['tone'])) ||
      !['solid','gradient'].includes(String(widget['surface']))) throw new RequestError('App widget metadata is invalid.');
  const names = new Set<string>();
  for (const collection of manifest['collections']) {
    if (!object(collection) || typeof collection['name'] !== 'string' ||
        !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(collection['name']) || names.has(collection['name']) ||
        !object(collection['fields']) || Object.keys(collection['fields']).length > 24 ||
        Object.entries(collection['fields']).some(([key, type]) => !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(key) || !['string','number','boolean'].includes(String(type))))
      throw new RequestError('App collection schema is invalid.');
    names.add(collection['name']);
  }
  if (['source','css','javascript','digest'].some(key => typeof value[key] !== 'string') ||
      createHash('sha256').update(value['javascript'] as string).digest('hex') !== value['digest'])
    throw new RequestError('App code integrity check failed.');
  return value as unknown as StoredArtifact;
}

/** The same HTTP storage contract for local development/tests; never claims durable cloud storage. */
export class MemoryAppPersistence implements AppPersistence {
  readonly kind = 'memory' as const;
  private readonly apps = new Map<string, StoredApp>();
  private readonly artifacts = new Map<string, StoredArtifact>();
  private readonly records = new Map<string, StoredRecord>();
  private key(...parts: string[]) { return JSON.stringify(parts); }
  async listApps(tenant: string) { return structuredClone([...this.apps.entries()].filter(([key]) => JSON.parse(key)[0] === tenant).map(([, app]) => app)); }
  async saveArtifact(tenant: string, artifact: StoredArtifact) {
    const key = this.key(tenant, artifact.appId);
    this.artifacts.set(this.key(tenant, artifact.appId, artifact.versionId), structuredClone(artifact));
    this.apps.set(key, appSummary(artifact, this.apps.get(key)?.createdAt));
  }
  async getArtifact(tenant: string, appId: string, versionId: string) { return structuredClone(this.artifacts.get(this.key(tenant, appId, versionId)) ?? null); }
  async listArtifacts(tenant: string, appId: string) {
    return structuredClone([...this.artifacts.entries()].filter(([key]) => { const parts = JSON.parse(key); return parts[0] === tenant && parts[1] === appId; }).map(([, artifact]) => artifact));
  }
  async activate(tenant: string, app: StoredApp) { this.apps.set(this.key(tenant, app.id), structuredClone(app)); }
  async listRecords(tenant: string, appId: string, collection?: string) {
    return structuredClone([...this.records.entries()].filter(([key, record]) => { const parts = JSON.parse(key); return parts[0] === tenant && parts[1] === appId && (!collection || record.collection === collection); }).map(([, record]) => record));
  }
  async putRecord(tenant: string, appId: string, record: StoredRecord) { this.records.set(this.key(tenant, appId, record.collection, record.id), structuredClone(record)); }
  async removeRecord(tenant: string, appId: string, collection: string, id: string) { this.records.delete(this.key(tenant, appId, collection, id)); }
  async deleteApp(tenant: string, appId: string) {
    this.apps.delete(this.key(tenant, appId));
    for (const map of [this.artifacts, this.records]) for (const key of map.keys()) { const parts = JSON.parse(key); if (parts[0] === tenant && parts[1] === appId) map.delete(key); }
  }
}
