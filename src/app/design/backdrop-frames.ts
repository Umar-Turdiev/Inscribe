/** Local-only paint transport for opaque sandbox frames. Never sent to a model or stored. */
interface FramePaint {
  request: () => Promise<string | null>;
  image: HTMLImageElement | null;
  dirty: boolean;
  revision: number;
  pending?: Promise<HTMLImageElement | null>;
}
const frames = new WeakMap<HTMLIFrameElement, FramePaint>();

export function registerBackdropFrame(frame: HTMLIFrameElement, request: FramePaint['request']) {
  const state: FramePaint = { request, image: null, dirty: true, revision: 0 };
  frames.set(frame, state);
  return {
    changed() {
      state.dirty = true;
      state.revision++; state.image = null;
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
  state.pending = (async () => {
    while (frames.get(frame) === state) {
      state.dirty = false;
      const revision = state.revision;
      const data = await state.request();
      if (frames.get(frame) !== state) return null;
      if (revision !== state.revision) continue;
      if (!data) return null;
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve(); image.onerror = reject; image.src = 'data:image/png;base64,' + data;
      });
      if (frames.get(frame) !== state) return null;
      if (revision !== state.revision) continue;
      state.image = image;
      return image;
    }
    return null;
  })().catch(() => null).finally(() => { state.pending = undefined; });
  return state.pending;
}
