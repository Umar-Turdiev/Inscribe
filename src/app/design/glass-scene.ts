import type { LiquidGlass } from '@ybouane/liquidglass';
import { backdropFrameImage } from './backdrop-frames';
import { GLASS_PRESETS, GlassPreset } from './materials';
import { blurBackdrop } from './glass-blur';

interface Panel { element: HTMLElement; canvas: HTMLCanvasElement; spare?: HTMLCanvasElement; preset: GlassPreset; radius: () => number }
const scenes = new WeakMap<HTMLElement, GlassScene>();
const PAD = 20; // The pinned library's shader padding.

/** One real LiquidGlass shader context per shell; DOM rasterization never runs on scroll. */
class GlassScene {
  readonly panels = new Set<Panel>();
  private instance: LiquidGlass | null = null;
  private root: HTMLElement;
  private scene: HTMLCanvasElement;
  private pagePaint: HTMLCanvasElement | null = null;
  private page: HTMLElement | null = null;
  private observer: MutationObserver;
  private resize: ResizeObserver;
  private timer = 0;
  private raf = 0;
  private closed = false;
  private capturing = false;
  private again = false;
  private frameImages = new Map<HTMLIFrameElement, HTMLImageElement>();
  private lastWidth = 0;
  private lastHeight = 0;
  private paintRevision = 0;
  private blurred = new Map<Panel, { key: string; canvas: HTMLCanvasElement }>();
  private transitionTimer = 0;
  private transitioning = false;
  private captureDeferred = false;
  private chatOpen = false;
  private hostRevision = 0;
  private readyRevision = -1;
  private frameTimer = 0;
  private overlays = new Map<HTMLElement, HTMLCanvasElement>();

  constructor(private shell: HTMLElement) {
    this.root = document.createElement('div');
    this.root.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;pointer-events:none';
    this.root.setAttribute('aria-hidden', 'true');
    document.body.append(this.root);
    this.scene = document.createElement('canvas');
    const workspace = shell.querySelector('.workspace');
    this.chatOpen = !!workspace?.classList.contains('chat-backdrop');
    this.observer = new MutationObserver(records => {
      const chatOpen = !!workspace?.classList.contains('chat-backdrop');
      if (chatOpen !== this.chatOpen) { this.chatOpen = chatOpen; this.showLive(); this.holdTransition(); }
      // Opening chat changes the workspace's class, not its captured content.
      if (records.some(record => record.target !== workspace &&
          (!(record.target instanceof Element) || !record.target.closest('.material-surface')))) this.invalidate();
    });
    if (workspace) this.observer.observe(workspace, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'] });
    this.resize = new ResizeObserver(() => this.invalidate()); this.resize.observe(shell);
    shell.addEventListener('scroll', this.onScroll, true);
    shell.addEventListener('inscribe:backdrop-change', this.onPaint);
    shell.addEventListener('inscribe:backdrop-reset', this.onReset);
    shell.addEventListener('transitionrun', this.onTransition);
    window.addEventListener('resize', this.onResize);
    // Construct the library without its full-page capture/render loop. Its public
    // renderer consumes our cached local scene; destroy() still owns all resources.
    void import('@ybouane/liquidglass').then(({ LiquidGlass }) => {
      if (this.closed) return;
      try {
        this.instance = new LiquidGlass({ root: this.root, glassElements: [] });
        this.instance.renderer.canvas.addEventListener('webglcontextrestored', this.onResize);
        this.invalidate();
      } catch {
        for (const panel of this.panels) panel.element.dataset['glassDistortion'] = 'unavailable';
      }
    });
  }

  private showLive(frame?: HTMLIFrameElement) {
    for (const panel of this.panels) {
      if (frame) {
        const f = frame.getBoundingClientRect(), p = panel.element.getBoundingClientRect();
        if (f.right <= p.left - PAD || f.left >= p.right + PAD || f.bottom <= p.top - PAD || f.top >= p.bottom + PAD) continue;
      }
      panel.element.dataset['glassFresh'] = 'false';
    }
  }
  private onReset = () => this.invalidate();
  private onPaint = (event: Event) => {
    if (event.target instanceof HTMLIFrameElement) {
      this.frameImages.delete(event.target); this.showLive(event.target);
    }
    clearTimeout(this.frameTimer);
    this.frameTimer = window.setTimeout(() => void this.refreshFrames(), 60);
  };
  private onResize = () => this.invalidate();
  private onScroll = () => { this.showLive(); this.scheduleRender(); void this.refreshFrames(); };
  private onTransition = (event: Event) => {
    if (event.target instanceof Element && event.target.matches('.inscribe-control')) this.holdTransition();
  };
  private holdTransition() {
    this.transitioning = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = 0; this.captureDeferred = true; }
    cancelAnimationFrame(this.raf); this.raf = 0;
    clearTimeout(this.transitionTimer);
    this.transitionTimer = window.setTimeout(() => {
      this.transitioning = false;
      if (this.captureDeferred) { this.captureDeferred = false; this.invalidate(); }
      this.scheduleRender(); void this.refreshFrames();
    }, 340);
  }

  add(panel: Panel) { this.panels.add(panel); if (!this.pagePaint) this.invalidate(); else this.scheduleRender(); }
  scheduleLayout() { this.scheduleRender(); }
  remove(panel: Panel) {
    this.panels.delete(panel); this.blurred.delete(panel); panel.canvas.remove();
    delete panel.element.dataset['glassFresh'];
    if (!this.panels.size) this.destroy();
  }
  invalidate() {
    if (this.closed) return;
    this.hostRevision++; this.showLive();
    this.queueCapture();
  }
  private queueCapture() {
    if (this.closed) return;
    if (this.transitioning) { this.captureDeferred = true; return; }
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { this.timer = 0; void this.capture(); }, 120);
    this.scheduleRender();
  }
  private scheduleRender() {
    if (this.closed || this.transitioning || this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
  }
  private async capture() {
    if (this.closed) return;
    if (this.transitioning) { this.captureDeferred = true; return; }
    if (this.capturing) { this.again = true; return; }
    this.capturing = true;
    const revision = this.hostRevision;
    try {
      const workspace = this.shell.querySelector<HTMLElement>('.workspace');
      const page = workspace && Array.from(workspace.children).find(child => child.tagName !== 'ROUTER-OUTLET') as HTMLElement | undefined;
      if (!page) return;
      const rect = page.getBoundingClientRect();
      const height = Math.max(rect.height, page.scrollHeight);
      const { toCanvas } = await import('html-to-image');
      const paintPromise = toCanvas(page, {
        width: rect.width, height, pixelRatio: Math.min(1, 1400 / Math.max(1, height)),
        skipFonts: true, fontEmbedCSS: '',
        filter: node => !(node instanceof Element) || !node.matches('iframe,.material-surface,script,[data-glass-overlay]'),
      });
      const [paint, overlays] = await Promise.all([paintPromise, Promise.all([...page.querySelectorAll<HTMLElement>('[data-glass-overlay]')].map(async element => {
        const box = element.getBoundingClientRect();
        const canvas = await toCanvas(element, { width: box.width, height: box.height, pixelRatio: 1, skipFonts: true, fontEmbedCSS: '',
          style: { position: 'relative', left: '0', top: '0', bottom: 'auto', transform: 'none' } });
        return [element, canvas] as const;
      }))]);
      if (revision !== this.hostRevision || !page.isConnected) { this.again = true; return; }
      if (!this.closed) { this.page = page; this.pagePaint = paint; this.overlays = new Map(overlays); this.paintRevision++; this.readyRevision = revision; }
      await this.refreshFrames();
    } catch { /* Keep the live backdrop active if a replacement capture fails. */ }
    finally {
      this.capturing = false; this.scheduleRender();
      if (this.again) { this.again = false; this.queueCapture(); }
    }
  }
  private async refreshFrames() {
    if (this.closed || this.transitioning) return;
    const viewport = this.shell.getBoundingClientRect();
    const frames = [...this.shell.querySelectorAll<HTMLIFrameElement>('.workspace iframe')];
    for (const frame of this.frameImages.keys()) if (!frames.includes(frame)) this.frameImages.delete(frame);
    await Promise.all(frames.filter(frame => {
      const rect = frame.getBoundingClientRect();
      return [...this.panels].some(panel => {
        const p = panel.element.getBoundingClientRect();
        if (p.bottom <= viewport.top || p.top >= viewport.bottom || p.right <= viewport.left || p.left >= viewport.right) return false;
        return rect.right > p.left - PAD && rect.left < p.right + PAD && rect.bottom > p.top - PAD && rect.top < p.bottom + PAD;
      });
    }).map(async frame => {
      const image = await backdropFrameImage(frame);
      if (image && !this.closed && frame.isConnected) {
        if (this.frameImages.get(frame) !== image) {
          this.paintRevision++; this.frameImages.set(frame, image); this.scheduleRender();
        }
      }
    }));
  }
  private render() {
    const renderer = this.instance?.renderer;
    if (!renderer || renderer.contextLost || this.closed || this.transitioning) return;
    // Never publish a missing or obsolete backdrop. The live transparent layer
    // shows current content until the replacement texture is ready.
    if (!this.page || !this.pagePaint || !this.page.isConnected || this.readyRevision !== this.hostRevision) return;
    const rect = this.shell.getBoundingClientRect(), width = Math.ceil(rect.width), height = Math.ceil(rect.height);
    if (!width || !height) return;
    this.scene.width = width; this.scene.height = height;
    const ctx = this.scene.getContext('2d'); if (!ctx) return;
    ctx.fillStyle = getComputedStyle(this.shell).backgroundColor; ctx.fillRect(0, 0, width, height);
    const workspace = this.shell.querySelector('.workspace');
    if (this.page && this.pagePaint && this.page.isConnected) {
      const page = this.page.getBoundingClientRect();
      ctx.drawImage(this.pagePaint, page.left - rect.left, page.top - rect.top, page.width, Math.max(page.height, this.page.scrollHeight));
    }
    for (const [frame, image] of this.frameImages) {
      if (!frame.isConnected) continue;
      const r = frame.getBoundingClientRect();
      ctx.drawImage(image, r.left - rect.left, r.top - rect.top, r.width, r.height);
    }
    for (const [element, image] of this.overlays) {
      if (!element.isConnected) continue;
      const r = element.getBoundingClientRect();
      ctx.drawImage(image, r.left - rect.left, r.top - rect.top, r.width, r.height);
    }
    // Flush the renderer's size-keyed GPU cache only on a real shell size change.
    if (width !== this.lastWidth || height !== this.lastHeight) {
      renderer.resize(width, height); this.lastWidth = width; this.lastHeight = height;
    }
    for (const panel of this.panels) {
      const r = panel.element.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(panel.element).visibility === 'hidden') continue;
      if (r.bottom <= rect.top || r.top >= rect.bottom || r.right <= rect.left || r.left >= rect.right) continue;
      const missingFrame = [...this.shell.querySelectorAll<HTMLIFrameElement>('.workspace iframe')].some(frame => {
        const f = frame.getBoundingClientRect();
        return f.right > r.left - PAD && f.left < r.right + PAD && f.bottom > r.top - PAD && f.top < r.bottom + PAD && !this.frameImages.has(frame);
      });
      if (missingFrame) { void this.refreshFrames(); continue; }
      const w = Math.ceil(r.width), h = Math.ceil(r.height);
      const config = { ...this.instance!.defaults, ...GLASS_PRESETS[panel.preset], cornerRadius: panel.radius() };
      let source = this.scene, sourceX = r.left - rect.left - PAD, sourceY = r.top - rect.top - PAD;
      if (workspace?.classList.contains('chat-backdrop') && !workspace.contains(panel.element)) {
        const halo = 32;
        const key = [this.paintRevision, width, height, this.page?.getBoundingClientRect().top, sourceX, sourceY, w, h].join(':');
        let blurred = this.blurred.get(panel);
        if (!blurred || blurred.key !== key) {
          // Blur only the sampled button region plus a halo for the 16px falloff.
          const crop = document.createElement('canvas'); crop.width = w + 2 * (PAD + halo); crop.height = h + 2 * (PAD + halo);
          const context = crop.getContext('2d')!;
          context.drawImage(this.scene, halo - sourceX, halo - sourceY);
          blurred = { key, canvas: blurBackdrop(crop) }; this.blurred.set(panel, blurred);
        }
        source = blurred.canvas; sourceX = halo; sourceY = halo;
      }
      renderer.uploadAndBlur(source, sourceX, sourceY, w + 2 * PAD, h + 2 * PAD, config.blurAmount);
      renderer.clear(); renderer.renderGlassPanel(config, w, h, 1);
      // Resizing a presented canvas clears its backing store. Prepare the next
      // frame off-DOM, then swap it in atomically; never clear the live image.
      const next = panel.spare ?? document.createElement('canvas');
      next.className = 'material-refraction';
      next.width = w; next.height = h;
      const context = next.getContext('2d'); if (!context) continue;
      context.drawImage(renderer.canvas, PAD, PAD, w, h, 0, 0, w, h);
      next.style.opacity = '1';
      const previous = panel.canvas;
      previous.replaceWith(next); panel.canvas = next; panel.spare = previous;
      panel.element.dataset['glassDistortion'] = 'webgl';
      panel.element.dataset['glassFresh'] = 'true';
    }
  }
  private destroy() {
    this.closed = true; clearTimeout(this.timer); clearTimeout(this.transitionTimer); clearTimeout(this.frameTimer); cancelAnimationFrame(this.raf);
    this.observer.disconnect(); this.resize.disconnect();
    this.shell.removeEventListener('scroll', this.onScroll, true);
    this.shell.removeEventListener('inscribe:backdrop-change', this.onPaint);
    this.shell.removeEventListener('inscribe:backdrop-reset', this.onReset);
    this.shell.removeEventListener('transitionrun', this.onTransition);
    window.removeEventListener('resize', this.onResize);
    this.instance?.renderer.canvas.removeEventListener('webglcontextrestored', this.onResize);
    this.instance?.destroy(); this.root.remove(); this.frameImages.clear(); this.blurred.clear(); this.overlays.clear();
    scenes.delete(this.shell);
  }
}

export function attachGlassScene(element: HTMLElement, layer: HTMLElement, preset: GlassPreset, radius: () => number) {
  const shell = element.closest<HTMLElement>('.shell');
  if (!shell || typeof ResizeObserver !== 'function') return { update() {}, close() {} };
  let scene = scenes.get(shell);
  if (!scene) { scene = new GlassScene(shell); scenes.set(shell, scene); }
  const canvas = document.createElement('canvas'); canvas.className = 'material-refraction'; canvas.style.opacity = '0'; layer.append(canvas);
  element.dataset['glassFresh'] = 'false';
  const panel = { element, canvas, preset, radius }; scene.add(panel);
  return { update: () => scene!.scheduleLayout(), close: () => scene!.remove(panel) };
}
