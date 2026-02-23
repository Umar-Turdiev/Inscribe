export type NodeType = 'stack' | 'label' | 'button' | 'textbox' | 'card';

export interface UINode {
  type: NodeType;
  props?: any;
  children?: UINode[];
  derivations?: string[];
  initialState?: Record<string, unknown>;
}
