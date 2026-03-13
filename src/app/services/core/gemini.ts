import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';

export type GeminiRole = 'system' | 'user' | 'assistant';
export type GeminiMode = 'chat' | 'builder';

export interface GeminiTurn {
  role: GeminiRole;
  text: string;
}

export interface GeminiTextRequest {
  prompt: string;
  history?: GeminiTurn[];
  systemInstruction?: string;
  model?: string;
  mode?: GeminiMode;
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  responseSchema?: unknown;
}

interface GeminiPart {
  text?: string;
}

interface GeminiContent {
  role?: string;
  parts?: GeminiPart[];
}

interface GeminiCandidate {
  content?: GeminiContent;
}

interface GeminiGenerateResponse {
  candidates?: GeminiCandidate[];
}

@Injectable({
  providedIn: 'root',
})
export class GeminiService {
  private readonly http = inject(HttpClient);

  generateText(request: GeminiTextRequest): Observable<string> {
    const apiKey = environment.gemini.apiKey?.trim();
    if (!apiKey) {
      return throwError(() => new Error('Gemini API key is missing in environment.gemini.apiKey.'));
    }

    const mode = request.mode ?? 'chat';
    const defaultModel =
      mode === 'builder' ? environment.gemini.models.builder : environment.gemini.models.chat;
    const model = (request.model ?? defaultModel).trim();
    if (!model) {
      return throwError(() => new Error('Gemini model is missing.'));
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
        parts: [{ text: request.prompt }],
      },
    ];

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: request.temperature ?? 0.35,
        topP: request.topP ?? 0.9,
        maxOutputTokens: request.maxOutputTokens ?? 20000,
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
      map((response) => {
        const text =
          response.candidates?.[0]?.content?.parts
            ?.map((part) => part.text ?? '')
            .join('')
            .trim() ?? '';
        return text;
      }),
    );
  }
}
