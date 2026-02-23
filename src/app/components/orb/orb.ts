import { Component, DestroyRef, inject, signal } from '@angular/core';

interface FileBubble {
  id: string;
  name: string;
  shortName: string;
  sizeLabel: string;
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
    this.destroyRef.onDestroy(() => cancelAnimationFrame(this.orbitFrame));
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
      return {
        id: `${file.name}-${file.lastModified}-${i}`,
        name: file.name,
        shortName: this.truncate(file.name, 16),
        sizeLabel: `${Math.max(1, Math.round(file.size / 1024))} KB`,
        phase: 0,
        jitterDuration: 2.8 + (i % 5) * 0.42,
        jitterDelay: -0.22 * (i % 7),
        jitterX: 2 + (i % 3),
        jitterY: 2 + ((i + 1) % 3),
        jitterTilt: 1 + (i % 2) * 0.6,
      };
    });

    this.bubbles = [...this.bubbles, ...next].slice(-10);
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

  private startOrbitClock(): void {
    const tick = (now: number) => {
      const progress = (now % this.orbitCycleMs) / this.orbitCycleMs;
      this.orbitSpin.set(progress * 360);
      this.orbitFrame = requestAnimationFrame(tick);
    };
    this.orbitFrame = requestAnimationFrame(tick);
  }
}
