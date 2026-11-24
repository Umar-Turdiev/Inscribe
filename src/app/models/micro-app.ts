import { UINode } from './ui-node';
import { CodeAppManifest } from './code-app';

export interface MicroAppRecord {
  id: string;
  title: string;
  createdAt: number;
  runtimeKind?: 'legacy-ui' | 'react-v1';
  activeVersionId?: string;
  widget?: CodeAppManifest['widget'];
  collectionCount?: number;
}

export interface BuiltMicroApp {
  record: MicroAppRecord;
  layout: UINode;
}
