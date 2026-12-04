import { Component, Input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { AppBuilderService } from '../../services/core/app-builder';
import { ContextService } from '../../services/core/context';
import { GeminiService } from '../../services/core/gemini';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';
import { Sidebar } from './sidebar';
import { BuildActivity } from '../build-activity/build-activity';
import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { MonoPulse } from './mono-pulse';
import { MobileUiService } from '../../services/core/mobile-ui';
import { SurfaceDirective } from '../../design/surface.directive';
import { SourceLibrary } from '../source-library/source-library';
import { RetrievalService, RETRIEVAL_SETTINGS } from '../../services/core/retrieval';
import { OperationCancelledError } from '../../services/core/cancellation';

@Component({ selector: 'app-thinking-orb', template: '' })
class StubThinkingOrb {
  @Input() state: unknown;
}

describe('Sidebar task modes', () => {
  const existingLayout = { type: 'stack' as const, children: [] };
  let gemini: { generateText: ReturnType<typeof vi.fn> };
  let builder: {
    buildFromContext: ReturnType<typeof vi.fn>;
    updateCodeApp: ReturnType<typeof vi.fn>;
    cancelBuild: ReturnType<typeof vi.fn>;
    saving: ReturnType<typeof signal<boolean>>;
    status: ReturnType<typeof signal<{ phase: 'idle' | 'building' | 'done' | 'error'; message: string }>>;
    events: ReturnType<typeof signal<any[]>>;
    elapsedMs: ReturnType<typeof signal<number>>;
    debug: ReturnType<typeof signal<{ generationAttempts: number }>>;
  };
  let registry: {
    apps: ReturnType<typeof signal<Array<{ id: string; title: string; runtimeKind?: 'react-v1' | 'legacy-ui' }>>>;
    getApp: ReturnType<typeof vi.fn>;
    getLayout: ReturnType<typeof vi.fn>;
    updateAppLayout: ReturnType<typeof vi.fn>;
    updateAppTitle: ReturnType<typeof vi.fn>;
  };
  let context: {
    addIntent: ReturnType<typeof vi.fn>;
    addFiles: ReturnType<typeof vi.fn>;
    items: ReturnType<typeof signal<Array<{ kind: string; text: string }>>>;
  };
  let router: { url: string };

  beforeEach(async () => {
    sessionStorage.clear();
    gemini = { generateText: vi.fn() };
    builder = {
      buildFromContext: vi.fn().mockResolvedValue(undefined),
      updateCodeApp: vi.fn().mockResolvedValue(undefined),
      cancelBuild: vi.fn().mockReturnValue(true),
      saving: signal(false),
      status: signal({ phase: 'idle' as const, message: '' }),
      events: signal([]),
      elapsedMs: signal(0),
      debug: signal({ generationAttempts: 0 }),
    };
    registry = {
      getApp: vi.fn().mockReturnValue({ id: 'existing', title: 'Original' }),
      getLayout: vi.fn().mockReturnValue(existingLayout),
      updateAppLayout: vi.fn(),
      updateAppTitle: vi.fn(),
      apps: signal([{ id: 'existing', title: 'Original' }]),
    };
    context = {
      addIntent: vi.fn((text: string) => context.items.update((items) => [...items, { kind: 'intent', text }])),
      addFiles: vi.fn(),
      items: signal<Array<{ kind: string; text: string }>>([]),
    };
    router = { url: '/app/existing' };
    await TestBed.configureTestingModule({
      imports: [Sidebar],
      providers: [
        { provide: Router, useValue: router },
        { provide: GeminiService, useValue: gemini },
        { provide: AppBuilderService, useValue: builder },
        { provide: MicroAppRegistryService, useValue: registry },
        { provide: ContextService, useValue: context },
        { provide: RETRIEVAL_SETTINGS, useValue: {} },
      ],
    }).overrideComponent(Sidebar, { set: { imports: [CdkTextareaAutosize, BuildActivity, StubThinkingOrb, MonoPulse, SourceLibrary, SurfaceDirective] } }).compileComponents();
  });

  it('lets the routing model select the prepared parking app without editing the current app',async()=>{
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({mode:'intake_summary',message:'I’ll prepare your parking timer.',summary:'Build a parking timer with a countdown, manual parking spot and add 15 minute widget.',preparedAppId:'parking-timer'})));
    const fixture=TestBed.createComponent(Sidebar);fixture.detectChanges();const sidebar=fixture.componentInstance as any;
    sidebar.draft.set('Build a parking timer with a countdown, spot note and +15 minute widget.');sidebar.send();await vi.waitFor(()=>expect(sidebar.isSending()).toBe(false));
    expect(gemini.generateText.mock.calls[0][0].systemInstruction).toContain('preparedAppId "parking-timer"');expect(context.addIntent).toHaveBeenCalledWith(expect.stringContaining('parking timer'),undefined,expect.objectContaining({id:'parking-timer',request:expect.stringContaining('spot note')}));expect(builder.buildFromContext).toHaveBeenCalledOnce();expect(builder.updateCodeApp).not.toHaveBeenCalled();
  });

  it('answers from the selected app sources and renders expandable citations without editing', async () => {
    const evidence = { ref: 'E1', sourceId: 'lease', sourceName: 'lease.pdf', span: { sourceId: 'lease', start: 0, end: 10, page: 2 }, text: 'Monthly rent is $800.' };
    const retrieve = vi.spyOn(TestBed.inject(RetrievalService), 'retrieve').mockResolvedValue({ prompt: 'SOURCE EVIDENCE: Monthly rent is $800.',
      pack: { query: 'rent', mode: 'full', items: [evidence as any], tokenEstimate: 40, diagnostics: { lexicalHits: 0, denseHits: 0, fused: 0, selected: 1, notes: [] } }, elapsedMs: 20 });
    gemini.generateText.mockReturnValueOnce(of('{"mode":"chat","message":"I need the lease to answer."}'))
      .mockReturnValueOnce(of('Your rent is $800 per month. [E1]'));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.draft.set('What rent is listed in the lease?');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    fixture.detectChanges();
    expect(retrieve).toHaveBeenCalledWith(expect.stringContaining('What rent'), 'existing', expect.any(AbortSignal), expect.any(Function));
    expect(gemini.generateText.mock.calls[1][0].prompt).toContain('Monthly rent is $800.');
    expect(fixture.nativeElement.querySelector('.message-sources').textContent).toContain('lease.pdf');
    expect(sidebar.messages().at(-1).evidence).toEqual([evidence]);
    expect(builder.updateCodeApp).not.toHaveBeenCalled();
    expect(builder.buildFromContext).not.toHaveBeenCalled();
  });

  it('stops source retrieval before sending an answer request', async () => {
    const retrieve = vi.spyOn(TestBed.inject(RetrievalService), 'retrieve').mockImplementation((_text, _appId, signal) => new Promise((_resolve, reject) => {
      signal!.addEventListener('abort', () => reject(new OperationCancelledError()));
    }));
    gemini.generateText.mockReturnValue(of('{"mode":"chat","message":"Checking the file."}'));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    sidebar.draft.set('Read the file');
    sidebar.send();
    await vi.waitFor(() => expect(retrieve).toHaveBeenCalled());
    sidebar.stop();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(gemini.generateText).toHaveBeenCalledOnce();
  });

  it('keeps source answers out of another app history after an explicit target switch', async () => {
    registry.apps.set([{ id: 'existing', title: 'Budget', runtimeKind: 'react-v1' }, { id: 'water', title: 'Water Tally', runtimeKind: 'react-v1' }]);
    registry.getApp.mockImplementation((id: string) => registry.apps().find(app => app.id === id));
    const evidence = { ref: 'E1', sourceId: 'lease', sourceName: 'lease.txt', span: { sourceId: 'lease', start: 0, end: 10 }, text: 'Private budget note' };
    const retrieve = vi.spyOn(TestBed.inject(RetrievalService), 'retrieve').mockResolvedValue({ prompt: 'Source evidence',
      pack: { query: 'notes', mode: 'full', items: [evidence as any], tokenEstimate: 20, diagnostics: { lexicalHits: 0, denseHits: 0, fused: 0, selected: 1, notes: [] } }, elapsedMs: 1 });
    gemini.generateText.mockReturnValueOnce(of('{"mode":"chat","message":"Checking."}')).mockReturnValueOnce(of('Private budget note [E1].'))
      .mockReturnValueOnce(of('{"mode":"chat","appId":"existing","message":"Checking."}')).mockReturnValueOnce(of('Water notes.'));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.draft.set('What do my notes say?'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(sidebar.messages().at(-1).appId).toBe('existing');
    sidebar.selectAppTarget('water', 'widget');
    sidebar.draft.set('What do these notes say?'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(retrieve).toHaveBeenLastCalledWith(expect.any(String), 'water', expect.any(AbortSignal), expect.any(Function));
    expect(JSON.stringify(gemini.generateText.mock.calls[3][0].history)).not.toContain('Private budget note');
    expect(sidebar.messages().at(-1)).toMatchObject({ appId: 'water', surface: 'widget' });
  });

  it('builds a new app without editing the open app', async () => {
    gemini.generateText.mockReturnValue(of(JSON.stringify({
      type: 'summary', message: 'Ready', summary: 'Goal: track habits',
    })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.composerMode.set('build');
    sidebar.draft.set('Make a habit tracker');

    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(context.addIntent).toHaveBeenCalledWith('Goal: track habits');
    expect(builder.buildFromContext).toHaveBeenCalledOnce();
    expect(registry.updateAppLayout).not.toHaveBeenCalled();
    expect(gemini.generateText.mock.calls[0][0].prompt).not.toContain('Current app JSON');
  });

  it('continues a remembered widget edit from Home and sends the real screen location to routing', async () => {
    router.url = '/';
    registry.getApp.mockReturnValue({ id: 'existing', title: 'Coin Toss', runtimeKind: 'react-v1' });
    TestBed.inject(MobileUiService).rememberApp('existing', 'widget');
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', appId: 'existing', target: 'app', message: 'Updating it' })));
    const fixture = TestBed.createComponent(Sidebar); fixture.detectChanges();
    const sidebar = fixture.componentInstance as any; vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.draft.set('Make that percentage bigger'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(gemini.generateText.mock.calls[0][0].prompt).toContain('Current view: /');
    expect(gemini.generateText.mock.calls[0][0].prompt).toContain('None; viewing Home');
    expect(builder.updateCodeApp).toHaveBeenCalledWith('existing', 'Make that percentage bigger', expect.any(String), 'widget');
    expect(sidebar.editingContextLabel()).toBe('Coin Toss · Widget');
  });

  it('allows Edit mode to continue the widget subject from Home', async () => {
    router.url = '/'; registry.getApp.mockReturnValue({ id: 'existing', title: 'Coin Toss', runtimeKind: 'react-v1' });
    TestBed.inject(MobileUiService).rememberApp('existing', 'widget');
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', appId: 'existing', target: 'widget', message: 'Updating' })));
    const fixture = TestBed.createComponent(Sidebar); fixture.detectChanges();
    const sidebar = fixture.componentInstance as any; vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.composerMode.set('edit'); sidebar.draft.set('Make it bigger'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(builder.updateCodeApp.mock.calls[0][3]).toBe('widget');
    expect(gemini.generateText).toHaveBeenCalledOnce();
  });

  it('switches to an explicitly named known app rather than the remembered widget', async () => {
    router.url = '/'; TestBed.inject(MobileUiService).rememberApp('existing', 'widget');
    registry.apps.set([{ id: 'existing', title: 'Coin Toss' }, { id: 'budget', title: 'Budget' }]);
    registry.getApp.mockImplementation((id: string) => ({ id, title: id === 'budget' ? 'Budget' : 'Coin Toss', runtimeKind: 'react-v1' }));
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', appId: 'budget', target: 'app', message: 'Updating Budget' })));
    const fixture = TestBed.createComponent(Sidebar); fixture.detectChanges();
    const sidebar = fixture.componentInstance as any; vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.draft.set('Make the Budget app white'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(builder.updateCodeApp.mock.calls[0][0]).toBe('budget');
    expect(TestBed.inject(MobileUiService).editingSubject()).toMatchObject({ appId: 'budget', surface: 'app' });
  });

  it('does not apply an edit to an invented router app ID', async () => {
    router.url = '/';
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', appId: 'invented', target: 'widget', message: 'Updating' })));
    const fixture = TestBed.createComponent(Sidebar); fixture.detectChanges();
    const sidebar = fixture.componentInstance as any; vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.draft.set('Make that bigger'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(builder.updateCodeApp).not.toHaveBeenCalled();
    expect(sidebar.messages().at(-1).text).toContain('Which app');
  });

  function targetFixture() {
    registry.apps.set([
      { id: 'existing', title: 'Coin Toss', runtimeKind: 'react-v1' },
      { id: 'budget', title: 'Weekly Budget', runtimeKind: 'react-v1' },
      { id: 'water', title: 'Water Tally', runtimeKind: 'react-v1' },
    ]);
    registry.getApp.mockImplementation((id: string) => registry.apps().find(app => app.id === id));
    const fixture = TestBed.createComponent(Sidebar); fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    return { fixture, sidebar, ui: TestBed.inject(MobileUiService) };
  }

  it('puts Add file first, lists all apps and lets the user pick a widget without losing the draft', () => {
    const { fixture, sidebar, ui } = targetFixture();
    sidebar.draft.set('Keep this draft'); sidebar.toggleModeMenu(); fixture.detectChanges();
    const menu = fixture.nativeElement.querySelector('.mode-menu') as HTMLElement;
    expect(menu.querySelector('button')?.textContent?.trim()).toBe('Add file');
    expect([...menu.querySelectorAll('.app-target strong')].map(node => node.textContent)).toEqual(['Coin Toss', 'Weekly Budget', 'Water Tally']);
    (menu.querySelector('[aria-label="Edit Weekly Budget widget"]') as HTMLButtonElement).click(); fixture.detectChanges();
    expect(sidebar.editingContextLabel()).toBe('Weekly Budget · Widget');
    expect(sidebar.draft()).toBe('Keep this draft'); expect(sidebar.modeMenuOpen()).toBe(false);
    expect(ui.scopedAppId()).toBe('budget');
    ui.closeAssistant(); ui.openAssistant();
    expect(sidebar.editingContextLabel()).toBe('Weekly Budget · Widget');
    expect(builder.updateCodeApp).not.toHaveBeenCalled();
    sidebar.isSending.set(true); sidebar.selectAppTarget('water', 'app');
    expect(ui.editingSubject()?.appId).toBe('budget');
  });

  it('keeps a deliberate widget selection when the router guesses the on-screen app for a vague follow-up', async () => {
    const { sidebar } = targetFixture(); sidebar.selectAppTarget('budget', 'widget');
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', appId: 'existing', target: 'app', reference: 'this app', message: 'Updating' })));
    sidebar.draft.set('Make this bigger'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(builder.updateCodeApp).toHaveBeenCalledWith('budget', 'Make this bigger', expect.any(String), 'widget');
  });
  it('answers a background-open request using host navigation without starting an app-only or widget build', async () => {
    const {sidebar,ui}=targetFixture(); sidebar.selectAppTarget('water','app');
    gemini.generateText.mockReturnValue(of(JSON.stringify({mode:'app_update',appId:'water',target:'app',message:'Updating'})));
    sidebar.draft.set('i want when i press just anyehere not the 3 buttons on the widget i can just open the app'); sidebar.send();
    await vi.waitFor(()=>expect(sidebar.isSending()).toBe(false));
    expect(ui.editingSubject()).toMatchObject({appId:'water',surface:'widget'});
    expect(builder.updateCodeApp).not.toHaveBeenCalled();
    expect(sidebar.messages().map((message:any)=>message.text).join(' ')).toContain('no code build is needed');
    expect(gemini.generateText).not.toHaveBeenCalled();
  });

  it('lets a new explicit app name override the selection and a stale router answer', async () => {
    const { sidebar, ui } = targetFixture(); sidebar.selectAppTarget('budget', 'widget');
    sidebar.messages.set([{ id: 'old', role: 'user', text: 'Keep the budget lime', appId: 'budget', surface: 'widget' }]);
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', appId: 'budget', target: 'widget', message: 'Updating' })));
    sidebar.draft.set('Make the Water Tally app white'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(builder.updateCodeApp).toHaveBeenCalledWith('water', 'Make the Water Tally app white', expect.not.stringContaining('budget lime'), 'app');
    expect(ui.editingSubject()).toMatchObject({ appId: 'water', surface: 'app' });
    expect(sidebar.messages().find((item: any) => item.text === 'Make the Water Tally app white')).toMatchObject({ appId: 'water', surface: 'app' });
  });

  it('switches a named context without building or navigating, even when classified as chat', async () => {
    const { sidebar, ui } = targetFixture(); sidebar.selectAppTarget('water', 'app');
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'chat', message: 'Sure' })));
    sidebar.draft.set('Switch to Budget widget'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(ui.editingSubject()).toMatchObject({ appId: 'budget', surface: 'widget' });
    expect(sidebar.messages().at(-1).text).toContain('Weekly Budget widget');
    expect(router.url).toBe('/app/existing');
    expect(builder.updateCodeApp).not.toHaveBeenCalled(); expect(builder.buildFromContext).not.toHaveBeenCalled();
  });

  it('accepts a semantic target switch grounded in the current message', async () => {
    const { sidebar, ui } = targetFixture(); sidebar.selectAppTarget('water', 'widget');
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'context_switch', appId: 'budget', target: 'app', reference: 'the finance app', message: 'Selected it' })));
    sidebar.draft.set('Switch to the finance app'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(ui.editingSubject()).toMatchObject({ appId: 'budget', surface: 'app' });
    expect(builder.updateCodeApp).not.toHaveBeenCalled();
  });

  it('continues the subject of a named-app discussion on a later vague edit', async () => {
    const { sidebar, ui } = targetFixture(); sidebar.selectAppTarget('budget', 'widget');
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({ mode: 'chat', appId: 'water', target: 'app', message: 'Water Tally tracks your cups.' })))
      .mockReturnValueOnce(of(JSON.stringify({ mode: 'app_update', appId: 'existing', target: 'app', message: 'Updating' })));
    sidebar.draft.set('What does Water Tally do?'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(ui.editingSubject()).toMatchObject({ appId: 'water', surface: 'app' });
    sidebar.draft.set('Make its counter bigger'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(builder.updateCodeApp.mock.calls[0][0]).toBe('water');
  });

  it('does not mistake a comparison or the destination of a rename for a new target', async () => {
    const { sidebar } = targetFixture(); sidebar.selectAppTarget('water', 'app');
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', appId: 'budget', target: 'app', message: 'Updating' })));
    sidebar.draft.set('Rename this app to Weekly Budget'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(builder.updateCodeApp.mock.calls[0][0]).toBe('water');
    sidebar.draft.set('Make Budget look like the Coin Toss widget'); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(builder.updateCodeApp.mock.calls[1]).toEqual(['budget', 'Make Budget look like the Coin Toss widget', expect.any(String), 'app', { appId: 'existing', view: 'widget' }]);
  });

  it('drops the previous app’s styling history and keeps the current app’s widget as a reference', async () => {
    const { sidebar, ui } = targetFixture(); router.url = '/app/budget'; ui.rememberApp('budget', 'app');
    sidebar.messages.set([
      { id: 'old-request', role: 'user', text: 'Make Coin Toss phosphor green', appId: 'existing', surface: 'widget' },
      { id: 'old-done', role: 'assistant', text: 'The phosphor widget is ready', appId: 'existing', surface: 'widget' },
      { id: 'theme', role: 'user', text: 'Make Budget dark with toxic lime', appId: 'budget', surface: 'app' },
    ]);
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', appId: 'existing', target: 'widget', message: 'Updating' })));
    const request = 'it doesnt match the style of the widget, i want it like the widget';
    sidebar.draft.set(request); sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    const routed = gemini.generateText.mock.calls[0][0];
    expect(JSON.stringify(routed.history)).not.toContain('phosphor');
    expect(routed.prompt).not.toContain('phosphor');
    expect(routed.prompt).toContain('belongs to Weekly Budget');
    expect(builder.updateCodeApp).toHaveBeenCalledWith('budget', request, expect.not.stringContaining('phosphor'), 'app', { appId: 'budget', view: 'widget' });
    expect(ui.editingSubject()).toMatchObject({ appId: 'budget', surface: 'app' });
  });

  it('starts a coin toss game from a clear request without requiring the word app', async () => {
    router.url = '/';
    const summary = 'Goal: Coin toss game. Pick heads or tails, animate a flip, choose a random outcome, and show win or loss.';
    gemini.generateText.mockReturnValue(of(JSON.stringify({
      mode: 'intake_summary', message: "I'll build that coin toss game.", summary,
    })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.draft.set('Can you make a coin toss game? I choose heads or tails and it flips and tells me if I got it right.');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(context.addIntent).toHaveBeenCalledWith(summary);
    expect(builder.buildFromContext).toHaveBeenCalledOnce();
    expect(sidebar.messages().at(-1).text).toContain('Built a new app');
    expect(gemini.generateText.mock.calls[0][0].prompt).not.toContain('Runtime rules');
    expect(gemini.generateText.mock.calls[0][0].systemInstruction).toContain('React/TypeScript');
  });

  it('builds the prepared coin toss idea when the user says build it', async () => {
    router.url = '/';
    const summary = 'Goal: A coin toss game with a heads or tails choice, animated flip and win/loss result.';
    context.items.set([{ kind: 'intent', text: summary }]);
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.messages.set([
      { id: 'request', role: 'user', text: 'Can you make a coin toss game?' },
      { id: 'plan', role: 'assistant', text: summary, isSummary: true },
    ]);
    sidebar.draft.set('build it');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(builder.buildFromContext).toHaveBeenCalledOnce();
    expect(gemini.generateText).not.toHaveBeenCalled();
    expect(registry.updateAppLayout).not.toHaveBeenCalled();
    expect(sidebar.messages().some((message: any) => message.text.includes('No open app to edit'))).toBe(false);
  });

  it('recovers a new game request incorrectly routed as an edit and preserves its conversation', async () => {
    router.url = '/';
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({
      mode: 'app_update', message: 'Preparing the game.',
    }))).mockReturnValueOnce(of(JSON.stringify({
      type: 'summary', message: "I'll build it.", summary: 'Goal: Coin toss with separate side selection and Flip action.',
    })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.messages.set([{ id: 'earlier', role: 'user', text: 'I want to pick heads or tails before flipping.' }]);
    sidebar.draft.set('Can you make that coin toss game?');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(gemini.generateText.mock.calls[1][0].history.some((turn: any) => turn.text.includes('before flipping'))).toBe(true);
    expect(context.items().at(-1)?.text).toContain('separate side selection');
    expect(builder.buildFromContext).toHaveBeenCalledOnce();
    expect(sidebar.messages().some((message: any) => message.text.includes('No open app to edit'))).toBe(false);
  });

  it('resolves changed requirements from the conversation instead of building an older idea', async () => {
    router.url = '/';
    context.items.set([{ kind: 'intent', text: 'Goal: Coin toss game.' }]);
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.messages.set([
      { id: 'plan', role: 'assistant', text: 'Goal: Coin toss game.', isSummary: true },
      { id: 'change', role: 'user', text: 'Actually make it a dice roller instead.' },
    ]);
    gemini.generateText.mockReturnValue(of(JSON.stringify({
      mode: 'intake_summary', message: "I'll build the dice roller.", summary: 'Goal: Roll a six-sided die.',
    })));
    sidebar.draft.set('build it');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(gemini.generateText).toHaveBeenCalledOnce();
    expect(gemini.generateText.mock.calls[0][0].history.some((turn: any) => turn.text.includes('dice roller'))).toBe(true);
    expect(context.items().at(-1)?.text).toBe('Goal: Roll a six-sided die.');
    expect(builder.buildFromContext).toHaveBeenCalledOnce();
  });

  it('keeps Ask mode read-only even for build it with a prepared idea', async () => {
    router.url = '/';
    context.items.set([{ kind: 'intent', text: 'Goal: Coin toss game.' }]);
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'intake_summary', message: 'Ready', summary: 'Goal: Coin toss game.' })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.messages.set([{ id: 'plan', role: 'assistant', text: 'Goal: Coin toss game.', isSummary: true }]);
    sidebar.composerMode.set('ask');
    sidebar.draft.set('build it');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(builder.buildFromContext).not.toHaveBeenCalled();
    expect(gemini.generateText).toHaveBeenCalledOnce();
    expect(sidebar.messages().at(-1).text).toContain('Ask mode only answers questions');
  });

  it('keeps Ask mode read-only even if the router requests an update', async () => {
    gemini.generateText.mockReturnValue(of(JSON.stringify({
      mode: 'app_update', message: 'Changing the app',
    })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.composerMode.set('ask');
    sidebar.draft.set('Change the title');

    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(registry.updateAppLayout).not.toHaveBeenCalled();
    expect(registry.updateAppTitle).not.toHaveBeenCalled();
    expect(builder.buildFromContext).not.toHaveBeenCalled();
    expect(context.addIntent).not.toHaveBeenCalled();
    expect(sidebar.messages().at(-1)?.text).toContain('Ask mode only answers questions');
  });

  it('does not edit a React app when asked why it changed, even in Edit mode', async () => {
    registry.getApp.mockReturnValue({ id: 'existing', title: 'Budget', runtimeKind: 'react-v1' });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', message: 'Changing the UI' })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.composerMode.set('edit');
    sidebar.draft.set('why you change my app to dark mode?');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(gemini.generateText).toHaveBeenCalledOnce();
    expect(gemini.generateText.mock.calls[0][0].prompt).toContain('Answer this request without changing an app');
    expect(registry.updateAppLayout).not.toHaveBeenCalled();
    expect(builder.buildFromContext).not.toHaveBeenCalled();
    expect(sidebar.buildLogVisible()).toBe(false);
    expect(builder.updateCodeApp).not.toHaveBeenCalled();
    expect(sidebar.composerMode()).toBe('edit');
  });

  it('passes recent theme and contrast context to a follow-up edit', async () => {
    registry.getApp.mockReturnValue({ id: 'existing', title: 'Budget', runtimeKind: 'react-v1' });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ mode: 'app_update', appId: 'existing', target: 'app', message: 'Updating contrast' })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.composerMode.set('edit');
    sidebar.messages.set([
      { id: 'theme', role: 'user', text: 'Change the budget app to white mode.' },
      { id: 'done', role: 'assistant', text: 'Updated the app.' },
      { id: 'contrast', role: 'user', text: 'Some textbox labels are black on grey backgrounds.' },
    ]);
    sidebar.draft.set('Fix those please');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(builder.updateCodeApp).toHaveBeenCalledOnce();
    expect(builder.updateCodeApp.mock.calls[0][2]).toContain('white mode');
    expect(builder.updateCodeApp.mock.calls[0][2]).toContain('black on grey');
    expect(gemini.generateText).toHaveBeenCalledOnce();
  });

  it('renders conversational paragraphs as separate bubbles and keeps one assistant history turn', async () => {
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({
      mode: 'chat', message: "It's a small app—built for one task.\n\nLike keeping track of books you've lent friends.",
    }))).mockReturnValueOnce(of(JSON.stringify({ mode: 'chat', message: 'Exactly.' })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.draft.set('What is a micro app—exactly?');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    fixture.detectChanges();

    const replies = fixture.nativeElement.querySelectorAll('.msg.assistant');
    expect(replies).toHaveLength(3);
    expect(replies[1].textContent).toContain("It's a small app, built for one task.");
    expect(replies[2].textContent).toContain("Like keeping track of books you've lent friends.");
    expect(sidebar.messages().find((message: any) => message.role === 'user').text).toBe('What is a micro app—exactly?');

    sidebar.draft.set('So it can be personal?');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    const history = gemini.generateText.mock.calls[1][0].history;
    expect(history.map((turn: any) => turn.role)).toEqual(['assistant', 'user', 'assistant', 'user']);
    expect(history[2].text).toBe("It's a small app, built for one task.\n\nLike keeping track of books you've lent friends.");
  });

  it('stops between bubbles without displaying the rest of the reply', async () => {
    gemini.generateText.mockReturnValue(of(JSON.stringify({
      mode: 'chat', message: 'First thought.\n\nSecond thought.',
    })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    const delay = sidebar.delay.bind(sidebar);
    vi.spyOn(sidebar, 'delay').mockImplementation((ms: unknown) => {
      if (ms === 180) {
        sidebar.stop();
        return delay(ms);
      }
      return Promise.resolve();
    });
    sidebar.draft.set('Explain it');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(sidebar.messages().some((message: any) => message.text === 'First thought.')).toBe(true);
    expect(sidebar.messages().some((message: any) => message.text === 'Second thought.')).toBe(false);
    expect(sidebar.messages().at(-1).text).toBe('Stopped.');
    expect(sidebar.error()).toBe('');
  });

  it('replaces Send with Stop, cancels the request, and lets the user send again', async () => {
    const unsubscribe = vi.fn();
    gemini.generateText.mockReturnValueOnce(new Observable(() => unsubscribe))
      .mockReturnValueOnce(of(JSON.stringify({ mode: 'chat', message: 'A fresh answer.' })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.draft.set('Explain this app');
    sidebar.send();
    fixture.detectChanges();

    const stop = fixture.nativeElement.querySelector('[aria-label="Stop response"]') as HTMLButtonElement;
    expect(stop).not.toBeNull();
    expect(stop.disabled).toBe(false);
    stop.click();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    fixture.detectChanges();

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(builder.cancelBuild).toHaveBeenCalledOnce();
    expect(sidebar.error()).toBe('');
    expect(sidebar.pendingPhase()).toBeNull();
    expect(sidebar.messages().at(-1)?.text).toBe('Stopped.');
    expect(fixture.nativeElement.querySelector('.input-wrap.is-sending')).toBeNull();
    expect(fixture.nativeElement.querySelector('[aria-label="Send message"]')).not.toBeNull();

    sidebar.draft.set('Try again');
    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));
    expect(sidebar.messages().at(-1)?.text).toBe('A fresh answer.');
  });

  it('shows the current build step with its orb and expands activity only on request', () => {
    const fixture = TestBed.createComponent(Sidebar);
    const sidebar = fixture.componentInstance as any;
    builder.status.set({ phase: 'building', message: 'Checking TypeScript' });
    builder.events.set([{ id: 1, elapsedMs: 0, kind: 'info', label: 'Starting a new app' }]);
    sidebar.pendingPhase.set('solving');
    sidebar.buildLogVisible.set(true);
    fixture.detectChanges();

    const pane = fixture.nativeElement.querySelector('.messages') as HTMLElement;
    expect(pane.querySelector('app-thinking-orb')).not.toBeNull();
    expect(pane.querySelector('.build-status')?.textContent).toContain('Checking TypeScript');
    expect(pane.querySelector('app-build-activity')).toBeNull();
    const toggle = pane.querySelector<HTMLButtonElement>('.build-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    builder.status.set({ phase: 'building', message: 'Requesting app code · attempt 2 of 10' });
    fixture.detectChanges();
    expect(pane.querySelector('.build-status')?.textContent).toContain('Writing app code');
    expect(pane.querySelector('.build-status')?.textContent).not.toContain('attempt');

    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(pane.querySelector('app-build-activity')).not.toBeNull();
    expect(pane.querySelector('app-thinking-orb')!.compareDocumentPosition(
      pane.querySelector('app-build-activity')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    builder.status.set({ phase: 'done', message: 'App updated.' });
    fixture.detectChanges();
    expect(pane.querySelector('app-thinking-orb')).toBeNull();
    expect(pane.querySelector('.build-status')?.textContent).toContain('App updated.');
    toggle.click();
    fixture.detectChanges();
    expect(pane.querySelector('app-build-activity')).toBeNull();
  });
});
