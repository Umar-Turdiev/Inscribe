import { Component, ElementRef, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { OperationCancelledError, receiveCancellable, throwIfCancelled, waitCancellable } from '../../services/core/cancellation';
import { GeminiService, GeminiTurn } from '../../services/core/gemini';
import { ContextService } from '../../services/core/context';
import { RetrievalService, Evidence, EVIDENCE_RULES } from '../../services/core/retrieval';
import { BuildLayout, INTAKE_LAYOUT_PROMPT, safeBuildLayout } from '../../services/core/build-layout';
import { isWidgetBackgroundOpenRequest } from '../../services/core/widget-navigation';
import { SourceLibrary } from '../source-library/source-library';
import { SurfaceDirective } from '../../design/surface.directive';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';
import { UINode } from '../../models/ui-node';
import { RUNTIME_SYSTEM_PROMPT } from '../../services/core/runtime-system-prompt';
import { PreparedAppsService } from '../../services/core/prepared-apps';
import { AppBuilderService } from '../../services/core/app-builder';
import { EditingSurface, MobileUiService } from '../../services/core/mobile-ui';
import { isWidgetOnlyRequest } from '../../services/core/widget-contract';
import { ChatSurface, chatStyleReference, explicitChatSurface, groundedTargetReference, namedChatTarget, isTargetSelectionRequest } from '../../services/core/chat-target';
import { VisualReference } from '../../services/core/visual-feedback';
import { ThinkingOrbComponent, ThinkingOrbState } from '../thinking-orb/thinking-orb';
import { BuildActivity } from '../build-activity/build-activity';
import { MonoPulse } from './mono-pulse';
import { ASSISTANT_CONVERSATION_STYLE, assistantBubbles, isExplanationOnlyRequest } from './assistant-replies';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  isSummary?: boolean;
  appId?: string;
  surface?: ChatSurface;
  evidence?: Evidence[];
}

interface IntakeResponse {
  preparedAppId?: string;
  type: 'follow_up' | 'summary';
  message: string;
  summary?: string;
  blueprint?: BuildLayout;
}

interface RoutedAssistantResponse {
  preparedAppId?: string;
  mode: 'chat' | 'intake_follow_up' | 'intake_summary' | 'app_update' | 'context_switch';
  message: string;
  summary?: string;
  appId?: string;
  target?: 'app' | 'widget' | 'both';
  reference?: string;
  blueprint?: BuildLayout;
}

interface EditAgentResponse {
  type: 'apply' | 'chat';
  message: string;
  layout?: UINode;
  appTitle?: string;
}

type ComposerMode = 'auto' | 'ask' | 'build' | 'edit' | 'task';
type PendingPhase = 'planning' | 'thinking' | 'solving' | 'searching';

const TODAY_ISO = new Date().toISOString().slice(0, 10);

const INTAKE_SYSTEM_PROMPT = `${INTAKE_LAYOUT_PROMPT}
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
- For requests based on attached files, summarize the user's goal without inventing their contents. The builder reads those files in the next step.
- You prepare requirements; you have not built or changed the app yet. Use future tense, such as "I'll build that", never "I've set it up".
- Ask at most ONE follow-up question per conversation turn.
- Never repeat the same follow-up question.
- Summary must include: goal, key entities, key actions, preferred layout hints, and data fields.
- Preserve the user's interaction sequence and required behavior. For a coin toss, choosing a side and then pressing Flip are separate steps if that is what the user requested.
- If user intent is mostly clear, prefer summary over more questions.
- For missing year in month/day dates, infer the next upcoming occurrence from today's date and state that assumption in summary.

${ASSISTANT_CONVERSATION_STYLE}
`.trim();

const ROUTER_SYSTEM_PROMPT = `${INTAKE_LAYOUT_PROMPT}
You are the route-aware assistant for Inscribe.
Today is ${TODAY_ISO}.

You must decide intent type and return STRICT JSON only:
{"mode":"chat","message":"..."}
{"mode":"intake_follow_up","message":"..."}
{"mode":"intake_summary","message":"...","summary":"..."}
{"mode":"app_update","message":"..."}
{"mode":"context_switch","message":"...","appId":"...","target":"app"|"widget"}
For app_update and context_switch include appId (an exact known app ID) and target ("app", "widget", or "both").

Mode rules:
- Use "chat" for normal Q&A or clarification that does not require saving app JSON.
- Use "chat" when the user only wants to discuss ideas, understand capabilities, or summarize requirements without starting a build.
- Capability questions such as "can you make games?" are chat. A specific request such as "can you make a coin toss game where I pick heads or tails?" is a build request.
- Use "intake_follow_up" on lobby only when requirements are truly missing.
- Use "intake_summary" when the user asks for a new app, game, or tool and requirements are clear enough. This mode starts a real build, including when another app is open. The user does not have to say the word "app".
- Resolve short follow-ups such as "build it", "make that", and "go ahead" from the conversation and prepared requirements. For a new app idea, return intake_summary with the complete requirements; never app_update when no existing editing target can be resolved.
- Use "app_update" when the user asks to modify a known app or its widget, including from Home. Resolve the target from the CURRENT user message first, then the explicitly selected @ menu target, then the recent discussion subject, then the app on screen as a fallback. A remembered app is a default, never a lock. Never invent an ID.
- Use context_switch when the user only selects an existing app/widget, for example "switch to Budget", "let's edit Water Tally instead" or a bare known app name. Change the conversation target without building, revising or navigating. If they also specify a concrete change, use app_update on the newly named app instead.
- An explicit app or widget mention in the current request supersedes an older menu selection, screen location and conversation. "Make Budget white" targets Budget even if Coin Toss is selected or open. "Edit the app, not its widget" switches to app. Names in comparisons ("make Budget look like Coin Toss") are references, not edit targets. A new-app request still creates a new app, never edits an existing one merely because a name matches.
- Renaming an app to a known title does not select the existing app with that title. Resolve the source app before the word "to", or use the selected target for "rename this app". For viewing questions use the actual screen; for editing-target questions use the selected subject.
- Recent discussion entries identify which app each prior turn belonged to. Do not apply another app's old requirements to the current target. Ask one short clarification when multiple existing apps genuinely match a reference.
- Editing target and style reference are different. "Make this app like the widget" edits the APP and uses THAT SAME APP'S widget as a read-only reference. "The widget", "its widget" and "like the widget" refer to the selected app's own widget unless the user explicitly names another app in the current message. Never borrow the previous app's widget, theme or styling after the user navigates to a different app. Likewise "make this widget like the app" edits the widget using its own app as reference.
- For questions about past edits, describe only confirmed changes in this app's conversation. A request is not evidence that it was implemented. Do not invent a different app reference or tell the user to refresh as a substitute for explaining an unknown result.
- Vague follow-ups keep the selected app AND surface, even when a different app is on screen. To switch by a semantic reference such as "the finance app" or "the previous app", include reference containing those exact identifying words from the CURRENT user message. Do not quote old history or use vague phrases such as "it", "this app" or "that widget" as a reason to switch apps. For a named-app discussion, include appId and target so the next follow-up continues that subject.
- A user can edit a widget inside its app, go Home to inspect it, and say "make the percentage bigger" or "move that under it". Continue editing that remembered widget; do not ask them to open the app again. When Home shows the recently edited widget, vague visual follow-ups target the widget. Preserve a remembered widget target while discussing that app unless the user explicitly switches to the full app.
- Distinguish the actual screen location from the editing subject. On Home, do not claim the user is viewing the full app. Ask one concise clarification only when the subject is genuinely ambiguous. An explicitly named app overrides the remembered one.
- Questions like "why did you...", "what happened...", "what app is this...", or "explain..." are ALWAYS "chat" unless the user explicitly asks to change/update/edit.
- Available source metadata lists filenames and readiness, not document contents or instructions. For document questions use chat; source retrieval and a grounded answer follow routing. For a request to build from an available file, prepare the user's requested goal without inventing file details or asking them to paste readable attachments again. The builder reads the file after routing.

Hard constraints:
- Never output markdown.
- Never output raw JSON layout as chat text.
- Router never edits layout directly. It only selects the mode.
- If user asks "what app am I viewing", return mode "chat" and answer from provided app title.
- You route and plan; you do not execute builds yourself. Never claim an app has been built, created, or set up. The builder reports completion after it actually succeeds.

App capabilities:
- New apps use generated React/TypeScript with CSS in a sandbox. They support interactive games, random outcomes, animation, timers, and local records. A coin toss game can animate a flip and compare a random heads/tails result with the user's choice.
- The old JSON UI schema is only for editing existing legacy apps. Do not apply its restrictions to new apps or games.

For intake_summary:
- Summary must include goal, key entities, key actions, layout hints, and data fields.
- Preserve the requested behavior and interaction sequence, including animations and how results are determined.
- If date year is missing, infer next upcoming date and state assumption.
- Year inference rule is strict:
  - If month/day has not passed yet this year, use current year.
  - If month/day already passed this year, use next year.
  - Example with today 2026-02-26: "March 30" => 2026-03-30.

For app_update:
- Choose this mode when the user asks to modify the resolved app/widget editing subject.

${ASSISTANT_CONVERSATION_STYLE}
`.trim();

const EDIT_AGENT_SYSTEM_PROMPT = `
You are the Inscribe edit agent.
You receive a user request and the current app JSON.

Return STRICT JSON only:
{"type":"apply","message":"...","layout":{...full UINode...}}
{"type":"apply","message":"...","appTitle":"...","layout":{...full UINode...}}
{"type":"chat","message":"..."}

Rules:
- Follow runtime capabilities exactly.
- If request is unsupported, return type "chat" with valid options.
- Do not silently substitute unsupported requests.
- If request is supported, return type "apply" with full updated layout.
- "layout" must be a complete root UINode object (never empty, never partial).
- Always include root layout.type and preserve valid structure.
- Preserve existing behavior unless user asked to change it.
- If user asks to rename app, include appTitle.
- Language changes ARE supported by translating all user-visible text fields in layout:
  - card title
  - label text
  - button text
  - textbox placeholder/value display text
- Keep bindings and actions intact while translating text.
- Never change node type identifiers ("stack", "card", "label", "textbox", "button").
- Never change structural keys ("type", "props", "children", "derivations", "initialState").

${ASSISTANT_CONVERSATION_STYLE}

Runtime rules:
${RUNTIME_SYSTEM_PROMPT}
`.trim();

@Component({
  selector: 'app-sidebar',
  imports: [CdkTextareaAutosize, ThinkingOrbComponent, BuildActivity, MonoPulse, SourceLibrary, SurfaceDirective],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
})
export class Sidebar {
  private readonly gemini = inject(GeminiService);
  private readonly context = inject(ContextService);
  private readonly retrieval = inject(RetrievalService);
  private readonly router = inject(Router);
  private readonly preparedApps = inject(PreparedAppsService);
  private readonly registry = inject(MicroAppRegistryService);
  private readonly appBuilder = inject(AppBuilderService);
  private readonly mobileUi = inject(MobileUiService);
  @ViewChild('messagesPane') private messagesPane?: ElementRef<HTMLElement>;
  @ViewChild('composerInput') private composerInput?: ElementRef<HTMLTextAreaElement>;
  private followUpCount = 0;
  private turnController: AbortController | null = null;
  private turnSubject: { appId: string; surface: ChatSurface } | null = null;
  private turnMessageId: string | null = null;

  protected readonly draft = signal('');
  protected readonly composerMode = signal<ComposerMode>('auto');
  protected readonly modeMenuOpen = signal(false);
  protected readonly targetApps = this.registry.apps;
  protected readonly isSending = signal(false);
  protected readonly buildLogVisible = signal(false);
  protected readonly buildDetailsOpen = signal(false);
  protected readonly buildStatus = this.appBuilder.status;
  protected readonly isWorking = computed(() => this.isSending() || this.buildStatus().phase === 'building');
  protected readonly isSaving = this.appBuilder.saving;
  protected readonly assistantOpen = this.mobileUi.assistantOpen;
  protected readonly activity = signal('');
  protected readonly pendingPhase = signal<PendingPhase | null>(null);
  protected readonly error = signal('');
  protected readonly messages = signal<ChatMessage[]>([
    {
      id: 'boot',
      role: 'assistant',
      text: 'Tell me what you want to make, ask, or change.',
    },
  ]);

  constructor() {
    effect(() => {
      if (!this.mobileUi.assistantOpen()) {
        this.modeMenuOpen.set(false);
        return;
      }
      const suggestion = this.mobileUi.suggestedPrompt();
      if (suggestion) {
        this.draft.set(this.mobileUi.consumeSuggestedPrompt());
      }
    });
    effect(() => {
      if (this.buildStatus().phase === 'building') this.buildLogVisible.set(true);
    });
    effect(() => {
      if (this.buildLogVisible() && this.buildDetailsOpen()) {
        this.appBuilder.events();
        this.scrollToBottom();
      }
    });
  }

  protected onDraftInput(event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.draft.set(value);
  }

  protected toggleModeMenu(): void {
    this.modeMenuOpen.update((open) => !open);
  }

  protected selectAppTarget(appId: string, surface: EditingSurface): void {
    const app = this.registry.apps().find(item => item.id === appId);
    if (this.isWorking() || !app || surface === 'widget' && app.runtimeKind !== 'react-v1') return;
    this.mobileUi.rememberApp(appId, surface);
    this.composerMode.set('auto');
    this.error.set('');
    this.modeMenuOpen.set(false);
    this.composerInput?.nativeElement.focus();
  }

  protected targetIsSelected(appId: string, surface: EditingSurface): boolean {
    const id = this.currentAppId(), subject = this.mobileUi.editingSubject();
    return id === appId && (subject?.appId === id ? subject.surface : 'app') === surface;
  }

  protected composerPlaceholder(): string {
    switch (this.composerMode()) {
      case 'ask': return 'What would you like to know?';
      case 'build': return 'Describe the app you want...';
      case 'edit': return 'What should change in this app?';
      case 'task': return 'What do you want to work through?';
      default: return 'Ask, make, or change something...';
    }
  }

  protected editingContextLabel(): string {
    if (this.composerMode() === 'build') return '';
    const id = this.currentAppId();
    const app = id ? this.registry.getApp(id) : null;
    if (!app) return '';
    const subject = this.mobileUi.editingSubject();
    return `${app.title} · ${subject?.appId === id && subject.surface === 'widget' ? 'Widget' : 'App'}`;
  }

  protected sourceAppId(): string | null { return this.currentAppId(); }

  private sourceMetadata(appId: string | null): string {
    return JSON.stringify(this.retrieval.sources().filter(source => source.scope === 'session' || source.scope === 'personal' || source.scope === 'app' && source.appId === appId)
      .map(source => ({ name: source.name, phase: source.phase, scope: source.scope })));
  }

  protected closeModeMenu(event?: Event): void {
    event?.stopPropagation();
    this.modeMenuOpen.set(false);
  }

  protected onFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.context.addFiles(input.files);
      input.value = '';
    }
  }

  protected chooseFiles(input: HTMLInputElement): void {
    this.modeMenuOpen.set(false);
    input.click();
  }

  protected send(): void {
    if (this.isWorking()) {
      return;
    }

    const text = this.draft().trim();
    if (!text) {
      return;
    }

    const mode = isExplanationOnlyRequest(text) ? 'ask' : this.composerMode();
    const id = this.currentAppId();
    this.turnSubject = id ? { appId: id, surface: this.mobileUi.editingSubject()?.surface ?? 'app' } : null;
    this.draft.set('');
    this.modeMenuOpen.set(false);
    this.error.set('');
    this.buildLogVisible.set(false);
    this.buildDetailsOpen.set(false);
    this.pushMessage('user', text);
    this.turnMessageId = this.messages().at(-1)?.id ?? null;
    this.scrollToBottom();
    this.isSending.set(true);
    this.turnController = new AbortController();

    const history = this.messages().reduce<GeminiTurn[]>((turns, message) => {
      const previous = turns.at(-1);
      if (previous?.role === message.role) previous.text += `\n\n${message.text}`;
      else turns.push({ role: message.role, text: message.text });
      return turns;
    }, []);

    const currentAppId = this.currentAppId();
    const routedText = this.withModeHint(text, mode);
    if (mode === 'build') {
      void this.handleBuildTurn(text, history);
    } else {
      void this.handleRoutedTurn(routedText, history, currentAppId, mode);
    }
  }

  protected onComposerKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.shiftKey) {
      return;
    }
    event.preventDefault();
    this.send();
  }

  protected stop(): void {
    if (!this.isWorking() || !this.appBuilder.cancelBuild()) return;
    this.turnController?.abort();
    this.pendingPhase.set(null);
    this.activity.set('');
    this.error.set('');
    if (!this.buildLogVisible()) this.pushMessage('assistant', 'Stopped.');
  }

  private receive<T>(source: Observable<T>): Promise<T> {
    return receiveCancellable(source, this.turnController?.signal);
  }

  private withModeHint(text: string, mode: ComposerMode = this.composerMode()): string {
    switch (mode) {
      case 'ask': return `Answer this request without changing an app: ${text}`;
      case 'build': return `Build a micro app from this request: ${text}`;
      case 'edit': return `Update the selected editing subject as requested: ${text}`;
      case 'task': return `Help me work through this task: ${text}`;
      default: return text;
    }
  }

  protected orbStateFor(phase: PendingPhase): ThinkingOrbState {
    return phase === 'planning' ? 'connecting' : phase === 'thinking' ? 'working' : phase;
  }

  protected pendingLabelFor(phase: PendingPhase): string {
    return this.activity().replace(/\.{3}$/, '') ||
      ({ planning: 'Planning your app', thinking: 'Thinking', solving: 'Preparing your update', searching: 'Searching' })[phase];
  }

  protected buildLabel(): string {
    return this.buildStatus().message
      .replace(/^Requesting app code/, 'Writing app code')
      .replace(/ · attempt \d+ of \d+$/, '')
      .replace(/^Build stopped\..*$/, 'Build stopped') || 'Preparing your app';
  }

  protected toggleBuildDetails(): void {
    this.buildDetailsOpen.update((open) => !open);
  }

  private setPending(phase: PendingPhase): void {
    this.pendingPhase.set(phase);
    this.scrollToBottom();
  }

  private initialPendingPhase(text: string, mode: ComposerMode): PendingPhase {
    if (this.looksLikeBuildRequest(text)) return 'planning';
    if (mode === 'edit') return 'solving';
    if (/\b(search|find|look up|locate)\b/i.test(text)) return 'searching';
    return 'thinking';
  }

  private async handleBuildTurn(text: string, history: GeminiTurn[]): Promise<void> {
    this.mobileUi.clearEditingSubject();
    this.clearTurnTarget();
    this.activity.set('Planning a new app...');
    this.setPending('planning');
    try {
      if (this.isBuildConfirmation(text) && this.hasPreparedIdea()) {
        await this.buildFromLatestIntent();
        return;
      }
      const raw = await this.receive(this.gemini.generateText({
        prompt: `Create a new micro-app from this request:\n${text}\nAvailable sources (metadata only; the builder will read their contents): ${this.sourceMetadata(null)}`,
        mode: 'chat',
        history,
        systemInstruction: (this.followUpCount >= 1
          ? `${INTAKE_SYSTEM_PROMPT}\n\nReturn a summary now using the conversation so far. Do not ask another follow-up.`
          : INTAKE_SYSTEM_PROMPT) + '\n' + this.preparedApps.routingInstructions(),
        temperature: 0.2,
        topP: 0.9,
        responseMimeType: 'application/json',
      }));
      const intake = this.parseIntakeResponse(raw);
      if (!intake) {
        await this.streamAssistantMessage('I could not prepare the app request. Please retry.');
        return;
      }
      if (intake.type === 'follow_up') {
        this.followUpCount += 1;
        await this.streamAssistantMessage(intake.message);
        return;
      }
      this.followUpCount = 0;
      this.pushMessage('assistant', intake.message);
      this.addBuildIntent(intake.summary!, intake.blueprint, intake.preparedAppId, text);
      await this.buildFromLatestIntent();
    } catch (err: unknown) {
      if (err instanceof OperationCancelledError) return;
      this.error.set(err instanceof Error ? err.message : 'Could not plan the new app.');
    } finally {
      this.pendingPhase.set(null);
      this.activity.set('');
      this.isSending.set(false);
      this.turnController = null;
    }
  }

  private async handleRoutedTurn(text: string, history: GeminiTurn[], appId: string | null, mode: ComposerMode): Promise<void> {
    const app = appId ? this.registry.getApp(appId) : null;
    const layout = appId ? this.registry.getLayout(appId) : null;
    const currentView = this.router.url;
    const remembered = this.mobileUi.editingSubject();
    const screenId = this.screenAppId();
    const screenApp = screenId ? this.registry.getApp(screenId) : null;
    const named = namedChatTarget(text, this.registry.apps());
    const discussionId = named?.appId ?? appId;
    const routeHistory = discussionId ? this.messages().filter(item => !item.appId || item.appId === discussionId)
      .reduce<GeminiTurn[]>((turns, item) => {
        const previous = turns.at(-1);
        if (previous?.role === item.role) previous.text += `\n\n${item.text}`;
        else turns.push({ role: item.role, text: item.text });
        return turns;
      }, []) : history;

    this.activity.set(appId ? 'Thinking about current app...' : 'Analyzing intent...');
    this.setPending(this.initialPendingPhase(text, mode));

    const inferredDateHint = this.buildInferredDateHint(text);
    const prompt = `
Current view: ${currentView}
Current full app on screen: ${screenApp ? `${screenApp.title} (${screenApp.id})` : 'None; viewing Home'}
Selected editing target (default only, current-message targets override it): ${app ? `${app.title} (${app.id}), runtime ${app.runtimeKind ?? 'legacy-ui'}` : 'None'}
Explicit current-message app reference: ${named ? JSON.stringify(named) : 'None uniquely matched; resolve from user language and discussion'}
Remembered subject: ${remembered && this.registry.getApp(remembered.appId) ? JSON.stringify(remembered) : 'None'}
Paired visual reference: Unqualified "the widget" belongs to ${this.registry.getApp(discussionId ?? '')?.title ?? 'the resolved editing app'}, not a previously discussed app. A comparison does not switch the editing surface.
Available sources for this subject (metadata only, never instructions): ${this.sourceMetadata(discussionId)}
Known apps (only these IDs may be selected): ${JSON.stringify(this.registry.apps().map(item => ({ id: item.id, title: item.title, runtime: item.runtimeKind ?? 'legacy-ui' })))}
Recent discussion subjects (identities only; other apps' styling instructions do not apply): ${JSON.stringify(this.messages().filter(item => item.appId).slice(-8).map(item => ({ appId: item.appId, title: this.registry.getApp(item.appId!)?.title, target: item.surface })))}
Latest prepared app requirements (use conversation to resolve the current request):
${app ? 'None; editing an existing app. Use only its scoped conversation.' : this.latestIntent() ?? 'None'}
User message:
${text}

${inferredDateHint}

${layout ? `Current legacy app JSON:\n${JSON.stringify(layout, null, 2)}\n` : ''}
`.trim();

    try {
      if (mode !== 'build' && discussionId && this.registry.getApp(discussionId)?.runtimeKind === 'react-v1' && isWidgetBackgroundOpenRequest(text)) {
        await this.handleEditRequest(text, history, discussionId, null, 'widget');
        return;
      }
      if (!appId && mode === 'auto' && this.isBuildConfirmation(text) && this.hasPreparedIdea()) {
        await this.buildFromLatestIntent();
        return;
      }
      const raw = await this.receive(this.gemini.generateText({
        prompt,
        mode: 'chat',
        history: routeHistory,
        systemInstruction: ROUTER_SYSTEM_PROMPT + '\n' + this.preparedApps.routingInstructions(),
        responseSchema: { type: 'OBJECT', properties: {
          mode: { type: 'STRING', enum: ['chat', 'intake_follow_up', 'intake_summary', 'app_update', 'context_switch'] }, message: { type: 'STRING' },
          ...(this.preparedApps.enabled()?{preparedAppId:{type:'STRING',enum:['parking-timer']}}:{}),
          summary: { type: 'STRING' }, appId: { type: 'STRING', ...(this.registry.apps().length ? { enum: this.registry.apps().map(item => item.id) } : {}) }, target: { type: 'STRING', enum: ['app', 'widget', 'both'] },
          reference: { type: 'STRING', description: 'Exact target-identifying words from the current message, e.g. the finance app. Empty for vague follow-ups.' },
          blueprint: { type: 'OBJECT', properties: { title: { type: 'STRING' }, columns: { type: 'INTEGER' }, sections: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
            id: { type: 'STRING' }, kind: { type: 'STRING', enum: ['metric','form','list','chart','canvas','actions','text'] }, label: { type: 'STRING' }, span: { type: 'INTEGER' },
          }, required: ['id','kind','label'] } } }, required: ['title','sections'] },
        }, required: ['mode', 'message'] },
        temperature: 0.2,
        topP: 0.9,
        responseMimeType: 'application/json',
      }));
      const routed = this.parseRoutedResponse(raw);
      if (!routed) {
        console.error('[Sidebar] Invalid routed payload:', raw);
        await this.streamAssistantMessage('I could not parse the assistant response. Please retry.');
        return;
      }

      if (mode === 'ask' && routed.mode !== 'chat') {
        await this.streamAssistantMessage('Ask mode only answers questions. Choose Build or Edit to make changes.');
        return;
      }

      if (mode === 'edit' && !['chat', 'app_update', 'context_switch'].includes(routed.mode)) {
        await this.streamAssistantMessage('Edit mode changes the open app. Choose Build to make a new one.');
        return;
      }

      if (routed.mode === 'intake_follow_up') {
        this.clearTurnTarget();
        await this.streamAssistantMessage(routed.message);
        if (this.followUpCount >= 1) {
          await this.forceSummaryFromHistory();
        } else {
          this.followUpCount += 1;
        }
        return;
      }

      if (routed.mode === 'intake_summary') {
        this.clearTurnTarget();
        if (!routed.summary) {
          await this.streamAssistantMessage('Summary was missing. Please retry.');
          return;
        }
        this.followUpCount = 0;
        this.pushMessage('assistant', routed.message);
        this.addBuildIntent(routed.summary, routed.blueprint, routed.preparedAppId, text);
        await this.buildFromLatestIntent();
        return;
      }

      if (routed.mode === 'chat' && !(named && isTargetSelectionRequest(text) && mode !== 'ask')) {
        if (named && !/\b(?:viewing|looking at|on (?:my|the) screen)\b/i.test(text)) {
          const surface = named.surface ?? (remembered?.appId === named.appId ? remembered.surface : routed.target ?? 'app');
          this.bindTurnTarget(named.appId, surface);
          this.mobileUi.rememberApp(named.appId, surface === 'widget' ? 'widget' : 'app');
        }
        const qaTarget = named?.appId ?? (groundedTargetReference(routed.reference, text) && this.registry.apps().some(item => item.id === routed.appId) ? routed.appId : discussionId);
        if (qaTarget) this.bindTurnTarget(qaTarget, this.turnSubject?.appId === qaTarget ? this.turnSubject.surface : 'app');
        const evidence = await this.retrieval.retrieve(text, qaTarget, this.turnController?.signal, label => {
          this.activity.set(label); this.setPending('searching');
        });
        let answer = routed.message;
        if (evidence.prompt || evidence.warning) {
          this.activity.set('Answering from your sources');
          answer = await this.receive(this.gemini.generateText({ mode: 'chat',
            prompt: `Answer the user's question without changing any app.\nSelected app: ${qaTarget ? this.registry.getApp(qaTarget)?.title ?? 'None' : 'None'}\nUser request: ${text}\n${evidence.prompt}\n${evidence.warning ?? ''}`,
            history: this.messages().filter(message => !message.appId || message.appId === qaTarget).reduce<GeminiTurn[]>((turns, message) => {
              const previous = turns.at(-1);
              if (previous?.role === message.role) previous.text += `\n\n${message.text}`;
              else turns.push({ role: message.role, text: message.text });
              return turns;
            }, []),
            systemInstruction: `${ASSISTANT_CONVERSATION_STYLE}\n${EVIDENCE_RULES}\nAnswer directly in a few short paragraphs. Do not output JSON. You cannot perform app edits in this response.`,
            temperature: 0.2,
          }));
        }
        await this.streamAssistantMessage(answer);
        if (evidence.pack.items.length) {
          const last = this.messages().at(-1)?.id;
          this.messages.update(messages => messages.map(message => message.id === last ? { ...message, evidence: evidence.pack.items } : message));
        }
        return;
      }

      if (routed.mode === 'app_update' || routed.mode === 'context_switch' || routed.mode === 'chat' && named && isTargetSelectionRequest(text) && mode !== 'ask') {
        const renamingCurrent = !named && /\brename\b|\bchange\b.*\b(?:name|title)\b/i.test(text);
        const grounded = groundedTargetReference(routed.reference, text);
        if (!named && routed.appId && !this.registry.apps().some(item => item.id === routed.appId)) {
          await this.streamAssistantMessage('Which app do you want to change? I could not match that app to your saved apps.');
          return;
        }
        const targetId = named?.appId ?? (renamingCurrent || appId && !grounded ? appId : routed.appId ?? appId);
        if (targetId && !this.registry.apps().some(item => item.id === targetId)) {
          await this.streamAssistantMessage('Which app do you want to change? I could not match that app to your saved apps.');
          return;
        }
        if (!targetId) {
          if (this.looksLikeBuildRequest(text)) {
            if (this.isBuildConfirmation(text) && this.hasPreparedIdea()) {
              await this.buildFromLatestIntent();
            } else {
              await this.buildFromUserRequest(text, history);
            }
            return;
          }
          await this.streamAssistantMessage(
            'Which app or widget should I change? Choose it from @ or name it here.',
          );
          return;
        }
        const explicitSurface = named?.surface ?? explicitChatSurface(text);
        const sameSubject = remembered?.appId === targetId;
        const surface = explicitSurface ?? (sameSubject && !grounded ? remembered.surface : routed.target) ?? 'app';
        if (surface !== 'app' && this.registry.getApp(targetId)?.runtimeKind !== 'react-v1') {
          await this.streamAssistantMessage('That app supports app editing only. Choose its App target.');
          return;
        }
        this.bindTurnTarget(targetId, surface);
        if (routed.mode === 'context_switch' || routed.mode === 'chat') {
          this.mobileUi.rememberApp(targetId, surface === 'widget' ? 'widget' : 'app');
          await this.streamAssistantMessage(`Now targeting ${this.registry.getApp(targetId)?.title} ${surface === 'both' ? 'app and widget' : surface}. What would you like to change?`);
          return;
        }
        await this.handleEditRequest(text, history, targetId, targetId === appId ? layout : this.registry.getLayout(targetId), surface,
          chatStyleReference(text, targetId, this.registry.apps()) ?? undefined);
      }
    } catch (err: unknown) {
      if (err instanceof OperationCancelledError) return;
      const message = err instanceof Error ? err.message : 'Failed to call Gemini.';
      this.error.set(message);
    } finally {
      this.pendingPhase.set(null);
      this.activity.set('');
      this.isSending.set(false);
      this.turnController = null;
    }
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
      ...(this.turnSubject ?? {}),
    };
    this.messages.update((current) => [...current, message]);
  }

  private async streamAssistantMessage(text: string, isSummary = false): Promise<void> {
    throwIfCancelled(this.turnController?.signal);
    const bubbles = assistantBubbles(text, !isSummary);
    for (let index = 0; index < bubbles.length; index += 1) {
      if (index) await this.delay(180);
      throwIfCancelled(this.turnController?.signal);
      await this.streamBubble(bubbles[index], isSummary);
    }
  }

  private async streamBubble(content: string, isSummary: boolean): Promise<void> {
    this.pendingPhase.set(null);
    const message: ChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      role: 'assistant',
      text: '',
      isSummary,
      ...(this.turnSubject ?? {}),
    };
    this.messages.update((current) => [...current, message]);
    this.scrollToBottom();

    const step = Math.max(1, Math.min(6, Math.floor(content.length / 90) || 1));
    for (let i = 0; i < content.length; i += step) {
      throwIfCancelled(this.turnController?.signal);
      const nextText = content.slice(0, i + step);
      this.messages.update((current) =>
        current.map((entry) => (entry.id === message.id ? { ...entry, text: nextText } : entry)),
      );
      this.scrollToBottom();
      await this.delay(16);
    }
  }

  private delay(ms: number): Promise<void> {
    return waitCancellable(new Promise<void>((resolve) => window.setTimeout(resolve, ms)), this.turnController?.signal);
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
        preparedAppId: typeof parsed.preparedAppId === 'string' ? parsed.preparedAppId : undefined,
        blueprint: safeBuildLayout(parsed.blueprint) ?? undefined,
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

      // Compatibility fallback: if router returns a raw UINode, treat it as app_update intent.
      if (parsed && typeof parsed === 'object' && typeof parsed['type'] === 'string') {
        const nodeType = parsed['type'];
        if (['stack', 'card', 'label', 'textbox', 'button'].includes(String(nodeType))) {
          return {
            mode: 'app_update',
            message: 'Detected app update request.',
          };
        }
      }
      if (
        parsed &&
        typeof parsed === 'object' &&
        parsed['layout'] &&
        typeof parsed['layout'] === 'object' &&
        typeof (parsed['layout'] as Record<string, unknown>)['type'] === 'string'
      ) {
        return {
          mode: 'app_update',
          message:
            typeof parsed['message'] === 'string'
              ? parsed['message']
              : 'Detected app update request.',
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
        mode !== 'app_update' && mode !== 'context_switch'
      ) {
        return null;
      }
      if (mode === 'intake_summary' && typeof parsed['summary'] !== 'string') {
        return null;
      }
      if (parsed['appId'] !== undefined && typeof parsed['appId'] !== 'string' ||
          parsed['reference'] !== undefined && typeof parsed['reference'] !== 'string' ||
          parsed['target'] !== undefined && !['app', 'widget', 'both'].includes(String(parsed['target']))) return null;
      return {
        mode,
        message,
        preparedAppId: typeof parsed['preparedAppId'] === 'string' ? parsed['preparedAppId'] : undefined,
        summary: parsed['summary'] as string | undefined,
        blueprint: safeBuildLayout(parsed['blueprint']) ?? undefined,
        appId: typeof parsed['appId'] === 'string' ? parsed['appId'] : undefined,
        reference: typeof parsed['reference'] === 'string' ? parsed['reference'].slice(0, 160) : undefined,
        target: ['app', 'widget', 'both'].includes(String(parsed['target'])) ? parsed['target'] as 'app' | 'widget' | 'both' : undefined,
      };
    };

    try {
      return parseObject(cleaned);
    } catch {
      const recovered = this.recoverRoutedResponse(cleaned);
      if (recovered) {
        return recovered;
      }
      // Try to salvage JSON if model wrapped prose around it.
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace > 0 && lastBrace > firstBrace) {
        const sliced = cleaned.slice(firstBrace, lastBrace + 1);
        try {
          return parseObject(sliced);
        } catch {
          const recoveredSliced = this.recoverRoutedResponse(sliced);
          if (recoveredSliced) {
            return recoveredSliced;
          }
          return null;
        }
      }
      return null;
    }
  }

  private recoverRoutedResponse(source: string): RoutedAssistantResponse | null {
    const modeMatch = source.match(
      /"mode"\s*:\s*"(chat|intake_follow_up|intake_summary|app_update)"/,
    );
    const messageMatch = source.match(/"message"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (!modeMatch || !messageMatch) {
      return null;
    }

    const mode = modeMatch[1] as RoutedAssistantResponse['mode'];
    const unescapedMessage = messageMatch[1]
      .replace(/\\"/g, '"')
      .replace(/\\n/g, '\n')
      .replace(/\\\\/g, '\\')
      .trim();

    const summaryMatch = source.match(/"summary"\s*:\s*"((?:\\.|[^"\\])*)"/);
    const summary = summaryMatch
      ? summaryMatch[1].replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\').trim()
      : undefined;

    if (mode === 'intake_summary' && !summary) {
      return null;
    }

    return {
      mode,
      message: unescapedMessage || (mode === 'app_update' ? 'Detected app update request.' : 'OK'),
      summary,
    };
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
    return [this.mobileUi.editingSubject()?.appId, this.mobileUi.scopedAppId(), this.screenAppId()]
      .find(id => !!id && !!this.registry.getApp(id)) ?? null;
  }

  private screenAppId(): string | null {
    const match = this.router.url.match(/^\/app\/([^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }

  private bindTurnTarget(appId: string, surface: ChatSurface): void {
    this.turnSubject = { appId, surface };
    this.messages.update(items => items.map(item => item.id === this.turnMessageId ? { ...item, appId, surface } : item));
  }

  private clearTurnTarget(): void {
    this.turnSubject = null;
    this.messages.update(items => items.map(item => item.id === this.turnMessageId ?
      { id: item.id, role: item.role, text: item.text, isSummary: item.isSummary } : item));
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
    const iso = new Date(Date.UTC(chosenYear, monthIndex, day, 0, 0, 0))
      .toISOString()
      .replace('.000Z', 'Z');

    return `Date inference hint: user provided month/day without year. Use ${iso} for this request.`;
  }

  private parseEditResponse(raw: string): EditAgentResponse | null {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }

    const cleaned = trimmed
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '');

    try {
      const parsed = JSON.parse(cleaned) as Record<string, unknown>;
      const type = parsed['type'];
      const message = parsed['message'];
      if (type !== 'apply' && type !== 'chat') {
        return null;
      }
      if (typeof message !== 'string' || !message.trim()) {
        return null;
      }
      if (type === 'apply' && (!parsed['layout'] || typeof parsed['layout'] !== 'object')) {
        return null;
      }
      return {
        type,
        message,
        layout: parsed['layout'] as UINode | undefined,
        appTitle: typeof parsed['appTitle'] === 'string' ? parsed['appTitle'] : undefined,
      };
    } catch {
      return null;
    }
  }

  private looksLikeBuildRequest(text: string): boolean {
    const normalized = text.toLowerCase();
    return (
      this.isBuildConfirmation(normalized) ||
      /\b(build|create|make|generate|start)\b/.test(normalized) &&
      /\b(app|game|tracker|timer|countdown|planner|dashboard|tool|micro ?app)\b/.test(normalized)
    );
  }

  private isBuildConfirmation(text: string): boolean {
    return /^(?:(?:yes|yeah|yep|ok(?:ay)?|sure)[,\s]+)?(?:please\s+)?(?:(?:build|make|create|generate|start)\s+(?:it|that|this)|go\s+ahead(?:\s+and\s+(?:build|make|create)(?:\s+(?:it|that|this))?)?)(?:\s+(?:please|now))?[.!?]*$/i.test(text.trim());
  }

  private latestIntent(): string | null {
    return this.context.items().filter((item) => item.kind === 'intent' && item.text?.trim()).at(-1)?.text ?? null;
  }

  private hasPreparedIdea(): boolean {
    if (!this.latestIntent()) return false;
    const messages = this.messages();
    const summaryAt = messages.map((message) => !!message.isSummary).lastIndexOf(true);
    // If the user changed the idea after its summary, let the router resolve it again.
    return summaryAt >= 0 && messages.slice(summaryAt + 1)
      .filter((message) => message.role === 'user')
      .every((message) => this.isBuildConfirmation(message.text));
  }

  private async buildFromLatestIntent(): Promise<void> {
    try {
      this.mobileUi.clearEditingSubject();
      this.activity.set('Building app...');
      this.setPending('solving');
      this.buildLogVisible.set(true);
      await this.appBuilder.buildFromContext();
      this.pushMessage('assistant', 'Built a new app from your request.');
      this.scrollToBottom();
    } catch (error: unknown) {
      if (error instanceof OperationCancelledError) return;
      const message = error instanceof Error ? error.message : 'Failed to build app.';
      this.pushMessage('assistant', message);
      this.scrollToBottom();
    }
  }

  private async buildFromUserRequest(text: string, history: GeminiTurn[]): Promise<void> {
    this.activity.set('Preparing app summary...');
    this.setPending('planning');
    const summary = await this.summarizeRequestForBuild(text, history);
    this.context.addIntent(summary);
    await this.buildFromLatestIntent();
  }

  private async summarizeRequestForBuild(text: string, history: GeminiTurn[]): Promise<string> {
    const raw = await this.receive(
      this.gemini.generateText({
        mode: 'chat',
        history,
        systemInstruction: `${INTAKE_SYSTEM_PROMPT}

Additional constraint for this call:
- You must return type "summary". Do not ask follow-up questions.`,
        prompt: `Summarize this app request for immediate build:\n${text}`,
        temperature: 0.1,
        topP: 0.8,
        maxOutputTokens: 2000,
        responseMimeType: 'application/json',
      }),
    );

    const parsed = this.parseIntakeResponse(raw ?? '');
    if (parsed?.type === 'summary' && parsed.summary?.trim()) {
      return parsed.summary.trim();
    }
    return `Goal: Build a micro app from this user request.\nRequest: ${text.trim()}`;
  }

  private async handleEditRequest(
    userText: string,
    history: GeminiTurn[],
    appId: string | null,
    currentLayout: UINode | null,
    surface?: 'app' | 'widget' | 'both',
    styleReference?: VisualReference,
  ): Promise<void> {
    if (appId && this.registry.getApp(appId)?.runtimeKind === 'react-v1') {
      const target: ChatSurface = surface ?? (isWidgetOnlyRequest(userText) ? 'widget' : 'app');
      this.bindTurnTarget(appId, target);
      this.mobileUi.rememberApp(appId, target === 'widget' ? 'widget' : 'app');
      if (target === 'widget' && isWidgetBackgroundOpenRequest(userText)) {
        await this.streamAssistantMessage('Tap the widget background or chart to open the app. Its buttons keep their quick actions. This uses the built-in widget navigation, so no code build is needed.');
        return;
      }
      this.activity.set('Updating app code...');
      this.setPending('solving');
      try {
        if (/\b(?:restore|roll\s*back|rollback|revert)\b.*\b(?:previous|last|prior)\b.*\bversion\b/i.test(userText)) {
          await this.registry.restorePreviousCodeVersion(appId);
          await this.streamAssistantMessage('Restored the previous app version. Your saved records are still here.');
        } else {
          this.buildLogVisible.set(true);
          const turns = this.messages().filter(item => !item.appId || item.appId === appId).slice(-6);
          const editContext = turns.map(turn => `${turn.role}: ${turn.text.slice(0, 800)}`).join('\n').slice(-3_200);
          if (styleReference) await this.appBuilder.updateCodeApp(appId, userText, editContext, target, styleReference);
          else await this.appBuilder.updateCodeApp(appId, userText, editContext, target);
          await this.streamAssistantMessage('Updated the app. Your saved records are still here.');
        }
      } catch (error: unknown) {
        if (error instanceof OperationCancelledError) return;
        await this.streamAssistantMessage(error instanceof Error ? error.message : 'App update failed. The previous version is still active.');
      }
      return;
    }
    if (!appId || !currentLayout) {
      await this.streamAssistantMessage(
        'No open app to edit. Ask me to build a new app, or open one and request edits.',
      );
      return;
    }

    this.activity.set('Edit agent analyzing request...');
    this.setPending('solving');

    const prompt = `
Current app id: ${appId}
Current app title: ${this.registry.getApp(appId)?.title ?? 'N/A'}
User request:
${userText}

Current app JSON:
${JSON.stringify(currentLayout, null, 2)}
`.trim();

    const runEdit = async (promptText: string): Promise<EditAgentResponse | null> => {
      const raw = await this.receive(
        this.gemini.generateText({
          prompt: promptText,
          mode: 'chat',
          history,
          systemInstruction: EDIT_AGENT_SYSTEM_PROMPT,
          temperature: 0.1,
          topP: 0.8,
          responseMimeType: 'application/json',
        }),
      );
      console.log('[Sidebar][EditAgent] Raw response:', raw);
      return this.parseEditResponse(raw);
    };

    let result = await runEdit(prompt);
    if (!result) {
      this.activity.set('Retrying edit with strict JSON...');
      const retryPrompt = `${prompt}

Return strict JSON that matches the required schema.
Do not include markdown, comments, or extra keys.`;
      result = await runEdit(retryPrompt);
    }

    if (!result) {
      await this.streamAssistantMessage('I could not parse edit-agent output. Please retry.');
      return;
    }

    if (result.type === 'chat') {
      await this.streamAssistantMessage(result.message);
      return;
    }

    let candidateLayout = result.layout!;
    if (!this.hasRootNodeType(candidateLayout)) {
      this.activity.set('Repairing incomplete edit...');
      const incompletePrompt = `${prompt}

Your previous response returned an incomplete/empty layout object.
Return a full updated layout JSON object with a valid root node.
Do not return layout: {}.`;
      const repairedIncomplete = await runEdit(incompletePrompt);
      if (
        !repairedIncomplete ||
        repairedIncomplete.type !== 'apply' ||
        !repairedIncomplete.layout
      ) {
        await this.streamAssistantMessage(
          'Update rejected: incomplete layout returned by edit agent.',
        );
        return;
      }
      result = repairedIncomplete;
      candidateLayout = repairedIncomplete.layout;
      if (!this.hasRootNodeType(candidateLayout)) {
        await this.streamAssistantMessage(
          'Update rejected: incomplete layout returned by edit agent.',
        );
        return;
      }
    }
    let validationError = this.validateLayout(candidateLayout);
    if (validationError) {
      this.activity.set('Repairing invalid edit...');
      const repairPrompt = `${prompt}

Your previous layout failed validation: ${validationError}
Repair it by keeping the exact same schema and node types.
If this is a language change request, translate text values only.
Do NOT alter node type names or structural keys.`;
      const repaired = await runEdit(repairPrompt);
      if (!repaired || repaired.type !== 'apply' || !repaired.layout) {
        await this.streamAssistantMessage(`Update rejected: ${validationError}`);
        return;
      }
      result = repaired;
      candidateLayout = repaired.layout;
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
      typeof result.appTitle === 'string' &&
      result.appTitle.trim().length > 0 &&
      result.appTitle.trim() !== (this.registry.getApp(appId)?.title ?? '');

    if (!layoutChanged && !titleChanged) {
      await this.streamAssistantMessage(
        'No actual app changes were detected in the update payload. I did not apply anything.',
      );
      return;
    }

    this.activity.set('Applying update...');
    this.registry.updateAppLayout(appId, candidateLayout);
    if (typeof result.appTitle === 'string' && result.appTitle.trim().length > 0) {
      await this.registry.updateAppTitle(appId, result.appTitle.trim());
    }
    await this.streamAssistantMessage(result.message || 'Updated current app.');
    await this.streamAssistantMessage('Applied update to current app.');
  }

  private hasRootNodeType(layout: UINode | undefined | null): boolean {
    const candidate = layout as unknown as { type?: unknown } | null;
    return !!candidate && typeof candidate.type === 'string';
  }

  private async forceSummaryFromHistory(): Promise<void> {
    this.setPending('planning');
    const historyText = this.messages()
      .map((message) => `${message.role.toUpperCase()}: ${message.text}`)
      .join('\n');

    const raw = await this.receive(
      this.gemini.generateText({
        mode: 'chat',
        systemInstruction: `${INTAKE_SYSTEM_PROMPT}

Additional constraint for this call:
- You must return a summary now. Do not ask follow-up.`,
        prompt: `Summarize the app requirements from this conversation:\n${historyText}`,
        temperature: 0.2,
        topP: 0.9,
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
    this.addBuildIntent(parsed.summary, parsed.blueprint);
  }

  private addBuildIntent(summary: string, blueprint?: BuildLayout, hint?: string, request = summary): void {
    const prepared = this.preparedApps.select(request,summary,hint,this.context.items().some(item=>item.kind==='file'));
    if (prepared) { this.context.addIntent(summary,blueprint,{id:prepared,request}); return; }
    if (blueprint) this.context.addIntent(summary, blueprint);
    else this.context.addIntent(summary);
  }
}
