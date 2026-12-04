import { HttpErrorResponse } from '@angular/common/http';
import { EMPTY, Observable, of, throwError } from 'rxjs';
import { REFERENCE_MANIFEST, REFERENCE_SOURCE } from '../../testing/reference-code-app';
import { AppBuilderService, PACKAGE_MARKERS, applyExactEdits, isVisualEditRequest, unpackGeneratedPackage, patchSourceContext, isExplicitRedesign, isThemeModeRequest, validateThemeColors, requestsLayoutOrTypography } from './app-builder';
import { GeminiRequestError, describeGeminiFailure } from './gemini';
import { OperationCancelledError } from './cancellation';
import { WidgetLayoutError } from './widget-contract';

describe('builder activity', () => {
  function setup(retrieval?: any, prepared?: any, intent = 'Build a notes app') {
    const context = { items: () => [{ kind: 'intent', text: intent, request: intent, preparedAppId: prepared ? 'parking-timer' : undefined }] };
    const gemini = { generateText: vi.fn(), lastUsage: () => null, lastFinishReason: () => 'STOP' };
    const registry = { apps: () => [], createCodeApp: vi.fn().mockResolvedValue({}), getCodeArtifact: vi.fn(), installCodeVersion: vi.fn().mockResolvedValue(undefined) };
    const compiler = { compile: vi.fn(), verifyJavascript: vi.fn().mockResolvedValue(true) };
    const bridge = {};
    const store = { deleteApp: vi.fn().mockResolvedValue(undefined), copyAppRecords: vi.fn().mockResolvedValue(undefined) };
    const router = { url: '/', events: EMPTY, navigate: vi.fn().mockImplementation(async (parts: string[]) => {
      router.url = parts.join('/');
      return true;
    }) };
    const builder = new AppBuilderService(
      context as any, gemini as any, registry as any, compiler as any,
      bridge as any, store as any, router as any, retrieval, prepared,
    );
    return { builder, gemini, registry, compiler, router };
  }

  it('reveals checked prepared UI in stages and installs it without builder model calls',async()=>{
    vi.useFakeTimers();
    const template={appId:'prepared-parking-timer',versionId:'prepared',manifest:REFERENCE_MANIFEST,source:'const PARKING_DEFAULT_MINUTES = 60;\n'+REFERENCE_SOURCE,css:'.parking-app{color:white}',javascript:'code',digest:'hash',diagnostics:[],hasWidget:true};
    const prepared={select:vi.fn().mockReturnValue('parking-timer'),load:vi.fn().mockResolvedValue(template)};
    const {builder,gemini,registry,compiler}=setup(undefined,prepared,'Build a parking timer for 2 hours');compiler.compile.mockResolvedValue({javascript:'compiled',digest:'new',diagnostics:[],hasWidget:true});vi.spyOn(builder,'inspectCandidate').mockResolvedValue(null);
    try {const work=builder.buildFromContext();await vi.advanceTimersByTimeAsync(901);expect(builder.previewCandidate()?.css).toContain('visibility:hidden');expect(registry.createCodeApp).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(2200);expect(builder.previewCandidate()?.versionId).toContain('rehearsal-2');await vi.advanceTimersByTimeAsync(10000);await work;expect(gemini.generateText).not.toHaveBeenCalled();expect(registry.createCodeApp).toHaveBeenCalledOnce();expect(registry.createCodeApp.mock.calls[0][0].source).toContain('PARKING_DEFAULT_MINUTES = 120');expect(registry.createCodeApp.mock.calls[0][0].css).not.toContain('visibility:hidden');expect(builder.debug().generationAttempts).toBe(0);expect(builder.status().phase).toBe('done');}finally{vi.useRealTimers();}
  });
  it('stops a rehearsed preview before saving and never falls back to code generation',async()=>{
    vi.useFakeTimers();const prepared={select:()=> 'parking-timer',load:vi.fn().mockResolvedValue({source:'const PARKING_DEFAULT_MINUTES = 60;',javascript:'code',digest:'hash',css:''})};const {builder,gemini,registry,compiler}=setup(undefined,prepared,'Build a parking timer');compiler.compile.mockResolvedValue({javascript:'code',digest:'hash',diagnostics:[],hasWidget:true});
    try {const work=builder.buildFromContext();const checked=expect(work).rejects.toBeInstanceOf(OperationCancelledError);await vi.advanceTimersByTimeAsync(1000);builder.cancelBuild();await checked;expect(registry.createCodeApp).not.toHaveBeenCalled();expect(gemini.generateText).not.toHaveBeenCalled();expect(builder.previewCandidate()).toBeNull();}finally{vi.useRealTimers();}
  });

  const packageText = JSON.stringify({ manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: '' });
  it('publishes streamed layout sections before generation finishes without compiling unfinished code', async () => {
    const { builder, gemini, compiler, registry } = setup();
    let progress!: (text: string) => void, finish!: (text: string) => void;
    gemini.generateText.mockImplementation(request => new Observable(observer => {
      progress = request.onText!;
      finish = text => { observer.next(text); observer.complete(); };
    }));
    compiler.compile.mockResolvedValue({ javascript:'code',digest:'test',diagnostics:[],hasWidget:true });
    vi.spyOn(builder,'inspectCandidate').mockResolvedValue(null);
    const work = builder.buildFromContext();
    await vi.waitFor(() => expect(progress).toBeTypeOf('function'));
    progress('<<<INSCRIBE_LAYOUT>>>\n{"title":"Counter","columns":1}\n{"id":"count","kind":"metric","label":"Count"}\n<<<INSCRIBE_MANIFEST>>>\n{}\n<<<INSCRIBE_TSX>>>\n// INSCRIBE_SECTION: count\nfunction App(){');
    expect(builder.buildLayout()?.title).toBe('Counter'); expect(builder.buildLayout()?.sections[0].state).toBe('coding');
    expect(compiler.compile).not.toHaveBeenCalled(); expect(registry.createCodeApp).not.toHaveBeenCalled();
    finish(packageText); await work;
    expect(registry.createCodeApp).toHaveBeenCalledOnce();
    const layout = builder.buildLayout();
    progress('<<<INSCRIBE_LAYOUT>>>\n{"title":"Late result"}\n');
    expect(builder.buildLayout()).toBe(layout);
  });
  it('still builds a new app when optional saved sources are unavailable', async () => {
    const { builder, gemini, compiler, registry } = setup({ retrieve: vi.fn().mockResolvedValue({
      prompt: '', pack: { items: [], tokenEstimate: 0 }, elapsedMs: 5,
      warning: 'Saved sources could not be loaded. No file contents were provided.',
    }) });
    gemini.generateText.mockReturnValue(of(packageText));
    compiler.compile.mockResolvedValue({ javascript: 'Inscribe.mount(App);', digest: 'test', diagnostics: [], hasWidget: true });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    await builder.buildFromContext();
    expect(registry.createCodeApp).toHaveBeenCalledOnce(); expect(builder.status().phase).toBe('done');
    expect(builder.events().some(event => event.label === 'Source reading incomplete')).toBe(true);
  });

  it('grounds a scoped app edit in retrieved content and clears that evidence before the next build', async () => {
    const evidence = { ref: 'E1', sourceId: 'lease', sourceName: 'lease.txt', span: { sourceId: 'lease', start: 0, end: 20 }, text: 'Rent is $800.' };
    const retrieval = { retrieve: vi.fn().mockResolvedValueOnce({ prompt: 'SOURCE EVIDENCE: Rent is $800.', pack: { items: [evidence], tokenEstimate: 20 }, elapsedMs: 15 })
      .mockResolvedValue({ prompt: '', pack: { items: [], tokenEstimate: 0 }, elapsedMs: 0 }) };
    const { builder, registry, gemini } = setup(retrieval);
    registry.getCodeArtifact.mockResolvedValue({ appId: 'budget', manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: '.app{color:black}', javascript: 'saved', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    gemini.generateText.mockReturnValue(of('{"source":[],"css":[{"find":"color:black","replace":"color:white"}]}'));
    await builder.updateCodeApp('budget', 'Change the text color');
    expect(retrieval.retrieve).toHaveBeenCalledWith('Change the text color', 'budget', expect.any(AbortSignal), expect.any(Function));
    expect(gemini.generateText.mock.calls[0][0].prompt).toContain('Rent is $800.');
    expect(builder.sourceEvidence()).toEqual([evidence]);
    gemini.generateText.mockClear();
    await builder.updateCodeApp('water', 'Change the text color');
    expect(gemini.generateText.mock.calls[0][0].prompt).not.toContain('Rent is $800.');
    expect(builder.sourceEvidence()).toEqual([]);
  });

  const rendered = (fontSize: number) => ({ viewportWidth: 128, documentWidth: 128, viewportHeight: 150, contentHeight: 150,
    controls: [], headings: [], unlabeledInputs: 0, text: [{ text: '46%', fontSize, width: 100, height: fontSize }],
    screenshot: { mimeType: 'image/png' as const, data: 'iVBORw0KGgoAAAA', width: 128, height: 150 } });

  it('sends before/after app images and font measurements to one visual review', async () => {
    const { builder, registry, gemini } = setup();
    registry.getCodeArtifact.mockResolvedValue({ appId: 'app-existing', versionId: 'old', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '.app{font-size:20px}', javascript: 'saved', digest: 'digest', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockImplementation(async artifact => rendered(artifact.css.includes('40px') ? 40 : 20));
    gemini.generateText
      .mockReturnValueOnce(of(JSON.stringify({ source: [], css: [{ find: 'font-size:20px', replace: 'font-size:40px' }] })))
      .mockReturnValueOnce(of(JSON.stringify({ status: 'pass', reason: 'The main text visibly increased.', css: [] })));
    await builder.updateCodeApp('app-existing', 'Make the app font bigger');
    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(gemini.generateText.mock.calls[0][0].images).toHaveLength(1);
    expect(gemini.generateText.mock.calls[1][0].images).toHaveLength(2);
    expect(gemini.generateText.mock.calls[1][0].prompt).toContain('"fontSize":40');
    expect(builder.events().some(event => event.label === 'Visual review passed')).toBe(true);
    expect(registry.installCodeVersion.mock.calls[0][1].source).toBe(REFERENCE_SOURCE);
  });

  it('reviews a newly added widget rather than the unchanged full app', async () => {
    const { builder, registry, gemini, compiler } = setup();
    registry.getCodeArtifact.mockResolvedValue({ appId: 'coin', versionId: 'old', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '', javascript: 'saved', digest: 'digest', diagnostics: [] });
    const widget = 'function Widget(){return <span className="home-widget">46%</span>}';
    (compiler as any).withWidget = vi.fn().mockResolvedValue(REFERENCE_SOURCE + '\n' + widget);
    compiler.compile.mockResolvedValue({ javascript: 'new', digest: 'new', diagnostics: [], hasWidget: true });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(rendered(40));
    gemini.generateText.mockReturnValueOnce(of(`${PACKAGE_MARKERS.source}\n${widget}\n${PACKAGE_MARKERS.css}\n.home-widget{color:white}\n${PACKAGE_MARKERS.end}`))
      .mockReturnValueOnce(of('{"status":"pass","reason":"The new widget shows its metric.","css":[]}'));
    await builder.updateCodeApp('coin', 'Add a home widget');
    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(gemini.generateText.mock.calls[1][0].systemInstruction).toContain('Review the rendered Inscribe widget');
    expect(registry.installCodeVersion.mock.calls[0][1].hasWidget).toBe(true);
  });

  it('applies one visually requested widget CSS correction without changing source or starting another review', async () => {
    const { builder, registry, gemini, compiler } = setup();
    const source = REFERENCE_SOURCE + '\nfunction Widget(){return <span>46%</span>}';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'coin', versionId: 'old', manifest: REFERENCE_MANIFEST,
      source, css: '.app{color:white}\n/* INSCRIBE WIDGET STYLE START */\n.home-widget .rate{font-size:40px}\n/* INSCRIBE WIDGET STYLE END */',
      javascript: 'saved', digest: 'digest', diagnostics: [], hasWidget: true });
    vi.spyOn(builder, 'inspectCandidate').mockImplementation(async artifact => rendered(artifact.css.includes('64px') ? 64 : artifact.css.includes('44px') ? 44 : 40));
    gemini.generateText
      .mockReturnValueOnce(of(JSON.stringify({ source: [], css: [{ find: 'font-size:40px', replace: 'font-size:44px' }] })))
      .mockReturnValueOnce(of(JSON.stringify({ status: 'patch', reason: 'The first size increase was too subtle.', css: [{ find: 'font-size:44px', replace: 'font-size:64px' }] })));
    await builder.updateCodeApp('coin', 'Make the widget percentage much bigger');
    expect(gemini.generateText).toHaveBeenCalledTimes(2); expect(compiler.compile).not.toHaveBeenCalled();
    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.source).toBe(source); expect(saved.css).toContain('.app{color:white}'); expect(saved.css).toContain('font-size:64px');
    expect(builder.events().some(event => event.label === 'Visual correction checked')).toBe(true);
  });

  it('keeps the checked app when a visual reviewer tries to change source or misses the response contract', async () => {
    const { builder, registry, gemini } = setup();
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', versionId: 'old', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '.app{font-size:20px}', javascript: 'saved', digest: 'digest', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(rendered(40));
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({ source: [], css: [{ find: 'font-size:20px', replace: 'font-size:40px' }] })))
      .mockReturnValueOnce(of('{"status":"patch","reason":"redesign","css":[],"source":"replace app"}'));
    await builder.updateCodeApp('existing', 'Make the app font bigger');
    expect(registry.installCodeVersion.mock.calls[0][1]).toMatchObject({ source: REFERENCE_SOURCE, css: '.app{font-size:40px}' });
    expect(builder.events().some(event => event.label === 'Keeping the checked design')).toBe(true);
  });

  it('cancels a visual review request before saving the candidate', async () => {
    const { builder, registry, gemini } = setup();
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', versionId: 'old', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '.app{font-size:20px}', javascript: 'saved', digest: 'digest', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(rendered(40));
    const unsubscribe = vi.fn();
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({ source: [], css: [{ find: 'font-size:20px', replace: 'font-size:40px' }] })))
      .mockReturnValueOnce(new Observable(() => unsubscribe));
    const work = builder.updateCodeApp('existing', 'Make the app font bigger');
    const stopped = expect(work).rejects.toBeInstanceOf(OperationCancelledError);
    await vi.waitFor(() => expect(gemini.generateText).toHaveBeenCalledTimes(2));
    builder.cancelBuild(); await stopped;
    expect(unsubscribe).toHaveBeenCalledOnce(); expect(registry.installCodeVersion).not.toHaveBeenCalled();
  });

  it('checks the widget separately before saving a generated app', async () => {
    const { builder, gemini, registry, compiler } = setup();
    gemini.generateText.mockReturnValue(of(packageText));
    compiler.compile.mockResolvedValue({ javascript: 'code', digest: 'test', diagnostics: [], hasWidget: true });
    const inspect = vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    await builder.buildFromContext();
    expect(inspect).toHaveBeenCalledWith(expect.objectContaining({ hasWidget: true }), true, 'widget');
    expect(registry.createCodeApp).toHaveBeenCalledWith(expect.objectContaining({ hasWidget: true }));
    expect(gemini.generateText.mock.calls[0][0].systemInstruction).toContain('function Widget()');
  });

  it('builds a widget without asking for patches to the full app or changing its manifest', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const previous = { appId: 'budget', versionId: 'old', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '.existing{color:white}', javascript: 'old', diagnostics: [] };
    registry.getCodeArtifact.mockResolvedValue(previous);
    const widget = 'function Widget() { return <button>Add</button>; }';
    const widgetCss = '.home-widget{display:flex}';
    gemini.generateText.mockReturnValue(of(`${PACKAGE_MARKERS.source}\n${widget}\n${PACKAGE_MARKERS.css}\n${widgetCss}\n${PACKAGE_MARKERS.end}`));
    (compiler as any).withWidget = vi.fn().mockResolvedValue(REFERENCE_SOURCE + '\n' + widget);
    compiler.compile.mockResolvedValue({ javascript: 'code', digest: 'test', diagnostics: [], hasWidget: true });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    await builder.updateCodeApp('budget', 'Add a home widget. Preserve the full app.');
    expect((compiler as any).withWidget).toHaveBeenCalledWith(REFERENCE_SOURCE, widget);
    expect(registry.installCodeVersion).toHaveBeenCalledWith('budget', expect.objectContaining({
      manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE + '\n' + widget,
      css: expect.stringContaining(previous.css), hasWidget: true,
    }));
    expect(gemini.generateText.mock.calls[0][0].responseMimeType).toBe('text/plain');
  });

  it('adds quick actions with section edits, then repairs only the latest candidate CSS using exact failing dimensions', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const widget = 'function Widget(){return <div className="home-widget"><div className="actions"><button>100 ml</button></div></div>}';
    const edited = widget.replace('<button>100 ml</button>','<button>100 ml</button><button>200 ml</button><button>500 ml</button>');
    const css = '.home-widget .actions{display:flex;gap:4px}';
    const previous = {appId:'water',versionId:'old',manifest:REFERENCE_MANIFEST,source:REFERENCE_SOURCE+'\n'+widget,css:`/* INSCRIBE WIDGET STYLE START */\n${css}\n/* INSCRIBE WIDGET STYLE END */`,javascript:'saved',digest:'hash',diagnostics:[],hasWidget:true};
    registry.getCodeArtifact.mockResolvedValue(previous);
    Object.assign(compiler,{widgetSource:vi.fn().mockResolvedValue(widget),withWidget:vi.fn(async (_source:string,next:string)=>REFERENCE_SOURCE+'\n'+next)});
    compiler.compile.mockResolvedValue({javascript:'checked',digest:'hash',diagnostics:[],hasWidget:true});
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({source:[{find:'<button>100 ml</button>',replace:'<button>100 ml</button><button>200 ml</button><button>500 ml</button>'}],css:[],needsContext:false})))
      .mockReturnValueOnce(of(JSON.stringify({source:[],css:[{find:'display:flex;gap:4px',replace:'display:grid;grid-template-columns:repeat(2,minmax(44px,1fr));gap:4px'}]})));
    let widgets = 0;
    vi.spyOn(builder,'inspectCandidate').mockImplementation(async (artifact,_log,view) => {
      if (artifact.versionId!=='old' && view==='widget' && ++widgets===1) throw new WidgetLayoutError('Too small: "100 ml" 38×44px. Available area: 124×168px.',{
        viewportWidth:124,viewportHeight:168,documentWidth:124,contentHeight:168,controls:[{label:'100 ml',width:38,height:44}],unlabeledInputs:0,headings:[],
      });
      return null;
    });
    await builder.updateCodeApp('water','Add 100 ml, 200 ml and 500 ml quick add buttons to the widget','', 'widget');
    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    const repair = gemini.generateText.mock.calls[1][0];
    expect(repair.prompt).toContain(edited);
    expect(repair.prompt).toContain('38×44px');
    expect(repair.prompt).toContain('source MUST be []');
    expect(repair.prompt).not.toContain('function App(');
    expect(registry.installCodeVersion).toHaveBeenCalledWith('water',expect.objectContaining({source:REFERENCE_SOURCE+'\n'+edited,manifest:previous.manifest}));
  });

  it('stops identical no-op widget responses without spending all ten requests or saving anything', async () => {
    const {builder,gemini,registry,compiler}=setup();
    const widget='function Widget(){return <button>100 ml</button>}';
    registry.getCodeArtifact.mockResolvedValue({appId:'water',versionId:'old',manifest:REFERENCE_MANIFEST,
      source:REFERENCE_SOURCE+'\n'+widget,css:'.home-widget{color:white}',javascript:'saved',digest:'hash',hasWidget:true,diagnostics:[]});
    Object.assign(compiler,{widgetSource:vi.fn().mockResolvedValue(widget)});
    gemini.generateText.mockReturnValue(of(JSON.stringify({source:[],css:[]})));
    vi.spyOn(builder,'inspectCandidate').mockResolvedValue(null);
    await expect(builder.updateCodeApp('water','Add a second button to the home widget','', 'widget')).rejects.toThrow('without progress');
    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(registry.installCodeVersion).not.toHaveBeenCalled();
  });

  it('applies a code-patch response with raw newlines locally without buying a repair request', async () => {
    const {builder,gemini,registry,compiler}=setup();
    const source=REFERENCE_SOURCE+'\nfunction Widget(){return <div className="home-widget"><span className="rate">30%</span></div>}';
    registry.getCodeArtifact.mockResolvedValue({appId:'water',versionId:'old',manifest:REFERENCE_MANIFEST,source,
      css:'/* INSCRIBE WIDGET STYLE START */\n.home-widget .rate{\nfont-size:40px;\n}\n/* INSCRIBE WIDGET STYLE END */',
      javascript:'saved',digest:'hash',hasWidget:true,diagnostics:[]});
    const raw=JSON.stringify({source:[],css:[{find:'font-size:40px;\n',replace:'font-size:64px;\n'}]}).replace(/\\n/g,'\n');
    gemini.generateText.mockReturnValue(of(raw));
    vi.spyOn(builder,'inspectCandidate').mockResolvedValue(null);
    await builder.updateCodeApp('water','Make the percentage bigger in the widget','', 'widget');
    expect(gemini.generateText).toHaveBeenCalledTimes(1);
    expect(compiler.compile).not.toHaveBeenCalled();
    expect(registry.installCodeVersion).toHaveBeenCalledWith('water',expect.objectContaining({source,css:expect.stringContaining('font-size:64px;\n')}));
    expect(builder.events().some(event=>event.label==='Normalized patch string escapes')).toBe(true);
  });

  it('enlarges a widget percentage with CSS replacements while retaining all app and widget source', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const source = REFERENCE_SOURCE + '\nfunction Widget() { return <span className="rate">46%</span>; }';
    const css = '.app{color:white}\n/* INSCRIBE WIDGET STYLE START */\n.home-widget{color:white}.home-widget .rate{font-size:40px}\n/* INSCRIBE WIDGET STYLE END */';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'coin', versionId: 'old', manifest: REFERENCE_MANIFEST,
      source, css, javascript: 'saved code', digest: 'saved digest', diagnostics: [], hasWidget: true });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [], css: [{ find: 'font-size:40px', replace: 'font-size:64px' }] })));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    await builder.updateCodeApp('coin', 'make that % much bigger in the widget', 'user: Put the longest streak under the percentage');
    expect(compiler.compile).not.toHaveBeenCalled();
    expect(registry.installCodeVersion).toHaveBeenCalledWith('coin', expect.objectContaining({
      source, javascript: 'saved code', css: expect.stringContaining('.home-widget .rate{font-size:64px}'),
    }));
    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.css).toContain('.app{color:white}');
    expect(gemini.generateText.mock.calls[0][0].responseMimeType).toBe('application/json');
    expect(gemini.generateText.mock.calls[0][0].prompt).toContain('longest streak');
  });

  it('uses an explicit widget selection for a vague edit without changing the full app', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const source = REFERENCE_SOURCE + '\nfunction Widget(){return <span className="rate">46%</span>}';
    const css = '.app{font-size:20px}\n/* INSCRIBE WIDGET STYLE START */\n.home-widget .rate{font-size:40px}\n/* INSCRIBE WIDGET STYLE END */';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'coin', manifest: REFERENCE_MANIFEST, source, css, javascript: 'saved', diagnostics: [], hasWidget: true });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [], css: [{ find: 'font-size:40px', replace: 'font-size:64px' }] })));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    await builder.updateCodeApp('coin', 'Make that bigger', '', 'widget');
    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.source).toBe(source); expect(saved.css).toContain('.app{font-size:20px}');
    expect(saved.css).toContain('.home-widget .rate{font-size:64px}');
    expect(compiler.compile).not.toHaveBeenCalled();
  });

  it('keeps an explicit app target when the widget is mentioned as a reference', async () => {
    const { builder, gemini, registry } = setup();
    const source = REFERENCE_SOURCE + '\nfunction Widget(){return <span>46%</span>}';
    const css = '.app{color:white}\n/* INSCRIBE WIDGET STYLE START */\n.home-widget{color:lime}\n/* INSCRIBE WIDGET STYLE END */';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'coin', manifest: REFERENCE_MANIFEST, source, css, javascript: 'saved', diagnostics: [], hasWidget: true });
    gemini.generateText.mockReturnValue(of('.app{color:lime}'));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    await builder.updateCodeApp('coin', 'Make the app text green like the widget', '', 'app');
    expect(registry.installCodeVersion.mock.calls[0][1].css).toContain('.app{color:lime}');
    expect(registry.installCodeVersion.mock.calls[0][1].css).toContain('.home-widget{color:lime}');
    expect(gemini.generateText.mock.calls[0][0].prompt).toContain('Edit the full app only');
  });

  it('sends the same app’s widget screenshot and palette as a labeled style reference', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const source = REFERENCE_SOURCE + '\nfunction Widget(){return <span>$177</span>}';
    const css = '.app{color:white}\n/* INSCRIBE VISUAL EDIT START */\n.app{color:green}\n/* INSCRIBE VISUAL EDIT END */\n/* INSCRIBE WIDGET STYLE START */\n.home-widget{--widget-background:#dfff80;--widget-foreground:#172019}\n/* INSCRIBE WIDGET STYLE END */';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'budget', versionId: 'old', manifest: { ...REFERENCE_MANIFEST, title: 'Weekly Budget' }, source, css, javascript: 'saved', diagnostics: [], hasWidget: true });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(rendered(32));
    gemini.generateText.mockReturnValueOnce(of('.app{color:#dfff80;background:#111315;border-radius:24px}'))
      .mockReturnValueOnce(of('{"status":"pass","reason":"The app now uses the widget accent and clean dark surfaces.","css":[]}'));
    await builder.updateCodeApp('budget', 'Make this app dark and match the style of its widget. Preserve the full app functionality, layout and saved records.', '', 'app', { appId: 'budget', view: 'widget' });
    const request = gemini.generateText.mock.calls[0][0];
    expect(request.images).toHaveLength(2);
    expect(request.prompt).toContain('READ-ONLY STYLE REFERENCE: Weekly Budget (budget), widget');
    expect(request.prompt).toContain('"purpose":"style-reference"');
    expect(request.prompt).toContain('--widget-background:#dfff80');
    expect(request.systemInstruction).toContain('restyling an existing');
    expect(gemini.generateText.mock.calls[1][0].images).toHaveLength(3);
    expect(gemini.generateText.mock.calls[1][0].systemInstruction).not.toContain('This request is colors only');
    expect(registry.installCodeVersion.mock.calls[0][1].source).toBe(source);
    expect(registry.installCodeVersion.mock.calls[0][1].css).toContain('.home-widget{--widget-background:#dfff80;--widget-foreground:#172019}');
    expect(registry.installCodeVersion.mock.calls[0][1].css).not.toContain('.app{color:green}');
    expect(compiler.compile).not.toHaveBeenCalled();
    expect(registry.getCodeArtifact).toHaveBeenCalledExactlyOnceWith('budget');
  });

  it('rejects widget styling changes during an app-only edit before saving', async () => {
    const { builder, gemini, registry } = setup();
    const source = REFERENCE_SOURCE + '\nfunction Widget(){return <span>46%</span>}';
    const css = '.app{color:white}\n/* INSCRIBE WIDGET STYLE START */\n.home-widget{color:lime}\n/* INSCRIBE WIDGET STYLE END */';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'coin', manifest: REFERENCE_MANIFEST, source, css, javascript: 'saved', diagnostics: [], hasWidget: true });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [], css: [{ find: 'color:lime', replace: 'color:red' }] })));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    await expect(builder.updateCodeApp('coin', 'Change the app text color', '', 'app')).rejects.toThrow('app-only edit changed its widget');
    expect(registry.installCodeVersion).not.toHaveBeenCalled();
  });

  it('aborts the active model subscription without retrying or saving', async () => {
    const { builder, gemini, registry, router } = setup();
    const unsubscribe = vi.fn();
    gemini.generateText.mockReturnValue(new Observable(() => unsubscribe));
    const work = builder.buildFromContext();
    const stopped = expect(work).rejects.toBeInstanceOf(OperationCancelledError);
    await vi.waitFor(() => expect(gemini.generateText).toHaveBeenCalledOnce());

    builder.cancelBuild();
    await stopped;

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(gemini.generateText).toHaveBeenCalledOnce();
    expect(registry.createCodeApp).not.toHaveBeenCalled();
    expect(builder.status()).toEqual({ phase: 'idle', message: 'Build stopped' });
    expect(builder.previewDataId()).toBeNull();
    expect(builder.pendingAppId()).toBeNull();
    expect(router.url).toBe('/');
    expect(builder.events().at(-1)?.label).toBe('Build stopped');
  });

  it('ignores a late compiler result after stopping and allows another build', async () => {
    const { builder, gemini, registry, compiler } = setup();
    let finishCompile!: (value: any) => void;
    const compiled = { javascript: 'Inscribe.mount(App);', digest: 'test', diagnostics: [] };
    compiler.compile.mockReturnValueOnce(new Promise((resolve) => { finishCompile = resolve; }))
      .mockResolvedValue(compiled);
    gemini.generateText.mockReturnValue(of(packageText));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    const work = builder.buildFromContext();
    const stopped = expect(work).rejects.toBeInstanceOf(OperationCancelledError);
    await vi.waitFor(() => expect(compiler.compile).toHaveBeenCalledOnce());
    builder.cancelBuild();
    await stopped;
    expect(registry.createCodeApp).not.toHaveBeenCalled();

    await builder.buildFromContext();
    const events = builder.events();
    finishCompile(compiled);
    await Promise.resolve();

    expect(registry.createCodeApp).toHaveBeenCalledOnce();
    expect(builder.events()).toBe(events);
    expect(builder.status().phase).toBe('done');
  });

  it('cancels styling without retrying or replacing the saved app', async () => {
    const { builder, gemini, registry } = setup();
    registry.getCodeArtifact.mockResolvedValue({
      appId: 'app-existing', versionId: 'old', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '', javascript: 'old code', diagnostics: [],
    });
    const unsubscribe = vi.fn();
    gemini.generateText.mockReturnValue(new Observable(() => unsubscribe));
    const work = builder.updateCodeApp('app-existing', 'Change the card color to blue');
    const stopped = expect(work).rejects.toBeInstanceOf(OperationCancelledError);
    await vi.waitFor(() => expect(gemini.generateText).toHaveBeenCalledOnce());
    builder.cancelBuild();
    await stopped;

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(gemini.generateText).toHaveBeenCalledOnce();
    expect(registry.installCodeVersion).not.toHaveBeenCalled();
    expect(builder.status().message).toBe('Build stopped');
  });

  it('reads raw TSX sections without JSON-escaping the React code', () => {
    const raw = `${PACKAGE_MARKERS.manifest}\n${JSON.stringify(REFERENCE_MANIFEST)}\n` +
      `${PACKAGE_MARKERS.source}\n${REFERENCE_SOURCE}\n${PACKAGE_MARKERS.css}\n.card{content:"📚 | books"}\n${PACKAGE_MARKERS.end}`;
    const parsed = unpackGeneratedPackage(raw);
    expect(parsed.source).toContain('function App()');
    expect(parsed.source).toContain('React.useState');
    expect(parsed.css).toContain('📚 | books');
    expect(parsed.manifest).toEqual(REFERENCE_MANIFEST);
  });

  it('records each failed check and never installs a failed candidate', async () => {
    const { builder, gemini, registry, compiler } = setup();
    let calls = 0, title = 'Records';
    gemini.generateText.mockImplementation(() => {
      if (!calls++) return of(packageText);
      const next = 'Repair ' + calls;
      const patch = { source: [{ find: `title="${title}"`, replace: `title="${next}"` }], css: [] };
      title = next; return of(JSON.stringify(patch));
    });
    compiler.compile.mockRejectedValue(new Error('TypeScript check failed:\napp.tsx:4 Bad property.'));

    await expect(builder.buildFromContext()).rejects.toThrow('See the activity log');
    expect(gemini.generateText).toHaveBeenCalledTimes(10);
    expect(registry.createCodeApp).not.toHaveBeenCalled();
    expect(builder.status().phase).toBe('error');
    expect(builder.events().filter((event) => event.label === 'TypeScript check failed')).toHaveLength(10);
    expect(builder.events().some((event) => event.label === 'Repair attempt 2 of 10')).toBe(true);
  });

  it('repairs a compiler failure with section edits instead of returning another whole app', async () => {
    const { builder, gemini, registry, compiler } = setup();
    gemini.generateText.mockReturnValueOnce(of(packageText))
      .mockReturnValueOnce(of(JSON.stringify({ source: [{ find: 'title="Records"', replace: 'title="Entries"' }], css: [] })));
    compiler.compile.mockRejectedValueOnce(new Error('TypeScript check failed:\napp.tsx:4 Bad property.'))
      .mockResolvedValue({ javascript: 'checked code', digest: 'new digest', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.buildFromContext();

    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(gemini.generateText.mock.calls[1][0].responseMimeType).toBe('application/json');
    expect(gemini.generateText.mock.calls[1][0].systemInstruction).not.toContain(PACKAGE_MARKERS.source);
    expect(gemini.generateText.mock.calls[1][0].prompt).toContain('Bad property');
    const saved = registry.createCodeApp.mock.calls[0][0];
    expect(saved.source).toContain('title="Entries"');
    expect(saved.manifest).toEqual(REFERENCE_MANIFEST);
    expect(saved.css).toBe('');
    expect(saved.buildMetrics.attempts).toBe(2);
  });

  it('uses a CSS-only polish patch and totals usage across both model responses', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const original = JSON.stringify({ manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: '.button:hover{opacity:.8}' });
    gemini.generateText.mockImplementationOnce((request: any) => {
      request.onResponse({ usage: { promptTokenCount: 100, candidatesTokenCount: 200, thoughtsTokenCount: 20, cachedContentTokenCount: 80 }, finishReason: 'STOP' });
      return of(original);
    }).mockImplementationOnce((request: any) => {
      request.onResponse({ usage: { promptTokenCount: 50, candidatesTokenCount: 30, thoughtsTokenCount: 0 }, finishReason: 'STOP' });
      return of(JSON.stringify({ source: [], css: [{ find: ':hover', replace: ':active' }] }));
    });
    compiler.compile.mockResolvedValue({ javascript: 'original checked code', digest: 'digest', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.buildFromContext();

    expect(compiler.compile).toHaveBeenCalledOnce();
    const saved = registry.createCodeApp.mock.calls[0][0];
    expect(saved.source).toBe(REFERENCE_SOURCE);
    expect(saved.css).toBe('.button:active{opacity:.8}');
    expect(saved.javascript).toBe('original checked code');
    expect(saved.buildMetrics).toMatchObject({ attempts: 2, promptTokens: 150, outputTokens: 250,
      thinkingTokens: 20, cachedTokens: 80, usageComplete: true });
    expect(builder.debug().usageRequests).toBe(2);
    expect(gemini.generateText.mock.calls[1][0].prompt).toContain('source MUST be []');
  });

  it('keeps the working app when a style-only polish tries to change its code or manifest', async () => {
    const { builder, gemini, registry, compiler } = setup();
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({ manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: '.button:hover{opacity:.8}' })))
      .mockReturnValueOnce(of(JSON.stringify({ source: [{ find: 'title="Records"', replace: 'title="Changed"' }], css: [], manifest: { title: 'Changed' } })));
    compiler.compile.mockResolvedValue({ javascript: 'original', digest: 'digest', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.buildFromContext();

    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(compiler.compile).toHaveBeenCalledOnce();
    expect(registry.createCodeApp.mock.calls[0][0].source).toBe(REFERENCE_SOURCE);
    expect(registry.createCodeApp.mock.calls[0][0].manifest).toEqual(REFERENCE_MANIFEST);
    expect(builder.events().some((event) => event.label === 'Keeping the working app')).toBe(true);
  });

  it('falls back explicitly after an unsafe patch without partially applying it', async () => {
    const { builder, gemini, registry, compiler } = setup();
    gemini.generateText.mockReturnValueOnce(of(packageText))
      .mockReturnValueOnce(of(JSON.stringify({ source: [{ find: 'title="Records"', replace: 'title="Changed"' }], css: [{ find: 'missing selector', replace: 'x' }] })))
      .mockReturnValueOnce(of(packageText));
    compiler.compile.mockRejectedValueOnce(new Error('TypeScript check failed:\napp.tsx:4 Bad property.'))
      .mockResolvedValue({ javascript: 'fixed', digest: 'digest', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.buildFromContext();

    expect(gemini.generateText).toHaveBeenCalledTimes(3);
    expect(gemini.generateText.mock.calls[2][0].responseMimeType).toBe('text/plain');
    expect(gemini.generateText.mock.calls[2][0].prompt).not.toContain('title="Changed"');
    expect(registry.createCodeApp.mock.calls[0][0].source).toBe(REFERENCE_SOURCE);
    expect(builder.events().some((event) => event.label === 'Full generation fallback')).toBe(true);
  });

  it('expands diagnostic context on request while keeping the repair as a patch', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const source = Array.from({ length: 120 }, (_, i) => `// line ${i + 1}: ${'context '.repeat(9)}`).join('\n') + '\n' + REFERENCE_SOURCE;
    expect(patchSourceContext(source, 'app.tsx:60 Bad property.')).not.toContain('function App');
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({ manifest: REFERENCE_MANIFEST, source, css: '' })))
      .mockReturnValueOnce(of('{"needsContext":true}'))
      .mockReturnValueOnce(of(JSON.stringify({ source: [{ find: 'title="Records"', replace: 'title="Entries"' }], css: [] })));
    compiler.compile.mockRejectedValueOnce(new Error('TypeScript check failed:\napp.tsx:60 Bad property.'))
      .mockResolvedValue({ javascript: 'fixed', digest: 'digest', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.buildFromContext();

    expect(gemini.generateText.mock.calls[1][0].prompt).toContain('Excerpt starting at original line');
    expect(gemini.generateText.mock.calls[2][0].prompt).toContain('function App');
    expect(gemini.generateText.mock.calls[2][0].responseMimeType).toBe('application/json');
    expect(registry.createCodeApp.mock.calls[0][0].source).toContain('title="Entries"');
    expect(builder.events().some((event) => event.label === 'Full generation fallback')).toBe(false);
  });

  it('counts usage for a style edit and resets unknown usage on the next run', async () => {
    const { builder, gemini, registry } = setup();
    registry.getCodeArtifact.mockResolvedValue({ appId: 'app-existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '.card{color:red}', javascript: 'old', digest: 'old', diagnostics: [] });
    gemini.generateText.mockImplementationOnce((request: any) => {
      request.onResponse({ usage: { promptTokenCount: 200, candidatesTokenCount: 10, thoughtsTokenCount: 5 }, finishReason: 'STOP' });
      return of(JSON.stringify({ source: [], css: [{ find: 'color:red', replace: 'color:blue' }] }));
    }).mockReturnValueOnce(of(JSON.stringify({ source: [], css: [{ find: 'color:red', replace: 'color:green' }] })));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('app-existing', 'Change the color to blue');
    expect(builder.debug()).toMatchObject({ generationAttempts: 1, promptTokens: 200, outputTokens: 15, usageRequests: 1 });
    await builder.updateCodeApp('app-existing', 'Change the color to green');
    expect(builder.debug()).toMatchObject({ generationAttempts: 1, promptTokens: null, outputTokens: null, usageRequests: 0 });
  });

  it('stops immediately on a model service failure and shows a safe cause', async () => {
    const { builder, gemini, registry } = setup();
    gemini.generateText.mockReturnValue(throwError(() =>
      new GeminiRequestError('The configured model was not found (HTTP 404).', 404)));

    await expect(builder.buildFromContext()).rejects.toThrow('not found');
    expect(gemini.generateText).toHaveBeenCalledOnce();
    expect(registry.createCodeApp).not.toHaveBeenCalled();
    expect(builder.events().some((event) => event.label === 'Model request failed')).toBe(true);
  });

  it('builds on the actual app route and activates the checked version there', async () => {
    const { builder, gemini, registry, compiler, router } = setup();
    gemini.generateText.mockReturnValue(of(packageText));
    compiler.compile.mockResolvedValue({ javascript: 'Inscribe.mount(App);', digest: 'test', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.buildFromContext();
    expect(router.navigate.mock.calls[0][0]).toEqual(['/app', builder.pendingAppId()]);
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(registry.createCodeApp).toHaveBeenCalledOnce();
    expect(builder.previewDataId()).toBeNull();
    expect(builder.previewCandidate()).toBeNull();
    expect(builder.finishedAppId()).not.toBeNull();
    expect(builder.status().phase).toBe('done');
    await builder.openFinishedApp();
    expect(router.navigate.mock.calls.at(-1)?.[0][0]).toBe('/app');
  });

  it('applies only unique exact replacements', () => {
    expect(applyExactEdits('one two three', [{ find: 'two', replace: 'four' }])).toBe('one four three');
    expect(() => applyExactEdits('one one', [{ find: 'one', replace: 'two' }])).toThrow('exactly one');
    expect(() => applyExactEdits('aaaa', [{ find: 'aaa', replace: 'b' }])).toThrow('exactly one');
    expect(() => applyExactEdits('x'.repeat(4_001), [{ find: 'x'.repeat(4_001), replace: 'small' }])).toThrow('find 4001/4,000');
    expect(() => applyExactEdits('old', [{ find: 'old', replace: 'x'.repeat(6_001) }])).toThrow('replace 6001/6,000');
  });

  it('recognizes a retro redesign as styling and a new control as behavior', () => {
    expect(isVisualEditRequest("redesign this app's UI so it looks more retro")).toBe(true);
    expect(isVisualEditRequest('Make the buttons larger and more rounded')).toBe(true);
    expect(isVisualEditRequest('Add a new button that saves scores')).toBe(false);
    expect(isExplicitRedesign("Redesign this app's UI so it looks more retro")).toBe(true);
    expect(isExplicitRedesign('Fix text contrast in white mode')).toBe(false);
    expect(isExplicitRedesign("Don't redesign the app, just fix the text color")).toBe(false);
    expect(isExplicitRedesign('Do not change the theme, fix the grey buttons')).toBe(false);
    expect(isExplicitRedesign('Redesign the button')).toBe(false);
    expect(isThemeModeRequest('turn this app into white mode')).toBe(true);
    expect(isThemeModeRequest('Switch to dark mode')).toBe(true);
    expect(isThemeModeRequest('Fix text contrast in white mode')).toBe(false);
    expect(isThemeModeRequest("Don't change it to dark mode")).toBe(false);
  });

  it('uses low-thinking color-only CSS for a white-mode switch and rejects layout changes', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const css = '.page{padding:20px;font-family:serif;background:#111;color:white}';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css, javascript: 'original', digest: 'original', diagnostics: [] });
    gemini.generateText.mockReturnValueOnce(of('.page{background:white;color:#111;padding:30px}'))
      .mockReturnValueOnce(of('.page{background:white;color:#111}.input{color:#111;background:#eee}'));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('existing', 'turn this app into white mode');

    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(gemini.generateText.mock.calls[0][0]).toMatchObject({ thinkingLevel: 'LOW', maxOutputTokens: 8192, responseMimeType: 'text/plain' });
    expect(gemini.generateText.mock.calls[1][0].prompt).toContain('cannot change padding');
    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.source).toBe(REFERENCE_SOURCE);
    expect(saved.javascript).toBe('original');
    expect(saved.css).toContain(css);
    expect(saved.css).not.toContain('padding:30px');
    expect(compiler.compile).not.toHaveBeenCalled();
  });

  it('validates theme declarations inside media queries without allowing typography or layout edits', () => {
    expect(() => validateThemeColors(':root{--bg:#fff;--text:rgb(20,20,20)}@media(max-width:400px){.field{color:#111;background-color:#eee}}')).not.toThrow();
    expect(() => validateThemeColors('.page{color:#111;font-family:serif}')).toThrow('font-family');
    expect(() => validateThemeColors('.page{transform:scale(.9)}')).toThrow('transform');
    expect(() => validateThemeColors(':root{--spacing:20px}')).toThrow('--spacing');
    expect(() => validateThemeColors(':root{--font:serif}')).toThrow('--font');
  });

  it('distinguishes requested font/layout changes from instructions to preserve them', () => {
    expect(requestsLayoutOrTypography('Turn this app into white mode. Keep the exact layout, typography, control sizes and behavior.')).toBe(false);
    expect(requestsLayoutOrTypography('Turn this app into white mode and change the font to Georgia')).toBe(true);
    expect(requestsLayoutOrTypography('Switch to dark mode and make the headings larger')).toBe(true);
    expect(requestsLayoutOrTypography('Make it white and use Georgia')).toBe(true);
  });

  it.each([
    ['Change the font to Georgia', [{ find: 'font-family:system-ui', replace: 'font-family:Georgia' }]],
    ['Change the layout to a single column', [{ find: 'grid-template-columns:1fr 1fr', replace: 'grid-template-columns:1fr' }]],
    ['Turn this app into white mode and change the font to Georgia', [
      { find: 'background:#111;color:#fff', replace: 'background:#fff;color:#111' },
      { find: 'font-family:system-ui', replace: 'font-family:Georgia' },
    ]],
  ])('allows requested visual changes: %s', async (request, edits) => {
    const { builder, gemini, registry, compiler } = setup();
    const css = '.page{background:#111;color:#fff;font-family:system-ui}.grid{display:grid;grid-template-columns:1fr 1fr}';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css, javascript: 'original', digest: 'original', diagnostics: [] });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [], css: edits })));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('existing', request);

    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.css).toBe(applyExactEdits(css, edits));
    expect(saved.source).toBe(REFERENCE_SOURCE);
    expect(saved.manifest).toBe(REFERENCE_MANIFEST);
    expect(compiler.compile).not.toHaveBeenCalled();
    expect(gemini.generateText.mock.calls[0][0].responseMimeType).toBe('application/json');
  });

  it('allows a requested layout change to reorder JSX while keeping the field bindings', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const label = '<label>Label<UI.Input value={label} onChange={(event: any) => setLabel(event.target.value)} /></label>';
    const amount = '<label>Amount<UI.Input value={amount} onChange={(event: any) => setAmount(event.target.value)} /></label>';
    const find = `${label}\n      ${amount}`;
    const replace = `${amount}\n      ${label}`;
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '.page{background:white}', javascript: 'original', diagnostics: [] });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [{ find, replace }], css: [] })));
    compiler.compile.mockResolvedValue({ javascript: 'reordered', digest: 'reordered', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('existing', 'Change the layout so Amount appears before Label in the form');

    expect(registry.installCodeVersion.mock.calls[0][1].source).toBe(REFERENCE_SOURCE.replace(find, replace));
    expect(registry.installCodeVersion.mock.calls[0][1].manifest).toBe(REFERENCE_MANIFEST);
    expect(compiler.compile).toHaveBeenCalledOnce();
  });

  it('gives truncated patches more completion space instead of repeating the same small cap', async () => {
    const { builder, gemini, registry, compiler } = setup();
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '.page{background:white}', javascript: 'original', diagnostics: [] });
    gemini.generateText.mockImplementationOnce((request: any) => {
      request.onResponse({ usage: { promptTokenCount: 500, candidatesTokenCount: 100, thoughtsTokenCount: 3900 }, finishReason: 'MAX_TOKENS' });
      return of('{"source":[');
    }).mockImplementationOnce((request: any) => {
      request.onResponse({ usage: { promptTokenCount: 500, candidatesTokenCount: 100, thoughtsTokenCount: 100 }, finishReason: 'STOP' });
      return of(JSON.stringify({ source: [{ find: 'title="Records"', replace: 'title="Entries"' }], css: [] }));
    });
    compiler.compile.mockResolvedValue({ javascript: 'fixed', digest: 'fixed', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('existing', 'Change the Records heading to Entries');

    expect(gemini.generateText.mock.calls[0][0]).toMatchObject({ thinkingLevel: 'LOW', maxOutputTokens: 8192 });
    expect(gemini.generateText.mock.calls[1][0]).toMatchObject({ thinkingLevel: 'LOW', maxOutputTokens: 12288 });
    expect(registry.installCodeVersion).toHaveBeenCalledOnce();
    expect(builder.debug()).toMatchObject({ promptTokens: 1000, outputTokens: 4200, thinkingTokens: 4000 });
  });

  it('keeps white mode and all unrelated CSS when fixing text contrast', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const css = ':root{--bg:#fff;--text:#111}.page{padding:20px;font-family:serif}.input{background:#ddd;color:#777}';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css, javascript: 'original', digest: 'original', diagnostics: [] });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [], css: [{ find: 'color:#777', replace: 'color:#111' }] })));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('existing', 'Some textbox text is hard to read on grey backgrounds. Fix that in white mode.');

    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.css).toBe(css.replace('color:#777', 'color:#111'));
    expect(saved.source).toBe(REFERENCE_SOURCE);
    expect(saved.javascript).toBe('original');
    expect(compiler.compile).not.toHaveBeenCalled();
    expect(gemini.generateText.mock.calls.every((call) => call[0].responseMimeType === 'application/json')).toBe(true);
  });

  it('does not regenerate or save an existing app after repeated rejected edits', async () => {
    const { builder, gemini, registry } = setup();
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '.page{background:white}', javascript: 'original', diagnostics: [] });
    gemini.generateText.mockReturnValue(of(packageText));

    await expect(builder.updateCodeApp('existing', 'Add a reset button')).rejects.toThrow('saved app, UI, and records were kept');

    expect(gemini.generateText).toHaveBeenCalledTimes(10);
    expect(gemini.generateText.mock.calls.every((call) => call[0].responseMimeType === 'application/json')).toBe(true);
    expect(registry.installCodeVersion).not.toHaveBeenCalled();
    expect(builder.events().some((event) => event.label === 'Full generation fallback')).toBe(false);
    expect(builder.previewCandidate()).toBeNull();
  });

  it('renames app metadata without replacing source or styling', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const css = '.page{background:white;color:black}';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css, javascript: 'original', digest: 'original', diagnostics: [] });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [], css: [], metadata: { title: 'My Budget' } })));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('existing', 'Rename this app to My Budget');

    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.manifest.title).toBe('My Budget');
    expect(saved.manifest.collections).toEqual(REFERENCE_MANIFEST.collections);
    expect(saved.source).toBe(REFERENCE_SOURCE);
    expect(saved.css).toBe(css);
    expect(compiler.compile).not.toHaveBeenCalled();
    expect(gemini.generateText).toHaveBeenCalledOnce();
  });

  it('rejects entire-file replacements for a narrow existing-app edit', async () => {
    const { builder, gemini, registry } = setup();
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css: '.page{background:white}', javascript: 'original', diagnostics: [] });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [{ find: REFERENCE_SOURCE, replace: 'function App(){return <p>New UI</p>}' }], css: [] })));

    await expect(builder.updateCodeApp('existing', 'Change the Records heading to Entries')).rejects.toThrow('entire file');
    expect(registry.installCodeVersion).not.toHaveBeenCalled();
    expect(gemini.generateText).toHaveBeenCalledTimes(10);
  });

  it('repairs a failed existing-app patch without falling back to regeneration', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const css = '.page{background:white;color:black}';
    registry.getCodeArtifact.mockResolvedValue({ appId: 'existing', manifest: REFERENCE_MANIFEST,
      source: REFERENCE_SOURCE, css, javascript: 'original', diagnostics: [] });
    gemini.generateText.mockReturnValueOnce(of(JSON.stringify({ source: [{ find: 'title="Records"', replace: 'title="Broken"' }], css: [] })))
      .mockReturnValueOnce(of(JSON.stringify({ source: [{ find: 'title="Broken"', replace: 'title="Entries"' }], css: [] })));
    compiler.compile.mockRejectedValueOnce(new Error('TypeScript check failed:\napp.tsx:8 Bad property.'))
      .mockResolvedValue({ javascript: 'fixed', digest: 'fixed', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('existing', 'Change the Records heading to Entries');

    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.source).toBe(REFERENCE_SOURCE.replace('title="Records"', 'title="Entries"'));
    expect(saved.css).toBe(css);
    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(gemini.generateText.mock.calls.every((call) => call[0].responseMimeType === 'application/json')).toBe(true);
  });

  it('uses a small styling edit without regenerating TSX or navigating away', async () => {
    const { builder, gemini, registry, compiler, router } = setup();
    const previous = {
      appId: 'app-existing', versionId: 'old', createdAt: 1,
      manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: '.card{color:red}',
      javascript: 'Inscribe.mount(App);', digest: 'digest', diagnostics: [],
    };
    registry.getCodeArtifact.mockResolvedValue(previous);
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [], css: [{ find: 'color:red', replace: 'color:blue' }] })));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    router.url = '/app/app-existing';

    await builder.updateCodeApp('app-existing', 'Change the card color to blue');
    expect(gemini.generateText).toHaveBeenCalledOnce();
    expect(compiler.compile).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.source).toBe(REFERENCE_SOURCE);
    expect(saved.manifest).toBe(REFERENCE_MANIFEST);
    expect(saved.javascript).toBe(previous.javascript);
    expect(saved.css).toBe('.card{color:blue}');
  });

  it('retries incomplete retro CSS once without regenerating the app', async () => {
    const { builder, gemini, registry, compiler } = setup();
    registry.getCodeArtifact.mockResolvedValue({
      appId: 'app-existing', versionId: 'old', createdAt: 1,
      manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: '.card{color:red}',
      javascript: 'old code', digest: 'old digest', diagnostics: [],
    });
    gemini.generateText.mockReturnValueOnce(of('.card{')).mockReturnValueOnce(of('.card{font-family:monospace}'));
    gemini.lastFinishReason = vi.fn().mockReturnValueOnce('MAX_TOKENS').mockReturnValue('STOP');
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('app-existing', "Redesign this app's UI so it looks more retro");
    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(compiler.compile).not.toHaveBeenCalled();
    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.css).toContain('font-family:monospace');
    expect(saved.source).toBe(REFERENCE_SOURCE);
    expect(builder.events().some((event) => event.label === 'Requesting app code · attempt 1 of 10')).toBe(false);
  });

  it('keeps an existing retro theme when fixing a narrow layout', async () => {
    const { builder, gemini, registry } = setup();
    const retro = '/* INSCRIBE VISUAL EDIT START */\n.si-app{background:#12101b}\n/* INSCRIBE VISUAL EDIT END */';
    registry.getCodeArtifact.mockResolvedValue({
      appId: 'app-existing', versionId: 'old', createdAt: 1,
      manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: retro,
      javascript: 'old code', digest: 'old digest', diagnostics: [],
    });
    gemini.generateText.mockReturnValue(of(JSON.stringify({ source: [], css: [{ find: '.si-app{background:#12101b}', replace: '.si-app{background:#12101b;height:var(--inscribe-available-height)}' }] })));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('app-existing', 'Fix the vertical layout overflow and preserve the current colors');
    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.css).toContain('background:#12101b');
    expect(saved.css).toContain('height:var(--inscribe-available-height)');
  });

  it('uses a targeted code replacement for a small behavior edit', async () => {
    const { builder, gemini, registry, compiler, router } = setup();
    registry.getCodeArtifact.mockResolvedValue({
      appId: 'app-existing', versionId: 'old', createdAt: 1,
      manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: '',
      javascript: 'old code', digest: 'old digest', diagnostics: [],
    });
    gemini.generateText.mockReturnValue(of(JSON.stringify({
      source: [{ find: '<UI.Card title="Records">', replace: '<UI.Card title="Entries">' }], css: [],
    })));
    compiler.compile.mockResolvedValue({ javascript: 'new code', digest: 'new digest', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);
    router.url = '/app/app-existing';

    await builder.updateCodeApp('app-existing', 'Change the Records heading to Entries');
    expect(gemini.generateText).toHaveBeenCalledOnce();
    expect(compiler.compile).toHaveBeenCalledOnce();
    expect(router.navigate).not.toHaveBeenCalled();
    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.source).toContain('<UI.Card title="Entries">');
    expect(saved.javascript).toBe('new code');
  });

  it('keeps a working candidate if optional design polish fails', async () => {
    const { builder, gemini, registry, compiler } = setup();
    const flashy = `${PACKAGE_MARKERS.manifest}\n${JSON.stringify(REFERENCE_MANIFEST)}\n` +
      `${PACKAGE_MARKERS.source}\n${REFERENCE_SOURCE}\n${PACKAGE_MARKERS.css}\n` +
      '.a{background:linear-gradient(red,blue);box-shadow:0 1px 8px #000}' +
      '.b{background:radial-gradient(red,blue);box-shadow:0 1px 8px #000;filter:blur(4px)}' +
      '.c{background:linear-gradient(red,blue);box-shadow:0 1px 8px #000}' +
      `\n${PACKAGE_MARKERS.end}`;
    gemini.generateText
      .mockReturnValueOnce(of(flashy))
      .mockReturnValueOnce(throwError(() => new GeminiRequestError('Model request failed.', 500)));
    compiler.compile.mockResolvedValue({ javascript: 'Inscribe.mount(App);', digest: 'test', diagnostics: [] });
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.buildFromContext();
    expect(gemini.generateText).toHaveBeenCalledTimes(2);
    expect(registry.createCodeApp).toHaveBeenCalledOnce();
    expect(registry.createCodeApp.mock.calls[0][0].designReview.length).toBeGreaterThan(0);
    expect(builder.events().some((event) => event.label === 'Keeping the working app')).toBe(true);
    expect(builder.status().phase).toBe('done');
  });

  it('does not include an API key or request URL in HTTP errors', () => {
    const error = new HttpErrorResponse({
      status: 404,
      url: 'https://example.test/models/missing:generateContent?key=SUPER_SECRET',
      error: { error: { message: 'Request failed for key SUPER_SECRET' } },
    });
    const described = describeGeminiFailure(error, 'missing-model');
    expect(described.message).toContain('missing-model');
    expect(described.message).not.toContain('SUPER_SECRET');
    expect(described.message).not.toContain('https://');
  });
});
