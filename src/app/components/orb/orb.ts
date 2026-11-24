import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { NgxOrbComponent } from '@omnedia/ngx-orb';

import { AppBuilderService } from '../../services/core/app-builder';
import { ContextItem, ContextService } from '../../services/core/context';

interface OrbBubble extends ContextItem {
  phase: number;
  jitterDuration: number;
  jitterDelay: number;
  jitterX: number;
  jitterY: number;
  jitterTilt: number;
}

@Component({
  selector: 'app-orb',
  imports: [NgxOrbComponent],
  templateUrl: './orb.html',
  styleUrl: './orb.scss',
})
export class Orb {
  private readonly destroyRef = inject(DestroyRef);
  private readonly context = inject(ContextService);
  private readonly appBuilder = inject(AppBuilderService);

  protected isDragging = false;
  protected isBuilding = false;
  protected orbitSpin = signal(0);
  protected readonly buildStatus = this.appBuilder.status;
  protected readonly buildDebug = this.appBuilder.debug;
  protected readonly buildDebugText = computed(() => {
    const debug = this.buildDebug();
    const chunks: string[] = [];
    if (debug.generationAttempts) chunks.push(`Generation attempts: ${debug.generationAttempts}`);
    if (debug.elapsedMs) chunks.push(`Elapsed: ${debug.elapsedMs} ms`);
    if (debug.promptTokens !== null) chunks.push(`Prompt tokens: ${debug.promptTokens}`);
    if (debug.outputTokens !== null) chunks.push(`Output tokens: ${debug.outputTokens}`);
    if (debug.validationError) {
      chunks.push(`VALIDATION ERROR:\n${debug.validationError}`);
    }
    if (debug.diagnostics.length) chunks.push(`DIAGNOSTICS:\n${debug.diagnostics.join('\n')}`);
    return chunks.join('\n\n');
  });
  protected readonly bubbles = computed<OrbBubble[]>(() => {
    const items = this.context.items();
    const total = items.length;
    return items.map((item, index) => this.toBubble(item, index, total));
  });

  private dragDepth = 0;
  private orbitFrame = 0;
  private readonly orbitCycleMs = 18000;

  constructor() {
    this.startOrbitClock();
    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(this.orbitFrame);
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
      this.context.addFiles(files);
    }
  }

  protected onFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.context.addFiles(input.files);
      input.value = '';
    }
  }

  protected removeBubble(id: string, event: Event): void {
    if (this.isBuilding) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.context.removeItem(id);
  }

  protected async onBuildApp(): Promise<void> {
    if (this.isBuilding || this.bubbles().length === 0) {
      return;
    }

    this.isBuilding = true;
    this.appBuilder.status.set({ phase: 'building', message: 'Absorbing context...' });

    try {
      await this.delay(800);
      await this.appBuilder.buildFromContext();
      this.context.clear();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to build app.';
      this.appBuilder.status.set({ phase: 'error', message });
    } finally {
      this.isBuilding = false;
    }
  }

  protected orbitRadius(): number {
    const count = this.bubbles().length;
    if (count <= 1) {
      return 138;
    }
    return Math.min(246, 138 + (count - 1) * 14);
  }

  private toBubble(item: ContextItem, index: number, total: number): OrbBubble {
    const phase = total <= 1 ? 0 : (360 / total) * index;
    return {
      ...item,
      phase,
      jitterDuration: 2.8 + (item.seed % 5) * 0.42,
      jitterDelay: -0.22 * (item.seed % 7),
      jitterX: 2 + (item.seed % 3),
      jitterY: 2 + ((item.seed + 1) % 3),
      jitterTilt: 1 + (item.seed % 2) * 0.6,
    };
  }

  private startOrbitClock(): void {
    const tick = (now: number) => {
      const progress = (now % this.orbitCycleMs) / this.orbitCycleMs;
      this.orbitSpin.set(progress * 360);
      this.orbitFrame = requestAnimationFrame(tick);
    };
    this.orbitFrame = requestAnimationFrame(tick);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }
}
