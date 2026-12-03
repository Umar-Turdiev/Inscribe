import { CodeAppArtifact } from '../../models/code-app';
import { EXTENDED_CONTROLS_BOOTSTRAP, EXTENDED_CONTROLS_STYLE } from './code-app-controls';
import { widgetStyles, widgetAppearance } from './widget-contract';
import { installAppScrollBridge } from './code-app-scroll';
import { installWidgetGlass, WIDGET_GLASS_STYLE } from './widget-glass';
import { luminance, contrastInk } from '../../design/palette';
import { installWidgetNavigation } from './widget-navigation';
import { GLASS_BUTTON_STYLE, FAUX_GLASS, glassTintInk } from '../../design/faux-glass';

/** Shared by the sandbox theme and its control-library swatches. */
export const CODE_APP_ACCENTS = {
  neutral: '#e0e2e8', teal: '#5efbf4', violet: '#8100ff',
  rose: '#ff0000', orange: '#ff7700', blue: '#1a5bdf',
} as const;

function base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

const BOOTSTRAP = `
(() => {
  'use strict';
  const React = window.InscribeReactRuntime.React;
  const createRoot = window.InscribeReactRuntime.createRoot;
  const capture = window.InscribeReactRuntime.capture;
  const view = document.documentElement.dataset.view === 'widget' ? 'widget' : 'app';
  const recordListeners = new Set();
  let port = null;
  if (view === 'app') (${installAppScrollBridge.toString()})(document, (delta) => port?.postMessage({ kind: 'page-scroll', delta }));
  let inspect = false;
  const report = (error) => port?.postMessage({ kind: 'runtime-error', message: String(error || 'Render error').slice(0, 500) });
  const mountNode = document.getElementById('root');
  const root = createRoot(mountNode, { onUncaughtError: report });
  // Only requested frames paint into the shell's local glass texture. This is
  // independent of AI visual review and never persists or transmits screenshots.
  let backdropWatching = false;
  let backdropDirtyQueued = false;
  const backdropDirty = () => {
    if (!backdropWatching || backdropDirtyQueued) return;
    backdropDirtyQueued = true;
    queueMicrotask(() => { backdropDirtyQueued = false; port?.postMessage({ kind: 'backdrop-dirty' }); });
  };
  if (typeof MutationObserver === 'function') {
    new MutationObserver(backdropDirty).observe(mountNode, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'] });
  }
  document.addEventListener('input', backdropDirty, { passive: true });
  document.addEventListener('change', backdropDirty, { passive: true });
  document.addEventListener('pointerdown', backdropDirty, { capture: true, passive: true });
  document.addEventListener('keydown', backdropDirty, true);
  async function paintBackdrop(id) {
    backdropWatching = true;
    try {
      const width = Math.max(1, Math.ceil(mountNode.getBoundingClientRect().width));
      const height = Math.max(1, Math.ceil(Math.max(mountNode.scrollHeight, mountNode.getBoundingClientRect().height)));
      const png = await capture(mountNode, { width, height, pixelRatio: Math.min(1, 1400 / height, 720 / width),
        skipFonts: true, fontEmbedCSS: '', backgroundColor: 'transparent',
        filter: node => !(node instanceof Element) || (!['SCRIPT', 'IFRAME', 'LINK'].includes(node.tagName) &&
          !(view === 'widget' && document.documentElement.dataset.widgetGlass && node.matches('.home-widget button'))) });
      const data = png.split(',')[1];
      port?.postMessage({ kind: 'backdrop-image', id, data: data && data.length <= 2000000 ? data : null });
    } catch { port?.postMessage({ kind: 'backdrop-image', id, data: null }); }
  }
  let lastFrameHeight = 0;
  function reportFrameSize() {
    if (view === 'widget') return;
    const height = Math.ceil(Math.max(mountNode.scrollHeight, mountNode.getBoundingClientRect().height));
    if (port && height >= 100 && height <= 20000 && Math.abs(height - lastFrameHeight) > 1) {
      lastFrameHeight = height;
      port.postMessage({ kind: 'frame-size', height });
    }
  }
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => requestAnimationFrame(reportFrameSize)).observe(mountNode);
  }
  window.addEventListener('resize', () => requestAnimationFrame(reportFrameSize));
  let sequence = 0;
  const pending = new Map();
  let connect;
  const connected = new Promise((resolve) => { connect = resolve; });
  // Native form submission is intentionally disabled by the iframe sandbox. Deliver
  // validated submit events to React without granting form navigation permission.
  function submitLocally(form, submitter) {
    if (submitter?.disabled || !form.reportValidity()) return;
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: submitter || null }));
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button,input[type="submit"],input[type="image"]');
    if (!button?.form || button.disabled || !['submit', 'image'].includes(button.type)) return;
    event.preventDefault();
    queueMicrotask(() => submitLocally(button.form, button));
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || event.target.tagName !== 'INPUT' || !event.target.form) return;
    const form = event.target.form;
    event.preventDefault();
    const submitter = form.querySelector('button:not([type]),button[type="submit"],input[type="submit"]');
    queueMicrotask(() => submitLocally(form, submitter));
  }, true);
  function summarizeUi() {
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && rect.width > 0 && rect.height > 0;
    };
    const controls = [...document.querySelectorAll(view === 'widget' ? 'button,[role="button"],input,textarea,select' : 'button,[role="button"]')].filter(visible).slice(0, 50)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { label: String(element.getAttribute('aria-label') || element.textContent || '').trim().slice(0, 80),
          width: Math.round(rect.width), height: Math.round(rect.height) };
      });
    const fields = [...document.querySelectorAll('input,textarea,select')].filter(visible);
    const unlabeledInputs = fields.filter((element) =>
      !element.getAttribute('aria-label') && !element.getAttribute('aria-labelledby') &&
      !(element.labels && element.labels.length) && !element.closest('label')).length;
    const text = [...mountNode.querySelectorAll('*')].filter((element) => visible(element) && !element.children.length && element.textContent.trim())
      .slice(0, 60).map((element) => {
        const rect = element.getBoundingClientRect();
        return { text: element.textContent.trim().slice(0, 120), fontSize: parseFloat(getComputedStyle(element).fontSize) || 0,
          width: Math.round(rect.width), height: Math.round(rect.height) };
      });
    const overflow = view === 'widget' ? [...mountNode.querySelectorAll('*')].filter(visible).flatMap(element => {
      const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
      if (rect.left >= -2 && rect.top >= -2 && rect.right <= innerWidth + 2 && rect.bottom <= innerHeight + 2) return [];
      const selector = element.tagName.toLowerCase() + (typeof element.className === 'string' ? '.' + element.className.trim().split(/\\s+/).filter(Boolean).join('.') : '');
      return [{ selector: selector.slice(0,160), x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height),
        display: style.display.slice(0,160), minWidth: style.minWidth.slice(0,160), padding: style.padding.slice(0,160), gap: style.gap.slice(0,160) }];
    }).slice(0,12) : [];
    return { viewportWidth: innerWidth, documentWidth: Math.max(document.documentElement.scrollWidth, mountNode.scrollWidth),
      viewportHeight: innerHeight, contentHeight: mountNode.scrollHeight,
      text,
      controls, overflow, unlabeledInputs,
      headings: [...document.querySelectorAll('h1,h2,h3')].filter(visible).slice(0, 20)
        .map((element) => String(element.textContent || '').trim().slice(0, 80)) };
  }
  async function inspectRenderedUi() {
    const summary = summarizeUi();
    try {
      if (typeof capture !== 'function') throw new Error('Capture runtime is unavailable.');
      const width = Math.min(680, Math.ceil(mountNode.getBoundingClientRect().width));
      const height = Math.min(1400, Math.max(innerHeight, mountNode.scrollHeight));
      const bodyColor = getComputedStyle(document.body).backgroundColor;
      const backgroundColor = document.documentElement.dataset.captureBg ||
        (bodyColor && bodyColor !== 'rgba(0, 0, 0, 0)' && bodyColor !== 'transparent' ? bodyColor : getComputedStyle(document.documentElement).backgroundColor);
      const png = await Promise.race([
        capture(mountNode, { width, height, pixelRatio: 1, backgroundColor, skipFonts: true, fontEmbedCSS: '',
          filter: (node) => !(node instanceof Element) || !['SCRIPT', 'IFRAME', 'LINK'].includes(node.tagName) }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Visual capture timed out.')), 3500))
      ]);
      const data = png.split(',')[1];
      if (!data || data.length > 2000000) throw new Error('Visual capture exceeded the image limit.');
      summary.screenshot = { mimeType: 'image/png', data, width, height };
    } catch (error) {
      summary.captureError = String(error && error.message || 'Visual capture failed.').slice(0, 300);
    }
    port?.postMessage({ kind: 'ui-summary', summary });
  }
  function call(op, payload) {
    return connected.then(() => new Promise((resolve, reject) => {
      const id = String(++sequence);
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error('App storage timed out.'));
      }, op === 'calendar.f1' ? 60000 : op === 'reminders.speak' ? 180000 : op === 'reminders.enableNotifications' ? 60000 : 10000);
      pending.set(id, { resolve, reject, timeout });
      port.postMessage({ kind: 'request', id, op, payload });
    }));
  }
  window.addEventListener('message', (event) => {
    if (event.source === window.parent && event.data?.kind === 'inscribe:viewport' &&
        Number.isFinite(event.data.height) && event.data.height >= 160 && event.data.height <= 4000) {
      document.documentElement.style.setProperty('--inscribe-available-height', Math.round(event.data.height) + 'px');
      requestAnimationFrame(reportFrameSize);
      return;
    }
    if (event.source !== window.parent || event.data?.kind !== 'inscribe:init' || port || !event.ports[0]) return;
    inspect = event.data.inspect === true;
    port = event.ports[0];
    port.onmessage = (message) => {
      const data = message.data;
      if (data?.kind === 'backdrop-capture' && Number.isSafeInteger(data.id)) { void paintBackdrop(data.id); return; }
      if (data?.kind === 'records-changed') {
        for (const listener of recordListeners) { try { listener(); } catch (error) { report(error); } }
        return;
      }
      if (data?.kind !== 'response' || typeof data.id !== 'string') return;
      const item = pending.get(data.id);
      if (!item) return;
      clearTimeout(item.timeout);
      pending.delete(data.id);
      data.ok ? item.resolve(data.value) : item.reject(new Error(data.error || 'App request failed.'));
    };
    port.start();
    if (view === 'widget' && event.data.widgetGlass) (${installWidgetGlass.toString()})(document, controls => port.postMessage({ kind: 'widget-controls', controls }));
    connect();
    port.postMessage({ kind: 'ready' });
    requestAnimationFrame(reportFrameSize);
  });
  window.addEventListener('error', (event) => {
    port?.postMessage({ kind: 'runtime-error', message: String(event.message || 'Runtime error').slice(0, 500) });
  });
  window.addEventListener('unhandledrejection', (event) => {
    port?.postMessage({ kind: 'runtime-error', message: String(event.reason || 'Promise rejected').slice(0, 500) });
  });
  window.React = React;
  window.sdk = Object.freeze({
    calendar: Object.freeze({ f1: () => call('calendar.f1', {}) }),
    reminders: Object.freeze({
      status: () => call('reminders.status', {}),
      enableNotifications: () => call('reminders.enableNotifications', {}),
      speak: (text) => call('reminders.speak', { text }),
      stopSpeaking: () => call('reminders.stopSpeaking', {}),
    }),
    view,
    openApp: () => call('app.open', {}),
    onRecordsChanged: (listener) => { recordListeners.add(listener); return () => { recordListeners.delete(listener); }; },
    list: (collection) => call('records.list', { collection }),
    put: (collection, value, id) => call('records.put', { collection, value, id }),
    remove: (collection, id) => call('records.remove', { collection, id }),
    todayLocal: () => {
      const date = new Date();
      return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')].join('-');
    },
  });
  ${EXTENDED_CONTROLS_BOOTSTRAP}
  const glassLabelInk = ${glassTintInk.toString()};
  window.UI = Object.freeze({
    ...extendedUI,
    Page: ({ children, className, style }) => React.createElement('main', {
      className: 'inscribe-page ' + (className || ''), style,
    }, children),
    Section: ({ title, children, className, style }) => React.createElement('section', {
      className: 'inscribe-section ' + (className || ''), style,
    }, title ? React.createElement('h2', null, title) : null, children),
    Card: ({ title, children, className, style }) => React.createElement('section', { className: 'inscribe-card ' + (className || ''), style },
      title ? React.createElement('h2', null, title) : null, children),
    Stack: ({ children, gap, className, style }) => React.createElement('div', {
      className: 'inscribe-stack ' + (className || ''), style: { gap: gap ?? 12, ...style },
    }, children),
    Button: ({ children, variant, size, className, loading, tint, style, ...props }) => React.createElement('button', {
      ...props, disabled: props.disabled || loading, 'aria-busy': loading || undefined,
      type: props.type || 'button', className: 'inscribe-button ' + (className || ''),
      'data-variant': variant || 'default', 'data-size': size || 'default',
      'data-glass-tinted': tint ? 'true' : undefined, style: tint ? { ...style, '--glass-tint': tint, '--glass-tint-ink': glassLabelInk(tint, ${FAUX_GLASS.tintPressed}) } : style,
    }, loading ? React.createElement('span', { className: 'inscribe-spinner', 'aria-hidden': true }) : null, children),
    Input: (props) => React.createElement('input', {
      ...props, 'aria-label': props['aria-label'] || props.placeholder || undefined,
      className: 'inscribe-input ' + (props.className || ''),
    }),
  });
  window.Inscribe = Object.freeze({ mount: (component, widget) => {
    if (view === 'widget' && typeof widget !== 'function') { report('Widget component is unavailable.'); return; }
    root.render(React.createElement(view === 'widget' ? widget : component));
    if (view === 'widget') {
      (${installWidgetNavigation.toString()})(document, () => sdk.openApp(), report);
    }
    connected.then(() => requestAnimationFrame(reportFrameSize));
    connected.then(() => setTimeout(async () => {
      reportFrameSize();
      if (inspect) {
        try { await inspectRenderedUi(); }
        catch (error) { port?.postMessage({ kind: 'ui-summary-error', message: String(error).slice(0, 300) }); }
      }
    }, 900));
  } });
  document.getElementById('app-style').textContent = new TextDecoder().decode(
    Uint8Array.from(atob(document.documentElement.dataset.css), (char) => char.charCodeAt(0))
  );
  delete document.documentElement.dataset.css;
})();`;

const FRAME_STYLE = `
${WIDGET_GLASS_STYLE}
:root{color-scheme:dark;font-family:system-ui,-apple-system,sans-serif;--inscribe-bg:transparent;--inscribe-surface:#1c1c1f;--inscribe-surface-2:#2a2b30;--inscribe-text:#f4f4f6;--inscribe-muted:#b1b2bb;--inscribe-accent:#e0e2e8;background:transparent;color:var(--inscribe-text)}
${Object.entries(CODE_APP_ACCENTS).map(([tone, color]) => `:root[data-tone=${tone}]{--inscribe-accent:${color};--inscribe-accent-ink:${contrastInk(color)};--inscribe-glass-accent-ink:${glassTintInk(color,FAUX_GLASS.tintPressed)}}`).join('')}
*{box-sizing:border-box}html,body{overflow:hidden}body{margin:0;padding:0;line-height:1.45}#root{display:flow-root;min-width:0}button,input{font:inherit}button{touch-action:manipulation}h1,h2,h3,p{overflow-wrap:anywhere}
.inscribe-page{max-width:680px;margin:0 auto;padding:0;min-width:0}
html[data-view=app],html[data-view=app] body,html[data-view=app] #root,html[data-view=app] #root>*{background:none!important}
html[data-view=app]:not([data-scroll-mode=frame]),html[data-view=app]:not([data-scroll-mode=frame]) body{overflow:hidden!important}
html[data-scroll-mode=frame]{height:100%;overflow-x:hidden;overflow-y:auto}
html[data-scroll-mode=frame] body{min-height:100%;overflow:visible}
html[data-view=app]{color-scheme:normal!important}
html[data-view=app] :is(input,textarea,select){color-scheme:dark}
.inscribe-section{min-width:0;margin:0 0 24px}.inscribe-section h2{font-size:18px;line-height:1.3;margin:0 0 12px;font-weight:650;letter-spacing:-.02em}
.inscribe-stack{display:flex;flex-direction:column;min-width:0}
.inscribe-card{border:0;border-radius:24px;background:var(--inscribe-surface);padding:20px;min-width:0}
.inscribe-card h2{font-size:17px;margin:0 0 14px;font-weight:650;letter-spacing:-.02em}
.inscribe-button{--button-bg:var(--inscribe-surface-2);min-height:44px;border:0;border-radius:999px;padding:12px 18px;background:var(--button-bg);color:var(--inscribe-text);font-size:14px;line-height:1.35;font-weight:550;display:inline-flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;user-select:none;transition:background 120ms ease,transform 240ms cubic-bezier(.2,.8,.25,1.12)}
.inscribe-button[data-variant=primary]{--button-bg:var(--inscribe-accent);color:var(--inscribe-accent-ink,#101115)}
.inscribe-button[data-variant=ghost]{--button-bg:transparent}
.inscribe-button[aria-pressed=true]{--button-bg:color-mix(in srgb,var(--inscribe-accent) 10%,var(--inscribe-surface-2));color:var(--inscribe-accent)}
@media(hover:hover) and (pointer:fine){.inscribe-button:enabled:hover{background:color-mix(in srgb,var(--button-bg) 96%,white)}.inscribe-input:not(:disabled):not(:read-only):hover{background:#292a2f}}
.inscribe-button:enabled:active{background:color-mix(in srgb,var(--button-bg) 90%,black);transform:scale(.985,.96);transition-duration:60ms,90ms;transition-timing-function:ease,cubic-bezier(.2,.8,.2,1)}

.inscribe-button:disabled{opacity:.42;cursor:not-allowed;transform:none;box-shadow:none}
.inscribe-button[aria-busy=true]{opacity:.78;cursor:progress}
.inscribe-spinner{width:14px;height:14px;flex-shrink:0;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:inscribe-spin 700ms linear infinite}
@keyframes inscribe-spin{to{transform:rotate(360deg)}}
.inscribe-input{min-height:44px;width:100%;border:0;border-radius:16px;padding:12px 16px;font-size:14px;line-height:1.35;background:#222327;color:var(--inscribe-text);caret-color:var(--inscribe-accent);transition:background 120ms ease}
.inscribe-input::placeholder{color:#9c9eaa;opacity:1}
.inscribe-input:focus{outline:2px solid var(--inscribe-accent);outline-offset:2px}
.inscribe-input[aria-invalid=true]{outline:1px solid #ee9aa9;outline-offset:2px;background:color-mix(in srgb,#ee9aa9 6%,#25262b)}
.inscribe-input[aria-invalid=true]:focus{outline-color:#ee9aa9}
input.inscribe-input:read-only:not(:disabled),textarea.inscribe-input:read-only:not(:disabled){background:#1d1e23;color:#c1c3cc}
.inscribe-input:disabled{opacity:.45;cursor:not-allowed;background:#1b1c20;box-shadow:none}
${EXTENDED_CONTROLS_STYLE}
.inscribe-choice-input:checked + .inscribe-choice-mark{color:var(--inscribe-accent-ink,#101115)}
.inscribe-choice-input:checked + .inscribe-choice-mark :is(.inscribe-radio-dot,.inscribe-switch-thumb){background:var(--inscribe-accent-ink,#101115)}
${GLASS_BUTTON_STYLE}
:focus-visible{outline:2px solid var(--inscribe-accent);outline-offset:2px}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}.inscribe-button:enabled:active{transform:none}}`;

export function codeAppDocument(
  artifact: CodeAppArtifact,
  reactRuntime: string,
  view: 'app' | 'widget' = 'app',
  options: { scrollMode?: 'host' | 'frame' } = {},
): string {
  const css = base64(view === 'widget' ? widgetStyles(artifact.css) : artifact.css);
  const react = base64(reactRuntime);
  const app = base64(artifact.javascript);
  const tone = ['teal', 'violet', 'rose', 'orange', 'blue'].includes(artifact.manifest.widget.tone)
    ? artifact.manifest.widget.tone : 'neutral';
  const background = view === 'widget' ? widgetAppearance(artifact.css).background : '';
  const lightWidget = view === 'widget' && luminance(background) > .22;
  const scrollMode = view === 'app' && options.scrollMode === 'frame' ? 'frame' : 'host';
  return `<!doctype html><html lang="en" data-view="${view}" data-scroll-mode="${scrollMode}" data-widget-light="${lightWidget}" data-capture-bg="${background}" data-tone="${tone}" data-css="${css}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none';">
<style>${FRAME_STYLE}</style><style id="app-style"></style>${view === 'widget' ? `<style>html,body{width:100%!important;height:100%!important;min-height:0!important;margin:0!important;padding:0!important;overflow:hidden!important;background:transparent!important}#root{width:100%;height:100%;min-width:0;overflow:hidden}body{color:#fff;font-size:13px}body,body *{-webkit-user-select:none!important;user-select:none!important}body :is(input,textarea,[contenteditable]:not([contenteditable="false"])),body [contenteditable]:not([contenteditable="false"]) *{-webkit-user-select:text!important;user-select:text!important}button,input{min-height:44px}button{cursor:pointer}.home-widget button,.home-widget [role="button"]{border-radius:999px!important;min-width:44px!important;min-height:44px!important;flex-shrink:0}</style>` : ''}</head><body><div id="root"></div>
<script src="data:text/javascript;base64,${react}"></script><script>${BOOTSTRAP}</script>
<script src="data:text/javascript;base64,${app}"></script></body></html>`;
}
