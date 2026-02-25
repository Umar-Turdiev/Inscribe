import { Component, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { GeminiService, GeminiTurn } from '../../services/core/gemini';
import { ContextService } from '../../services/core/context';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  isSummary?: boolean;
}

interface IntakeResponse {
  type: 'follow_up' | 'summary';
  message: string;
  summary?: string;
}

const TODAY_ISO = new Date().toISOString().slice(0, 10);

const INTAKE_SYSTEM_PROMPT = `
You are an intent-intake assistant for a micro-app builder.
Today is ${TODAY_ISO}.

Your job:
1) Ask concise follow-up questions only if absolutely required.
2) When requirements are clear enough, output a summary that can be used to build the app.

Return STRICT JSON only. No markdown, no prose outside JSON.
Valid response shapes:
{"type":"follow_up","message":"<single question or short guidance>"}
{"type":"summary","message":"<short confirmation>","summary":"<clear structured requirement summary>"}

Rules:
- Keep messages short.
- Ask at most ONE follow-up question per conversation turn.
- Never repeat the same follow-up question.
- Summary must include: goal, key entities, key actions, preferred layout hints, and data fields.
- If user intent is mostly clear, prefer summary over more questions.
- For missing year in month/day dates, infer the next upcoming occurrence from today's date and state that assumption in summary.
`.trim();

@Component({
  selector: 'app-sidebar',
  imports: [],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
})
export class Sidebar {
  private readonly gemini = inject(GeminiService);
  private readonly context = inject(ContextService);
  @ViewChild('messagesPane') private messagesPane?: ElementRef<HTMLElement>;
  private followUpCount = 0;

  protected readonly draft = signal('');
  protected readonly isSending = signal(false);
  protected readonly error = signal('');
  protected readonly messages = signal<ChatMessage[]>([
    {
      id: 'boot',
      role: 'assistant',
      text: 'Describe the app you want. I will ask follow-ups, then create a summary for the orb.',
    },
  ]);

  protected onDraftInput(event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.draft.set(value);
  }

  protected send(): void {
    if (this.isSending()) {
      return;
    }

    const text = this.draft().trim();
    if (!text) {
      return;
    }

    this.draft.set('');
    this.error.set('');
    this.pushMessage('user', text);
    this.scrollToBottom();
    this.isSending.set(true);

    const history: GeminiTurn[] = this.messages().map((message) => ({
      role: message.role,
      text: message.text,
    }));

    this.gemini
      .generateText({
        prompt: text,
        mode: 'chat',
        history,
        systemInstruction: INTAKE_SYSTEM_PROMPT,
        temperature: 0.3,
        topP: 0.9,
        maxOutputTokens: 600,
      })
      .subscribe({
        next: async (raw) => {
          const parsed = this.parseIntakeResponse(raw);
          if (!parsed) {
            await this.streamAssistantMessage(raw || 'I could not parse that. Please try again.');
            return;
          }

          if (parsed.type === 'follow_up' && this.followUpCount >= 1) {
            await this.forceSummaryFromHistory();
            return;
          }

          await this.streamAssistantMessage(parsed.message);

          if (parsed.type === 'summary' && parsed.summary) {
            this.followUpCount = 0;
            this.context.addIntent(parsed.summary);
            await this.streamAssistantMessage(parsed.summary, true);
          } else if (parsed.type === 'follow_up') {
            this.followUpCount += 1;
          }
        },
        error: (err: unknown) => {
          const message = err instanceof Error ? err.message : 'Failed to call Gemini.';
          this.error.set(message);
          this.isSending.set(false);
        },
        complete: () => {
          this.isSending.set(false);
        },
      });
  }

  protected summarizeNow(): void {
    if (this.isSending()) {
      return;
    }
    this.draft.set('Please summarize my app requirements now.');
    this.send();
  }

  private pushMessage(role: 'user' | 'assistant', text: string, isSummary = false): void {
    const message: ChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      role,
      text,
      isSummary,
    };
    this.messages.update((current) => [...current, message]);
  }

  private async streamAssistantMessage(text: string, isSummary = false): Promise<void> {
    const content = text.trim();
    if (!content) {
      return;
    }
    const message: ChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      role: 'assistant',
      text: '',
      isSummary,
    };
    this.messages.update((current) => [...current, message]);
    this.scrollToBottom();

    const step = Math.max(1, Math.min(6, Math.floor(content.length / 90) || 1));
    for (let i = 0; i < content.length; i += step) {
      const nextText = content.slice(0, i + step);
      this.messages.update((current) =>
        current.map((entry) => (entry.id === message.id ? { ...entry, text: nextText } : entry)),
      );
      this.scrollToBottom();
      await this.delay(16);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  private scrollToBottom(): void {
    window.requestAnimationFrame(() => {
      const el = this.messagesPane?.nativeElement;
      if (!el) {
        return;
      }
      el.scrollTop = el.scrollHeight;
    });
  }

  private parseIntakeResponse(raw: string): IntakeResponse | null {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }

    const cleaned = trimmed
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '');

    try {
      const parsed = JSON.parse(cleaned) as Partial<IntakeResponse>;
      if (!parsed.type || !parsed.message) {
        return null;
      }
      if (parsed.type !== 'follow_up' && parsed.type !== 'summary') {
        return null;
      }
      if (parsed.type === 'summary' && !parsed.summary) {
        return null;
      }

      return {
        type: parsed.type,
        message: parsed.message,
        summary: parsed.summary,
      };
    } catch {
      return null;
    }
  }

  private async forceSummaryFromHistory(): Promise<void> {
    const historyText = this.messages()
      .map((message) => `${message.role.toUpperCase()}: ${message.text}`)
      .join('\n');

    const raw = await firstValueFrom(
      this.gemini.generateText({
        mode: 'chat',
        systemInstruction: `${INTAKE_SYSTEM_PROMPT}

Additional constraint for this call:
- You must return a summary now. Do not ask follow-up.`,
        prompt: `Summarize the app requirements from this conversation:\n${historyText}`,
        temperature: 0.2,
        topP: 0.9,
        maxOutputTokens: 700,
      }),
    );

    const parsed = this.parseIntakeResponse(raw ?? '');
    if (!parsed || parsed.type !== 'summary' || !parsed.summary) {
      await this.streamAssistantMessage(
        'I will proceed with assumptions and summarize now based on your latest request.',
      );
      return;
    }

    this.followUpCount = 0;
    await this.streamAssistantMessage(parsed.message);
    this.context.addIntent(parsed.summary);
    await this.streamAssistantMessage(parsed.summary, true);
  }
}
