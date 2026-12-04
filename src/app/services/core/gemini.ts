import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, TimeoutError, catchError, map, throwError, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { GeminiStreamDecoder } from './gemini-stream';

export type GeminiRole = 'system' | 'user' | 'assistant';
export type GeminiMode = 'chat' | 'builder';

export class GeminiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'GeminiRequestError';
  }
}

export function describeGeminiFailure(error: unknown, model: string): GeminiRequestError {
  const safeModel = model.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 80);
  if (error instanceof TimeoutError) {
    return new GeminiRequestError('The model did not respond within two minutes. Please retry.', 0);
  }
  if (error instanceof HttpErrorResponse) {
    switch (error.status) {
      case 0: return new GeminiRequestError('Could not reach the model service. Check your connection and retry.', 0);
      case 400: return new GeminiRequestError('The model service rejected this build request (HTTP 400).', 400);
      case 401:
      case 403: return new GeminiRequestError('The model service denied access. Check the API key and model permissions.', error.status);
      case 404: return new GeminiRequestError(`The configured model ${safeModel} was not found (HTTP 404).`, 404);
      case 429: return new GeminiRequestError('The model service is rate limiting requests. Please retry later.', 429);
      default: return new GeminiRequestError(`The model service failed (HTTP ${error.status}). Please retry later.`, error.status);
    }
  }
  return new GeminiRequestError('The model request failed before a usable response was returned.', 0);
}

export interface GeminiTurn {
  role: GeminiRole;
  text: string;
}

export interface GeminiTextRequest {
  prompt: string;
  images?: Array<{ mimeType: 'image/png' | 'image/jpeg'; data: string }>;
  history?: GeminiTurn[];
  systemInstruction?: string;
  model?: string;
  mode?: GeminiMode;
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  thinkingLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  responseMimeType?: string;
  responseSchema?: unknown;
  onResponse?: (metadata: { usage: GeminiUsage | null; finishReason: string | null }) => void;
  onText?: (accumulated: string) => void;
  onStreamUnavailable?: () => Promise<void>;
}

export interface GeminiUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
  totalTokenCount?: number;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiContent {
  role?: string;
  parts?: GeminiPart[];
}

interface GeminiCandidate {
  content?: GeminiContent;
  finishReason?: string;
}

interface GeminiGenerateResponse {
  candidates?: GeminiCandidate[];
  usageMetadata?: GeminiUsage;
}

@Injectable({
  providedIn: 'root',
})
export class GeminiService {
  private readonly http = inject(HttpClient);
  readonly lastUsage = signal<GeminiGenerateResponse['usageMetadata'] | null>(null);
  readonly lastFinishReason = signal<string | null>(null);
  private readonly bufferedModels = new Set<string>();

  generateText(request: GeminiTextRequest): Observable<string> {
    const apiKey = environment.gemini.apiKey?.trim();
    if (!apiKey) {
      return throwError(() => new GeminiRequestError('The model API key is not configured.', 0));
    }

    const mode = request.mode ?? 'chat';
    const defaultModel =
      mode === 'builder' ? environment.gemini.models.builder : environment.gemini.models.chat;
    const model = (request.model ?? defaultModel).trim();
    if (!model) {
      return throwError(() => new GeminiRequestError('No model is configured for this task.', 0));
    }

    const endpoint = `${environment.gemini.apiBaseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const history = (request.history ?? []).filter(
      (turn) => turn.role !== 'system' && turn.text.trim(),
    );
    const contents = [
      ...history.map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.text }],
      })),
      {
        role: 'user',
        parts: [
          ...(request.images ?? []).map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.data } })),
          { text: request.prompt },
        ],
      },
    ];

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: request.temperature ?? 0.35,
        topP: request.topP ?? 0.9,
        maxOutputTokens: request.maxOutputTokens ?? 20000,
        ...(request.thinkingLevel ? { thinkingConfig: { thinkingLevel: request.thinkingLevel } } : {}),
        responseMimeType: request.responseMimeType ?? 'text/plain',
        ...(request.responseSchema ? { responseSchema: request.responseSchema } : {}),
      },
    };

    const systemInstruction = (request.systemInstruction ?? '').trim();
    if (systemInstruction) {
      body['systemInstruction'] = {
        parts: [{ text: systemInstruction }],
      };
    }

    if (request.onText) return this.streamText(endpoint, body, request, model);
    return this.http.post<GeminiGenerateResponse>(endpoint, body).pipe(
      timeout({ first: 120_000 }),
      map((response) => {
        this.lastUsage.set(response.usageMetadata ?? null);
        this.lastFinishReason.set(response.candidates?.[0]?.finishReason ?? null);
        request.onResponse?.({ usage: response.usageMetadata ?? null,
          finishReason: response.candidates?.[0]?.finishReason ?? null });
        const text =
          response.candidates?.[0]?.content?.parts
            ?.filter((part) => !part.thought)
            ?.map((part) => part.text ?? '')
            .join('')
            .trim() ?? '';
        return text;
      }),
      catchError((error: unknown) => throwError(() => describeGeminiFailure(error, model))),
    );
  }

  private streamText(endpoint: string, body: Record<string, unknown>, request: GeminiTextRequest, model: string): Observable<string> {
    return new Observable(observer => {
      const controller = new AbortController();
      let timedOut = false, fallback: { unsubscribe(): void } | undefined;
      const timer = setTimeout(() => { timedOut = true; controller.abort(); },120_000);
      const buffered = async () => {
        clearTimeout(timer);
        await request.onStreamUnavailable?.();
        if (observer.closed) return;
        fallback = this.generateText({ ...request, onText: undefined, onStreamUnavailable: undefined }).subscribe({
          next: text => { request.onText?.(text); observer.next(text); }, error: error => observer.error(error), complete: () => observer.complete(),
        });
      };
      void (async () => {
        try {
          if (this.bufferedModels.has(model)) { await buffered(); return; }
          const response = await fetch(endpoint.replace(':generateContent?',':streamGenerateContent?alt=sse&'), {
            method: 'POST', headers: { 'Content-Type':'application/json', Accept:'text/event-stream' }, body: JSON.stringify(body), signal: controller.signal,
          });
          if ([400,404,405,501].includes(response.status)) { this.bufferedModels.add(model); await buffered(); return; }
          if (!response.ok) throw new HttpErrorResponse({ status: response.status });
          let text = '', usage: GeminiUsage | null = null, finishReason: string | null = null, lastUpdate = -Infinity;
          const accept = (value: unknown) => {
            const chunk = value as GeminiGenerateResponse & { error?: { code?: number } };
            if (chunk.error) throw new HttpErrorResponse({ status: chunk.error.code ?? 500 });
            const delta = chunk.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text ?? '').join('') ?? '';
            text += delta;
            if (chunk.usageMetadata) usage = { ...(usage ?? {}), ...chunk.usageMetadata };
            if (chunk.candidates?.[0]?.finishReason) finishReason = chunk.candidates[0].finishReason!;
            if (delta && performance.now() - lastUpdate > 80) { request.onText?.(text); lastUpdate = performance.now(); }
          };
          if (response.headers.get('content-type')?.includes('text/event-stream')) {
            if (!response.body) throw new Error('Streaming response body unavailable.');
            const reader = response.body.getReader(), decoder = new TextDecoder(), events = new GeminiStreamDecoder();
            while (true) {
              const next = await reader.read();
              for (const value of events.push(decoder.decode(next.value, { stream: !next.done }),next.done)) accept(value);
              if (next.done) break;
            }
          } else {
            this.bufferedModels.add(model);
            const value = await response.json();
            for (const chunk of Array.isArray(value) ? value : [value]) accept(chunk);
          }
          if (observer.closed) return;
          request.onText?.(text); this.lastUsage.set(usage); this.lastFinishReason.set(finishReason);
          request.onResponse?.({ usage, finishReason }); observer.next(text.trim()); observer.complete();
        } catch (error) {
          if (!observer.closed) observer.error(describeGeminiFailure(timedOut ? new TimeoutError() : error,model));
        } finally { clearTimeout(timer); }
      })();
      return () => { clearTimeout(timer); controller.abort(); fallback?.unsubscribe(); };
    });
  }
}
