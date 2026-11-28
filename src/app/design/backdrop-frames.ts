/** Local-only paint transport for opaque sandbox frames. Never sent to a model or stored. */
interface FramePaint {
  request: () => Promise<string | null>;
  image: HTMLImageElement | null;
  dirty: boolean;
  pending?: Promise<HTMLImageElement | null>;
}
const frames = new WeakMap<HTMLIFrameElement, FramePaint>();

export function registerBackdropFrame(frame: HTMLIFrameElement, request: FramePaint['request']) {
  const state: FramePaint = { request, image: null, dirty: true };
  frames.set(frame, state);
  return {
    changed() {
      state.dirty = true;
      frame.dispatchEvent(new Event('inscribe:backdrop-change', { bubbles: true }));
    },
    close() { frames.delete(frame); },
  };
}

export async function backdropFrameImage(frame: HTMLIFrameElement): Promise<HTMLImageElement | null> {
  const state = frames.get(frame);
  if (!state) return null;
  if (state.pending) return state.pending;
  if (!state.dirty) return state.image;
  state.dirty = false;
  state.pending = (async () => {
    const data = await state.request();
    if (!data || frames.get(frame) !== state) return state.image;
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve(); image.onerror = reject; image.src = 'data:image/png;base64,' + data;
    });
    if (frames.get(frame) === state) state.image = image;
    return state.image;
  })().catch(() => state.image).finally(() => { state.pending = undefined; });
  return state.pending;
}
