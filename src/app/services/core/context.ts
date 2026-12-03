import { Injectable, Optional } from '@angular/core';
import { signal } from '@angular/core';
import { RetrievalService, ContextScope } from './retrieval';
import { BuildLayout, safeBuildLayout } from './build-layout';

export type ContextItemKind = 'file' | 'intent';

export type ContextFileKind =
  | 'image'
  | 'video'
  | 'pdf'
  | 'csv'
  | 'doc'
  | 'pages'
  | 'txt'
  | 'other';

export interface ContextItem {
  id: string;
  kind: ContextItemKind;
  name: string;
  shortName: string;
  createdAt: number;
  previewUrl: string | null;
  fileKind?: ContextFileKind;
  sizeLabel?: string;
  text?: string;
  seed: number;
  blueprint?: BuildLayout;
  preparedAppId?: string;
  request?: string;
}

@Injectable({
  providedIn: 'root',
})
export class ContextService {
  constructor(@Optional() private readonly retrieval: RetrievalService | null = null) {}
  private readonly maxItems = 10;
  readonly items = signal<ContextItem[]>([]);

  addFiles(fileList: FileList | File[], target?: { scope: ContextScope; appId?: string }): void {
    const incoming = Array.from(fileList).slice(0, 8);
    const now = Date.now();
    const next = incoming.map((file, index) => this.toFileItem(file, now + index));
    this.pushItems(next);
    next.forEach((item, index) => { void (target ? this.retrieval?.ingestFile(incoming[index], item.id, target) : this.retrieval?.ingestFile(incoming[index], item.id)); });
  }

  addIntent(text: string, blueprint?: unknown, prepared?: { id: string; request: string }): void {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }

    const stamp = Date.now();
    const item: ContextItem = {
      id: `intent-${stamp}`,
      kind: 'intent',
      name: 'Intent Summary',
      shortName: 'Intent Summary',
      createdAt: stamp,
      previewUrl: null,
      text: trimmed,
      seed: stamp % 997,
    };

    if (prepared?.id === 'parking-timer') { item.preparedAppId = prepared.id; item.request = prepared.request; }
    const plan = safeBuildLayout(blueprint);
    if (plan) item.blueprint = plan;
    this.pushItems([item]);
  }

  removeItem(id: string): void {
    const found = this.items().find((item) => item.id === id);
    if (found?.previewUrl) {
      URL.revokeObjectURL(found.previewUrl);
    }
    this.items.update((current) => current.filter((item) => item.id !== id));
    if (found?.kind === 'file') this.releaseFile(id);
  }

  clear(): void {
    for (const item of this.items()) if (item.kind === 'file') this.releaseFile(item.id);
    this.revokePreviews(this.items());
    this.items.set([]);
  }

  private pushItems(nextItems: ContextItem[]): void {
    const merged = [...this.items(), ...nextItems];
    const kept = merged.slice(-this.maxItems);
    const keptIds = new Set(kept.map((item) => item.id));
    const removed = merged.filter((item) => !keptIds.has(item.id));
    this.revokePreviews(removed);
    for (const item of removed) if (item.kind === 'file') this.releaseFile(item.id);
    this.items.set(kept);
  }

  private releaseFile(id: string): void {
    const source = this.retrieval?.sources().find(source => source.id === id);
    if (!source || source.scope === 'session') void this.retrieval?.removeSource(id);
  }

  private revokePreviews(items: ContextItem[]): void {
    for (const item of items) {
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
  }

  private toFileItem(file: File, stamp: number): ContextItem {
    const fileKind = this.resolveFileKind(file);
    return {
      id: `${file.name}-${file.lastModified}-${stamp}`,
      kind: 'file',
      name: file.name,
      shortName: this.truncate(file.name, 16),
      createdAt: stamp,
      previewUrl: this.createPreviewUrl(file, fileKind),
      fileKind,
      sizeLabel: this.formatSize(file.size),
      seed: stamp % 997,
    };
  }

  private resolveFileKind(file: File): ContextFileKind {
    const type = file.type.toLowerCase();
    const lowerName = file.name.toLowerCase();
    if (type.startsWith('image/')) {
      return 'image';
    }
    if (type.startsWith('video/')) {
      return 'video';
    }
    if (type === 'application/pdf' || lowerName.endsWith('.pdf')) {
      return 'pdf';
    }
    if (type === 'text/csv' || type === 'application/vnd.ms-excel' || lowerName.endsWith('.csv')) {
      return 'csv';
    }
    if (
      type === 'application/msword' ||
      type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.doc') ||
      lowerName.endsWith('.docx')
    ) {
      return 'doc';
    }
    if (lowerName.endsWith('.pages')) {
      return 'pages';
    }
    if (type === 'text/plain' || lowerName.endsWith('.txt')) {
      return 'txt';
    }
    return 'other';
  }

  private createPreviewUrl(file: File, fileKind: ContextFileKind): string | null {
    if (fileKind === 'image' || fileKind === 'video') {
      return URL.createObjectURL(file);
    }
    return null;
  }

  private formatSize(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`;
    }

    const kb = bytes / 1024;
    if (kb < 1024) {
      return `${Math.max(1, Math.round(kb))} KB`;
    }

    const mb = kb / 1024;
    if (mb < 1024) {
      return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
    }

    const gb = mb / 1024;
    return `${gb.toFixed(gb >= 100 ? 0 : 1)} GB`;
  }

  private truncate(name: string, maxLength: number): string {
    if (name.length <= maxLength) {
      return name;
    }
    return `${name.slice(0, maxLength - 1)}…`;
  }
}
