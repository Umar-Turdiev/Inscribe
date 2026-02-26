import {
  Component,
  DestroyRef,
  Input,
  OnChanges,
  OnInit,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval } from 'rxjs';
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
export class UiRuntimeShell implements OnInit, OnChanges {
  private readonly uiEvents = inject(UiEventsService);
  private readonly storage = inject(UiRuntimeStorageService);
  private readonly destroyRef = inject(DestroyRef);

  @Input() layout!: UINode;
  @Input() runtimeId = 'runtime-lab';

  protected readonly state = signal<Record<string, unknown>>({});
  protected readonly vars = signal<Record<string, unknown>>({});
  protected readonly context = computed<Record<string, unknown>>(() => ({
    state: this.state(),
    vars: this.vars(),
  }));

  protected appThemeTone():
    | 'neutral'
    | 'orange'
    | 'blue'
    | 'teal'
    | 'violet'
    | 'rose' {
    const tone = this.layout?.props?.theme ?? this.layout?.props?.themeTone ?? this.layout?.props?.tone;
    switch (tone) {
      case 'orange':
      case 'blue':
      case 'teal':
      case 'violet':
      case 'rose':
        return tone;
      default:
        return 'neutral';
    }
  }

  protected appThemeFill():
    | 'solid'
    | 'soft' {
    const fill = this.layout?.props?.fill ?? this.layout?.props?.themeFill;
    switch (fill) {
      case 'solid':
        return fill;
      default:
        return 'soft';
    }
  }

  ngOnInit(): void {
    this.rehydrateRuntime();

    this.uiEvents.events$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((event) => {
      console.log('[UI Runtime Event]', event);
      this.handleEvent(event);
    });

    // Recompute derived vars on a fixed cadence so time-driven UIs stay live.
    interval(1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.runDerivations();
      });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ('runtimeId' in changes && !changes['runtimeId'].firstChange) {
      this.rehydrateRuntime();
      return;
    }

    if ('layout' in changes) {
      this.runDerivations();
    }
  }

  private rehydrateRuntime(): void {
    const loaded = this.storage.loadState(this.runtimeId);
    const initial = ((this.layout?.initialState ?? {}) as Record<string, unknown>) ?? {};
    const seeded = this.mergeDefaults(initial, loaded);
    this.state.set(seeded);
    this.runDerivations();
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
    this.setStatePath(event.key, event.value ?? '');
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
        this.setStatePath(key, rawValue);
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
      case 'derive':
        this.deriveOne(key, rawValue);
        break;
      case 'fetch':
        console.log('[UI Runtime Fetch Placeholder]', { key, rawValue });
        break;
      default:
        break;
    }
  }

  private appendToArray(key: string, value: string): void {
    if (!key) {
      return;
    }

    const payload = this.parseAppendValue(value);
    if (payload === undefined || payload === '') {
      return;
    }

    const path = this.normalizeStatePath(key);
    const existing = this.getPath(this.state(), path);
    const list = Array.isArray(existing) ? [...existing] : [];
    list.push(payload);
    this.setStatePath(path, list);
  }

  private removeAtIndex(key: string, indexRaw: string): void {
    if (!key) {
      return;
    }

    const index = Number(indexRaw);
    if (!Number.isInteger(index) || index < 0) {
      return;
    }

    const path = this.normalizeStatePath(key);
    const existing = this.getPath(this.state(), path);
    const list = Array.isArray(existing) ? [...existing] : [];
    if (index >= list.length) {
      return;
    }

    list.splice(index, 1);
    this.setStatePath(path, list);
  }

  private deleteKey(key: string): void {
    if (!key) {
      return;
    }

    const path = this.normalizeStatePath(key);
    const next = this.deletePath(this.state(), path);
    this.state.set(next);
    this.afterStateChange();
  }

  private setStatePath(key: string, value: unknown): void {
    const path = this.normalizeStatePath(key);
    const next = this.setPath(this.state(), path, value);
    this.state.set(next);
    this.afterStateChange();
  }

  private afterStateChange(): void {
    this.runDerivations();
    this.storage.saveState(this.runtimeId, this.state());
  }

  private deriveOne(targetRaw: string, expressionRaw: string): void {
    const target = this.normalizeVarName(targetRaw);
    if (!target || !expressionRaw) {
      return;
    }

    const workingVars = { ...this.vars() };
    const value = this.evaluateExpression(expressionRaw, this.state(), workingVars);
    workingVars[target] = value;
    this.vars.set(workingVars);
  }

  private runDerivations(): void {
    const derivations = this.layout?.derivations ?? [];
    const nextVars: Record<string, unknown> = {};
    const currentState = this.state();

    for (const row of derivations) {
      const command = row.trim();
      if (!command.startsWith('derive:')) {
        continue;
      }

      const [, targetRaw = '', ...rest] = command.split(':');
      const expression = rest.join(':').trim();
      const target = this.normalizeVarName(targetRaw);
      if (!target || !expression) {
        continue;
      }

      nextVars[target] = this.evaluateExpression(expression, currentState, nextVars);
    }

    this.vars.set(nextVars);
  }

  private evaluateExpression(
    source: string,
    state: Record<string, unknown>,
    vars: Record<string, unknown>,
  ): unknown {
    const expr = source.trim();
    if (!expr) {
      return '';
    }

    const fn = this.parseCall(expr);
    if (!fn) {
      return this.resolveAtom(expr, state, vars);
    }

    const args = fn.args.map((arg) => this.evaluateExpression(arg, state, vars));
    switch (fn.name) {
      case 'sum': {
        const list = this.asArray(args[0]);
        return list.reduce<number>((acc, item) => acc + this.toNumber(item), 0);
      }
      case 'count': {
        const list = this.asArray(args[0]);
        return list.length;
      }
      case 'avg': {
        const list = this.asArray(args[0]);
        if (!list.length) {
          return 0;
        }
        const total = list.reduce<number>((acc, item) => acc + this.toNumber(item), 0);
        return total / list.length;
      }
      case 'map': {
        const list = this.asArray(args[0]);
        const key = String(args[1] ?? '');
        return list.map((item) => this.getField(item, key));
      }
      case 'filter': {
        const list = this.asArray(args[0]);
        const key = String(args[1] ?? '');
        const expected = args[2];
        return list.filter((item) => this.getField(item, key) === expected);
      }
      case 'sumProduct': {
        const list = this.asArray(args[0]);
        const keyA = String(args[1] ?? '');
        const keyB = String(args[2] ?? '');
        return list.reduce<number>((acc, item) => {
          const a = this.toNumber(this.getField(item, keyA));
          const b = this.toNumber(this.getField(item, keyB));
          return acc + a * b;
        }, 0);
      }
      case 'now':
        return Date.now();
      case 'countdown': {
        const target = this.toTimestamp(args[0]);
        return Math.max(target - Date.now(), 0);
      }
      case 'isPast': {
        const target = this.toTimestamp(args[0]);
        return Date.now() >= target;
      }
      case 'isFuture': {
        const target = this.toTimestamp(args[0]);
        return Date.now() < target;
      }
      case 'timeEvent': {
        const target = this.toTimestamp(args[0]);
        const onPast = args[1] ?? true;
        const onFuture = args[2] ?? false;
        return Date.now() >= target ? onPast : onFuture;
      }
      case 'add':
        return this.toNumber(args[0]) + this.toNumber(args[1]);
      case 'sub':
        return this.toNumber(args[0]) - this.toNumber(args[1]);
      case 'mul':
        return this.toNumber(args[0]) * this.toNumber(args[1]);
      case 'div': {
        const divisor = this.toNumber(args[1]);
        return divisor === 0 ? 0 : this.toNumber(args[0]) / divisor;
      }
      default:
        return '';
    }
  }

  private parseCall(source: string): { name: string; args: string[] } | null {
    const open = source.indexOf('(');
    const close = source.lastIndexOf(')');
    if (open <= 0 || close !== source.length - 1) {
      return null;
    }

    const name = source.slice(0, open).trim();
    if (!name) {
      return null;
    }

    const inner = source.slice(open + 1, -1);
    return { name, args: this.splitArgs(inner) };
  }

  private splitArgs(source: string): string[] {
    const out: string[] = [];
    let depth = 0;
    let start = 0;

    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (char === '(') {
        depth += 1;
      } else if (char === ')') {
        depth -= 1;
      } else if (char === ',' && depth === 0) {
        out.push(source.slice(start, i).trim());
        start = i + 1;
      }
    }

    const tail = source.slice(start).trim();
    if (tail) {
      out.push(tail);
    }
    return out;
  }

  private resolveAtom(
    source: string,
    state: Record<string, unknown>,
    vars: Record<string, unknown>,
  ): unknown {
    const raw = source.trim();
    if (!raw) {
      return '';
    }

    if (/^-?\d+(\.\d+)?$/.test(raw)) {
      return Number(raw);
    }

    if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
      return raw.slice(1, -1);
    }

    if (raw === 'true') {
      return true;
    }
    if (raw === 'false') {
      return false;
    }

    if (raw.startsWith('state.')) {
      return this.getPath(state, raw.slice(6));
    }
    if (raw.startsWith('vars.')) {
      return this.getPath(vars, raw.slice(5));
    }

    const fromVars = this.getPath(vars, raw);
    if (fromVars !== undefined && fromVars !== '') {
      return fromVars;
    }
    const fromState = this.getPath(state, raw);
    if (fromState !== undefined && fromState !== '') {
      return fromState;
    }

    return raw;
  }

  private normalizeStatePath(source: string): string {
    return source.startsWith('state.') ? source.slice(6) : source;
  }

  private normalizeVarName(source: string): string {
    return source.startsWith('vars.') ? source.slice(5) : source;
  }

  private toSegments(path: string): string[] {
    return path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  }

  private getPath(root: unknown, path: string): unknown {
    if (!path) {
      return root;
    }

    const segments = this.toSegments(path);
    let cursor = root;
    for (const segment of segments) {
      if (cursor == null) {
        return undefined;
      }

      if (Array.isArray(cursor)) {
        if (/^\d+$/.test(segment)) {
          cursor = cursor[Number(segment)];
          continue;
        }

        cursor = cursor.map((entry) => {
          if (entry && typeof entry === 'object') {
            return (entry as Record<string, unknown>)[segment];
          }
          return undefined;
        });
        continue;
      }

      if (typeof cursor !== 'object') {
        return undefined;
      }
      cursor = (cursor as Record<string, unknown>)[segment];
    }

    return cursor;
  }

  private setPath(root: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
    const segments = this.toSegments(path);
    if (!segments.length) {
      return root;
    }

    const next: Record<string, unknown> = { ...root };
    let cursor: Record<string, unknown> = next;

    for (let i = 0; i < segments.length - 1; i += 1) {
      const key = segments[i];
      const existing = cursor[key];
      const branch =
        existing && typeof existing === 'object' && !Array.isArray(existing)
          ? { ...(existing as Record<string, unknown>) }
          : {};
      cursor[key] = branch;
      cursor = branch;
    }

    cursor[segments[segments.length - 1]] = value;
    return next;
  }

  private deletePath(root: Record<string, unknown>, path: string): Record<string, unknown> {
    const segments = this.toSegments(path);
    if (!segments.length) {
      return root;
    }

    const next: Record<string, unknown> = { ...root };
    let cursor: Record<string, unknown> = next;

    for (let i = 0; i < segments.length - 1; i += 1) {
      const key = segments[i];
      const existing = cursor[key];
      if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
        return root;
      }
      const branch = { ...(existing as Record<string, unknown>) };
      cursor[key] = branch;
      cursor = branch;
    }

    delete cursor[segments[segments.length - 1]];
    return next;
  }

  private asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
  }

  private toNumber(value: unknown): number {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : 0;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private toTimestamp(value: unknown): number {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : 0;
    }

    const numeric = Number(value);
    if (Number.isFinite(numeric) && String(value).trim() !== '') {
      return numeric;
    }

    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : 0;
    }

    return 0;
  }

  private getField(item: unknown, key: string): unknown {
    if (!item || typeof item !== 'object' || !key) {
      return undefined;
    }
    return (item as Record<string, unknown>)[key];
  }

  private parseObjectPayload(source: string): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const parts = source
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);

    for (const part of parts) {
      const eq = part.indexOf('=');
      if (eq <= 0) {
        continue;
      }

      const key = part.slice(0, eq).trim();
      const value = part.slice(eq + 1).trim();
      if (!key) {
        continue;
      }
      out[key] = this.toPrimitive(value);
    }

    return out;
  }

  private parseAppendValue(source: string): unknown {
    const trimmed = source.trim();
    if (!trimmed) {
      return undefined;
    }

    if (trimmed.startsWith('obj(') && trimmed.endsWith(')')) {
      const payload = this.parseObjectPayload(trimmed.slice(4, -1));
      return Object.keys(payload).length ? payload : undefined;
    }

    return this.toPrimitive(trimmed);
  }

  private toPrimitive(source: string): unknown {
    const value = source.trim();
    if (!value) {
      return '';
    }

    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      return value.slice(1, -1);
    }

    if (value === 'true') {
      return true;
    }
    if (value === 'false') {
      return false;
    }

    if (/^-?\d+(\.\d+)?$/.test(value)) {
      return Number(value);
    }

    return value;
  }

  private mergeDefaults(
    defaults: Record<string, unknown>,
    current: Record<string, unknown>,
  ): Record<string, unknown> {
    return this.deepMerge(defaults, current) as Record<string, unknown>;
  }

  private deepMerge(base: unknown, override: unknown): unknown {
    if (Array.isArray(override)) {
      return [...override];
    }

    if (Array.isArray(base)) {
      if (override === undefined) {
        return [...base];
      }
      return override;
    }

    if (this.isPlainObject(base) && this.isPlainObject(override)) {
      const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
      for (const [key, value] of Object.entries(override as Record<string, unknown>)) {
        out[key] = this.deepMerge(out[key], value);
      }
      return out;
    }

    if (override === undefined) {
      return base;
    }

    return override;
  }

  private isPlainObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }
}
