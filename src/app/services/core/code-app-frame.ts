import { CodeAppArtifact } from '../../models/code-app';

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
  let port = null;
  let inspect = false;
  const report = (error) => port?.postMessage({ kind: 'runtime-error', message: String(error || 'Render error').slice(0, 500) });
  const mountNode = document.getElementById('root');
  const root = createRoot(mountNode, { onUncaughtError: report });
  let lastFrameHeight = 0;
  function reportFrameSize() {
    const height = Math.ceil(document.body.scrollHeight);
    if (port && height >= 100 && height <= 4000 && Math.abs(height - lastFrameHeight) > 2) {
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
  function summarizeUi() {
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && rect.width > 0 && rect.height > 0;
    };
    const controls = [...document.querySelectorAll('button,[role="button"]')].filter(visible).slice(0, 50)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { label: String(element.getAttribute('aria-label') || element.textContent || '').trim().slice(0, 80),
          width: Math.round(rect.width), height: Math.round(rect.height) };
      });
    const fields = [...document.querySelectorAll('input,textarea,select')].filter(visible);
    const unlabeledInputs = fields.filter((element) =>
      !element.getAttribute('aria-label') && !element.getAttribute('aria-labelledby') &&
      !(element.labels && element.labels.length) && !element.closest('label')).length;
    return { viewportWidth: innerWidth, documentWidth: document.documentElement.scrollWidth,
      controls, unlabeledInputs,
      headings: [...document.querySelectorAll('h1,h2,h3')].filter(visible).slice(0, 20)
        .map((element) => String(element.textContent || '').trim().slice(0, 80)) };
  }
  function call(op, payload) {
    return connected.then(() => new Promise((resolve, reject) => {
      const id = String(++sequence);
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error('App storage timed out.'));
      }, 10000);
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
      if (data?.kind !== 'response' || typeof data.id !== 'string') return;
      const item = pending.get(data.id);
      if (!item) return;
      clearTimeout(item.timeout);
      pending.delete(data.id);
      data.ok ? item.resolve(data.value) : item.reject(new Error(data.error || 'App request failed.'));
    };
    port.start();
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
    list: (collection) => call('records.list', { collection }),
    put: (collection, value, id) => call('records.put', { collection, value, id }),
    remove: (collection, id) => call('records.remove', { collection, id }),
    todayLocal: () => {
      const date = new Date();
      return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')].join('-');
    },
  });
  window.UI = Object.freeze({
    Page: ({ children, className, style }) => React.createElement('main', {
      className: 'inscribe-page ' + (className || ''), style,
    }, children),
    Section: ({ title, children, className, style }) => React.createElement('section', {
      className: 'inscribe-section ' + (className || ''), style,
    }, title ? React.createElement('h2', null, title) : null, children),
    Card: ({ title, children, className, style }) => React.createElement('section', { className: 'inscribe-card ' + (className || ''), style },
      title ? React.createElement('h2', null, title) : null, children),
    Stack: ({ children, gap, className, style }) => React.createElement('div', {
      className: 'inscribe-stack ' + (className || ''), style: { gap: gap || 12, ...style },
    }, children),
    Button: ({ children, variant, size, className, ...props }) => React.createElement('button', {
      ...props, type: props.type || 'button', className: 'inscribe-button ' + (className || ''),
      'data-variant': variant || 'default', 'data-size': size || 'default',
    }, children),
    Input: (props) => React.createElement('input', {
      ...props, 'aria-label': props['aria-label'] || props.placeholder || undefined,
      className: 'inscribe-input ' + (props.className || ''),
    }),
  });
  window.Inscribe = Object.freeze({ mount: (component) => {
    root.render(React.createElement(component));
    connected.then(() => requestAnimationFrame(reportFrameSize));
    connected.then(() => setTimeout(() => {
      reportFrameSize();
      if (inspect) {
        try { port?.postMessage({ kind: 'ui-summary', summary: summarizeUi() }); }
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
:root{color-scheme:dark;font-family:system-ui,-apple-system,sans-serif;--inscribe-bg:#0b0c12;--inscribe-surface:#1c1c1f;--inscribe-surface-2:#2a2b30;--inscribe-text:#f4f4f6;--inscribe-muted:#b1b2bb;--inscribe-accent:#e0e2e8;background:var(--inscribe-bg);color:var(--inscribe-text)}
:root[data-tone=teal]{--inscribe-accent:#8ddbd1}:root[data-tone=violet]{--inscribe-accent:#bdafe9}:root[data-tone=rose]{--inscribe-accent:#e9a6b5}:root[data-tone=orange]{--inscribe-accent:#f2ba88}:root[data-tone=blue]{--inscribe-accent:#a4c4ef}
*{box-sizing:border-box}body{margin:0;padding:4px 0 0;line-height:1.45}button,input{font:inherit}button{touch-action:manipulation}h1,h2,h3,p{overflow-wrap:anywhere}
.inscribe-page{max-width:680px;margin:0 auto;padding:0 4px;min-width:0}
.inscribe-section{min-width:0;margin:0 0 24px}.inscribe-section h2{font-size:18px;line-height:1.3;margin:0 0 12px;font-weight:650;letter-spacing:-.02em}
.inscribe-stack{display:flex;flex-direction:column;min-width:0}
.inscribe-card{border-radius:18px;background:var(--inscribe-surface);padding:18px;min-width:0}
.inscribe-card h2{font-size:17px;margin:0 0 14px;font-weight:650;letter-spacing:-.02em}
.inscribe-button{min-height:44px;border:0;border-radius:12px;padding:10px 16px;background:var(--inscribe-surface-2);color:var(--inscribe-text);font-weight:600}
.inscribe-button[data-variant=primary]{background:var(--inscribe-accent);color:#101115}
.inscribe-button[data-variant=ghost]{background:transparent;color:var(--inscribe-text)}
.inscribe-button:disabled{opacity:.5}
.inscribe-input{min-height:44px;width:100%;border:1px solid #44464d;border-radius:12px;padding:10px 13px;background:#25262b;color:var(--inscribe-text)}
:focus-visible{outline:2px solid var(--inscribe-accent);outline-offset:2px}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}`;

export function codeAppDocument(artifact: CodeAppArtifact, reactRuntime: string): string {
  const css = base64(artifact.css);
  const react = base64(reactRuntime);
  const app = base64(artifact.javascript);
  const tone = ['teal', 'violet', 'rose', 'orange', 'blue'].includes(artifact.manifest.widget.tone)
    ? artifact.manifest.widget.tone : 'neutral';
  return `<!doctype html><html lang="en" data-tone="${tone}" data-css="${css}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; navigate-to 'none'">
<style>${FRAME_STYLE}</style><style id="app-style"></style></head><body><div id="root"></div>
<script src="data:text/javascript;base64,${react}"></script><script>${BOOTSTRAP}</script>
<script src="data:text/javascript;base64,${app}"></script></body></html>`;
}
