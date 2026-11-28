import type { LiquidGlass } from '@ybouane/liquidglass';
import { backdropFrameImage } from './backdrop-frames';
import { GLASS_PRESETS, GlassPreset } from './materials';
import { blurBackdrop } from './glass-blur';

interface Panel { element: HTMLElement; canvas: HTMLCanvasElement; preset: GlassPreset; radius: () => number }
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
  private blurred: HTMLCanvasElement | null = null;
  private blurKey = '';

  constructor(private shell: HTMLElement) {
    this.root = document.createElement('div');
    this.root.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;pointer-events:none';
    this.root.setAttribute('aria-hidden', 'true');
    document.body.append(this.root);
    this.scene = document.createElement('canvas');
    this.observer = new MutationObserver(records => {
      if (records.some(record => !(record.target instanceof Element) || !record.target.closest('.material-surface'))) this.invalidate();
    });
    const workspace = shell.querySelector('.workspace');
    if (workspace) this.observer.observe(workspace, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'] });
    this.resize = new ResizeObserver(() => this.invalidate()); this.resize.observe(shell);
    shell.addEventListener('scroll', this.onScroll, true);
    shell.addEventListener('inscribe:backdrop-change', this.onPaint);
    window.addEventListener('resize', this.onPaint);
    // Construct the library without its full-page capture/render loop. Its public
    // renderer consumes our cached local scene; destroy() still owns all resources.
    void import('@ybouane/liquidglass').then(({ LiquidGlass }) => {
      if (this.closed) return;
      try {
        this.instance = new LiquidGlass({ root: this.root, glassElements: [] });
        this.instance.renderer.canvas.addEventListener('webglcontextrestored', this.onPaint);
        this.invalidate();
      } catch {
        for (const panel of this.panels) panel.element.dataset['glassDistortion'] = 'unavailable';
      }
    });
  }

  private onPaint = () => this.invalidate();
  private onScroll = () => { this.scheduleRender(); void this.refreshFrames(); };

  add(panel: Panel) { this.panels.add(panel); this.invalidate(); }
  remove(panel: Panel) {
    this.panels.delete(panel); panel.canvas.remove();
    if (!this.panels.size) this.destroy();
  }
  invalidate() {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.capture(), 120);
    this.scheduleRender();
  }
  private scheduleRender() {
    if (this.closed || this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
  }
  private async capture() {
    if (this.closed) return;
    if (this.capturing) { this.again = true; return; }
    this.capturing = true;
    try {
      const workspace = this.shell.querySelector<HTMLElement>('.workspace');
      const page = workspace && Array.from(workspace.children).find(child => child.tagName !== 'ROUTER-OUTLET') as HTMLElement | undefined;
      if (!page) return;
      const rect = page.getBoundingClientRect();
      const height = Math.max(rect.height, page.scrollHeight);
      const { toCanvas } = await import('html-to-image');
      const paint = await toCanvas(page, {
        width: rect.width, height, pixelRatio: Math.min(1, 1400 / Math.max(1, height)),
        skipFonts: true, fontEmbedCSS: '',
        filter: node => !(node instanceof Element) || !node.matches('iframe,.material-surface,script'),
      });
      if (!this.closed && page.isConnected) { this.page = page; this.pagePaint = paint; this.paintRevision++; }
      await this.refreshFrames();
    } catch { /* Retain the last good scene instead of blanking the controls. */ }
    finally {
      this.capturing = false; this.scheduleRender();
      if (this.again) { this.again = false; this.invalidate(); }
    }
  }
  private async refreshFrames() {
    const frames = [...this.shell.querySelectorAll<HTMLIFrameElement>('.workspace iframe')];
    for (const frame of this.frameImages.keys()) if (!frames.includes(frame)) this.frameImages.delete(frame);
    await Promise.all(frames.filter(frame => {
      const rect = frame.getBoundingClientRect();
      return [...this.panels].some(panel => {
        const p = panel.element.getBoundingClientRect();
        return rect.right > p.left - PAD && rect.left < p.right + PAD && rect.bottom > p.top - PAD && rect.top < p.bottom + PAD;
      });
    }).map(async frame => {
      const image = await backdropFrameImage(frame);
      if (image && !this.closed && frame.isConnected) {
        if (this.frameImages.get(frame) !== image) this.paintRevision++;
        this.frameImages.set(frame, image); this.scheduleRender();
      }
    }));
  }
  private render() {
    const renderer = this.instance?.renderer;
    if (!renderer || renderer.contextLost || this.closed) return;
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
    let source = this.scene;
    if (workspace?.classList.contains('chat-backdrop')) {
      const key = [this.paintRevision, width, height, this.page?.getBoundingClientRect().top].join(':');
      if (!this.blurred || key !== this.blurKey) { this.blurred = blurBackdrop(this.scene); this.blurKey = key; }
      source = this.blurred;
    }
    // Flush the renderer's size-keyed GPU cache only on a real shell size change.
    if (width !== this.lastWidth || height !== this.lastHeight) {
      renderer.resize(width, height); this.lastWidth = width; this.lastHeight = height;
    }
    for (const panel of this.panels) {
      const r = panel.element.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(panel.element).visibility === 'hidden') continue;
      const w = Math.ceil(r.width), h = Math.ceil(r.height);
      const config = { ...this.instance!.defaults, ...GLASS_PRESETS[panel.preset], cornerRadius: panel.radius() };
      renderer.uploadAndBlur(source, r.left - rect.left - PAD, r.top - rect.top - PAD, w + 2 * PAD, h + 2 * PAD, config.blurAmount);
      renderer.clear(); renderer.renderGlassPanel(config, w, h, 1);
      panel.canvas.width = w; panel.canvas.height = h;
      panel.canvas.getContext('2d')?.drawImage(renderer.canvas, PAD, PAD, w, h, 0, 0, w, h);
      panel.element.dataset['glassDistortion'] = 'webgl';
    }
  }
  private destroy() {
    this.closed = true; clearTimeout(this.timer); cancelAnimationFrame(this.raf);
    this.observer.disconnect(); this.resize.disconnect();
    this.shell.removeEventListener('scroll', this.onScroll, true);
    this.shell.removeEventListener('inscribe:backdrop-change', this.onPaint);
    window.removeEventListener('resize', this.onPaint);
    this.instance?.renderer.canvas.removeEventListener('webglcontextrestored', this.onPaint);
    this.instance?.destroy(); this.root.remove(); this.frameImages.clear();
    scenes.delete(this.shell);
  }
}

export function attachGlassScene(element: HTMLElement, layer: HTMLElement, preset: GlassPreset, radius: () => number) {
  const shell = element.closest<HTMLElement>('.shell');
  if (!shell || typeof ResizeObserver !== 'function') return { update() {}, close() {} };
  let scene = scenes.get(shell);
  if (!scene) { scene = new GlassScene(shell); scenes.set(shell, scene); }
  const canvas = document.createElement('canvas'); canvas.className = 'material-refraction'; layer.append(canvas);
  const panel = { element, canvas, preset, radius }; scene.add(panel);
  return { update: () => scene!.invalidate(), close: () => scene!.remove(panel) };
}
