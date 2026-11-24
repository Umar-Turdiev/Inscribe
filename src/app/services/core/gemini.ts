import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, TimeoutError, catchError, map, throwError, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';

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
}
