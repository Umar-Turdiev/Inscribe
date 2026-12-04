import 'fake-indexeddb/auto';
import { CodeAppArtifact, CodeAppManifest, validateManifest } from '../../models/code-app';
import { REFERENCE_MANIFEST } from '../../testing/reference-code-app';
import { CodeAppBridge } from './code-app-bridge';
import { codeAppDocument } from './code-app-frame';
import { CodeAppStore } from './code-app-store';
import { MicroAppRegistryService } from './micro-app-registry';

function artifact(appId: string, versionId: string, manifest: CodeAppManifest = REFERENCE_MANIFEST): CodeAppArtifact {
  return { appId, versionId, createdAt: Date.now(), manifest, source: 'function App() { return null; }',
    css: '', javascript: 'Inscribe.mount(App);', digest: 'test', diagnostics: [] };
}

describe('code app storage and bridge', () => {
  it('omits the unsupported navigate-to directive while retaining the sandbox policy',()=>{
    const document=codeAppDocument(artifact('csp-test','v1'),'');
    expect(document).not.toContain('navigate-to');
    expect(document).toContain("connect-src 'none'");expect(document).toContain("form-action 'none'");expect(document).toContain("base-uri 'none'");
  });
  it('does not allow a generated edit to grant itself reminder capabilities', async () => {
    const store = new CodeAppStore();
    const registry = new MicroAppRegistryService({} as any, store);
    const id = 'permission-' + crypto.randomUUID();
    await registry.createCodeApp(artifact(id, 'v1'));
    await expect(registry.installCodeVersion(id, artifact(id, 'v2', { ...REFERENCE_MANIFEST, capabilities: ['reminders'] }))).rejects.toThrow('permission grant');
    expect(registry.getApp(id)?.activeVersionId).toBe('v1');
  });
  const store = new CodeAppStore();
  const bridge = new CodeAppBridge(store);
  const appId = `app-${crypto.randomUUID()}`;

  it('creates, edits, lists and deletes records without parsing punctuation', async () => {
    const created = await store.putRecord(appId, REFERENCE_MANIFEST, 'entries', {
      label: 'Book, pen | 📚', amount: 12.5,
    });
    expect((await store.listRecords(appId, 'entries'))[0].value['label']).toBe('Book, pen | 📚');
    await store.putRecord(appId, REFERENCE_MANIFEST, 'entries', { label: 'Updated | ☕', amount: 20.25 }, created.id);
    expect((await store.listRecords(appId, 'entries'))).toHaveLength(1);
    expect((await store.listRecords(appId, 'entries'))[0].value['amount']).toBe(20.25);
    await store.removeRecord(appId, REFERENCE_MANIFEST, 'entries', created.id);
    expect(await store.listRecords(appId, 'entries')).toEqual([]);
  });

  it('copies saved records into an isolated live-update preview', async () => {
    const sourceId = `app-${crypto.randomUUID()}`;
    const previewId = `preview-${crypto.randomUUID()}`;
    const record = await store.putRecord(sourceId, REFERENCE_MANIFEST, 'entries', { label: 'Original', amount: 4 });
    await store.copyAppRecords(sourceId, previewId, REFERENCE_MANIFEST);
    expect((await store.listRecords(previewId, 'entries'))[0].id).toBe(record.id);
    await store.putRecord(previewId, REFERENCE_MANIFEST, 'entries', { label: 'Preview only', amount: 5 }, record.id);
    expect((await store.listRecords(sourceId, 'entries'))[0].value['label']).toBe('Original');
    await store.deleteApp(previewId);
    expect(await store.listRecords(previewId, 'entries')).toEqual([]);
  });

  it('accepts safe camelCase field names used by generated code', () => {
    const manifest: CodeAppManifest = { ...REFERENCE_MANIFEST,
      collections: [{ name: 'highscores', fields: { playerName: 'string', bestScore: 'number' } }] };
    expect(validateManifest(manifest)).toBe(manifest);
  });

  it('binds app identity on the host and denies unknown collections and operations', async () => {
    await store.putRecord(appId, REFERENCE_MANIFEST, 'entries', { label: 'private', amount: 1 });
    const forged = { kind: 'request', id: 'one', op: 'records.list', payload: { collection: 'entries', appId } };
    expect(await bridge.dispatch('other-app', REFERENCE_MANIFEST, forged)).toEqual([]);
    expect(await bridge.dispatch(appId, REFERENCE_MANIFEST, forged)).toHaveLength(1);
    await expect(bridge.dispatch(appId, REFERENCE_MANIFEST, {
      kind: 'request', id: 'two', op: 'records.list', payload: { collection: 'secrets' },
    })).rejects.toThrow('not granted');
    await expect(bridge.dispatch(appId, REFERENCE_MANIFEST, {
      kind: 'request', id: 'three', op: 'network.fetch', payload: { collection: 'entries' },
    })).rejects.toThrow('Unsupported');
    await expect(bridge.dispatch(appId, REFERENCE_MANIFEST, {
      kind: 'request', id: 'four', op: 'records.put', payload: { collection: 'entries', value: { amount: NaN } },
    })).rejects.toThrow('Invalid record field');
  });

  it('opens only the owning app through a host-bound callback, with no collection grant or arbitrary route', async () => {
    const open = vi.fn();
    await bridge.dispatch(appId, REFERENCE_MANIFEST, {
      kind: 'request', id: 'open', op: 'app.open', payload: { appId: 'another-app', url: 'https://example.com' },
    }, open);
    expect(open).toHaveBeenCalledExactlyOnceWith();
    await expect(bridge.dispatch(appId, REFERENCE_MANIFEST, {
      kind: 'request', id: 'open', op: 'app.open', payload: {},
    })).rejects.toThrow('unavailable');
  });

  it('reports record changes only after a valid persisted write and keeps other apps isolated', async () => {
    const events: Array<{appId: string; collection: string}> = [];
    const subscription = store.changes.subscribe(event => events.push(event));
    try {
      await expect(store.putRecord(appId, REFERENCE_MANIFEST, 'entries', { amount: 'bad' })).rejects.toThrow();
      expect(events).toHaveLength(0);
      const created = await store.putRecord(appId, REFERENCE_MANIFEST, 'entries', { label: 'Widget', amount: 3 });
      expect(events).toEqual([{ appId, collection: 'entries' }]);
      expect((await store.listRecords(appId, 'entries')).some(item => item.id === created.id)).toBe(true);
      expect(await store.listRecords('isolated-widget-app', 'entries')).toEqual([]);
      await store.removeRecord(appId, REFERENCE_MANIFEST, 'entries', created.id);
      expect(events).toHaveLength(2);
    } finally { subscription.unsubscribe(); }
  });

  it('binds a transferred port to its frame session and ignores a forged app ID', async () => {
    class Port {
      peer!: Port;
      onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
      postMessage(data: unknown): void {
        queueMicrotask(() => this.peer.onmessage?.({ data } as MessageEvent<unknown>));
      }
      start(): void {}
      close(): void {}
    }
    class Channel {
      port1 = new Port();
      port2 = new Port();
      constructor() { this.port1.peer = this.port2; this.port2.peer = this.port1; }
    }
    vi.stubGlobal('MessageChannel', Channel);
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined);
    const uiSummary = vi.fn();
    const resized = vi.fn();
    const scrollPage = vi.fn();
    const close = bridge.attach(frame, appId, REFERENCE_MANIFEST, {
      ready: vi.fn(), error: vi.fn(), changed: vi.fn(), uiSummary, resized, scrollPage,
    });
    try {
      frame.dispatchEvent(new Event('load'));
      const port = (post.mock.calls[0] as unknown as [unknown, unknown, Port[]])[2][0];
      const reply = new Promise<Record<string, unknown>>((resolve) => {
        port.onmessage = (event) => resolve(event.data as Record<string, unknown>);
      });
      port.postMessage({ kind: 'request', id: 'forged', op: 'records.list',
        payload: { collection: 'entries', appId: 'other-app' } });
      const result = await reply;
      expect(result['ok']).toBe(true);
      expect((result['value'] as unknown[]).length).toBe(1);
      port.postMessage({ kind: 'ui-summary', summary: { controls: 'invalid' } });
      port.postMessage({ kind: 'ui-summary', summary: {
        viewportWidth: 375, documentWidth: 375, controls: [], unlabeledInputs: 0, headings: [],
      } });
      await vi.waitFor(() => expect(uiSummary).toHaveBeenCalledOnce());
      port.postMessage({ kind: 'frame-size', height: 640 });
      port.postMessage({ kind: 'frame-size', height: 99999 });
      await vi.waitFor(() => expect(resized).toHaveBeenCalledOnce());
      expect(resized).toHaveBeenCalledWith(640);
      port.postMessage({ kind: 'page-scroll', delta: 120 });
      port.postMessage({ kind: 'page-scroll', delta: -40 });
      port.postMessage({ kind: 'page-scroll', delta: Infinity });
      port.postMessage({ kind: 'page-scroll', delta: 99999 });
      await vi.waitFor(() => expect(scrollPage).toHaveBeenCalledTimes(2));
      expect(scrollPage.mock.calls).toEqual([[120], [-40]]);
      const notifications: unknown[] = [];
      port.onmessage = (event) => notifications.push(event.data);
      await store.putRecord('other-app', REFERENCE_MANIFEST, 'entries', { amount: 9 });
      expect(notifications).toEqual([]);
      await store.putRecord(appId, REFERENCE_MANIFEST, 'entries', { amount: 10 });
      await vi.waitFor(() => expect(notifications).toContainEqual({ kind: 'records-changed', collection: 'entries' }));
      close();
      notifications.length = 0;
      await store.putRecord(appId, REFERENCE_MANIFEST, 'entries', { amount: 11 });
      expect(notifications).toEqual([]);
    } finally {
      close(); frame.remove(); vi.unstubAllGlobals();
    }
  });

  it('keeps the active version and records after an invalid update, then permits recovery', async () => {
    const id = `app-${crypto.randomUUID()}`;
    const runtimeStorage = { saveLayout: vi.fn(), clearState: vi.fn(), loadLayout: vi.fn(), clearRuntime: vi.fn() };
    const registry = new MicroAppRegistryService(runtimeStorage as any, store);
    await registry.createCodeApp(artifact(id, 'v1'));
    await store.putRecord(id, REFERENCE_MANIFEST, 'entries', { label: 'saved', amount: 8 });
    const expanded: CodeAppManifest = { ...REFERENCE_MANIFEST,
      collections: [...REFERENCE_MANIFEST.collections, { name: 'other', fields: {} }] };
    await expect(registry.installCodeVersion(id, artifact(id, 'bad', expanded))).rejects.toThrow('permission grant');
    expect(registry.getApp(id)?.activeVersionId).toBe('v1');
    await registry.installCodeVersion(id, artifact(id, 'v2'));
    expect(registry.getApp(id)?.activeVersionId).toBe('v2');
    const changedFields: CodeAppManifest = { ...REFERENCE_MANIFEST,
      collections: [{ name: 'entries', fields: { ...REFERENCE_MANIFEST.collections[0].fields, note: 'string' } }] };
    await expect(registry.installCodeVersion(id, artifact(id, 'bad-schema', changedFields))).rejects.toThrow('migration');
    expect(registry.getApp(id)?.activeVersionId).toBe('v2');
    await registry.restorePreviousCodeVersion(id);
    expect(registry.getApp(id)?.activeVersionId).toBe('v1');
    expect((await store.listRecords(id, 'entries'))[0].value['label']).toBe('saved');
  });

  it('keeps generated source out of the trusted wrapper HTML parser', () => {
    const candidate = artifact('app-test', 'v1');
    candidate.javascript = 'const text = "</script><script>alert(1)</script>";';
    const html = codeAppDocument(candidate, 'window.InscribeReactRuntime = {};');
    expect(html).toContain('script-src');
    expect(html).toContain("connect-src 'none'");
    expect(html).not.toContain(candidate.javascript);
    expect(html).toContain('data:text/javascript;base64,');
    expect(html).toContain('inscribe:viewport');
    expect(validateManifest(candidate.manifest)).toBe(candidate.manifest);
    const widgetHtml = codeAppDocument(candidate, '', 'widget');
    expect(widgetHtml).toContain('data-view="widget"');
    expect(widgetHtml).toContain('overflow:hidden!important');
    expect(widgetHtml).toContain("connect-src 'none'");
    expect(widgetHtml).not.toContain('allow-same-origin');
  });
});
