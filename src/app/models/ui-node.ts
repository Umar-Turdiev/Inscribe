export type NodeType = 'stack' | 'label' | 'button' | 'textbox';

export interface UINode {
  type: NodeType;
  props?: any;
  children?: UINode[];
}
