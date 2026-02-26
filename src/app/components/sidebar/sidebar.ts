import { Component, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { GeminiService, GeminiTurn } from '../../services/core/gemini';
import { ContextService } from '../../services/core/context';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';
import { UINode } from '../../models/ui-node';
import { RUNTIME_SYSTEM_PROMPT } from '../../services/core/runtime-system-prompt';
import { AppBuilderService } from '../../services/core/app-builder';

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

interface RoutedAssistantResponse {
  mode: 'chat' | 'intake_follow_up' | 'intake_summary' | 'app_update';
  message: string;
  summary?: string;
  layout?: UINode;
  appTitle?: string;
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

const ROUTER_SYSTEM_PROMPT = `
You are the route-aware assistant for IntentOS.
Today is ${TODAY_ISO}.

You must decide intent type and return STRICT JSON only:
{"mode":"chat","message":"..."}
{"mode":"intake_follow_up","message":"..."}
{"mode":"intake_summary","message":"...","summary":"..."}
{"mode":"app_update","message":"...","layout":{...full UINode...}}
{"mode":"app_update","message":"...","appTitle":"...","layout":{...full UINode...}}

Mode rules:
- Use "chat" for normal Q&A or clarification that does not require saving app JSON.
- Use "intake_follow_up" on lobby only when requirements are truly missing.
- Use "intake_summary" on lobby when intent is clear enough to build.
- Use "app_update" only when current view is /app/:id and user asks to modify app UI/behavior/content.
- Questions like "why did you...", "what happened...", "what app is this...", or "explain..." are ALWAYS "chat" unless the user explicitly asks to change/update/edit.

Hard constraints:
- Never output markdown.
- Never output raw JSON layout as chat text.
- If mode is "app_update", layout must be a full valid UINode tree (not patch).
- If mode is not "app_update", do not include layout.
- If user asks "what app am I viewing", return mode "chat" and answer from provided app title.

For intake_summary:
- Summary must include goal, key entities, key actions, layout hints, and data fields.
- If date year is missing, infer next upcoming date and state assumption.
- Year inference rule is strict:
  - If month/day has not passed yet this year, use current year.
  - If month/day already passed this year, use next year.
  - Example with today 2026-02-26: "March 30" => 2026-03-30.

For app_update:
- Use the runtime schema/rules provided in the prompt context.
- Preserve existing app behavior unless change request says otherwise.
- Apply requested changes directly and return updated full layout.
- If user asks to rename the app, include "appTitle" with the new app title.
- Do not guess additional changes beyond the user's request.
- Never use unsupported props/values.
- If user asks for unsupported capability (example: a color not in allowed tones/fills), return mode "chat" and explain it is unsupported, then offer valid options from the runtime spec.
- Do not silently substitute unsupported requests.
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
  private readonly router = inject(Router);
  private readonly registry = inject(MicroAppRegistryService);
  private readonly appBuilder = inject(AppBuilderService);
  @ViewChild('messagesPane') private messagesPane?: ElementRef<HTMLElement>;
  private followUpCount = 0;

  protected readonly draft = signal('');
  protected readonly isSending = signal(false);
  protected readonly activity = signal('');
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

    const currentAppId = this.currentAppId();
    this.handleRoutedTurn(text, history, currentAppId);
  }

  protected onComposerKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.shiftKey) {
      return;
    }
    event.preventDefault();
    this.send();
  }

  private handleRoutedTurn(text: string, history: GeminiTurn[], appId: string | null): void {
    const app = appId ? this.registry.getApp(appId) : null;
    const layout = appId ? this.registry.getLayout(appId) : null;
    const currentView = appId ? `/app/${appId}` : '/';

    this.activity.set(appId ? 'Thinking about current app...' : 'Analyzing intent...');

    const inferredDateHint = this.buildInferredDateHint(text);
    const prompt = `
Current view: ${currentView}
Current app title: ${app?.title ?? 'N/A'}
User message:
${text}

${inferredDateHint}

${layout ? `Current app JSON:\n${JSON.stringify(layout, null, 2)}\n` : ''}
Runtime rules (for app_update mode only):
${RUNTIME_SYSTEM_PROMPT}
`.trim();

    this.gemini
      .generateText({
        prompt,
        mode: 'chat',
        history,
        systemInstruction: ROUTER_SYSTEM_PROMPT,
        temperature: 0.2,
        topP: 0.9,
        maxOutputTokens: 4000,
        responseMimeType: 'application/json',
      })
      .subscribe({
        next: async (raw) => {
          const routed = this.parseRoutedResponse(raw);
          if (!routed) {
            console.error('[Sidebar] Invalid routed payload:', raw);
            await this.streamAssistantMessage('I could not parse the assistant response. Please retry.');
            return;
          }

          if (routed.mode === 'intake_follow_up') {
            await this.streamAssistantMessage(routed.message);
            if (this.followUpCount >= 1) {
              await this.forceSummaryFromHistory();
            } else {
              this.followUpCount += 1;
            }
            return;
          }

          if (routed.mode === 'intake_summary') {
            await this.streamAssistantMessage(routed.message);
            if (!routed.summary) {
              await this.streamAssistantMessage('Summary was missing. Please retry.');
              return;
            }
            this.followUpCount = 0;
            this.context.addIntent(routed.summary);
            await this.streamAssistantMessage(routed.summary, true);
            return;
          }

          if (routed.mode === 'chat') {
            await this.streamAssistantMessage(routed.message);
            return;
          }

          if (routed.mode === 'app_update') {
            if (!appId) {
              if (routed.layout) {
                const newTitle =
                  (typeof routed.appTitle === 'string' && routed.appTitle.trim()) ||
                  this.deriveTitleFromText(text);
                const record = this.registry.createApp(newTitle, routed.layout);
                await this.router.navigate(['/app', record.id]);
                await this.streamAssistantMessage('Created a new app from your request.');
                return;
              }
              if (this.looksLikeBuildRequest(text)) {
                await this.streamAssistantMessage('Preparing summary and building a new app...');
                this.context.addIntent(text);
                await this.appBuilder.buildFromContext();
                await this.streamAssistantMessage('Built a new app from your request.');
                return;
              }
              await this.streamAssistantMessage(
                'No open app to update. Ask me to build a new app, or open one and request edits.',
              );
              return;
            }
            if (!routed.layout) {
              if (this.looksLikeBuildRequest(text)) {
                await this.streamAssistantMessage('Preparing summary and building a new app...');
                this.context.addIntent(text);
                await this.appBuilder.buildFromContext();
                await this.streamAssistantMessage('Built a new app from your request.');
                return;
              }
              await this.streamAssistantMessage('No app update was applied.');
              return;
            }
            let candidateLayout: UINode = routed.layout;
            let candidateTitle: string | undefined = routed.appTitle;
            let candidateMessage = routed.message;
            let validationError = this.validateLayout(candidateLayout);
            if (validationError) {
              const retry = await this.retryForConcreteChange(text, history, appId, layout);
              if (!retry || !retry.layout) {
                await this.streamAssistantMessage(`Update rejected: ${validationError}`);
                return;
              }
              candidateLayout = retry.layout;
              candidateTitle = retry.appTitle;
              candidateMessage = retry.message;
              validationError = this.validateLayout(candidateLayout);
              if (validationError) {
                await this.streamAssistantMessage(`Update rejected: ${validationError}`);
                return;
              }
            }

            const previousLayout = this.registry.getLayout(appId);
            const layoutChanged =
              JSON.stringify(previousLayout ?? null) !== JSON.stringify(candidateLayout ?? null);
            const titleChanged =
              typeof candidateTitle === 'string' &&
              candidateTitle.trim().length > 0 &&
              candidateTitle.trim() !== (this.registry.getApp(appId)?.title ?? '');

            if (!layoutChanged && !titleChanged) {
              const retry = await this.retryForConcreteChange(text, history, appId, layout);
              if (!retry || !retry.layout) {
                await this.streamAssistantMessage(
                  'No actual app changes were detected in the update payload. I did not apply anything.',
                );
                return;
              }
              const retryValidationError = this.validateLayout(retry.layout);
              if (retryValidationError) {
                await this.streamAssistantMessage(`Update rejected: ${retryValidationError}`);
                return;
              }
              const retryLayoutChanged =
                JSON.stringify(previousLayout ?? null) !== JSON.stringify(retry.layout ?? null);
              const retryTitleChanged =
                typeof retry.appTitle === 'string' &&
                retry.appTitle.trim().length > 0 &&
                retry.appTitle.trim() !== (this.registry.getApp(appId)?.title ?? '');
              if (!retryLayoutChanged && !retryTitleChanged) {
                await this.streamAssistantMessage(
                  'No actual app changes were detected in the update payload. I did not apply anything.',
                );
                return;
              }
              candidateLayout = retry.layout;
              candidateTitle = retry.appTitle;
              candidateMessage = retry.message;
            }

            this.activity.set('Applying update...');
            this.registry.updateAppLayout(appId, candidateLayout);
            if (typeof candidateTitle === 'string' && candidateTitle.trim().length > 0) {
              this.registry.updateAppTitle(appId, candidateTitle.trim());
            }
            await this.streamAssistantMessage(candidateMessage || 'Updated current app.');
            await this.streamAssistantMessage('Applied update to current app.');
          }
        },
        error: (err: unknown) => {
          const message = err instanceof Error ? err.message : 'Failed to call Gemini.';
          this.error.set(message);
          this.activity.set('');
          this.isSending.set(false);
        },
        complete: () => {
          this.activity.set('');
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

  private parseRoutedResponse(raw: string): RoutedAssistantResponse | null {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }

    let cleaned = trimmed
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '');

    const parseObject = (candidate: string): RoutedAssistantResponse | null => {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;

      // Accept direct layout object for resilience as app_update.
      if (parsed && typeof parsed === 'object' && typeof parsed['type'] === 'string') {
        const nodeType = parsed['type'];
        if (['stack', 'card', 'label', 'textbox', 'button'].includes(nodeType)) {
          return {
            mode: 'app_update',
            message: 'Updated current app layout.',
            layout: parsed as unknown as UINode,
          };
        }
      }

      // Accept legacy/loose app_update payload shape:
      // { message, appTitle?, layout: { ...UINode } }
      if (
        parsed &&
        typeof parsed === 'object' &&
        typeof parsed['layout'] === 'object' &&
        parsed['layout'] !== null &&
        typeof (parsed['layout'] as Record<string, unknown>)['type'] === 'string'
      ) {
        return {
          mode: 'app_update',
          message:
            typeof parsed['message'] === 'string' && parsed['message'].trim()
              ? (parsed['message'] as string)
              : 'Updated current app layout.',
          layout: parsed['layout'] as UINode,
          appTitle: typeof parsed['appTitle'] === 'string' ? parsed['appTitle'] : undefined,
        };
      }

      const mode = parsed['mode'];
      const message = parsed['message'];
      if (typeof mode !== 'string' || typeof message !== 'string') {
        return null;
      }
      if (
        mode !== 'chat' &&
        mode !== 'intake_follow_up' &&
        mode !== 'intake_summary' &&
        mode !== 'app_update'
      ) {
        return null;
      }
      if (mode === 'intake_summary' && typeof parsed['summary'] !== 'string') {
        return null;
      }
      if (mode === 'app_update' && (!parsed['layout'] || typeof parsed['layout'] !== 'object')) {
        return null;
      }
      return {
        mode,
        message,
        summary: parsed['summary'] as string | undefined,
        layout: parsed['layout'] as UINode | undefined,
        appTitle: typeof parsed['appTitle'] === 'string' ? parsed['appTitle'] : undefined,
      };
    };

    try {
      return parseObject(cleaned);
    } catch {
      // Try to salvage JSON if model wrapped prose around it.
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace > 0 && lastBrace > firstBrace) {
        const sliced = cleaned.slice(firstBrace, lastBrace + 1);
        try {
          return parseObject(sliced);
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  private validateLayout(layout: UINode): string | null {
    const allowed = new Set(['stack', 'card', 'label', 'textbox', 'button']);
    const walk = (node: UINode): string | null => {
      if (!node || !allowed.has(node.type)) {
        return 'unsupported node type.';
      }
      if (node.children && !Array.isArray(node.children)) {
        return 'invalid children shape.';
      }
      if (node.type === 'card' && Array.isArray(node.children) && node.children.length > 1) {
        return 'card must have exactly one child.';
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          const error = walk(child);
          if (error) {
            return error;
          }
        }
      }
      return null;
    };
    return walk(layout);
  }

  private currentAppId(): string | null {
    const match = this.router.url.match(/^\/app\/([^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }

  private looksLikeBuildRequest(text: string): boolean {
    return /\b(build|create|make|generate)\b.*\b(app|micro\s*app|countdown|tracker|tool)\b/i.test(text);
  }

  private deriveTitleFromText(text: string): string {
    const compact = text
      .replace(/[\*\-:#]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!compact) {
      return 'Generated App';
    }
    return compact.length <= 30 ? compact : `${compact.slice(0, 30).trim()}...`;
  }

  private buildInferredDateHint(text: string): string {
    const monthMap: Record<string, number> = {
      january: 0,
      february: 1,
      march: 2,
      april: 3,
      may: 4,
      june: 5,
      july: 6,
      august: 7,
      september: 8,
      october: 9,
      november: 10,
      december: 11,
    };
    const match = text.match(
      /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?!\s*,?\s*\d{4})\b/i,
    );
    if (!match) {
      return '';
    }

    const monthName = match[1].toLowerCase();
    const day = Number(match[2]);
    const monthIndex = monthMap[monthName];
    if (!Number.isInteger(day) || day < 1 || day > 31 || monthIndex === undefined) {
      return '';
    }

    const now = new Date();
    const thisYear = now.getUTCFullYear();
    const candidate = new Date(Date.UTC(thisYear, monthIndex, day, 0, 0, 0));
    const chosenYear = candidate.getTime() >= Date.now() ? thisYear : thisYear + 1;
    const iso = new Date(Date.UTC(chosenYear, monthIndex, day, 0, 0, 0)).toISOString().replace('.000Z', 'Z');

    return `Date inference hint: user provided month/day without year. Use ${iso} for this request.`;
  }

  private async retryForConcreteChange(
    userRequest: string,
    history: GeminiTurn[],
    appId: string,
    currentLayout: UINode | null,
  ): Promise<RoutedAssistantResponse | null> {
    if (!currentLayout) {
      return null;
    }
    this.activity.set('Retrying update with strict diff...');

    const retryPrompt = `
Current view: /app/${appId}
User request:
${userRequest}

Current app JSON:
${JSON.stringify(currentLayout, null, 2)}

You MUST return mode "app_update" with a full updated layout.
The returned layout must include an actual change that satisfies the user request.
If request includes rename, include appTitle.
Do not return chat-only responses.

Runtime rules:
${RUNTIME_SYSTEM_PROMPT}
`.trim();

    try {
      const raw = await firstValueFrom(
        this.gemini.generateText({
          prompt: retryPrompt,
          mode: 'chat',
          history,
          systemInstruction: ROUTER_SYSTEM_PROMPT,
          temperature: 0.1,
          topP: 0.8,
          maxOutputTokens: 4000,
          responseMimeType: 'application/json',
        }),
      );
      const routed = this.parseRoutedResponse(raw);
      if (!routed || routed.mode !== 'app_update' || !routed.layout) {
        return null;
      }
      return routed;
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
