import { Injectable } from '@angular/core';
import { UINode } from '../../models/ui-node';

export interface UiRuntimeStoragePort {
  loadLayout(runtimeId: string): UINode | null;
  saveLayout(runtimeId: string, layout: UINode): void;
  clearLayout(runtimeId: string): void;
  loadState(runtimeId: string): Record<string, unknown>;
  saveState(runtimeId: string, state: Record<string, unknown>): void;
  clearState(runtimeId: string): void;
  clearRuntime(runtimeId: string): void;
}

@Injectable({
  providedIn: 'root',
})
export class UiRuntimeStorageService implements UiRuntimeStoragePort {
  private readonly keyPrefix = 'inscribe.ui-runtime';

  loadLayout(runtimeId: string): UINode | null {
    return this.read<UINode>(`${this.keyPrefix}.${runtimeId}.layout`);
  }

  saveLayout(runtimeId: string, layout: UINode): void {
    this.write(`${this.keyPrefix}.${runtimeId}.layout`, layout);
  }

  clearLayout(runtimeId: string): void {
    this.remove(`${this.keyPrefix}.${runtimeId}.layout`);
  }

  loadState(runtimeId: string): Record<string, unknown> {
    return this.read<Record<string, unknown>>(`${this.keyPrefix}.${runtimeId}.state`) ?? {};
  }

  saveState(runtimeId: string, state: Record<string, unknown>): void {
    this.write(`${this.keyPrefix}.${runtimeId}.state`, state);
  }

  clearState(runtimeId: string): void {
    this.remove(`${this.keyPrefix}.${runtimeId}.state`);
  }

  clearRuntime(runtimeId: string): void {
    this.clearLayout(runtimeId);
    this.clearState(runtimeId);
  }

  private read<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) {
        return null;
      }
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  private write(key: string, value: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage failures for MVP
    }
  }

  private remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage failures for MVP
    }
  }
}
