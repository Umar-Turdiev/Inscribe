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
  protected evidence() { return this.builder.sourceEvidence?.() ?? []; }

  protected tokens(value: number | null | undefined): string {
    return typeof value === 'number' ? value.toLocaleString('en-US') : 'Unavailable';
  }

  protected usageComplete(): boolean {
    return this.builder.debug().usageRequests === this.builder.debug().generationAttempts;
  }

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
    if (this.builder.status().phase !== 'building' && this.builder.debug().generationAttempts > 0) {
      const usage = this.builder.debug();
      lines.push('', `Input tokens: ${this.tokens(usage.promptTokens)}`,
        `Output tokens: ${this.tokens(usage.outputTokens)}`);
      if (usage.thinkingTokens) lines.push(`Includes ${this.tokens(usage.thinkingTokens)} thinking tokens.`);
      if (usage.cachedTokens) lines.push(`Cached input tokens: ${this.tokens(usage.cachedTokens)}`);
      if (!this.usageComplete()) lines.push('Partial totals: usage was not returned for every request.');
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.copied.set(false);
    }
  }
}
