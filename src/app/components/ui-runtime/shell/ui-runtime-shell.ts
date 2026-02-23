import { Component, DestroyRef, Input, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UINode } from '../../../models/ui-node';
import { UiEventsService } from '../../../services/core/ui-events.service';
import { UiRuntimeStorageService } from '../../../services/core/ui-runtime-storage.service';
import { NodeRenderer } from '../node/node';

@Component({
  selector: 'app-ui-runtime-shell',
  imports: [NodeRenderer],
  templateUrl: './ui-runtime-shell.html',
  styleUrl: './ui-runtime-shell.scss',
})
export class UiRuntimeShell implements OnInit {
  private readonly uiEvents = inject(UiEventsService);
  private readonly storage = inject(UiRuntimeStorageService);
  private readonly destroyRef = inject(DestroyRef);

  @Input() layout!: UINode;
  @Input() runtimeId = 'runtime-lab';

  protected readonly state = signal<Record<string, unknown>>({});

  ngOnInit(): void {
    this.state.set(this.storage.loadState(this.runtimeId));

    this.uiEvents.events$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((event) => {
      console.log('[UI Runtime Event]', event);
      this.handleEvent(event);
    });
  }

  private handleEvent(event: any): void {
    if (event?.type === 'input') {
      this.handleInputEvent(event);
      return;
    }

    if (event?.type === 'action') {
      this.handleActionEvent(event);
    }
  }

  private handleInputEvent(event: { key?: string; value?: unknown }): void {
    if (!event.key) {
      return;
    }

    this.patchState({
      [event.key]: event.value ?? '',
    });
  }

  private handleActionEvent(event: { action?: string }): void {
    const action = (event.action ?? '').trim();
    if (!action) {
      return;
    }

    const commands = action
      .split('|')
      .map((cmd) => cmd.trim())
      .filter(Boolean);

    for (const command of commands) {
      this.executeCommand(command);
    }
  }

  private executeCommand(command: string): void {
    const [op, key = '', ...rest] = command.split(':');
    const rawValue = rest.join(':');

    switch (op) {
      case 'set':
        this.patchState({ [key]: rawValue });
        break;
      case 'append':
        this.appendToArray(key, rawValue);
        break;
      case 'removeAt':
        this.removeAtIndex(key, rawValue);
        break;
      case 'delete':
        this.deleteKey(key);
        break;
      default:
        break;
    }
  }

  private appendToArray(key: string, value: string): void {
    const nextValue = value.trim();
    if (!key || !nextValue) {
      return;
    }

    const current = this.state();
    const list = Array.isArray(current[key]) ? [...(current[key] as unknown[])] : [];
    list.push(nextValue);
    this.patchState({ [key]: list });
  }

  private removeAtIndex(key: string, indexRaw: string): void {
    if (!key) {
      return;
    }

    const index = Number(indexRaw);
    if (!Number.isInteger(index) || index < 0) {
      return;
    }

    const current = this.state();
    const list = Array.isArray(current[key]) ? [...(current[key] as unknown[])] : [];
    if (index >= list.length) {
      return;
    }

    list.splice(index, 1);
    this.patchState({ [key]: list });
  }

  private deleteKey(key: string): void {
    if (!key) {
      return;
    }

    const next = { ...this.state() };
    delete next[key];
    this.state.set(next);
    this.storage.saveState(this.runtimeId, next);
  }

  private patchState(partial: Record<string, unknown>): void {
    const next = { ...this.state(), ...partial };
    this.state.set(next);
    this.storage.saveState(this.runtimeId, next);
  }
}
