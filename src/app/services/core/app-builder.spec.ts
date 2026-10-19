import { HttpErrorResponse } from '@angular/common/http';
import { EMPTY, Observable, of, throwError } from 'rxjs';
import { REFERENCE_MANIFEST, REFERENCE_SOURCE } from '../../testing/reference-code-app';
import { AppBuilderService, PACKAGE_MARKERS, applyExactEdits, isVisualEditRequest, unpackGeneratedPackage } from './app-builder';
import { GeminiRequestError, describeGeminiFailure } from './gemini';
import { OperationCancelledError } from './cancellation';

describe('builder activity', () => {
  function setup() {
    const context = { items: () => [{ kind: 'intent', text: 'Build a notes app' }] };
    const gemini = { generateText: vi.fn(), lastUsage: () => null, lastFinishReason: () => 'STOP' };
    const registry = { createCodeApp: vi.fn().mockResolvedValue({}), getCodeArtifact: vi.fn(), installCodeVersion: vi.fn().mockResolvedValue(undefined) };
    const compiler = { compile: vi.fn() };
    const bridge = {};
    const store = { deleteApp: vi.fn().mockResolvedValue(undefined), copyAppRecords: vi.fn().mockResolvedValue(undefined) };
    const router = { url: '/', events: EMPTY, navigate: vi.fn().mockImplementation(async (parts: string[]) => {
      router.url = parts.join('/');
      return true;
    }) };
    const builder = new AppBuilderService(
      context as any, gemini as any, registry as any, compiler as any,
      bridge as any, store as any, router as any,
    );
    return { builder, gemini, registry, compiler, router };
  }

  const packageText = JSON.stringify({ manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: '' });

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
    gemini.generateText.mockReturnValue(of(packageText));
    compiler.compile.mockRejectedValue(new Error('TypeScript check failed:\napp.tsx:4 Bad property.'));

    await expect(builder.buildFromContext()).rejects.toThrow('See the activity log');
    expect(gemini.generateText).toHaveBeenCalledTimes(3);
    expect(registry.createCodeApp).not.toHaveBeenCalled();
    expect(builder.status().phase).toBe('error');
    expect(builder.events().filter((event) => event.label === 'TypeScript check failed')).toHaveLength(3);
    expect(builder.events().some((event) => event.label === 'Repair attempt 2 of 3')).toBe(true);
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
  });

  it('recognizes a retro redesign as styling and a new control as behavior', () => {
    expect(isVisualEditRequest("redesign this app's UI so it looks more retro")).toBe(true);
    expect(isVisualEditRequest('Make the buttons larger and more rounded')).toBe(true);
    expect(isVisualEditRequest('Add a new button that saves scores')).toBe(false);
  });

  it('uses a small styling edit without regenerating TSX or navigating away', async () => {
    const { builder, gemini, registry, compiler, router } = setup();
    const previous = {
      appId: 'app-existing', versionId: 'old', createdAt: 1,
      manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: '.card{color:red}',
      javascript: 'Inscribe.mount(App);', digest: 'digest', diagnostics: [],
    };
    registry.getCodeArtifact.mockResolvedValue(previous);
    gemini.generateText.mockReturnValue(of('.card{color:blue}'));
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
    expect(saved.css).toContain('.card{color:red}');
    expect(saved.css).toContain('/* INSCRIBE VISUAL EDIT START */\n.card{color:blue}');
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
    expect(builder.events().some((event) => event.label === 'Requesting app code · attempt 1 of 3')).toBe(false);
  });

  it('keeps an existing retro theme when fixing a narrow layout', async () => {
    const { builder, gemini, registry } = setup();
    const retro = '/* INSCRIBE VISUAL EDIT START */\n.si-app{background:#12101b}\n/* INSCRIBE VISUAL EDIT END */';
    registry.getCodeArtifact.mockResolvedValue({
      appId: 'app-existing', versionId: 'old', createdAt: 1,
      manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: retro,
      javascript: 'old code', digest: 'old digest', diagnostics: [],
    });
    gemini.generateText.mockReturnValue(of('.si-app{height:var(--inscribe-available-height)}'));
    vi.spyOn(builder, 'inspectCandidate').mockResolvedValue(null);

    await builder.updateCodeApp('app-existing', 'Fix the vertical layout overflow and preserve the current colors');
    const saved = registry.installCodeVersion.mock.calls[0][1];
    expect(saved.css).toContain('.si-app{background:#12101b}');
    expect(saved.css).toContain('.si-app{height:var(--inscribe-available-height)}');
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
