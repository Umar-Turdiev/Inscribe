import { Injectable, signal } from '@angular/core';
import { MicroAppRecord } from '../../models/micro-app';
import { UINode } from '../../models/ui-node';
import { UiRuntimeStorageService } from './ui-runtime-storage.service';

const INDEX_KEY = 'intentos.micro-apps.index';

@Injectable({
  providedIn: 'root',
})
export class MicroAppRegistryService {
  readonly apps = signal<MicroAppRecord[]>([]);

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
    return record;
  }

  getApp(id: string): MicroAppRecord | null {
    return this.apps().find((app) => app.id === id) ?? null;
  }

  getLayout(id: string): UINode | null {
    return this.runtimeStorage.loadLayout(this.runtimeIdFor(id));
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
}
