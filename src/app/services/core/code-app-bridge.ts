import { Injectable, Optional } from '@angular/core';
import { F1CalendarService } from './f1-calendar';
import { ReminderService } from './reminders';
import { CodeAppManifest } from '../../models/code-app';
import { CodeAppStore } from './code-app-store';
import { isRenderedUiSummary, RenderedUiSummary } from './generated-app-design';
import { registerBackdropFrame } from '../../design/backdrop-frames';
import { WidgetGlassControl, validWidgetGlassControls } from './widget-glass';

export interface BridgeRequest {
  kind: 'request';
  id: string;
  op: string;
  payload: unknown;
}

export interface BridgeCallbacks {
  ready(): void;
  error(message: string): void;
  changed(): void;
  resized?(height: number): void;
  scrollPage?(delta: number): void;
  widgetControls?(controls: WidgetGlassControl[]): void;
  uiSummary?(summary: RenderedUiSummary): void;
  uiSummaryError?(message: string): void;
  openApp?(): void;
}

@Injectable({ providedIn: 'root' })
export class CodeAppBridge {
  constructor(private readonly store: CodeAppStore, @Optional() private readonly reminders: ReminderService | null = null, @Optional() private readonly calendar: F1CalendarService | null = null) {}

  async dispatch(appId: string, manifest: CodeAppManifest, message: unknown, openApp?: () => void): Promise<unknown> {
    if (!message || typeof message !== 'object') throw new Error('Invalid app request.');
    let size = 0;
    try { size = JSON.stringify(message).length; } catch { throw new Error('Invalid app request.'); }
    if (size > 32_768) throw new Error('App request is too large.');
    const request = message as Partial<BridgeRequest>;
    if (request.kind !== 'request' || typeof request.id !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,80}$/.test(request.id) || typeof request.op !== 'string' ||
        !request.payload || typeof request.payload !== 'object' || Array.isArray(request.payload)) {
      throw new Error('Invalid app request.');
    }
    const payload = request.payload as Record<string, unknown>;
    if (request.op === 'calendar.f1') {
      if (!manifest.capabilities?.includes('f1-calendar') || !this.calendar) throw new Error('F1 calendar access is not granted to this app.');
      return this.calendar.get();
    }
    if (request.op.startsWith('reminders.')) {
      if (!manifest.capabilities?.includes('reminders') || !this.reminders) throw new Error('Reminder access is not granted to this app.');
      switch (request.op) {
        case 'reminders.status': return this.reminders.status();
        case 'reminders.enableNotifications': return this.reminders.enableNotifications();
        case 'reminders.stopSpeaking': this.reminders.stopSpeaking(appId); return null;
        case 'reminders.speak': {
          const text = payload['text'];
          if (typeof text !== 'string' || !text.trim() || text.length > 2000) throw new Error('Read aloud needs text under 2,000 characters.');
          return this.reminders.speak(appId, text);
        }
        default: throw new Error('Unsupported reminder operation.');
      }
    }
    if (request.op === 'app.open') {
      if (!openApp) throw new Error('Opening this app is unavailable in this view.');
      openApp();
      return null;
    }
    const collection = payload['collection'];
    if (typeof collection !== 'string' || !manifest.collections.some((item) => item.name === collection)) {
      throw new Error('Collection is not granted to this app.');
    }
    switch (request.op) {
      case 'records.list': {
        const records = await this.store.listRecords(appId, collection);
        if (records.length > 200) throw new Error('Collection exceeds the current 200-record view limit.');
        if (JSON.stringify(records).length > 262_144) throw new Error('Collection response is too large.');
        return records;
      }
      case 'records.put':
        return this.store.putRecord(appId, manifest, collection, payload['value'],
          typeof payload['id'] === 'string' ? payload['id'] : undefined);
      case 'records.remove':
        if (typeof payload['id'] !== 'string') throw new Error('Missing record ID.');
        await this.store.removeRecord(appId, manifest, collection, payload['id']);
        return null;
      default:
        throw new Error('Unsupported app operation.');
    }
  }

  attach(frame: HTMLIFrameElement, appId: string, manifest: CodeAppManifest, callbacks: BridgeCallbacks): () => void {
    const channel = new MessageChannel();
    const seen = new Set<string>();
    let alive = true;
    let loaded = false;
    let summaryDelivered = false;
    let inflight = 0;
    let readyTimer: ReturnType<typeof setTimeout> | null = null;
    let windowStart = Date.now();
    let count = 0;
    let paintSequence = 0;
    let paintPending: { id: number; resolve: (data: string | null) => void; timer: ReturnType<typeof setTimeout> } | null = null;
    const backdrop = registerBackdropFrame(frame, () => new Promise<string | null>(resolve => {
      if (!alive || !loaded || paintPending) { resolve(null); return; }
      const id = ++paintSequence;
      const timer = setTimeout(() => { paintPending = null; resolve(null); }, 4000);
      paintPending = { id, resolve, timer };
      channel.port1.postMessage({ kind: 'backdrop-capture', id });
    }));
    const updates = this.store.changes.subscribe((change) => {
      if (alive && change.appId === appId) channel.port1.postMessage({ kind: 'records-changed', collection: change.collection });
    });
    const close = (): void => {
      if (!alive) return;
      alive = false;
      backdrop.close();
      if (paintPending) { clearTimeout(paintPending.timer); paintPending.resolve(null); paintPending = null; }
      this.reminders?.stopSpeaking(appId);
      if (readyTimer) clearTimeout(readyTimer);
      updates.unsubscribe();
      frame.removeEventListener('load', onLoad);
      channel.port1.close();
      channel.port2.close();
    };
    const onLoad = (): void => {
      if (!alive) return;
      if (loaded) {
        close();
        callbacks.error('App navigated away; its connection was closed.');
        return;
      }
      loaded = true;
      if (!frame.contentWindow) {
        close();
        callbacks.error('App frame did not initialize.');
        return;
      }
      frame.contentWindow.postMessage({ kind: 'inscribe:init', inspect: !!callbacks.uiSummary, widgetGlass: !!callbacks.widgetControls }, '*', [channel.port2]);
      readyTimer = setTimeout(() => {
        if (alive) {
          close();
          callbacks.error('App startup timed out.');
        }
      }, 8_000);
    };
    frame.addEventListener('load', onLoad);
    channel.port1.onmessage = async (event: MessageEvent<unknown>) => {
      if (!alive || !event.data || typeof event.data !== 'object') return;
      const data = event.data as Record<string, unknown>;
      if (data['kind'] === 'widget-controls') {
        if (validWidgetGlassControls(data['controls'])) callbacks.widgetControls?.(data['controls']);
        return;
      }
      if (data['kind'] === 'ready') {
        if (readyTimer) clearTimeout(readyTimer);
        readyTimer = null;
        callbacks.ready();
        backdrop.changed();
        return;
      }
      if (data['kind'] === 'backdrop-dirty') { backdrop.changed(); return; }
      if (data['kind'] === 'backdrop-image') {
        if (paintPending && data['id'] === paintPending.id) {
          const image = data['data'];
          clearTimeout(paintPending.timer);
          paintPending.resolve(typeof image === 'string' && image.length <= 2_000_000 && /^[a-zA-Z0-9+/=]+$/.test(image) ? image : null);
          paintPending = null;
        }
        return;
      }
      if (data['kind'] === 'runtime-error') {
        callbacks.error(String(data['message'] ?? 'App error').slice(0, 500));
        return;
      }
      if (data['kind'] === 'frame-size') {
        const height = data['height'];
        if (typeof height === 'number' && Number.isFinite(height) && height >= 100 && height <= 20000) {
          callbacks.resized?.(height);
        }
        return;
      }
      if (data['kind'] === 'page-scroll') {
        const delta = data['delta'];
        if (typeof delta === 'number' && Number.isFinite(delta) && Math.abs(delta) <= 2048) {
          callbacks.scrollPage?.(delta);
        }
        return;
      }
      if (data['kind'] === 'ui-summary') {
        if (!summaryDelivered && callbacks.uiSummary && isRenderedUiSummary(data['summary'])) {
          summaryDelivered = true;
          callbacks.uiSummary(data['summary']);
        } else if (!summaryDelivered && callbacks.uiSummaryError) {
          callbacks.uiSummaryError('The frame returned an invalid UI summary.');
        }
        return;
      }
      if (data['kind'] === 'ui-summary-error') {
        callbacks.uiSummaryError?.(String(data['message'] ?? 'UI inspection failed.').slice(0, 300));
        return;
      }
      if (data['kind'] !== 'request') return;
      const id = data['id'];
      if (typeof id !== 'string' || seen.has(id)) return;
      seen.add(id);
      if (seen.size > 500) seen.clear();
      if (Date.now() - windowStart > 60_000) { windowStart = Date.now(); count = 0; }
      count += 1;
      if (count > 120 || inflight >= 16) {
        channel.port1.postMessage({ kind: 'response', id, ok: false, error: 'App request limit reached.' });
        return;
      }
      inflight += 1;
      try {
        const value = await this.dispatch(appId, manifest, event.data, callbacks.openApp);
        if (!alive) return;
        channel.port1.postMessage({ kind: 'response', id, ok: true, value });
        if (data['op'] === 'records.put' || data['op'] === 'records.remove') callbacks.changed();
      } catch (error: unknown) {
        if (alive) channel.port1.postMessage({ kind: 'response', id, ok: false,
          error: error instanceof Error ? error.message : 'App request failed.' });
      } finally {
        inflight -= 1;
      }
    };
    channel.port1.start();
    return close;
  }
}
