import { codeAppDocument } from './code-app-frame';
import { REFERENCE_MANIFEST } from '../../testing/reference-code-app';

describe('widget runtime SDK', () => {
  let sdk: any;
  let port: { onmessage: ((event: {data: unknown}) => void) | null; postMessage: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> };
  let render: ReturnType<typeof vi.fn>;
  let capture: ReturnType<typeof vi.fn>;
  let listeners: Array<{ target: EventTarget; type: string; callback: EventListenerOrEventListenerObject; capture: boolean }>;
  beforeEach(() => {
    vi.useFakeTimers();
    listeners = [];
    for (const target of [window, document]) {
      const add = target.addEventListener.bind(target);
      vi.spyOn(target, 'addEventListener').mockImplementation((type: string, callback: any, options?: any) => {
        listeners.push({ target, type, callback, capture: options === true || !!options?.capture }); add(type, callback, options);
      });
    }
    document.documentElement.dataset['view'] = 'widget';
    document.documentElement.dataset['css'] = btoa('.home-widget{color:white}');
    document.body.innerHTML = '<style id="app-style"></style><div id="root"></div>';
    render = vi.fn();
    capture = vi.fn().mockResolvedValue('data:image/png;base64,cGFpbnQ=');
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { callback(); return 1; });
    vi.stubGlobal('ResizeObserver', undefined);
    (window as any).InscribeReactRuntime = { React: { createElement: (component: unknown) => component },
      createRoot: () => ({ render }), capture };
    const html = codeAppDocument({ appId: 'test', versionId: 'v1', createdAt: 1, manifest: REFERENCE_MANIFEST,
      source: '', css: '', javascript: '', digest: '', diagnostics: [], hasWidget: true }, '', 'widget');
    const bootstrap = html.match(/<script>([\s\S]*?)<\/script>/)![1];
    new Function(bootstrap)();
    sdk = (window as any).sdk;
    port = { onmessage: null, postMessage: vi.fn(), start: vi.fn() };
    window.dispatchEvent(new MessageEvent('message', { source: window.parent,
      data: { kind: 'inscribe:init' }, ports: [port as unknown as MessagePort] }));
  });
  afterEach(() => {
    for (const { target, type, callback, capture } of listeners) target.removeEventListener(type, callback, capture);
    vi.restoreAllMocks(); vi.clearAllTimers(); vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (window as any).InscribeReactRuntime;
    delete (window as any).sdk;
    delete (window as any).Inscribe;
    delete document.documentElement.dataset['view'];
    document.body.innerHTML = '';
  });
  it('mounts Widget instead of running the full app and refreshes on record notifications', () => {
    const app = vi.fn(); const widget = vi.fn();
    (window as any).Inscribe.mount(app, widget);
    expect(render).toHaveBeenCalledWith(widget);
    expect(app).not.toHaveBeenCalled();
    expect(sdk.view).toBe('widget');
    const reload = vi.fn(); const unsubscribe = sdk.onRecordsChanged(reload);
    port.onmessage!({ data: { kind: 'records-changed', collection: 'entries' } });
    expect(reload).toHaveBeenCalledOnce(); unsubscribe();
    port.onmessage!({ data: { kind: 'records-changed', collection: 'entries' } });
    expect(reload).toHaveBeenCalledOnce();
  });
  it('does not install the full-app scroll interceptor in a home widget', () => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 80 });
    document.getElementById('root')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(port.postMessage.mock.calls.some(([message]) => message.kind === 'page-scroll')).toBe(false);
  });
  it('captures a bounded local glass texture only when the connected host requests it', async () => {
    expect(capture).not.toHaveBeenCalled();
    port.onmessage!({ data: { kind: 'backdrop-capture', id: 7 } });
    await Promise.resolve();
    expect(capture).toHaveBeenCalledOnce();
    expect(capture.mock.calls[0][1]).toMatchObject({ skipFonts: true, fontEmbedCSS: '' });
    expect(port.postMessage).toHaveBeenCalledWith({ kind: 'backdrop-image', id: 7, data: 'cGFpbnQ=' });
  });
  it('invalidates a visible texture on interaction without waiting for a debounce or recapturing', async () => {
    port.onmessage!({ data: { kind: 'backdrop-capture', id: 7 } });
    await Promise.resolve(); port.postMessage.mockClear();
    const target = document.getElementById('root')!;
    target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    target.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
    expect(port.postMessage).toHaveBeenCalledTimes(1);
    expect(port.postMessage).toHaveBeenCalledWith({ kind: 'backdrop-dirty' });
    expect(capture).toHaveBeenCalledOnce();
  });
  it('sends storage writes and explicit open requests over the existing message port', async () => {
    const write = sdk.put('entries', { label: 'Water', amount: 1 }, 'today');
    await Promise.resolve();
    expect(port.postMessage).toHaveBeenLastCalledWith({ kind: 'request', id: '1', op: 'records.put',
      payload: { collection: 'entries', value: { label: 'Water', amount: 1 }, id: 'today' } });
    port.onmessage!({ data: { kind: 'response', id: '1', ok: true, value: { id: 'today' } } });
    await expect(write).resolves.toEqual({ id: 'today' });
    const open = sdk.openApp(); await Promise.resolve();
    expect(port.postMessage).toHaveBeenLastCalledWith({ kind: 'request', id: '2', op: 'app.open', payload: {} });
    port.onmessage!({ data: { kind: 'response', id: '2', ok: true, value: null } });
    await open;
  });
  it('delivers valid form submissions locally without enabling native form navigation', async () => {
    const form = document.createElement('form');
    form.innerHTML = '<input type="number" min="0.01" step="any" required><button type="submit">Add</button>';
    document.getElementById('root')!.append(form);
    const submit = vi.fn((event: Event) => event.preventDefault());
    form.addEventListener('submit', submit);
    const field = form.querySelector('input')!;
    const button = form.querySelector('button')!;
    field.value = '-1'; button.click(); await Promise.resolve();
    expect(submit).not.toHaveBeenCalled();
    field.value = '5.50'; button.click(); await Promise.resolve();
    expect(submit).toHaveBeenCalledOnce();
    button.disabled = true; button.click(); await Promise.resolve();
    expect(submit).toHaveBeenCalledOnce();
    button.disabled = false;
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await Promise.resolve(); expect(submit).toHaveBeenCalledTimes(2);
  });
});
