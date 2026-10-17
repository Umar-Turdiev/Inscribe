import { Component, inject, signal } from '@angular/core';
import { AppBuilderService, BuildEvent } from '../../services/core/app-builder';

@Component({
  selector: 'app-build-activity',
  templateUrl: './build-activity.html',
  styleUrl: './build-activity.scss',
})
export class BuildActivity {
  protected readonly builder = inject(AppBuilderService);
  protected readonly copied = signal(false);

  protected elapsed(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  protected async copyLog(): Promise<void> {
    const lines = [
      `Build: ${this.builder.status().message}`,
      ...this.builder.events().map((event: BuildEvent) =>
        `[+${this.elapsed(event.elapsedMs)}] ${event.label}${event.detail ? ` — ${event.detail}` : ''}`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.copied.set(false);
    }
  }
}
