import { Injectable, OnDestroy, signal } from '@angular/core';
import { MicroAppRecord } from '../../models/micro-app';
import { UINode } from '../../models/ui-node';
import { CodeAppArtifact, validateManifest } from '../../models/code-app';
import { CodeAppStore } from './code-app-store';
import { UiRuntimeStorageService } from './ui-runtime-storage.service';

const INDEX_KEY = 'inscribe.micro-apps.index';

@Injectable({
  providedIn: 'root',
})
export class MicroAppRegistryService implements OnDestroy {
  readonly apps = signal<MicroAppRecord[]>([]);
  readonly revision = signal(0);
  private readonly syncIndex = (event: StorageEvent): void => {
    if ((event.key !== INDEX_KEY && event.key !== null) || (event.storageArea && event.storageArea !== localStorage)) return;
    const next = this.loadIndex();
    if (JSON.stringify(next) === JSON.stringify(this.apps())) return;
    this.apps.set(next);
    this.bumpRevision();
  };

  constructor(
    private readonly runtimeStorage: UiRuntimeStorageService,
    private readonly codeStore: CodeAppStore,
  ) {
    this.apps.set(this.loadIndex());
    window.addEventListener('storage', this.syncIndex);
  }

  ngOnDestroy(): void { window.removeEventListener('storage', this.syncIndex); }

  createApp(title: string, layout: UINode): MicroAppRecord {
    const now = Date.now();
    const record: MicroAppRecord = {
      id: `app-${now.toString(36)}`,
      title: title.trim() || 'Untitled App',
      createdAt: now,
    };

    const next = [record, ...this.apps()];
    this.saveIndex(next);
    this.apps.set(next);

    const runtimeId = this.runtimeIdFor(record.id);
    this.runtimeStorage.saveLayout(runtimeId, layout);
    this.runtimeStorage.clearState(runtimeId);
    this.bumpRevision();
    return record;
  }

  getApp(id: string): MicroAppRecord | null {
    return this.apps().find((app) => app.id === id) ?? null;
  }

  async createCodeApp(artifact: CodeAppArtifact): Promise<MicroAppRecord> {
    validateManifest(artifact.manifest);
    if (this.getApp(artifact.appId)) throw new Error('App ID already exists.');
    await this.codeStore.saveArtifact(artifact);
    const record: MicroAppRecord = {
      id: artifact.appId,
      title: artifact.manifest.title,
      createdAt: artifact.createdAt,
      runtimeKind: 'react-v1',
      activeVersionId: artifact.versionId,
      widget: artifact.manifest.widget,
      collectionCount: artifact.manifest.collections.length,
    };
    const next = [record, ...this.apps()];
    try {
      this.saveIndex(next);
    } catch (error) {
      await this.codeStore.deleteApp(artifact.appId);
      throw error;
    }
    this.apps.set(next);
    this.bumpRevision();
    return record;
  }

  async getCodeArtifact(id: string): Promise<CodeAppArtifact | null> {
    const app = this.getApp(id);
    if (app?.runtimeKind !== 'react-v1' || !app.activeVersionId) return null;
    return this.codeStore.getArtifact(id, app.activeVersionId);
  }

  async installCodeVersion(id: string, artifact: CodeAppArtifact): Promise<void> {
    const app = this.getApp(id);
    if (app?.runtimeKind !== 'react-v1' || artifact.appId !== id) throw new Error('Code app not found.');
    validateManifest(artifact.manifest);
    const previous = await this.getCodeArtifact(id);
    if (!previous) throw new Error('Current working version is unavailable.');
    if (JSON.stringify(artifact.manifest.capabilities ?? []) !== JSON.stringify(previous.manifest.capabilities ?? [])) {
      throw new Error('Changing app capabilities requires a separate permission grant.');
    }
    for (const oldCollection of previous.manifest.collections) {
      const next = artifact.manifest.collections.find((item) => item.name === oldCollection.name);
      if (!next) throw new Error('Update would remove an existing data collection.');
      if (Object.keys(next.fields).length !== Object.keys(oldCollection.fields).length) {
        throw new Error('Data schema changes require a migration. The previous app was kept.');
      }
      for (const [name, type] of Object.entries(oldCollection.fields)) {
        if (next.fields[name] !== type) throw new Error('Data schema changes require a migration. The previous app was kept.');
      }
    }
    if (artifact.manifest.collections.some((item) =>
      !previous.manifest.collections.some((old) => old.name === item.name))) {
      throw new Error('New data collections require a separate permission grant.');
    }
    await this.codeStore.saveArtifact(artifact);
    this.setActiveVersion(id, artifact.versionId, artifact.manifest.title, artifact.manifest.widget, artifact.manifest.collections.length);
  }

  async activateCodeVersion(id: string, versionId: string): Promise<void> {
    const app = this.getApp(id);
    if (app?.runtimeKind !== 'react-v1') throw new Error('Code app not found.');
    const artifact = await this.codeStore.getArtifact(id, versionId);
    if (!artifact) throw new Error('Saved version not found.');
    this.setActiveVersion(id, versionId, artifact.manifest.title, artifact.manifest.widget, artifact.manifest.collections.length);
  }

  async restorePreviousCodeVersion(id: string): Promise<void> {
    const app = this.getApp(id);
    if (app?.runtimeKind !== 'react-v1' || !app.activeVersionId) throw new Error('Code app not found.');
    const versions = (await this.codeStore.listArtifacts(id)).sort((a, b) => a.createdAt - b.createdAt);
    const current = versions.findIndex((item) => item.versionId === app.activeVersionId);
    if (current < 1) throw new Error('No previous version is available.');
    await this.activateCodeVersion(id, versions[current - 1].versionId);
  }

  private setActiveVersion(id: string, versionId: string, title: string, widget: CodeAppArtifact['manifest']['widget'], collectionCount: number): void {
    const next = this.apps().map((app) =>
      app.id === id ? { ...app, activeVersionId: versionId, title, widget, collectionCount } : app);
    this.saveIndex(next);
    this.apps.set(next);
    this.bumpRevision();
  }

  getLayout(id: string): UINode | null {
    return this.runtimeStorage.loadLayout(this.runtimeIdFor(id));
  }

  async deleteApp(id: string): Promise<void> {
    const app = this.getApp(id);
    if (!app) return;
    const previous = this.apps();
    const next = this.apps().filter((app) => app.id !== id);
    this.saveIndex(next);
    try {
      if (app.runtimeKind === 'react-v1') {
        await this.codeStore.deleteApp(id);
      } else {
        this.runtimeStorage.clearRuntime(this.runtimeIdFor(id));
      }
    } catch (error) {
      this.saveIndex(previous);
      throw error;
    }
    this.apps.set(next);
    this.bumpRevision();
  }

  reorderApps(idsInOrder: string[]): void {
    const byId = new Map(this.apps().map((app) => [app.id, app]));
    const next = [...new Set(idsInOrder)]
      .map((id) => byId.get(id))
      .filter((app): app is MicroAppRecord => Boolean(app));
    next.push(...this.apps().filter(app => !next.some(item => item.id === app.id)));
    this.saveIndex(next);
    this.apps.set(next);
    this.bumpRevision();
  }

  updateAppLayout(id: string, layout: UINode): void {
    const app = this.getApp(id);
    if (!app) {
      return;
    }
    this.runtimeStorage.saveLayout(this.runtimeIdFor(id), layout);
    this.bumpRevision();
  }

  updateAppTitle(id: string, title: string): void {
    const normalized = title.trim();
    if (!normalized) {
      return;
    }
    const next = this.apps().map((app) => (app.id === id ? { ...app, title: normalized } : app));
    this.apps.set(next);
    this.saveIndex(next);
    this.bumpRevision();
  }

  runtimeIdFor(id: string): string {
    return `micro-app:${id}`;
  }

  private saveIndex(apps: MicroAppRecord[]): void {
    localStorage.setItem(INDEX_KEY, JSON.stringify(apps));
  }

  private loadIndex(): MicroAppRecord[] {
    try {
      const raw = localStorage.getItem(INDEX_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw) as MicroAppRecord[];
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.filter((item) => item && typeof item.id === 'string');
    } catch {
      return [];
    }
  }

  private bumpRevision(): void {
    this.revision.update((value) => value + 1);
  }
}
