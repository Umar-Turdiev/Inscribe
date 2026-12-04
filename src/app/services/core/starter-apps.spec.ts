import { StarterAppsService, STARTER_IDS, NUMBERED_APP_ORDER } from './starter-apps';
import { signal } from '@angular/core';

describe('built-in app installation', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { vi.unstubAllGlobals(); });
  function setup() {
    const apps = signal<any[]>([{ id: 'custom', title: 'My app', activeVersionId: 'user-v1' }]);
    const artifacts = STARTER_IDS.map(id => ({ appId: id, versionId: 'starter-new', javascript: 'code', digest: 'hash', hasWidget: true, manifest: {
      schemaVersion: 1, sdkVersion: 1, toolchain: 'react-tsx-v1', title: id, description: '', collections: [], widget: { tone: 'neutral', surface: 'solid', caption: '' }, actions: [{ id: 'open', label: 'Open app', presentation: 'open-app' }],
    } }));
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => artifacts }); vi.stubGlobal('fetch', fetch);
    const registry = { apps, getApp: (id: string) => apps().find(app => app.id === id),
      createCodeApp: vi.fn(async (artifact: any) => { apps.update(items => [{ id: artifact.appId, activeVersionId: artifact.versionId }, ...items]); }),
      installCodeVersion: vi.fn(async (id: string, artifact: any) => { apps.update(items => items.map(app => app.id === id ? { ...app, activeVersionId: artifact.versionId } : app)); }),
      reorderApps: vi.fn((ids: string[]) => apps.set(ids.map(id => apps().find(app => app.id === id)))),
    };
    const compiler = { verifyJavascript: vi.fn().mockResolvedValue(true) };
    const service = new StarterAppsService(registry as any, compiler as any);
    return { service, registry, compiler, fetch, apps };
  }
  it('installs all bundled apps once while preserving existing apps and order', async () => {
    const { service, registry, apps } = setup();
    await Promise.all([service.ensureInstalled(), service.ensureInstalled()]);
    expect(registry.createCodeApp).toHaveBeenCalledTimes(STARTER_IDS.length);
    expect(apps().map(app => app.id)).toEqual([...NUMBERED_APP_ORDER, 'custom', ...STARTER_IDS.filter(id => !NUMBERED_APP_ORDER.includes(id))]);
    await service.ensureInstalled(); expect(registry.createCodeApp).toHaveBeenCalledTimes(STARTER_IDS.length);
  });
  it('keeps deleted apps deleted and never replaces a user-edited starter', async () => {
    const { service, registry, apps } = setup();
    STARTER_IDS.forEach(id => localStorage.setItem('inscribe.starter-apps.installed.' + id, '1'));
    apps.update(items => [...items, { id: STARTER_IDS[0], activeVersionId: 'user-edited-v2' }]);
    await service.ensureInstalled();
    expect(registry.createCodeApp).not.toHaveBeenCalled(); expect(registry.installCodeVersion).not.toHaveBeenCalled();
    expect(apps()).toHaveLength(2);
  });
  it('updates only pristine bundled versions and retains records in the normal registry', async () => {
    const { service, registry, apps } = setup();
    STARTER_IDS.forEach(id => localStorage.setItem('inscribe.starter-apps.installed.' + id, '1'));
    apps.update(items => [...items, { id: STARTER_IDS[0], activeVersionId: 'starter-old' }]);
    await service.ensureInstalled(); expect(registry.installCodeVersion).toHaveBeenCalledOnce();
    expect(registry.installCodeVersion.mock.calls[0][0]).toBe(STARTER_IDS[0]);
  });
  it('migrates existing installs once and respects later manual ordering without restoring deleted apps', async () => {
    const { service, registry, apps } = setup();
    STARTER_IDS.forEach(id => localStorage.setItem('inscribe.starter-apps.installed.' + id, '1'));
    apps.set([{id:'custom',activeVersionId:'user-v1'},...['starter-fuel','starter-reflex','starter-race','starter-market'].map(id=>({id,activeVersionId:'user-v2'}))]);
    await service.ensureInstalled();
    expect(apps().map(app=>app.id)).toEqual([...NUMBERED_APP_ORDER,'custom']);
    expect(registry.installCodeVersion).not.toHaveBeenCalled();
    registry.reorderApps(['custom',...NUMBERED_APP_ORDER]);
    const restarted = new StarterAppsService(registry as any, {} as any);
    await restarted.ensureInstalled(); expect(apps()[0].id).toBe('custom');
  });
  it('installs nothing if any package fails integrity verification and allows retry', async () => {
    const { service, registry, compiler } = setup();
    compiler.verifyJavascript.mockResolvedValueOnce(false);
    await service.ensureInstalled(); expect(registry.createCodeApp).not.toHaveBeenCalled(); expect(service.error()).toBeTruthy();
    await service.ensureInstalled(); expect(registry.createCodeApp).toHaveBeenCalledTimes(STARTER_IDS.length);
  });
});
