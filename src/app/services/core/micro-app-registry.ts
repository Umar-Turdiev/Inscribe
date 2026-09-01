import { Injectable, signal } from '@angular/core';
import { MicroAppRecord } from '../../models/micro-app';
import { UINode } from '../../models/ui-node';
import { UiRuntimeStorageService } from './ui-runtime-storage.service';

const INDEX_KEY = 'inscribe.micro-apps.index';

@Injectable({
  providedIn: 'root',
})
export class MicroAppRegistryService {
  readonly apps = signal<MicroAppRecord[]>([]);
  readonly revision = signal(0);

  constructor(private readonly runtimeStorage: UiRuntimeStorageService) {
    this.apps.set(this.loadIndex());
  }

  createApp(title: string, layout: UINode): MicroAppRecord {
    const now = Date.now();
    const record: MicroAppRecord = {
      id: `app-${now.toString(36)}`,
      title: title.trim() || 'Untitled App',
      createdAt: now,
    };

    const next = [record, ...this.apps()].slice(0, 18);
    this.apps.set(next);
    this.saveIndex(next);

    const runtimeId = this.runtimeIdFor(record.id);
    this.runtimeStorage.saveLayout(runtimeId, layout);
    this.runtimeStorage.clearState(runtimeId);
    this.bumpRevision();
    return record;
  }

  getApp(id: string): MicroAppRecord | null {
    return this.apps().find((app) => app.id === id) ?? null;
  }

  getLayout(id: string): UINode | null {
    return this.runtimeStorage.loadLayout(this.runtimeIdFor(id));
  }

  deleteApp(id: string): void {
    const next = this.apps().filter((app) => app.id !== id);
    this.apps.set(next);
    this.saveIndex(next);
    this.runtimeStorage.clearRuntime(this.runtimeIdFor(id));
    this.bumpRevision();
  }

  reorderApps(idsInOrder: string[]): void {
    const byId = new Map(this.apps().map((app) => [app.id, app]));
    const next = idsInOrder
      .map((id) => byId.get(id))
      .filter((app): app is MicroAppRecord => Boolean(app));
    this.apps.set(next);
    this.saveIndex(next);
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
    try {
      localStorage.setItem(INDEX_KEY, JSON.stringify(apps));
    } catch {
      // Ignore storage failures for MVP.
    }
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
