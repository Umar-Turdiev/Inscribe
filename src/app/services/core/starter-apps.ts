import { Injectable, signal } from '@angular/core';
import { MicroAppRegistryService } from './micro-app-registry';
import { CodeAppCompiler } from './code-app-compiler';
import { CodeAppArtifact, validateManifest } from '../../models/code-app';

export const STARTER_IDS = ['starter-workout', 'starter-reminders', 'starter-budget', 'starter-focus', 'starter-race', 'starter-market', 'starter-fuel', 'starter-reflex'];
const INSTALLED_KEY = 'inscribe.starter-apps.installed.';

@Injectable({ providedIn: 'root' })
export class StarterAppsService {
  readonly installing = signal(false);
  readonly error = signal('');
  private pending: Promise<void> | null = null;
  private checked = false;
  constructor(private readonly registry: MicroAppRegistryService, private readonly compiler: CodeAppCompiler) {}

  ensureInstalled(): Promise<void> {
    if (this.checked) return Promise.resolve();
    if (this.pending) return this.pending;
    this.pending = this.install().finally(() => { this.pending = null; });
    return this.pending;
  }

  private async install(): Promise<void> {
    this.installing.set(true);
    this.error.set('');
    try {
      const missing = STARTER_IDS.filter(id => !this.registry.getApp(id) && !localStorage.getItem(INSTALLED_KEY + id));
      const pristine = STARTER_IDS.filter(id => this.registry.getApp(id)?.activeVersionId?.startsWith('starter-'));
      if (!missing.length && !pristine.length) { this.checked = true; return; }
      const response = await fetch('/micro-app-toolchain/starter-apps.json');
      if (!response.ok) throw new Error('Starter apps are unavailable.');
      const artifacts = await response.json() as CodeAppArtifact[];
      if (!Array.isArray(artifacts) || [...missing, ...pristine].some(id => !artifacts.some(item => item.appId === id))) throw new Error('Starter apps are incomplete.');
      for (const id of [...missing, ...pristine]) {
        const artifact = artifacts.find(item => item.appId === id)!;
        validateManifest(artifact.manifest);
        if (!artifact.hasWidget || !await this.compiler.verifyJavascript(artifact.javascript, artifact.digest)) throw new Error('Starter app integrity check failed.');
      }
      for (const id of pristine) {
        const artifact = artifacts.find(item => item.appId === id)!;
        const current = this.registry.getApp(id);
        // Only untouched bundled versions receive updates; AI/user-edited versions stay exact.
        if (current?.activeVersionId?.startsWith('starter-') && current.activeVersionId !== artifact.versionId) {
          await this.registry.installCodeVersion(id, { ...artifact, createdAt: Date.now() });
        }
      }
      for (const id of missing) {
        // Never replace an existing app, including a user-edited starter version.
        if (!this.registry.getApp(id)) await this.registry.createCodeApp({ ...artifacts.find(item => item.appId === id)!, createdAt: Date.now() });
        localStorage.setItem(INSTALLED_KEY + id, '1');
      }
      if (missing.length) {
        const apps = this.registry.apps();
        this.registry.reorderApps([...apps.filter(app => !missing.includes(app.id)).map(app => app.id), ...missing]);
      }
      this.checked = true;
    } catch {
      this.error.set('Your starter apps could not be opened. Check the connection and retry.');
    } finally { this.installing.set(false); }
  }
}
