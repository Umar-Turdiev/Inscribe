import { Component, Input } from '@angular/core';
import { UINode } from '../../../models/ui-node';
import { Stack } from '../primitives/stack/stack';
import { Label } from '../primitives/label/label';
import { Button } from '../primitives/button/button';
import { Textbox } from '../primitives/textbox/textbox';
import { Card } from '../primitives/card/card';

@Component({
  selector: 'app-node',
  imports: [Stack, Label, Button, Textbox, Card],
  templateUrl: './node.html',
  styleUrl: './node.scss',
})
export class NodeRenderer {
  @Input() node!: UINode;
  @Input() context: Record<string, unknown> = {};
  @Input() parentStackOrientation: 'vertical' | 'horizontal' | null = null;
  @Input() parentStackChildCount = 0;
  @Input() appThemeTone: 'neutral' | 'orange' | 'blue' | 'teal' | 'violet' | 'rose' = 'neutral';
  @Input() appThemeFill: 'solid' | 'soft' = 'soft';

  protected hasForEach(node: UINode): boolean {
    return typeof node.props?.forEach === 'string' && node.props.forEach.trim().length > 0;
  }

  protected forEachItems(node: UINode): unknown[] {
    const source = node.props?.forEach;
    if (typeof source !== 'string') {
      return [];
    }

    const resolved = this.resolvePath(source.trim());
    return Array.isArray(resolved) ? resolved : [];
  }

  protected forEachContext(node: UINode, item: unknown, index: number): Record<string, unknown> {
    const itemKey =
      typeof node.props?.itemKey === 'string' && node.props.itemKey.trim().length > 0
        ? node.props.itemKey.trim()
        : 'item';
    const indexKey =
      typeof node.props?.indexKey === 'string' && node.props.indexKey.trim().length > 0
        ? node.props.indexKey.trim()
        : 'index';

    return {
      ...this.context,
      [itemKey]: item,
      [indexKey]: index,
    };
  }

  protected asOrientation(value: unknown): 'vertical' | 'horizontal' {
    return value === 'horizontal' ? 'horizontal' : 'vertical';
  }

  protected asJustify(
    value: unknown,
  ): 'start' | 'center' | 'end' | 'between' | 'around' | 'space-between' | 'space-around' {
    switch (value) {
      case 'center':
      case 'end':
      case 'between':
      case 'around':
      case 'space-between':
      case 'space-around':
        return value;
      default:
        return 'start';
    }
  }

  protected asAlign(value: unknown): 'start' | 'center' | 'end' | 'stretch' {
    switch (value) {
      case 'center':
      case 'end':
      case 'stretch':
        return value;
      default:
        return 'start';
    }
  }

  protected asGap(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : 12;
  }

  protected asPadding(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : 12;
  }

  protected firstChild(node: UINode): UINode | null {
    const children = node.children ?? [];
    return children.length ? children[0] : null;
  }

  protected asBoolean(value: unknown): boolean {
    return value === true || value === 'true';
  }

  protected shouldApplyCardGrow(node: UINode): boolean {
    return (
      this.asBoolean(node.props?.grow) &&
      this.parentStackOrientation === 'horizontal' &&
      this.parentStackChildCount > 1
    );
  }

  protected asTone(value: unknown): 'neutral' | 'orange' | 'blue' | 'teal' | 'violet' | 'rose' {
    switch (value) {
      case 'orange':
      case 'blue':
      case 'teal':
      case 'violet':
      case 'rose':
        return value;
      default:
        return this.appThemeTone;
    }
  }

  protected asFill(value: unknown): 'solid' | 'soft' {
    switch (value) {
      case 'solid':
      case 'soft':
        return value;
      default:
        return this.appThemeFill;
    }
  }

  protected asInputFill(value: unknown): 'solid' | 'soft' {
    if (value === 'solid' || value === 'soft') {
      return value;
    }
    return this.appThemeFill === 'solid' ? 'solid' : 'soft';
  }

  protected resolveTheme(props: any): unknown {
    return props?.theme ?? props?.tone;
  }

  protected resolveText(value: unknown): string {
    if (typeof value !== 'string') {
      return value == null ? '' : String(value);
    }

    return value.replace(/{{\s*([^}]+)\s*}}/g, (_, expr: string) => {
      const resolved = this.resolveExpression(expr.trim());
      return resolved == null ? '' : String(resolved);
    });
  }

  protected resolveTextboxValue(props: any): string {
    const bindKey = props?.bindKey;
    if (typeof bindKey === 'string' && bindKey.trim()) {
      const bound = this.resolvePath(bindKey.trim());
      if (bound !== undefined && bound !== null) {
        return String(bound);
      }
    }

    return this.resolveText(props?.value ?? '');
  }

  private resolvePath(path: string): unknown {
    if (!path) {
      return '';
    }

    const fromRoot = this.resolvePathFrom(this.context, path);
    if (fromRoot !== undefined) {
      return fromRoot;
    }

    const stateScope = this.resolvePathFrom(this.context['state'], path);
    if (stateScope !== undefined) {
      return stateScope;
    }

    const varScope = this.resolvePathFrom(this.context['vars'], path);
    if (varScope !== undefined) {
      return varScope;
    }

    return '';
  }

  private resolveExpression(source: string): unknown {
    const expr = source.trim();
    if (!expr) {
      return '';
    }

    const formatMatch = expr.match(/^format:(number|currency|datetime|duration)\((.*)\)$/);
    if (!formatMatch) {
      return this.evaluateBindingExpression(expr);
    }

    const kind = formatMatch[1];
    const args = this.splitArgs(formatMatch[2]);
    const rawValue = this.evaluateBindingExpression(args[0] ?? '');
    const numericValue = Number(rawValue);
    if (!Number.isFinite(numericValue)) {
      return '';
    }

    if (kind === 'number') {
      const decimalsRaw = this.evaluateBindingExpression(args[1] ?? '2');
      const decimals = this.normalizeDecimals(decimalsRaw);
      return new Intl.NumberFormat('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(numericValue);
    }

    if (kind === 'datetime') {
      return new Intl.DateTimeFormat('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(numericValue));
    }

    if (kind === 'duration') {
      return this.formatDurationMs(numericValue);
    }

    const codeRaw = this.evaluateBindingExpression(args[1] ?? 'USD');
    const currencyCode = String(codeRaw || 'USD').toUpperCase();
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numericValue);
  }

  private evaluateBindingExpression(source: string): unknown {
    const arg = source.trim();
    if (!arg) {
      return '';
    }

    const call = this.parseCall(arg);
    if (call) {
      const args = call.args.map((entry) => this.evaluateBindingExpression(entry));
      switch (call.name) {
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
        default:
          return '';
      }
    }

    if ((arg.startsWith('"') && arg.endsWith('"')) || (arg.startsWith("'") && arg.endsWith("'"))) {
      return arg.slice(1, -1);
    }

    if (/^-?\d+(\.\d+)?$/.test(arg)) {
      return Number(arg);
    }

    const resolved = this.resolvePath(arg);
    return resolved === '' ? arg : resolved;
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
    const args: string[] = [];
    let depth = 0;
    let start = 0;

    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (char === '(') {
        depth += 1;
      } else if (char === ')') {
        depth -= 1;
      } else if (char === ',' && depth === 0) {
        args.push(source.slice(start, i).trim());
        start = i + 1;
      }
    }

    const tail = source.slice(start).trim();
    if (tail) {
      args.push(tail);
    }

    return args;
  }

  private normalizeDecimals(value: unknown): number {
    const parsed = Number(value);
    if (!Number.isInteger(parsed)) {
      return 2;
    }
    return Math.min(Math.max(parsed, 0), 6);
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

  private getField(item: unknown, key: string): unknown {
    if (!item || typeof item !== 'object' || !key) {
      return undefined;
    }
    return (item as Record<string, unknown>)[key];
  }

  private formatDurationMs(value: number): string {
    const ms = Math.max(0, Math.floor(value));
    const totalSeconds = Math.floor(ms / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const pad = (n: number): string => String(n).padStart(2, '0');

    if (days > 0) {
      return `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
    }

    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }

  private resolvePathFrom(root: unknown, path: string): unknown {
    if (root == null || typeof root !== 'object') {
      return undefined;
    }

    const normalized = path.replace(/\[(\d+)\]/g, '.$1');
    const segments = normalized.split('.').filter(Boolean);

    let cursor: unknown = root;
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
}
