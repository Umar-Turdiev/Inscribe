import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { REFERENCE_CSS, REFERENCE_MANIFEST, REFERENCE_SOURCE } from '../../../testing/reference-code-app';
import { AppBuilderService } from '../../../services/core/app-builder';
import { CodeAppBridge } from '../../../services/core/code-app-bridge';
import { CodeAppCompiler } from '../../../services/core/code-app-compiler';
import { MicroAppRegistryService } from '../../../services/core/micro-app-registry';
import { MicroAppHost } from './micro-app-host';

describe('in-place app preview', () => {
  it('shows the saved version, then a checked update, then the installed version in one app screen', async () => {
    const id = 'app-editing';
    const saved = {
      appId: id, versionId: 'saved', createdAt: 1,
      manifest: REFERENCE_MANIFEST, source: REFERENCE_SOURCE, css: REFERENCE_CSS,
      javascript: 'Inscribe.mount(App);', digest: 'test', diagnostics: [],
    };
    const candidate = { ...saved, versionId: 'candidate', css: '.card{color:blue}' };
    const app = { id, title: 'Record Lab', runtimeKind: 'react-v1', activeVersionId: 'saved' };
    const registry = {
      revision: signal(0), getApp: vi.fn(() => app), getCodeArtifact: vi.fn().mockResolvedValue(saved),
      getLayout: vi.fn(), runtimeIdFor: vi.fn(() => `micro-app:${id}`),
    };
    const builder = {
      status: signal({ phase: 'building', message: 'Updating the app' }),
      buildLayout: signal(null), buildStreamPhase: signal('layout'), saving: signal(false), cancelBuild: vi.fn(),
      pendingAppId: signal<string | null>(id), previewCandidate: signal<typeof candidate | null>(null),
      previewDataId: signal<string | null>('preview-editing'),
    };
    const bridge = { attach: vi.fn(() => () => undefined) };
    await TestBed.configureTestingModule({
      imports: [MicroAppHost],
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: MicroAppRegistryService, useValue: registry },
        { provide: AppBuilderService, useValue: builder },
        { provide: CodeAppBridge, useValue: bridge },
        { provide: CodeAppCompiler, useValue: {
          getReactRuntime: vi.fn().mockResolvedValue('window.InscribeReactRuntime = {};'),
          verifyJavascript: vi.fn().mockResolvedValue(true),
        } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(MicroAppHost);
    fixture.detectChanges();
    await vi.waitFor(() => expect((bridge.attach.mock.calls.at(-1) as unknown[] | undefined)?.[1]).toBe(id));
    const onResize = ((bridge.attach.mock.calls.at(-1) as unknown[])[3] as { resized(height: number): void }).resized;
    onResize(650);
    expect((fixture.nativeElement.querySelector('iframe') as HTMLIFrameElement).style.height).toBe('650px');
    const frame = fixture.nativeElement.querySelector('iframe') as HTMLIFrameElement;
    const workspace = document.createElement('div');
    workspace.className = 'workspace';
    frame.parentElement!.parentElement!.append(workspace);
    workspace.append(frame.parentElement!);
    const scrollPage = ((bridge.attach.mock.calls.at(-1) as unknown[])[3] as { scrollPage(delta: number): void }).scrollPage;
    scrollPage(120);
    expect(workspace.scrollTop).toBe(120);
    workspace.inert = true;
    scrollPage(80);
    expect(workspace.scrollTop).toBe(120);
    workspace.inert = false;
    const viewportMessage = vi.spyOn(frame.contentWindow!, 'postMessage');
    ((bridge.attach.mock.calls.at(-1) as unknown[])[3] as { ready(): void }).ready();
    expect(viewportMessage.mock.calls.some(([message]) =>
      (message as { kind?: string }).kind === 'inscribe:viewport')).toBe(true);

    builder.previewCandidate.set(candidate);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Preview · finishing checks');
    await vi.waitFor(() => expect((bridge.attach.mock.calls.at(-1) as unknown[] | undefined)?.[1]).toBe('preview-editing'));
    expect(fixture.nativeElement.querySelector('iframe').hasAttribute('inert')).toBe(true);

    app.activeVersionId = 'candidate';
    registry.getCodeArtifact.mockResolvedValue(candidate);
    registry.revision.update((value) => value + 1);
    builder.status.set({ phase: 'done', message: 'App updated.' });
    builder.previewDataId.set(null);
    fixture.detectChanges();
    await vi.waitFor(() => expect((bridge.attach.mock.calls.at(-1) as unknown[] | undefined)?.[1]).toBe(id));
    expect(fixture.nativeElement.querySelector('iframe').hasAttribute('inert')).toBe(false);
    expect(fixture.nativeElement.textContent).not.toContain('Preview · finishing checks');
  });
});
