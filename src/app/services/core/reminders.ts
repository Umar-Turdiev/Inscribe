import { DestroyRef, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { CodeAppStore } from './code-app-store';
import { MicroAppRegistryService } from './micro-app-registry';

/** Host-only browser capabilities. Generated frames never receive browser permissions. */
@Injectable({ providedIn: 'root' })
export class ReminderService {
  private readonly store = inject(CodeAppStore);
  private readonly registry = inject(MicroAppRegistryService);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private clock: ReturnType<typeof setInterval> | null = null;
  private checking = false;
  private playback: { appId: string; finish: () => void } | null = null;
  private permission: Promise<NotificationPermission> | null = null;

  status(): { notifications: string; speech: boolean } {
    return {
      notifications: typeof Notification === 'undefined' ? 'unavailable' : Notification.permission,
      speech: typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined',
    };
  }

  async enableNotifications() {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      if (navigator.userActivation && !navigator.userActivation.isActive) throw new Error('Tap Enable browser alerts to give permission.');
      this.permission ??= Notification.requestPermission().finally(() => { this.permission = null; });
      await this.permission;
    }
    void this.checkDue();
    return this.status();
  }

  speak(appId: string, text: string): Promise<void> {
    if (!this.status().speech) throw new Error('Read aloud is unavailable on this browser.');
    this.stopSpeaking();
    return new Promise((resolve, reject) => {
      const utterance = new SpeechSynthesisUtterance(text);
      let settled = false;
      const finish = () => { if (settled) return; settled = true; this.playback = null; resolve(); };
      utterance.onend = finish;
      utterance.onerror = event => {
        if (event.error === 'canceled' || event.error === 'interrupted') { finish(); return; }
        if (!settled) { settled = true; this.playback = null; reject(new Error('Read aloud could not start.')); }
      };
      this.playback = { appId, finish };
      speechSynthesis.speak(utterance);
    });
  }

  stopSpeaking(appId?: string): void {
    if (appId && this.playback?.appId !== appId) return;
    const playing = this.playback;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    playing?.finish();
  }

  start(): void {
    if (this.clock) return;
    this.clock = setInterval(() => { void this.checkDue(); }, 15000);
    const subscription = this.store.changes.subscribe(() => { void this.checkDue(); });
    this.destroy.onDestroy(() => { if (this.clock) clearInterval(this.clock); subscription.unsubscribe(); this.stopSpeaking(); });
    void this.checkDue();
  }

  async checkDue(): Promise<void> {
    if (this.checking || this.status().notifications !== 'granted') return;
    this.checking = true;
    try {
      for (const app of this.registry.apps()) {
        if (app.runtimeKind !== 'react-v1') continue;
        const artifact = await this.registry.getCodeArtifact(app.id);
        if (!artifact?.manifest.capabilities?.includes('reminders') || !artifact.manifest.collections.some(collection => collection.name === 'reminders')) continue;
        const rows = await this.store.listRecords(app.id, 'reminders');
        const due = rows.filter(row => !row.value['completed'] && typeof row.value['dueAt'] === 'number' && row.value['dueAt'] > 0 && row.value['dueAt'] <= Date.now() && row.value['notifiedAt'] !== row.value['dueAt']);
        for (const row of due.slice(0, 3)) {
          const notification = new Notification(String(row.value['title'] || 'Reminder').slice(0, 240), {
            body: String(row.value['notes'] || 'Your reminder is due.').slice(0, 500), tag: app.id + ':' + row.id,
          });
          notification.onclick = () => { window.focus(); void this.router.navigate(['/app', app.id]); notification.close(); };
          await this.store.putRecord(app.id, artifact.manifest, 'reminders', { ...row.value, notifiedAt: row.value['dueAt'] }, row.id);
        }
      }
    } catch { /* Reminders remain visible in-app when browser delivery is unavailable. */ }
    finally { this.checking = false; }
  }
}
