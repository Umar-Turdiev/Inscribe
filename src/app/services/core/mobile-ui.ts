import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MobileUiService {
  readonly assistantOpen = signal(false);
  readonly sourcesOpen = signal(false);
  readonly arranging = signal(false);
  readonly scopedAppId = signal<string | null>(null);
  readonly suggestedPrompt = signal('');

  openAssistant(appId: string | null = null, prompt = ''): void {
    this.scopedAppId.set(appId);
    this.suggestedPrompt.set(prompt);
    this.sourcesOpen.set(false);
    this.assistantOpen.set(true);
  }

  closeAssistant(): void {
    this.assistantOpen.set(false);
  }

  consumeSuggestedPrompt(): string {
    const prompt = this.suggestedPrompt();
    this.suggestedPrompt.set('');
    return prompt;
  }

  openSources(): void {
    this.closeAssistant();
    this.sourcesOpen.set(true);
  }

  closeSources(): void {
    this.sourcesOpen.set(false);
  }
}
