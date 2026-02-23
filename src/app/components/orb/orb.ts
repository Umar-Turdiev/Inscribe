import { Component, DestroyRef, inject, signal } from '@angular/core';

interface FileBubble {
  id: string;
  kind: 'image' | 'video' | 'pdf' | 'csv' | 'doc' | 'docx' | 'pages' | 'txt' | 'other';
  name: string;
  shortName: string;
  sizeLabel: string;
  previewUrl: string | null;
  phase: number;
  jitterDuration: number;
  jitterDelay: number;
  jitterX: number;
  jitterY: number;
  jitterTilt: number;
}

@Component({
  selector: 'app-orb',
  imports: [],
  templateUrl: './orb.html',
  styleUrl: './orb.scss',
})
export class Orb {
  private readonly destroyRef = inject(DestroyRef);
  protected goal = '';
  protected isDragging = false;
  protected bubbles: FileBubble[] = [];
  protected orbitSpin = signal(0);
  private dragDepth = 0;
  private orbitFrame = 0;
  private readonly orbitCycleMs = 18000;

  constructor() {
    this.startOrbitClock();
    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(this.orbitFrame);
      this.revokePreviewUrls(this.bubbles);
    });
  }

  protected onDragEnter(event: DragEvent): void {
    event.preventDefault();
    this.dragDepth += 1;
    this.isDragging = true;
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging = true;
  }

  protected onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) {
      this.isDragging = false;
    }
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragDepth = 0;
    this.isDragging = false;

    const files = event.dataTransfer?.files;
    if (files?.length) {
      this.processDropEvent(files);
    }
  }

  protected onFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.processDropEvent(input.files);
      input.value = '';
    }
  }

  protected trackBubble(_: number, bubble: FileBubble): string {
    return bubble.id;
  }

  protected removeBubble(id: string, event: Event): void {
    event.preventDefault();
    event.stopPropagation();

    const target = this.bubbles.find((bubble) => bubble.id === id);
    if (!target) {
      return;
    }

    this.revokePreviewUrls([target]);
    this.bubbles = this.bubbles.filter((bubble) => bubble.id !== id);
    this.rebalancePhases();
  }

  protected orbitRadius(): number {
    const count = this.bubbles.length;
    if (count <= 1) {
      return 138;
    }
    return Math.min(246, 138 + (count - 1) * 14);
  }

  private processDropEvent(fileList: FileList): void {
    this.addFiles(fileList);
    this.rebalancePhases();
  }

  private addFiles(fileList: FileList): void {
    const incoming = Array.from(fileList).slice(0, 8);
    const baseLength = this.bubbles.length;

    const next = incoming.map((file, index) => {
      const i = baseLength + index;
      const kind = this.resolveKind(file);
      return {
        id: `${file.name}-${file.lastModified}-${i}`,
        kind,
        name: file.name,
        shortName: this.truncate(file.name, 16),
        sizeLabel: this.formatSize(file.size),
        previewUrl: this.createPreviewUrl(file, kind),
        phase: 0,
        jitterDuration: 2.8 + (i % 5) * 0.42,
        jitterDelay: -0.22 * (i % 7),
        jitterX: 2 + (i % 3),
        jitterY: 2 + ((i + 1) % 3),
        jitterTilt: 1 + (i % 2) * 0.6,
      };
    });

    const merged = [...this.bubbles, ...next];
    const kept = merged.slice(-10);
    const keptIds = new Set(kept.map((bubble) => bubble.id));
    const removed = merged.filter((bubble) => !keptIds.has(bubble.id));
    this.revokePreviewUrls(removed);
    this.bubbles = kept;
  }

  private rebalancePhases(): void {
    const total = this.bubbles.length;
    if (total <= 1) {
      this.bubbles = this.bubbles.map((bubble) => ({ ...bubble, phase: 0 }));
      return;
    }

    this.bubbles = this.bubbles.map((bubble, index) => ({
      ...bubble,
      phase: (360 / total) * index,
    }));
  }

  private truncate(name: string, maxLength: number): string {
    if (name.length <= maxLength) {
      return name;
    }
    return `${name.slice(0, maxLength - 1)}…`;
  }

  private resolveKind(file: File): FileBubble['kind'] {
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

  private createPreviewUrl(file: File, kind: FileBubble['kind']): string | null {
    if (kind === 'image' || kind === 'video') {
      return URL.createObjectURL(file);
    }
    return null;
  }

  private revokePreviewUrls(items: FileBubble[]): void {
    for (const item of items) {
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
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

  private startOrbitClock(): void {
    const tick = (now: number) => {
      const progress = (now % this.orbitCycleMs) / this.orbitCycleMs;
      this.orbitSpin.set(progress * 360);
      this.orbitFrame = requestAnimationFrame(tick);
    };
    this.orbitFrame = requestAnimationFrame(tick);
  }
}
