import { backdropFrameImage, registerBackdropFrame } from './backdrop-frames';

describe('backdrop texture freshness', () => {
  beforeEach(() => {
    vi.stubGlobal('Image', class {
      onload?: () => void; onerror?: () => void;
      private value = '';
      set src(value: string) { this.value = value; queueMicrotask(() => this.onload?.()); }
      get src() { return this.value; }
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('discards a capture that finishes after a newer menu change and shares the fresh result', async () => {
    const frame = document.createElement('iframe');
    let finish!: (data: string) => void;
    const request = vi.fn().mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; })).mockResolvedValue('bmV3');
    const source = registerBackdropFrame(frame, request);
    const first = backdropFrameImage(frame), second = backdropFrameImage(frame);
    source.changed(); finish('b2xk');
    const [a, b] = await Promise.all([first, second]);
    expect(request).toHaveBeenCalledTimes(2); expect(a).toBe(b);
    expect(a?.src).toBe('data:image/png;base64,bmV3');
    source.close();
    expect(await backdropFrameImage(frame)).toBeNull();
  });
  it('does not resurrect a paint from a frame that was removed during navigation', async () => {
    const frame = document.createElement('iframe');
    let finish!: (data: string) => void;
    const source = registerBackdropFrame(frame, () => new Promise<string>(resolve => { finish = resolve; }));
    const paint = backdropFrameImage(frame);
    source.close(); finish('b2xk');
    expect(await paint).toBeNull();
  });
});
