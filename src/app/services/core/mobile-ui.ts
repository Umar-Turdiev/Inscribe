import { Injectable, signal } from '@angular/core';

export type EditingSurface = 'app' | 'widget';
interface EditingSubject { appId: string; surface: EditingSurface; updatedAt: number }
const SUBJECT_KEY = 'inscribe.chat.editing-subject';

function readSubject(): EditingSubject | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(SUBJECT_KEY) || 'null');
    return value && typeof value.appId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value.appId) &&
      ['app', 'widget'].includes(value.surface) && Number.isFinite(value.updatedAt) && value.updatedAt <= Date.now() + 60_000 && Date.now() - value.updatedAt < 4 * 60 * 60 * 1000
      ? value : null;
  } catch { return null; }
}

@Injectable({ providedIn: 'root' })
export class MobileUiService {
  readonly assistantOpen = signal(false);
  readonly sourcesOpen = signal(false);
  readonly arranging = signal(false);
  readonly scopedAppId = signal<string | null>(null);
  readonly suggestedPrompt = signal('');
  readonly editingSubject = signal<EditingSubject | null>(readSubject());

  rememberApp(appId: string, surface: EditingSurface): void {
    const value = { appId, surface, updatedAt: Date.now() };
    this.editingSubject.set(value);
    this.scopedAppId.set(appId);
    try { sessionStorage.setItem(SUBJECT_KEY, JSON.stringify(value)); } catch { /* Memory context still works. */ }
  }

  clearEditingSubject(): void {
    this.editingSubject.set(null);
    this.scopedAppId.set(null);
    try { sessionStorage.removeItem(SUBJECT_KEY); } catch { /* Storage may be unavailable. */ }
  }

  openAssistant(appId: string | null = null, prompt = ''): void {
    if (appId && this.editingSubject()?.appId !== appId) this.rememberApp(appId, 'app');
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
