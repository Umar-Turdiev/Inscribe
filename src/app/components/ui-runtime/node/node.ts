import { NgSwitch, NgSwitchCase } from '@angular/common';
import { Component, Input } from '@angular/core';
import { UINode } from '../../../models/ui-node';
import { Stack } from '../primitives/stack/stack';
import { Label } from '../primitives/label/label';
import { Button } from '../primitives/button/button';
import { Textbox } from '../primitives/textbox/textbox';

@Component({
  selector: 'app-node',
  imports: [NgSwitch, NgSwitchCase, Stack, Label, Button, Textbox],
  templateUrl: './node.html',
  styleUrl: './node.scss',
})
export class NodeRenderer {
  @Input() node!: UINode;

  protected asOrientation(value: unknown): 'vertical' | 'horizontal' {
    return value === 'horizontal' ? 'horizontal' : 'vertical';
  }

  protected asJustify(value: unknown): 'start' | 'center' | 'end' | 'between' | 'around' {
    switch (value) {
      case 'center':
      case 'end':
      case 'between':
      case 'around':
        return value;
      default:
        return 'start';
    }
  }

  protected asAlign(value: unknown): 'start' | 'center' | 'end' {
    switch (value) {
      case 'center':
      case 'end':
        return value;
      default:
        return 'start';
    }
  }
}
