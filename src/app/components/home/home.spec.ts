import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { UINode } from '../../models/ui-node';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';
import { UiRuntimeStorageService } from '../../services/core/ui-runtime-storage.service';
import { Home } from './home';
import { AppBuilderService } from '../../services/core/app-builder';
import { StarterAppsService } from '../../services/core/starter-apps';
import { MicroAppRecord } from '../../models/micro-app';
import { CodeAppCompiler } from '../../services/core/code-app-compiler';
import { CodeAppBridge } from '../../services/core/code-app-bridge';
import { REFERENCE_MANIFEST } from '../../testing/reference-code-app';

describe('generated widget previews', () => {
  let layout: UINode;
  let state: Record<string, unknown>;
  let registry: {
    revision: ReturnType<typeof signal<number>>;
    apps: ReturnType<typeof signal<MicroAppRecord[]>>;
    getLayout: ReturnType<typeof vi.fn>;
    runtimeIdFor: ReturnType<typeof vi.fn>;
    updateAppLayout: ReturnType<typeof vi.fn>;
    reorderApps: ReturnType<typeof vi.fn>;
    getCodeArtifact: ReturnType<typeof vi.fn>;
  };
  let router: { navigate: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    layout = { type: 'stack', props: { theme: 'teal' }, children: [
      { type: 'button', props: { text: 'Start timer', action: 'set:state.running:true' } },
    ] };
    state = {};
    registry = {
      revision: signal(0),
      apps: signal([{ id: 'app-one', title: 'Timer', createdAt: 1 }]),
      getLayout: vi.fn().mockImplementation(() => layout),
      runtimeIdFor: vi.fn().mockReturnValue('micro-app:app-one'),
      updateAppLayout: vi.fn(),
      reorderApps: vi.fn(),
      getCodeArtifact: vi.fn().mockResolvedValue(null),
    };
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        { provide: StarterAppsService, useValue: { ensureInstalled: vi.fn().mockResolvedValue(undefined), installing: signal(false), error: signal('') } },
        provideRouter([]),
        { provide: MicroAppRegistryService, useValue: registry },
        { provide: UiRuntimeStorageService, useValue: { loadState: () => state } },
        { provide: AppBuilderService, useValue: {
          status: signal({ phase: 'idle', message: '' }),
          finishedAppId: signal<string | null>(null),
          previewDataId: signal<string | null>(null),
          pendingAppId: signal<string | null>(null),
        } },
      ],
    }).compileComponents();
    router = { navigate: vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true) };
  });

  it('does not invent charts or advertise actions that only navigate', () => {
    layout.props.widget = { variant: 'bars', value: 0 };
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    const home = fixture.componentInstance as any;
    const card = home.cards()[0];

    expect(card.metric).toBe('0');
    expect(card.variant).toBe('number');
    expect(card.bars).toEqual([]);
    expect(card.progress).toBeNull();
    expect(home.actionsFor(card)).toEqual(['Open app', 'Ask Inscribe']);
    expect(fixture.nativeElement.querySelector('.mini-bars')).toBeNull();
  });

  it('uses explicit bound preview data and accepts the timer variant', () => {
    state = { count: 3, weekly: [20, 50, 80] };
    layout.props.widget = { variant: 'bars', value: '{{state.count}}', bars: '{{state.weekly}}' };
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    const home = fixture.componentInstance as any;
    const card = home.cards()[0];
    expect(card.metric).toBe('3');
    expect(card.variant).toBe('bars');
    expect(card.bars).toEqual([20, 50, 80]);

    layout.props.widget = { variant: 'timer', value: '25:00' };
    registry.revision.update((value) => value + 1);
    expect(home.cards()[0].variant).toBe('timer');
  });

  it('opens a noninteractive widget directly instead of showing the actions drawer', () => {
    const fixture = TestBed.createComponent(Home); fixture.detectChanges();
    fixture.nativeElement.querySelector('.widget-preview').click();
    expect(router.navigate).toHaveBeenCalledWith(['/app', 'app-one']);
    expect(fixture.nativeElement.querySelector('.quick-drawer')).toBeNull();
  });

  it('puts the app-name button after content, opens the app and keeps quick actions on its context menu', () => {
    const fixture = TestBed.createComponent(Home); fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const title = element.querySelector('.widget-title') as HTMLButtonElement;
    expect(element.querySelector('.widget-header,.widget-open')).toBeNull();
    expect(title.previousElementSibling?.classList.contains('widget-preview')).toBe(true);
    title.click(); expect(router.navigate).toHaveBeenCalledWith(['/app','app-one']);
    title.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})); fixture.detectChanges();
    expect(element.querySelector('.quick-drawer')?.textContent).toContain('Ask Inscribe');
  });
  it('opens from the outer card padding without duplicating button navigation or opening during arrangement', () => {
    const fixture=TestBed.createComponent(Home);fixture.detectChanges();
    const element=fixture.nativeElement as HTMLElement;
    (element.querySelector('.widget') as HTMLElement).click();
    expect(router.navigate).toHaveBeenCalledTimes(1);
    (element.querySelector('.widget-title') as HTMLElement).click();
    expect(router.navigate).toHaveBeenCalledTimes(2);
    (fixture.componentInstance as any).ui.arranging.set(true);
    (element.querySelector('.widget') as HTMLElement).click();
    expect(router.navigate).toHaveBeenCalledTimes(2);
  });

  it('offers a way back to an in-progress build from home', () => {
    const builder = TestBed.inject(AppBuilderService) as any;
    builder.status.set({ phase: 'building', message: 'Checking TypeScript' });
    builder.pendingAppId.set('app-building');
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    const banner = fixture.nativeElement.querySelector('.build-banner') as HTMLButtonElement;
    expect(banner.textContent).toContain('Checking TypeScript');
    banner.click();
    expect(router.navigate).toHaveBeenCalledWith(['/app', 'app-building']);
  });

  it('keeps app navigation inactive while arranging and disables moves past either end', () => {
    registry.apps.set([
      { id: 'app-one', title: 'Timer', createdAt: 1 },
      { id: 'app-two', title: 'Water', createdAt: 2 },
      { id: 'app-three', title: 'Budget', createdAt: 3 },
    ]);
    const fixture = TestBed.createComponent(Home);
    const home = fixture.componentInstance as any;
    home.ui.arranging.set(true);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const earlier = element.querySelector('[aria-label="Move Timer earlier"]') as HTMLButtonElement;
    const later = element.querySelector('[aria-label="Move Budget later"]') as HTMLButtonElement;
    expect(earlier.disabled).toBe(true);
    expect(later.disabled).toBe(true);
    (element.querySelector('.widget-title') as HTMLButtonElement).click();
    (element.querySelector('.widget-preview') as HTMLButtonElement).click();
    expect(router.navigate).not.toHaveBeenCalled();

    (element.querySelector('[aria-label="Move Water later"]') as HTMLButtonElement).click();
    expect(registry.reorderApps).toHaveBeenCalledWith(['app-one', 'app-three', 'app-two']);
    home.ui.arranging.set(false);
    fixture.detectChanges();
    expect(element.querySelector('app-widget-arrange-controls')?.hasAttribute('inert')).toBe(true);
    (element.querySelector('.widget-title') as HTMLButtonElement).click();
    expect(router.navigate).toHaveBeenCalledWith(['/app', 'app-one']);
  });

  it('animates both swapped cards without replacing them and cancels unfinished swaps', () => {
    registry.apps.set([
      { id: 'app-one', title: 'Timer', createdAt: 1 },
      { id: 'app-two', title: 'Water', createdAt: 2 },
      { id: 'app-three', title: 'Budget', createdAt: 3 },
    ]);
    registry.reorderApps.mockImplementation((ids: string[]) => {
      const apps = registry.apps();
      registry.apps.set(ids.map(id => apps.find(app => app.id === id)!));
    });
    const fixture = TestBed.createComponent(Home);
    const home = fixture.componentInstance as any;
    home.ui.arranging.set(true);
    fixture.detectChanges();
    const slots = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.widget-slot')];
    const cancellations = slots.map(() => vi.fn());
    const animations = slots.map((slot, i) => {
      vi.spyOn(slot, 'getBoundingClientRect').mockImplementation(() => {
        const index = Number(slot.style.order);
        return new DOMRect((index % 2) * 160, Math.floor(index / 2) * 200 + (index % 2) * 33, 150, 180);
      });
      const animate = vi.fn().mockReturnValue({ cancel: cancellations[i], onfinish: null });
      Object.defineProperty(slot, 'animate', { configurable: true, value: animate });
      return animate;
    });

    home.move(home.cards()[0], 1);
    expect(registry.apps().map(app => app.id)).toEqual(['app-two', 'app-one', 'app-three']);
    expect(fixture.nativeElement.querySelectorAll('.widget-slot')[0]).toBe(slots[0]);
    expect(slots[0].style.order).toBe('1');
    expect(animations[0].mock.calls[0][0]).toEqual([{ translate: '-160px -33px' }, { translate: '0px 0px' }]);
    expect(animations[1].mock.calls[0][0]).toEqual([{ translate: '160px 33px' }, { translate: '0px 0px' }]);
    expect(animations[2]).not.toHaveBeenCalled();

    home.move(home.cards()[1], 1);
    expect(cancellations[0]).toHaveBeenCalledTimes(1);
    expect(cancellations[1]).toHaveBeenCalledTimes(1);
    fixture.destroy();
    expect(cancellations[0]).toHaveBeenCalledTimes(2);
    expect(cancellations[2]).toHaveBeenCalledTimes(1);
  });

  it('keeps a live widget iframe mounted across reorders and refreshes only a new app version', async () => {
    const artifact = { appId: 'app-one', versionId: 'v1', createdAt: 1,
      manifest: { ...REFERENCE_MANIFEST, collections: [] }, source: '', css: '',
      javascript: 'code', digest: 'valid', diagnostics: [], hasWidget: true };
    vi.spyOn(TestBed.inject(CodeAppCompiler), 'getReactRuntime').mockResolvedValue('');
    vi.spyOn(TestBed.inject(CodeAppCompiler), 'verifyJavascript').mockResolvedValue(true);
    vi.spyOn(TestBed.inject(CodeAppBridge), 'attach').mockReturnValue(vi.fn());
    registry.getCodeArtifact.mockResolvedValue(artifact);
    registry.apps.set([
      { id: 'app-one', title: 'Water', createdAt: 1, runtimeKind: 'react-v1', activeVersionId: 'v1' },
      { id: 'app-two', title: 'Timer', createdAt: 2 },
    ]);
    registry.reorderApps.mockImplementation((ids: string[]) => {
      const apps = registry.apps();
      registry.apps.set(ids.map(id => apps.find(app => app.id === id)!));
      registry.revision.update(n => n + 1);
    });
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('iframe')).not.toBeNull();
    });
    const frame = fixture.nativeElement.querySelector('iframe');
    expect(frame).not.toBeNull();
    const home = fixture.componentInstance as any;
    home.ui.arranging.set(true);
    home.move(home.cards()[0], 1);
    await fixture.whenStable();
    expect(registry.getCodeArtifact).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('iframe')).toBe(frame);
    expect(fixture.nativeElement.querySelector('.widget-slot').style.order).toBe('1');

    registry.getCodeArtifact.mockResolvedValue({ ...artifact, versionId: 'v2' });
    registry.apps.update(apps => apps.map(app => app.id === 'app-one' ? { ...app, activeVersionId: 'v2' } : app));
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('iframe')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('iframe')).not.toBe(frame);
    });
    expect(registry.getCodeArtifact).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('iframe')).not.toBe(frame);
  });

  it('previews a drag without saving, restores cancellation, and commits a drop once', () => {
    registry.apps.set([
      { id: 'app-one', title: 'Timer', createdAt: 1 },
      { id: 'app-two', title: 'Water', createdAt: 2 },
      { id: 'app-three', title: 'Budget', createdAt: 3 },
    ]);
    registry.reorderApps.mockImplementation((ids: string[]) => {
      const apps = registry.apps(); registry.apps.set(ids.map(id => apps.find(app => app.id === id)!));
    });
    const fixture = TestBed.createComponent(Home);
    const home = fixture.componentInstance as any;
    home.ui.arranging.set(true); fixture.detectChanges();
    const slots = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.widget-slot')];
    const rect = (slot: HTMLElement) => {
      const index = Number(slot.style.order);
      return { left: (index % 2) * 160, top: Math.floor(index / 2) * 200 + (index % 2) * 33 };
    };
    vi.spyOn(home, 'slotRect').mockImplementation((slot: unknown) => rect(slot as HTMLElement));
    for (const slot of slots) {
      Object.defineProperties(slot, { offsetWidth: { value: 150 }, offsetHeight: { value: 180 } });
      vi.spyOn(slot, 'getBoundingClientRect').mockImplementation(() => {
        const r = rect(slot); return new DOMRect(r.left, r.top, 150, 180);
      });
    }
    home.startDrag(home.cards()[0], { x: 50, y: 50 });
    home.moveDrag({ x: 210, y: 83 });
    expect(home.cards().map((card: { id: string }) => card.id)).toEqual(['app-two', 'app-one', 'app-three']);
    expect(registry.reorderApps).not.toHaveBeenCalled();
    home.finishDrag(true);
    expect(home.cards().map((card: { id: string }) => card.id)).toEqual(['app-one', 'app-two', 'app-three']);
    expect(registry.reorderApps).not.toHaveBeenCalled();
    expect(slots[0].style.translate).toBe('');

    home.startDrag(home.cards()[0], { x: 50, y: 50 });
    home.moveDrag({ x: 210, y: 83 });
    home.ui.arranging.set(false); fixture.detectChanges();
    expect(home.draggingId()).toBeNull();
    expect(home.cards().map((card: { id: string }) => card.id)).toEqual(['app-one', 'app-two', 'app-three']);
    expect(registry.reorderApps).not.toHaveBeenCalled();
    home.ui.arranging.set(true); fixture.detectChanges();

    home.startDrag(home.cards()[0], { x: 50, y: 50 });
    home.moveDrag({ x: 210, y: 83 });
    home.finishDrag(false);
    expect(registry.reorderApps).toHaveBeenCalledExactlyOnceWith(['app-two', 'app-one', 'app-three']);
    expect(home.draggingId()).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.widget-slot')[0]).toBe(slots[0]);
  });

  it('scrolls toward the viewport edges while dragging and stops the frame loop on cancellation', () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    try {
      const fixture = TestBed.createComponent(Home);
      const home = fixture.componentInstance as any;
      home.ui.arranging.set(true); fixture.detectChanges();
      const scroll = document.createElement('div');
      vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 340, 500));
      home.startDrag(home.cards()[0], { x: 50, y: 50 });
      home.drag.scroll = scroll;
      vi.spyOn(home, 'moveDrag').mockImplementation(() => undefined);
      home.drag.pointer = { x: 50, y: 480 };
      home.scrollDrag(16.7);
      expect(scroll.scrollTop).toBeGreaterThan(0);
      const down = scroll.scrollTop;
      home.drag.pointer = { x: 50, y: 0 };
      home.scrollDrag(33.4);
      expect(scroll.scrollTop).toBeLessThan(down);
      home.finishDrag(true);
      expect(cancel).toHaveBeenCalledWith(42);
      const frames = raf.mock.calls.length;
      home.scrollDrag(50.1);
      expect(raf).toHaveBeenCalledTimes(frames);
      fixture.destroy();
    } finally { raf.mockRestore(); cancel.mockRestore(); }
  });
});
