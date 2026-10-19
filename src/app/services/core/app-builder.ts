import { Injectable, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Observable } from 'rxjs';
import { OperationCancelledError, receiveCancellable, throwIfCancelled, waitCancellable } from './cancellation';
import { filter } from 'rxjs/operators';
import { CodeAppArtifact, CodeAppManifest, validateManifest } from '../../models/code-app';
import { ContextService } from './context';
import { GeminiRequestError, GeminiService } from './gemini';
import { MicroAppRegistryService } from './micro-app-registry';
import { CodeAppCompiler } from './code-app-compiler';
import { CodeAppBridge } from './code-app-bridge';
import { CodeAppStore } from './code-app-store';
import { codeAppDocument } from './code-app-frame';
import { GENERATED_APP_BORDER_RULE, GENERATED_APP_DESIGN_CONTEXT, RenderedUiSummary, reviewGeneratedAppDesign } from './generated-app-design';

export interface BuildStatus {
  phase: 'idle' | 'building' | 'done' | 'error';
  message: string;
}

export interface BuildDebug {
  validationError: string | null;
  diagnostics: string[];
  generationAttempts: number;
  elapsedMs: number;
  promptTokens: number | null;
  outputTokens: number | null;
}

export interface BuildEvent {
  id: number;
  elapsedMs: number;
  kind: 'info' | 'success' | 'error';
  label: string;
  detail?: string;
}

interface UnpackedPackage {
  manifest: unknown;
  source: string;
  css: string;
}

interface GeneratedPackage {
  manifest: CodeAppManifest;
  source: string;
  css: string;
}

interface ExactEdit { find: string; replace: string }

const VISUAL_EDIT_START = '/* INSCRIBE VISUAL EDIT START */';
const VISUAL_EDIT_END = '/* INSCRIBE VISUAL EDIT END */';

export function isVisualEditRequest(request: string): boolean {
  const visual = /\b(retro|vintage|nostalgic|old[ -]?school|arcade|pixel|80s|90s|redesign|restyle|retheme|theme|aesthetic|look|feel|appearance|visual|styling|style|colou?r|background|gradient|font|typography|spacing|padding|margin|border|radius|shadow|rounded|alignment|layout)\b/i.test(request);
  const functional = /\b(?:add|create|delete|remove|implement|build)\s+(?:(?:a|an|the|new|this|that|some)\s+){0,2}(?:button|screen|page|field|input|feature|flow|record|data|setting|control|gameplay)\b|\b(?:save|store|track|calculate|functionality|data schema|collection)\b/i.test(request);
  return visual && !functional;
}

export function applyExactEdits(original: string, edits: ExactEdit[]): string {
  if (!Array.isArray(edits) || edits.length > 12) throw new Error('Too many changes in the edit.');
  let result = original;
  for (const edit of edits) {
    if (typeof edit?.find !== 'string' || typeof edit?.replace !== 'string' ||
        !edit.find || edit.find.length > 4_000 || edit.replace.length > 6_000) {
      throw new Error('An edit has an invalid replacement.');
    }
    const position = result.indexOf(edit.find);
    if (position < 0 || result.indexOf(edit.find, position + edit.find.length) >= 0) {
      throw new Error('An edit did not match exactly one place in the current app.');
    }
    result = result.slice(0, position) + edit.replace + result.slice(position + edit.find.length);
  }
  return result;
}

export const PACKAGE_MARKERS = {
  manifest: '<<<INSCRIBE_MANIFEST>>>',
  source: '<<<INSCRIBE_TSX>>>',
  css: '<<<INSCRIBE_CSS>>>',
  end: '<<<INSCRIBE_END>>>',
} as const;

export function unpackGeneratedPackage(raw: string): UnpackedPackage {
  const clean = raw.trim();
  if (clean.startsWith('{') || clean.startsWith('```json')) {
    const json = clean.replace(/^```json\s*/i, '').replace(/\s*```$/i, '');
    let parsed: unknown;
    try { parsed = JSON.parse(json); }
    catch {
      throw new Error(json.trimEnd().endsWith('}')
        ? 'The model returned an unreadable JSON package.'
        : 'The model response ended before the package was complete. Generate shorter code.');
    }
    if (!parsed || typeof parsed !== 'object') throw new Error('The model returned no app package.');
    const value = parsed as Partial<UnpackedPackage>;
    if (typeof value.source !== 'string' || typeof value.css !== 'string') {
      throw new Error('The model package is missing TSX source or CSS.');
    }
    return { manifest: value.manifest, source: value.source, css: value.css };
  }
  const positions = [PACKAGE_MARKERS.manifest, PACKAGE_MARKERS.source, PACKAGE_MARKERS.css, PACKAGE_MARKERS.end]
    .map((marker) => clean.indexOf(marker));
  if (positions.some((at) => at < 0) || positions.some((at, index) => index > 0 && at <= positions[index - 1])) {
    throw new Error('The model response is missing a complete app section. Generate a shorter package with all four markers.');
  }
  const manifestText = clean.slice(positions[0] + PACKAGE_MARKERS.manifest.length, positions[1]).trim();
  let manifest: unknown;
  try { manifest = JSON.parse(manifestText); }
  catch { throw new Error('The app manifest section is not valid JSON.'); }
  const stripFence = (text: string): string => text.trim()
    .replace(/^```(?:tsx|typescript|css)?\s*\n/i, '').replace(/\n```\s*$/i, '').trim();
  return {
    manifest,
    source: stripFence(clean.slice(positions[1] + PACKAGE_MARKERS.source.length, positions[2])),
    css: stripFence(clean.slice(positions[2] + PACKAGE_MARKERS.css.length, positions[3])),
  };
}

const BUILDER_PROMPT = `You build complete small React + TypeScript micro-apps for Inscribe.
Design rules for every generated app:
${GENERATED_APP_DESIGN_CONTEXT}

Return exactly these four markers, each on its own line, in this order:
${PACKAGE_MARKERS.manifest}
<one small JSON manifest object>
${PACKAGE_MARKERS.source}
<raw TSX source code, not JSON-escaped and without a code fence>
${PACKAGE_MARKERS.css}
<raw CSS, not JSON-escaped and without a code fence>
${PACKAGE_MARKERS.end}
The manifest must be {schemaVersion:1,sdkVersion:1,toolchain:"react-tsx-v1",title,description,
collections:[{name,fields:{fieldName:"string"|"number"|"boolean"}}],
widget:{caption,tone:"teal"|"violet"|"rose"|"orange"|"blue"|"neutral",surface:"solid"|"gradient"},
actions:[{id:"open",label:"Open app",presentation:"open-app"}]}.
Use only app-owned record collections. Declare every field used by sdk.put. On edits, keep the exact existing collections and field schemas; migrations are not supported yet.
The source is one TSX file without imports or exports. Define function App() and return JSX.
Globals: React.useState/useEffect/useMemo/useRef, React.Fragment, UI.Page, UI.Section, UI.Card, UI.Stack, UI.Button, UI.Input, UI.Textarea, UI.Select, UI.Slider, UI.Checkbox, UI.Radio, UI.Switch, UI.Tabs, UI.Progress, UI.ProgressRing, UI.Chart,
sdk.list<T>(collection):Promise<AppRecord<T>[]>, sdk.put<T>(collection,value,id?):Promise<AppRecord<T>>,
sdk.remove(collection,id):Promise<void>, sdk.todayLocal():string (local YYYY-MM-DD). AppRecord has id, collection, value, updatedAt.
UI.Button accepts onClick, disabled, loading, type, variant, size, className, aria-pressed, aria-expanded, aria-controls. loading shows a spinner, announces busy, and disables repeat presses. Use aria-pressed for toggle actions. UI.Card accepts title, className.
UI.Stack accepts gap (number or CSS string) and className. UI.Input accepts id, value, onChange, onBlur, onFocus, placeholder, type, required, disabled, readOnly, className, aria-label, aria-invalid, aria-describedby. Link validation feedback using aria-describedby and mark errors with aria-invalid. Keep a visible field label.
UI.Textarea accepts the same form props plus rows. UI.Select accepts options:[{value,label,disabled?}], value, onChange(event), placeholder, required, disabled, and field accessibility props. UI.Slider accepts numeric min, max, step, value, onChange(event), disabled, aria-label, aria-valuetext.
UI.Checkbox and UI.Switch accept label, checked, onChange(event), disabled. UI.Radio also requires name and value; use the same name for one radio group. Read e.target.checked for booleans and Number(e.target.value) for sliders.
UI.Tabs accepts items:[{value,label,content?,disabled?}], value, onChange(value), aria-label, and disabled. It renders linked tab panels and handles arrow keys, Home, and End. UI.Progress accepts value (omit for indeterminate), max, and label.
UI.ProgressRing displays one value against a goal, such as battery level or water intake. It accepts value, max (default 100), label, unit, optional valueText, size, and strokeWidth. Without unit the center shows a percentage; with unit it shows the actual amount, including amounts above the goal, while the arc caps at 100%. Use this for single-goal progress, not a multi-segment donut chart.
UI.Chart accepts data:[{label,value:number}], type:"bar"|"line"|"donut", label, height, unit, and optional onSelect(item). It supports responsive sizing, keyboard inspection, a data table, and empty data. Use real app data; do not invent chart values.
Shared controls already provide press, pointer-hover, focus, disabled, and reduced-motion feedback. Preserve those states when adding custom CSS.
Prefer UI.Page and UI.Section for page structure. Use UI.Card only when a contained surface helps the task. UI.Button variant="primary" is for the main action; other actions should be quieter.
The host calls Inscribe.mount(App) after compiling; do not call mount yourself.
Build actual create/edit/delete flows when records are part of the request. Use functional state updates or reload after writes.
Use JSON values directly; do not build command strings or parse records by punctuation.
Handle loading, empty state, invalid input and storage errors. Display failure without erasing user input.
For date-only fields displayed to the user, use sdk.todayLocal(). Do not derive a local date with toISOString(), which uses UTC.
Use UI kit controls and semantic HTML. The host already shows the app title and back button; avoid duplicating that heading inside the app. Make controls comfortable on phones with no hover-only interactions. CSS only styles inside this app's sandboxed frame.
For a game, make a small playable version first: real movement, input, collisions, score, and start/restart states. Include visible touch controls as well as keyboard controls. Keep frame-by-frame positions in memory; only durable values such as a high score belong in SDK records. Clean up animation frames and listeners when the component unmounts.
Never use fetch, network libraries, browser storage, parent/window.top, scripts, imports, external URLs, or secrets.
The only home action currently supported is Open app. Do not declare fake quick actions.
Keep source under 20,000 characters and CSS under 4,000 characters. Prefer compact working code over extra features. No extra dependencies.`;

@Injectable({ providedIn: 'root' })
export class AppBuilderService {
  readonly status = signal<BuildStatus>({ phase: 'idle', message: '' });
  readonly debug = signal<BuildDebug>({ validationError: null, diagnostics: [], generationAttempts: 0, elapsedMs: 0, promptTokens: null, outputTokens: null });
  readonly events = signal<BuildEvent[]>([]);
  readonly elapsedMs = signal(0);
  readonly previewCandidate = signal<CodeAppArtifact | null>(null);
  readonly previewDataId = signal<string | null>(null);
  readonly pendingAppId = signal<string | null>(null);
  readonly finishedAppId = signal<string | null>(null);
  readonly saving = signal(false);
  private runController: AbortController | null = null;
  private startedAt = 0;
  private clock: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly context: ContextService,
    private readonly gemini: GeminiService,
    private readonly registry: MicroAppRegistryService,
    private readonly compiler: CodeAppCompiler,
    private readonly bridge: CodeAppBridge,
    private readonly store: CodeAppStore,
    private readonly router: Router,
  ) {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe((event) => {
      const finished = this.finishedAppId();
      if (finished && event.urlAfterRedirects === `/app/${finished}`) this.finishedAppId.set(null);
    });
  }

  async buildFromContext(): Promise<void> {
    const items = this.context.items();
    const intent = items.filter((item) => item.kind === 'intent' && item.text?.trim())
      .map((item) => item.text!.trim()).at(-1);
    if (!intent) throw new Error('Add an intent summary in chat before building.');
    const files = items.filter((item) => item.kind === 'file')
      .map((item) => item.name).slice(0, 10);
    const appId = `app-${crypto.randomUUID()}`;
    this.beginRun('Starting a new app', appId);
    try {
      await this.router.navigate(['/app', appId]);
      const artifact = await this.generateAndCheck(appId, `Build this app:\n${intent}\n\nAttached file names (contents unavailable): ${files.join(', ') || 'none'}`);
      this.stage('Saving the app');
      this.saving.set(true);
      await this.registry.createCodeApp(artifact);
      this.record('success', 'App saved', 'The working version is now shown here.');
      this.status.set({ phase: 'done', message: 'App ready.' });
      this.finishedAppId.set(appId);
      this.cleanupPreviewData();
    } catch (error: unknown) {
      this.finishWithError(error);
      if (error instanceof OperationCancelledError && this.router.url === `/app/${appId}`) {
        await this.router.navigate(['/']);
      }
      throw error;
    } finally {
      this.stopClock();
      this.saving.set(false);
      this.runController = null;
    }
  }

  async updateCodeApp(appId: string, request: string): Promise<void> {
    this.beginRun('Updating the app', appId);
    try {
      const previous = await waitCancellable(this.registry.getCodeArtifact(appId), this.runController?.signal);
      if (!previous) throw new Error('Current working app is unavailable.');
      await this.copyPreviewRecords(appId, previous.manifest);
      const artifact = await this.editAndCheck(previous, request);
      this.stage('Saving the update');
      this.saving.set(true);
      await this.registry.installCodeVersion(appId, artifact);
      this.record('success', 'Update saved', 'The previous version and its data are still available.');
      this.status.set({ phase: 'done', message: 'App updated.' });
      this.finishedAppId.set(appId);
      this.cleanupPreviewData();
    } catch (error: unknown) {
      this.finishWithError(error);
      throw error;
    } finally {
      this.stopClock();
      this.saving.set(false);
      this.runController = null;
    }
  }

  private beginRun(label: string, targetId: string | null = null): void {
    if (this.runController) throw new Error('An app build is already running.');
    this.runController = new AbortController();
    this.cleanupPreviewData();
    this.stopClock();
    this.startedAt = performance.now();
    this.previewCandidate.set(null);
    this.previewDataId.set(`preview-${crypto.randomUUID()}`);
    this.pendingAppId.set(targetId);
    this.finishedAppId.set(null);
    this.elapsedMs.set(0);
    this.events.set([]);
    this.debug.set({ validationError: null, diagnostics: [], generationAttempts: 0, elapsedMs: 0, promptTokens: null, outputTokens: null });
    this.status.set({ phase: 'building', message: label });
    this.record('info', label);
    this.clock = setInterval(() => this.elapsedMs.set(Math.round(performance.now() - this.startedAt)), 1000);
  }

  private stopClock(): void {
    if (this.clock) clearInterval(this.clock);
    this.clock = null;
    if (this.startedAt) this.elapsedMs.set(Math.round(performance.now() - this.startedAt));
  }

  cancelBuild(): boolean {
    // A save transaction must finish atomically; it cannot be cancelled halfway through.
    if (this.saving()) return false;
    this.runController?.abort();
    return true;
  }

  private receive<T>(source: Observable<T>): Promise<T> {
    return receiveCancellable(source, this.runController?.signal);
  }

  private cleanupPreviewData(): void {
    const id = this.previewDataId();
    if (id) void this.store.deleteApp(id).catch(() => undefined);
    this.previewDataId.set(null);
    this.previewCandidate.set(null);
  }

  private async copyPreviewRecords(appId: string, manifest: CodeAppManifest): Promise<void> {
    const previewId = this.previewDataId();
    if (!previewId) return;
    this.stage('Preparing your app data for the live update');
    await this.store.copyAppRecords(appId, previewId, manifest);
  }

  private async editAndCheck(previous: CodeAppArtifact, request: string): Promise<CodeAppArtifact> {
    if (isVisualEditRequest(request)) return this.editVisualStyle(previous, request);
    if (!/\b(rename|title|collection|schema|data model)\b/i.test(request)) {
      try {
        this.stage('Changing only the requested parts');
        const raw = await this.receive(this.gemini.generateText({
          mode: 'builder',
          systemInstruction: `Edit an existing React TSX app with small exact replacements. Return only JSON: {"source":[{"find":"exact old text","replace":"new text"}],"css":[{"find":"exact old text","replace":"new text"}]}. Use an empty array for unchanged files. Each find must match exactly once. Do not change record schema, imports, exports, or API permissions. Keep existing behavior unless the user asks to change it. No prose or markdown. For any new or redesigned UI: ${GENERATED_APP_BORDER_RULE}`,
          prompt: `User request: ${request}\nCurrent TSX:\n${previous.source}\nCurrent CSS:\n${previous.css}`,
          temperature: 0.1, maxOutputTokens: 4_000, responseMimeType: 'application/json',
        }));
        if (this.gemini.lastFinishReason() === 'MAX_TOKENS') throw new Error('The small edit was incomplete.');
        const parsed = JSON.parse(raw.replace(/^```json\s*/i, '').replace(/\s*```$/i, '')) as {
          source?: ExactEdit[]; css?: ExactEdit[];
        };
        const source = applyExactEdits(previous.source, parsed.source ?? []);
        const css = applyExactEdits(previous.css, parsed.css ?? []);
        if (source === previous.source && css === previous.css) throw new Error('The edit made no changes.');
        this.record('success', 'Targeted edit received', 'Only the requested code sections were changed.');
        return await this.checkEditedArtifact(previous, source, css, request);
      } catch (error: unknown) {
        if (error instanceof OperationCancelledError || error instanceof GeminiRequestError) throw error;
        this.record('info', 'Trying a broader edit', error instanceof Error ? error.message : 'The targeted edit could not be checked.');
      }
    }
    const prompt = `Update this existing app in response to the user's request. Keep the exact existing record collections and fields.\nUser request:\n${request}\nCurrent manifest:\n${JSON.stringify(previous.manifest)}\nCurrent TSX:\n${previous.source}\nCurrent CSS:\n${previous.css}`;
    return this.generateAndCheck(previous.appId, prompt);
  }

  private async editVisualStyle(previous: CodeAppArtifact, request: string): Promise<CodeAppArtifact> {
    const broadRedesign = /\b(redesign|restyle|retheme)\b|\b(?:make|look|feel|become|more)\b.{0,40}\b(?:retro|vintage|nostalgic)\b|\b(?:new|different)\s+theme\b/i.test(request);
    const markerAt = previous.css.indexOf(VISUAL_EDIT_START);
    const baseCss = (broadRedesign && markerAt >= 0 ? previous.css.slice(0, markerAt) : previous.css).trimEnd();
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      this.debug.update((value) => ({ ...value, generationAttempts: attempt }));
      try {
        this.stage(attempt === 1
          ? (broadRedesign ? 'Redesigning the app styling' : 'Updating the app styling')
          : 'Refining the styling edit');
        const raw = await this.receive(this.gemini.generateText({
          mode: 'builder',
          systemInstruction: (broadRedesign
            ? 'You are restyling an existing mobile React app without changing its TSX or behavior. Return only a CSS override, no prose or markdown. It will be appended after the current CSS, so change existing selectors without repeating unchanged rules. Use at most 12 focused rules. Make the requested visual direction clearly visible throughout the app, including controls and empty states. Keep mobile readability and touch targets. Do not use @import, url(), external assets, or network resources. Keep the override under 7,000 characters.'
            : 'You are fixing one visual layout issue in an existing mobile React app. Return only the smallest CSS override needed, no prose or markdown. It is appended after the current CSS. Preserve every existing color, font, effect, and visual theme. Do not rewrite unrelated selectors or app code. The host supplies --inscribe-available-height in pixels for the space above its bottom controls. Use it when fixing vertical bounds. Do not use @import, url(), external assets, or network resources. Keep the override under 3,000 characters.') + `\nFor any new or redesigned UI: ${GENERATED_APP_BORDER_RULE}`,
          prompt: `Visual request: ${request}\nExisting CSS:\n${previous.css}\nTSX for selector context:\n${previous.source.slice(0, 12_000)}${attempt === 2 ? '\nThe previous response was incomplete. Make this override shorter and finish all CSS rules.' : ''}`,
          temperature: 0.2, maxOutputTokens: 5_000, responseMimeType: 'text/plain',
        }));
        const override = raw.trim().replace(/^```css\s*/i, '').replace(/\s*```$/i, '');
        const finishReason = this.gemini.lastFinishReason();
        if (!override.includes('{') || !override.trimEnd().endsWith('}') || override.length > 7_000 ||
            /@import\b|url\s*\(/i.test(override) || finishReason === 'MAX_TOKENS') {
          throw new Error(`The styling response was incomplete or too large (${override.length.toLocaleString()}/7,000 characters; model stop: ${finishReason ?? 'unknown'}).`);
        }
        const css = `${baseCss}\n${VISUAL_EDIT_START}\n${override}\n${VISUAL_EDIT_END}`;
        this.record('success', 'Styling received', `${override.length.toLocaleString()} characters of CSS; app code and data remain intact.`);
        return await this.checkEditedArtifact(previous, previous.source, css, request);
      } catch (error: unknown) {
        if (error instanceof OperationCancelledError || error instanceof GeminiRequestError) throw error;
        lastError = error;
        this.record('error', 'Styling check failed', error instanceof Error ? error.message : 'The style update could not be checked.');
      }
    }
    throw new Error(`Could not finish this visual update. The current app is unchanged. ${lastError instanceof Error ? lastError.message : ''}`.trim());
  }

  private async checkEditedArtifact(previous: CodeAppArtifact, source: string, css: string, request: string): Promise<CodeAppArtifact> {
    if (source.length > 32_000 || css.length > 16_000) {
      throw new Error(`The updated app is too large: TSX ${source.length.toLocaleString()}/32,000 characters, CSS ${css.length.toLocaleString()}/16,000 characters.`);
    }
    this.stage('Checking the update');
    const compiled = source === previous.source
      ? { javascript: previous.javascript, digest: previous.digest, diagnostics: previous.diagnostics }
      : await waitCancellable(this.compiler.compile(source), this.runController?.signal);
    const artifact: CodeAppArtifact = {
      ...previous, versionId: crypto.randomUUID(), createdAt: Date.now(), source, css,
      javascript: compiled.javascript, digest: compiled.digest, diagnostics: compiled.diagnostics,
    };
    this.stage('Opening the updated app');
    const rendered = await this.inspectCandidate(artifact, true);
    artifact.designReview = reviewGeneratedAppDesign(artifact.manifest, source, css, request, rendered);
    this.previewCandidate.set(artifact);
    this.record('success', 'Updated app opened', 'The checked version is visible in your app.');
    return this.completeArtifact(artifact);
  }

  async openFinishedApp(): Promise<void> {
    const id = this.finishedAppId();
    if (id) await this.router.navigate(['/app', id]);
  }

  private stage(label: string, detail?: string): void {
    throwIfCancelled(this.runController?.signal);
    this.status.set({ phase: 'building', message: label });
    this.record('info', label, detail);
  }

  private record(kind: BuildEvent['kind'], label: string, detail?: string): void {
    this.events.update((events) => [...events, {
      id: events.length + 1,
      elapsedMs: Math.max(0, Math.round(performance.now() - this.startedAt)),
      kind,
      label,
      detail: detail ? this.safeDetail(detail) : undefined,
    }]);
  }

  private safeDetail(value: string): string {
    return value.replace(/([?&]key=)[^&\s]+/gi, '$1[hidden]')
      .replace(/AIza[A-Za-z0-9_-]{20,}/g, '[hidden key]')
      .slice(0, 1600);
  }

  private finishWithError(error: unknown): void {
    if (error instanceof OperationCancelledError) {
      this.record('info', 'Build stopped', 'Stopped before saving the candidate.');
      this.status.set({ phase: 'idle', message: 'Build stopped' });
      this.pendingAppId.set(null);
      this.cleanupPreviewData();
      return;
    }
    const message = error instanceof Error ? this.safeDetail(error.message) : 'Build failed unexpectedly.';
    if (this.status().phase !== 'error') this.record('error', 'Build stopped', message);
    this.status.set({ phase: 'error', message: 'Build stopped. See the activity log for the cause.' });
    this.cleanupPreviewData();
  }

  private async generateAndCheck(appId: string, prompt: string): Promise<CodeAppArtifact> {
    let previousError = '';
    let previousCandidate: UnpackedPackage | null = null;
    let serviceError: GeminiRequestError | null = null;
    let designFallback: CodeAppArtifact | null = null;
    let designRepairPending = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      this.debug.update((value) => ({ ...value, generationAttempts: attempt + 1 }));
      if (attempt) this.record('info', `Repair attempt ${attempt + 1} of 3`, 'Using the previous error to revise the code.');
      try {
        this.stage(`Requesting app code · attempt ${attempt + 1} of 3`);
        const raw = await this.receive(this.gemini.generateText({
          mode: 'builder', systemInstruction: BUILDER_PROMPT,
          prompt: attempt ? `${prompt}\n\nPrevious candidate failed. Repair these diagnostics:\n${previousError.slice(0, 4_000)}\n\nPrevious candidate to repair:\n${previousCandidate ? this.formatCandidate(previousCandidate) : 'No complete package was parsed. Regenerate a shorter package using the required markers.'}` : prompt,
          temperature: 0.15, topP: 0.8, maxOutputTokens: 16_000,
          responseMimeType: 'text/plain',
        }));
        const usage = this.gemini.lastUsage();
        this.debug.update((value) => ({ ...value,
          promptTokens: usage?.promptTokenCount === undefined ? value.promptTokens : (value.promptTokens ?? 0) + usage.promptTokenCount,
          outputTokens: usage?.candidatesTokenCount === undefined ? value.outputTokens : (value.outputTokens ?? 0) + usage.candidatesTokenCount,
        }));
        const finishReason = this.gemini.lastFinishReason();
        this.record('success', 'Code received', `${raw.length.toLocaleString()} characters returned by the model${finishReason === 'MAX_TOKENS' ? ' (output limit reached)' : ''}.`);
        if (finishReason === 'MAX_TOKENS') {
          throw new Error('The model reached its output limit before finishing the package. Generate shorter code.');
        }
        this.stage('Checking app format');
        previousCandidate = unpackGeneratedPackage(raw);
        const generated = this.validatePackage(previousCandidate);
        this.stage('Checking TypeScript');
        const result = await waitCancellable(this.compiler.compile(generated.source), this.runController?.signal);
        this.record('success', 'TypeScript check passed');
        const artifact: CodeAppArtifact = {
          appId, versionId: crypto.randomUUID(), createdAt: Date.now(),
          manifest: generated.manifest, source: generated.source, css: generated.css,
          javascript: result.javascript, digest: result.digest, diagnostics: result.diagnostics,
        };
        this.stage('Checking app startup');
        const rendered = await this.inspectCandidate(artifact, true);
        this.record('success', 'Startup check passed', 'The app opened. Controls and gameplay have not been tested automatically.');
        this.previewCandidate.set(artifact);
        this.stage('Reviewing visual design');
        if (!rendered) this.record('info', 'Rendered check unavailable', 'Only source and CSS patterns could be checked.');
        const findings = reviewGeneratedAppDesign(generated.manifest, generated.source, generated.css, prompt, rendered);
        artifact.designReview = findings;
        if (findings.length) {
          this.record('info', 'Design review found issues', findings.map((finding) => finding.message).join(' '));
        } else {
          this.record('success', 'Design checks passed', 'No supported design pattern warnings were found.');
        }
        if (findings.some((finding) => finding.severity === 'refine') && attempt < 2 && !designRepairPending) {
          designFallback = artifact;
          designRepairPending = true;
          previousError = `Improve the design while preserving every behavior and the exact data schema.\n${GENERATED_APP_BORDER_RULE}\n${findings.map((finding) => `- ${finding.message}`).join('\n')}`;
          this.record('info', 'Refining the design', 'The first working version is kept while one polish attempt runs.');
          continue;
        }
        if (designFallback && findings.length >= (designFallback.designReview?.length ?? 0)) {
          this.record('info', 'Keeping the first working design', 'The polish candidate did not improve the supported checks.');
          return this.completeArtifact(designFallback);
        }
        return this.completeArtifact(artifact);
      } catch (error: unknown) {
        if (error instanceof OperationCancelledError) throw error;
        previousError = this.safeDetail(error instanceof Error ? error.message : 'Unknown build failure.');
        const label = error instanceof GeminiRequestError ? 'Model request failed' :
          previousError.startsWith('TypeScript check failed') ? 'TypeScript check failed' :
          previousError.startsWith('Runtime startup error') || previousError.includes('startup timed out') ? 'Startup check failed' :
          'Build check failed';
        this.record('error', label, previousError);
        this.debug.update((value) => ({ ...value, validationError: previousError,
          diagnostics: [...value.diagnostics, previousError], elapsedMs: Math.round(performance.now() - this.startedAt) }));
        if (designFallback && designRepairPending) {
          this.record('info', 'Keeping the working app', 'The optional design polish failed; the checked version is still available.');
          return this.completeArtifact(designFallback);
        }
        if (error instanceof GeminiRequestError) {
          serviceError = error;
          break;
        }
      }
    }
    if (designFallback) return this.completeArtifact(designFallback);
    if (serviceError) throw serviceError;
    throw new Error('I could not finish a working app after three attempts. Existing apps and saved data were kept. See the activity log for the failed check.');
  }

  private completeArtifact(artifact: CodeAppArtifact): CodeAppArtifact {
    this.previewCandidate.set(artifact);
    this.debug.update((value) => ({ ...value, elapsedMs: Math.round(performance.now() - this.startedAt) }));
    const metrics = this.debug();
    artifact.buildMetrics = {
      attempts: metrics.generationAttempts,
      elapsedMs: metrics.elapsedMs,
      promptTokens: metrics.promptTokens,
      outputTokens: metrics.outputTokens,
    };
    return artifact;
  }

  private formatCandidate(candidate: UnpackedPackage): string {
    return `${PACKAGE_MARKERS.manifest}\n${JSON.stringify(candidate.manifest)}\n${PACKAGE_MARKERS.source}\n${candidate.source.slice(0, 20_000)}\n${PACKAGE_MARKERS.css}\n${candidate.css.slice(0, 4_000)}\n${PACKAGE_MARKERS.end}`;
  }

  private validatePackage(value: UnpackedPackage): GeneratedPackage {
    const manifest = validateManifest(value.manifest);
    if (!value.source || value.source.length > 32_000 || value.css.length > 8_000) {
      throw new Error(`Generated code exceeded the app limits: TSX ${value.source.length.toLocaleString()}/32,000 characters, CSS ${value.css.length.toLocaleString()}/8,000 characters. Keep the next version smaller.`);
    }
    return { manifest, source: value.source, css: value.css };
  }

  async inspectCandidate(artifact: CodeAppArtifact, logIssues = false): Promise<RenderedUiSummary | null> {
    const signal = this.runController?.signal;
    const runtime = await waitCancellable(this.compiler.getReactRuntime(), signal);
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:375px;height:667px;visibility:hidden';
    const testId = `test-${crypto.randomUUID()}`;
    let close: () => void = () => undefined;
    let summary: RenderedUiSummary | null = null;
    let summaryError = '';
    let stopListening = () => {};
    let readyTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (error?: Error): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          clearTimeout(readyTimeout);
          stopListening();
          error ? reject(error) : resolve();
        };
        const timeout = setTimeout(() => finish(new Error('App startup timed out.')), 6_000);
        const stop = () => finish(new OperationCancelledError());
        signal?.addEventListener('abort', stop, { once: true });
        stopListening = () => signal?.removeEventListener('abort', stop);
        if (signal?.aborted) { stop(); return; }
        close = this.bridge.attach(frame, testId, artifact.manifest, {
          ready: () => { readyTimeout = setTimeout(() => finish(), 2_500); },
          error: (message) => finish(new Error(`Runtime startup error: ${message}`)),
          changed: () => undefined,
          uiSummary: (value) => { summary = value; finish(); },
          uiSummaryError: (message) => { summaryError = message; },
        });
        frame.srcdoc = codeAppDocument(artifact, runtime);
        document.body.append(frame);
      });
      if (summaryError && logIssues) this.record('info', 'Rendered check issue', summaryError);
      return summary;
    } finally {
      stopListening();
      clearTimeout(readyTimeout);
      close();
      frame.remove();
      await this.store.deleteApp(testId);
    }
  }
}
