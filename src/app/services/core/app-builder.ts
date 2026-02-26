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

    json = this.normalizeGeneratedLayout(json);

    const title = await this.generateAppTitle(payload.intent, json);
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

Today is ${new Date().toISOString().slice(0, 10)}.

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
- set a single root theme using root props.theme (optional props.fill).
- keep per-node theme/fill overrides minimal and only for important emphasis.
- if intent includes date/time/countdown, use real derivations (now/countdown/timeEvent) and bind vars; never use placeholder countdown text.
- for countdown/date apps, default dates in initialState must be future dates (never past).
- if user gives month/day without year, infer the next upcoming year from today.
- do not invent unrelated historical dates.
`.trim();
  }

  private normalizeGeneratedLayout(layout: UINode): UINode {
    const cloned = this.cloneNode(layout);
    this.normalizeNode(cloned);
    this.normalizeInitialStateDates(cloned);
    return cloned;
  }

  private normalizeNode(node: UINode): void {
    if (node.type === 'textbox' && node.props && typeof node.props === 'object') {
      const bindKey = (node.props as Record<string, unknown>)['bindKey'];
      if (typeof bindKey === 'string' && bindKey.trim() && !bindKey.startsWith('state.')) {
        (node.props as Record<string, unknown>)['bindKey'] = `state.${bindKey}`;
      }
    }

    if (Array.isArray(node.children)) {
      node.children.forEach((child) => this.normalizeNode(child));
    }
  }

  private normalizeInitialStateDates(layout: UINode): void {
    if (!this.layoutUsesCountdown(layout)) {
      return;
    }
    if (!layout.initialState || typeof layout.initialState !== 'object') {
      return;
    }

    const now = Date.now();
    const state = { ...(layout.initialState as Record<string, unknown>) };

    for (const [key, value] of Object.entries(state)) {
      if (typeof value !== 'string') {
        continue;
      }
      if (!this.looksLikeDateKey(key) || !this.looksLikeDateValue(value)) {
        continue;
      }
      const shifted = this.shiftDateToFuture(value, now);
      if (shifted) {
        state[key] = shifted;
      }
    }

    layout.initialState = state;
  }

  private layoutUsesCountdown(layout: UINode): boolean {
    const derivations = layout.derivations ?? [];
    return derivations.some((row) => /(countdown|timeEvent|isPast|isFuture)\s*\(/.test(row));
  }

  private looksLikeDateKey(key: string): boolean {
    return /(date|time|at|deadline|due|target)/i.test(key);
  }

  private looksLikeDateValue(value: string): boolean {
    const trimmed = value.trim();
    if (!trimmed) {
      return false;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return true;
    }
    return Number.isFinite(Date.parse(trimmed));
  }

  private shiftDateToFuture(source: string, nowMs: number): string | null {
    const trimmed = source.trim();
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
    const parsed = isDateOnly ? new Date(`${trimmed}T00:00:00Z`) : new Date(trimmed);
    if (!Number.isFinite(parsed.getTime())) {
      return null;
    }

    while (parsed.getTime() <= nowMs) {
      parsed.setUTCFullYear(parsed.getUTCFullYear() + 1);
    }

    if (isDateOnly) {
      return parsed.toISOString().slice(0, 10);
    }

    return parsed.toISOString().replace('.000Z', 'Z');
  }

  private cloneNode(node: UINode): UINode {
    return JSON.parse(JSON.stringify(node)) as UINode;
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

  private async generateAppTitle(intent: string, layout: UINode): Promise<string> {
    const fallback = this.deriveTitle(intent);
    const prompt = `
Generate a short micro-app title.

Rules:
- Return plain text only (no JSON, no markdown).
- 2 to 4 words.
- Max 28 characters.
- Title case.
- No punctuation.
- Do not repeat long intent summary wording.

Intent summary:
${intent}

Layout:
${JSON.stringify(layout)}
`.trim();

    try {
      const raw = await firstValueFrom(
        this.gemini.generateText({
          mode: 'chat',
          prompt,
          temperature: 0.2,
          topP: 0.8,
          maxOutputTokens: 40,
        }),
      );
      const cleaned = this.cleanTitle(raw);
      return cleaned || fallback;
    } catch {
      return fallback;
    }
  }

  private cleanTitle(raw: string): string {
    const line = (raw ?? '')
      .trim()
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\r?\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!line) {
      return '';
    }
    const stripped = line.replace(/[^a-zA-Z0-9 ]/g, '').trim();
    if (!stripped) {
      return '';
    }
    const words = stripped.split(/\s+/).filter(Boolean);
    if (words.length < 2) {
      return '';
    }
    const capped = words.slice(0, 4).join(' ');
    return capped.length <= 28 ? capped : capped.slice(0, 28).trim();
  }
}
