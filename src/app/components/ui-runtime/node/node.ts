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

  protected asTone(value: unknown): 'neutral' | 'orange' | 'blue' | 'teal' | 'violet' | 'rose' {
    switch (value) {
      case 'orange':
      case 'blue':
      case 'teal':
      case 'violet':
      case 'rose':
        return value;
      default:
        return 'neutral';
    }
  }

  protected asFill(
    value: unknown,
  ): 'solid' | 'soft' | 'gradient-sun' | 'gradient-ocean' | 'gradient-mint' | 'gradient-dusk' {
    switch (value) {
      case 'solid':
      case 'gradient-sun':
      case 'gradient-ocean':
      case 'gradient-mint':
      case 'gradient-dusk':
        return value;
      default:
        return 'soft';
    }
  }

  protected asInputFill(value: unknown): 'solid' | 'soft' {
    return value === 'solid' ? 'solid' : 'soft';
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

    const formatMatch = expr.match(/^format:(number|currency)\((.*)\)$/);
    if (!formatMatch) {
      return this.resolvePath(expr);
    }

    const kind = formatMatch[1];
    const args = this.splitArgs(formatMatch[2]);
    const rawValue = this.resolveArg(args[0] ?? '');
    const numericValue = Number(rawValue);
    if (!Number.isFinite(numericValue)) {
      return '';
    }

    if (kind === 'number') {
      const decimalsRaw = this.resolveArg(args[1] ?? '2');
      const decimals = this.normalizeDecimals(decimalsRaw);
      return new Intl.NumberFormat('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(numericValue);
    }

    const codeRaw = this.resolveArg(args[1] ?? 'USD');
    const currencyCode = String(codeRaw || 'USD').toUpperCase();
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numericValue);
  }

  private resolveArg(source: string): unknown {
    const arg = source.trim();
    if (!arg) {
      return '';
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
