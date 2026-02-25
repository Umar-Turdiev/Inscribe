import { Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { UINode } from '../../models/ui-node';
import { ContextService } from './context';
import { GeminiService } from './gemini';
import { MicroAppRegistryService } from './micro-app-registry';
import { RUNTIME_SYSTEM_PROMPT } from './runtime-system-prompt';

export interface BuildStatus {
  phase: 'idle' | 'building' | 'done' | 'error';
  message: string;
}

export interface BuildDebug {
  rawResponse: string;
  cleanedJson: string;
  parsedLayout: unknown | null;
  validationError: string | null;
  invalidNode: unknown | null;
}

@Injectable({
  providedIn: 'root',
})
export class AppBuilderService {
  readonly status = signal<BuildStatus>({ phase: 'idle', message: '' });
  readonly debug = signal<BuildDebug>({
    rawResponse: '',
    cleanedJson: '',
    parsedLayout: null,
    validationError: null,
    invalidNode: null,
  });

  constructor(
    private readonly context: ContextService,
    private readonly gemini: GeminiService,
    private readonly registry: MicroAppRegistryService,
    private readonly router: Router,
  ) {}

  async buildFromContext(): Promise<void> {
    const payload = this.contextSnapshot();
    if (!payload.intent) {
      throw new Error('Add an intent summary in chat before building.');
    }

    this.debug.set({
      rawResponse: '',
      cleanedJson: '',
      parsedLayout: null,
      validationError: null,
      invalidNode: null,
    });
    this.status.set({ phase: 'building', message: 'Generating micro app JSON...' });

    const basePrompt = this.buildUserPrompt(payload.intent, payload.files);
    let json: UINode | null = null;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt === 1) {
        this.status.set({
          phase: 'building',
          message: 'Retrying with stricter JSON constraints...',
        });
      }

      const raw = await firstValueFrom(
        this.gemini.generateText({
          mode: 'builder',
          systemInstruction: RUNTIME_SYSTEM_PROMPT,
          prompt:
            attempt === 0
              ? basePrompt
              : `${basePrompt}\n\nPrevious output was invalid/truncated. Return one complete JSON object only.`,
          temperature: 0.1,
          topP: 0.8,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
        }),
      );
      this.debug.update((prev) => ({ ...prev, rawResponse: raw }));
      console.log('[AppBuilder] Raw model response:', raw);

      try {
        const parsed = this.parseLayout(raw);
        json = parsed.layout;
        this.debug.update((prev) => ({ ...prev, cleanedJson: parsed.cleaned, parsedLayout: json }));
        console.log('[AppBuilder] Parsed layout JSON:', json);
        this.validateLayout(json);
        lastError = null;
        break;
      } catch (error: unknown) {
        lastError = error instanceof Error ? error : new Error('Unknown builder parse error.');
        console.error('[AppBuilder] Build attempt failed:', lastError.message);
      }
    }

    if (!json) {
      throw lastError ?? new Error('Failed to generate a valid layout.');
    }

    const title = this.deriveTitle(payload.intent);
    const record = this.registry.createApp(title, json);
    this.status.set({ phase: 'done', message: 'App ready.' });
    await this.router.navigate(['/app', record.id]);
  }

  private contextSnapshot(): { intent: string; files: Array<{ name: string; type: string }> } {
    const items = this.context.items();
    const intents = items
      .filter((item) => item.kind === 'intent' && item.text?.trim())
      .map((item) => item.text!.trim());
    const files = items
      .filter((item) => item.kind === 'file')
      .map((item) => ({ name: item.name, type: item.fileKind ?? 'other' }));

    return {
      intent: intents[intents.length - 1] ?? '',
      files,
    };
  }

  private buildUserPrompt(intent: string, files: Array<{ name: string; type: string }>): string {
    const fileBlock = files.length
      ? files.map((file) => `- ${file.name} (${file.type})`).join('\n')
      : '- none';

    return `
Build one polished micro app from this intent and context.

Intent summary:
${intent}

Context files:
${fileBlock}

Requirements:
- app must be immediately usable.
- include initialState only when needed.
- include at least one input flow (textbox + button action).
- include at least one derived KPI card if meaningful.
- prefer clean vertical sections with consistent gap.
- dynamic lists must use forEach on stack props.
- if intent includes date/time/countdown, use real derivations (now/countdown/timeEvent) and bind vars; never use placeholder countdown text.
`.trim();
  }

  private parseLayout(raw: string): { layout: UINode; cleaned: string } {
    const cleaned = raw
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '');
    console.log('[AppBuilder] Cleaned JSON candidate:', cleaned);

    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      console.error('[AppBuilder] JSON parse failed for response:', cleaned);
      this.debug.update((prev) => ({
        ...prev,
        cleanedJson: cleaned,
        validationError: 'JSON parse failed.',
      }));
      throw new Error('Model did not return valid JSON.');
    }

    if (!parsed || typeof parsed !== 'object') {
      this.debug.update((prev) => ({ ...prev, cleanedJson: cleaned, parsedLayout: parsed }));
      throw new Error('Generated layout is not an object.');
    }

    return { layout: parsed as UINode, cleaned };
  }

  private validateLayout(layout: UINode): void {
    const allowed = new Set(['stack', 'card', 'label', 'textbox', 'button']);
    const walk = (node: UINode): void => {
      if (!node || !allowed.has(node.type)) {
        console.error('[AppBuilder] Invalid node encountered:', node);
        this.debug.update((prev) => ({
          ...prev,
          validationError: 'Generated layout has unsupported node type.',
          invalidNode: node,
        }));
        throw new Error('Generated layout has unsupported node type.');
      }
      if (node.children && !Array.isArray(node.children)) {
        console.error('[AppBuilder] Invalid children shape:', node);
        this.debug.update((prev) => ({
          ...prev,
          validationError: 'Generated layout has invalid children shape.',
          invalidNode: node,
        }));
        throw new Error('Generated layout has invalid children shape.');
      }
      if (Array.isArray(node.children)) {
        node.children.forEach((child) => walk(child));
      }
    };
    walk(layout);
  }

  private deriveTitle(intent: string): string {
    const firstLine = intent.split('\n').find((line) => line.trim()) ?? intent;
    const compact = firstLine
      .replace(/[\*\-:#]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!compact) {
      return 'Generated App';
    }
    return compact.length <= 30 ? compact : `${compact.slice(0, 30).trim()}...`;
  }
}
