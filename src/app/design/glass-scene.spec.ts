import { attachGlassScene } from './glass-scene';
import { GLASS_PRESETS } from './materials';

const engine = vi.hoisted(() => ({ created: vi.fn(), destroy: vi.fn(), upload: vi.fn(), render: vi.fn(), capture: vi.fn(), readPixels: vi.fn() }));
vi.mock('@ybouane/liquidglass', () => ({ LiquidGlass: class {
  defaults = { blurAmount: 0 };
  renderer = { canvas: document.createElement('canvas'), contextLost: false, resize: vi.fn(), clear: vi.fn(),
    uploadAndBlur: engine.upload, renderGlassPanel: engine.render };
  constructor() { engine.created(); }
  destroy() { engine.destroy(); }
} }));
vi.mock('html-to-image', () => ({ toCanvas: engine.capture }));

describe('shared library glass renderer', () => {
  let shell: HTMLElement;
  let closes: Array<() => void>;
  beforeEach(() => {
    vi.clearAllMocks(); closes = [];
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    engine.readPixels.mockImplementation((_x, _y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), drawImage: vi.fn(), getImageData: engine.readPixels, putImageData: vi.fn() } as any);
    engine.capture.mockResolvedValue(document.createElement('canvas'));
    shell = document.createElement('div'); shell.className = 'shell';
    shell.innerHTML = '<div class="workspace"><main>App content</main></div><button class="material-surface"></button><button class="material-surface"></button>';
    document.body.append(shell);
    for (const element of [shell, ...shell.querySelectorAll('*')]) {
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ width: 132, height: 54, left: 0, right: 132, top: 0, bottom: 54 } as DOMRect);
    }
  });
  afterEach(() => { closes.forEach(close => close()); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('shares one shader context, uses the tuned blur and lighting, and scrolls from cached paints', async () => {
    const buttons = shell.querySelectorAll('button');
    for (const element of buttons) {
      const layer = document.createElement('div'); element.append(layer);
      closes.push(attachGlassScene(element, layer, 'control', () => 27).close);
    }
    await vi.waitFor(() => expect(engine.capture).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(engine.render).toHaveBeenCalled());
    expect(engine.created).toHaveBeenCalledOnce();
    const config = engine.render.mock.calls.at(-1)![0];
    expect(config).toMatchObject({ ...GLASS_PRESETS.control, cornerRadius: 27, specular: 0, edgeHighlight: 0, tintStrength: 0 });
    expect(engine.upload.mock.calls.at(-1)!.at(-1)).toBe(GLASS_PRESETS.control.blurAmount);
    engine.render.mockClear();
    shell.querySelector('.workspace')!.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(engine.render).toHaveBeenCalled());
    expect(engine.capture).toHaveBeenCalledOnce();
    closes.shift()!(); expect(engine.destroy).not.toHaveBeenCalled();
    closes.shift()!(); expect(engine.destroy).toHaveBeenCalledOnce();
  });
  it('feeds chat glass a cached preblurred source without relying on Canvas2D.filter', async () => {
    const workspace = shell.querySelector('.workspace')!; workspace.classList.add('chat-backdrop');
    const element = shell.querySelector('button')!, layer = document.createElement('div'); element.append(layer);
    closes.push(attachGlassScene(element, layer, 'composer', () => 30).close);
    await vi.waitFor(() => expect(engine.capture).toHaveBeenCalledOnce());
    // Let the asynchronous initial paint replace the empty startup texture before
    // checking that a later scroll reuses the settled blurred scene.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await vi.waitFor(() => expect(engine.readPixels).toHaveBeenCalled());
    const blurred = engine.upload.mock.calls.at(-1)![0];
    engine.readPixels.mockClear(); engine.render.mockClear();
    workspace.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(engine.render).toHaveBeenCalled());
    expect(engine.readPixels).not.toHaveBeenCalled();
    expect(engine.upload.mock.calls.at(-1)![0]).toBe(blurred);
    expect(blurred.width).toBe(132 + 104); expect(blurred.height).toBe(54 + 104);
  });
  it('keeps cached glass during the button transition and does not recapture for intermediate sizes', async () => {
    const element = shell.querySelector('button')!, layer = document.createElement('div'); element.append(layer);
    element.classList.add('inscribe-control');
    const surface = attachGlassScene(element, layer, 'control', () => 27); closes.push(surface.close);
    await vi.waitFor(() => expect(engine.capture).toHaveBeenCalledOnce());
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    engine.upload.mockClear();
    element.dispatchEvent(new Event('transitionrun', { bubbles: true }));
    for (let size = 0; size < 20; size++) surface.update();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(engine.upload).not.toHaveBeenCalled();
    expect(engine.capture).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(engine.upload).toHaveBeenCalledOnce());
    expect(engine.capture).toHaveBeenCalledOnce(); expect(engine.created).toHaveBeenCalledOnce();
  });
  it('does not publish an empty backdrop and swaps completed canvases without clearing the visible one', async () => {
    let complete!: (canvas: HTMLCanvasElement) => void;
    engine.capture.mockReturnValue(new Promise<HTMLCanvasElement>(resolve => { complete = resolve; }));
    const element = shell.querySelector('button')!, layer = document.createElement('div'); element.append(layer);
    const surface = attachGlassScene(element, layer, 'control', () => 27); closes.push(surface.close);
    const initial = layer.querySelector('canvas')!;
    await vi.waitFor(() => expect(engine.capture).toHaveBeenCalledOnce());
    expect(engine.upload).not.toHaveBeenCalled(); expect(initial.style.opacity).toBe('0');
    complete(document.createElement('canvas'));
    await vi.waitFor(() => expect(engine.upload).toHaveBeenCalledOnce());
    const front = layer.querySelector('canvas')!;
    expect(front).not.toBe(initial); expect(front.style.opacity).toBe('1');
    expect(initial.width).toBe(300); // Initial hidden canvas was never resized in the DOM.
    engine.render.mockImplementationOnce(() => {
      expect(layer.querySelector('canvas')).toBe(front);
      expect(front.width).toBe(132);
    });
    surface.update();
    await vi.waitFor(() => expect(layer.querySelector('canvas')).not.toBe(front));
    expect(front.width).toBe(132); expect(layer.querySelectorAll('canvas')).toHaveLength(1);
  });
  it('waits for an overlapping sandbox texture rather than shading its empty placeholder', async () => {
    const frame = document.createElement('iframe');
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ width: 132, height: 54, left: 0, right: 132, top: 0, bottom: 54 } as DOMRect);
    shell.querySelector('main')!.append(frame);
    const element = shell.querySelector('button')!, layer = document.createElement('div'); element.append(layer);
    const surface = attachGlassScene(element, layer, 'control', () => 27); closes.push(surface.close);
    await vi.waitFor(() => expect(engine.capture).toHaveBeenCalledOnce());
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(engine.upload).not.toHaveBeenCalled();
    expect(layer.querySelector('canvas')!.style.opacity).toBe('0');
    frame.remove(); surface.update();
    await vi.waitFor(() => expect(engine.upload).toHaveBeenCalled());
  });
  it('shows the live background immediately on navigation and never republishes an obsolete capture', async () => {
    const element = shell.querySelector('button')!, layer = document.createElement('div'); element.append(layer);
    const surface = attachGlassScene(element, layer, 'control', () => 27); closes.push(surface.close);
    await vi.waitFor(() => expect(element.dataset['glassFresh']).toBe('true'));
    let finishOld!: (canvas: HTMLCanvasElement) => void;
    engine.capture.mockReturnValueOnce(new Promise<HTMLCanvasElement>(resolve => { finishOld = resolve; }));
    shell.dispatchEvent(new Event('inscribe:backdrop-reset'));
    expect(element.dataset['glassFresh']).toBe('false');
    await vi.waitFor(() => expect(engine.capture).toHaveBeenCalledTimes(2));
    shell.querySelector('main')!.textContent = 'New page';
    await Promise.resolve();
    engine.upload.mockClear(); finishOld(document.createElement('canvas'));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(element.dataset['glassFresh']).toBe('false'); expect(engine.upload).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(element.dataset['glassFresh']).toBe('true'));
    expect(engine.capture).toHaveBeenCalledTimes(3);
  });
});
