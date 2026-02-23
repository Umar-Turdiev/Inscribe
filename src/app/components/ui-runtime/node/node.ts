import { Component, Input } from '@angular/core';
import { UINode } from '../../../models/ui-node';
import { Stack } from '../primitives/stack/stack';
import { Label } from '../primitives/label/label';
import { Button } from '../primitives/button/button';
import { Textbox } from '../primitives/textbox/textbox';

@Component({
  selector: 'app-node',
  imports: [Stack, Label, Button, Textbox],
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

  protected asJustify(value: unknown): 'start' | 'center' | 'end' | 'between' | 'around' | 'space-between' | 'space-around' {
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

  protected resolveText(value: unknown): string {
    if (typeof value !== 'string') {
      return value == null ? '' : String(value);
    }

    return value.replace(/{{\s*([^}]+)\s*}}/g, (_, expr: string) => {
      const resolved = this.resolvePath(expr.trim());
      return resolved == null ? '' : String(resolved);
    });
  }

  protected resolveTextboxValue(props: any): string {
    const bindKey = props?.bindKey;
    if (typeof bindKey === 'string' && bindKey in this.context) {
      const value = this.context[bindKey];
      return value == null ? '' : String(value);
    }

    return this.resolveText(props?.value ?? '');
  }

  private resolvePath(path: string): unknown {
    if (!path) {
      return '';
    }

    const normalized = path.replace(/\[(\d+)\]/g, '.$1');
    const segments = normalized.split('.').filter(Boolean);

    let cursor: unknown = this.context;
    for (const segment of segments) {
      if (cursor == null || typeof cursor !== 'object') {
        return '';
      }
      cursor = (cursor as Record<string, unknown>)[segment];
    }

    return cursor;
  }
}
